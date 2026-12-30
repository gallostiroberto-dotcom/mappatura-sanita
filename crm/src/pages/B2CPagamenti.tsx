import { useMemo, useState } from 'react'
import { Head, Kpi } from '../components/ui'
import { csvDownload, dateIT, num } from '../lib/format'
import { euro, useRows } from '../lib/b2c'

interface Pag { id: string; paziente: string; stato: string; data_firma: string | null; totale: number; incassato: number; residuo: number; metodo: string | null; commissione: number | null; netto_incasso: number | null; data_incasso: string | null }
const cls = (s: string) => (/acconto|saldat|pagat/i.test(s) && !/da pagare/i.test(s) ? 'ok' : /attesa/i.test(s) ? 'warn' : '')

export default function B2CPagamenti() {
  const d = useRows<Pag>('b2c_pagamenti', 'id,paziente,stato,data_firma,totale,incassato,residuo,metodo,commissione,netto_incasso,data_incasso', 'data_firma', false)
  const [stato, setStato] = useState('')
  const [q, setQ] = useState('')
  const stati = useMemo(() => [...new Set(d.rows.map(r => r.stato))].slice().sort(), [d.rows])
  const rows = d.rows.filter(r => (!stato || r.stato === stato) && (!q.trim() || r.paziente.toLowerCase().includes(q.trim().toLowerCase())))
  const sum = (f: (r: Pag) => number | null) => rows.reduce((a, r) => a + Number(f(r) ?? 0), 0)

  return (
    <>
      <Head title="Pagamenti" sub="Stato di pagamento dei preventivi firmati: da pagare, acconti, bonifici in attesa e commissioni.">
        <button className="btn ghost" disabled={!rows.length} onClick={() => csvDownload('pagamenti.csv', ['Paziente', 'Stato', 'Data firma', 'Totale', 'Incassato', 'Residuo', 'Metodo', 'Commissione', 'Netto', 'Data incasso'],
          rows.map(r => [r.paziente, r.stato, r.data_firma, r.totale, r.incassato, r.residuo, r.metodo, r.commissione, r.netto_incasso, r.data_incasso]))}>Esporta CSV</button>
      </Head>
      {d.err && <div className="banner">{d.err}</div>}
      <div className="kpis">
        <Kpi label="Contratti firmati" value={num(rows.length)} sub={`Ticket medio ${rows.length ? euro(Math.round(sum(r => r.totale) / rows.length)) : 'n.d.'}`} />
        <Kpi label="Valore totale" value={euro(sum(r => r.totale))} />
        <Kpi label="Incassato" value={euro(sum(r => r.incassato))} sub={`Commissioni ${euro(sum(r => r.commissione))}`} />
        <Kpi label="Residuo da incassare" value={euro(sum(r => r.residuo))} />
      </div>
      <div className="filters">
        <input type="search" placeholder="Cerca paziente" value={q} onChange={e => setQ(e.target.value)} />
        <select aria-label="Stato" value={stato} onChange={e => setStato(e.target.value)}><option value="">Tutti gli stati</option>{stati.map(s => <option key={s}>{s}</option>)}</select>
      </div>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Paziente</th><th>Stato</th><th>Firma</th><th className="right">Totale</th><th className="right">Incassato</th><th className="right">Residuo</th><th>Metodo</th><th className="right">Commissione</th><th>Incasso</th></tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.id}><td><b>{r.paziente}</b></td><td><span className={`badge ${cls(r.stato)}`}>{r.stato}</span></td><td className="nowrap">{dateIT(r.data_firma)}</td>
                <td className="right num">{euro(Number(r.totale))}</td><td className="right num">{euro(Number(r.incassato))}</td><td className="right num">{euro(Number(r.residuo))}</td>
                <td>{r.metodo ?? ''}</td><td className="right num">{r.commissione == null ? '' : euro(Number(r.commissione))}</td><td className="nowrap">{dateIT(r.data_incasso)}</td></tr>
            ))}
            {!rows.length && <tr><td colSpan={9} className="empty">{d.loading ? 'Caricamento…' : 'Nessun pagamento.'}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  )
}
