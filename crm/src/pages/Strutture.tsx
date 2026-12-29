import { useMemo, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Head, Tier } from '../components/ui'
import { csvDownload, eur, num } from '../lib/format'
import { useStore } from '../lib/store'
import { supabase } from '../lib/supabase'
import type { Row } from '../lib/types'

type SortKey = 'denominazione' | 'regione' | 'tier' | 'fatturato' | 'utile' | 'stage'
const PAGE = 50
const uniq = (xs: (string | null)[]) => [...new Set(xs.filter(Boolean))].sort() as string[]

export default function Strutture() {
  const { rows, stages, userName, canWrite, reload } = useStore()
  const nav = useNavigate()
  const [f, setF] = useState({ q: '', regione: '', perimetro: '', tier: '', stage: '', regime: '', cont: '' })
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: 'fatturato', dir: -1 })
  const [page, setPage] = useState(0)
  const [adding, setAdding] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const set = (k: keyof typeof f, v: string) => { setF(x => ({ ...x, [k]: v })); setPage(0) }

  const opts = useMemo(() => ({
    regione: uniq(rows.map(r => r.regione)), perimetro: uniq(rows.map(r => r.perimetro)),
    regime: uniq(rows.map(r => r.regime_cat)), cont: uniq(rows.map(r => r.contendibilita)),
  }), [rows])

  const list = useMemo(() => {
    const needle = f.q.trim().toLowerCase()
    const out = rows.filter(r =>
      (!needle || [r.denominazione, r.comune, r.gruppo, r.provincia].some(x => (x ?? '').toLowerCase().includes(needle))) &&
      (!f.regione || r.regione === f.regione) && (!f.perimetro || r.perimetro === f.perimetro) && (!f.tier || r.tier === f.tier) &&
      (!f.stage || r.deal.stage === f.stage) && (!f.regime || r.regime_cat === f.regime) && (!f.cont || r.contendibilita === f.cont))
    const val = (r: Row) => (sort.k === 'stage' ? r.deal.stage : r[sort.k])
    return out.sort((a, b) => {
      const x = val(a), y = val(b)
      if (x == null && y == null) return 0
      if (x == null) return 1
      if (y == null) return -1
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * sort.dir
    })
  }, [rows, f, sort])

  const pages = Math.max(1, Math.ceil(list.length / PAGE))
  const th = (k: SortKey, label: string, right = false) => (
    <th className={`sortable ${right ? 'right' : ''}`} onClick={() => setSort(s => ({ k, dir: s.k === k ? (s.dir === 1 ? -1 : 1) : (k === 'fatturato' || k === 'utile' ? -1 : 1) }))}
      aria-sort={sort.k === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>{label}{sort.k === k ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}</th>
  )

  function exportCsv() {
    csvDownload('strutture.csv',
      ['Denominazione', 'Comune', 'Provincia', 'Regione', 'Perimetro', 'Tipologia', 'Regime', 'Tier', 'Ricavi', 'Utile', 'Contendibilità', 'Gruppo', 'Stadio', 'Priorità', 'Responsabile', 'Prossima azione', 'Scadenza', 'EV offerta', 'EBITDA normalizzato', 'PFN'],
      list.map(r => [r.denominazione, r.comune, r.provincia, r.regione, r.perimetro, r.tipo_cat, r.regime_cat, r.tier, r.fatturato, r.utile, r.contendibilita, r.gruppo,
        r.deal.stage, r.deal.priority, r.deal.owner_id ? userName(r.deal.owner_id) : '', r.deal.next_action, r.deal.next_action_due, r.deal.ev_offerta, r.deal.ebitda_normalizzato, r.deal.pfn]))
  }

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setErr(null)
    const d = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    const { data, error } = await supabase.from('companies').insert({
      legacy_key: `${d.denominazione}|${d.comune}|${Date.now()}`, denominazione: d.denominazione.trim(), comune: d.comune || null,
      provincia: d.provincia || null, regione: d.regione || null, perimetro: d.perimetro || null, tier: d.tier || null,
      contendibilita: 'Indipendente',
    }).select('id').single()
    if (error) return setErr(error.message)
    const { error: e2 } = await supabase.from('deals').insert({ company_id: data.id })
    if (e2) return setErr(e2.message)
    await reload()
    nav(`/strutture/${data.id}`)
  }

  return (
    <>
      <Head title="Strutture" sub={`${num(list.length)} di ${num(rows.length)} strutture`}>
        <button className="btn ghost" onClick={exportCsv}>Esporta CSV</button>
        {canWrite && <button className="btn" onClick={() => setAdding(a => !a)}>Nuova struttura</button>}
      </Head>
      {err && <div className="banner">{err}</div>}
      {adding && (
        <form className="card grid g3" style={{ marginBottom: 14 }} onSubmit={add}>
          <label className="f">Denominazione<input name="denominazione" required /></label>
          <label className="f">Comune<input name="comune" /></label>
          <label className="f">Provincia (sigla)<input name="provincia" maxLength={2} /></label>
          <label className="f">Regione<input name="regione" list="regioni" /><datalist id="regioni">{opts.regione.map(r => <option key={r} value={r} />)}</datalist></label>
          <label className="f">Perimetro<select name="perimetro"><option value="">Non indicato</option>{opts.perimetro.map(r => <option key={r}>{r}</option>)}</select></label>
          <label className="f">Tier<select name="tier"><option value="">Non classificato</option><option>A</option><option>B</option><option>C</option></select></label>
          <div className="row"><button className="btn">Crea e apri la scheda</button><button type="button" className="btn ghost" onClick={() => setAdding(false)}>Annulla</button></div>
        </form>
      )}
      <div className="filters">
        <input type="search" placeholder="Cerca per denominazione, comune, gruppo" value={f.q} onChange={e => set('q', e.target.value)} aria-label="Cerca" />
        <select value={f.regione} onChange={e => set('regione', e.target.value)} aria-label="Regione"><option value="">Tutte le regioni</option>{opts.regione.map(o => <option key={o}>{o}</option>)}</select>
        <select value={f.perimetro} onChange={e => set('perimetro', e.target.value)} aria-label="Perimetro"><option value="">Tutti i perimetri</option>{opts.perimetro.map(o => <option key={o}>{o}</option>)}</select>
        <select value={f.regime} onChange={e => set('regime', e.target.value)} aria-label="Regime"><option value="">Tutti i regimi</option>{opts.regime.map(o => <option key={o}>{o}</option>)}</select>
        <select value={f.cont} onChange={e => set('cont', e.target.value)} aria-label="Contendibilità"><option value="">Contendibilità</option>{opts.cont.map(o => <option key={o}>{o}</option>)}</select>
        <select value={f.tier} onChange={e => set('tier', e.target.value)} aria-label="Tier"><option value="">Tutti i tier</option><option>A</option><option>B</option><option>C</option></select>
        <select value={f.stage} onChange={e => set('stage', e.target.value)} aria-label="Stadio"><option value="">Tutti gli stadi</option>{stages.map(s => <option key={s.key}>{s.key}</option>)}</select>
      </div>
      <div className="tablewrap">
        <table>
          <thead><tr>{th('denominazione', 'Struttura')}{th('regione', 'Regione')}<th>Tipologia</th>{th('tier', 'Tier')}{th('fatturato', 'Ricavi', true)}{th('utile', 'Utile', true)}{th('stage', 'Stadio')}<th>Responsabile</th></tr></thead>
          <tbody>
            {list.slice(page * PAGE, page * PAGE + PAGE).map(r => (
              <tr key={r.id} className="click" onClick={() => nav(`/strutture/${r.id}`)}>
                <td><b>{r.denominazione}</b><div className="small muted">{[r.comune, r.gruppo && r.gruppo !== 'Indipendente' && r.gruppo !== 'ND' ? r.gruppo : null].filter(Boolean).join(' · ')}</div></td>
                <td>{r.regione}</td>
                <td>{r.tipo_cat}<div className="small muted">{r.regime_cat}</div></td>
                <td><Tier t={r.tier} /></td>
                <td className="right num">{eur(r.fatturato)}</td>
                <td className="right num">{eur(r.utile)}</td>
                <td><span className="badge">{r.deal.stage}</span></td>
                <td className="small">{userName(r.deal.owner_id)}</td>
              </tr>
            ))}
            {!list.length && <tr><td colSpan={8} className="empty">Nessuna struttura corrisponde ai filtri.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="pager">
        <span className="muted small">Pagina {page + 1} di {pages}</span>
        <div className="row"><button className="btn ghost sm" disabled={page === 0} onClick={() => setPage(p => p - 1)}>Precedente</button>
          <button className="btn ghost sm" disabled={page >= pages - 1} onClick={() => setPage(p => p + 1)}>Successiva</button></div>
      </div>
    </>
  )
}
