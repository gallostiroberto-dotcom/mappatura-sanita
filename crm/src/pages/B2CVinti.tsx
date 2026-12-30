import { useEffect, useMemo, useState } from 'react'
import { Head, Kpi } from '../components/ui'
import { csvDownload, dateIT, num } from '../lib/format'
import { PERIODI, nameOf, pct, since, useB2C } from '../lib/b2c'
import { supabase } from '../lib/supabase'
import { LEAD_SOURCES } from '../lib/types'

/** Registro delle chiusure: lead negli stadi marcati "Vinto". La data di chiusura è nota solo per i passaggi avvenuti in questo CRM. */
export default function B2CVinti() {
  const d = useB2C()
  const [periodo, setPeriodo] = useState('sempre')
  const [q, setQ] = useState('')
  const [closedAt, setClosedAt] = useState<Map<string, string>>(new Map())
  const wonNames = useMemo(() => [...new Set(d.stages.filter(s => s.is_won).map(s => s.nome))], [d.stages])
  const won = useMemo(() => d.leads.filter(l => d.stageById.get(l.stage_id ?? '')?.is_won), [d.leads, d.stageById])

  useEffect(() => {
    if (!wonNames.length) return
    let live = true
    void supabase.from('b2c_stage_events').select('lead_id,at').in('to_nome', wonNames).eq('causa', 'cambio stadio').order('at', { ascending: true }).limit(5000)
      .then(({ data }) => { if (live) setClosedAt(new Map((data ?? []).map(e => [String(e.lead_id), String(e.at)]))) })
    return () => { live = false }
  }, [wonNames])

  const rows = useMemo(() => {
    const t = since(periodo), k = q.trim().toLowerCase()
    return won.filter(l => new Date(closedAt.get(l.id) ?? l.created_at).getTime() >= t)
      .filter(l => !k || nameOf(l).toLowerCase().includes(k) || (l.operatore ?? '').toLowerCase().includes(k))
  }, [won, closedAt, periodo, q])

  return (
    <>
      <Head title="Vinti" sub="Registro delle chiusure: chi ha chiuso, quando e da quale fonte.">
        <button className="btn ghost" disabled={!rows.length} onClick={() => csvDownload('vinti.csv', ['Chiusura', 'Lead', 'Telefono', 'Operatore', 'Fonte', 'Creato'],
          rows.map(l => [closedAt.get(l.id) ?? '', nameOf(l), l.telefono, l.operatore, LEAD_SOURCES[l.source] ?? l.source, l.created_at]))}>Esporta CSV</button>
      </Head>
      {d.err && <div className="banner">{d.err}</div>}
      <div className="kpis">
        <Kpi label="Chiusure nel periodo" value={num(rows.length)} sub={PERIODI.find(p => p[0] === periodo)?.[1]} />
        <Kpi label="Chiusure totali" value={num(won.length)} sub={`${pct(won.length, d.leads.length)} dei lead`} />
        <Kpi label="Valore totale" value="n.d." sub="Disponibile con preventivi e prodotti" />
      </div>
      <div className="filters">
        <input type="search" placeholder="Cerca lead o operatore" value={q} onChange={e => setQ(e.target.value)} />
        <select aria-label="Periodo" value={periodo} onChange={e => setPeriodo(e.target.value)}>{PERIODI.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      </div>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Chiusura</th><th>Lead</th><th>Chiuso da</th><th>Fonte</th><th>Lead creato il</th></tr></thead>
          <tbody>
            {rows.map(l => (
              <tr key={l.id}>
                <td className="nowrap">{closedAt.has(l.id) ? dateIT(closedAt.get(l.id)) : <span className="muted">Prima dell'importazione</span>}</td>
                <td><b>{nameOf(l)}</b><div className="small muted">{l.telefono}</div></td>
                <td>{l.operatore ?? ''}</td>
                <td><span className="badge">{LEAD_SOURCES[l.source] ?? l.source}</span></td>
                <td className="nowrap">{dateIT(l.created_at)}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={5} className="empty">{d.loading ? 'Caricamento…' : 'Nessuna chiusura nel periodo.'}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  )
}
