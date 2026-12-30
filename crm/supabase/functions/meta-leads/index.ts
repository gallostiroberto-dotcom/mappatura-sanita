// Webhook di Meta Lead Ads (collegamento diretto della pagina Facebook).
// GET  = verifica dell'iscrizione (hub.challenge). POST = notifica "leadgen" firmata con l'app secret:
// la notifica contiene solo l'identificativo, i dati del lead si leggono dalla Graph API con il token della pagina.
// Secrets: META_APP_SECRET, META_VERIFY_TOKEN, META_PAGE_TOKEN (oppure META_PAGE_TOKEN_<id pagina> se le pagine sono più di una).
import { createClient } from 'npm:@supabase/supabase-js@2'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const GRAPH = 'https://graph.facebook.com'
type Obj = Record<string, unknown>
const str = (v: unknown, max = 300) => (v == null || typeof v === 'object' ? null : String(v).trim().slice(0, max) || null)
const text = (status: number, body: string) => new Response(body, { status, headers: { 'content-type': 'text/plain' } })

async function validSignature(raw: string, header: string | null, secret: string) {
  if (!header?.startsWith('sha256=')) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)))
  const expected = [...mac].map(b => b.toString(16).padStart(2, '0')).join('')
  const given = header.slice(7).toLowerCase()
  if (given.length !== expected.length) return false
  let diff = 0
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i)
  return diff === 0
}

function leadFrom(g: Obj, progetto_id: string) {
  const f: Record<string, string | null> = {}
  const extra: string[] = []
  for (const x of (Array.isArray(g.field_data) ? g.field_data : []) as Obj[]) {
    const name = String(x.name ?? '').toLowerCase()
    const v = str(Array.isArray(x.values) ? x.values[0] : x.values, 1000)
    f[name] = v
    if (v && !KNOWN.has(name)) extra.push(`${x.name}: ${v}`)
  }
  let nome = f.first_name ?? f.nome ?? null, cognome = f.last_name ?? f.cognome ?? null
  const full = f.full_name ?? f.nome_completo ?? f.name ?? null
  if (!nome && !cognome && full) { const i = full.indexOf(' '); nome = i < 0 ? full : full.slice(0, i); cognome = i < 0 ? null : full.slice(i + 1) }
  const created = Date.parse(String(g.created_time ?? ''))
  return {
    nome, cognome,
    telefono: f.phone_number ?? f.phone ?? f.telefono ?? null,
    email: f.email ?? null,
    citta: f.city ?? f.citta ?? f['città'] ?? null,
    // le risposte alle domande personalizzate del modulo finiscono nel messaggio
    messaggio: extra.join('\n').slice(0, 2000) || null,
    source: 'meta',
    campagna: str(g.campaign_name) ?? str(g.ad_name),
    form: str(g.form_id),
    external_id: str(g.id),
    progetto_id,
    ...(Number.isNaN(created) ? {} : { created_at: new Date(created).toISOString() }),
    raw: g,
  }
}
const KNOWN = new Set(['first_name', 'nome', 'last_name', 'cognome', 'full_name', 'nome_completo', 'name', 'phone_number', 'phone', 'telefono', 'email', 'city', 'citta', 'città'])

async function processLead(v: Obj) {
  const leadgen_id = str(v.leadgen_id), page_id = str(v.page_id)
  if (!leadgen_id || !/^\d+$/.test(leadgen_id)) return
  const done = async (stato: 'ok' | 'errore', errore: string | null, lead_id: string | null = null) => {
    await db.from('b2c_meta_eventi').upsert({ leadgen_id, page_id, form_id: str(v.form_id), stato, errore, lead_id }, { onConflict: 'leadgen_id' })
  }
  const { data: prev } = await db.from('b2c_meta_eventi').select('stato').eq('leadgen_id', leadgen_id).maybeSingle()
  if (prev?.stato === 'ok') return // Meta può ripetere la stessa notifica
  const { data: page } = await db.from('b2c_meta_pagine').select('progetto_id').eq('page_id', page_id ?? '').maybeSingle()
  if (!page) return done('errore', 'Pagina non abbinata a un progetto.')
  const token = Deno.env.get(`META_PAGE_TOKEN_${page_id}`) ?? Deno.env.get('META_PAGE_TOKEN')
  if (!token) return done('errore', 'Token della pagina non configurato.')
  let g: Obj
  try {
    const r = await fetch(`${GRAPH}/${leadgen_id}?fields=id,created_time,field_data,form_id,ad_name,campaign_name,platform`, { headers: { authorization: `Bearer ${token}` } })
    g = await r.json()
    if (!r.ok) return done('errore', `Graph API ${r.status}: ${str((g.error as Obj | undefined)?.message, 200) ?? 'errore'}`)
  } catch { return done('errore', 'Graph API non raggiungibile.') }
  const lead = leadFrom(g, page.progetto_id)
  if (!lead.telefono && !lead.email) return done('errore', 'Lead senza telefono né email.')
  const { data: dup } = await db.from('leads').select('id').eq('progetto_id', page.progetto_id).eq('source', 'meta').eq('external_id', leadgen_id).limit(1).maybeSingle()
  if (dup) return done('ok', null, dup.id)
  const { data, error } = await db.from('leads').insert(lead).select('id').single()
  if (error) return done('errore', 'Salvataggio del lead non riuscito.')
  return done('ok', null, data.id)
}

Deno.serve(async req => {
  const url = new URL(req.url)
  const verify = Deno.env.get('META_VERIFY_TOKEN'), secret = Deno.env.get('META_APP_SECRET')
  if (req.method === 'GET') {
    const ok = !!verify && url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === verify
    return ok ? text(200, url.searchParams.get('hub.challenge') ?? '') : text(403, 'Verifica non riuscita.')
  }
  if (req.method !== 'POST') return text(405, 'Metodo non consentito.')
  if (!secret) return text(503, 'Integrazione non configurata.')
  const raw = await req.text()
  if (raw.length > 200_000) return text(413, 'Richiesta troppo grande.')
  if (!(await validSignature(raw, req.headers.get('x-hub-signature-256'), secret))) return text(401, 'Firma non valida.')
  let body: Obj
  try { body = JSON.parse(raw) } catch { return text(400, 'Corpo non valido.') }
  if (body.object === 'page' && Array.isArray(body.entry))
    for (const e of body.entry as Obj[])
      for (const c of (Array.isArray(e.changes) ? e.changes : []) as Obj[])
        if (c.field === 'leadgen' && c.value && typeof c.value === 'object') await processLead(c.value as Obj)
  // Sempre 200 dopo una firma valida: gli errori restano nel registro eventi, Meta non deve ripetere all'infinito.
  return text(200, 'EVENT_RECEIVED')
})
