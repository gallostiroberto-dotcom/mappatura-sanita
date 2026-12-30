import { useMemo, useState } from 'react'
import { Head, Kpi } from '../components/ui'
import { num } from '../lib/format'
import { useRows } from '../lib/b2c'

interface App { id: string; titolo: string; inizio: string; fine: string | null; stato: string; advisor: string | null; telefono: string | null }
const STATI: Record<string, [string, string]> = { scheduled: ['Da confermare', 'warn'], confirmed: ['Confermato', 'ok'], completed: ['Svolto', ''], cancelled: ['Annullato', 'late'], no_show: ['Non presentato', 'late'] }
const VISTE: [string, string][] = [['oggi', 'Oggi'], ['7', 'Prossimi 7 giorni'], ['30', 'Prossimi 30 giorni'], ['futuri', 'Tutti i futuri'], ['passati', 'Passati']]
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('sv-SE')
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const hm = (iso: string) => new Date(iso).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })

export default function B2CCalendario() {
  const d = useRows<App>('b2c_appuntamenti', 'id,titolo,inizio,fine,stato,advisor,telefono', 'inizio')
  const [vista, setVista] = useState('7')
  const [stato, setStato] = useState('')
  const [shown, setShown] = useState(20)
  const [now] = useState(() => Date.now())
  const today = dayKey(new Date(now).toISOString())
  const rows = useMemo(() => {
    const r = d.rows.filter(a => !stato || a.stato === stato).filter(a => {
      const t = new Date(a.inizio).getTime(), k = dayKey(a.inizio)
      if (vista === 'oggi') return k === today
      if (vista === 'passati') return k < today
      if (vista === 'futuri') return k >= today
      return k >= today && t < now + Number(vista) * 864e5
    })
    return vista === 'passati' ? r.slice().reverse() : r
  }, [d.rows, vista, stato, today, now])
  const days = useMemo(() => { const m = new Map<string, App[]>(); for (const a of rows) { const k = dayKey(a.inizio); m.set(k, [...(m.get(k) ?? []), a]) } return [...m] }, [rows])
  const futuri = d.rows.filter(a => dayKey(a.inizio) >= today && a.stato !== 'cancelled')

  return (
    <>
      <Head title="Calendario" sub="Agenda degli appuntamenti: chiamate conoscitive e televisite del progetto." />
      {d.err && <div className="banner">{d.err}</div>}
      <div className="kpis">
        <Kpi label="Oggi" value={num(d.rows.filter(a => dayKey(a.inizio) === today && a.stato !== 'cancelled').length)} sub="Appuntamenti in agenda" />
        <Kpi label="Futuri" value={num(futuri.length)} sub={`${num(futuri.filter(a => a.stato === 'scheduled').length)} da confermare`} />
        <Kpi label="Svolti" value={num(d.rows.filter(a => a.stato === 'completed').length)} sub="Segnati come svolti" />
        <Kpi label="Totali" value={num(d.rows.length)} sub={`${num(d.rows.filter(a => a.stato === 'cancelled').length)} annullati`} />
      </div>
      <div className="filters">
        <div className="seg">{VISTE.map(([v, l]) => <button key={v} aria-pressed={vista === v} onClick={() => { setVista(v); setShown(20) }}>{l}</button>)}</div>
        <select aria-label="Stato" value={stato} onChange={e => setStato(e.target.value)}><option value="">Tutti gli stati</option>{Object.entries(STATI).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
        <span className="muted small">{num(rows.length)} appuntamenti</span>
      </div>
      {days.slice(0, shown).map(([k, list]) => (
        <div className="card" key={k} style={{ marginBottom: 12 }} data-day={k}>
          <h3>{dayLabel(list[0].inizio)} · {list.length}</h3>
          {list.map(a => (
            <div className="task" key={a.id}>
              <span className="num nowrap" style={{ width: 96 }}>{hm(a.inizio)}{a.fine ? `–${hm(a.fine)}` : ''}</span>
              <span className="tt"><b>{a.titolo}</b>{a.telefono && <span className="small muted"> · {a.telefono}</span>}</span>
              {a.advisor && <span className="small muted">{a.advisor}</span>}
              <span className={`badge ${STATI[a.stato]?.[1] ?? ''}`}>{STATI[a.stato]?.[0] ?? a.stato}</span>
            </div>
          ))}
        </div>
      ))}
      {!rows.length && <div className="card empty">{d.loading ? 'Caricamento…' : 'Nessun appuntamento in questa vista.'}</div>}
      {days.length > shown && <button className="btn ghost" onClick={() => setShown(shown + 30)}>Mostra altri giorni ({num(days.length - shown)})</button>}
    </>
  )
}
