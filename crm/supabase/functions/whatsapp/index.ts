// WhatsApp Cloud API di Meta, collegamento diretto.
// GET  = verifica dell'iscrizione al webhook (hub.challenge).
// POST firmato da Meta (X-Hub-Signature-256) = messaggi in arrivo e stati di consegna.
// POST con x-cron-key = esecuzione della coda degli automatismi (pianificatore del database).
// POST con il token dell'utente = invio manuale dalla chat del CRM.
// Secrets: META_APP_SECRET, META_VERIFY_TOKEN, WA_TOKEN (oppure WA_TOKEN_<phone number id> se i numeri sono più di uno).
import { createClient } from 'npm:@supabase/supabase-js@2'

const URL_ = Deno.env.get('SUPABASE_URL')!
const db = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const GRAPH = 'https://graph.facebook.com/v21.0'
type Obj = Record<string, unknown>
const str = (v: unknown, max = 300) => (v == null || typeof v === 'object' ? null : String(v).trim().slice(0, max) || null)
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type', 'access-control-allow-methods': 'POST, OPTIONS' }
const text = (status: number, body: string) => new Response(body, { status, headers: { 'content-type': 'text/plain' } })
const json = (status: number, body: Obj) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...CORS } })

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

interface Numero { phone_number_id: string; progetto_id: string; numero: string | null; booking_url: string | null }
interface LeadRow { id: string; progetto_id: string; nome: string | null; cognome: string | null; telefono_norm: string | null; operatore: string | null; stage_id: string | null; consenso_marketing: boolean; wa_optout: boolean }
interface Tpl { id: string; nome_meta: string; lingua: string | null; stato: string | null; corpo: string | null }
const LEAD_COLS = 'id,progetto_id,nome,cognome,telefono_norm,operatore,stage_id,consenso_marketing,wa_optout'

/** Valori dei segnaposto del template, nell'ordine in cui compaiono nel testo. Un valore mancante blocca l'invio. */
async function parametri(t: Tpl, lead: LeadRow, n: Numero): Promise<{ params: Obj[]; testo: string } | { errore: string }> {
  const nomi = [...new Set([...(t.corpo ?? '').matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map(m => m[1]))]
  const val: Record<string, string | null> = { nome: lead.nome, '1': lead.nome, nome_completo: [lead.nome, lead.cognome].filter(Boolean).join(' ') || null, booking: n.booking_url, booking_link: n.booking_url, numero: n.numero }
  if (nomi.includes('advisor')) {
    const { data } = await db.from('b2c_operatori').select('nome,email,alias').eq('progetto_id', lead.progetto_id)
    const k = (lead.operatore ?? '').trim().toLowerCase()
    const o = (data ?? []).find(x => [x.nome, x.email, ...(x.alias ?? [])].some((a: string | null) => a && a.trim().toLowerCase() === k))
    val.advisor = o ? String(o.nome).split(' ')[0] : null
  }
  if (nomi.some(x => ['data', 'ora', 'appuntamento_data', 'appuntamento_ora'].includes(x))) {
    const { data } = await db.from('b2c_appuntamenti').select('inizio').eq('lead_id', lead.id).neq('stato', 'cancelled').gte('inizio', new Date().toISOString()).order('inizio').limit(1).maybeSingle()
    if (data) {
      const d = new Date(data.inizio)
      val.data = val.appuntamento_data = d.toLocaleDateString('it-IT', { timeZone: 'Europe/Rome', weekday: 'long', day: 'numeric', month: 'long' })
      val.ora = val.appuntamento_ora = d.toLocaleTimeString('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' })
    }
  }
  const manca = nomi.find(x => !val[x])
  if (manca) return { errore: `Segnaposto senza valore: ${manca}.` }
  const named = nomi.some(x => !/^\d+$/.test(x))
  return {
    params: nomi.map(x => ({ type: 'text', text: val[x], ...(named ? { parameter_name: x } : {}) })),
    testo: (t.corpo ?? '').replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, x: string) => val[x] ?? ''),
  }
}

/** Invia un template o un testo libero e registra il messaggio. Restituisce null se inviato, altrimenti il motivo. */
async function invia(lead: LeadRow, what: { template: Tpl } | { testo: string }, causa: 'manuale' | 'automatismo', by_user: string | null): Promise<string | null> {
  const fail = async (errore: string, registra = true) => {
    if (registra) await db.from('b2c_wa_messaggi').insert({ progetto_id: lead.progetto_id, lead_id: lead.id, direzione: 'out', tipo: 'template' in what ? 'template' : 'testo', testo: 'testo' in what ? what.testo : null, template_nome: 'template' in what ? what.template.nome_meta : null, stato: 'errore', errore, causa, by_user })
    return errore
  }
  if (lead.wa_optout) return fail('Il lead ha chiesto di non essere più contattato (STOP).', false)
  if (!lead.telefono_norm) return fail('Lead senza numero di telefono.', false)
  const { data: n } = await db.from('b2c_wa_numeri').select('phone_number_id,progetto_id,numero,booking_url').eq('progetto_id', lead.progetto_id).order('created_at').limit(1).maybeSingle()
  if (!n) return fail('Nessun numero WhatsApp abbinato al progetto.', false)
  const token = Deno.env.get(`WA_TOKEN_${n.phone_number_id}`) ?? Deno.env.get('WA_TOKEN')
  if (!token) return fail('WhatsApp non configurato: manca il token.', false)
  let payload: Obj, testo: string, template_nome: string | null = null
  if ('template' in what) {
    const t = what.template
    if (t.stato !== 'Approvato') return fail(`Il template ${t.nome_meta} non è approvato.`, false)
    const p = await parametri(t, lead, n)
    if ('errore' in p) return fail(p.errore)
    testo = p.testo; template_nome = t.nome_meta
    payload = { type: 'template', template: { name: t.nome_meta, language: { code: t.lingua ?? 'it' }, components: p.params.length ? [{ type: 'body', parameters: p.params }] : [] } }
  } else {
    testo = what.testo
    payload = { type: 'text', text: { body: testo, preview_url: false } }
  }
  try {
    const r = await fetch(`${GRAPH}/${n.phone_number_id}/messages`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to: lead.telefono_norm, ...payload }) })
    const g = await r.json() as Obj
    if (!r.ok) return fail(`WhatsApp ${r.status}: ${str((g.error as Obj | undefined)?.message, 200) ?? 'errore'}`)
    const wa_id = str(((g.messages as Obj[] | undefined) ?? [])[0]?.id)
    await db.from('b2c_wa_messaggi').insert({ progetto_id: lead.progetto_id, lead_id: lead.id, direzione: 'out', tipo: template_nome ? 'template' : 'testo', testo, template_nome, wa_id, stato: 'inviato', causa, by_user })
    return null
  } catch { return fail('WhatsApp non raggiungibile.') }
}

const AVANZA: Record<string, string[]> = { delivered: ['consegnato', 'inviato'], read: ['letto', 'inviato', 'consegnato'] }
async function webhook(value: Obj) {
  const pnid = str((value.metadata as Obj | undefined)?.phone_number_id)
  for (const s of (Array.isArray(value.statuses) ? value.statuses : []) as Obj[]) {
    const id = str(s.id), st = str(s.status)
    if (!id || !st) continue
    if (st === 'failed') await db.from('b2c_wa_messaggi').update({ stato: 'errore', errore: str(((s.errors as Obj[] | undefined) ?? [])[0]?.title, 200) ?? 'Consegna non riuscita.' }).eq('wa_id', id)
    else if (st === 'delivered' || st === 'read') await db.from('b2c_wa_messaggi').update({ stato: AVANZA[st][0] }).eq('wa_id', id).in('stato', AVANZA[st].slice(1))
  }
  const msgs = (Array.isArray(value.messages) ? value.messages : []) as Obj[]
  if (!msgs.length || !pnid) return
  const { data: n } = await db.from('b2c_wa_numeri').select('progetto_id').eq('phone_number_id', pnid).maybeSingle()
  if (!n) return
  const profilo = str((((value.contacts as Obj[] | undefined) ?? [])[0]?.profile as Obj | undefined)?.name, 120)
  for (const m of msgs) {
    const from = str(m.from, 20), wa_id = str(m.id)
    if (!from || !/^\d{6,15}$/.test(from) || !wa_id) continue
    const { data: gia } = await db.from('b2c_wa_messaggi').select('id').eq('wa_id', wa_id).maybeSingle()
    if (gia) continue // Meta può ripetere la stessa notifica
    const body = str((m.text as Obj | undefined)?.body, 4000) ?? str((m.button as Obj | undefined)?.text, 500) ?? str(((m.interactive as Obj | undefined)?.button_reply as Obj | undefined)?.title, 500)
    let { data: lead } = await db.from('leads').select('id').eq('progetto_id', n.progetto_id).eq('telefono_norm', from).order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (!lead) {
      // numero sconosciuto: chi scrive diventa un nuovo lead del progetto
      const i = profilo?.indexOf(' ') ?? -1
      const ins = await db.from('leads').insert({ nome: profilo && i > 0 ? profilo.slice(0, i) : profilo, cognome: profilo && i > 0 ? profilo.slice(i + 1) : null, telefono: `+${from}`, source: 'whatsapp', external_id: `wa:${from}`, progetto_id: n.progetto_id, messaggio: body }).select('id').single()
      if (ins.error) {
        const again = await db.from('leads').select('id').eq('progetto_id', n.progetto_id).eq('source', 'whatsapp').eq('external_id', `wa:${from}`).maybeSingle()
        if (!again.data) continue
        lead = again.data
      } else lead = ins.data
    }
    await db.from('b2c_wa_messaggi').insert({ progetto_id: n.progetto_id, lead_id: lead!.id, direzione: 'in', tipo: body ? 'testo' : 'altro', testo: body ?? `[${str(m.type, 30) ?? 'messaggio'}]`, wa_id, stato: 'ricevuto', causa: 'ingresso' })
    if (body && /^\s*stop\s*[.!]?\s*$/i.test(body)) await db.from('leads').update({ wa_optout: true }).eq('id', lead!.id)
    // una risposta del lead ferma gli invii automatici ancora in attesa
    await db.from('b2c_wa_coda').update({ stato: 'saltato', esito: 'Il lead ha risposto.', eseguito_at: new Date().toISOString() }).eq('lead_id', lead!.id).eq('stato', 'attesa')
  }
}

async function coda() {
  const { data: presi } = await db.from('b2c_wa_coda').update({ stato: 'in_corso' }).eq('stato', 'attesa').lte('esegui_at', new Date().toISOString()).select('id,regola_id,lead_id').limit(25)
  let inviati = 0
  for (const c of presi ?? []) {
    const fine = (stato: string, esito: string | null) => db.from('b2c_wa_coda').update({ stato, esito, eseguito_at: new Date().toISOString() }).eq('id', c.id)
    const [{ data: r }, { data: lead }] = await Promise.all([
      db.from('b2c_wa_regole').select('attivo,stage_id,richiede_consenso,b2c_template(id,nome_meta,lingua,stato,corpo)').eq('id', c.regola_id).maybeSingle(),
      db.from('leads').select(LEAD_COLS).eq('id', c.lead_id).maybeSingle(),
    ])
    const t = r?.b2c_template as unknown as Tpl | null
    if (!r || !lead || !t) { await fine('saltato', 'Regola o lead non più presenti.'); continue }
    if (!r.attivo) { await fine('saltato', 'Regola disattivata.'); continue }
    if (lead.stage_id !== r.stage_id) { await fine('saltato', 'Il lead ha cambiato fase prima dell\'invio.'); continue }
    if (r.richiede_consenso && !lead.consenso_marketing) { await fine('saltato', 'Manca il consenso marketing.'); continue }
    const err = await invia(lead as LeadRow, { template: t }, 'automatismo', null)
    await fine(err ? 'errore' : 'inviato', err)
    if (!err) inviati++
  }
  return { presi: presi?.length ?? 0, inviati }
}

async function manuale(req: Request, body: Obj) {
  const auth = req.headers.get('authorization') ?? ''
  const me = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { authorization: auth } }, auth: { persistSession: false } })
  const { data: u } = await me.auth.getUser(auth.replace(/^Bearer\s+/i, ''))
  if (!u?.user) return json(401, { error: 'Accesso non valido.' })
  const { data: prof } = await db.from('profiles').select('role').eq('id', u.user.id).maybeSingle()
  // il lead si legge con i permessi dell'utente: fuori dalle sue aziende non esiste
  const { data: visibile } = await me.from('leads').select('id').eq('id', str(body.lead_id, 40) ?? '').maybeSingle()
  if (!visibile) return json(404, { error: 'Lead non trovato.' })
  const { data: lead } = await db.from('leads').select(`${LEAD_COLS},azienda_id`).eq('id', visibile.id).single()
  // scrivono amministratore, manager, capo squadra e operatore dell'azienda del lead; non chi è in sola lettura
  let puo = prof?.role === 'admin'
  if (!puo && prof && ['member', 'b2c'].includes(prof.role) && lead?.azienda_id) {
    const { data: m } = await db.from('b2c_membri').select('ruolo').eq('azienda_id', lead.azienda_id).eq('user_id', u.user.id).maybeSingle()
    puo = !!m && ['manager', 'capo', 'operatore'].includes(m.ruolo)
  }
  if (!puo) return json(403, { error: 'Il tuo ruolo non può inviare messaggi.' })
  let err: string | null
  if (body.template_id) {
    const { data: t } = await db.from('b2c_template').select('id,nome_meta,lingua,stato,corpo').eq('id', str(body.template_id, 40) ?? '').eq('progetto_id', lead!.progetto_id).maybeSingle()
    if (!t) return json(404, { error: 'Template non trovato.' })
    err = await invia(lead as LeadRow, { template: t }, 'manuale', u.user.id)
  } else {
    const testo = str(body.testo, 4000)
    if (!testo) return json(400, { error: 'Messaggio vuoto.' })
    const { data: ultimo } = await db.from('b2c_wa_messaggi').select('created_at').eq('lead_id', lead!.id).eq('direzione', 'in').order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (!ultimo || Date.now() - new Date(ultimo.created_at).getTime() > 24 * 36e5) return json(409, { error: 'Sono passate più di 24 ore dall\'ultimo messaggio del lead: si può inviare solo un template.' })
    err = await invia(lead as LeadRow, { testo }, 'manuale', u.user.id)
  }
  return err ? json(422, { error: err }) : json(200, { ok: true })
}

Deno.serve(async req => {
  const url = new URL(req.url)
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method === 'GET') {
    const verify = Deno.env.get('META_VERIFY_TOKEN')
    const ok = !!verify && url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === verify
    return ok ? text(200, url.searchParams.get('hub.challenge') ?? '') : text(403, 'Verifica non riuscita.')
  }
  if (req.method !== 'POST') return text(405, 'Metodo non consentito.')
  const raw = await req.text()
  if (raw.length > 500_000) return text(413, 'Richiesta troppo grande.')
  let body: Obj
  try { body = JSON.parse(raw) } catch { return text(400, 'Corpo non valido.') }

  const cron = req.headers.get('x-cron-key')
  if (cron) {
    const { data: ok } = await db.rpc('wa_cron_key_ok', { k: cron })
    return ok === true ? json(200, await coda()) : text(401, 'Chiave non valida.')
  }
  const sig = req.headers.get('x-hub-signature-256')
  if (sig) {
    const secret = Deno.env.get('META_APP_SECRET')
    if (!secret) return text(503, 'Integrazione non configurata.')
    if (!(await validSignature(raw, sig, secret))) return text(401, 'Firma non valida.')
    if (body.object === 'whatsapp_business_account' && Array.isArray(body.entry))
      for (const e of body.entry as Obj[])
        for (const c of (Array.isArray(e.changes) ? e.changes : []) as Obj[])
          if (c.field === 'messages' && c.value && typeof c.value === 'object') await webhook(c.value as Obj)
    return text(200, 'EVENT_RECEIVED')
  }
  if (body.action === 'invia') return manuale(req, body)
  return text(401, 'Richiesta non riconosciuta.')
})
