// Punto di ingresso unico per lead (Meta, Google Ads, form web, n8n) e chiamate dal centralino.
// POST /functions/v1/intake?type=lead|call  con chiave in header x-api-key (oppure ?key=... o google_key nel corpo).
import { createClient } from 'npm:@supabase/supabase-js@2'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, x-api-key', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const SOURCES = ['meta', 'google', 'web', 'n8n', 'telefono', 'altro']
type Obj = Record<string, unknown>

const json = (status: number, body: Obj) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } })
const str = (v: unknown, max = 300) => (v == null || typeof v === 'object' ? null : String(v).trim().slice(0, max) || null)
const pick = (o: Obj, keys: string[], max = 300) => { for (const k of keys) { const v = str(o[k], max); if (v) return v } return null }
const truthy = (v: unknown) => v === true || ['true', '1', 'si', 'sì', 'yes', 'on'].includes(String(v ?? '').toLowerCase())

async function sha256(s: string) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('')
}

// Stessa regola della funzione SQL private.norm_phone
function normPhone(p: string | null) {
  const d = (p ?? '').replace(/\D/g, '')
  if (!d) return null
  if (d.startsWith('00')) return d.slice(2)
  if (d.length >= 6 && d.length <= 11 && (d[0] === '3' || d[0] === '0')) return '39' + d
  return d
}

/** Appiattisce i formati di Google Ads (user_column_data) e Meta Lead Ads (field_data). */
function flatten(b: Obj): Obj {
  const out: Obj = { ...b }
  if (Array.isArray(b.user_column_data))
    for (const c of b.user_column_data as Obj[]) out[String(c.column_id ?? c.column_name ?? '').toLowerCase()] = c.string_value
  if (Array.isArray(b.field_data))
    for (const f of b.field_data as Obj[]) out[String(f.name ?? '').toLowerCase()] = Array.isArray(f.values) ? f.values[0] : f.values
  return out
}

type Key = { source: string; sede: string | null; progetto_id: string | null; azienda_id: string | null }

function leadFrom(b: Obj, key: Key) {
  const f = flatten(b)
  let nome = pick(f, ['nome', 'first_name', 'firstname', 'given_name'])
  let cognome = pick(f, ['cognome', 'last_name', 'lastname', 'family_name'])
  const full = pick(f, ['full_name', 'nome_completo', 'name', 'nominativo'])
  if (!nome && !cognome && full) { const i = full.indexOf(' '); nome = i < 0 ? full : full.slice(0, i); cognome = i < 0 ? null : full.slice(i + 1) }
  const asked = str(b.source)?.toLowerCase()
  const source = asked && SOURCES.includes(asked) ? asked
    : Array.isArray(b.user_column_data) ? 'google' : Array.isArray(b.field_data) || b.leadgen_id ? 'meta' : key.source
  const privacy = truthy(f.consenso_privacy ?? f.privacy ?? f.privacy_consent)
  const marketing = truthy(f.consenso_marketing ?? f.marketing ?? f.marketing_consent)
  return {
    nome, cognome,
    telefono: pick(f, ['telefono', 'phone_number', 'phone', 'cellulare', 'mobile', 'tel']),
    email: pick(f, ['email', 'e-mail', 'mail']),
    sede: pick(f, ['sede', 'struttura', 'location', 'clinic']) ?? key.sede,
    prestazione: pick(f, ['prestazione', 'servizio', 'service', 'specialita', 'interesse']),
    messaggio: pick(f, ['messaggio', 'message', 'note', 'richiesta'], 2000),
    source,
    campagna: pick(f, ['campagna', 'campaign_name', 'campaign', 'campaign_id', 'utm_campaign']),
    form: pick(f, ['form', 'form_name', 'form_id']),
    external_id: pick(f, ['external_id', 'lead_id', 'leadgen_id', 'id']),
    consenso_privacy: privacy, consenso_marketing: marketing,
    consenso_at: privacy || marketing ? new Date().toISOString() : null,
    progetto_id: key.progetto_id,
    raw: b,
  }
}

async function handleLead(b: Obj, key: Key) {
  const lead = leadFrom(b, key)
  if (!lead.telefono && !lead.email) return json(422, { error: 'Serve almeno un telefono o un indirizzo email.' })
  if (lead.external_id) {
    // stesso identificativo dalla stessa fonte nello stesso progetto: è un nuovo invio dello stesso lead
    let dup = db.from('leads').select('id').eq('source', lead.source).eq('external_id', lead.external_id)
    dup = key.progetto_id ? dup.eq('progetto_id', key.progetto_id) : dup.is('progetto_id', null)
    const { data } = await dup.limit(1).maybeSingle()
    if (data) return json(200, { ok: true, lead_id: data.id, duplicate: true })
  }
  const { data, error } = await db.from('leads').insert(lead).select('id').single()
  if (error) return json(500, { error: 'Salvataggio non riuscito.' })
  return json(200, { ok: true, lead_id: data.id })
}

/** Converte l'evento webhook di Aircall (resource "call") nel formato comune delle chiamate. */
function fromAircall(b: Obj): Obj | null {
  const d = b.data as Obj | undefined
  if (b.resource !== 'call' || !d || typeof d !== 'object') return null
  const user = (d.user ?? {}) as Obj
  const ts = Number(d.started_at)
  return {
    direction: d.direction === 'inbound' ? 'in' : 'out',
    telefono: d.raw_digits,
    started_at: Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000).toISOString() : undefined,
    duration_sec: d.duration,
    esito: d.answered_at ? 'Risposta' : str(d.missed_call_reason) ?? 'Nessuna risposta',
    recording_url: str(d.recording, 1000) ?? str(d.voicemail, 1000),
    provider: 'aircall',
    call_id: d.id != null ? `aircall-${d.id}` : undefined,
    agente: user.name ?? user.email,
  }
}

async function handleCall(b: Obj, key: Key) {
  const dirRaw = (str(b.direction ?? b.direzione) ?? '').toLowerCase()
  const direction = dirRaw.startsWith('in') || dirRaw.startsWith('entr') ? 'in' : 'out'
  const telefono = pick(b, ['telefono', 'phone', 'numero', direction === 'in' ? 'from' : 'to', 'caller', 'customer_number'])
  const norm = normPhone(telefono)
  if (!norm) return json(422, { error: 'Numero di telefono del contatto mancante.' })
  const recording = pick(b, ['recording_url', 'registrazione', 'recording'], 1000)
  if (recording && !recording.startsWith('https://')) return json(422, { error: 'recording_url deve essere un indirizzo https.' })
  const started = Date.parse(String(b.started_at ?? b.start_time ?? b.inizio ?? ''))
  const dur = Number(b.duration_sec ?? b.duration ?? b.durata)

  // L'abbinamento per numero resta dentro l'azienda della chiave: lo stesso paziente può esistere in aziende diverse.
  let find = db.from('leads').select('id').eq('telefono_norm', norm)
  find = key.azienda_id ? find.eq('azienda_id', key.azienda_id) : find.is('azienda_id', null)
  let { data: lead } = await find.order('created_at', { ascending: false }).limit(1).maybeSingle()
  let created = false
  if (!lead) {
    const ins = await db.from('leads').insert({ telefono, source: 'telefono', sede: pick(b, ['sede']) ?? key.sede, stato: 'Nuovo', progetto_id: key.progetto_id, raw: { origine: 'chiamata' } }).select('id').single()
    if (ins.error) return json(500, { error: 'Salvataggio non riuscito.' })
    lead = ins.data; created = true
  }
  const call = {
    lead_id: lead!.id, direction, telefono,
    started_at: new Date(Number.isNaN(started) ? Date.now() : started).toISOString(),
    duration_sec: Number.isFinite(dur) && dur >= 0 ? Math.round(dur) : null,
    esito: pick(b, ['esito', 'outcome', 'status', 'disposition']),
    recording_url: recording, provider: pick(b, ['provider', 'centralino']),
    external_id: pick(b, ['external_id', 'call_id', 'uuid', 'id']),
    agente: pick(b, ['agente', 'agent', 'operatore', 'user', 'extension']), note: pick(b, ['note', 'notes'], 2000),
  }
  // Il centralino può inviare prima la chiamata e poi la registrazione: stesso external_id, la riga viene aggiornata.
  const q = call.external_id
    ? db.from('lead_calls').upsert(call, { onConflict: 'external_id' }).select('id').single()
    : db.from('lead_calls').insert(call).select('id').single()
  const { data, error } = await q
  if (error) return json(500, { error: 'Salvataggio non riuscito.' })
  return json(200, { ok: true, call_id: data.id, lead_id: lead!.id, lead_created: created })
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS })
  if (req.method !== 'POST') return json(405, { error: 'Metodo non consentito.' })
  const text = await req.text()
  if (text.length > 60_000) return json(413, { error: 'Richiesta troppo grande.' })
  let body: Obj
  try { body = JSON.parse(text); if (!body || typeof body !== 'object' || Array.isArray(body)) throw 0 } catch { return json(400, { error: 'Corpo JSON non valido.' }) }

  const url = new URL(req.url)
  const provided = req.headers.get('x-api-key') ?? url.searchParams.get('key') ?? str(body.google_key, 200)
  if (!provided) return json(401, { error: 'Chiave mancante.' })
  const { data: row } = await db.from('integration_keys').select('id,source,sede,active,progetto_id').eq('key_hash', await sha256(provided)).maybeSingle()
  if (!row || !row.active) return json(401, { error: 'Chiave non valida.' })
  let azienda_id: string | null = null
  if (row.progetto_id) azienda_id = (await db.from('b2c_progetti').select('azienda_id').eq('id', row.progetto_id).maybeSingle()).data?.azienda_id ?? null
  const key: Key & { id: string } = { ...row, azienda_id }
  delete body.google_key
  await db.from('integration_keys').update({ last_used_at: new Date().toISOString() }).eq('id', key.id)

  // Aircall: si registrano solo le chiamate concluse; gli altri eventi e i numeri anonimi ricevono 200,
  // perché Aircall disattiva il webhook dopo errori ripetuti.
  if (body.resource === 'call' && body.data) {
    const call = fromAircall(body)
    if (body.event !== 'call.ended' || !call || !normPhone(str(call.telefono))) return json(200, { ok: true, ignored: true })
    return handleCall(call, key)
  }
  if (typeof body.resource === 'string' && typeof body.event === 'string' && body.data) return json(200, { ok: true, ignored: true })

  const type = url.searchParams.get('type') ?? (body.recording_url || body.call_id || body.duration != null || body.duration_sec != null ? 'call' : 'lead')
  return type === 'call' ? handleCall(body, key) : handleLead(body, key)
})
