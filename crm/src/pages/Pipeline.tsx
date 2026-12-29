import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Head, SlaBadge, Tier } from '../components/ui'
import { eur, num } from '../lib/format'
import { useStore } from '../lib/store'
import type { Row } from '../lib/types'

const PRIO: Record<string, number> = { Alta: 0, Media: 1, Bassa: 2 }
const PAGE = 25

export default function Pipeline() {
  const { rows, stages, stageMap, profiles, profile, userName, updateDeal, canWrite } = useStore()
  const [q, setQ] = useState('')
  const [regione, setRegione] = useState('')
  const [tier, setTier] = useState('')
  const [owner, setOwner] = useState('')
  const [closed, setClosed] = useState(false)
  const [over, setOver] = useState<string | null>(null)
  const [more, setMore] = useState<Record<string, number>>({})
  const [err, setErr] = useState<string | null>(null)

  const regioni = useMemo(() => [...new Set(rows.map(r => r.regione).filter(Boolean))].sort() as string[], [rows])
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return rows.filter(r =>
      (!needle || r.denominazione.toLowerCase().includes(needle) || (r.comune ?? '').toLowerCase().includes(needle)) &&
      (!regione || r.regione === regione) && (!tier || r.tier === tier) &&
      (!owner || (owner === 'none' ? !r.deal.owner_id : r.deal.owner_id === owner)))
  }, [rows, q, regione, tier, owner])

  const byStage = useMemo(() => {
    const m = new Map<string, Row[]>()
    for (const r of filtered) (m.get(r.deal.stage) ?? m.set(r.deal.stage, []).get(r.deal.stage)!).push(r)
    for (const list of m.values())
      list.sort((a, b) => (PRIO[a.deal.priority ?? ''] ?? 3) - (PRIO[b.deal.priority ?? ''] ?? 3) ||
        (a.tier ?? 'Z').localeCompare(b.tier ?? 'Z') || (b.fatturato ?? 0) - (a.fatturato ?? 0))
    return m
  }, [filtered])

  const cols = stages.filter(s => closed || s.kind === 'open' || s.kind === 'won')

  async function move(id: string, stage: string) {
    setErr(null)
    const e = await updateDeal(id, { stage })
    if (e) setErr(e)
  }

  return (
    <>
      <Head title="Pipeline" sub="Trascinare una scheda per cambiare stadio: le automazioni attive creano i task collegati." />
      {err && <div className="banner">{err}</div>}
      <div className="filters">
        <input type="search" placeholder="Cerca per denominazione o comune" value={q} onChange={e => setQ(e.target.value)} aria-label="Cerca" />
        <select value={regione} onChange={e => setRegione(e.target.value)} aria-label="Regione"><option value="">Tutte le regioni</option>{regioni.map(r => <option key={r}>{r}</option>)}</select>
        <select value={tier} onChange={e => setTier(e.target.value)} aria-label="Tier"><option value="">Tutti i tier</option><option>A</option><option>B</option><option>C</option></select>
        <select value={owner} onChange={e => setOwner(e.target.value)} aria-label="Responsabile">
          <option value="">Tutti i responsabili</option>
          {profile && <option value={profile.id}>Assegnati a me</option>}
          <option value="none">Non assegnati</option>
          {profiles.filter(p => p.id !== profile?.id && p.role !== 'pending').map(p => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
        </select>
        <label className="row small"><input type="checkbox" checked={closed} onChange={e => setClosed(e.target.checked)} /> Mostra sospesi, non contendibili e chiusi</label>
      </div>
      <div className="board">
        {cols.map(s => {
          const list = byStage.get(s.key) ?? []
          const limit = more[s.key] ?? PAGE
          const ev = list.reduce((x, r) => x + (r.deal.ev_offerta ?? 0), 0)
          return (
            <section key={s.key} className={`col ${over === s.key ? 'over' : ''}`} aria-label={s.key}
              onDragOver={e => { if (canWrite) { e.preventDefault(); setOver(s.key) } }}
              onDragLeave={() => setOver(o => (o === s.key ? null : o))}
              onDrop={e => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData('text/plain'); if (id) void move(id, s.key) }}>
              <div className="col-h">{s.key}<span>{num(list.length)}{ev ? ` · ${eur(ev)}` : ''}</span></div>
              {list.slice(0, limit).map(r => (
                <article key={r.id} className="kcard" draggable={canWrite} onDragStart={e => e.dataTransfer.setData('text/plain', r.id)}>
                  <div className="t"><Link to={`/strutture/${r.id}`}>{r.denominazione}</Link></div>
                  <div className="m">{[r.comune, r.tipo_cat].filter(Boolean).join(' · ')}</div>
                  <div className="row">
                    <Tier t={r.tier} />
                    {r.deal.priority && <span className="badge">Priorità {r.deal.priority}</span>}
                    {r.fatturato != null && <span className="badge">Ricavi {eur(r.fatturato)}</span>}
                    {s.position > 1 && <SlaBadge deal={r.deal} stage={stageMap.get(r.deal.stage)} />}
                  </div>
                  <div className="small muted" style={{ marginTop: 6 }}>{userName(r.deal.owner_id)}{r.deal.next_action ? ` · ${r.deal.next_action}` : ''}</div>
                  {canWrite && (
                    <select className="small" style={{ width: '100%', marginTop: 7, padding: '3px 6px' }} value={r.deal.stage}
                      aria-label={`Stadio di ${r.denominazione}`} onChange={e => void move(r.id, e.target.value)}>
                      {stages.map(x => <option key={x.key}>{x.key}</option>)}
                    </select>
                  )}
                </article>
              ))}
              {!list.length && <div className="empty small">Nessuna struttura</div>}
              {list.length > limit && <button className="btn ghost sm" style={{ width: '100%' }} onClick={() => setMore(m => ({ ...m, [s.key]: limit + 50 }))}>Mostra altre {Math.min(50, list.length - limit)} di {num(list.length - limit)}</button>}
            </section>
          )
        })}
      </div>
    </>
  )
}
