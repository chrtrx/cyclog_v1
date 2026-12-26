// ═══════════════════════════════════════════════════════════
// Supabase Edge Function: strava-sync  (FINALE VERSION)
// Holt aktive Outdoor-Bikes von Strava, legt sie automatisch an
// und aktualisiert die km-Stände. Indoor (Zwift Hub) wird übersprungen.
// frame_type wird als TEXT behandelt (so liefert Strava es wirklich).
// ═══════════════════════════════════════════════════════════

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const CLIENT_ID = Deno.env.get('STRAVA_CLIENT_ID')!
const CLIENT_SECRET = Deno.env.get('STRAVA_CLIENT_SECRET')!

// Strava liefert frame_type als Text: "Road", "Mtb", "Gravel", "Cross", "TimeTrial"
function mapType(frameType: string | undefined, name: string): string {
  const n = (name || '').toLowerCase()
  if (n.includes('gravel')) return 'Gravel'
  const ft = (frameType || '').toLowerCase()
  if (ft === 'mtb') return 'MTB'
  if (ft === 'gravel') return 'Gravel'
  if (ft === 'cross') return 'Gravel'
  if (ft === 'timetrial') return 'Zeitfahrrad'
  if (ft === 'road') return 'Rennrad'
  return 'Rennrad'
}
function iconFor(type: string): string {
  if (type === 'MTB') return '🏔️'
  if (type === 'Gravel') return '🪨'
  if (type === 'Rennrad') return '⚡'
  if (type === 'Zeitfahrrad') return '🚀'
  return '🚴'
}
function isIndoor(name: string): boolean {
  const n = (name || '').toLowerCase()
  return n.includes('zwift') || n.includes('hub') || n.includes('indoor') ||
         n.includes('trainer') || n.includes('rolle')
}

// Wer ruft auf? Die Nutzer-ID kommt aus der geprüften Anmeldung, nie aus der Anfrage.
const bearer = (req: Request) => (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
async function signedInUser(supabase: any, token: string): Promise<string | null> {
  if (!token) return null
  const { data, error } = await supabase.auth.getUser(token)
  return error ? null : data?.user?.id ?? null
}
const denied = () => new Response(
  JSON.stringify({ error: 'Bitte neu anmelden' }),
  { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
)
// Webhook und täglicher Abgleich rufen mit dem Service-Schlüssel auf und dürfen den Nutzer nennen.
async function isService(token: string): Promise<boolean> {
  if (!token) return false
  if (token === Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')) return true
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    if (JSON.parse(atob(part)).role !== 'service_role') return false
    // Der Inhalt allein beweist nichts: Nur ein echter Schlüssel darf Nutzer auflisten
    const { error } = await createClient(Deno.env.get('SUPABASE_URL')!, token).auth.admin.listUsers({ page: 1, perPage: 1 })
    return !error
  } catch { return false }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const body = await req.json().catch(() => ({}))
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    )
    const token = bearer(req)
    const userId = await isService(token) ? body?.userId : await signedInUser(supabase, token)
    if (!userId) return denied()
    console.log('SYNC START userId=', userId)

    // Token laden
    const { data: tok } = await supabase
      .from('strava_tokens').select('*').eq('user_id', userId).single()
    if (!tok) throw new Error('Keine Strava-Verbindung (kein Token in DB)')

    // Token erneuern falls abgelaufen
    let accessToken = tok.access_token
    if (tok.expires_at < Math.floor(Date.now() / 1000)) {
      const refreshRes = await fetch('https://www.strava.com/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: CLIENT_ID, client_secret: CLIENT_SECRET,
          grant_type: 'refresh_token', refresh_token: tok.refresh_token,
        }),
      })
      const fresh = await refreshRes.json()
      accessToken = fresh.access_token
      await supabase.from('strava_tokens').update({
        access_token: fresh.access_token,
        refresh_token: fresh.refresh_token,
        expires_at: fresh.expires_at,
      }).eq('user_id', userId)
    }

    // Athleten-Profil holen (enthält bikes mit id + name + frame_type)
    const athRes = await fetch('https://www.strava.com/api/v3/athlete', {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    const athlete = await athRes.json()
    console.log('ATHLETE status=', athRes.status, 'bikes=', JSON.stringify(athlete.bikes || 'LEER'))

    const bikes = (athlete.bikes || [])
      .filter((b: any) => !b.retired)
      .filter((b: any) => !isIndoor(b.name))

    if (!bikes.length) {
      // Kein Rad → fast immer fehlende Berechtigung profile:read_all
      throw new Error('Strava liefert keine Räder. Bitte Verbindung trennen und mit Berechtigung "profile:read_all" neu verbinden.')
    }

    // Vorhandene Strava-Bikes dieses Users
    const { data: existing } = await supabase
      .from('bikes').select('id, strava_gear_id').eq('user_id', userId)
    const known = new Set((existing || []).map((e: any) => e.strava_gear_id).filter(Boolean))

    let imported = 0, updated = 0
    for (const b of bikes) {
      // genaue Distanz aus Gear-Detail
      const gearRes = await fetch(`https://www.strava.com/api/v3/gear/${b.id}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      const gear = await gearRes.json()
      const km = Math.round((gear.distance || b.distance || 0) / 1000)
      const type = mapType(b.frame_type, b.name)

      if (known.has(b.id)) {
        await supabase.from('bikes').update({ km })
          .eq('user_id', userId).eq('strava_gear_id', b.id)
        updated++
      } else {
        const { error: insErr } = await supabase.from('bikes').insert({
          user_id: userId, strava_gear_id: b.id,
          name: (b.name || 'Bike').trim(), type, icon: iconFor(type), km,
        })
        if (insErr) console.log('INSERT FEHLER:', insErr.message)
        else imported++
      }
    }
    console.log('FERTIG imported=', imported, 'updated=', updated)

    await supabase.from('profiles')
      .update({ last_sync: new Date().toISOString() })
      .eq('user_id', userId)

    return new Response(
      JSON.stringify({ ok: true, imported, updated, total: bikes.length }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (err) {
    console.log('SYNC ERROR:', err.message)
    return new Response(
      JSON.stringify({ error: err.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
