import { useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Head } from '../components/ui'
import { dateIT, num, todayISO } from '../lib/format'
import { useStore } from '../lib/store'
import type { Task } from '../lib/types'

export default function Agenda() {
  const s = useStore()
  const [who, setWho] = useState<string>(s.profile?.id ?? '')
  const [kind, setKind] = useState('')
  const [esito, setEsito] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const today = todayISO()
  const horizon = new Date(Date.now() + 14 * 864e5).toLocaleDateString('sv-SE')

  const groups = useMemo(() => {
    const open = s.tasks.filter(t => !t.done_at && (!who || (who === 'none' ? !t.assignee_id : t.assignee_id === who)) && (!kind || t.kind === kind))
    return {
      late: open.filter(t => t.due_date < today), today: open.filter(t => t.due_date === today),
      next: open.filter(t => t.due_date > today && t.due_date <= horizon), later: open.filter(t => t.due_date > horizon),
    }
  }, [s.tasks, who, kind, today, horizon])

  async function closeCall(e: FormEvent<HTMLFormElement>, t: Task) {
    e.preventDefault(); setErr(null)
    const d = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    const er = await s.addActivity({ company_id: t.company_id, type: 'Chiamata', occurred_at: new Date().toISOString(), esito: d.esito ? Number(d.esito) : null, testo: d.testo.trim() })
    if (er) return setErr(er)
    if (d.richiamo) await s.addTask({ company_id: t.company_id, title: t.title, kind: 'Richiamo', due_date: d.richiamo, assignee_id: t.assignee_id })
    await s.setTaskDone(t.id, true)
    setEsito(null)
  }

  const section = (title: string, list: Task[], cls: string) => (
    <div className="card" style={{ marginBottom: 14 }}>
      <h2>{title} <span className="muted">({num(list.length)})</span></h2>
      {!list.length && <div className="empty">Nessuna scadenza.</div>}
      {list.slice(0, 100).map(t => (
        <div key={t.id}>
          <div className="task">
            <input type="checkbox" disabled={!s.canWrite} onChange={() => void s.setTaskDone(t.id, true)} aria-label="Segna come completato" />
            <div className="tt"><Link to={`/strutture/${t.company_id}`}><b>{s.rowMap.get(t.company_id)?.denominazione ?? 'Struttura'}</b></Link>
              <div>{t.title}</div>
              <div className="small muted">{s.userName(t.assignee_id)}{t.source === 'automation' ? ' · generato da automazione' : ''}</div></div>
            <span className="badge">{t.kind}</span>
            <span className={`badge ${cls}`}>{dateIT(t.due_date)}</span>
            {s.canWrite && <button className="btn ghost sm" onClick={() => setEsito(esito === t.id ? null : t.id)}>Registra chiamata</button>}
            {s.canWrite && <button className="btn danger sm" onClick={() => void s.removeTask(t.id)}>Elimina</button>}
          </div>
          {esito === t.id && (
            <form className="grid" style={{ padding: '4px 0 12px 27px' }} onSubmit={e => void closeCall(e, t)}>
              <textarea name="testo" placeholder="Esito della chiamata e prossimi passi" required />
              <div className="row">
                <select name="esito" aria-label="Esito"><option value="">Esito (1-10)</option>{Array.from({ length: 10 }, (_, i) => <option key={i}>{i + 1}</option>)}</select>
                <label className="row small muted">Nuovo richiamo il <input type="date" name="richiamo" min={today} /></label>
                <button className="btn sm">Salva e chiudi il task</button>
              </div>
            </form>
          )}
        </div>
      ))}
      {list.length > 100 && <div className="small muted">Mostrate le prime 100 scadenze.</div>}
    </div>
  )

  return (
    <>
      <Head title="Agenda e richiami" sub="Task manuali, richiami telefonici e attività generate dalle automazioni." />
      {err && <div className="banner">{err}</div>}
      <div className="filters">
        <select value={who} onChange={e => setWho(e.target.value)} aria-label="Assegnatario">
          <option value="">Tutto il team</option><option value="none">Non assegnati</option>
          {s.profiles.filter(p => p.role !== 'pending').map(p => <option key={p.id} value={p.id}>{p.id === s.profile?.id ? 'Assegnati a me' : p.full_name || p.email}</option>)}
        </select>
        <select value={kind} onChange={e => setKind(e.target.value)} aria-label="Tipo"><option value="">Task e richiami</option><option value="Richiamo">Solo richiami</option><option value="Task">Solo task</option></select>
      </div>
      {section('In ritardo', groups.late, 'late')}
      {section('Oggi', groups.today, 'warn')}
      {section('Prossimi 14 giorni', groups.next, '')}
      {groups.later.length > 0 && section('Oltre 14 giorni', groups.later, '')}
    </>
  )
}
