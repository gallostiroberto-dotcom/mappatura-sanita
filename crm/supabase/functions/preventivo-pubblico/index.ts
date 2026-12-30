// Pagina pubblica del preventivo: si entra solo con il token del link. Azioni: leggi, otp, firma, rifiuta.
// Al paziente non tornano mai costi, margini o identificativi interni.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { PDFDocument, StandardFonts } from 'npm:pdf-lib@1.17.1'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const BUCKET = 'contratti-surgypro'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type', 'access-control-allow-methods': 'POST, OPTIONS' }
const json = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } })
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('')
const sha256 = async (d: Uint8Array | string) => hex(await crypto.subtle.digest('SHA-256', (typeof d === 'string' ? new TextEncoder().encode(d) : d) as BufferSource))
const PEPE = Deno.env.get('OTP_PEPPER') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const otpHash = (id: string, otp: string) => sha256(`${id}:${otp}:${PEPE}`)
const ascii = (s: string) => s.replace(/[^\x20-\x7E\u00A0-\u00FF]/g, '?')
const evento = (preventivo_id: string, tipo: string, dati: Record<string, unknown> = {}) => db.from('b2c_preventivo_eventi').insert({ preventivo_id, tipo, dati })

/** Manda il codice su un canale diverso dall'email del link: WhatsApp oppure SMS, secondo la configurazione. */
async function inviaOtp(telefono: string, otp: string, progetto: string): Promise<{ canale: string } | { errore: string }> {
  const canale = Deno.env.get('OTP_CANALE') ?? ''
  const numero = telefono.replace(/[^\d+]/g, '')
  if (canale === 'sms') {
    const sid = Deno.env.get('TWILIO_SID'), tok = Deno.env.get('TWILIO_TOKEN'), from = Deno.env.get('TWILIO_FROM')
    if (!sid || !tok || !from) return { errore: 'Canale SMS non configurato.' }
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, { method: 'POST', headers: { authorization: `Basic ${btoa(`${sid}:${tok}`)}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: numero.startsWith('+') ? numero : `+39${numero}`, From: from, Body: `Il tuo codice per firmare il preventivo: ${otp}. Vale 10 minuti. Non comunicarlo a nessuno.` }) })
    return r.ok ? { canale: 'sms' } : { errore: 'Invio dell\'SMS non riuscito.' }
  }
  if (canale === 'whatsapp') {
    const tpl = Deno.env.get('OTP_WA_TEMPLATE')
    const { data: n } = await db.from('b2c_wa_numeri').select('phone_number_id').eq('progetto_id', progetto).limit(1).maybeSingle()
    const tok = n ? Deno.env.get(`WA_TOKEN_${n.phone_number_id}`) ?? Deno.env.get('WA_TOKEN') : null
    if (!tpl || !n || !tok) return { errore: 'Canale WhatsApp non configurato.' }
    const r = await fetch(`https://graph.facebook.com/v21.0/${n.phone_number_id}/messages`, { method: 'POST', headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: numero.replace(/^\+/, ''), type: 'template', template: { name: tpl, language: { code: 'it' },
        components: [{ type: 'body', parameters: [{ type: 'text', text: otp }] }, { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: otp }] }] } }) })
    return r.ok ? { canale: 'whatsapp' } : { errore: 'Invio del messaggio WhatsApp non riuscito.' }
  }
  return { errore: 'Canale per il codice di firma non configurato.' }
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return json(405, { error: 'Metodo non consentito.' })
  let b: Record<string, unknown>
  try { b = await req.json() } catch { return json(400, { error: 'Richiesta non valida.' }) }
  const token = typeof b.token === 'string' ? b.token : '', azione = typeof b.azione === 'string' ? b.azione : ''
  if (!/^[A-Za-z0-9_-]{40,50}$/.test(token)) return json(404, { error: 'Collegamento non valido.' })
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'sconosciuto', ua = (req.headers.get('user-agent') ?? '').slice(0, 300)

  const { data: q } = await db.from('b2c_preventivi').select('id,numero,progetto_id,sede,paziente,stato,listino,totale,caparra,polizza_omaggio,scade_at,aperto_at,contratto_versione,documento_path,documento_sha256,firmato_path,b2c_medici(nome),b2c_preventivo_righe(nome,prezzo,ordine)')
    .eq('token_hash', await sha256(token)).maybeSingle()
  if (!q) return json(404, { error: 'Collegamento non valido o non più attivo.' })
  if (q.stato === 'inviato' && q.scade_at && new Date(q.scade_at) < new Date()) {
    await db.from('b2c_preventivi').update({ stato: 'scaduto', updated_at: new Date().toISOString() }).eq('id', q.id).eq('stato', 'inviato')
    await evento(q.id, 'scaduto'); q.stato = 'scaduto'
  }
  const p: Record<string, string> = q.paziente ?? {}
  const firmaUrl = async (path: string | null) => (path ? (await db.storage.from(BUCKET).createSignedUrl(path, 600)).data?.signedUrl ?? null : null)

  if (azione === 'leggi') {
    if (!q.aperto_at && q.stato === 'inviato') { await db.from('b2c_preventivi').update({ aperto_at: new Date().toISOString() }).eq('id', q.id); await evento(q.id, 'aperto', { ip }) }
    const tel = (p.telefono ?? '').replace(/\s/g, '')
    return json(200, { numero: q.numero, stato: q.stato, paziente: `${p.nome ?? ''} ${p.cognome ?? ''}`.trim(), sede: q.sede, chirurgo: (Array.isArray(q.b2c_medici) ? q.b2c_medici[0] : q.b2c_medici)?.nome ?? '',
      righe: [...(q.b2c_preventivo_righe ?? [])].sort((a, c) => a.ordine - c.ordine).map(x => ({ nome: x.nome, prezzo: x.prezzo })), listino: q.listino, sconto: q.listino - q.totale, totale: q.totale, caparra: q.caparra,
      polizza_omaggio: q.polizza_omaggio, scade_at: q.scade_at, contratto_versione: q.contratto_versione, telefono: tel ? `${'•'.repeat(Math.max(0, tel.length - 3))}${tel.slice(-3)}` : '',
      documento: await firmaUrl(q.stato === 'firmato' ? q.firmato_path : q.documento_path) })
  }
  if (q.stato === 'firmato') return json(200, { ok: true, stato: 'firmato', documento: await firmaUrl(q.firmato_path) })
  if (q.stato !== 'inviato') return json(410, { error: q.stato === 'scaduto' ? 'L\'offerta è scaduta: chiedi un nuovo preventivo.' : 'Questo preventivo non è più firmabile.', stato: q.stato })

  if (azione === 'rifiuta') {
    await db.from('b2c_preventivi').update({ stato: 'rifiutato', rifiutato_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', q.id).eq('stato', 'inviato')
    await evento(q.id, 'rifiutato', { ip, motivo: typeof b.motivo === 'string' ? b.motivo.slice(0, 500) : '' })
    return json(200, { ok: true, stato: 'rifiutato' })
  }

  const { data: f } = await db.from('b2c_preventivo_firme').select('otp_hash,otp_inviato_at,tentativi,bloccato_fino,otp_canale').eq('preventivo_id', q.id).maybeSingle()
  if (f?.bloccato_fino && new Date(f.bloccato_fino) > new Date()) return json(423, { error: 'Troppi tentativi errati: riprova tra 15 minuti.' })

  if (azione === 'otp') {
    if (f?.otp_inviato_at && Date.now() - new Date(f.otp_inviato_at).getTime() < 60000) return json(429, { error: 'Codice appena inviato: attendi un minuto prima di chiederne un altro.' })
    const { count } = await db.from('b2c_preventivo_eventi').select('id', { count: 'exact', head: true }).eq('tipo', 'otp').eq('dati->>ip', ip).gte('at', new Date(Date.now() - 3600000).toISOString())
    if ((count ?? 0) >= 10) return json(429, { error: 'Troppe richieste da questa connessione: riprova più tardi.' })
    const otp = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0')
    const esito = await inviaOtp(p.telefono ?? '', otp, q.progetto_id)
    if ('errore' in esito) return json(503, { error: esito.errore })
    await db.from('b2c_preventivo_firme').upsert({ preventivo_id: q.id, otp_hash: await otpHash(q.id, otp), otp_inviato_at: new Date().toISOString(), otp_canale: esito.canale, tentativi: 0, bloccato_fino: null })
    await evento(q.id, 'otp', { ip, canale: esito.canale })
    return json(200, { ok: true, canale: esito.canale })
  }

  if (azione === 'firma') {
    // consensi espliciti e separati: un campo mancante non vale come consenso
    if (b.accetta_contratto !== true || b.accetta_clausole !== true) return json(400, { error: 'Servono entrambe le accettazioni: del contratto e delle clausole indicate.' })
    const firma = typeof b.firma_testo === 'string' ? b.firma_testo.trim().slice(0, 120) : '', otp = typeof b.otp === 'string' ? b.otp.trim() : ''
    if (firma.length < 3) return json(400, { error: 'Scrivi nome e cognome come firma.' })
    if (!f?.otp_hash || !f.otp_inviato_at) return json(400, { error: 'Richiedi prima il codice di firma.' })
    if (Date.now() - new Date(f.otp_inviato_at).getTime() > 600000) return json(400, { error: 'Codice scaduto: richiedine uno nuovo.' })
    if (!/^\d{6}$/.test(otp) || (await otpHash(q.id, otp)) !== f.otp_hash) {
      const n = (f.tentativi ?? 0) + 1
      await db.from('b2c_preventivo_firme').update({ tentativi: n, bloccato_fino: n >= 5 ? new Date(Date.now() + 900000).toISOString() : null }).eq('preventivo_id', q.id)
      await evento(q.id, 'otp_errato', { ip, tentativi: n })
      return json(n >= 5 ? 423 : 400, { error: n >= 5 ? 'Troppi tentativi errati: riprova tra 15 minuti.' : `Codice non corretto. Tentativi rimasti: ${5 - n}.` })
    }
    // il documento firmato è l'originale archiviato all'invio, verificato sull'impronta, più la pagina delle prove
    const orig = await db.storage.from(BUCKET).download(q.documento_path)
    if (orig.error || !orig.data) return json(500, { error: 'Documento originale non disponibile.' })
    const bytes = new Uint8Array(await orig.data.arrayBuffer())
    if ((await sha256(bytes)) !== q.documento_sha256) return json(500, { error: 'Il documento archiviato non corrisponde a quello inviato: firma sospesa.' })
    const ora = new Date()
    const doc = await PDFDocument.load(bytes), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold)
    const pg = doc.addPage([595.28, 841.89]); let y = 790
    const riga = (t: string, g = false, size = 10) => { pg.drawText(ascii(t).slice(0, 110), { x: 50, y, size, font: g ? bold : font }); y -= size + 8 }
    riga('Attestazione di firma elettronica', true, 14)
    riga(`Preventivo n. ${q.numero} · contratto versione ${q.contratto_versione ?? ''}`)
    riga(`Firmatario: ${ascii(firma)}`); riga(`Intestatario: ${p.nome ?? ''} ${p.cognome ?? ''}, C.F. ${p.cf ?? ''}`)
    riga(`Data e ora: ${ora.toLocaleString('it-IT', { timeZone: 'Europe/Rome' })} (ora italiana) · ${ora.toISOString()}`)
    riga(`Indirizzo IP: ${ip}`); riga(`Dispositivo: ${ua.slice(0, 95)}`)
    riga(`Codice monouso verificato, inviato via ${f.otp_canale ?? ''} al numero che termina con ${(p.telefono ?? '').slice(-3)}`)
    riga('Accettazione del contratto: espressa'); riga('Approvazione specifica delle clausole indicate (artt. 1341-1342 c.c.): espressa')
    riga('Impronta SHA-256 del documento originale:', true); riga(q.documento_sha256 ?? '', false, 9)
    const firmato = await doc.save(), path = q.documento_path.replace(/preventivo-(\d+)\.pdf$/, 'firmato-$1.pdf')
    const up = await db.storage.from(BUCKET).upload(path, firmato, { contentType: 'application/pdf', upsert: true })
    if (up.error) return json(500, { error: 'Archiviazione del documento firmato non riuscita.' })
    await db.from('b2c_preventivo_firme').update({ firma_testo: firma, accetta_contratto: true, accetta_clausole: true, ip, user_agent: ua, verificato_at: ora.toISOString(), otp_hash: null }).eq('preventivo_id', q.id)
    const reg = await db.rpc('b2c_preventivo_registra_firma', { p_id: q.id, p_path: path, p_sha256: await sha256(firmato) })
    if (reg.error) return json(409, { error: reg.error.message })
    return json(200, { ok: true, stato: 'firmato', documento: await firmaUrl(path) })
  }
  return json(400, { error: 'Azione non riconosciuta.' })
})
