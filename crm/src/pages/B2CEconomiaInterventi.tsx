import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Bars, Head, Kpi } from '../components/ui'
import { dayKey, dt, euro, pct, readSel, useRuolo } from '../lib/b2c'
import { meseDi, meseNome } from '../lib/economia'
import { csvDownload } from '../lib/format'
import { formStrings } from '../lib/forms'
import { anomalie, FASE_NOME, faseDi, raggruppa, useInterventi, type Intervento } from '../lib/interventi'
import { supabase } from '../lib/supabase'

interface Fisso { mese: string; agenzia: number; pubblicita: number }
type Ambito = 'eseguito' | 'futuro' | 'confermati'
const AMBITI: [Ambito, string][] = [['eseguito', 'Eseguiti'], ['futuro', 'In programma'], ['confermati', 'Tutti i confermati']]
type Asse = 'sede' | 'prestazione' | 'chirurgo' | 'advisor'
const ASSI: [Asse, string][] = [['sede', 'Sede'], ['prestazione', 'Prestazione'], ['chirurgo', 'Chirurgo'], ['advisor', 'Advisor']]
const chiave = (i: Intervento, a: Asse) => (a === 'chirurgo' ? i.chirurghi.join(' + ') : i[a]) || 'Non indicato'

interface Somma { n: number; senzaCosti: number; preventivo: number; clinica: number; protesi: number; chirurgo: number; margine: number; provvigione: number }
function somma(l: Intervento[]): Somma {
  const s: Somma = { n: l.length, senzaCosti: 0, preventivo: 0, clinica: 0, protesi: 0, chirurgo: 0, margine: 0, provvigione: 0 }
  for (const { eco: e } of l) {
    if (!e || e.margine == null) s.senzaCosti++
    if (!e) continue
    s.preventivo += e.preventivo; s.clinica += e.costo_clinica ?? 0; s.protesi += e.costo_protesi ?? 0; s.chirurgo += e.costo_chirurgo ?? 0
    s.margine += e.margine ?? 0; s.provvigione += e.provvigione_advisor ?? 0
  }
  return s
}

function useCostiFissi() {
  const [sel] = useState(readSel)
  const [fissi, setFissi] = useState<Fisso[]>([])
  const [err, setErr] = useState<string | null>(null)
  const reload = useCallback(async () => {
    if (!sel.progetto) return
    const r = await supabase.from('b2c_costi_fissi').select('mese,agenzia,pubblicita').eq('progetto_id', sel.progetto).order('mese')
    setErr(r.error?.message ?? null); setFissi(r.data ?? [])
  }, [sel])
  useEffect(() => { void reload() }, [reload])
  const salva = async (mese: string, agenzia: number, pubblicita: number) => {
    const r = await supabase.from('b2c_costi_fissi').upsert({ progetto_id: sel.progetto, mese: `${mese}-01`, agenzia, pubblicita })
    if (r.error) setErr(r.error.message); else await reload()
  }
  return { progetto: sel.progetto, fissi, err, salva }
}

export default function B2CEconomiaInterventi() {
  const { interventi, loading, err } = useInterventi()
  const { progetto, fissi, err: errFissi, salva } = useCostiFissi()
  const ruolo = useRuolo()
  const [adesso] = useState(() => Date.now())
  const [ambito, setAmbito] = useState<Ambito>('eseguito')
  const [periodo, setPeriodo] = useState('') // '', 'AAAA' oppure 'AAAA-MM'
  const [asse, setAsse] = useState<Asse>('sede')
  const [modifica, setModifica] = useState<string | null>(null)

  const confermati = useMemo(() => interventi.filter(i => i.stato === 'confermato'), [interventi])
  const mesiTutti = useMemo(() => [...new Set(confermati.map(i => meseDi(dayKey(i.inizio))))].toSorted(), [confermati])
  const anni = useMemo(() => [...new Set(mesiTutti.map(m => m.slice(0, 4)))], [mesiTutti])
  const lista = useMemo(() => confermati.filter(i => (ambito === 'confermati' || faseDi(i, adesso) === ambito) && dayKey(i.inizio).startsWith(periodo)), [confermati, ambito, periodo, adesso])
  const tot = useMemo(() => somma(lista), [lista])
  const fissoDi = useMemo(() => new Map(fissi.map(f => [meseDi(f.mese), f])), [fissi])
  const mesi = useMemo(() => [...raggruppa(lista, i => meseDi(dayKey(i.inizio)))].map(([m, l]) => {
    const f = fissoDi.get(m), s = somma(l)
    return { mese: m, s, fisso: f ? f.agenzia + f.pubblicita : null, f }
  }).toSorted((a, b) => a.mese.localeCompare(b.mese)), [lista, fissoDi])
  const gruppi = useMemo(() => [...raggruppa(lista, i => chiave(i, asse))].map(([k, l]) => ({ k, s: somma(l) })).toSorted((a, b) => b.s.margine - a.s.margine), [lista, asse])
  const daVerificare = useMemo(() => confermati.map(i => ({ i, a: anomalie(i, adesso) })).filter(x => x.a.length), [confermati, adesso])

  const totFissi = mesi.reduce((t, m) => t + (m.fisso ?? 0), 0), senzaFissi = mesi.filter(m => m.fisso == null).length
  const secondo = tot.margine - tot.provvigione, terzo = secondo - totFissi

  const invia = async (e: FormEvent<HTMLFormElement>, mese: string) => {
    e.preventDefault()
    const f = formStrings(e.currentTarget)
    await salva(mese, Number(f.agenzia), Number(f.pubblicita)); setModifica(null)
  }
  const esporta = () => csvDownload('economia-interventi.csv',
    ['Data', 'Fase', 'Paziente', 'Prestazione', 'Sede', 'Chirurghi', 'Advisor', 'Preventivo', 'Clinica', 'Protesi', 'Chirurgo', 'Margine', 'Provvigione', 'Incassato in banca', 'Da verificare'],
    lista.map(i => [dt(i.inizio), FASE_NOME[faseDi(i, adesso)], i.paziente, i.prestazione, i.sede, i.chirurghi.join(', '), i.advisor,
      ...[i.eco?.preventivo, i.eco?.costo_clinica, i.eco?.costo_protesi, i.eco?.costo_chirurgo, i.eco?.margine, i.eco?.provvigione_advisor, i.eco?.incassato_banca].map(v => (v == null ? '' : String(v).replace('.', ','))), anomalie(i, adesso).join('; ')]))

  return (
    <>
      <Head title="Economia interventi" sub="Preventivi, costi diretti, provvigioni e costi fissi degli interventi confermati."><button className="btn ghost" onClick={esporta}>Esporta CSV</button></Head>
      {(err ?? errFissi) && <div className="banner">Errore: {err ?? errFissi}</div>}
      {!progetto && <div className="banner info">I costi fissi sono per progetto: scegliere un progetto dal contesto per vederli.</div>}
      <div className="filters">
        <div className="seg" role="group" aria-label="Ambito">{AMBITI.map(([k, n]) => <button key={k} aria-pressed={ambito === k} onClick={() => setAmbito(k)}>{n}</button>)}</div>
        <select value={periodo} aria-label="Periodo" onChange={e => setPeriodo(e.target.value)}><option value="">Tutto il periodo</option>{anni.map(a => <option key={a} value={a}>Anno {a}</option>)}{mesiTutti.toReversed().map(m => <option key={m} value={m}>{meseNome(m)}</option>)}</select>
      </div>
      <div className="kpis">
        <Kpi label="Interventi" value={tot.n} sub={tot.n ? `preventivo medio ${euro(Math.round(tot.preventivo / tot.n))}` : undefined} />
        <Kpi label="Preventivi" value={euro(tot.preventivo)} />
        <Kpi label="1° margine" value={euro(tot.margine)} sub={`${pct(tot.margine, tot.preventivo)} dopo clinica, protesi e chirurgo`} />
        <Kpi label="2° margine" value={euro(secondo)} sub={`${pct(secondo, tot.preventivo)} dopo ${euro(tot.provvigione)} di provvigioni`} />
        <Kpi label="3° margine" value={euro(terzo)} sub={`${pct(terzo, tot.preventivo)} dopo ${euro(totFissi)} di costi fissi`} />
      </div>
      {tot.senzaCosti > 0 && <div className="banner warn">{tot.senzaCosti} interventi senza costi: il loro preventivo è incluso nei ricavi ma non hanno margine.</div>}
      {progetto && senzaFissi > 0 && <div className="banner warn">Costi fissi mancanti in {senzaFissi} mesi su {mesi.length}: il 3° margine è sovrastimato finché non vengono inseriti.</div>}

      <h2>Conto per mese</h2>
      <div className="tablewrap" style={{ marginBottom: 18 }}><table>
        <thead><tr><th>Mese</th><th className="right">Interventi</th><th className="right">Preventivi</th><th className="right">1° margine</th><th className="right">%</th><th className="right">Provvigioni</th><th className="right">Costi fissi</th><th className="right">3° margine</th>{ruolo.gestisce && progetto && <th />}</tr></thead>
        <tbody>
          {mesi.map(({ mese, s, fisso, f }) => modifica === mese ? (
            <tr key={mese} className="riga-form"><td colSpan={9}>
              <form className="row" onSubmit={e => void invia(e, mese)}><b>{meseNome(mese)}</b>
                <label className="row small">Agenzia € <input name="agenzia" type="number" min={0} step="0.01" required defaultValue={f?.agenzia ?? ''} style={{ width: 110 }} /></label>
                <label className="row small">Pubblicità € <input name="pubblicita" type="number" min={0} step="0.01" required defaultValue={f?.pubblicita ?? ''} style={{ width: 110 }} /></label>
                <button className="btn sm">Salva</button><button type="button" className="btn ghost sm" onClick={() => setModifica(null)}>Annulla</button></form>
            </td></tr>
          ) : (
            <tr key={mese}><td className="nowrap">{meseNome(mese)}</td><td className="right num">{s.n}</td><td className="right num nowrap">{euro(s.preventivo)}</td><td className="right num nowrap">{euro(s.margine)}</td><td className="right num">{pct(s.margine, s.preventivo)}</td>
              <td className="right num nowrap">{euro(s.provvigione)}</td><td className="right num nowrap">{fisso == null ? <span className="badge warn">da inserire</span> : euro(fisso)}</td><td className="right num nowrap"><b>{euro(s.margine - s.provvigione - (fisso ?? 0))}</b></td>
              {ruolo.gestisce && progetto && <td className="right"><button className="btn ghost sm nowrap" onClick={() => setModifica(mese)}>Costi fissi</button></td>}</tr>
          ))}
          {!mesi.length && <tr><td colSpan={9} className="empty">{loading ? 'Caricamento…' : 'Nessun intervento nel periodo.'}</td></tr>}
        </tbody>
      </table></div>

      <div className="filters"><h2 style={{ margin: 0 }}>Marginalità per</h2><div className="seg" role="group" aria-label="Raggruppa per">{ASSI.map(([k, n]) => <button key={k} aria-pressed={asse === k} onClick={() => setAsse(k)}>{n}</button>)}</div></div>
      <div className="card" style={{ marginBottom: 12 }}><Bars data={gruppi.slice(0, 10).map(g => ({ label: g.k, value: Math.round(g.s.margine), hint: `${g.s.n} interventi, ${pct(g.s.margine, g.s.preventivo)}` }))} fmt={v => `${Math.round(v / 1000)} k€`} /></div>
      <div className="tablewrap" style={{ marginBottom: 18 }}><table>
        <thead><tr><th>{ASSI.find(a => a[0] === asse)?.[1]}</th><th className="right">Interventi</th><th className="right">Preventivi</th><th className="right">Clinica</th><th className="right">Protesi</th><th className="right">Chirurgo</th><th className="right">1° margine</th><th className="right">%</th><th className="right">Margine medio</th></tr></thead>
        <tbody>{gruppi.map(({ k, s }) => <tr key={k}><td>{k}</td><td className="right num">{s.n}</td>{[s.preventivo, s.clinica, s.protesi, s.chirurgo, s.margine].map((v, x) => <td key={['prev', 'clin', 'prot', 'chir', 'marg'][x]} className="right num nowrap">{euro(v)}</td>)}<td className="right num">{pct(s.margine, s.preventivo)}</td><td className="right num nowrap">{euro(Math.round(s.margine / s.n))}</td></tr>)}</tbody>
      </table></div>

      {daVerificare.length > 0 && (
        <div className="card"><h2>Da verificare ({daVerificare.length})</h2>
          {daVerificare.map(({ i, a }) => <div className="task" key={i.id}><div className="tt"><b>{i.paziente ?? 'Senza nome'}</b> <span className="muted small">{dt(i.inizio)} · {i.prestazione} · {euro(i.eco?.preventivo)}</span></div><span className="small" style={{ color: 'var(--warn-ink)' }}>{a.join('; ')}</span></div>)}
        </div>
      )}
    </>
  )
}
