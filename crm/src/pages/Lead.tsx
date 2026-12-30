import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import ImportLead from '../components/ImportLead'
import StageEditor from '../components/StageEditor'
import { Bars, Head, Kpi } from '../components/ui'
import { csvDownload, dateIT, daysSince, num, todayISO } from '../lib/format'
import { useRuolo } from '../lib/b2c'
import { useStore } from '../lib/store'
import { fetchAll, supabase } from '../lib/supabase'
import { LEAD_SOURCES, type Azienda, type Lead, type LeadCall, type LeadStage, type Progetto, type StageEvent } from '../lib/types'

const COLS = 'id,nome,cognome,telefono,email,sede,citta,prestazione,messaggio,source,campagna,form,stato,stage_id,owner_id,operatore,tag,next_call_at,note,consenso_privacy,consenso_marketing,first_contact_at,created_at,azienda_id,progetto_id'
const PERIODI: [string, string][] = [['sempre', 'Sempre'], ['oggi', 'Oggi'], ['7', 'Ultimi 7 giorni'], ['30', 'Ultimi 30 giorni'], ['90', 'Ultimi 90 giorni'], ['mese', 'Questo mese']]
const CARDS = 40
const nameOf = (l: Lead) => [l.nome, l.cognome].filter(Boolean).join(' ') || l.telefono || l.email || 'Senza nome'
const dt = (iso: string) => new Date(iso).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
const mmss = (s: number | null) => (s == null ? '' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`)
const load = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? '') as T } catch { return d } }

function since(periodo: string): number {
  const now = new Date()
  if (periodo === 'oggi') return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  if (periodo === 'mese') return new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  return periodo === 'sempre' ? 0 : Date.now() - Number(periodo) * 864e5
}

export default function LeadPage() {
  const store = useStore()
  const { scrive } = useRuolo()
  // nel B2C i permessi di scrittura seguono il ruolo assegnato nell'azienda
  const s = useMemo(() => ({ ...store, canWrite: scrive }), [store, scrive])
  const [leads, setLeads] = useState<Lead[]>([])
  const [calls, setCalls] = useState<LeadCall[]>([])
  const [aziende, setAziende] = useState<Azienda[]>([])
  const [progetti, setProgetti] = useState<Progetto[]>([])
  const [stages, setStages] = useState<LeadStage[]>([])
  const [events, setEvents] = useState<StageEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [f, setF] = useState({ q: '', stage: '', source: '', operatore: '', periodo: 'sempre' })
  const [open, setOpen] = useState<string | null>(null)
  const [panel, setPanel] = useState<'' | 'nuovo' | 'import' | 'stadi'>('')
  const [over, setOver] = useState<string | null>(null)
  const [more, setMore] = useState<Record<string, number>>({})
  const [sel, setSelState] = useState(() => load('b2c_sel', { azienda: '', progetto: '' }))
  const [view, setViewState] = useState<'kanban' | 'elenco'>(() => load('b2c_view', 'kanban' as const))
  const setSel = (v: { azienda: string; progetto: string }) => { setSelState(v); localStorage.setItem('b2c_sel', JSON.stringify(v)) }
  const setView = (v: 'kanban' | 'elenco') => { setViewState(v); localStorage.setItem('b2c_view', JSON.stringify(v)) }

  const reload = useCallback(async () => {
    try {
      const [l, c, a, p, st] = await Promise.all([
        fetchAll<Lead>((x, y) => supabase.from('leads').select(COLS).order('created_at', { ascending: false }).order('id').range(x, y)),
        fetchAll<LeadCall>((x, y) => supabase.from('lead_calls').select('id,lead_id,direction,started_at,duration_sec,esito,recording_url,provider,agente,note,author_id').order('started_at', { ascending: false }).order('id').range(x, y)),
        supabase.from('b2c_aziende').select('id,nome').order('nome'),
        supabase.from('b2c_progetti').select('id,azienda_id,nome,attivo').order('nome'),
        supabase.from('b2c_stages').select('id,progetto_id,nome,ordine,colore,is_won,is_lost,is_pool').order('ordine').order('created_at'),
      ])
      const e = a.error ?? p.error ?? st.error
      if (e) throw new Error(e.message)
      setLeads(l); setCalls(c); setAziende(a.data as Azienda[]); setProgetti(p.data as Progetto[]); setStages(st.data as LeadStage[]); setErr(null)
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) } finally { setLoading(false) }
  }, [])
  useEffect(() => { void reload() }, [reload])

  useEffect(() => {
    setEvents([])
    if (!open) return
    let live = true
    void supabase.from('b2c_stage_events').select('id,lead_id,from_nome,to_nome,at,by_user,causa').eq('lead_id', open).order('at', { ascending: false })
      .then(({ data }) => { if (live) setEvents((data ?? []) as StageEvent[]) })
    return () => { live = false }
  }, [open, leads])

  // Ambito: azienda e progetto. Con un solo progetto visibile viene scelto in automatico.
  const azSel = aziende.some(a => a.id === sel.azienda) ? sel.azienda : ''
  const prInAz = progetti.filter(p => !azSel || p.azienda_id === azSel)
  const prSel = prInAz.some(p => p.id === sel.progetto) ? sel.progetto : prInAz.length === 1 ? prInAz[0].id : ''
  const stageById = useMemo(() => new Map(stages.map(x => [x.id, x])), [stages])
  const prStages = useMemo(() => stages.filter(x => x.progetto_id === prSel), [stages, prSel])
  const projFull = (p: Progetto) => `${aziende.find(a => a.id === p.azienda_id)?.nome ?? ''} · ${p.nome}`
  const projName = (id: string | null) => progetti.find(p => p.id === id)?.nome ?? ''
  const respOf = (l: Lead) => (l.owner_id ? s.userName(l.owner_id) : l.operatore ?? 'Non assegnato')

  const scoped = useMemo(() => {
    const from = since(f.periodo)
    return leads.filter(l => (!azSel || l.azienda_id === azSel) && (!prSel || l.progetto_id === prSel) && (!from || new Date(l.created_at).getTime() >= from))
  }, [leads, azSel, prSel, f.periodo])
  const operatori = useMemo(() => [...new Set(scoped.map(respOf))].sort(), [scoped]) // eslint-disable-line react-hooks/exhaustive-deps
  const list = useMemo(() => {
    const n = f.q.trim().toLowerCase()
    return scoped.filter(l => (!f.stage || l.stage_id === f.stage) && (!f.source || l.source === f.source) && (!f.operatore || respOf(l) === f.operatore) &&
      (!n || [l.nome, l.cognome, l.telefono, l.email, l.prestazione, l.campagna, l.citta].some(x => (x ?? '').toLowerCase().includes(n))))
  }, [scoped, f]) // eslint-disable-line react-hooks/exhaustive-deps

  const callCount = useMemo(() => { const m = new Map<string, number>(); for (const c of calls) m.set(c.lead_id, (m.get(c.lead_id) ?? 0) + 1); return m }, [calls])
  const stageCount = useMemo(() => { const m = new Map<string, number>(); for (const l of leads) if (l.stage_id) m.set(l.stage_id, (m.get(l.stage_id) ?? 0) + 1); return m }, [leads])

  const k = useMemo(() => {
    const won = scoped.filter(l => stageById.get(l.stage_id ?? '')?.is_won).length
    const lost = scoped.filter(l => stageById.get(l.stage_id ?? '')?.is_lost).length
    const today = todayISO()
    const bySource = Object.entries(LEAD_SOURCES).map(([key, label]) => ({ label, value: scoped.filter(l => l.source === key).length })).filter(x => x.value > 0).sort((a, b) => b.value - a.value)
    return {
      tot: scoped.length, won, lost, open: scoped.length - won - lost,
      conv: scoped.length ? (won / scoped.length) * 100 : null,
      chiamati: scoped.filter(l => callCount.has(l.id)).length,
      richiamare: scoped.filter(l => l.next_call_at && l.next_call_at.slice(0, 10) <= today && !stageById.get(l.stage_id ?? '')?.is_won && !stageById.get(l.stage_id ?? '')?.is_lost).length,
      bySource,
    }
  }, [scoped, stageById, callCount])

  async function patch(id: string, p: Partial<Lead>) {
    const prev = leads
    setLeads(ls => ls.map(l => (l.id === id ? { ...l, ...p, ...(p.stage_id ? { stato: stageById.get(p.stage_id)?.nome ?? l.stato } : {}) } : l)))
    const { data, error } = await supabase.from('leads').update(p).eq('id', id).select(COLS).single()
    if (error) { setLeads(prev); setErr(error.message) } else setLeads(ls => ls.map(l => (l.id === id ? (data as Lead) : l)))
  }

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const d = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    if (!d.telefono && !d.email) return setErr('Indicare almeno un telefono o un indirizzo email.')
    if (progetti.length && !d.progetto) return setErr('Scegliere il progetto del lead.')
    const privacy = d.privacy === 'on'
    const { error } = await supabase.from('leads').insert({ nome: d.nome || null, cognome: d.cognome || null, telefono: d.telefono || null, email: d.email || null, citta: d.citta || null,
      prestazione: d.prestazione || null, progetto_id: d.progetto || null, source: 'manuale', owner_id: s.profile?.id, consenso_privacy: privacy, consenso_at: privacy ? new Date().toISOString() : null })
    if (error) return setErr(error.message)
    setPanel(''); setErr(null); void reload()
  }

  async function logCall(e: FormEvent<HTMLFormElement>, lead: Lead) {
    e.preventDefault()
    const el = e.currentTarget
    const d = Object.fromEntries(new FormData(el)) as Record<string, string>
    const { error } = await supabase.from('lead_calls').insert({ lead_id: lead.id, direction: d.direction, esito: d.esito || null, note: d.note || null,
      duration_sec: d.min ? Math.round(Number(d.min) * 60) : null, author_id: s.profile?.id, agente: s.profile?.full_name || s.profile?.email, telefono: lead.telefono })
    if (error) return setErr(error.message)
    const next: Partial<Lead> = {}
    if (d.stage) next.stage_id = d.stage
    if (d.richiamo) next.next_call_at = new Date(d.richiamo).toISOString()
    if (Object.keys(next).length) await patch(lead.id, next)
    el.reset(); void reload()
  }

  const cur = leads.find(l => l.id === open)
  const curCalls = calls.filter(c => c.lead_id === open)
  const curStages = cur ? stages.filter(x => x.progetto_id === cur.progetto_id) : []
  const users = s.profiles.filter(p => p.role !== 'pending')
  const Badge = ({ l }: { l: Lead }) => <span className="badge"><span className="dot" style={{ background: stageById.get(l.stage_id ?? '')?.colore ?? '#7f90ae' }} />{l.stato}</span>

  return (
    <>
      <Head title="Lead pazienti" sub="Richieste da campagne Meta e Google, siti, n8n e telefonate, con pipeline per progetto, storico chiamate e registrazioni.">
        <button className="btn ghost" onClick={() => csvDownload('lead.csv', ['Data', 'Nome', 'Cognome', 'Telefono', 'Email', 'Città', 'Prestazione', 'Fonte', 'Campagna', 'Progetto', 'Stadio', 'Responsabile', 'Consenso privacy', 'Consenso marketing'],
          list.map(l => [dateIT(l.created_at), l.nome, l.cognome, l.telefono, l.email, l.citta ?? l.sede, l.prestazione, LEAD_SOURCES[l.source] ?? l.source, l.campagna, projName(l.progetto_id), l.stato, respOf(l), l.consenso_privacy ? 'Sì' : 'No', l.consenso_marketing ? 'Sì' : 'No']))}>Esporta CSV</button>
        {s.isAdmin && prSel && <button className="btn ghost" onClick={() => setPanel(p => (p === 'stadi' ? '' : 'stadi'))}>Stadi</button>}
        {s.canWrite && <button className="btn ghost" onClick={() => setPanel(p => (p === 'import' ? '' : 'import'))}>Importa CSV</button>}
        {s.canWrite && <button className="btn" onClick={() => setPanel(p => (p === 'nuovo' ? '' : 'nuovo'))}>Nuovo lead</button>}
      </Head>
      {err && <div className="banner">{err}</div>}
      <div className="filters" style={{ marginBottom: 14 }}>
        <select value={azSel} onChange={e => setSel({ azienda: e.target.value, progetto: '' })} aria-label="Azienda"><option value="">Tutte le aziende</option>{aziende.map(a => <option key={a.id} value={a.id}>{a.nome}</option>)}</select>
        <select value={prSel} onChange={e => { setSel({ azienda: azSel, progetto: e.target.value }); setF(x => ({ ...x, stage: '' })) }} aria-label="Progetto"><option value="">Tutti i progetti</option>
          {prInAz.map(p => <option key={p.id} value={p.id}>{azSel ? p.nome : projFull(p)}</option>)}</select>
        <select value={f.periodo} onChange={e => setF({ ...f, periodo: e.target.value })} aria-label="Periodo">{PERIODI.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <span className="seg" role="group" aria-label="Vista">
          <button aria-pressed={view === 'kanban'} onClick={() => setView('kanban')}>Kanban</button>
          <button aria-pressed={view === 'elenco'} onClick={() => setView('elenco')}>Elenco</button>
        </span>
        {!loading && !aziende.length && <span className="muted small">Nessuna azienda B2C: {s.isAdmin ? 'crearne una in Impostazioni → Aziende e progetti B2C.' : 'chiedere a un amministratore l\'assegnazione a un\'azienda.'}</span>}
      </div>
      {panel === 'import' && <ImportLead progetti={progetti} stages={stages} canCreateStages={s.isAdmin} label={projFull} initial={prSel} onClose={() => setPanel('')} onDone={() => void reload()} />}
      {panel === 'stadi' && prSel && <StageEditor progettoId={prSel} stages={prStages} counts={stageCount} onChange={() => void reload()} onClose={() => setPanel('')} />}
      {panel === 'nuovo' && (
        <form className="card grid g3" style={{ marginBottom: 14 }} onSubmit={add}>
          <label className="f">Nome<input name="nome" /></label><label className="f">Cognome<input name="cognome" /></label>
          <label className="f">Telefono<input name="telefono" inputMode="tel" /></label><label className="f">Email<input name="email" type="email" /></label>
          <label className="f">Città<input name="citta" /></label><label className="f">Prestazione richiesta<input name="prestazione" /></label>
          <label className="f">Progetto<select name="progetto" defaultValue={prSel}><option value="">Scegliere il progetto</option>{progetti.filter(p => p.attivo).map(p => <option key={p.id} value={p.id}>{projFull(p)}</option>)}</select></label>
          <label className="row" style={{ gridColumn: '1 / -1' }}><input type="checkbox" name="privacy" /> Informativa privacy resa e consenso al ricontatto acquisito</label>
          <div className="row"><button className="btn">Salva lead</button><button type="button" className="btn ghost" onClick={() => setPanel('')}>Annulla</button></div>
        </form>
      )}
      <div className="kpis">
        <Kpi label="Lead totali" value={num(k.tot)} sub={PERIODI.find(p => p[0] === f.periodo)?.[1]} />
        <Kpi label="Aperti" value={num(k.open)} sub="Né vinti né persi" />
        <Kpi label="Convertiti" value={num(k.won)} sub="Negli stadi marcati Vinto" />
        <Kpi label="Persi" value={num(k.lost)} sub="Negli stadi marcati Perso" />
        <Kpi label="Conversione" value={k.conv != null ? `${k.conv.toFixed(1).replace('.', ',')}%` : 'n.d.'} sub="Convertiti su lead totali" />
        <Kpi label="Da richiamare ora" value={num(k.richiamare)} sub="Richiami scaduti o di oggi" />
      </div>
      {k.tot > 0 && (
        <div className="grid g2" style={{ marginBottom: 14 }}>
          <div className="card"><h2>Funnel di conversione</h2><Bars fmt={num} data={[
            { label: 'Acquisiti', value: k.tot },
            { label: 'Con almeno una chiamata', value: k.chiamati, hint: `${((k.chiamati / k.tot) * 100).toFixed(0)}% degli acquisiti` },
            { label: 'Convertiti', value: k.won, hint: k.chiamati ? `${((k.won / k.chiamati) * 100).toFixed(0)}% dei chiamati` : undefined }]} /></div>
          <div className="card"><h2>Lead per fonte</h2><Bars data={k.bySource} fmt={num} /></div>
        </div>
      )}
      <div className="filters">
        <input type="search" placeholder="Cerca per nome, telefono, email, città, prestazione" value={f.q} onChange={e => setF({ ...f, q: e.target.value })} aria-label="Cerca" />
        {prSel && <select value={f.stage} onChange={e => setF({ ...f, stage: e.target.value })} aria-label="Stadio"><option value="">Tutti gli stadi</option>{prStages.map(x => <option key={x.id} value={x.id}>{x.nome}</option>)}</select>}
        <select value={f.source} onChange={e => setF({ ...f, source: e.target.value })} aria-label="Fonte"><option value="">Tutte le fonti</option>{Object.entries(LEAD_SOURCES).map(([key, l]) => <option key={key} value={key}>{l}</option>)}</select>
        <select value={f.operatore} onChange={e => setF({ ...f, operatore: e.target.value })} aria-label="Responsabile"><option value="">Tutti i responsabili</option>{operatori.map(x => <option key={x}>{x}</option>)}</select>
      </div>

      {view === 'kanban' && !prSel && <div className="banner info">Scegliere un progetto per vedere il kanban: gli stadi sono definiti per progetto.</div>}
      {view === 'kanban' && prSel ? (
        <div className="board">
          {prStages.map(st => {
            const col = list.filter(l => l.stage_id === st.id), limit = more[st.id] ?? CARDS
            return (
              <section key={st.id} className={`col ${over === st.id ? 'over' : ''}`} aria-label={st.nome} style={{ borderTopColor: st.colore }}
                onDragOver={e => { if (s.canWrite) { e.preventDefault(); setOver(st.id) } }} onDragLeave={() => setOver(o => (o === st.id ? null : o))}
                onDrop={e => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData('text/plain'); if (id && leads.find(l => l.id === id)?.stage_id !== st.id) void patch(id, { stage_id: st.id }) }}>
                <div className="col-h"><span style={{ display: 'flex', alignItems: 'center' }}><span className="dot" style={{ background: st.colore }} />{st.nome}</span><span>{num(col.length)}</span></div>
                {col.slice(0, limit).map(l => (
                  <article key={l.id} className="kcard" draggable={s.canWrite} onDragStart={e => e.dataTransfer.setData('text/plain', l.id)} onClick={() => setOpen(l.id)}>
                    <div className="t">{nameOf(l)}</div>
                    <div className="m">{[l.telefono, l.citta].filter(Boolean).join(' · ')}</div>
                    <div className="row"><span className="badge">{LEAD_SOURCES[l.source] ?? l.source}</span><span className="badge">{daysSince(l.created_at)} gg</span>{(callCount.get(l.id) ?? 0) > 0 && <span className="badge">{callCount.get(l.id)} chiamate</span>}</div>
                    <div className="small muted" style={{ marginTop: 6 }}>{respOf(l)}</div>
                  </article>
                ))}
                {!col.length && <div className="empty small">Nessun lead</div>}
                {col.length > limit && <button className="btn ghost sm" style={{ width: '100%' }} onClick={() => setMore(m => ({ ...m, [st.id]: limit + CARDS }))}>Mostra altri {Math.min(CARDS, col.length - limit)} di {num(col.length - limit)}</button>}
              </section>
            )
          })}
        </div>
      ) : (
        <>
          <div className="tablewrap">
            <table>
              <thead><tr><th>Arrivo</th><th>Lead</th><th>Richiesta</th><th>Fonte</th><th>Stadio</th><th>Responsabile</th><th className="right">Chiamate</th></tr></thead>
              <tbody>
                {list.slice(0, 300).map(l => (
                  <tr key={l.id} className="click" onClick={() => setOpen(l.id)}>
                    <td className="nowrap small">{dt(l.created_at)}</td>
                    <td><b>{nameOf(l)}</b><div className="small muted">{[l.telefono, l.email].filter(Boolean).join(' · ')}</div></td>
                    <td>{l.prestazione}<div className="small muted">{[projName(l.progetto_id), l.citta ?? l.sede].filter(Boolean).join(' · ')}</div></td>
                    <td>{LEAD_SOURCES[l.source] ?? l.source}<div className="small muted">{l.campagna}</div></td>
                    <td><Badge l={l} />{l.next_call_at && <div className="small muted">Richiamo {dt(l.next_call_at)}</div>}</td>
                    <td className="small">{respOf(l)}</td>
                    <td className="right num">{callCount.get(l.id) ?? 0}</td>
                  </tr>
                ))}
                {!list.length && <tr><td colSpan={7} className="empty">{loading ? 'Caricamento…' : leads.length ? 'Nessun lead corrisponde ai filtri.' : 'Nessun lead: collegare le fonti da Impostazioni → Integrazioni, importare un CSV oppure inserirne uno manualmente.'}</td></tr>}
              </tbody>
            </table>
          </div>
          {list.length > 300 && <p className="small muted">Mostrati i 300 lead più recenti su {num(list.length)}: usare i filtri per restringere.</p>}
        </>
      )}

      {cur && (
        <aside className="drawer" aria-label="Dettaglio del lead">
          <div className="row" style={{ justifyContent: 'space-between' }}><h1>{nameOf(cur)}</h1><span className="row">{s.canWrite && cur.progetto_id && <Link className="btn sm" to={`/preventivi/nuovo?lead=${cur.id}`}>Nuovo preventivo</Link>}<button className="btn ghost sm" onClick={() => setOpen(null)}>Chiudi</button></span></div>
          <div className="kv">
            {cur.telefono && <div><span>Telefono</span><a href={`tel:${cur.telefono}`}>{cur.telefono}</a></div>}
            {cur.email && <div><span>Email</span><a href={`mailto:${cur.email}`}>{cur.email}</a></div>}
            <div><span>Arrivo</span>{dt(cur.created_at)} · {daysSince(cur.created_at)} giorni fa</div>
            <div><span>Fonte</span>{LEAD_SOURCES[cur.source] ?? cur.source}{cur.campagna ? ` · ${cur.campagna}` : ''}{cur.tag ? ` · ${cur.tag}` : ''}</div>
            <div><span>Progetto</span>{cur.progetto_id ? projName(cur.progetto_id) : 'Non assegnato'}</div>
            {(cur.citta ?? cur.sede) && <div><span>Città</span>{cur.citta ?? cur.sede}</div>}
            {cur.prestazione && <div><span>Prestazione</span>{cur.prestazione}</div>}
            {cur.operatore && <div><span>Operatore di origine</span>{cur.operatore}</div>}
            <div><span>Consensi</span>Privacy: {cur.consenso_privacy ? 'sì' : 'no'} · Marketing: {cur.consenso_marketing ? 'sì' : 'no'}</div>
          </div>
          {cur.messaggio && <div><h3>Messaggio</h3>{cur.messaggio}</div>}
          <div className="grid g2">
            <label className="f">Stadio<select value={cur.stage_id ?? ''} disabled={!s.canWrite || !curStages.length} onChange={e => void patch(cur.id, { stage_id: e.target.value })}>
              {!curStages.length && <option value="">{cur.stato}</option>}{curStages.map(x => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></label>
            <label className="f">Responsabile<select value={cur.owner_id ?? ''} disabled={!s.canWrite} onChange={e => void patch(cur.id, { owner_id: e.target.value || null })}>
              <option value="">Non assegnato</option>{users.map(p => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}</select></label>
          </div>
          {s.canWrite && !cur.owner_id && s.profile && <div><button className="btn ghost sm" onClick={() => void patch(cur.id, { owner_id: s.profile!.id })}>Assegna a me</button></div>}
          <label className="f">Note<textarea key={cur.id} defaultValue={cur.note ?? ''} disabled={!s.canWrite} onBlur={e => { if (e.target.value !== (cur.note ?? '')) void patch(cur.id, { note: e.target.value || null }) }} /></label>
          <div>
            <h2>Chiamate ({curCalls.length})</h2>
            {s.canWrite && (
              <form className="grid" style={{ gap: 8, marginBottom: 12 }} onSubmit={e => void logCall(e, cur)}>
                <div className="row">
                  <select name="direction" aria-label="Direzione"><option value="out">In uscita</option><option value="in">In entrata</option></select>
                  <select name="esito" aria-label="Esito"><option value="">Esito</option><option>Risposta</option><option>Nessuna risposta</option><option>Occupato</option><option>Segreteria</option><option>Numero errato</option></select>
                  <input name="min" type="number" min={0} step="0.5" placeholder="Minuti" style={{ width: 90 }} aria-label="Durata in minuti" />
                  <select name="stage" aria-label="Nuovo stadio" defaultValue=""><option value="">Stadio invariato</option>{curStages.map(x => <option key={x.id} value={x.id}>{x.nome}</option>)}</select>
                </div>
                <input name="note" placeholder="Sintesi della chiamata" />
                <div className="row"><label className="row small muted">Richiamare il <input type="datetime-local" name="richiamo" /></label><button className="btn sm">Registra chiamata</button></div>
              </form>
            )}
            {cur.next_call_at && <div className="row small" style={{ marginBottom: 8 }}>Richiamo programmato: <b>{dt(cur.next_call_at)}</b>{s.canWrite && <button className="btn ghost sm" onClick={() => void patch(cur.id, { next_call_at: null })}>Annulla richiamo</button>}</div>}
            {!curCalls.length && <div className="empty">Nessuna chiamata registrata.</div>}
            <div className="timeline">{curCalls.map(c => (
              <div className="tl" key={c.id}>
                <div className="th"><span className="badge">{c.direction === 'in' ? 'In entrata' : 'In uscita'}</span><b>{dt(c.started_at)}</b>
                  {c.duration_sec != null && <span>{mmss(c.duration_sec)}</span>}{c.esito && <span className="badge">{c.esito}</span>}<span>{c.agente ?? s.userName(c.author_id)}</span></div>
                {c.note}
                {c.recording_url && <audio controls preload="none" src={c.recording_url} aria-label="Registrazione della chiamata" />}
              </div>))}</div>
          </div>
          <div>
            <h2>Storico</h2>
            <div className="timeline" data-testid="storico">{events.map(ev => (
              <div className="tl" key={ev.id}><div className="th"><b>{dt(ev.at)}</b><span>{ev.by_user ? s.userName(ev.by_user) : 'Sistema'}</span></div>
                {ev.causa === 'acquisizione' ? `Lead acquisito nello stadio "${ev.to_nome}"` : `Da "${ev.from_nome}" a "${ev.to_nome}"`}</div>))}</div>
          </div>
        </aside>
      )}
    </>
  )
}
