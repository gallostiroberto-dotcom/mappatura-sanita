// Immagini degli annunci: genera l'immagine di una variante dalla descrizione scritta dall'agente e la archivia in privato;
// restituisce link temporanei per mostrarle nella pagina. Il fornitore delle immagini è OpenAI, scelto dal responsabile.
import { createClient } from 'npm:@supabase/supabase-js@2'

const URL_ = Deno.env.get('SUPABASE_URL')!
const db = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const BUCKET = 'campagne-creativi'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type', 'access-control-allow-methods': 'POST, OPTIONS' }
const json = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...CORS } })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const FORMATI: Record<string, string> = { quadrato: '1024x1024', verticale: '1024x1536', orizzontale: '1536x1024' }
const VINCOLI = 'Fotografia realistica e sobria per la comunicazione di una struttura sanitaria privata italiana. Nessun testo, scritta o logo nell\'immagine. Nessuna parte del corpo in primo piano, nessun confronto prima e dopo, nessun paziente riconoscibile, nessun atto chirurgico, nessun sangue. Persone adulte, ambienti puliti e luminosi.'

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return json(405, { error: 'Metodo non consentito.' })
  const auth = req.headers.get('authorization') ?? ''
  const { data: u } = await db.auth.getUser(auth.replace(/^Bearer\s+/i, ''))
  if (!u?.user) return json(401, { error: 'Accesso non valido.' })
  let b: Record<string, unknown>
  try { b = await req.json() } catch { return json(400, { error: 'Richiesta non valida.' }) }
  const id = typeof b.id === 'string' ? b.id : '', azione = typeof b.azione === 'string' ? b.azione : ''
  if (!UUID.test(id) || !['genera', 'link'].includes(azione)) return json(400, { error: 'Richiesta non valida.' })
  const mio = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false }, global: { headers: { Authorization: auth } } })
  const gestibile = async (campagna: string) => (await mio.rpc('b2c_campagna_gestibile', { p_id: campagna })).data === true

  if (azione === 'link') {
    if (!(await gestibile(id))) return json(403, { error: 'Campagna non trovata o non gestibile con il tuo ruolo.' })
    const { data: righe } = await db.from('b2c_campagna_varianti').select('id,immagine_path').eq('campagna_id', id).not('immagine_path', 'is', null)
    const link: Record<string, string> = {}
    for (const r of righe ?? []) {
      const { data: s } = await db.storage.from(BUCKET).createSignedUrl(r.immagine_path, 3600)
      if (s?.signedUrl) link[r.id] = s.signedUrl
    }
    return json(200, { link })
  }

  const { data: v } = await db.from('b2c_campagna_varianti').select('id,campagna_id,prompt_immagine,immagine_path,b2c_campagne(stato)').eq('id', id).maybeSingle()
  if (!v || !(await gestibile(v.campagna_id))) return json(403, { error: 'Annuncio non trovato o non gestibile con il tuo ruolo.' })
  const camp = Array.isArray(v.b2c_campagne) ? v.b2c_campagne[0] : v.b2c_campagne
  if (camp?.stato === 'pubblicata') return json(409, { error: 'Una campagna pubblicata non si modifica.' })
  if (!v.prompt_immagine.trim()) return json(409, { error: 'Manca la descrizione dell\'immagine.' })
  const chiave = Deno.env.get('OPENAI_API_KEY')
  if (!chiave) return json(409, { error: 'Chiave del servizio immagini non configurata.' })
  const formato = typeof b.formato === 'string' && FORMATI[b.formato] ? b.formato : 'quadrato'
  const registra = (esito: string, dettaglio: string) => db.from('b2c_campagna_eventi').insert({ campagna_id: v.campagna_id, agente: 'immagine', esito, dettaglio: dettaglio.slice(0, 500), user_id: u.user.id })

  let r: Response
  try {
    r = await fetch('https://api.openai.com/v1/images/generations', { method: 'POST', headers: { authorization: `Bearer ${chiave}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-image-1', prompt: `${v.prompt_immagine}\n\n${VINCOLI}`, size: FORMATI[formato], n: 1 }), signal: AbortSignal.timeout(120000) })
  } catch { await registra('errore', 'servizio immagini non raggiungibile'); return json(502, { error: 'Il servizio immagini non ha risposto in tempo: riprova.' }) }
  const esito: unknown = await r.json().catch(() => null)
  const rec = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null
  if (!r.ok) {
    const e = rec(esito) && rec(esito.error) && typeof esito.error.message === 'string' ? esito.error.message : ''
    const testo = r.status === 401 ? 'La chiave del servizio immagini non è valida.' : r.status === 429 ? 'Il servizio immagini è al limite di richieste o di credito.' : /safety|moderation|policy/i.test(e) ? 'Il servizio immagini ha rifiutato la descrizione: modificala e riprova.' : `Il servizio immagini ha risposto con un errore (${r.status}).`
    await registra('errore', testo); return json(502, { error: testo })
  }
  const primo = rec(esito) && Array.isArray(esito.data) && rec(esito.data[0]) ? esito.data[0] : null
  const b64 = primo && typeof primo.b64_json === 'string' ? primo.b64_json : ''
  if (!b64) { await registra('errore', 'risposta senza immagine'); return json(502, { error: 'Il servizio immagini non ha restituito un\'immagine.' }) }
  const bytes = Uint8Array.from(atob(b64), ch => ch.charCodeAt(0))
  const path = `${v.campagna_id}/${v.id}-${Date.now()}.png`
  const up = await db.storage.from(BUCKET).upload(path, bytes, { contentType: 'image/png' })
  if (up.error) { await registra('errore', 'archiviazione non riuscita'); return json(502, { error: 'Archiviazione dell\'immagine non riuscita.' }) }
  await db.from('b2c_campagna_varianti').update({ immagine_path: path }).eq('id', v.id)
  if (v.immagine_path) await db.storage.from(BUCKET).remove([v.immagine_path])
  // un'immagine nuova su una campagna già approvata va approvata di nuovo
  if (camp?.stato === 'approvata') await db.from('b2c_campagne').update({ stato: 'da_approvare', approvata_da: null, approvata_at: null }).eq('id', v.campagna_id)
  await registra('ok', `immagine ${formato}`)
  return json(200, { ok: true })
})
