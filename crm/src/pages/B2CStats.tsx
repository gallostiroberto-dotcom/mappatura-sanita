import { useMemo, useState } from 'react'
import { Bars, Head, Kpi } from '../components/ui'
import { num } from '../lib/format'
import { PERIODI, pct, since, useB2C } from '../lib/b2c'
import { LEAD_SOURCES } from '../lib/types'

export default function B2CStats() {
  const d = useB2C()
  const [periodo, setPeriodo] = useState('30')
  const [now] = useState(() => Date.now())
  const t = useMemo(() => since(periodo), [periodo])
  const leadP = useMemo(() => d.leads.filter(l => new Date(l.created_at).getTime() >= t), [d.leads, t])
  const callP = useMemo(() => d.calls.filter(c => new Date(c.started_at).getTime() >= t), [d.calls, t])
  const isWon = (id: string | null) => !!d.stageById.get(id ?? '')?.is_won
  const isLost = (id: string | null) => !!d.stageById.get(id ?? '')?.is_lost
  const won = d.leads.filter(l => isWon(l.stage_id)).length, lost = d.leads.filter(l => isLost(l.stage_id)).length
  const richiami = d.leads.filter(l => l.next_call_at && new Date(l.next_call_at).getTime() >= now).length

  const perStadio = useMemo(() => {
    const n = new Map<string, number>()
    for (const l of d.leads) n.set(l.stato, (n.get(l.stato) ?? 0) + 1)
    const order = [...new Set(d.stages.map(s => s.nome))]
    return [...order.map(nome => ({ label: nome, value: n.get(nome) ?? 0 })), ...[...n.keys()].filter(k => !order.includes(k)).map(k => ({ label: k, value: n.get(k) ?? 0 }))]
  }, [d.leads, d.stages])
  const perFonte = useMemo(() => {
    const n = new Map<string, number>()
    for (const l of leadP) { const k = LEAD_SOURCES[l.source] ?? l.source; n.set(k, (n.get(k) ?? 0) + 1) }
    return [...n].map(([label, value]) => ({ label, value })).toSorted((a, b) => b.value - a.value)
  }, [leadP])
  const perOperatore = useMemo(() => {
    const m = new Map<string, { tot: number; won: number; lost: number }>()
    for (const l of d.leads) {
      const k = l.operatore ?? 'Non assegnato', r = m.get(k) ?? { tot: 0, won: 0, lost: 0 }
      r.tot++; if (d.stageById.get(l.stage_id ?? '')?.is_won) r.won++; if (d.stageById.get(l.stage_id ?? '')?.is_lost) r.lost++
      m.set(k, r)
    }
    return [...m].map(([nome, r]) => ({ nome, ...r })).toSorted((a, b) => b.tot - a.tot)
  }, [d.leads, d.stageById])

  return (
    <>
      <Head title="Stats" sub="Fotografia operativa: lead, chiamate, richiami e distribuzione della pipeline.">
        <select aria-label="Periodo" value={periodo} onChange={e => setPeriodo(e.target.value)}>{PERIODI.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      </Head>
      {d.err && <div className="banner">{d.err}</div>}
      <div className="kpis">
        <Kpi label="Lead nel periodo" value={num(leadP.length)} sub={`${num(d.leads.length)} totali`} />
        <Kpi label="Chiamate nel periodo" value={num(callP.length)} sub={`${num(d.calls.length)} totali`} />
        <Kpi label="Richiami futuri" value={num(richiami)} sub="Lead con richiamo programmato" />
        <Kpi label="Conversione totale" value={pct(won, d.leads.length)} sub={`${num(won)} vinti · tasso di chiusura ${pct(won, won + lost)}`} />
      </div>
      <div className="grid g23" style={{ marginBottom: 14 }}>
        <div className="card"><h2>Distribuzione pipeline</h2><Bars data={perStadio} fmt={num} /></div>
        <div className="card"><h2>Lead per fonte nel periodo</h2><Bars data={perFonte} fmt={num} /></div>
      </div>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Operatore</th><th className="right">Lead</th><th className="right">Vinti</th><th className="right">Persi</th><th className="right">Conversione</th></tr></thead>
          <tbody>
            {perOperatore.map(r => <tr key={r.nome}><td>{r.nome}</td><td className="right num">{num(r.tot)}</td><td className="right num">{num(r.won)}</td><td className="right num">{num(r.lost)}</td><td className="right num">{pct(r.won, r.tot)}</td></tr>)}
            {!perOperatore.length && <tr><td colSpan={5} className="empty">{d.loading ? 'Caricamento…' : 'Nessun dato.'}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  )
}
