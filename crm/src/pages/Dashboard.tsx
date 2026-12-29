import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Bars, Columns, Head, Kpi, SlaBadge } from '../components/ui'
import { dateIT, eur, num, probOf, sla, todayISO, weekStart } from '../lib/format'
import { useStore } from '../lib/store'

export default function Dashboard() {
  const { rows, stages, stageMap, tasks, activities, profile, rowMap, setTaskDone, canWrite } = useStore()
  const today = todayISO()

  const m = useMemo(() => {
    const first = stages[0]?.key
    const open = rows.filter(r => stageMap.get(r.deal.stage)?.kind === 'open')
    const working = open.filter(r => r.deal.stage !== first)
    const weighted = open.reduce((s, r) => s + (r.deal.ev_offerta ?? 0) * probOf(r.deal, stageMap.get(r.deal.stage)) / 100, 0)
    const late = working.filter(r => sla(r.deal, stageMap.get(r.deal.stage))?.state === 'late')
    const weekAgo = Date.now() - 7 * 864e5
    const act7 = activities.filter(a => new Date(a.occurred_at).getTime() >= weekAgo).length
    const overdue = tasks.filter(t => !t.done_at && t.due_date < today).length
    const funnel = stages.filter(s => s.kind === 'open' || s.kind === 'won').map(s => {
      const inStage = rows.filter(r => r.deal.stage === s.key)
      const ev = inStage.reduce((x, r) => x + (r.deal.ev_offerta ?? 0), 0)
      return { label: s.key, value: inStage.length, hint: ev ? `EV indicato ${eur(ev)}` : undefined }
    })
    const weeks: { label: string; key: string; value: number }[] = []
    for (let i = 7; i >= 0; i--) {
      const d = new Date(Date.now() - i * 7 * 864e5)
      const key = weekStart(d)
      weeks.push({ key, label: key.slice(8, 10) + '/' + key.slice(5, 7), value: 0 })
    }
    for (const a of activities) {
      const w = weeks.find(x => x.key === weekStart(new Date(a.occurred_at)))
      if (w) w.value++
    }
    return { open, working, weighted, late, act7, overdue, funnel, weeks, qualified: rows.filter(r => r.deal.stage === first).length }
  }, [rows, stages, stageMap, tasks, activities, today])

  const mine = tasks.filter(t => !t.done_at && t.due_date <= today && t.assignee_id === profile?.id).slice(0, 8)

  return (
    <>
      <Head title="Dashboard" sub={`${num(rows.length)} strutture mappate · aggiornamento in tempo reale dal database condiviso`} />
      <div className="kpis">
        <Kpi label="Dossier in lavorazione" value={num(m.working.length)} sub={`${num(m.qualified)} target qualificati da contattare`} />
        <Kpi label="EV ponderato" value={eur(m.weighted)} sub="EV offerta × probabilità, deal aperti" />
        <Kpi label="Attività ultimi 7 giorni" value={num(m.act7)} sub="Chiamate, email, incontri, note" />
        <Kpi label="Task scaduti" value={num(m.overdue)} sub="Tutto il team" />
        <Kpi label="Dossier oltre SLA" value={num(m.late.length)} sub="Permanenza nello stadio oltre il limite" />
      </div>
      <div className="grid g23">
        <div className="card">
          <h2>Pipeline per stadio (numero di strutture)</h2>
          <Bars data={m.funnel} fmt={num} />
        </div>
        <div className="card">
          <h2>Attività registrate per settimana</h2>
          <Columns data={m.weeks} unit="attività" />
        </div>
      </div>
      <div className="grid g2" style={{ marginTop: 14 }}>
        <div className="card">
          <h2>Le mie scadenze di oggi e arretrate</h2>
          {!mine.length && <div className="empty">Nessuna scadenza aperta.</div>}
          {mine.map(t => (
            <div className="task" key={t.id}>
              <input type="checkbox" aria-label="Segna come completato" disabled={!canWrite} onChange={() => void setTaskDone(t.id, true)} />
              <div className="tt"><Link to={`/strutture/${t.company_id}`}>{rowMap.get(t.company_id)?.denominazione ?? 'Struttura'}</Link>
                <div className="small muted">{t.kind === 'Richiamo' ? 'Richiamo: ' : ''}{t.title}</div></div>
              <span className={`badge ${t.due_date < today ? 'late' : 'warn'}`}>{dateIT(t.due_date)}</span>
            </div>
          ))}
          <div style={{ marginTop: 8 }}><Link to="/agenda">Apri l'agenda completa</Link></div>
        </div>
        <div className="card">
          <h2>Dossier oltre SLA</h2>
          {!m.late.length && <div className="empty">Nessun dossier in ritardo.</div>}
          {m.late.slice(0, 8).map(r => (
            <div className="task" key={r.id}>
              <div className="tt"><Link to={`/strutture/${r.id}`}>{r.denominazione}</Link><div className="small muted">{r.deal.stage}</div></div>
              <SlaBadge deal={r.deal} stage={stageMap.get(r.deal.stage)} />
            </div>
          ))}
        </div>
      </div>
    </>
  )
}
