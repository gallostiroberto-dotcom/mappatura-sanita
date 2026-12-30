import { useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Head, Kpi } from '../components/ui'
import { euro, pct, useRows, useRuolo } from '../lib/b2c'
import { dateIT, num } from '../lib/format'
import { formStrings } from '../lib/forms'
import { clsStato, funzione, lista, numDi, percento, primo, STATI_PREV, strDi, type Rec } from '../lib/preventivi'
import { supabase } from '../lib/supabase'

interface Prev { id: string; numero: number; lead_id: string | null; sede: string; paziente: unknown; stato: string; totale: number; listino: number; scade_at: string | null; created_at: string; motivo_approvazione: string | null
  b2c_preventivo_righe: unknown; b2c_preventivo_economia: unknown; leads: unknown }
const COLS = 'id,numero,lead_id,sede,paziente,stato,totale,listino,scade_at,created_at,motivo_approvazione,b2c_preventivo_righe(nome,ordine),b2c_preventivo_economia(margine,margine_pct),leads(operatore)'
const PERIODI: [string, string][] = [['30', 'Ultimi 30 giorni'], ['90', 'Ultimi 90 giorni'], ['', 'Sempre']]
const soglia = (giorni: string) => (giorni ? new Date(new Date().setDate(new Date().getDate() - Number(giorni))).toISOString() : '')
const nomePaz = (p: unknown) => { const r = primo(p); return [strDi(r, 'nome'), strDi(r, 'cognome')].filter(Boolean).join(' ') || 'Senza nome' }
const interventi = (v: unknown) => lista(v).toSorted((a, b) => (numDi(a, 'ordine') ?? 0) - (numDi(b, 'ordine') ?? 0)).map(r => strDi(r, 'nome')).join(' + ')

export default function B2CPreventivi() {
  const d = useRows<Prev>('b2c_preventivi', COLS, 'created_at', false)
  const { gestisce, scrive } = useRuolo()
  const [stato, setStato] = useState('')
  const [sede, setSede] = useState('')
  const [operatore, setOperatore] = useState('')
  const [periodo, setPeriodo] = useState('')
  const [dal, setDal] = useState('')
  const [approva, setApprova] = useState<string | null>(null)
  const [invio, setInvio] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ err: boolean; text: string } | null>(null)

  const op = (r: Prev) => strDi(primo(r.leads), 'operatore') || 'Non assegnato'
  const sedi = useMemo(() => [...new Set(d.rows.map(r => r.sede))].toSorted(), [d.rows])
  const operatori = useMemo(() => [...new Set(d.rows.map(r => strDi(primo(r.leads), 'operatore') || 'Non assegnato'))].toSorted(), [d.rows])
  const rows = d.rows.filter(r => (!stato || r.stato === stato) && (!sede || r.sede === sede) && (!operatore || op(r) === operatore) && (!dal || r.created_at >= dal))
  const inviati = rows.filter(r => ['inviato', 'firmato', 'rifiutato', 'scaduto'].includes(r.stato))
  const firmati = rows.filter(r => r.stato === 'firmato')
  const attesa = rows.filter(r => r.stato === 'inviato')
  const daApprovare = rows.filter(r => r.stato === 'da_approvare')

  function esito(error: { message: string } | null, ok: string) { setMsg(error ? { err: true, text: error.message } : { err: false, text: ok }); if (!error) setApprova(null); d.reload() }
  async function conferma(e: FormEvent<HTMLFormElement>, r: Prev) {
    e.preventDefault()
    const { error } = await supabase.rpc('b2c_preventivo_approva', { p_id: r.id, p_motivo: formStrings(e.currentTarget)['motivo'] ?? '' })
    esito(error, `Preventivo n. ${r.numero} approvato: ora è una bozza pronta per l'invio.`)
  }
  async function invia(r: Prev) {
    if (!window.confirm(`Inviare al paziente il preventivo n. ${r.numero}? Riceverà per email il link per leggerlo e firmarlo.`)) return
    setInvio(r.id)
    const { ok, dati } = await funzione('preventivo-invia', { id: r.id })
    setInvio(null)
    const avviso = strDi(dati, 'avviso'), link = strDi(dati, 'link')
    setMsg(ok ? { err: avviso !== '', text: avviso ? `${avviso} ${link}` : `Preventivo n. ${r.numero} inviato al paziente.` } : { err: true, text: strDi(dati, 'error') || 'Invio non riuscito.' })
    d.reload()
  }
  async function annulla(r: Prev) {
    if (!window.confirm(`Annullare il preventivo n. ${r.numero}? Non sarà più inviabile né firmabile.`)) return
    const { error } = await supabase.rpc('b2c_preventivo_annulla', { p_id: r.id })
    esito(error, `Preventivo n. ${r.numero} annullato.`)
  }
  const colonne = gestisce ? 10 : 9

  return (
    <>
      <Head title="Preventivi" sub="Preventivi e contratti: bozze, approvazioni, invii e firme.">
        {gestisce && <Link className="btn ghost" to="/preventivi/impostazioni">Impostazioni</Link>}
        {scrive && <Link className="btn" to="/preventivi/nuovo">Nuovo preventivo</Link>}
      </Head>
      {d.err && <div className="banner">{d.err}</div>}
      {msg && <div className={`banner ${msg.err ? '' : 'info'}`} role="status">{msg.text}</div>}
      <div className="kpis" data-testid="prev-kpi">
        <Kpi label="Inviati" value={num(inviati.length)} sub={`${num(rows.length)} preventivi in elenco`} />
        <Kpi label="Firmati" value={num(firmati.length)} sub={euro(firmati.reduce((a, r) => a + r.totale, 0))} />
        <Kpi label="Tasso di firma" value={pct(firmati.length, inviati.length)} sub="Firmati su inviati" />
        <Kpi label="Valore in attesa" value={euro(attesa.reduce((a, r) => a + r.totale, 0))} sub={`${num(attesa.length)} in attesa di firma`} />
        <Kpi label="Da approvare" value={num(daApprovare.length)} sub={gestisce ? 'Margine basso, sconto alto o ore oltre fascia' : 'In attesa di un responsabile'} />
      </div>
      <div className="filters">
        <select aria-label="Stato" value={stato} onChange={e => setStato(e.target.value)}><option value="">Tutti gli stati</option>{Object.entries(STATI_PREV).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select aria-label="Sede" value={sede} onChange={e => setSede(e.target.value)}><option value="">Tutte le sedi</option>{sedi.map(s => <option key={s}>{s}</option>)}</select>
        <select aria-label="Operatore" value={operatore} onChange={e => setOperatore(e.target.value)}><option value="">Tutti gli operatori</option>{operatori.map(s => <option key={s}>{s}</option>)}</select>
        <select aria-label="Periodo" value={periodo} onChange={e => { setPeriodo(e.target.value); setDal(soglia(e.target.value)) }}>{PERIODI.toReversed().map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      </div>
      <div className="tablewrap" data-testid="preventivi">
        <table>
          <thead><tr><th>N.</th><th>Paziente</th><th>Interventi</th><th>Sede</th><th className="right">Totale</th>{gestisce && <th className="right">Margine</th>}<th>Stato</th><th>Scadenza</th><th>Operatore</th><th /></tr></thead>
          <tbody>
            {rows.flatMap(r => {
              const eco: Rec | null = primo(r.b2c_preventivo_economia)
              const modificabile = r.stato === 'bozza' || r.stato === 'da_approvare'
              const riga = (
                <tr key={r.id}>
                  <td className="num">{r.numero}</td><td><b>{nomePaz(r.paziente)}</b></td><td>{interventi(r.b2c_preventivo_righe)}</td><td>{r.sede}</td>
                  <td className="right num">{euro(r.totale)}</td>
                  {gestisce && <td className="right num nowrap">{eco ? `${euro(numDi(eco, 'margine'))} · ${percento(numDi(eco, 'margine_pct'))}` : ''}</td>}
                  <td><span className={`badge ${clsStato(r.stato)}`} title={r.motivo_approvazione ? `Approvato: ${r.motivo_approvazione}` : undefined}>{STATI_PREV[r.stato] ?? r.stato}</span></td>
                  <td className="nowrap">{dateIT(r.scade_at)}</td><td>{op(r)}</td>
                  <td className="right nowrap">
                    {scrive && modificabile && <Link className="btn ghost sm" to={`/preventivi/${r.id}`}>Apri</Link>}
                    {gestisce && r.stato === 'da_approvare' && <> <button className="btn sm" onClick={() => setApprova(approva === r.id ? null : r.id)}>{approva === r.id ? 'Chiudi' : 'Approva'}</button></>}
                    {scrive && r.stato === 'bozza' && <> <button className="btn sm" disabled={invio === r.id} onClick={() => void invia(r)}>{invio === r.id ? 'Invio…' : 'Invia'}</button></>}
                    {scrive && r.stato !== 'firmato' && r.stato !== 'annullato' && <> <button className="btn ghost sm" onClick={() => void annulla(r)}>Annulla</button></>}
                  </td>
                </tr>
              )
              if (approva !== r.id) return [riga]
              return [riga, (
                <tr key={`${r.id}-a`} className="riga-form"><td colSpan={colonne}>
                  <form className="row" onSubmit={e => void conferma(e, r)}>
                    <input name="motivo" required maxLength={300} style={{ flex: '1 1 320px' }} placeholder="Motivazione dell'approvazione (obbligatoria, resta nello storico)" aria-label="Motivazione" />
                    <button className="btn">Conferma approvazione</button>
                  </form>
                </td></tr>
              )]
            })}
            {!rows.length && <tr><td colSpan={colonne} className="empty">{d.loading ? 'Caricamento…' : 'Nessun preventivo. Creane uno da qui o dalla scheda di un lead.'}</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="small muted" style={{ marginTop: 10 }}>L'invio al paziente e la firma con codice saranno attivi dopo la validazione legale del testo del contratto.</p>
    </>
  )
}
