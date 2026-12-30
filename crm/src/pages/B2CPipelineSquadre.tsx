import { useMemo, useState } from 'react'
import { Bars, Head, Kpi } from '../components/ui'
import { dateIT, num } from '../lib/format'
import { PAG_COLS, PERIODI, ms, nameOf, since, useB2C, useOperatori, useRows, useStageEvents, type Pagamento } from '../lib/b2c'

export default function B2CPipelineSquadre() {
  const d = useB2C()
  const eventi = useStageEvents()
  const pag = useRows<Pagamento>('b2c_pagamenti', PAG_COLS, 'data_firma', false)
  const { nomeDi } = useOperatori()
  const [periodo, setPeriodo] = useState('30')
  const [soglia, setSoglia] = useState(14)
  const [now] = useState(() => Date.now())
  const t = useMemo(() => since(periodo), [periodo])
  const ev = useMemo(() => eventi.filter(e => d.leadById.has(e.lead_id)), [eventi, d.leadById])

  const ingressi = useMemo(() => {
    const n = new Map<string, number>()
    for (const e of ev) if (e.to_nome && ms(e.at) >= t) n.set(e.to_nome, (n.get(e.to_nome) ?? 0) + 1)
    return d.stages.map(s => ({ label: s.nome, value: n.get(s.nome) ?? 0 }))
  }, [ev, t, d.stages])

  // ultima attività: acquisizione, ultimo cambio di stadio o ultima chiamata
  const ultima = useMemo(() => {
    const m = new Map<string, number>()
    const up = (id: string, v: number) => { if (v > (m.get(id) ?? 0)) m.set(id, v) }
    for (const l of d.leads) up(l.id, ms(l.created_at))
    for (const e of ev) up(e.lead_id, ms(e.at))
    for (const c of d.calls) up(c.lead_id, ms(c.started_at))
    return m
  }, [d.leads, ev, d.calls])
  const fermi = useMemo(() => d.leads
    .filter(l => { const s = d.stageById.get(l.stage_id ?? ''); return !s?.is_won && !s?.is_lost })
    .map(l => ({ l, gg: Math.floor((now - (ultima.get(l.id) ?? now)) / 864e5) }))
    .filter(x => x.gg >= soglia).toSorted((a, b) => b.gg - a.gg), [d.leads, d.stageById, ultima, now, soglia])

  // fase che precede la vittoria nell'ordine della pipeline, escluse le fasi di perdita
  const prima = useMemo(() => { const o = d.stages.filter(s => !s.is_lost); const i = o.findIndex(s => s.is_won); return i > 0 ? o[i - 1].nome : null }, [d.stages])
  const vinte = useMemo(() => new Set(d.stages.filter(s => s.is_won).map(s => s.nome)), [d.stages])
  const saltate = useMemo(() => {
    if (!prima) return []
    const passati = new Map<string, Set<string>>()
    for (const e of ev) { const s = passati.get(e.lead_id) ?? new Set<string>(); if (e.from_nome) s.add(e.from_nome); if (e.to_nome) s.add(e.to_nome); passati.set(e.lead_id, s) }
    return ev.filter(e => e.causa !== 'acquisizione' && e.to_nome && vinte.has(e.to_nome) && !passati.get(e.lead_id)?.has(prima))
  }, [ev, prima, vinte])

  const conPagamento = useMemo(() => new Set(pag.rows.map(p => p.lead_id).filter(Boolean)), [pag.rows])
  const vintiSenza = useMemo(() => d.leads.filter(l => d.stageById.get(l.stage_id ?? '')?.is_won && !conPagamento.has(l.id)), [d.leads, d.stageById, conPagamento])
  const pagatiNonVinti = useMemo(() => pag.rows.filter(p => { const l = p.lead_id ? d.leadById.get(p.lead_id) : undefined; return l && !d.stageById.get(l.stage_id ?? '')?.is_won }), [pag.rows, d.leadById, d.stageById])

  const squadre = useMemo(() => {
    const m = new Map<string, { aperti: number; ingressi: number; vinti: number; fermi: number }>()
    const get = (k: string) => { let r = m.get(k); if (!r) { r = { aperti: 0, ingressi: 0, vinti: 0, fermi: 0 }; m.set(k, r) } return r }
    const fermiId = new Set(fermi.map(x => x.l.id))
    for (const l of d.leads) {
      const r = get(nomeDi(l.operatore)), s = d.stageById.get(l.stage_id ?? '')
      if (s?.is_won) r.vinti++; else if (!s?.is_lost) r.aperti++
      if (fermiId.has(l.id)) r.fermi++
    }
    for (const e of ev) if (ms(e.at) >= t) { const l = d.leadById.get(e.lead_id); if (l) get(nomeDi(l.operatore)).ingressi++ }
    return [...m].map(([nome, r]) => ({ nome, ...r })).toSorted((a, b) => b.aperti - a.aperti)
  }, [d.leads, d.stageById, d.leadById, ev, t, fermi, nomeDi])

  return (
    <>
      <Head title="Pipeline squadre" sub="Ingressi per fase nel periodo e avvisi sulla tenuta della pipeline.">
        <select aria-label="Periodo" value={periodo} onChange={e => setPeriodo(e.target.value)}>{PERIODI.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <select aria-label="Soglia lead fermi" value={soglia} onChange={e => setSoglia(Number(e.target.value))}>{[7, 14, 30, 60].map(v => <option key={v} value={v}>Fermi da {v} giorni</option>)}</select>
      </Head>
      {(d.err ?? pag.err) && <div className="banner">{d.err ?? pag.err}</div>}
      <div className="kpis">
        <Kpi label="Ingressi nel periodo" value={num(ingressi.reduce((a, r) => a + r.value, 0))} sub="Passaggi di fase registrati" />
        <Kpi label="Lead fermi" value={num(fermi.length)} sub={`Aperti, senza attività da ${soglia} giorni`} />
        <Kpi label="Vinti non allineati" value={num(vintiSenza.length + pagatiNonVinti.length)} sub={`${num(vintiSenza.length)} senza pagamento · ${num(pagatiNonVinti.length)} pagamenti su lead non vinti`} />
        <Kpi label="Fasi saltate" value={num(saltate.length)} sub={prima ? `Vinti senza passare da ${prima}` : 'Nessuna fase di vittoria definita'} />
      </div>
      <div className="grid g2" style={{ marginBottom: 14 }}>
        <div className="card"><h2>Ingressi per fase nel periodo</h2><Bars data={ingressi} fmt={num} /></div>
        <div className="card">
          <h2>Per squadra</h2>
          <table>
            <thead><tr><th>Operatore</th><th className="right">Aperti</th><th className="right">Ingressi</th><th className="right">Vinti</th><th className="right">Fermi</th></tr></thead>
            <tbody>{squadre.map(r => <tr key={r.nome}><td>{r.nome}</td><td className="right num">{num(r.aperti)}</td><td className="right num">{num(r.ingressi)}</td><td className="right num">{num(r.vinti)}</td><td className="right num">{num(r.fermi)}</td></tr>)}</tbody>
          </table>
        </div>
      </div>
      <div className="card" style={{ marginBottom: 14 }} data-testid="avviso-allineamento">
        <h2>Vinti non allineati · {num(vintiSenza.length + pagatiNonVinti.length)}</h2>
        <table>
          <thead><tr><th>Lead</th><th>Fase</th><th>Anomalia</th></tr></thead>
          <tbody>
            {vintiSenza.map(l => <tr key={l.id}><td><b>{nameOf(l)}</b></td><td>{l.stato}</td><td>In fase di vittoria senza contratto nei pagamenti</td></tr>)}
            {pagatiNonVinti.map(p => <tr key={p.id}><td><b>{p.paziente}</b></td><td>{(p.lead_id && d.leadById.get(p.lead_id)?.stato) ?? ''}</td><td>Contratto firmato il {dateIT(p.data_firma)} ma lead non in fase di vittoria</td></tr>)}
            {!vintiSenza.length && !pagatiNonVinti.length && <tr><td colSpan={3} className="empty">{d.loading ? 'Caricamento…' : 'Nessuna anomalia.'}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="card" data-testid="avviso-fermi">
        <h2>Lead fermi · {num(fermi.length)}</h2>
        <table>
          <thead><tr><th>Lead</th><th>Fase</th><th>Operatore</th><th className="right">Giorni senza attività</th></tr></thead>
          <tbody>
            {fermi.slice(0, 100).map(({ l, gg }) => <tr key={l.id}><td><b>{nameOf(l)}</b></td><td>{l.stato}</td><td>{nomeDi(l.operatore)}</td><td className="right num">{num(gg)}</td></tr>)}
            {!fermi.length && <tr><td colSpan={4} className="empty">{d.loading ? 'Caricamento…' : 'Nessun lead fermo oltre la soglia.'}</td></tr>}
          </tbody>
        </table>
        {fermi.length > 100 && <p className="small muted" style={{ margin: '8px 0 0' }}>Mostrati i 100 fermi da più tempo su {num(fermi.length)}.</p>}
      </div>
    </>
  )
}
