// Invio di un preventivo: genera il PDF completo (preventivo, contratto, allegati), lo archivia nel bucket privato,
// registra hash del documento e del token, poi manda al paziente il link per la firma. Il blocco sul contratto non validato sta nel database.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { PDFDocument, StandardFonts, type PDFFont, type PDFPage } from 'npm:pdf-lib@1.17.1'

const URL_ = Deno.env.get('SUPABASE_URL')!
const db = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const SITO = 'https://deal-crm-sanita.lovable.app/'
const BUCKET = 'contratti-surgypro'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type', 'access-control-allow-methods': 'POST, OPTIONS' }
const json = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...CORS } })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('')
const sha256 = async (d: Uint8Array | string) => hex(await crypto.subtle.digest('SHA-256', (typeof d === 'string' ? new TextEncoder().encode(d) : d) as BufferSource))
const euro = (v: number) => `${Number(v).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EUR`
const dataIT = (d: Date) => d.toLocaleDateString('it-IT', { timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', year: 'numeric' })
// il font standard copre solo l'alfabeto latino occidentale
const pulito = (s: string) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\u2212/g, '-').replace(/\t/g, ' ').replace(/[^\x20-\x7E\u00A0-\u00FF\u20AC\u2013\u2014\u2022]/g, '?')

class Foglio {
  page!: PDFPage; y = 0
  constructor(private doc: PDFDocument, private f: PDFFont, private b: PDFFont) { this.nuova() }
  nuova() { this.page = this.doc.addPage([595.28, 841.89]); this.y = 790 }
  riga(testo: string, size = 10, bold = false, dopo = 4) {
    const font = bold ? this.b : this.f, max = 595.28 - 100
    let cur = ''
    const out: string[] = []
    for (const w of pulito(testo).split(' ')) {
      const t = cur ? `${cur} ${w}` : w
      if (font.widthOfTextAtSize(t, size) > max && cur) { out.push(cur); cur = w } else cur = t
    }
    out.push(cur)
    for (const l of out) { if (this.y < 60) this.nuova(); this.page.drawText(l, { x: 50, y: this.y, size, font }); this.y -= size + 4 }
    this.y -= dopo
  }
  coppia(a: string, bTxt: string, bold = false) {
    if (this.y < 60) this.nuova()
    const font = bold ? this.b : this.f, v = pulito(bTxt)
    this.page.drawText(pulito(a).slice(0, 80), { x: 50, y: this.y, size: 10, font })
    this.page.drawText(v, { x: 545 - font.widthOfTextAtSize(v, 10), y: this.y, size: 10, font }); this.y -= 16
  }
  markdown(testo: string) {
    for (const raw of testo.replace(/\r/g, '').split('\n')) {
      const l = raw.replace(/<[^>]+>/g, '').replace(/\*\*/g, '').trim()
      if (!l) { this.y -= 4; continue }
      const h = /^(#{1,3})\s+(.*)$/.exec(l)
      if (h) { if (h[1].length === 1 && this.y < 700) this.nuova(); this.y -= 6; this.riga(h[2], h[1].length === 1 ? 13 : h[1].length === 2 ? 11.5 : 10.5, true, 5) } else this.riga(l)
    }
  }
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return json(405, { error: 'Metodo non consentito.' })
  const auth = req.headers.get('authorization') ?? ''
  const { data: u } = await db.auth.getUser(auth.replace(/^Bearer\s+/i, ''))
  if (!u?.user) return json(401, { error: 'Accesso non valido.' })
  let b: Record<string, unknown>
  try { b = await req.json() } catch { return json(400, { error: 'Richiesta non valida.' }) }
  const id = typeof b.id === 'string' ? b.id : ''
  if (!UUID.test(id)) return json(400, { error: 'Preventivo non valido.' })

  // lettura con i permessi dell'utente: le regole di accesso decidono se può vederlo
  const mio = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false }, global: { headers: { Authorization: auth } } })
  const { data: visto } = await mio.from('b2c_preventivi').select('id').eq('id', id).maybeSingle()
  if (!visto) return json(404, { error: 'Preventivo non trovato o non accessibile.' })
  const { data: q } = await db.from('b2c_preventivi').select('id,numero,progetto_id,sede,paziente,stato,listino,sconto_pct,sconto_eur,totale,caparra,polizza_omaggio,medico_id,b2c_progetti(azienda_id,nome),b2c_medici(nome),b2c_preventivo_righe(nome,prezzo,ordine)').eq('id', id).maybeSingle()
  if (!q) return json(404, { error: 'Preventivo non trovato.' })
  const prog = Array.isArray(q.b2c_progetti) ? q.b2c_progetti[0] : q.b2c_progetti
  const { data: prof } = await db.from('profiles').select('role').eq('id', u.user.id).maybeSingle()
  let puo = prof?.role === 'admin'
  if (!puo && (prof?.role === 'member' || prof?.role === 'b2c')) {
    const { data: m } = await db.from('b2c_membri').select('ruolo').eq('azienda_id', prog?.azienda_id).eq('user_id', u.user.id).maybeSingle()
    puo = !!m && ['manager', 'capo', 'operatore'].includes(m.ruolo)
  }
  if (!puo) return json(403, { error: 'Il tuo ruolo non può inviare preventivi.' })
  if (q.stato !== 'bozza') return json(409, { error: q.stato === 'da_approvare' ? 'Il preventivo attende l\'approvazione di un responsabile.' : 'Il preventivo non è inviabile.' })

  const { data: r } = await db.from('b2c_preventivi_regole').select('contratto_html,contratto_versione,validita_giorni').eq('progetto_id', q.progetto_id).maybeSingle()
  if (!r?.contratto_html || r.contratto_versione === 'da-validare') return json(409, { error: 'Testo del contratto non ancora validato: l\'invio è bloccato.' })
  const KEY = Deno.env.get('RESEND_API_KEY'), FROM = Deno.env.get('PREVENTIVI_FROM')
  if (!KEY || !FROM) return json(503, { error: 'Invio email non configurato: mancano RESEND_API_KEY e PREVENTIVI_FROM.' })
  const p: Record<string, string> = q.paziente ?? {}
  const mancanti = ['nome', 'cognome', 'cf', 'nascita', 'luogo_nascita', 'residenza', 'email', 'telefono'].filter(k => !(p[k] ?? '').trim())
  if (mancanti.length) return json(400, { error: `Dati del paziente incompleti: ${mancanti.join(', ')}.` })
  if (!q.medico_id) return json(400, { error: 'Indicare il chirurgo.' })

  // documento
  const medico = (Array.isArray(q.b2c_medici) ? q.b2c_medici[0] : q.b2c_medici)?.nome ?? ''
  const righe = [...(q.b2c_preventivo_righe ?? [])].sort((a, c) => a.ordine - c.ordine)
  const nome = `${p.nome} ${p.cognome}`.trim(), oggi = new Date(), scade = new Date(oggi.getTime() + r.validita_giorni * 86400000)
  const doc = await PDFDocument.create()
  const fg = new Foglio(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold))
  fg.riga(`Preventivo n. ${q.numero}`, 16, true, 2)
  fg.riga(`Data ${dataIT(oggi)} · valido fino al ${dataIT(scade)} (${r.validita_giorni} giorni) · contratto versione ${r.contratto_versione}`, 9, false, 10)
  fg.riga(`Paziente: ${nome}, C.F. ${p.cf}, nato/a a ${p.luogo_nascita} il ${dataIT(new Date(`${p.nascita}T12:00:00`))}, residente in ${p.residenza}`)
  fg.riga(`Sede dell'intervento: ${q.sede} · Chirurgo: ${medico}`, 10, false, 10)
  fg.riga('Prestazioni', 11.5, true)
  for (const x of righe) fg.coppia(x.nome, euro(x.prezzo))
  fg.y -= 4
  fg.coppia('Totale di listino', euro(q.listino))
  if (q.listino - q.totale > 0) fg.coppia('Sconto', `- ${euro(q.listino - q.totale)}`)
  if (q.polizza_omaggio) fg.coppia('Polizza assicurativa', 'in omaggio')
  fg.coppia('Totale', euro(q.totale), true)
  fg.coppia('Caparra confirmatoria', euro(q.caparra))
  fg.nuova()
  const segnaposto: Record<string, string> = { PAZIENTE_NOME: nome, PAZIENTE_CF: p.cf, PAZIENTE_NASCITA: dataIT(new Date(`${p.nascita}T12:00:00`)), PAZIENTE_LUOGO_NASCITA: p.luogo_nascita, PAZIENTE_RESIDENZA: p.residenza,
    FORNITORE_LEGALE: Deno.env.get('FORNITORE_LEGALE') ?? '', FORNITORE_LEGALE_CF: Deno.env.get('FORNITORE_LEGALE_CF') ?? '', IBAN: Deno.env.get('FORNITORE_IBAN') ?? '' }
  const testo = r.contratto_html.replace(/\{\{(\w+)\}\}/g, (_m: string, k: string) => segnaposto[k] ?? '')
  if (/\{\{|\}\}/.test(testo) || ['FORNITORE_LEGALE', 'FORNITORE_LEGALE_CF', 'IBAN'].some(k => r.contratto_html.includes(`{{${k}}}`) && !segnaposto[k])) return json(503, { error: 'Dati del fornitore non configurati (legale rappresentante, codice fiscale, IBAN).' })
  fg.markdown(testo)
  const bytes = await doc.save()
  const docHash = await sha256(bytes)
  const path = `${q.progetto_id}/${q.id}/preventivo-${q.numero}.pdf`
  const up = await db.storage.from(BUCKET).upload(path, bytes, { contentType: 'application/pdf', upsert: true })
  if (up.error) return json(500, { error: `Archiviazione del documento non riuscita: ${up.error.message}` })

  const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  const reg = await db.rpc('b2c_preventivo_registra_invio', { p_id: q.id, p_token_hash: await sha256(token), p_path: path, p_sha256: docHash, p_user: u.user.id })
  if (reg.error) return json(409, { error: reg.error.message })
  const link = `${SITO}#/firma/${token}`
  const mail = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' }, body: JSON.stringify({ from: FROM, to: [p.email], subject: `Il tuo preventivo n. ${q.numero}`,
    text: `Gentile ${nome},\n\nil preventivo n. ${q.numero} è pronto. Puoi leggerlo, scaricarlo e firmarlo da questo indirizzo personale, valido fino al ${dataIT(scade)}:\n\n${link}\n\nPer la firma riceverai un codice sul tuo numero di telefono. Non inoltrare questo messaggio: il collegamento è personale.\n` }) })
  if (!mail.ok) {
    await db.from('b2c_preventivo_eventi').insert({ preventivo_id: q.id, tipo: 'email_fallita', by_user: u.user.id, dati: { stato: mail.status } })
    return json(200, { ok: true, email: false, link, avviso: 'Preventivo registrato come inviato, ma l\'email non è partita: consegna tu il link al paziente.' })
  }
  return json(200, { ok: true, email: true, scade: reg.data })
})
