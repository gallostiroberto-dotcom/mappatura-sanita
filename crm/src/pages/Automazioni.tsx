import { useState, type FormEvent } from 'react'
import { Head } from '../components/ui'
import { useStore } from '../lib/store'
import { supabase } from '../lib/supabase'
import type { Rule, Stage } from '../lib/types'

export default function Automazioni() {
  const { rules, setRules, stages, setStages, isAdmin, tasks } = useStore()
  const [err, setErr] = useState<string | null>(null)
  const generated = tasks.filter(t => t.source === 'automation').length

  async function patchRule(r: Rule, patch: Partial<Rule>) {
    setErr(null)
    const { error } = await supabase.from('automation_rules').update(patch).eq('id', r.id)
    if (error) return setErr(error.message)
    setRules(rules.map(x => (x.id === r.id ? { ...x, ...patch } : x)))
  }
  async function removeRule(r: Rule) {
    if (!window.confirm(`Eliminare la regola "${r.name}"?`)) return
    const { error } = await supabase.from('automation_rules').delete().eq('id', r.id)
    if (error) return setErr(error.message)
    setRules(rules.filter(x => x.id !== r.id))
  }
  async function addRule(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setErr(null)
    const el = e.currentTarget
    const d = Object.fromEntries(new FormData(el)) as Record<string, string>
    const { data, error } = await supabase.from('automation_rules')
      .insert({ name: d.name.trim(), trigger_stage: d.stage, task_title: d.title.trim(), due_in_days: Number(d.days) }).select().single()
    if (error) return setErr(error.message)
    setRules([...rules, data as Rule]); el.reset()
  }
  async function patchStage(s: Stage, patch: Partial<Stage>) {
    setErr(null)
    const { error } = await supabase.from('pipeline_stages').update(patch).eq('key', s.key)
    if (error) return setErr(error.message)
    setStages(stages.map(x => (x.key === s.key ? { ...x, ...patch } : x)))
  }
  const intOrNull = (v: string) => (v.trim() === '' ? null : Math.max(0, Math.round(Number(v))))

  return (
    <>
      <Head title="Automazioni" sub={`Regole eseguite dal database a ogni cambio di stadio · ${generated} task generati negli ultimi 120 giorni`} />
      {err && <div className="banner">{err}</div>}
      {!isAdmin && <div className="banner info">La modifica di regole e SLA è riservata agli amministratori.</div>}
      <h2>Regole: quando un deal entra in uno stadio, crea un task</h2>
      <div className="tablewrap" style={{ marginBottom: 14 }}>
        <table>
          <thead><tr><th>Attiva</th><th>Regola</th><th>Stadio di ingresso</th><th>Task creato</th><th className="right">Scadenza (giorni)</th><th /></tr></thead>
          <tbody>
            {rules.map(r => (
              <tr key={r.id}>
                <td><input type="checkbox" checked={r.active} disabled={!isAdmin} onChange={e => void patchRule(r, { active: e.target.checked })} aria-label={`Regola ${r.name} attiva`} /></td>
                <td><b>{r.name}</b></td>
                <td><span className="badge">{r.trigger_stage}</span></td>
                <td>{isAdmin ? <input style={{ width: '100%', minWidth: 260 }} defaultValue={r.task_title} onBlur={e => { if (e.target.value.trim() && e.target.value !== r.task_title) void patchRule(r, { task_title: e.target.value.trim() }) }} aria-label="Titolo del task" /> : r.task_title}</td>
                <td className="right">{isAdmin ? <input type="number" min={0} style={{ width: 80 }} defaultValue={r.due_in_days} onBlur={e => { const n = intOrNull(e.target.value); if (n != null && n !== r.due_in_days) void patchRule(r, { due_in_days: n }) }} aria-label="Giorni alla scadenza" /> : r.due_in_days}</td>
                <td className="right">{isAdmin && <button className="btn danger sm" onClick={() => void removeRule(r)}>Elimina</button>}</td>
              </tr>
            ))}
            {!rules.length && <tr><td colSpan={6} className="empty">Nessuna regola configurata.</td></tr>}
          </tbody>
        </table>
      </div>
      {isAdmin && (
        <form className="card row" style={{ marginBottom: 22 }} onSubmit={addRule}>
          <input name="name" placeholder="Nome della regola" required />
          <select name="stage" aria-label="Stadio di ingresso">{stages.map(s => <option key={s.key}>{s.key}</option>)}</select>
          <input name="title" placeholder="Titolo del task da creare" required style={{ flex: '1 1 260px' }} />
          <input name="days" type="number" min={0} defaultValue={3} style={{ width: 90 }} aria-label="Giorni alla scadenza" />
          <button className="btn">Aggiungi regola</button>
        </form>
      )}
      <h2>SLA e probabilità per stadio</h2>
      <p className="muted" style={{ marginTop: -6 }}>Lo SLA è il numero massimo di giorni di permanenza nello stadio; la probabilità alimenta l'EV ponderato quando non è indicata sul singolo deal.</p>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Stadio</th><th>Stato</th><th className="right">SLA (giorni)</th><th className="right">Probabilità %</th></tr></thead>
          <tbody>
            {stages.map(s => (
              <tr key={s.key}>
                <td><b>{s.key}</b></td>
                <td>{{ open: 'In corso', won: 'Acquisita', parked: 'Sospesa', lost: 'Chiusa' }[s.kind]}</td>
                <td className="right">{isAdmin ? <input type="number" min={0} style={{ width: 80 }} defaultValue={s.sla_days ?? ''} onBlur={e => { const n = intOrNull(e.target.value); if (n !== s.sla_days) void patchStage(s, { sla_days: n }) }} aria-label={`SLA ${s.key}`} /> : s.sla_days ?? 'n.d.'}</td>
                <td className="right">{isAdmin ? <input type="number" min={0} max={100} style={{ width: 80 }} defaultValue={s.probability} onBlur={e => { const n = Math.min(100, intOrNull(e.target.value) ?? 0); if (n !== s.probability) void patchStage(s, { probability: n }) }} aria-label={`Probabilità ${s.key}`} /> : s.probability}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
