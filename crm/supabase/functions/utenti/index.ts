// Invito di un utente B2C da parte di un amministratore: crea l'account, assegna azienda e ruolo.
// L'email di invito parte dal servizio di posta del progetto; se non è configurato, si restituisce il link da consegnare a mano.
import { createClient } from 'npm:@supabase/supabase-js@2'

const URL_ = Deno.env.get('SUPABASE_URL')!
const db = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const SITO = 'https://deal-crm-sanita.lovable.app/'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type', 'access-control-allow-methods': 'POST, OPTIONS' }
const json = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...CORS } })
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return json(405, { error: 'Metodo non consentito.' })
  const { data: u } = await db.auth.getUser((req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, ''))
  if (!u?.user) return json(401, { error: 'Accesso non valido.' })
  const { data: me } = await db.from('profiles').select('role').eq('id', u.user.id).maybeSingle()
  if (me?.role !== 'admin') return json(403, { error: 'Solo un amministratore può invitare utenti.' })

  let b: Record<string, unknown>
  try { b = await req.json() } catch { return json(400, { error: 'Richiesta non valida.' }) }
  const email = str(b.email, 200).toLowerCase(), nome = str(b.nome, 120), azienda_id = str(b.azienda_id, 40), ruolo = str(b.ruolo, 20), operatore_id = str(b.operatore_id, 40)
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json(400, { error: 'Indirizzo email non valido.' })
  if (!UUID.test(azienda_id) || !['manager', 'capo', 'operatore', 'lettura'].includes(ruolo)) return json(400, { error: 'Azienda o ruolo non validi.' })
  if (operatore_id && !UUID.test(operatore_id)) return json(400, { error: 'Operatore non valido.' })
  const { data: az } = await db.from('b2c_aziende').select('id').eq('id', azienda_id).maybeSingle()
  if (!az) return json(404, { error: 'Azienda non trovata.' })

  let { data: prof } = await db.from('profiles').select('id,role').eq('email', email).maybeSingle()
  let link: string | null = null, esito = 'Utente già registrato: ruolo assegnato.'
  if (!prof) {
    const opts = { data: { full_name: nome }, redirectTo: SITO }
    const inv = await db.auth.admin.inviteUserByEmail(email, opts)
    let id = inv.data?.user?.id
    esito = 'Invito inviato per email.'
    if (inv.error || !id) {
      const gl = await db.auth.admin.generateLink({ type: 'invite', email, options: opts })
      id = gl.data?.user?.id
      link = gl.data?.properties?.action_link ?? null
      if (gl.error || !id || !link) return json(502, { error: `Invito non riuscito: ${gl.error?.message ?? inv.error?.message ?? 'errore'}` })
      esito = "L'email non è partita (servizio di posta non configurato): consegna il link di invito alla persona."
    }
    prof = { id, role: 'pending' }
  }
  // chi è in attesa diventa utente del solo B2C; i ruoli generali già assegnati non si toccano
  if (prof.role === 'pending') {
    const up = await db.from('profiles').update({ role: 'b2c', ...(nome ? { full_name: nome } : {}) }).eq('id', prof.id)
    if (up.error) return json(500, { error: up.error.message })
  }
  const m = await db.from('b2c_membri').upsert({ azienda_id, user_id: prof.id, ruolo, operatore_id: operatore_id || null }, { onConflict: 'azienda_id,user_id' })
  if (m.error) return json(500, { error: m.error.message })
  return json(200, { ok: true, esito, link })
})
