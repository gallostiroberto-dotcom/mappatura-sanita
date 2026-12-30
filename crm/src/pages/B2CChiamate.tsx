import { useMemo, useState } from 'react'
import { Head, Kpi } from '../components/ui'
import { csvDownload, num } from '../lib/format'
import { PERIODI, dt, mmss, nameOf, pct, since, useB2C } from '../lib/b2c'

const answered = (esito: string | null, dur: number | null) => (esito ? /rispost|answered|ok/i.test(esito) && !/senza|non|no_|miss|nessuna/i.test(esito) : (dur ?? 0) > 0)

export default function B2CChiamate() {
  const d = useB2C()
  const [periodo, setPeriodo] = useState('30')
  const [agente, setAgente] = useState('')
  const [shown, setShown] = useState(100)
  const inPeriod = useMemo(() => { const t = since(periodo); return d.calls.filter(c => new Date(c.started_at).getTime() >= t) }, [d.calls, periodo])
  const agenti = useMemo(() => [...new Set(inPeriod.map(c => c.agente ?? 'Non indicato'))].slice().sort(), [inPeriod])
  const rows = inPeriod.filter(c => !agente || (c.agente ?? 'Non indicato') === agente)
  const risposte = rows.filter(c => answered(c.esito, c.duration_sec))
  const durata = risposte.reduce((a, c) => a + (c.duration_sec ?? 0), 0)
  const persone = new Set(rows.map(c => c.lead_id)).size

  return (
    <>
      <Head title="Chiamate" sub="Storico delle telefonate ricevute dal centralino o registrate a mano sulla scheda del lead.">
        <button className="btn ghost" disabled={!rows.length} onClick={() => csvDownload('chiamate.csv', ['Quando', 'Contatto', 'Telefono', 'Direzione', 'Durata (s)', 'Operatore', 'Esito', 'Centralino'],
          rows.map(c => { const l = d.leadById.get(c.lead_id); return [c.started_at, l ? nameOf(l) : '', l?.telefono, c.direction === 'in' ? 'Entrante' : 'Uscente', c.duration_sec, c.agente, c.esito, c.provider] }))}>Esporta CSV</button>
      </Head>
      {d.err && <div className="banner">{d.err}</div>}
      <div className="filters">
        <select aria-label="Periodo" value={periodo} onChange={e => setPeriodo(e.target.value)}>{PERIODI.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <select aria-label="Operatore" value={agente} onChange={e => setAgente(e.target.value)}><option value="">Tutti gli operatori</option>{agenti.map(a => <option key={a}>{a}</option>)}</select>
      </div>
      <div className="kpis">
        <Kpi label="Chiamate" value={num(rows.length)} sub={PERIODI.find(p => p[0] === periodo)?.[1]} />
        <Kpi label="Con risposta" value={num(risposte.length)} sub={`${pct(risposte.length, rows.length)} delle chiamate`} />
        <Kpi label="Persone contattate" value={num(persone)} sub="Lead distinti" />
        <Kpi label="Durata media" value={risposte.length ? mmss(Math.round(durata / risposte.length)) : 'n.d.'} sub="Sulle chiamate con risposta" />
      </div>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Quando</th><th>Contatto</th><th>Direzione</th><th className="right">Durata</th><th>Operatore</th><th>Esito</th><th>Registrazione</th></tr></thead>
          <tbody>
            {rows.slice(0, shown).map(c => { const l = d.leadById.get(c.lead_id); return (
              <tr key={c.id}>
                <td className="nowrap">{dt(c.started_at)}</td>
                <td><b>{l ? nameOf(l) : 'Lead non disponibile'}</b><div className="small muted">{l?.telefono}</div></td>
                <td>{c.direction === 'in' ? 'Entrante' : 'Uscente'}</td>
                <td className="right num">{mmss(c.duration_sec)}</td>
                <td>{c.agente ?? ''}</td>
                <td>{c.esito && <span className={`badge ${answered(c.esito, c.duration_sec) ? 'ok' : ''}`}>{c.esito}</span>}</td>
                <td>{c.recording_url ? <a href={c.recording_url} target="_blank" rel="noreferrer">Ascolta</a> : ''}</td>
              </tr>
            ) })}
            {!rows.length && <tr><td colSpan={7} className="empty">{d.loading ? 'Caricamento…' : 'Nessuna chiamata nel periodo. Le chiamate compaiono qui quando il centralino è collegato o vengono registrate sulla scheda del lead.'}</td></tr>}
          </tbody>
        </table>
      </div>
      {rows.length > shown && <div style={{ marginTop: 10 }}><button className="btn ghost" onClick={() => setShown(shown + 200)}>Mostra altre ({num(rows.length - shown)})</button></div>}
    </>
  )
}
