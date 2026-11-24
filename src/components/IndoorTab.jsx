import { useState, useEffect } from 'react'
import { getTrackers, updateTracker, getIndoorKmByBike } from '../lib/data'
import { fmtKm } from '../lib/helpers'

// Indoor am Rad – eine einzige Frage, einmal beantwortet.
//
// Welches Rad gefahren wurde und ob es drinnen war, weiß Strava bereits:
// die Ausrüstung an der Aktivität und sport_type = VirtualRide. Die App
// fragt deshalb nichts über den aktuellen Zustand ab, sondern nur, was
// dauerhaft gilt: Die Kette verschleißt drinnen, die Bremsbeläge nicht.
//
// Gezählt wird ohnehin alles – bikes.km kommt vom Strava-Odometer. Ein
// fehlender Haken zieht den Indoor-Anteil wieder ab.

export default function IndoorTab({ bike, user, onChanged }) {
  const [trackers, setTrackers] = useState([])
  const [indoorKm, setIndoorKm] = useState(0)
  const [loading, setLoading]   = useState(true)
  const [busy, setBusy]         = useState('')
  const [err, setErr]           = useState('')

  async function load() {
    const [tr, ind] = await Promise.all([
      getTrackers(user.id).catch(() => []),
      getIndoorKmByBike(user.id).catch(() => ({})),
    ])
    setTrackers(tr.filter(t => t.bike_id === bike.id))
    setIndoorKm(ind[bike.id] || 0)
  }
  useEffect(() => { load().catch(() => {}).finally(() => setLoading(false)) }, [bike.id])

  async function toggle(t) {
    setBusy(t.id); setErr('')
    try {
      // Beim AUSSCHALTEN den aktuellen Indoor-Stand festhalten. Ohne das
      // würden alle bisher drinnen gefahrenen Kilometer rückwirkend
      // abgezogen und der Tracker spränge nach hinten.
      const an = t.counts_indoor === false
      await updateTracker(t.id, an
        ? { counts_indoor: true }
        : { counts_indoor: false, indoor_km_at_start: indoorKm })
      await load()
      onChanged?.()
    } catch (e) { setErr(e?.message || 'Konnte nicht gespeichert werden') }
    finally { setBusy('') }
  }

  if (loading) return <div className="tab-body"><div className="in-note">Lade…</div></div>

  const km    = trackers.filter(t => t.interval_type === 'km')
  const other = trackers.filter(t => t.interval_type !== 'km')

  return (
    <div className="tab-body">
      <div className="in-card">
        <div className="in-card-l">Drinnen gefahren</div>
        <div className="in-card-v">{fmtKm(indoorKm)} <span className="in-card-u">km</span></div>
        <div className="in-card-s">
          Erkannt an Strava: Jede Einheit, die dort als Indoor-Fahrt geführt wird
          und diesem Rad zugeordnet ist.
        </div>
      </div>

      <div className="in-lbl">Was zählt Indoor mit?</div>
      {km.length === 0 ? (
        <div className="in-note">Dieses Rad hat keine km-Tracker.</div>
      ) : km.map(t => {
        const an = t.counts_indoor !== false
        return (
          <button key={t.id} className={`in-row ${an ? 'on' : ''}`}
            disabled={busy === t.id} onClick={() => toggle(t)}>
            <span className="in-box">{an ? '✓' : ''}</span>
            <span className="in-main">
              {t.icon} {t.title}
              <em>alle {fmtKm(t.interval_km)} km{an ? '' : ' · Indoor wird abgezogen'}</em>
            </span>
          </button>
        )
      })}

      {other.length > 0 && (
        <div className="in-note in-foot">
          Nicht aufgeführt: {other.map(t => t.title).join(', ')}. Diese laufen nach
          Kalender bzw. Fahrzeit. Die Fahrzeit drinnen zählt immer mit – der
          Powermeter läuft auf der Rolle schließlich auch.
        </div>
      )}
      {err && <div className="in-err">{err}</div>}

      <style>{`
        .in-note { border:1px dashed var(--line); padding:14px; font-family:var(--mono); font-size:0.6875rem; color:var(--ink3); line-height:1.75; margin-bottom:16px; }
        .in-foot { margin-top:18px; margin-bottom:0; }
        .in-lbl { font-family:var(--mono); font-size:0.65625rem; font-weight:700; letter-spacing:1.5px; text-transform:uppercase; color:var(--ink3); margin:22px 2px 10px; }
        .in-card { border:1px solid var(--line); background:var(--panel); padding:16px; }
        .in-card-l { font-family:var(--mono); font-size:0.625rem; font-weight:700; letter-spacing:1.5px; text-transform:uppercase; color:var(--ink3); margin-bottom:8px; }
        .in-card-v { font-family:var(--sans); font-size:1.75rem; font-weight:800; color:var(--ink1); letter-spacing:-.5px; }
        .in-card-u { font-size:0.875rem; color:var(--ink2); }
        .in-card-s { font-family:var(--mono); font-size:0.65625rem; color:var(--ink3); line-height:1.7; margin-top:8px; }
        .in-row { width:100%; display:flex; align-items:center; gap:12px; text-align:left; background:var(--panel2); border:1px solid var(--line); padding:11px 12px; margin-bottom:5px; }
        .in-row.on { border-color:color-mix(in srgb, var(--acc) 45%, transparent); }
        .in-box { flex-shrink:0; width:22px; height:22px; border:1px solid var(--line); display:flex; align-items:center; justify-content:center; font-size:0.75rem; color:var(--on-acc); background:var(--panel2); }
        .in-row.on .in-box { background:var(--acc); border-color:var(--acc); }
        .in-main { flex:1; min-width:0; display:flex; flex-direction:column; gap:3px; font-family:var(--sans); font-size:0.8125rem; font-weight:800; color:var(--ink1); letter-spacing:.2px; }
        .in-main em { font-family:var(--mono); font-size:0.65625rem; font-weight:400; font-style:normal; color:var(--ink3); }
        .in-err { margin-top:12px; border:1px solid var(--crit); color:var(--crit); padding:10px 12px; font-family:var(--mono); font-size:0.6875rem; }
      `}</style>
    </div>
  )
}
