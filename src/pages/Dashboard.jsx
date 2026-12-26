import { useState, useEffect, useRef, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import DotLogo from '../components/DotLogo'
import { useAuth } from '../lib/auth'
import {
  getBikes, addBike, updateBike, getTrackers, addTracker, updateTracker, deleteTracker,
  getServiceLogs, addServiceLog, syncStrava, getStravaStatus, getProfile,
  getHoursByBike, getIndoorKmByBike, getUnreadCount, SERVICE_TYPES, BIKE_TYPES,
  getCustomServiceTypes, addCustomServiceType, deleteCustomServiceType,
  getRideConditions, addRideCondition, updateRideCondition,
  getRideMetrics, markRideMetricsConsumed, backfillRideMetrics,
  getRaceCandidates, dismissRaceCandidate,
} from '../lib/data'

// Lernt aus der Wartungs-Historie (service_logs) realistische Intervalle je
// Tracker-Typ: Median der tatsächlichen Abstände zwischen den letzten
// Durchläufen desselben Typs am selben Rad. Ab 3 Durchläufen (= 2 Abständen)
// wird ein Vorschlag berechnet – vorher ist die Datenbasis zu dünn.
function computeIntervalSuggestions(logs) {
  const median = (arr) => { const s = [...arr].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
  const byType = {}
  for (const l of logs) (byType[l.service_type] ||= []).push(l)
  const out = {}
  for (const [typeId, entries] of Object.entries(byType)) {
    if (entries.length < 3) continue
    const sorted = [...entries].sort((a, b) => new Date(a.service_date) - new Date(b.service_date))
    const kmDiffs = [], dayDiffs = []
    for (let i = 1; i < sorted.length; i++) {
      const dKm = (sorted[i].km_at_service ?? 0) - (sorted[i - 1].km_at_service ?? 0)
      if (dKm > 0) kmDiffs.push(dKm)
      const dDays = (new Date(sorted[i].service_date) - new Date(sorted[i - 1].service_date)) / 86400000
      if (dDays > 0) dayDiffs.push(dDays)
    }
    out[typeId] = {
      km: kmDiffs.length ? Math.round(median(kmDiffs)) : null,
      months: dayDiffs.length ? Math.round(median(dayDiffs) / 30.44 * 10) / 10 : null,
      count: sorted.length,
    }
  }
  return out
}
import { track } from '../lib/track'
import { BIKE_ICONS, fmtKm, fmtH, kmSince, hoursSince, pct, statusOf, summarizeConditions, suggestIntensity } from '../lib/helpers'
import { setBadge } from '../lib/badge'
import { fetchStravaGear } from '../lib/stravaGear'
import { Sheet, Field, BtnGreen, BtnDelete, Empty } from '../components/ui'
import TrackerCard from '../components/TrackerCard'

// Modul-Cache: hält die zuletzt geladenen Dashboard-Daten über
// Seitenwechsel hinweg, damit „Start" beim Zurückkehren sofort erscheint
// (kein Lade-Flackern) und nur still im Hintergrund aktualisiert.
let dashCache = null
// "Später" gedrückte Wettkampf-Fenster – nur für die laufende Sitzung stumm.
const snoozedRaceCands = new Set()

// Baut aus den km-Ständen vorher/nachher einen kurzen Hinweis (Toast),
// damit man auch in der App mitbekommt, welches Rad sich geändert hat.
function kmChangeToast(prevBikes, newBikes) {
  if (!prevBikes || !prevBikes.length) return ''
  const prevById = {}
  for (const b of prevBikes) prevById[b.id] = b
  const changes = []
  for (const b of newBikes) {
    const old = prevById[b.id]
    if (!old) continue
    const delta = Math.round((b.km || 0) - (old.km || 0))
    if (Math.abs(delta) >= 1) changes.push({ name: b.name, delta })
  }
  if (!changes.length) return ''
  const txt = changes.map(c => `${c.name} ${c.delta > 0 ? '+' : '−'}${Math.abs(c.delta)} km`).join(' · ')
  return `${changes.some(c => c.delta < 0) ? '🔁' : '📈'} ${txt}`
}

export default function Dashboard() {
  const { user, signOut } = useAuth()
  const nav = useNavigate()
  const cached = dashCache && dashCache.userId === user.id ? dashCache : null
  const [bikes, setBikes] = useState(cached?.bikes || [])
  const [trackers, setTrackers] = useState(cached?.trackers || [])
  const [activeBikeId, setActiveBikeId] = useState(cached?.activeBikeId || null)
  const [stravaStatus, setStravaStatus] = useState(cached?.stravaStatus || null)
  const [profile, setProfile] = useState(cached?.profile || null)
  // Fahrstunden ALLER Räder ({ bikeId: h }) – ein aggregierter Aufruf statt
  // einer Abfrage je Rad. Nur so kennen auch die Fällig-Zähler über alle
  // Räder die Stunden; vorher galten Stunden-Tracker dort immer als 0 %.
  const [hoursMap, setHoursMap] = useState(cached?.hoursMap || {})
  // Rollen-Kilometer je Rad. Gleiche Mechanik wie hoursMap: in der Datenbank
  // aggregiert, hier nur noch nachgeschlagen.
  const [indoorMap, setIndoorMap] = useState(cached?.indoorMap || {})
  const [loading, setLoading] = useState(!cached)
  const [syncing, setSyncing] = useState(false)
  const [sheet, setSheet] = useState(null) // 'log' | 'addBike' | null
  const [editTracker, setEditTracker] = useState(null)
  const [dueTracker, setDueTracker] = useState(null)  // Fällig-Dialog
  const [dupSvc, setDupSvc] = useState(null)  // Duplikat-Bestätigung
  const [toast, setToast] = useState('')
  const [lastDeleted, setLastDeleted] = useState(null)  // für Rückgängig
  const [unread, setUnread] = useState(cached?.unread || 0)
  const [customTypes, setCustomTypes] = useState([])
  const [rideQueue, setRideQueue] = useState([])  // [{bikeId, name, delta}] – noch abzufragende Ausfahrten
  const [raceCands, setRaceCands] = useState([])  // offene Wettkampf-Vorschläge
  const [conditionRows, setConditionRows] = useState([])  // ride_conditions des aktiven Rads

  useEffect(() => { load().then(m => { if (m) showToast(m) }) }, [])
  useEffect(() => { getCustomServiceTypes(user.id).then(setCustomTypes).catch(() => {}) }, [])
  useEffect(() => {
    if (!activeBikeId) return
    getRideConditions(activeBikeId).then(setConditionRows).catch(() => setConditionRows([]))
  }, [activeBikeId])
  // Auto-Sync beim Öffnen: einmal pro Session, höchstens alle 30 Min,
  // nur wenn Strava verbunden ist – läuft still im Hintergrund.
  const autoSyncTried = useRef(false)
  useEffect(() => {
    if (!stravaStatus || autoSyncTried.current) return
    autoSyncTried.current = true
    const last = Number(localStorage.getItem('lastAutoSync') || 0)
    if (Date.now() - last < 30 * 60 * 1000) return
    autoSync()
  }, [stravaStatus])
  // Auch beim Zurückkehren in die App erneut syncen (PWA bleibt auf dem
  // iPhone im Speicher – "Öffnen" ist dann kein Neustart). Nur so kommen
  // nachträgliche Strava-Änderungen an, z. B. eine Fahrt aufs andere Rad
  // umgebucht: Dafür schickt Strava KEIN Webhook-Event.
  useEffect(() => {
    if (!stravaStatus) return
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      const last = Number(localStorage.getItem('lastAutoSync') || 0)
      if (Date.now() - last < 10 * 60 * 1000) return
      autoSync()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [stravaStatus])
  // Historien-Backfill (Stunden-Basis + Intensitäts-Vergleichswerte):
  // einmal pro Session anstoßen, Server drosselt auf 24 h. Nach einem
  // Import Stunden + Dashboard auffrischen und kurz Bescheid geben –
  // sonst ist nicht erkennbar, ob der Import lief oder scheiterte.
  const backfillTried = useRef(false)
  useEffect(() => {
    if (!stravaStatus || backfillTried.current) return
    backfillTried.current = true
    backfillRideMetrics().then(r => {
      if (!r || r.throttled) return
      if (r.error) { showToast('⚠ Fahrzeiten-Import: ' + r.error); return }
      if (r.stravaError) { showToast(`⚠ Strava-Abruf fehlgeschlagen (HTTP ${r.stravaError})`); return }
      if (r.imported > 0 && !r.matched) { showToast(`⚠ Import: ${r.imported} Fahrten, aber keinem Rad zuordenbar`); return }
      if (r.imported > 0 || r.adjusted > 0 || r.moved > 0) {
        load()   // lädt Stunden, km und Tracker frisch
        showToast(`⏱ ${r.matched} Fahrten aus Strava importiert`)
      } else if (r.fetched === 0) {
        showToast('⚠ Keine Aktivitäten von Strava erhalten')
      }
    }).catch(() => {})
  }, [stravaStatus])
  async function load() {
    setLoading(true)
    let changeMsg = ''
    try {
      const [b, t, s, p, u, h, ind] = await Promise.all([
        getBikes(user.id), getTrackers(user.id), getStravaStatus(user.id), getProfile(user.id),
        getUnreadCount(user.id).catch(() => 0),
        getHoursByBike(user.id).catch(() => ({})),
        getIndoorKmByBike(user.id).catch(() => ({})),
      ])
      const activeB = b.filter(x => !x.archived)
      changeMsg = kmChangeToast(dashCache?.bikes, activeB)
      setBikes(activeB); setTrackers(t); setStravaStatus(s); setProfile(p); setUnread(u); setHoursMap(h); setIndoorMap(ind)
      // aktives Rad bestimmen bzw. validieren (falls das gemerkte weg ist)
      const la = (bikeId) => {
        const ts = t.filter(x => x.bike_id === bikeId)
        return ts.length ? Math.max(...ts.map(x => new Date(x.start_date || 0).getTime())) : 0
      }
      let nextActive = activeBikeId
      if (!activeB.some(x => x.id === nextActive)) {
        nextActive = activeB.length ? [...activeB].sort((x, y) => la(y.id) - la(x.id))[0].id : null
      }
      if (nextActive !== activeBikeId) setActiveBikeId(nextActive)
      dashCache = { userId: user.id, bikes: activeB, trackers: t, stravaStatus: s, profile: p, unread: u, activeBikeId: nextActive, hoursMap: h, indoorMap: ind }
      await detectRideChanges(activeB)
      getRaceCandidates(user.id).then(setRaceCands).catch(() => {})
    } catch (e) { showToast('Fehler beim Laden') }
    setLoading(false)
    return changeMsg
  }

  // Erkennt km-Zuwächse seit der zuletzt abgefragten Basislinie je Rad
  // (server-persistiert, überlebt App-Neustarts) und reiht sie für das
  // "Wie war die Fahrt?"-Sheet ein. Läuft eine Abfrage bereits, wird die
  // Warteschlange nicht angetastet, um sie nicht mittendrin zu verwerfen.
  // Sinkt der km-Stand eines Rads unter die Basislinie (Aktivität auf Strava
  // nachträglich einem anderen Rad zugeordnet), wird die Basislinie abgesenkt
  // und eine bereits beantwortete Bedingungs-Abfrage wandert mit aufs Ziel-Rad –
  // andernfalls kommt die Frage erneut, dann für das richtige Rad.
  async function detectRideChanges(activeB) {
    const pending = []
    const losses = []
    for (const b of activeB) {
      if (b.conditions_km_baseline == null) {
        updateBike(b.id, { conditions_km_baseline: b.km || 0 }).catch(() => {})
        continue
      }
      const delta = Math.round((b.km || 0) - b.conditions_km_baseline)
      if (delta >= 3) pending.push({ bikeId: b.id, name: b.name, delta })
      else if (delta <= -3) losses.push({ bike: b, loss: -delta })
    }

    for (const { bike, loss } of losses) {
      const newBaseline = bike.km || 0
      updateBike(bike.id, { conditions_km_baseline: newBaseline }).catch(() => {})
      setBikes(prev => prev.map(x => x.id === bike.id ? { ...x, conditions_km_baseline: newBaseline } : x))
      const gain = pending.find(p => Math.abs(p.delta - loss) <= 2)
      if (!gain) continue
      try {
        const rows = await getRideConditions(bike.id)
        const last = rows[rows.length - 1]
        const fresh = last && (Date.now() - new Date(last.ride_date).getTime()) < 72 * 3600 * 1000
        if (fresh && Math.abs(last.km_delta - loss) <= 2) {
          await updateRideCondition(last.id, { bike_id: gain.bikeId })
          const gainBase = activeB.find(x => x.id === gain.bikeId)?.km || 0
          await updateBike(gain.bikeId, { conditions_km_baseline: gainBase })
          setBikes(prev => prev.map(x => x.id === gain.bikeId ? { ...x, conditions_km_baseline: gainBase } : x))
          pending.splice(pending.indexOf(gain), 1)
          if (bike.id === activeBikeId || gain.bikeId === activeBikeId) {
            getRideConditions(activeBikeId).then(setConditionRows).catch(() => {})
          }
        }
      } catch (e) { /* nächster Ladevorgang versucht es erneut */ }
    }

    setRideQueue(q => q.length ? q : pending)
  }

  async function resolveRide(entry, choice, skipIds = []) {
    track(choice ? 'conditions_answered' : 'conditions_skipped')
    setRideQueue(q => q.slice(1))
    try {
      if (choice) {
        await addRideCondition(user.id, {
          bike_id: entry.bikeId, km_delta: entry.delta,
          weather: choice.weather, intensity: choice.intensity,
          avg_watts: choice.avgWatts || null,
          watts_source: choice.avgWatts ? choice.wattsSource : null,
        })
        markRideMetricsConsumed(choice.ids).catch(() => {})
        if (entry.bikeId === activeBikeId) getRideConditions(activeBikeId).then(setConditionRows).catch(() => {})
      } else {
        // Auch beim Überspringen als verarbeitet markieren, sonst würden die
        // Metriken die nächste Einstufung verfälschen.
        markRideMetricsConsumed(skipIds).catch(() => {})
      }
      const bike = bikes.find(b => b.id === entry.bikeId)
      const newBaseline = (bike?.km ?? 0)
      await updateBike(entry.bikeId, { conditions_km_baseline: newBaseline })
      setBikes(prev => prev.map(b => b.id === entry.bikeId ? { ...b, conditions_km_baseline: newBaseline } : b))
    } catch (e) { /* nächster Ladevorgang versucht es erneut */ }
  }

  function showToast(m) { setToast(m); setTimeout(() => setToast(''), 2400) }

  const activeBike = bikes.find(b => b.id === activeBikeId)
  const activeBikeHours = hoursMap[activeBikeId] || 0
  const activeBikeIndoor = indoorMap[activeBikeId] || 0
  const bikeTrackers = trackers.filter(t => t.bike_id === activeBikeId)
  const sortedBikeTrackers = [...bikeTrackers].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
    return pct(b, activeBike?.km, activeBikeHours, activeBikeIndoor)
         - pct(a, activeBike?.km, activeBikeHours, activeBikeIndoor)
  })

  // Verschleiß-Auswertung je Tracker einmal je Datenänderung berechnen –
  // vorher lief sie bei JEDEM Render erneut über alle Fahrten (× Tracker).
  const trackerConditions = useMemo(() => {
    const map = {}
    for (const t of trackers) {
      if (t.bike_id !== activeBikeId) continue
      map[t.id] = summarizeConditions(conditionRows, t.start_date)
    }
    return map
  }, [trackers, activeBikeId, conditionRows])

  // Räder nach Aktivität sortieren: das Rad mit dem zuletzt gestarteten/
  // aktualisierten Tracker zuerst. Räder ganz ohne Tracker hinten.
  const lastActivityByBike = useMemo(() => {
    const map = {}
    for (const t of trackers) {
      const ts = new Date(t.start_date || 0).getTime()
      if (ts > (map[t.bike_id] || 0)) map[t.bike_id] = ts
    }
    return map
  }, [trackers])
  const sortedBikes = [...bikes].sort((a, b) => (lastActivityByBike[b.id] || 0) - (lastActivityByBike[a.id] || 0))

  // Dashboard-Übersicht: alle fälligen/bald fälligen über alle Bikes.
  // Stunden je Rad müssen hier mit einfließen, sonst zählen Stunden-Tracker
  // nie als fällig (sie standen ohne bikeHours dauerhaft bei 0 %).
  const { dueCount, soonCount, firstDue, nextUp, indoorTotal } = useMemo(() => {
    const bikeById = {}
    for (const b of bikes) bikeById[b.id] = b
    let due = 0, soon = 0, first = null, next = null
    for (const t of trackers) {
      const bike = bikeById[t.bike_id]
      if (!bike) continue
      const p = pct(t, bike.km, hoursMap[bike.id] || 0, indoorMap[bike.id] || 0)
      const st = statusOf(p)
      if (st === 'crit') { due++; if (!first) first = { tracker: t, bike } }
      else if (st === 'warn') soon++
      // Der am weitesten fortgeschrittene, noch nicht faellige Tracker –
      // das ist die Frage "was kommt als Nächstes auf mich zu?".
      if (p < 1 && (!next || p > next.p)) next = { tracker: t, bike, p }
    }
    // Rollen-Kilometer über alle Räder, für die Indoor-Kachel.
    const indoor = Object.values(indoorMap).reduce((a, b) => a + (Number(b) || 0), 0)
    return { dueCount: due, soonCount: soon, firstDue: first, nextUp: next, indoorTotal: indoor }
  }, [trackers, bikes, hoursMap, indoorMap])

  // Zahl am App-Symbol: so viele Tracker sind ueberfaellig. Laeuft bei jeder
  // Aenderung mit, auch auf 0 – sonst bliebe das Abzeichen nach dem Erledigen
  // stehen und waere schlimmer als keines.
  useEffect(() => { setBadge(dueCount) }, [dueCount])

  async function handleSync() {
    track('sync_manual')
    setSyncing(true)
    try { await syncStrava(user.id); const m = await load(); showToast(m || '✓ Strava synchronisiert') }
    catch (e) { showToast('⚠ ' + (e.message || 'Sync fehlgeschlagen')) }
    setSyncing(false)
  }

  // Stiller Hintergrund-Sync (kein Toast). Zeitstempel zuerst setzen, damit
  // er sich nicht durch das erneute Laden mehrfach selbst auslöst.
  async function autoSync() {
    localStorage.setItem('lastAutoSync', String(Date.now()))
    setSyncing(true)
    try { await syncStrava(user.id); const m = await load(); if (m) showToast(m) } catch (e) { /* still */ }
    setSyncing(false)
  }

  // Tippt der Nutzer einen Service an: existiert er schon? → nachfragen.
  function handleAddTracker(svc) {
    if (!activeBike) return
    const exists = trackers.some(t => t.bike_id === activeBike.id && t.type_id === svc.typeId)
    if (exists) { setSheet(null); setDupSvc(svc); return }
    doAddTracker(svc, false)
  }

  async function doAddTracker(svc, allowDuplicate) {
    if (!activeBike) return
    const isH    = svc.intervalType === 'h'
    const isDate = svc.intervalType === 'date'
    let hoursNow = activeBikeHours
    if (isH && !hoursNow) {
      try { hoursNow = (await getHoursByBike(user.id))[activeBike.id] || 0 } catch {}
    }
    try {
      await addTracker(user.id, {
        bike_id: activeBike.id, type_id: svc.typeId, title: svc.title, icon: svc.icon,
        interval_type: isDate ? 'date' : isH ? 'h' : 'km',
        interval_km: isDate ? svc.interval : (isH ? null : svc.interval),
        interval_hours: isH ? svc.interval : null,
        km_at_start: activeBike.km,
        hours_at_start: isH ? hoursNow : 0,
        note: '', start_date: new Date().toISOString(),
      }, { replace: !allowDuplicate })
      await addServiceLog(user.id, {
        bike_id: activeBike.id, service_type: svc.typeId, title: svc.title,
        icon: svc.icon, km_at_service: activeBike.km, service_date: new Date().toISOString(),
      })
      setSheet(null); setDupSvc(null); await load()
      const label = isDate ? `alle ${svc.interval} Monate` : isH ? `${svc.interval}h Intervall` : `${fmtKm(activeBike.km)} km`
      showToast(`🎉 Tracker gestartet — ${label}`)
    } catch (e) {
      showToast('⚠ Fehler: ' + (e?.message || 'Tracker konnte nicht erstellt werden'))
    }
  }

  async function createCustomType(t) {
    try {
      const row = await addCustomServiceType(user.id, t)
      setCustomTypes(prev => [...prev, row])
      showToast('✓ Eigener Tracker gespeichert')
      return row
    } catch (e) { showToast('⚠ Konnte nicht speichern'); return null }
  }
  async function removeCustomType(id) {
    try {
      await deleteCustomServiceType(id)
      setCustomTypes(prev => prev.filter(c => c.id !== id))
    } catch (e) { showToast('⚠ Konnte nicht löschen') }
  }

  // Gelöschten Tracker wiederherstellen
  async function handleUndo() {
    if (!lastDeleted) return
    const r = lastDeleted
    await addTracker(user.id, {
      bike_id: r.bike_id, type_id: r.type_id, title: r.title, icon: r.icon,
      interval_type: r.interval_type || 'km', interval_km: r.interval_km,
      interval_hours: r.interval_hours ?? null, hours_at_start: r.hours_at_start ?? 0,
      counts_indoor: !!r.counts_indoor, indoor_km_at_start: r.indoor_km_at_start ?? 0,
      km_at_start: r.km_at_start, note: r.note || '', start_date: r.start_date,
    })
    setLastDeleted(null); setToast(''); await load()
    showToast('✓ Wiederhergestellt')
  }

  // "Gewechselt/erledigt" → abgeschlossenen Durchlauf protokollieren und
  // Zähler neu starten. Der Log-Eintrag hält Laufleistung + Bedingungs-Fazit
  // fest (Historie, Gesamt-Statistik, Intervall-Lernen).
  async function handleServiceDone(t) {
    try {
      await addServiceLog(user.id, {
        bike_id: activeBike.id, service_type: t.type_id, title: t.title, icon: t.icon,
        km_at_service: activeBike.km, service_date: new Date().toISOString(),
        km_ridden: Math.max(0, kmSince(t, activeBike.km, activeBikeIndoor)),
        conditions: summarizeConditions(conditionRows, t.start_date),
      })
    } catch (e) { /* Statistik optional – Reset trotzdem durchführen */ }
    // Zähler neu starten + Benachrichtigungs-Marker leeren (neuer Zyklus)
    const updates = {
      km_at_start: activeBike.km, start_date: new Date().toISOString(),
      // Auch wenn der Tracker die Rolle gerade nicht mitzaehlt: Der Stand wird
      // mitgezogen, damit ein spaeteres Einschalten nicht rueckwirkend zaehlt.
      indoor_km_at_start: activeBikeIndoor,
      last_notified_at: null, warn_notified_at: null,
    }
    if (t.interval_type === 'h') {
      try { updates.hours_at_start = (await getHoursByBike(user.id))[activeBike.id] || 0 } catch {}
    }
    await updateTracker(t.id, updates)
    setDueTracker(null); setEditTracker(null); await load()
    showToast(`✓ ${t.title}: Zähler neu gestartet`)
  }

  async function togglePin(t) {
    await updateTracker(t.id, { pinned: !t.pinned })
    await load()
  }

  // Fällig-Dialog: "Hält noch" → Intervall verlängern
  async function handleExtend(t) {
    const clear = { last_notified_at: null, warn_notified_at: null }
    if (t.interval_type === 'date') {
      const newMonths = (t.interval_km || 3) + 1
      await updateTracker(t.id, { interval_km: newMonths, ...clear })
      setDueTracker(null); await load()
      showToast(`↗ Intervall auf ${newMonths} Monate erhöht`)
    } else if (t.interval_type === 'h') {
      const newH = (t.interval_hours || 0) + 25
      await updateTracker(t.id, { interval_hours: newH, ...clear })
      setDueTracker(null); await load()
      showToast(`↗ Intervall auf ${newH} h erhöht`)
    } else {
      await updateTracker(t.id, { interval_km: t.interval_km + 1000, ...clear })
      setDueTracker(null); await load()
      showToast(`↗ Intervall auf ${fmtKm(t.interval_km + 1000)} km erhöht`)
    }
  }

  if (loading && !bikes.length) return <div className="loading"><div className="spinner" />Lade…</div>

  return (
    <div className="dash">
      <header className="hdr">
        <div className="logo">
          <div className="logo-icon">
            <svg viewBox="0 0 100 100"><defs><linearGradient id="dgg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#22d3ee"/><stop offset="1" stopColor="#1466d6"/></linearGradient></defs><rect width="100" height="100" rx="14" fill="#0d2240"/><path d="M70 28 A29 29 0 1 0 70 72" fill="none" stroke="url(#dgg)" strokeWidth="11" strokeLinecap="round"/><g stroke="#22d3ee" strokeWidth="2.4" opacity="0.5"><line x1="50" y1="50" x2="50" y2="28"/><line x1="50" y1="50" x2="69" y2="39"/><line x1="50" y1="50" x2="69" y2="61"/><line x1="50" y1="50" x2="50" y2="72"/><line x1="50" y1="50" x2="31" y2="61"/><line x1="50" y1="50" x2="31" y2="39"/></g><circle cx="50" cy="50" r="5" fill="#22d3ee"/><circle cx="70" cy="28" r="5.5" fill="#22d3ee"/></svg>
          </div>
          <span className="logo-text"><DotLogo cell={3} gap={1} /></span>
        </div>
        <div className="hdr-right">
          {profile?.streak > 0 && <div className="streak">🔥 {profile.streak}</div>}
          <button className="bell-btn" onClick={() => nav('/inbox')} aria-label="Benachrichtigungen">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>
            {unread > 0 && <span className="bell-badge">{unread > 9 ? '9+' : unread}</span>}
          </button>
          <button className="strava-btn" onClick={stravaStatus ? handleSync : () => nav('/connect-strava')} disabled={syncing}>
            <span className={`sdot ${syncing ? 'spin' : ''}`} />
            {syncing ? 'Sync…' : stravaStatus ? 'Sync' : 'Verbinden'}
          </button>
        </div>
      </header>

      <main className="main">
        {bikes.length === 0 ? (
          <Empty emoji="🚲" title="Willkommen bei Cyclog!"
            sub="Lege dein erstes Fahrrad an oder verbinde Strava."
            action={
              <div className="empty-actions">
                <button className="ea-green" onClick={() => setSheet('addBike')}>+ Fahrrad anlegen</button>
                <button className="ea-strava" onClick={() => nav('/connect-strava')}>Mit Strava verbinden</button>
              </div>
            } />
        ) : (
          <>
            {/* Dashboard-Status */}
            {(dueCount > 0 || soonCount > 0) && (
              <div className="status-banner">
                {dueCount > 0 && <button className="sb-item crit" onClick={() => {
                  if (firstDue) { setActiveBikeId(firstDue.bike.id); setDueTracker(firstDue.tracker) }
                }}><span className="sb-num">{dueCount}</span> überfällig</button>}
                {soonCount > 0 && <div className="sb-item warn"><span className="sb-num">{soonCount}</span> bald fällig</div>}
              </div>
            )}

            {/* Widgets: beantworten auf einen Blick "was steht an?" –
                ausschließlich aus Daten, die ohnehin schon geladen sind. */}
            <div className="wgt-row">
              {(nextUp || firstDue) && (() => {
                const w = firstDue || nextUp
                const t = w.tracker
                const isDue = !!firstDue
                const isH = t.interval_type === 'h'
                const isDate = t.interval_type === 'date'
                let rest = null
                if (!isDue && !isDate) {
                  const done = isH
                    ? hoursSince(t, hoursMap[w.bike.id] || 0)
                    : kmSince(t, w.bike.km, indoorMap[w.bike.id] || 0)
                  const iv = isH ? (t.interval_hours || 0) : (t.interval_km || 0)
                  const left = Math.max(0, iv - done)
                  rest = isH ? `noch ${fmtH(left)} h` : `noch ${fmtKm(left)} km`
                }
                return (
                  <button className={`wgt ${isDue ? 'crit' : ''}`}
                    onClick={() => { setActiveBikeId(w.bike.id); setDueTracker(isDue ? t : null); if (!isDue) setEditTracker(t) }}>
                    <span className="wgt-l">{isDue ? 'Überfällig' : 'Als Nächstes'}</span>
                    <span className="wgt-v">{t.icon} {t.title}</span>
                    <span className="wgt-s">{w.bike.name}{rest ? ` · ${rest}` : ''}</span>
                  </button>
                )
              })()}

              {indoorTotal > 0 && (
                <div className="wgt">
                  <span className="wgt-l">Indoor</span>
                  <span className="wgt-v">{fmtKm(indoorTotal)} km</span>
                  <span className="wgt-s">auf der Rolle gefahren</span>
                </div>
              )}

              {soonCount > 0 && (
                <div className="wgt warn">
                  <span className="wgt-l">Bald fällig</span>
                  <span className="wgt-v">{soonCount}</span>
                  <span className="wgt-s">{soonCount === 1 ? 'Tracker' : 'Tracker'} über 75 %</span>
                </div>
              )}
            </div>

            {/* Bike Selector */}
            <div className="bike-chips">
              {sortedBikes.map(b => (
                <button key={b.id} className={`bchip ${b.id === activeBikeId ? 'on' : ''}`} onClick={() => setActiveBikeId(b.id)}>
                  {BIKE_ICONS[b.type] || '🚴'} {b.name}
                </button>
              ))}
              <button className="bchip add" onClick={() => setSheet('addBike')}>+</button>
            </div>

            {/* Bike Hero */}
            {activeBike && (
              <div className="bike-hero" onClick={() => nav(`/bike/${activeBike.id}`)}>
                <div className="bh-top">
                  <div className="bh-type">{activeBike.type}</div>
                  <div className="bh-detail">Details ›</div>
                </div>
                <div className="bh-name">{activeBike.name}</div>
                <div className="bh-km-row">
                  <div className="bh-km">{(activeBike.km || 0).toLocaleString('de')}</div>
                  <div className="bh-km-u">km</div>
                </div>
                {bikeTrackers.length > 0 && (() => {
                  const okN   = bikeTrackers.filter(t => statusOf(pct(t, activeBike.km, activeBikeHours, activeBikeIndoor)) === 'ok').length
                  const critN = bikeTrackers.filter(t => statusOf(pct(t, activeBike.km, activeBikeHours, activeBikeIndoor)) === 'crit').length
                  const valCls = critN > 0 ? 'crit' : okN < bikeTrackers.length ? 'warn' : 'ok'
                  return (
                    <div className="bh-health">
                      <div className="bh-health-meta">
                        <span className="bh-health-lbl">Zustand</span>
                        <span className={`bh-health-val bh-hv-${valCls}`}>{okN}/{bikeTrackers.length} OK</span>
                      </div>
                      <div className="bh-segs">
                        {sortedBikeTrackers.map(t => (
                          <div key={t.id} className={`bh-seg bh-seg-${statusOf(pct(t, activeBike.km, activeBikeHours, activeBikeIndoor))}`} />
                        ))}
                      </div>
                    </div>
                  )
                })()}
                {stravaStatus && <div className="bh-strava">🟠 {stravaStatus.athlete_name}</div>}
              </div>
            )}

            {/* Tracker */}
            <div className="sec-hdr">
              <div className="sec-icon">🛠️</div>
              <div className="sec-title">Tracker</div>
              <div className="sec-spacer" />
              {bikeTrackers.length > 0 && (
                <div className="sec-count">{bikeTrackers.length} {bikeTrackers.length === 1 ? 'Teil' : 'Teile'}</div>
              )}
              <button className="sec-action" onClick={() => setSheet('log')}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
                Service
              </button>
            </div>
            {sortedBikeTrackers.length === 0 ? (
              <Empty emoji="🔧" title="Noch kein Tracker"
                sub='Tippe oben auf "+ Service" und der Balken zählt automatisch mit.' />
            ) : (
              <div className="tc-grid">
                {sortedBikeTrackers.map(t => (
                  <TrackerCard key={t.id} tracker={t} bikeKm={activeBike.km} bikeHours={activeBikeHours} indoorKm={activeBikeIndoor}
                    conditions={trackerConditions[t.id]}
                    onClick={() => pct(t, activeBike.km, activeBikeHours, activeBikeIndoor) >= 1 ? setDueTracker(t) : setEditTracker(t)}
                    onPin={() => togglePin(t)}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </main>

      {dupSvc && (
        <Sheet title="Tracker existiert bereits" sub={dupSvc.title} onClose={() => setDupSvc(null)}>
          <div className="dup-msg">
            „{dupSvc.title}" gibt es für <b>{activeBike?.name}</b> schon. Möchtest du wirklich einen <b>zweiten</b> anlegen?
          </div>
          <button className="dup-yes" onClick={() => doAddTracker(dupSvc, true)}>＋ Zweiten anlegen</button>
          <button className="dup-no" onClick={() => setDupSvc(null)}>Abbrechen</button>
          <style>{`
            .dup-msg { font-family:var(--mono); font-size:0.8125rem; color:var(--ink2); line-height:1.6; margin-bottom:16px; padding:0 2px; }
            .dup-msg b { color:var(--ink1); }
            .dup-yes { width:100%; font-family:var(--sans); font-weight:800; font-size:0.875rem; letter-spacing:.5px; text-transform:uppercase; color: var(--on-acc); background:var(--acc); border:none; padding:14px; margin-bottom:10px; }
            .dup-yes:active { background:var(--acc-d); }
            .dup-no { width:100%; font-family:var(--mono); font-weight:700; font-size:0.75rem; letter-spacing:1px; text-transform:uppercase; color:var(--ink2); background:var(--panel2); border:1px solid var(--line); padding:13px; }
          `}</style>
        </Sheet>
      )}
      {sheet === 'log' && <LogSheet bike={activeBike} customTypes={customTypes} onAdd={handleAddTracker} onCreateCustom={createCustomType} onDeleteCustom={removeCustomType} onClose={() => setSheet(null)} />}
      {sheet === 'addBike' && <AddBikeSheet user={user} onClose={() => setSheet(null)} onSaved={(id) => { setSheet(null); setActiveBikeId(id); load() }} />}
      {dueTracker && (
        <Sheet title={dueTracker.title} sub="Wartung fällig" onClose={() => setDueTracker(null)}>
          <div className="due-msg">
            {dueTracker.interval_type === 'date'
              ? `Dieser Tracker ist nach ${dueTracker.interval_km} ${dueTracker.interval_km === 1 ? 'Monat' : 'Monaten'} fällig. Was möchtest du tun?`
              : dueTracker.interval_type === 'h'
                ? `Dieser Tracker hat sein Intervall erreicht (${dueTracker.interval_hours} h). Was möchtest du tun?`
                : `Dieser Tracker hat sein Intervall erreicht (${fmtKm(dueTracker.interval_km)} km). Was möchtest du tun?`}
          </div>
          {(() => {
            const c = trackerConditions[dueTracker.id]
            if (!c) return null
            return (
              <div className="due-fazit">
                📊 Fazit: {fmtKm(c.totalKm)} km · {c.weather.rain}% Regen / {c.weather.wet}% Nass / {c.weather.dry}% Trocken · {c.intensity.hard}% Hart / {c.intensity.mixed}% Mittel / {c.intensity.easy}% Locker
              </div>
            )
          })()}
          <button className="due-opt due-done" onClick={() => handleServiceDone(dueTracker)}>
            <span className="due-ico">✓</span>
            <span className="due-txt">
              <b>Gewechselt / erledigt</b>
              <small>{dueTracker.interval_type === 'date' ? 'Zähler startet heute neu' : `Zähler startet neu bei ${fmtKm(activeBike.km)} km`}</small>
            </span>
          </button>
          <button className="due-opt due-extend" onClick={() => handleExtend(dueTracker)}>
            <span className="due-ico">↗</span>
            <span className="due-txt">
              {dueTracker.interval_type === 'date'
                ? <><b>Hält noch (+1 Monat)</b><small>Intervall auf {(dueTracker.interval_km || 3) + 1} Monate erhöhen</small></>
                : dueTracker.interval_type === 'h'
                  ? <><b>Hält noch (+25 h)</b><small>Intervall auf {(dueTracker.interval_hours || 0) + 25} h erhöhen</small></>
                  : <><b>Hält noch (+1.000 km)</b><small>Intervall auf {fmtKm(dueTracker.interval_km + 1000)} km erhöhen</small></>}
            </span>
          </button>
          <button className="due-opt due-later" onClick={() => setDueTracker(null)}>
            <span className="due-ico">⏱</span>
            <span className="due-txt"><b>Später</b><small>Nichts ändern</small></span>
          </button>
          <style>{`
            .due-msg { font-family:var(--mono); font-size:0.8125rem; color:var(--ink2); line-height:1.6; margin-bottom:16px; padding:0 2px; }
            .due-fazit { font-family:var(--mono); font-size:0.71875rem; color:var(--ink2); line-height:1.6; background:var(--panel2); border:1px solid var(--line); padding:11px 13px; margin:-6px 0 16px; }
            .due-opt { display:flex; align-items:center; gap:13px; width:100%; background:var(--panel2); border:1px solid var(--line); padding:14px; margin-bottom:8px; text-align:left; transition:border-color .12s; }
            .due-opt:active { border-color:var(--acc); }
            .due-ico { width:34px; height:34px; flex-shrink:0; display:flex; align-items:center; justify-content:center; font-size:1rem; border:1px solid var(--line); }
            .due-done .due-ico { color:var(--ok); border-color:color-mix(in srgb, var(--ok) 40%, transparent); }
            .due-extend .due-ico { color:var(--acc); border-color:color-mix(in srgb, var(--acc) 40%, transparent); }
            .due-later .due-ico { color:var(--ink3); }
            .due-txt { display:flex; flex-direction:column; gap:2px; }
            .due-txt b { font-family:var(--sans); font-size:0.875rem; font-weight:800; letter-spacing:.5px; text-transform:uppercase; color:var(--ink1); }
            .due-txt small { font-family:var(--mono); font-size:0.6875rem; color:var(--ink3); letter-spacing:.3px; }
          `}</style>
        </Sheet>
      )}
      {!dueTracker && rideQueue.length > 0 && (
        <RideConditionSheet
          key={rideQueue[0].bikeId}
          entry={rideQueue[0]}
          onSave={(choice) => resolveRide(rideQueue[0], choice)}
          onSkip={(ids) => resolveRide(rideQueue[0], null, ids)}
        />
      )}
      {!dueTracker && rideQueue.length === 0 && (() => {
        const cand = raceCands.find(c => !snoozedRaceCands.has(c.id))
        if (!cand) return null
        return (
          <Sheet title="🏁 Wettkampf erkannt" sub="Strava-Aktivität war als Rennen markiert" onClose={() => { snoozedRaceCands.add(cand.id); setRaceCands(cs => [...cs]) }}>
            <div className="rp-name">{cand.event_name || 'Aktivität ohne Namen'}</div>
            <div className="rp-meta">
              {cand.race_date && <span>📅 {new Date(cand.race_date).toLocaleDateString('de-DE')}</span>}
              {cand.distance_km && <span>{cand.distance_km} km</span>}
              {cand.avg_power && <span>{cand.avg_power} W</span>}
            </div>
            <BtnGreen onClick={() => nav(`/races?candidate=${cand.id}`)}>Renntagebuch ausfüllen</BtnGreen>
            <div className="rp-row">
              <button className="rp-later" onClick={() => { snoozedRaceCands.add(cand.id); setRaceCands(cs => [...cs]) }}>Später</button>
              <button className="rp-discard" onClick={async () => { setRaceCands(cs => cs.filter(x => x.id !== cand.id)); try { await dismissRaceCandidate(cand.id) } catch {} }}>Verwerfen</button>
            </div>
            <style>{`
              .rp-name { font-family:var(--sans); font-size:1rem; font-weight:800; color:var(--ink1); letter-spacing:.3px; margin-bottom:6px; }
              .rp-meta { display:flex; gap:12px; font-family:var(--mono); font-size:0.75rem; color:var(--ink3); margin-bottom:16px; }
              .rp-row { display:flex; gap:8px; }
              .rp-later { flex:1; padding:12px; background:var(--panel2); border:1px solid var(--line); color:var(--ink2); font-family:var(--mono); font-size:0.75rem; font-weight:700; letter-spacing:.5px; text-transform:uppercase; }
              .rp-discard { flex:1; padding:12px; background:none; border:1px solid var(--line); color:var(--ink3); font-family:var(--mono); font-size:0.75rem; font-weight:700; letter-spacing:.5px; text-transform:uppercase; }
            `}</style>
          </Sheet>
        )
      })()}
      {editTracker && (
        <EditTrackerSheet tracker={editTracker} bikeKm={activeBike.km} bikeHours={activeBikeHours} indoorKm={activeBikeIndoor}
          onDone={() => handleServiceDone(editTracker)}
          onSave={async (u) => { await updateTracker(editTracker.id, { ...u, last_notified_at: null, warn_notified_at: null }); setEditTracker(null); await load() }}
          onDelete={async () => {
            const removed = editTracker
            await deleteTracker(removed.id)
            setEditTracker(null)
            await load()
            // Tracker für Rückgängig merken (6 Sekunden)
            setLastDeleted(removed)
            setToast('__undo__')
            setTimeout(() => { setLastDeleted(null); setToast(t => t === '__undo__' ? '' : t) }, 6000)
          }}
          onClose={() => setEditTracker(null)} />
      )}
      {toast === '__undo__' ? (
        <div className="toast toast-undo">
          <span>Tracker gelöscht</span>
          <button className="undo-btn" onClick={handleUndo}>↺ Rückgängig</button>
        </div>
      ) : toast && <div className="toast">{toast}</div>}

      <DashStyles />
    </div>
  )
}

// ─── LOG SHEET ─────────────────────────────────────────────
function LogSheet({ bike, customTypes = [], onAdd, onCreateCustom, onDeleteCustom, onClose }) {
  const [creating, setCreating] = useState(false)
  const [suggestions, setSuggestions] = useState({})
  const cats = [...new Set(SERVICE_TYPES.map(s => s.cat))]
  const unit = (t) => t === 'h' ? 'h' : t === 'date' ? 'Monate' : 'km'
  const asSvc = (c) => ({ typeId: c.type_id, title: c.title, icon: c.icon, interval: Number(c.interval), intervalType: c.interval_type, cat: c.cat })

  useEffect(() => {
    getServiceLogs(bike.id).then(logs => setSuggestions(computeIntervalSuggestions(logs))).catch(() => {})
  }, [bike.id])

  // Vorschlag nur zeigen, wenn genug Historie da ist und er sich spürbar
  // (>15%) vom Standard-/aktuellen Intervall unterscheidet.
  function suggestionFor(typeId, intervalType, currentInterval) {
    const s = suggestions[typeId]
    if (!s) return null
    const learned = intervalType === 'date' ? s.months : intervalType === 'h' ? null : s.km
    if (!learned || !currentInterval) return null
    if (Math.abs(learned - currentInterval) / currentInterval < 0.15) return null
    return learned
  }

  function SuggestChip({ svc }) {
    const learned = suggestionFor(svc.typeId, svc.intervalType, svc.interval)
    if (!learned) return null
    const u = svc.intervalType === 'date' ? (learned === 1 ? 'Monat' : 'Monate') : 'km'
    return (
      <button className="svc-chip" onClick={(e) => { e.stopPropagation(); onAdd({ ...svc, interval: learned }) }}>
        📊 Du brauchst meist ~{learned.toLocaleString('de')} {u} – übernehmen?
      </button>
    )
  }

  if (creating) {
    return <CustomTypeSheet onSave={async (t) => { const r = await onCreateCustom(t); if (r) setCreating(false) }} onClose={() => setCreating(false)} />
  }

  return (
    <Sheet title="Was hast du gemacht?" sub={`Tracker startet bei ${fmtKm(bike.km)} km (${bike.name})`} onClose={onClose}>
      {/* Eigene Tracker */}
      <div className="svc-sec">
        <div className="svc-sec-lbl">Eigene</div>
        {customTypes.map(c => {
          const svc = asSvc(c)
          return (
            <div className="svc-row-wrap" key={c.id}>
              <div className="svc-row" onClick={() => onAdd(svc)}>
                <div className="svc-ico">{c.icon}</div>
                <div style={{ flex: 1, textAlign: 'left' }}>
                  <div className="svc-nm">{c.title}</div>
                  <div className="svc-int">Standard: {Number(c.interval).toLocaleString('de')} {unit(c.interval_type)}</div>
                </div>
                <button className="svc-del" onClick={(e) => { e.stopPropagation(); if (confirm(`„${c.title}" löschen?`)) onDeleteCustom(c.id) }} aria-label="Löschen">✕</button>
              </div>
              <SuggestChip svc={svc} />
            </div>
          )
        })}
        <button className="svc-create" onClick={() => setCreating(true)}>＋ Eigenen Tracker erstellen</button>
      </div>

      {cats.map(cat => (
        <div className="svc-sec" key={cat}>
          <div className="svc-sec-lbl">{cat}</div>
          {SERVICE_TYPES.filter(s => s.cat === cat).map(s => (
            <div className="svc-row-wrap" key={s.typeId}>
              <button className="svc-row" onClick={() => onAdd(s)}>
                <div className="svc-ico">{s.icon}</div>
                <div style={{ flex: 1, textAlign: 'left' }}>
                  <div className="svc-nm">{s.title}</div>
                  <div className="svc-int">Standard: {s.interval.toLocaleString('de')} {s.intervalType === 'h' ? 'h' : s.intervalType === 'date' ? (s.interval === 1 ? 'Monat' : 'Monate') : 'km'}</div>
                </div>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--ink3)" strokeWidth="2.5"><path d="M9 18l6-6-6-6" /></svg>
              </button>
              <SuggestChip svc={s} />
            </div>
          ))}
        </div>
      ))}
      <style>{`
        .svc-del { flex-shrink: 0; background: none; border: none; color: var(--ink3); font-size: 0.875rem; padding: 4px 6px; }
        .svc-row-wrap { margin-bottom: 6px; }
        .svc-row-wrap .svc-row { margin-bottom: 0; }
        .svc-chip { display: block; width: 100%; text-align: left; padding: 8px 13px; background: color-mix(in srgb, var(--acc) 8%, transparent); border: 1px solid color-mix(in srgb, var(--acc) 30%, transparent); border-top: none; color: var(--acc); font-family: var(--mono); font-size: 0.6875rem; font-weight: 700; letter-spacing: .2px; }
        .svc-create { width: 100%; padding: 12px; background: var(--panel); border: 1px dashed var(--line); color: var(--acc); font-family: var(--mono); font-size: 0.75rem; font-weight: 700; letter-spacing: .5px; text-transform: uppercase; margin-top: 2px; }
        .svc-sec { margin-bottom: 12px; }
        .svc-sec-lbl { font-family: var(--mono); font-size: 0.65625rem; font-weight: 700; color: var(--ink3); text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 8px; padding: 0 2px; }
        .svc-row { display: flex; align-items: center; gap: 11px; padding: 12px 13px; background: var(--panel2); border: 1px solid var(--line); margin-bottom: 6px; width: 100%; cursor: pointer; transition: border-color .12s; }
        .svc-row:active { border-color: var(--acc); }
        .svc-ico { width: 36px; height: 36px; display: flex; align-items: center; justify-content: center; font-size: 1.125rem; background: var(--panel); border: 1px solid var(--line); flex-shrink: 0; }
        .svc-nm { font-family: var(--sans); font-size: 0.875rem; font-weight: 800; letter-spacing: .5px; text-transform: uppercase; color: var(--ink1); }
        .svc-int { font-family: var(--mono); font-size: 0.6875rem; color: var(--ink3); letter-spacing: .5px; text-transform: uppercase; margin-top: 2px; }
      `}</style>
    </Sheet>
  )
}

// ─── EIGENER TRACKER ANLEGEN ───────────────────────────────
const EMOJI_CHOICES = ['🔧', '⚙️', '🔗', '⛓️', '🛑', '💿', '🔵', '🔴', '🥛', '🔘', '🧭', '🎯', '🔱', '🏗️', '📉', '🔩', '🪄', '🔍', '🔋', '💧', '🧴', '🧽', '⚡', '🛞', '🚿', '📅']

function CustomTypeSheet({ onSave, onClose }) {
  const [title, setTitle] = useState('')
  const [icon, setIcon] = useState('🔧')
  const [interval, setInterval] = useState('1000')
  const [type, setType] = useState('km')
  const [saving, setSaving] = useState(false)

  async function save() {
    if (!title.trim() || saving) return
    setSaving(true)
    await onSave({ title: title.trim(), icon, interval: Number(String(interval).replace(',', '.')) || 1000, interval_type: type })
    setSaving(false)
  }

  return (
    <Sheet title="Eigener Tracker" sub="Symbol, Name & Standard-Intervall" onClose={onClose}>
      <div className="ct-icons">
        {EMOJI_CHOICES.map(e => (
          <button key={e} className={`ct-emoji ${icon === e ? 'on' : ''}`} onClick={() => setIcon(e)}>{e}</button>
        ))}
      </div>
      <Field label="Name" value={title} onChange={setTitle} placeholder="z.B. Sattel-Fett, Gabel putzen…" />
      <div className="ct-type">
        {[['km', 'Kilometer'], ['h', 'Stunden'], ['date', 'Monate']].map(([v, l]) => (
          <button key={v} className={`ct-type-opt ${type === v ? 'on' : ''}`} onClick={() => setType(v)}>{l}</button>
        ))}
      </div>
      <Field label={`Intervall (${type === 'h' ? 'Stunden' : type === 'date' ? 'Monate' : 'km'})`} type="number" value={interval} onChange={setInterval} placeholder="1000" />
      <BtnGreen onClick={save}>{saving ? 'Speichert…' : 'Tracker speichern'}</BtnGreen>
      <style>{`
        .ct-icons { display: grid; grid-template-columns: repeat(8, 1fr); gap: 6px; margin-bottom: 16px; }
        .ct-emoji { aspect-ratio: 1; font-size: 1.25rem; background: var(--panel2); border: 1px solid var(--line); border-radius: 8px; display: flex; align-items: center; justify-content: center; }
        .ct-emoji.on { border-color: var(--acc); background: color-mix(in srgb, var(--acc) 12%, transparent); }
        .ct-type { display: flex; gap: 6px; margin-bottom: 14px; }
        .ct-type-opt { flex: 1; padding: 11px 6px; background: var(--panel2); border: 1px solid var(--line); font-family: var(--mono); font-size: 0.6875rem; font-weight: 700; letter-spacing: .5px; text-transform: uppercase; color: var(--ink2); }
        .ct-type-opt.on { background: var(--acc); border-color: var(--acc); color: var(--on-acc); }
      `}</style>
    </Sheet>
  )
}

// ─── WIE WAR DIE FAHRT? ────────────────────────────────────
const RC_WEATHER = [['dry', '☀️', 'Trocken'], ['wet', '💧', 'Nass'], ['rain', '🌧️', 'Regen']]
const RC_INTENSITY = [['easy', '🟢', 'Locker'], ['mixed', '🟡', 'Mittel'], ['hard', '🔴', 'Hart']]

// Etikett der automatischen Einstufung: "Ø 245 W – 18 % über deinem
// 90-Tage-Schnitt (208 W)". Fällt je nach Datenlage auf Puls/Tempo zurück.
function fmtSuggestDetail(s) {
  const fmtVal = (v) => s.unit === 'km/h' ? v.toLocaleString('de-DE') : Math.round(v)
  const dir = s.relPct >= 0 ? 'über' : 'unter'
  return `Ø ${fmtVal(s.value)} ${s.unit} – ${Math.abs(s.relPct)} % ${dir} deinem 90-Tage-Schnitt (${fmtVal(s.base)} ${s.unit})`
}

function RideConditionSheet({ entry, onSave, onSkip }) {
  const [weather, setWeather] = useState(null)
  const [intensity, setIntensity] = useState(null)
  const [sug, setSug] = useState(null)
  const metricsRef = useRef({ ids: [], avgWatts: null, wattsSource: null })

  // Strava-Metriken der offenen Fahrt(en) laden und die Intensität relativ
  // zum persönlichen 90-Tage-Schnitt vorschlagen – der Nutzer bestätigt nur.
  useEffect(() => {
    let alive = true
    const since = new Date(Date.now() - 90 * 86400e3).toISOString()
    getRideMetrics(entry.bikeId, since).then(rows => {
      if (!alive) return
      const pending = rows.filter(r => !r.consumed)
      metricsRef.current.ids = pending.map(r => r.id)
      const withW = pending.filter(r => Number(r.avg_watts) > 0)
      const wKm = withW.reduce((s, r) => s + (Number(r.distance_km) || 0), 0)
      if (wKm > 0) {
        metricsRef.current.avgWatts = Math.round(withW.reduce((s, r) => s + Number(r.avg_watts) * (Number(r.distance_km) || 0), 0) / wKm)
        metricsRef.current.wattsSource = withW.every(r => r.device_watts) ? 'power' : 'estimated'
      }
      const s = suggestIntensity(pending, rows)
      if (s) { setSug(s); setIntensity(i => i || s.intensity) }
    }).catch(() => {})
    return () => { alive = false }
  }, [entry.bikeId])

  const sugMeta = sug && {
    easy:  ['🟢', 'Locker erkannt', 'var(--ok)',   'color-mix(in srgb, var(--ok) 45%, transparent)',  'color-mix(in srgb, var(--ok) 7%, transparent)'],
    mixed: ['🟡', 'Mittel erkannt', 'var(--warn)', 'color-mix(in srgb, var(--warn) 45%, transparent)',  'color-mix(in srgb, var(--warn) 7%, transparent)'],
    hard:  ['🔴', 'Hart erkannt',   'var(--crit)', 'color-mix(in srgb, var(--crit) 45%, transparent)',  'color-mix(in srgb, var(--crit) 7%, transparent)'],
  }[sug.intensity]

  const confirmMode = sug && intensity === sug.intensity
  const finish = (choice) => choice
    ? onSave({ ...choice, ...metricsRef.current })
    : onSkip(metricsRef.current.ids)

  return (
    <Sheet title="Wie war die Fahrt?" sub={`${entry.name} · +${entry.delta} km`} onClose={() => finish(null)}>
      {sug && (
        <div className="rc-auto" style={{ borderColor: sugMeta[3], background: sugMeta[4] }}>
          <span className="rc-auto-ico">{sugMeta[0]}</span>
          <div className="rc-auto-tx">
            <b>{sugMeta[1]}</b>
            {fmtSuggestDetail(sug)}
          </div>
        </div>
      )}
      <div className="rc-group">
        <div className="rc-lbl">Intensität</div>
        <div className="rc-opts">
          {RC_INTENSITY.map(([k, ico, l]) => (
            <button key={k} className={`rc-opt ${intensity === k ? 'on' : ''}`} onClick={() => setIntensity(k)}>{ico} {l}</button>
          ))}
        </div>
      </div>
      <div className="rc-group">
        <div className="rc-lbl">Bedingungen</div>
        <div className="rc-opts">
          {RC_WEATHER.map(([k, ico, l]) => (
            <button key={k} className={`rc-opt ${weather === k ? 'on' : ''}`} onClick={() => setWeather(k)}>{ico} {l}</button>
          ))}
        </div>
      </div>
      <BtnGreen onClick={() => finish({ weather, intensity })} disabled={!weather || !intensity}>
        {confirmMode ? 'Passt – speichern' : 'Speichern'}
      </BtnGreen>
      <button className="rc-skip" onClick={() => finish(null)}>Überspringen</button>
      <style>{`
        .rc-auto { display: flex; align-items: center; gap: 10px; border: 1px solid; padding: 11px 12px; margin-bottom: 14px; }
        .rc-auto-ico { font-size: 1.0625rem; flex-shrink: 0; }
        .rc-auto-tx { font-family: var(--mono); font-size: 0.65625rem; color: var(--ink2); line-height: 1.5; }
        .rc-auto-tx b { display: block; font-family: var(--sans); font-size: 0.8125rem; font-weight: 800; color: var(--ink1); letter-spacing: .3px; }
        .rc-group { margin-bottom: 16px; }
        .rc-lbl { font-family: var(--mono); font-size: 0.65625rem; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; color: var(--ink3); margin-bottom: 8px; }
        .rc-opts { display: flex; gap: 6px; }
        .rc-opt { flex: 1; padding: 12px 6px; background: var(--panel2); border: 1px solid var(--line); font-family: var(--sans); font-size: 0.78125rem; font-weight: 700; color: var(--ink2); }
        .rc-opt.on { background: color-mix(in srgb, var(--acc) 12%, transparent); border-color: var(--acc); color: var(--acc); }
        .rc-skip { width: 100%; padding: 12px; background: none; border: none; color: var(--ink3); font-family: var(--mono); font-size: 0.75rem; font-weight: 700; letter-spacing: .5px; text-transform: uppercase; }
      `}</style>
    </Sheet>
  )
}

// ─── ADD BIKE SHEET ────────────────────────────────────────
function AddBikeSheet({ user, onClose, onSaved }) {
  const [f, setF] = useState({ name:'', type:'Rennrad', manufacturer:'', model:'', model_year:'', frame_size:'', km:'' })
  // Ausruestung aus Strava: einmal verbunden, soll man nur noch auswaehlen
  // statt Name und km-Stand abzutippen. Die Verknuepfung ueber gearId ist
  // ausserdem das, was spaeter Fahrten dem Rad zuordnet - von Hand war sie
  // bisher gar nicht zu setzen.
  const [gear, setGear]     = useState([])
  const [gearId, setGearId] = useState(null)
  const set = (k) => (v) => setF(p => ({ ...p, [k]: v }))

  useEffect(() => {
    let alive = true
    // Bewusst die VOLLSTAENDIGE Liste, auch schon vergebene Ausruestung.
    // Wird sie herausgefiltert, bleibt bei jemandem mit gepflegten Raedern
    // ein einziger Eintrag stehen - und das sieht nicht nach "der Rest ist
    // schon zugeordnet" aus, sondern nach einem Fehler. Vergebenes steht
    // deshalb da, nur nicht waehlbar und mit dem Rad, an dem es haengt.
    fetchStravaGear()
      .then(g => { if (alive) setGear(g) })
      .catch(() => {})   // ohne Strava bleibt das Formular wie bisher
    return () => { alive = false }
  }, [])

  const free = gear.filter(g => !g.takenBy).length

  function pick(g) {
    if (g.takenBy) return                              // haengt schon an einem Rad
    if (gearId === g.id) { setGearId(null); return }   // Auswahl zuruecknehmen
    setGearId(g.id)
    setF(p => ({ ...p, name: p.name || g.name, km: String(g.km) }))
  }

  async function save() {
    if (!f.name) return
    const bike = await addBike(user.id, {
      name: f.name, type: f.type, manufacturer: f.manufacturer || null, model: f.model || null,
      model_year: f.model_year ? Number(f.model_year) : null, frame_size: f.frame_size || null,
      km: f.km ? Number(f.km) : 0,
      strava_gear_id: gearId || null,
    })
    onSaved(bike.id)
  }
  return (
    <Sheet title="Neues Fahrrad" sub="Stammdaten anlegen." onClose={onClose}>
      {gear.length > 0 && (
        <div className="field">
          <label className="lblx">Aus Strava übernehmen</label>
          <div className="gear-list">
            {gear.map(g => (
              <button key={g.id} disabled={!!g.takenBy}
                className={`gear-opt ${gearId === g.id ? 'on' : ''} ${g.takenBy ? 'taken' : ''}`}
                onClick={() => pick(g)}>
                <span className="gear-n">
                  <span className="gear-nm">{g.name}</span>
                  {g.takenBy && (
                    <em className="gear-t">
                      {/* Heisst das Rad in Cyclog genauso, stuende der Name
                          sonst zweimal untereinander. */}
                      {g.takenBy.trim() === g.name.trim()
                        ? 'schon zugeordnet'
                        : `schon zugeordnet: „${g.takenBy}"`}
                    </em>
                  )}
                </span>
                <span className="gear-k">{g.km.toLocaleString('de')} km</span>
              </button>
            ))}
          </div>
          <p className="gear-hint">
            {gearId
              ? 'Fahrten dieser Ausrüstung werden künftig diesem Rad gutgeschrieben.'
              : free === 0
                ? 'Alle deine Strava-Räder hängen schon an einem Rad in Cyclog. Für ein Rad ohne Strava einfach unten die Felder ausfüllen.'
                : 'Auswählen füllt Name und km-Stand – oder einfach unten selbst eintragen.'}
          </p>
        </div>
      )}
      <Field label="Name" value={f.name} onChange={set('name')} placeholder="z.B. Madone SL6" />
      <div className="field">
        <label className="lblx">Typ</label>
        <div className="type-grid">
          {BIKE_TYPES.map(t => (
            <button key={t} className={`type-opt ${f.type === t ? 'on' : ''}`} onClick={() => set('type')(t)}>{t}</button>
          ))}
        </div>
      </div>
      <div className="g2">
        <Field label="Hersteller" value={f.manufacturer} onChange={set('manufacturer')} placeholder="Trek" />
        <Field label="Modell" value={f.model} onChange={set('model')} placeholder="Madone" />
        <Field label="Modelljahr" type="number" value={f.model_year} onChange={set('model_year')} placeholder="2024" />
        <Field label="Rahmengröße" value={f.frame_size} onChange={set('frame_size')} placeholder="56" />
      </div>
      <Field label="Aktueller km-Stand" type="number" value={f.km} onChange={set('km')}
        placeholder="0" disabled={!!gearId}
        hint={gearId ? 'Kommt aus Strava und wird bei jedem Sync von dort aktualisiert.' : undefined} />
      <BtnGreen onClick={save}>Fahrrad anlegen</BtnGreen>
      <style>{`
        .lblx { display:block;font-family:var(--mono);font-size:0.6875rem;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:var(--ink3);margin-bottom:6px; }
        .type-grid { display:flex;gap:6px;flex-wrap:wrap; }
        .type-opt { padding:9px 14px;font-family:var(--mono);font-size:0.75rem;font-weight:700;letter-spacing:.5px;background:var(--panel2);border:1px solid var(--line);color:var(--ink2); }
        .type-opt.on { background:var(--acc);border-color:var(--acc);color: var(--on-acc); }
        .g2 { display:grid;grid-template-columns:1fr 1fr;gap:10px; }
        .gear-list { display:flex;flex-direction:column;gap:5px; }
        .gear-opt { display:flex;align-items:center;gap:10px;text-align:left;padding:10px 12px;background:var(--panel2);border:1px solid var(--line); }
        .gear-opt.on { background:color-mix(in srgb, var(--acc) 12%, transparent);border-color:var(--acc); }
        .gear-opt.taken { opacity:.55; }
        .gear-t { font-family:var(--mono);font-size:0.625rem;font-weight:400;font-style:normal;color:var(--ink3); }
        .gear-n { flex:1;min-width:0;display:flex;flex-direction:column;gap:3px;font-family:var(--sans);font-size:0.8125rem;font-weight:800;color:var(--ink1);letter-spacing:.2px; }
        .gear-nm { overflow:hidden;text-overflow:ellipsis;white-space:nowrap; }
        .gear-opt.on .gear-n { color:var(--acc); }
        .gear-k { flex-shrink:0;font-family:var(--mono);font-size:0.6875rem;font-weight:700;color:var(--ink3); }
        .gear-hint { margin:8px 2px 0;font-family:var(--mono);font-size:0.625rem;color:var(--ink3);line-height:1.6; }
      `}</style>
    </Sheet>
  )
}

// ─── EDIT TRACKER SHEET ────────────────────────────────────
function EditTrackerSheet({ tracker, bikeKm, bikeHours, indoorKm = 0, onDone, onSave, onDelete, onClose }) {
  const initMode = tracker.interval_type === 'h' ? 'h' : tracker.interval_type === 'date' ? 'date' : 'km'
  const [mode, setMode]         = useState(initMode)
  const [intervalKm, setIKm]    = useState(tracker.interval_type === 'date' ? (tracker.interval_km || 3) : (tracker.interval_km || 2000))
  const [intervalH, setIH]      = useState(tracker.interval_hours || 100)
  const [intervalM, setIM]      = useState(tracker.interval_type === 'date' ? (tracker.interval_km || 3) : 3)
  const [note, setNote]         = useState(tracker.note || '')
  const [indoor, setIndoor]     = useState(tracker.counts_indoor !== false)
  const [armed, setArmed]       = useState(false)

  function save() {
    // Beim EINSCHALTEN den aktuellen Rollenstand als Basis setzen, sonst
    // zaehlten alle bisherigen Rollen-Kilometer rueckwirkend mit und der
    // Tracker spraenge schlagartig weiter. Beim Ausschalten bleibt der Wert
    // stehen – er wird dann ohnehin nicht gelesen.
    // Beim AUSSCHALTEN den Indoor-Stand festhalten, sonst wuerden alle
    // bisher drinnen gefahrenen Kilometer rueckwirkend abgezogen.
    const ind = indoor
      ? { counts_indoor: true }
      : { counts_indoor: false, indoor_km_at_start: indoorKm }
    if (mode === 'h') {
      // Basis nur beim Umstellen AUF Stunden neu setzen – beim bloßen
      // Bearbeiten eines h-Trackers bleibt der Zähler erhalten.
      onSave({ interval_type: 'h', interval_hours: intervalH, interval_km: null,
        hours_at_start: tracker.interval_type === 'h' ? (tracker.hours_at_start ?? 0) : bikeHours, note, ...ind })
    } else if (mode === 'date') {
      onSave({ interval_type: 'date', interval_km: intervalM, interval_hours: null, note, ...ind })
    } else {
      onSave({ interval_type: 'km', interval_km: intervalKm, interval_hours: null, note, ...ind })
    }
  }

  return (
    <Sheet title={tracker.title} onClose={onClose}>
      {onDone && (
        <button className="et-done" onClick={onDone}>
          ✓ Erledigt – Zähler neu starten
          <small>Durchlauf wird mit Statistik in der Historie gespeichert</small>
        </button>
      )}
      <div className="ib">
        <div className="ib-lbl">Intervall-Typ</div>
        <div className="mode-row">
          <button className={`mode-btn ${mode === 'km' ? 'on' : ''}`} onClick={() => setMode('km')}>KM</button>
          <button className={`mode-btn ${mode === 'h' ? 'on' : ''}`} onClick={() => setMode('h')}>STUNDEN</button>
          <button className={`mode-btn ${mode === 'date' ? 'on' : ''}`} onClick={() => setMode('date')}>MONATE</button>
        </div>
      </div>
      <div className="ib">
        <div className="ib-lbl">Intervall</div>
        <div className="ib-edit">
          <input className="ib-num" type="number" inputMode="numeric"
            value={mode === 'km' ? intervalKm : mode === 'h' ? intervalH : intervalM}
            onChange={e => {
              const v = Number(e.target.value) || 0
              if (mode === 'km') setIKm(v)
              else if (mode === 'h') setIH(v)
              else setIM(v)
            }} />
          <span className="ib-unit">{mode === 'km' ? 'km' : mode === 'h' ? 'h' : intervalM === 1 ? 'Monat' : 'Monate'}</span>
        </div>
        {mode === 'km' && (
          <>
            <input type="range" min="100" max="20000" step="100" value={Math.min(intervalKm, 20000)} onChange={e => setIKm(Number(e.target.value))} />
            <div className="presets">
              {[1000, 2000, 4000, 6000, 12000].map(v => (
                <button key={v} className="preset" onClick={() => setIKm(v)}>{v.toLocaleString('de')}</button>
              ))}
            </div>
          </>
        )}
        {mode === 'h' && (
          <>
            <input type="range" min="10" max="500" step="5" value={Math.min(intervalH, 500)} onChange={e => setIH(Number(e.target.value))} />
            <div className="presets">
              {[25, 50, 100, 200, 300].map(v => (
                <button key={v} className="preset" onClick={() => setIH(v)}>{v}h</button>
              ))}
            </div>
          </>
        )}
        {mode === 'date' && (
          <>
            <input type="range" min="1" max="24" step="1" value={Math.min(intervalM, 24)} onChange={e => setIM(Number(e.target.value))} />
            <div className="presets">
              {[1, 3, 6, 12, 24].map(v => (
                <button key={v} className="preset" onClick={() => setIM(v)}>{v === 1 ? '1 Mo.' : `${v} Mo.`}</button>
              ))}
            </div>
          </>
        )}
        {mode === 'km' && (
          <label className="ib-indoor">
            <input type="checkbox" checked={indoor} onChange={e => setIndoor(e.target.checked)} />
            <span>
              Indoor mitzählen
              <em>Drinnen gefahrene Kilometer zählen auf diesen Tracker.
              Bei Kette und Antrieb sinnvoll; bei Bremsen, Reifen und Fahrwerk
              abschalten – die verschleißen auf der Rolle nicht.</em>
            </span>
          </label>
        )}
      </div>
      <div className="ib">
        <div className="ib-lbl">Notiz</div>
        <textarea className="ib-note" value={note} onChange={e => setNote(e.target.value)} placeholder="Produkt, Beobachtungen…" />
      </div>
      <BtnGreen onClick={save}>Speichern</BtnGreen>
      <BtnDelete armed={armed} onClick={() => armed ? onDelete() : (setArmed(true), setTimeout(() => setArmed(false), 3000))} />
      <style>{`
        .ib { margin-bottom: 11px; background: var(--panel2); border: 1px solid var(--line); padding: 15px; }
        .et-done { display:flex; flex-direction:column; align-items:flex-start; gap:3px; width:100%; text-align:left; background:color-mix(in srgb, var(--ok) 8%, transparent); border:1px solid color-mix(in srgb, var(--ok) 40%, transparent); color:var(--ok); padding:13px 14px; margin-bottom:16px; font-family:var(--sans); font-size:0.875rem; font-weight:800; letter-spacing:.5px; }
        .et-done small { font-family:var(--mono); font-size:0.65625rem; font-weight:400; color:var(--ink3); letter-spacing:.3px; }
        .ib-lbl { font-family: var(--mono); font-size: 0.6875rem; font-weight: 700; color: var(--ink3); text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 9px; }
        .mode-row { display: flex; gap: 6px; }
        .mode-btn { flex: 1; padding: 9px; font-family: var(--mono); font-size: 0.75rem; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; background: var(--panel); border: 1px solid var(--line); color: var(--ink2); }
        .mode-btn.on { background: var(--acc); border-color: var(--acc); color: var(--on-acc); }
        .ib-edit { display: flex; align-items: baseline; gap: 8px; margin-bottom: 12px; border-bottom: 1px solid var(--line); padding-bottom: 8px; margin-top: 10px; }
        .ib-num { background: none; border: none; outline: none; font-family: var(--sans); font-size: 2.125rem; font-weight: 900; letter-spacing: -1px; color: var(--ink1); width: 100%; padding: 0; }
        .ib-num::-webkit-outer-spin-button, .ib-num::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
        .ib-unit { font-family: var(--mono); font-size: 0.8125rem; color: var(--ink2); font-weight: 700; text-transform: uppercase; flex-shrink: 0; }
        input[type=range] { -webkit-appearance: none; width: 100%; height: 6px; background: var(--line); outline: none; }
        input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 22px; height: 22px; border-radius: 0; background: var(--acc); border: 2px solid var(--ink1); }
        .presets { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 11px; }
        .preset { padding: 7px 12px; font-family: var(--mono); font-size: 0.75rem; font-weight: 700; background: var(--panel); border: 1px solid var(--line); color: var(--ink2); }
        .ib-indoor { display:flex; align-items:flex-start; gap:10px; margin-top:16px; padding:12px; border:1px solid var(--line); background:var(--panel); cursor:pointer; }
        .ib-indoor input { width:18px; height:18px; flex-shrink:0; margin:1px 0 0; accent-color:var(--acc); }
        .ib-indoor span { font-family:var(--sans); font-size:0.8125rem; font-weight:800; color:var(--ink1); letter-spacing:.2px; display:flex; flex-direction:column; gap:4px; }
        .ib-indoor em { font-family:var(--mono); font-size:0.65625rem; font-weight:400; font-style:normal; color:var(--ink3); line-height:1.6; }
        .preset:active { border-color: var(--acc); color: var(--acc); }
        .ib-note { width: 100%; background: none; border: none; outline: none; font-size: 0.875rem; font-family: var(--mono); color: var(--ink1); resize: none; line-height: 1.6; min-height: 56px; }
        .ib-note::placeholder { color: var(--ink3); }
      `}</style>
    </Sheet>
  )
}

// ─── STYLES ────────────────────────────────────────────────
function DashStyles() {
  return <style>{`
    .loading { display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;gap:14px;font-family:var(--mono);font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--ink2);background:var(--bg0); }
    .spinner { width:38px;height:38px;border:3px solid var(--line);border-top-color:var(--acc);border-radius:50%;animation:spin .8s linear infinite; }
    @keyframes spin { to { transform:rotate(360deg); } }
    .dash { min-height:100vh;padding-bottom:120px; }
    .hdr { background:var(--bg2);border-bottom:1px solid var(--line);padding:calc(max(env(safe-area-inset-top),14px) + var(--top-guard)) 16px 12px;display:flex;align-items:center;justify-content:space-between;position:sticky;top:0;z-index:50; }
    .logo { display:flex;align-items:center;gap:10px; }
    .logo-icon { width:36px;height:36px;overflow:hidden;box-shadow:0 2px 6px rgba(8,16,34,.18); }
    .logo-icon svg { width:100%;height:100%;display:block; }
    .logo-text { color:var(--brand);display:flex;align-items:center; }
    .hdr-right { display:flex;align-items:center;gap:12px; }
    .streak { font-family:var(--mono);font-weight:700;font-size:0.875rem;color:var(--warn); }
    .bell-btn { position:relative;background:var(--panel2);border:1px solid var(--line);color:var(--ink2);padding:8px;display:flex; }
    .bell-btn svg { width:18px;height:18px; }
    .bell-badge { position:absolute;top:-6px;right:-6px;min-width:1em;min-height:1em;padding:2px 4px;background:var(--crit);color:#fff;border-radius:9px;font-family:var(--sans);font-size:0.625rem;font-weight:800;display:flex;align-items:center;justify-content:center; }
    .strava-btn { display:flex;align-items:center;gap:7px;background:var(--panel2);border:1px solid #5a3320;padding:8px 14px;font-family:var(--mono);font-weight:700;font-size:0.75rem;letter-spacing:1px;text-transform:uppercase;color:#ff8a5c; }
    .sdot { width:6px;height:6px;background:var(--strava); }
    .sdot.spin { animation:pulse 1s infinite; }
    @keyframes pulse { 50% { opacity:.3; } }
    .main { padding:16px 15px 0; }
    /* Auf breiten Schirmen wuerden die Karten sonst zu ueberlangen Streifen
       mit einem winzigen Balken am rechten Rand – zwei Spalten halten die
       Zeilen lesbar und fuellen die Flaeche sinnvoll. */
    @media (min-width: 780px) {
      .main { padding:18px 22px 0; }
      .tc-grid { display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); gap:0 12px; align-items:start; }
    }
    .status-banner { display:flex;gap:8px;margin-bottom:14px; }
    /* Kachelreihe: waagerecht scrollbar, damit auf dem Handy nichts
       gestaucht wird und auf dem Tablet alles nebeneinander Platz hat. */
    .wgt-row { display:flex;gap:8px;margin-bottom:14px;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch; }
    .wgt-row::-webkit-scrollbar { display:none; }
    .wgt { flex:0 0 auto;min-width:148px;max-width:220px;display:flex;flex-direction:column;gap:3px;text-align:left;
           background:var(--panel);border:1px solid var(--line);padding:11px 12px; }
    .wgt.crit { border-color:var(--crit); }
    .wgt.warn { border-color:color-mix(in srgb, var(--warn) 50%, transparent); }
    .wgt-l { font-family:var(--mono);font-size:0.5937rem;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:var(--ink3); }
    .wgt.crit .wgt-l { color:var(--crit); }
    .wgt.warn .wgt-l { color:var(--warn); }
    .wgt-v { font-family:var(--sans);font-size:0.875rem;font-weight:800;color:var(--ink1);letter-spacing:.2px;
             overflow:hidden;text-overflow:ellipsis;white-space:nowrap; }
    .wgt-s { font-family:var(--mono);font-size:0.625rem;color:var(--ink3);
             overflow:hidden;text-overflow:ellipsis;white-space:nowrap; }
    .sb-item { flex:1;padding:12px;font-family:var(--mono);font-weight:700;font-size:0.75rem;letter-spacing:.5px;text-transform:uppercase;display:flex;align-items:center;gap:7px;justify-content:center;border:1px solid;cursor:pointer; }
    button.sb-item { font-family:var(--mono); }
    .sb-item.crit { background:color-mix(in srgb, var(--crit) 8%, transparent);color:var(--crit);border-color:color-mix(in srgb, var(--crit) 35%, transparent); }
    .sb-item.warn { background:color-mix(in srgb, var(--warn) 8%, transparent);color:var(--warn);border-color:color-mix(in srgb, var(--warn) 35%, transparent); }
    .sb-num { font-family:var(--sans);font-size:1.125rem;font-weight:900; }
    .bike-chips { display:flex;gap:8px;overflow-x:auto;padding-bottom:6px;margin-bottom:14px; }
    .bchip { flex-shrink:0;padding:9px 15px;background:var(--panel);border:1px solid var(--line);font-family:var(--mono);font-size:0.8125rem;font-weight:700;letter-spacing:.5px;color:var(--ink2);white-space:nowrap; }
    .bchip.on { background:var(--acc);border-color:var(--acc);color: var(--on-acc); }
    .bchip.add { font-size:1rem;padding:9px 16px;color:var(--ink3); }
    .bike-hero { position:relative;background:linear-gradient(160deg, rgba(255,255,255,.07), rgba(255,255,255,.02));border:1px solid var(--line);padding:20px;margin-bottom:16px;cursor:pointer;overflow:hidden;clip-path:polygon(0 0, calc(100% - 20px) 0, 100% 20px, 100% 100%, 0 100%); }
    .bike-hero::before { content:"";position:absolute;inset:0;pointer-events:none;opacity:.5;background-image:linear-gradient(rgba(255,255,255,.03) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.03) 1px,transparent 1px);background-size:22px 22px; }
    .bike-hero:active { background:rgba(255,255,255,.02); }
    .bh-top { display:flex;align-items:flex-start;justify-content:space-between;margin-bottom:12px;position:relative; }
    .bh-type { background:color-mix(in srgb, var(--acc) 10%, transparent);color:var(--acc);font-family:var(--mono);font-weight:700;font-size:0.6875rem;letter-spacing:1.5px;text-transform:uppercase;padding:3px 10px;border:1px solid color-mix(in srgb, var(--acc) 35%, transparent); }
    .bh-detail { font-family:var(--mono);font-size:0.6875rem;font-weight:700;letter-spacing:.5px;text-transform:uppercase;color:var(--acc-soft); }
    .bh-name { font-family:var(--sans);font-size:1.5rem;font-weight:900;letter-spacing:1px;text-transform:uppercase;margin-bottom:10px;color:var(--ink1);position:relative; }
    .bh-km-row { display:flex;align-items:flex-end;gap:7px;position:relative; }
    .bh-km { font-family:var(--sans);font-size:3.125rem;font-weight:900;letter-spacing:-1px;line-height:.9;color:var(--ink1); }
    .bh-km-u { font-family:var(--mono);font-size:0.875rem;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--ink2);padding-bottom:7px; }
    .bh-strava { font-family:var(--mono);font-size:0.6875rem;color:var(--strava);font-weight:700;letter-spacing:.5px;margin-top:10px;position:relative; }
    .bh-health { margin-top:16px;position:relative; }
    .bh-health-meta { display:flex;justify-content:space-between;align-items:center;margin-bottom:5px; }
    .bh-health-lbl { font-family:var(--mono);font-size:0.625rem;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:var(--ink3); }
    .bh-health-val { font-family:var(--mono);font-size:0.625rem;font-weight:700;letter-spacing:1px;text-transform:uppercase; }
    .bh-hv-ok { color:var(--ok); }
    .bh-hv-warn { color:var(--warn); }
    .bh-hv-crit { color:var(--crit); }
    .bh-segs { display:flex;gap:3px; }
    .bh-seg { flex:1;height:3px; }
    .bh-seg-ok { background:var(--ok); }
    .bh-seg-warn { background:var(--warn); }
    .bh-seg-crit { background:var(--crit); }
    .sec-hdr { display:flex;align-items:center;gap:10px;margin-bottom:12px; }
    .sec-icon { width:28px;height:28px;background:color-mix(in srgb, var(--ok) 10%, transparent);border:1px solid color-mix(in srgb, var(--ok) 30%, transparent);display:flex;align-items:center;justify-content:center;font-size:0.875rem; }
    .sec-title { font-family:var(--sans);font-size:0.9375rem;font-weight:900;letter-spacing:2px;text-transform:uppercase;color:var(--ink1); }
    .sec-spacer { flex:1; }
    .sec-count { font-family:var(--mono);font-size:0.625rem;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:var(--ink3); }
    .sec-action { display:flex;align-items:center;gap:5px;font-family:var(--mono);font-size:0.6875rem;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--acc);background:color-mix(in srgb, var(--acc) 10%, transparent);border:1px solid color-mix(in srgb, var(--acc) 35%, transparent);padding:7px 12px;cursor:pointer; }
    .sec-action svg { width:14px;height:14px; }
    .sec-action:active { background:color-mix(in srgb, var(--acc) 20%, transparent); }
    .empty-actions { display:flex;flex-direction:column;gap:8px;margin-top:16px; }
    .ea-green { background:var(--acc);color: var(--on-acc);border:none;padding:14px;font-family:var(--sans);font-size:0.8125rem;font-weight:800;letter-spacing:1px;text-transform:uppercase; }
    .ea-strava { background:var(--strava);color:white;border:none;padding:14px;font-family:var(--sans);font-size:0.8125rem;font-weight:800;letter-spacing:1px;text-transform:uppercase; }
    .toast { position:fixed;bottom:140px;left:50%;transform:translateX(-50%);background:var(--panel);border:1px solid var(--acc);color:var(--ink1);padding:11px 22px;font-family:var(--mono);font-weight:500;font-size:0.8125rem;letter-spacing:.5px;z-index:1000; }
    .toast-undo { display:flex;align-items:center;gap:16px;padding:11px 14px 11px 18px; }
    .undo-btn { background:var(--acc);border:none;color: var(--on-acc);font-family:var(--sans);font-size:0.75rem;font-weight:800;letter-spacing:.5px;text-transform:uppercase;padding:7px 12px;cursor:pointer; }
    .undo-btn:active { background:var(--acc-d); }
  `}</style>
}
