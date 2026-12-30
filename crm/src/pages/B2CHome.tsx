import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bars, Head, Kpi } from '../components/ui'
import { num } from '../lib/format'
import { APP_COLS, PAG_COLS, answered, dayKey, euro, ms, pct, useB2C, useRows, useRuolo, type Appuntamento, type Pagamento } from '../lib/b2c'

const hm = (iso: string) => new Date(iso).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
const STATI: Record<string, [string, string]> = { scheduled: ['Da confermare', 'warn'], confirmed: ['Confermato', 'ok'], completed: ['Svolto', ''], cancelled: ['Annullato', 'late'], no_show: ['Non presentato', 'late'] }

export default function B2CHome() {
  const d = useB2C()
  const { analisi } = useRuolo()
  const app = useRows<Appuntamento>('b2c_appuntamenti', APP_COLS, 'inizio')
  const pag = useRows<Pagamento>('b2c_pagamenti', PAG_COLS, 'data_firma', false)
  const [now] = useState(() => Date.now())
  const today = dayKey(new Date(now).toISOString())

  const open = useMemo(() => d.leads.filter(l => { const s = d.stageById.get(l.stage_id ?? ''); return !s?.is_won && !s?.is_lost }), [d.leads, d.stageById])
  const daContattare = open.filter(l => d.stageById.get(l.stage_id ?? '')?.is_pool)
  const leadOggi = d.leads.filter(l => dayKey(l.created_at) === today).length
  const lead7 = d.leads.filter(l => ms(l.created_at) >= now - 7 * 864e5).length
  const chiamateOggi = d.calls.filter(c => dayKey(c.started_at) === today)
  const oggi = app.rows.filter(a => dayKey(a.inizio) === today && a.stato !== 'cancelled')
  const daConfermare = app.rows.filter(a => dayKey(a.inizio) >= today && a.stato === 'scheduled').length
  const won = d.leads.filter(l => d.stageById.get(l.stage_id ?? '')?.is_won).length
  const residuo = pag.rows.reduce((a, r) => a + r.residuo, 0), incassato = pag.rows.reduce((a, r) => a + r.incassato, 0)
  const perStadio = useMemo(() => d.stages.filter(s => !s.is_won && !s.is_lost).map(s => ({ label: s.nome, value: open.filter(l => l.stage_id === s.id).length })), [d.stages, open])
  const err = d.err ?? app.err ?? pag.err

  return (
    <>
      <Head title="Home" sub={`Situazione di oggi, ${new Date(now).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}.`} />
      {err && <div className="banner">{err}</div>}
      <div className="kpis">
        <Kpi label="Nuovi lead oggi" value={num(leadOggi)} sub={`${num(lead7)} negli ultimi 7 giorni`} />
        <Kpi label="Da contattare" value={num(daContattare.length)} sub={`${num(open.length)} lead aperti in pipeline`} />
        <Kpi label="Appuntamenti oggi" value={num(oggi.length)} sub={`${num(daConfermare)} futuri da confermare`} />
        <Kpi label="Chiamate oggi" value={num(chiamateOggi.length)} sub={`${num(chiamateOggi.filter(c => answered(c.esito, c.duration_sec)).length)} con risposta`} />
        <Kpi label="Vinti" value={num(won)} sub={`Conversione ${pct(won, d.leads.length)}`} />
        {analisi && <Kpi label="Da incassare" value={euro(residuo)} sub={`Incassato ${euro(incassato)}`} />}
      </div>
      <div className="grid g2">
        <div className="card" data-testid="home-agenda">
          <h2>Agenda di oggi</h2>
          {oggi.map(a => (
            <div className="task" key={a.id}>
              <span className="num nowrap" style={{ width: 52 }}>{hm(a.inizio)}</span>
              <span className="tt"><b>{a.titolo}</b></span>
              {a.advisor && <span className="small muted">{a.advisor}</span>}
              <span className={`badge ${STATI[a.stato]?.[1] ?? ''}`}>{STATI[a.stato]?.[0] ?? a.stato}</span>
            </div>
          ))}
          {!oggi.length && <div className="empty">{app.loading ? 'Caricamento…' : 'Nessun appuntamento oggi.'}</div>}
          <p className="small" style={{ margin: '10px 0 0' }}><Link to="/calendario">Apri il calendario</Link></p>
        </div>
        <div className="card">
          <h2>Lead aperti per fase</h2>
          <Bars data={perStadio} fmt={num} />
          <p className="small" style={{ margin: '10px 0 0' }}><Link to="/lead">Apri la pipeline</Link>{analisi && <> · <Link to="/pipeline-squadre">Controlla gli avvisi</Link></>}</p>
        </div>
      </div>
    </>
  )
}
