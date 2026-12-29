import { useMemo, useState } from 'react'
import { Bars, Head } from '../components/ui'
import { daysSince, eur, num, todayISO } from '../lib/format'
import { useStore } from '../lib/store'

export default function Analytics() {
  const { rows, stages, stageMap, profiles, activities, tasks, history } = useStore()
  const [days, setDays] = useState(30)
  const today = todayISO()

  const score = useMemo(() => {
    const since = Date.now() - days * 864e5
    return profiles.filter(p => p.role !== 'pending').map(p => {
      const acts = activities.filter(a => a.author_id === p.id && new Date(a.occurred_at).getTime() >= since)
      const rated = acts.filter(a => a.esito != null)
      const moves = history.filter(h => h.changed_by === p.id && new Date(h.changed_at).getTime() >= since)
      const adv = moves.filter(h => (stageMap.get(h.to_stage)?.position ?? 0) > (stageMap.get(h.from_stage ?? '')?.position ?? 0) && stageMap.get(h.to_stage)?.kind !== 'lost' && stageMap.get(h.to_stage)?.kind !== 'parked')
      return {
        p, acts: acts.length, calls: acts.filter(a => a.type === 'Chiamata').length,
        esito: rated.length ? rated.reduce((s, a) => s + (a.esito ?? 0), 0) / rated.length : null,
        done: tasks.filter(t => t.assignee_id === p.id && t.done_at && new Date(t.done_at).getTime() >= since).length,
        late: tasks.filter(t => t.assignee_id === p.id && !t.done_at && t.due_date < today).length,
        adv: adv.length, owned: rows.filter(r => r.deal.owner_id === p.id && stageMap.get(r.deal.stage)?.kind === 'open').length,
      }
    })
  }, [profiles, activities, tasks, history, rows, stageMap, days, today])

  const aging = useMemo(() => stages.filter(s => s.kind === 'open' && s.position > 1).map(s => {
    const inStage = rows.filter(r => r.deal.stage === s.key)
    const avg = inStage.length ? inStage.reduce((x, r) => x + daysSince(r.deal.stage_since), 0) / inStage.length : 0
    return { label: s.key, value: Math.round(avg), hint: `${inStage.length} dossier · SLA ${s.sla_days ?? 'n.d.'} gg` }
  }), [rows, stages])

  const entries = useMemo(() => {
    const since = Date.now() - days * 864e5
    return stages.filter(s => s.position > 1 && (s.kind === 'open' || s.kind === 'won'))
      .map(s => ({ label: s.key, value: history.filter(h => h.to_stage === s.key && new Date(h.changed_at).getTime() >= since).length }))
  }, [history, stages, days])

  const byRegion = useMemo(() => {
    const m = new Map<string, { n: number; ricavi: number }>()
    for (const r of rows) {
      if (r.contendibilita !== 'Indipendente' || !r.regione) continue
      const x = m.get(r.regione) ?? { n: 0, ricavi: 0 }
      x.n++; x.ricavi += r.fatturato ?? 0; m.set(r.regione, x)
    }
    return [...m].map(([label, x]) => ({ label, value: x.n, hint: `ricavi aggregati noti ${eur(x.ricavi)}` })).sort((a, b) => b.value - a.value)
  }, [rows])

  const tiers = ['A', 'B', 'C'] as const
  const matrix = stages.map(s => ({ s, c: tiers.map(t => rows.filter(r => r.deal.stage === s.key && r.tier === t).length) })).filter(x => x.c.some(Boolean))

  return (
    <>
      <Head title="Analytics" sub="Scorecard del team, tempi di permanenza e copertura del mercato.">
        <select value={days} onChange={e => setDays(Number(e.target.value))} aria-label="Periodo">
          <option value={7}>Ultimi 7 giorni</option><option value={30}>Ultimi 30 giorni</option><option value={90}>Ultimi 90 giorni</option>
        </select>
      </Head>
      <h2>Scorecard per responsabile</h2>
      <div className="tablewrap" style={{ marginBottom: 14 }}>
        <table>
          <thead><tr><th>Responsabile</th><th className="right">Dossier aperti</th><th className="right">Attività</th><th className="right">di cui chiamate</th><th className="right">Esito medio</th><th className="right">Avanzamenti di stadio</th><th className="right">Task completati</th><th className="right">Task scaduti</th></tr></thead>
          <tbody>
            {score.map(x => (
              <tr key={x.p.id}>
                <td><b>{x.p.full_name || x.p.email}</b></td>
                <td className="right num">{num(x.owned)}</td><td className="right num">{num(x.acts)}</td><td className="right num">{num(x.calls)}</td>
                <td className="right num">{x.esito != null ? x.esito.toFixed(1).replace('.', ',') : 'n.d.'}</td>
                <td className="right num">{num(x.adv)}</td><td className="right num">{num(x.done)}</td>
                <td className="right">{x.late > 0 ? <span className="badge late">{x.late}</span> : <span className="num">0</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid g2">
        <div className="card"><h2>Giorni medi di permanenza nello stadio (dossier attuali)</h2><Bars data={aging} fmt={v => `${v} gg`} /></div>
        <div className="card"><h2>Ingressi per stadio nel periodo</h2><Bars data={entries} fmt={num} /></div>
        <div className="card"><h2>Strutture indipendenti per regione</h2><Bars data={byRegion} fmt={num} /></div>
        <div className="card">
          <h2>Stadio × tier (numero di strutture)</h2>
          <table>
            <thead><tr><th>Stadio</th>{tiers.map(t => <th key={t} className="right">Tier {t}</th>)}<th className="right">Totale</th></tr></thead>
            <tbody>{matrix.map(({ s, c }) => (
              <tr key={s.key}><td>{s.key}</td>{c.map((n, i) => <td key={i} className="right num">{num(n)}</td>)}<td className="right num"><b>{num(rows.filter(r => r.deal.stage === s.key).length)}</b></td></tr>))}</tbody>
          </table>
        </div>
      </div>
    </>
  )
}
