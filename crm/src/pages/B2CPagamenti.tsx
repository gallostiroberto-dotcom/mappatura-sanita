import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Head, Kpi } from '../components/ui'
import { csvDownload, dateIT, num } from '../lib/format'
import { euro, useRows, useRuolo } from '../lib/b2c'
import { formStrings } from '../lib/forms'
import { supabase } from '../lib/supabase'

interface Pag { id: string; paziente: string; stato: string; data_firma: string | null; totale: number; incassato: number; residuo: number; metodo: string | null; commissione: number | null; netto_incasso: number | null; data_incasso: string | null }
const cls = (s: string) => (/acconto|saldat|pagat/i.test(s) && !/da pagare/i.test(s) ? 'ok' : /attesa/i.test(s) ? 'warn' : '')
const inAttesa = (r: Pag) => /bonifico in attesa/i.test(r.stato) && r.residuo > 0
const METODI = ['Bonifico', 'Carta', 'Klarna', 'Finanziamento', 'Contanti', 'Assegno']
const SOGLIA_GIORNI = 7
const oggiIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const giorniTra = (da: string | null, a: string) => (da ? Math.max(0, Math.round((Date.parse(`${a}T12:00:00`) - Date.parse(`${da}T12:00:00`)) / 86400000)) : 0)

export default function B2CPagamenti() {
  const d = useRows<Pag>('b2c_pagamenti', 'id,paziente,stato,data_firma,totale,incassato,residuo,metodo,commissione,netto_incasso,data_incasso', 'data_firma', false)
  const { gestisce } = useRuolo()
  const [oggi] = useState(oggiIso)
  const [stato, setStato] = useState('')
  const [q, setQ] = useState('')
  const [aperto, setAperto] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ err: boolean; text: string } | null>(null)
  const [conIncassi, setConIncassi] = useState<Set<string>>(new Set())
  const [giro, setGiro] = useState(0)

  useEffect(() => {
    let live = true
    void supabase.from('b2c_incassi').select('pagamento_id').limit(5000).then(r => { if (live) setConIncassi(new Set((r.data ?? []).map(x => x.pagamento_id))) })
    return () => { live = false }
  }, [giro])

  const stati = useMemo(() => [...new Set(d.rows.map(r => r.stato))].toSorted(), [d.rows])
  const attesa = useMemo(() => d.rows.filter(inAttesa), [d.rows])
  const vecchi = attesa.filter(r => giorniTra(r.data_firma, oggi) > SOGLIA_GIORNI)
  const piuVecchio = attesa.reduce((m, r) => Math.max(m, giorniTra(r.data_firma, oggi)), 0)
  const rows = d.rows.filter(r => (!stato || (stato === '__attesa' ? inAttesa(r) : r.stato === stato)) && (!q.trim() || r.paziente.toLowerCase().includes(q.trim().toLowerCase())))
  const sum = (f: (r: Pag) => number | null) => rows.reduce((a, r) => a + (f(r) ?? 0), 0)

  function fatto(error: { message: string } | null, ok: string) {
    setMsg(error ? { err: true, text: error.message } : { err: false, text: ok })
    if (!error) setAperto(null)
    setGiro(g => g + 1)
    d.reload()
  }
  async function conferma(e: FormEvent<HTMLFormElement>, r: Pag) {
    e.preventDefault(); const f = formStrings(e.currentTarget)
    const importo = Number((f['importo'] ?? '').replace(',', '.'))
    if (!(importo > 0)) { setMsg({ err: true, text: "Indica un importo maggiore di zero." }); return }
    const { error } = await supabase.rpc('b2c_incasso', { pag: r.id, p_importo: importo, p_data: f['data'] ?? oggi, p_metodo: f['metodo'] ?? 'Bonifico', p_riferimento: f['riferimento'] ?? '' })
    fatto(error, `Incasso di ${euro(importo)} confermato per ${r.paziente}.`)
  }
  async function annulla(r: Pag) {
    if (!window.confirm(`Annullare l'ultimo incasso confermato per ${r.paziente}? Il pagamento torna allo stato precedente.`)) return
    const { error } = await supabase.rpc('b2c_incasso_annulla', { pag: r.id })
    fatto(error, `Ultimo incasso di ${r.paziente} annullato.`)
  }
  const colonne = gestisce ? 11 : 10

  return (
    <>
      <Head title="Pagamenti" sub="Stato di pagamento dei preventivi firmati: da pagare, acconti, bonifici in attesa e commissioni.">
        <button className="btn ghost" disabled={!rows.length} onClick={() => csvDownload('pagamenti.csv', ['Paziente', 'Stato', 'Data firma', 'Totale', 'Incassato', 'Residuo', 'Metodo', 'Commissione', 'Netto', 'Data incasso'],
          rows.map(r => [r.paziente, r.stato, r.data_firma, r.totale, r.incassato, r.residuo, r.metodo, r.commissione, r.netto_incasso, r.data_incasso]))}>Esporta CSV</button>
      </Head>
      {d.err && <div className="banner">{d.err}</div>}
      {msg && <div className={`banner ${msg.err ? '' : 'info'}`} role="status">{msg.text}</div>}
      {attesa.length > 0 && (
        <div className="banner warn" data-testid="avviso-bonifici">
          <b>{num(attesa.length)} bonifici in attesa di conferma</b> per {euro(attesa.reduce((a, r) => a + r.residuo, 0))}. {vecchi.length > 0
            ? `${num(vecchi.length)} attendono da più di ${SOGLIA_GIORNI} giorni, il più vecchio da ${num(piuVecchio)}: verifica l'estratto conto o sollecita il paziente.`
            : `Il più vecchio attende da ${num(piuVecchio)} giorni.`}{' '}
          {stato !== '__attesa' && <button className="btn ghost sm" onClick={() => setStato('__attesa')}>Mostra solo questi</button>}
        </div>
      )}
      <div className="kpis">
        <Kpi label="Contratti firmati" value={num(rows.length)} sub={`Ticket medio ${rows.length ? euro(Math.round(sum(r => r.totale) / rows.length)) : 'n.d.'}`} />
        <Kpi label="Valore totale" value={euro(sum(r => r.totale))} />
        <Kpi label="Incassato" value={euro(sum(r => r.incassato))} sub={`Commissioni ${euro(sum(r => r.commissione))}`} />
        <Kpi label="Residuo da incassare" value={euro(sum(r => r.residuo))} />
      </div>
      <div className="filters">
        <input type="search" placeholder="Cerca paziente" value={q} onChange={e => setQ(e.target.value)} />
        <select aria-label="Stato" value={stato} onChange={e => setStato(e.target.value)}><option value="">Tutti gli stati</option><option value="__attesa">Bonifici da confermare</option>{stati.map(s => <option key={s}>{s}</option>)}</select>
      </div>
      <div className="tablewrap" data-testid="pagamenti">
        <table>
          <thead><tr><th>Paziente</th><th>Stato</th><th>Firma</th><th className="right">Attesa</th><th className="right">Totale</th><th className="right">Incassato</th><th className="right">Residuo</th><th>Metodo</th><th className="right">Commissione</th><th>Incasso</th>{gestisce && <th />}</tr></thead>
          <tbody>
            {rows.flatMap(r => {
              const gg = giorniTra(r.data_firma, oggi)
              const riga = (
                <tr key={r.id}><td><b>{r.paziente}</b></td><td><span className={`badge ${cls(r.stato)}`}>{r.stato}</span></td><td className="nowrap">{dateIT(r.data_firma)}</td>
                  <td className="right num nowrap">{r.residuo > 0 ? <span className={inAttesa(r) && gg > SOGLIA_GIORNI ? 'badge late' : ''}>{num(gg)} gg</span> : ''}</td>
                  <td className="right num">{euro(r.totale)}</td><td className="right num">{euro(r.incassato)}</td><td className="right num">{euro(r.residuo)}</td>
                  <td>{r.metodo ?? ''}</td><td className="right num">{r.commissione == null ? '' : euro(r.commissione)}</td><td className="nowrap">{dateIT(r.data_incasso)}</td>
                  {gestisce && <td className="right nowrap">
                    {r.residuo > 0 && <button className="btn sm" onClick={() => setAperto(aperto === r.id ? null : r.id)}>{aperto === r.id ? 'Chiudi' : 'Conferma incasso'}</button>}
                    {conIncassi.has(r.id) && <> <button className="btn ghost sm" onClick={() => void annulla(r)}>Annulla ultimo</button></>}
                  </td>}
                </tr>
              )
              if (aperto !== r.id) return [riga]
              return [riga, (
                <tr key={`${r.id}-f`} className="riga-form"><td colSpan={colonne}>
                  <form className="row" onSubmit={e => void conferma(e, r)}>
                    <label className="row small">Importo (€) <input name="importo" inputMode="decimal" required defaultValue={r.residuo} style={{ width: 110 }} /></label>
                    <label className="row small">Data <input name="data" type="date" required defaultValue={oggi} max={oggi} /></label>
                    <label className="row small">Metodo <select name="metodo" defaultValue="Bonifico">{METODI.map(m => <option key={m}>{m}</option>)}</select></label>
                    <input name="riferimento" maxLength={120} placeholder="Riferimento o CRO (facoltativo)" aria-label="Riferimento" />
                    <button className="btn">Registra incasso</button>
                    <span className="small muted">Residuo {euro(r.residuo)}: con un importo inferiore resta un acconto.</span>
                  </form>
                </td></tr>
              )]
            })}
            {!rows.length && <tr><td colSpan={colonne} className="empty">{d.loading ? 'Caricamento…' : 'Nessun pagamento.'}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  )
}
