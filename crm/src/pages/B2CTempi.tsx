import { useMemo } from 'react'
import { Bars, Head, Kpi } from '../components/ui'
import { csvDownload, dateIT, num } from '../lib/format'
import { PAG_COLS, euro, giorni, mediana, ms, nameOf, useB2C, useRows, useStageEvents, type Pagamento } from '../lib/b2c'
import { LEAD_SOURCES } from '../lib/types'

const FASCE: [string, number][] = [['Entro 7 giorni', 7], ['8-14 giorni', 14], ['15-30 giorni', 30], ['31-60 giorni', 60], ['61-90 giorni', 90], ['Oltre 90 giorni', Infinity]]

export default function B2CTempi() {
  const d = useB2C()
  const eventi = useStageEvents()
  const pag = useRows<Pagamento>('b2c_pagamenti', PAG_COLS, 'data_firma', false)

  // data di conversione: firma del contratto, altrimenti passaggio registrato alla fase di vittoria
  const righe = useMemo(() => {
    const vinte = new Set(d.stages.filter(s => s.is_won).map(s => s.nome))
    const conv = new Map<string, { at: number; valore: number | null }>()
    for (const e of eventi) if (e.causa !== 'acquisizione' && e.to_nome && vinte.has(e.to_nome) && !conv.has(e.lead_id)) conv.set(e.lead_id, { at: ms(e.at), valore: null })
    for (const p of pag.rows) if (p.lead_id && p.data_firma) {
      const at = ms(`${p.data_firma}T12:00:00`), c = conv.get(p.lead_id)
      conv.set(p.lead_id, { at: c ? Math.min(c.at, at) : at, valore: (c?.valore ?? 0) + p.totale })
    }
    return [...conv].flatMap(([id, c]) => { const l = d.leadById.get(id); return l ? [{ l, at: c.at, valore: c.valore, gg: (c.at - ms(l.created_at)) / 864e5 }] : [] })
  }, [d.stages, d.leadById, eventi, pag.rows])
  const valide = useMemo(() => righe.filter(r => r.gg >= 0).toSorted((a, b) => b.at - a.at), [righe])
  const incoerenti = righe.length - valide.length
  const gg = valide.map(r => r.gg)
  const media = gg.length ? gg.reduce((a, b) => a + b, 0) / gg.length : null, med = mediana(gg)
  const primo = useMemo(() => d.leads.filter(l => l.first_contact_at).map(l => (ms(l.first_contact_at ?? '') - ms(l.created_at)) / 36e5).filter(h => h >= 0), [d.leads])
  const medPrimo = mediana(primo)
  const fasce = FASCE.map(([label, max], i) => ({ label, value: gg.filter(v => v <= max && v > (i ? FASCE[i - 1][1] : -1)).length }))
  const ore = (h: number) => (h < 48 ? `${h.toLocaleString('it-IT', { maximumFractionDigits: 1 })} ore` : giorni(h / 24))

  return (
    <>
      <Head title="Tempi conversione" sub="Tempo tra l'acquisizione del lead e la firma del contratto.">
        <button className="btn ghost" disabled={!valide.length} onClick={() => csvDownload('tempi-conversione.csv', ['Lead', 'Acquisito', 'Convertito', 'Giorni', 'Fonte', 'Valore'],
          valide.map(r => [nameOf(r.l), r.l.created_at.slice(0, 10), new Date(r.at).toISOString().slice(0, 10), Math.round(r.gg * 10) / 10, LEAD_SOURCES[r.l.source] ?? r.l.source, r.valore]))}>Esporta CSV</button>
      </Head>
      {(d.err ?? pag.err) && <div className="banner">{d.err ?? pag.err}</div>}
      <div className="kpis">
        <Kpi label="Conversioni datate" value={num(valide.length)} sub={incoerenti ? `${num(incoerenti)} escluse: firma precedente all'acquisizione` : 'Con data di firma o di chiusura'} />
        <Kpi label="Tempo medio" value={media == null ? 'n.d.' : giorni(media)} sub="Da acquisizione a conversione" />
        <Kpi label="Tempo mediano" value={med == null ? 'n.d.' : giorni(med)} sub={gg.length ? `Dal più rapido ${giorni(Math.min(...gg))} al più lento ${giorni(Math.max(...gg))}` : undefined} />
        <Kpi label="Primo contatto mediano" value={medPrimo == null ? 'n.d.' : ore(medPrimo)} sub={`Su ${num(primo.length)} lead con prima chiamata nota`} />
      </div>
      <div className="grid g23" style={{ marginBottom: 14 }}>
        <div className="card"><h2>Distribuzione dei tempi di conversione</h2><Bars data={fasce} fmt={num} /></div>
        <div className="card"><h2>Come si legge</h2><p className="small muted" style={{ margin: 0 }}>La conversione è datata con la firma del contratto presente nei pagamenti; in mancanza, con il passaggio alla fase di vittoria registrato dal CRM. I lead vinti prima dell'importazione e senza contratto non hanno una data e restano esclusi.</p></div>
      </div>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Lead</th><th>Acquisito</th><th>Convertito</th><th className="right">Giorni</th><th>Fonte</th><th className="right">Valore</th></tr></thead>
          <tbody>
            {valide.map(r => <tr key={r.l.id}><td><b>{nameOf(r.l)}</b></td><td className="nowrap">{dateIT(r.l.created_at.slice(0, 10))}</td><td className="nowrap">{dateIT(new Date(r.at).toISOString().slice(0, 10))}</td><td className="right num">{giorni(r.gg)}</td><td>{LEAD_SOURCES[r.l.source] ?? r.l.source}</td><td className="right num">{euro(r.valore)}</td></tr>)}
            {!valide.length && <tr><td colSpan={6} className="empty">{d.loading || pag.loading ? 'Caricamento…' : 'Nessuna conversione con data.'}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  )
}
