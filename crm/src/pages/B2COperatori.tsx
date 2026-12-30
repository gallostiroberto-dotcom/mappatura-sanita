import { useMemo, useState } from 'react'
import { Head, Kpi } from '../components/ui'
import { num } from '../lib/format'
import { APP_COLS, PAG_COLS, PERIODI, answered, euro, ms, pct, since, useB2C, useOperatori, useRows, type Appuntamento, type Pagamento } from '../lib/b2c'

const ore = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : `${Math.round(s / 60)} min`)
interface Riga { lead: number; chiamate: number; risposte: number; durata: number; appuntamenti: number; vinti: number; valore: number }

export default function B2COperatori() {
  const d = useB2C()
  const app = useRows<Appuntamento>('b2c_appuntamenti', APP_COLS, 'inizio')
  const pag = useRows<Pagamento>('b2c_pagamenti', PAG_COLS, 'data_firma', false)
  const { operatori, nomeDi } = useOperatori()
  const [periodo, setPeriodo] = useState('30')
  const t = useMemo(() => since(periodo), [periodo])

  const righe = useMemo(() => {
    const m = new Map<string, Riga>()
    const get = (k: string) => { let r = m.get(k); if (!r) { r = { lead: 0, chiamate: 0, risposte: 0, durata: 0, appuntamenti: 0, vinti: 0, valore: 0 }; m.set(k, r) } return r }
    for (const o of operatori) get(o.nome)
    for (const l of d.leads) if (ms(l.created_at) >= t) { const r = get(nomeDi(l.operatore)); r.lead++; if (d.stageById.get(l.stage_id ?? '')?.is_won) r.vinti++ }
    for (const c of d.calls) if (ms(c.started_at) >= t) { const r = get(nomeDi(c.agente)); r.chiamate++; if (answered(c.esito, c.duration_sec)) { r.risposte++; r.durata += c.duration_sec ?? 0 } }
    for (const a of app.rows) if (ms(a.inizio) >= t && a.stato !== 'cancelled') get(nomeDi(a.advisor ?? (a.lead_id ? d.leadById.get(a.lead_id)?.operatore : null))).appuntamenti++
    for (const p of pag.rows) if (p.data_firma && ms(`${p.data_firma}T12:00:00`) >= t) get(nomeDi(p.lead_id ? d.leadById.get(p.lead_id)?.operatore : null)).valore += p.totale
    return [...m].map(([nome, r]) => ({ nome, ...r })).toSorted((a, b) => b.chiamate + b.lead - (a.chiamate + a.lead))
  }, [operatori, d.leads, d.calls, d.stageById, d.leadById, app.rows, pag.rows, t, nomeDi])
  const tot = (f: (r: Riga) => number) => righe.reduce((a, r) => a + f(r), 0)

  return (
    <>
      <Head title="Operatori" sub="Attività e risultati per operatore nel periodo scelto.">
        <select aria-label="Periodo" value={periodo} onChange={e => setPeriodo(e.target.value)}>{PERIODI.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      </Head>
      {(d.err ?? app.err ?? pag.err) && <div className="banner">{d.err ?? app.err ?? pag.err}</div>}
      <div className="kpis">
        <Kpi label="Operatori" value={num(operatori.filter(o => o.attivo).length)} sub="Attivi nel progetto" />
        <Kpi label="Chiamate" value={num(tot(r => r.chiamate))} sub={`${pct(tot(r => r.risposte), tot(r => r.chiamate))} con risposta`} />
        <Kpi label="Appuntamenti" value={num(tot(r => r.appuntamenti))} sub="Non annullati, nel periodo" />
        <Kpi label="Contratti firmati" value={euro(tot(r => r.valore))} sub="Valore firmato nel periodo" />
      </div>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Operatore</th><th className="right">Lead acquisiti</th><th className="right">Chiamate</th><th className="right">Con risposta</th><th className="right">Tasso</th><th className="right">Tempo in linea</th><th className="right">Appuntamenti</th><th className="right">Vinti</th><th className="right">Valore firmato</th></tr></thead>
          <tbody>
            {righe.map(r => <tr key={r.nome}><td><b>{r.nome}</b></td><td className="right num">{num(r.lead)}</td><td className="right num">{num(r.chiamate)}</td><td className="right num">{num(r.risposte)}</td><td className="right num">{pct(r.risposte, r.chiamate)}</td><td className="right num">{ore(r.durata)}</td><td className="right num">{num(r.appuntamenti)}</td><td className="right num">{num(r.vinti)}</td><td className="right num">{euro(r.valore)}</td></tr>)}
            {!righe.length && <tr><td colSpan={9} className="empty">{d.loading ? 'Caricamento…' : 'Nessun dato.'}</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="small muted" style={{ marginTop: 10 }}>I lead acquisiti e i vinti seguono l'operatore assegnato al lead; il valore firmato segue l'operatore del lead che ha firmato. I compensi per lead non sono ancora configurati.</p>
    </>
  )
}
