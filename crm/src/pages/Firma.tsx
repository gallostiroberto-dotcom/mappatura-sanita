import { useEffect, useState, type FormEvent } from 'react'
import { formStrings } from '../lib/forms'
import { dateIT } from '../lib/format'
import { euro } from '../lib/b2c'
import { funzione, isRec, lista, numDi, strDi, type Rec } from '../lib/preventivi'

/** Pagina pubblica del paziente: si entra solo con il link personale, senza account. Mostra soltanto ciò che il server restituisce. */
export default function Firma({ token }: { token: string }) {
  const [q, setQ] = useState<Rec | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [codice, setCodice] = useState(false)
  const [rifiuto, setRifiuto] = useState(false)

  useEffect(() => {
    let vivo = true
    void funzione('preventivo-pubblico', { token, azione: 'leggi' }).then(r => { if (!vivo) return; if (r.ok) setQ(r.dati); else setErr(strDi(r.dati, 'error') || 'Collegamento non valido.') })
    return () => { vivo = false }
  }, [token])

  async function chiama(azione: string, extra: Rec = {}) {
    setBusy(true); setErr(null); setMsg(null)
    const r = await funzione('preventivo-pubblico', { token, azione, ...extra })
    setBusy(false)
    if (!r.ok) { setErr(strDi(r.dati, 'error') || 'Operazione non riuscita.'); const s = strDi(r.dati, 'stato'); if (s) setQ(v => (v ? { ...v, stato: s } : v)) }
    return r
  }
  async function chiediCodice() {
    const r = await chiama('otp')
    if (r.ok) { setCodice(true); setMsg(`Codice inviato via ${strDi(r.dati, 'canale') === 'sms' ? 'SMS' : 'WhatsApp'}: vale 10 minuti.`) }
  }
  async function firma(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const el = e.currentTarget, f = formStrings(el)
    const spunta = (n: string) => { const c = el.elements.namedItem(n); return c instanceof HTMLInputElement && c.checked }
    const r = await chiama('firma', { otp: f['otp'] ?? '', firma_testo: f['firma_testo'] ?? '', accetta_contratto: spunta('accetta_contratto'), accetta_clausole: spunta('accetta_clausole') })
    if (r.ok) setQ(v => (v ? { ...v, stato: 'firmato', documento: r.dati['documento'] } : v))
  }
  async function rifiuta(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const r = await chiama('rifiuta', { motivo: formStrings(e.currentTarget)['motivo'] ?? '' })
    if (r.ok) setQ(v => (v ? { ...v, stato: 'rifiutato' } : v))
  }

  if (!q) return <div className="login"><div className="card" data-testid="firma">{err ? <><h1>Preventivo non disponibile</h1><p className="muted">{err}</p></> : <p className="muted">Caricamento…</p>}</div></div>
  const stato = strDi(q, 'stato'), doc = strDi(q, 'documento'), sconto = numDi(q, 'sconto') ?? 0
  return (
    <div className="login"><div className="card firma" data-testid="firma">
      <div><h1>Preventivo n. {numDi(q, 'numero')}</h1><p className="muted" style={{ margin: '4px 0 0' }}>{strDi(q, 'paziente')} · sede di {strDi(q, 'sede')} · {strDi(q, 'chirurgo')}</p></div>
      {err && <div className="banner">{err}</div>}
      {msg && <div className="banner info">{msg}</div>}
      <div className="riepilogo">
        {lista(q['righe']).map(r => <div className="rr" key={strDi(r, 'nome')}><span>{strDi(r, 'nome')}</span><span>{euro(numDi(r, 'prezzo'))}</span></div>)}
        {sconto > 0 && <div className="rr"><span>Sconto</span><span>− {euro(sconto)}</span></div>}
        {q['polizza_omaggio'] === true && <div className="rr"><span>Polizza assicurativa</span><span>in omaggio</span></div>}
        <div className="rr"><b>Totale</b><b data-testid="firma-totale">{euro(numDi(q, 'totale'))}</b></div>
        <div className="rr"><span>Caparra confirmatoria</span><span>{euro(numDi(q, 'caparra'))}</span></div>
      </div>
      {doc && <a className="btn ghost" href={doc} target="_blank" rel="noreferrer">{stato === 'firmato' ? 'Scarica il contratto firmato (PDF)' : 'Leggi preventivo e contratto (PDF)'}</a>}

      {stato === 'firmato' && <div className="banner info" data-testid="firma-esito">Contratto firmato. Conserva il PDF: contiene il documento completo e l'attestazione della firma.</div>}
      {stato === 'rifiutato' && <div className="banner warn" data-testid="firma-esito">Hai rifiutato questo preventivo. Per riaprirlo contatta il tuo consulente.</div>}
      {stato === 'scaduto' && <div className="banner warn" data-testid="firma-esito">L'offerta è scaduta. Chiedi al tuo consulente un nuovo preventivo.</div>}
      {stato === 'inviato' && (
        <>
          <p className="small muted" style={{ margin: 0 }}>Offerta valida fino al {dateIT(isRec(q) ? strDi(q, 'scade_at') : '')}. Per firmare ti inviamo un codice al numero {strDi(q, 'telefono')}.</p>
          <form className="firma-form" onSubmit={e => void firma(e)}>
            <label className="check"><input type="checkbox" name="accetta_contratto" required /> <span>Ho letto il preventivo e il contratto e li accetto.</span></label>
            <label className="check"><input type="checkbox" name="accetta_clausole" required /> <span>Approvo specificamente, ai sensi degli articoli 1341 e 1342 del codice civile, le clausole elencate in calce al contratto.</span></label>
            <label>Nome e cognome, come firma<input name="firma_testo" required minLength={3} maxLength={120} autoComplete="name" /></label>
            {codice && <label>Codice ricevuto<input name="otp" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" /></label>}
            <div className="row">
              <button type="button" className={codice ? 'btn ghost' : 'btn'} disabled={busy} onClick={() => void chiediCodice()}>{codice ? 'Invia un nuovo codice' : 'Inviami il codice'}</button>
              {codice && <button className="btn" disabled={busy}>Firma il contratto</button>}
            </div>
          </form>
          {rifiuto
            ? <form className="row" onSubmit={e => void rifiuta(e)}><input name="motivo" maxLength={500} placeholder="Motivo (facoltativo)" aria-label="Motivo del rifiuto" style={{ flex: 1 }} /><button className="btn ghost" disabled={busy}>Conferma rifiuto</button></form>
            : <button type="button" className="linkbtn" onClick={() => setRifiuto(true)}>Non sono interessato: rifiuta il preventivo</button>}
        </>
      )}
    </div></div>
  )
}
