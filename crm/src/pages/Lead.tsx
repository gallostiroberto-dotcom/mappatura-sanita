import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import ImportLead from '../components/ImportLead'
import { Bars, Head, Kpi } from '../components/ui'
import { csvDownload, dateIT, num, todayISO } from '../lib/format'
import { useStore } from '../lib/store'
import { fetchAll, supabase } from '../lib/supabase'
import { LEAD_SOURCES, LEAD_STATI, type Azienda, type Lead, type LeadCall, type LeadStato, type Progetto } from '../lib/types'

const COLS = 'id,nome,cognome,telefono,email,sede,prestazione,messaggio,source,campagna,form,stato,owner_id,next_call_at,note,consenso_privacy,consenso_marketing,first_contact_at,created_at,azienda_id,progetto_id'
const nameOf = (l: Lead) => [l.nome, l.cognome].filter(Boolean).join(' ') || l.telefono || l.email || 'Senza nome'
const stCls = (s: string) => `badge s-${s.split(' ')[0]}`
const dt = (iso: string) => new Date(iso).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const mmss = (s: number | null) => (s == null ? '' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`)

export default function LeadPage() {
  const s = useStore()
  const [leads, setLeads] = useState<Lead[]>([])
  const [calls, setCalls] = useState<LeadCall[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [f, setF] = useState({ q: '', stato: '', source: '', sede: '' })
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const [aziende, setAziende] = useState<Azienda[]>([])
  const [progetti, setProgetti] = useState<Progetto[]>([])
  const [sel, setSelState] = useState<{ azienda: string; progetto: string }>(() => { try { return JSON.parse(localStorage.getItem('b2c_sel') ?? '') } catch { return { azienda: '', progetto: '' } } })
  const setSel = (v: { azienda: string; progetto: string }) => { setSelState(v); localStorage.setItem('b2c_sel', JSON.stringify(v)) }
  const projName = (id: string | null) => progetti.find(p => p.id === id)?.nome ?? ''
  const projFull = (p: Progetto) => `${aziende.find(a => a.id === p.azienda_id)?.nome ?? ''} · ${p.nome}`

  const load = useCallback(async () => {
    try {
      const [l, c] = await Promise.all([
        fetchAll<Lead>((a, b) => supabase.from('leads').select(COLS).order('created_at', { ascending: false }).order('id').range(a, b)),
        fetchAll<LeadCall>((a, b) => supabase.from('lead_calls').select('id,lead_id,direction,started_at,duration_sec,esito,recording_url,provider,agente,note,author_id').order('started_at', { ascending: false }).order('id').range(a, b)),
      ])
      const [a, p] = await Promise.all([supabase.from('b2c_aziende').select('id,nome').order('nome'), supabase.from('b2c_progetti').select('id,azienda_id,nome,attivo').order('nome')])
      if (a.error ?? p.error) throw new Error((a.error ?? p.error)!.message)
      setAziende(a.data as Azienda[]); setProgetti(p.data as Progetto[])
      setLeads(l); setCalls(c); setErr(null)
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) } finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])

  // Ambito scelto: azienda e progetto. Una selezione non più valida (azienda rimossa o non visibile) viene ignorata.
  const azSel = aziende.some(a => a.id === sel.azienda) ? sel.azienda : ''
  const prSel = progetti.some(p => p.id === sel.progetto && (!azSel || p.azienda_id === azSel)) ? sel.progetto : ''
  const scoped = useMemo(() => leads.filter(l => (!azSel || l.azienda_id === azSel) && (!prSel || l.progetto_id === prSel)), [leads, azSel, prSel])
  const sedi = useMemo(() => [...new Set(scoped.map(l => l.sede).filter(Boolean))].sort() as string[], [scoped])
  const list = useMemo(() => {
    const n = f.q.trim().toLowerCase()
    return scoped.filter(l => (!f.stato || l.stato === f.stato) && (!f.source || l.source === f.source) && (!f.sede || l.sede === f.sede) &&
      (!n || [l.nome, l.cognome, l.telefono, l.email, l.prestazione, l.campagna].some(x => (x ?? '').toLowerCase().includes(n))))
  }, [scoped, f])

  const k = useMemo(() => {
    const today = todayISO()
    const month = Date.now() - 30 * 864e5
    const recent = scoped.filter(l => new Date(l.created_at).getTime() >= month)
    const timed = recent.filter(l => l.first_contact_at)
    const mins = timed.map(l => (new Date(l.first_contact_at!).getTime() - new Date(l.created_at).getTime()) / 6e4).filter(m => m >= 0).sort((a, b) => a - b)
    const median = mins.length ? mins[Math.floor(mins.length / 2)] : null
    const bySource = Object.entries(LEAD_SOURCES).map(([key, label]) => {
      const xs = recent.filter(l => l.source === key)
      return { label, value: xs.length, hint: `${xs.filter(l => l.stato === 'Prenotato').length} prenotati` }
    }).filter(x => x.value > 0).sort((a, b) => b.value - a.value)
    return {
      oggi: scoped.filter(l => new Date(l.created_at).toLocaleDateString('sv-SE') === today).length,
      nuovi: scoped.filter(l => l.stato === 'Nuovo').length,
      richiamare: scoped.filter(l => l.stato === 'Da richiamare' && (!l.next_call_at || l.next_call_at.slice(0, 10) <= today)).length,
      tasso: recent.length ? Math.round((recent.filter(l => l.stato === 'Prenotato').length / recent.length) * 100) : null,
      median, bySource, recent: recent.length,
    }
  }, [scoped])

  async function patch(id: string, p: Partial<Lead>) {
    const prev = leads
    setLeads(ls => ls.map(l => (l.id === id ? { ...l, ...p } : l)))
    const { data, error } = await supabase.from('leads').update(p).eq('id', id).select(COLS).single()
    if (error) { setLeads(prev); setErr(error.message) } else setLeads(ls => ls.map(l => (l.id === id ? (data as Lead) : l)))
  }

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const d = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    if (!d.telefono && !d.email) return setErr('Indicare almeno un telefono o un indirizzo email.')
    if (progetti.length && !d.progetto) return setErr('Scegliere il progetto del lead.')
    const privacy = d.privacy === 'on'
    const { error } = await supabase.from('leads').insert({ nome: d.nome || null, cognome: d.cognome || null, telefono: d.telefono || null, email: d.email || null, sede: d.sede || null,
      prestazione: d.prestazione || null, progetto_id: d.progetto || null, source: 'manuale', owner_id: s.profile?.id, consenso_privacy: privacy, consenso_at: privacy ? new Date().toISOString() : null })
    if (error) return setErr(error.message)
    setAdding(false); void load()
  }

  async function logCall(e: FormEvent<HTMLFormElement>, lead: Lead) {
    e.preventDefault()
    const el = e.currentTarget
    const d = Object.fromEntries(new FormData(el)) as Record<string, string>
    const { error } = await supabase.from('lead_calls').insert({ lead_id: lead.id, direction: d.direction, esito: d.esito || null, note: d.note || null,
      duration_sec: d.min ? Math.round(Number(d.min) * 60) : null, author_id: s.profile?.id, agente: s.profile?.full_name || s.profile?.email, telefono: lead.telefono })
    if (error) return setErr(error.message)
    const next: Partial<Lead> = d.stato ? { stato: d.stato as LeadStato } : {}
    if (d.richiamo) { next.next_call_at = new Date(d.richiamo).toISOString(); next.stato = 'Da richiamare' }
    if (Object.keys(next).length) await patch(lead.id, next)
    el.reset(); void load()
  }

  const cur = leads.find(l => l.id === open)
  const curCalls = calls.filter(c => c.lead_id === open)
  const callCount = useMemo(() => { const m = new Map<string, number>(); for (const c of calls) m.set(c.lead_id, (m.get(c.lead_id) ?? 0) + 1); return m }, [calls])
  const users = s.profiles.filter(p => p.role !== 'pending')

  return (
    <>
      <Head title="Lead pazienti" sub="Richieste da campagne Meta e Google, siti, n8n e telefonate, con storico chiamate e registrazioni.">
        <button className="btn ghost" onClick={() => csvDownload('lead.csv', ['Data', 'Nome', 'Cognome', 'Telefono', 'Email', 'Sede', 'Prestazione', 'Fonte', 'Campagna', 'Stato', 'Responsabile', 'Consenso privacy', 'Consenso marketing'],
          list.map(l => [dateIT(l.created_at), l.nome, l.cognome, l.telefono, l.email, l.sede, l.prestazione, LEAD_SOURCES[l.source] ?? l.source, l.campagna, l.stato, l.owner_id ? s.userName(l.owner_id) : '', l.consenso_privacy ? 'Sì' : 'No', l.consenso_marketing ? 'Sì' : 'No']))}>Esporta CSV</button>
        {s.canWrite && <button className="btn ghost" onClick={() => setImporting(a => !a)}>Importa CSV</button>}
        {s.canWrite && <button className="btn" onClick={() => setAdding(a => !a)}>Nuovo lead</button>}
      </Head>
      {err && <div className="banner">{err}</div>}
      <div className="filters" style={{ marginBottom: 14 }}>
        <select value={azSel} onChange={e => setSel({ azienda: e.target.value, progetto: '' })} aria-label="Azienda"><option value="">Tutte le aziende</option>{aziende.map(a => <option key={a.id} value={a.id}>{a.nome}</option>)}</select>
        <select value={prSel} onChange={e => setSel({ azienda: azSel, progetto: e.target.value })} aria-label="Progetto"><option value="">Tutti i progetti</option>
          {progetti.filter(p => !azSel || p.azienda_id === azSel).map(p => <option key={p.id} value={p.id}>{azSel ? p.nome : projFull(p)}</option>)}</select>
        {!loading && !aziende.length && <span className="muted small">Nessuna azienda B2C: {s.isAdmin ? 'crearne una in Impostazioni → Aziende e progetti B2C.' : 'chiedere a un amministratore l\'assegnazione a un\'azienda.'}</span>}
      </div>
      {importing && <ImportLead progetti={progetti} label={projFull} initial={prSel} onClose={() => setImporting(false)} onDone={() => void load()} />}
      <div className="kpis">
        <Kpi label="Arrivati oggi" value={num(k.oggi)} sub={`${num(k.recent)} negli ultimi 30 giorni`} />
        <Kpi label="Da lavorare" value={num(k.nuovi)} sub="Lead in stato Nuovo" />
        <Kpi label="Da richiamare ora" value={num(k.richiamare)} sub="Richiami scaduti o di oggi" />
        <Kpi label="Tasso di prenotazione" value={k.tasso != null ? `${k.tasso}%` : 'n.d.'} sub="Prenotati su lead, ultimi 30 giorni" />
        <Kpi label="Tempo al primo contatto" value={k.median != null ? (k.median < 90 ? `${Math.round(k.median)} min` : `${(k.median / 60).toFixed(1).replace('.', ',')} h`) : 'n.d.'} sub="Mediana, ultimi 30 giorni" />
      </div>
      {k.bySource.length > 0 && <div className="card" style={{ marginBottom: 14 }}><h2>Lead per fonte, ultimi 30 giorni</h2><Bars data={k.bySource} fmt={num} /></div>}
      {adding && (
        <form className="card grid g3" style={{ marginBottom: 14 }} onSubmit={add}>
          <label className="f">Nome<input name="nome" /></label><label className="f">Cognome<input name="cognome" /></label>
          <label className="f">Telefono<input name="telefono" inputMode="tel" /></label><label className="f">Email<input name="email" type="email" /></label>
          <label className="f">Sede<input name="sede" list="sedi" /><datalist id="sedi">{sedi.map(x => <option key={x} value={x} />)}</datalist></label>
          <label className="f">Prestazione richiesta<input name="prestazione" /></label>
          <label className="f">Progetto<select name="progetto" defaultValue={prSel}><option value="">Scegliere il progetto</option>{progetti.filter(p => p.attivo).map(p => <option key={p.id} value={p.id}>{projFull(p)}</option>)}</select></label>
          <label className="row" style={{ gridColumn: '1 / -1' }}><input type="checkbox" name="privacy" /> Informativa privacy resa e consenso al ricontatto acquisito</label>
          <div className="row"><button className="btn">Salva lead</button><button type="button" className="btn ghost" onClick={() => setAdding(false)}>Annulla</button></div>
        </form>
      )}
      <div className="filters">
        <input type="search" placeholder="Cerca per nome, telefono, email, prestazione" value={f.q} onChange={e => setF({ ...f, q: e.target.value })} aria-label="Cerca" />
        <select value={f.stato} onChange={e => setF({ ...f, stato: e.target.value })} aria-label="Stato"><option value="">Tutti gli stati</option>{LEAD_STATI.map(x => <option key={x}>{x}</option>)}</select>
        <select value={f.source} onChange={e => setF({ ...f, source: e.target.value })} aria-label="Fonte"><option value="">Tutte le fonti</option>{Object.entries(LEAD_SOURCES).map(([key, l]) => <option key={key} value={key}>{l}</option>)}</select>
        <select value={f.sede} onChange={e => setF({ ...f, sede: e.target.value })} aria-label="Sede"><option value="">Tutte le sedi</option>{sedi.map(x => <option key={x}>{x}</option>)}</select>
      </div>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Arrivo</th><th>Lead</th><th>Richiesta</th><th>Fonte</th><th>Stato</th><th>Responsabile</th><th className="right">Chiamate</th></tr></thead>
          <tbody>
            {list.slice(0, 300).map(l => (
              <tr key={l.id} className="click" onClick={() => setOpen(l.id)}>
                <td className="nowrap small">{dt(l.created_at)}</td>
                <td><b>{nameOf(l)}</b><div className="small muted">{[l.telefono, l.email].filter(Boolean).join(' · ')}</div></td>
                <td>{l.prestazione}<div className="small muted">{[projName(l.progetto_id), l.sede].filter(Boolean).join(' · ')}</div></td>
                <td>{LEAD_SOURCES[l.source] ?? l.source}<div className="small muted">{l.campagna}</div></td>
                <td><span className={stCls(l.stato)}>{l.stato}</span>{l.stato === 'Da richiamare' && l.next_call_at && <div className="small muted">{dt(l.next_call_at)}</div>}</td>
                <td className="small">{s.userName(l.owner_id)}</td>
                <td className="right num">{callCount.get(l.id) ?? 0}</td>
              </tr>
            ))}
            {!list.length && <tr><td colSpan={7} className="empty">{loading ? 'Caricamento…' : leads.length ? 'Nessun lead corrisponde ai filtri.' : 'Nessun lead: collegare le fonti da Impostazioni → Integrazioni oppure inserirne uno manualmente.'}</td></tr>}
          </tbody>
        </table>
      </div>
      {list.length > 300 && <p className="small muted">Mostrati i 300 lead più recenti su {num(list.length)}: usare i filtri per restringere.</p>}

      {cur && (
        <aside className="drawer" aria-label="Dettaglio del lead">
          <div className="row" style={{ justifyContent: 'space-between' }}><h1>{nameOf(cur)}</h1><button className="btn ghost sm" onClick={() => setOpen(null)}>Chiudi</button></div>
          <div className="kv">
            {cur.telefono && <div><span>Telefono</span><a href={`tel:${cur.telefono}`}>{cur.telefono}</a></div>}
            {cur.email && <div><span>Email</span><a href={`mailto:${cur.email}`}>{cur.email}</a></div>}
            <div><span>Arrivo</span>{dt(cur.created_at)}</div>
            <div><span>Fonte</span>{LEAD_SOURCES[cur.source] ?? cur.source}{cur.campagna ? ` · ${cur.campagna}` : ''}</div>
            <div><span>Progetto</span>{cur.progetto_id ? projFull(progetti.find(p => p.id === cur.progetto_id) ?? { id: '', azienda_id: '', nome: '', attivo: true }) : 'Non assegnato'}</div>
            {cur.sede && <div><span>Sede</span>{cur.sede}</div>}
            {cur.prestazione && <div><span>Prestazione</span>{cur.prestazione}</div>}
            <div><span>Consensi</span>Privacy: {cur.consenso_privacy ? 'sì' : 'no'} · Marketing: {cur.consenso_marketing ? 'sì' : 'no'}</div>
          </div>
          {cur.messaggio && <div><h3>Messaggio</h3>{cur.messaggio}</div>}
          <div className="grid g2">
            <label className="f">Stato<select value={cur.stato} disabled={!s.canWrite} onChange={e => void patch(cur.id, { stato: e.target.value as LeadStato })}>{LEAD_STATI.map(x => <option key={x}>{x}</option>)}</select></label>
            <label className="f">Responsabile<select value={cur.owner_id ?? ''} disabled={!s.canWrite} onChange={e => void patch(cur.id, { owner_id: e.target.value || null })}>
              <option value="">Non assegnato</option>{users.map(p => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}</select></label>
          </div>
          <label className="f">Note<textarea key={cur.id} defaultValue={cur.note ?? ''} disabled={!s.canWrite} onBlur={e => { if (e.target.value !== (cur.note ?? '')) void patch(cur.id, { note: e.target.value || null }) }} /></label>
          <div>
            <h2>Chiamate ({curCalls.length})</h2>
            {s.canWrite && (
              <form className="grid" style={{ gap: 8, marginBottom: 12 }} onSubmit={e => void logCall(e, cur)}>
                <div className="row">
                  <select name="direction" aria-label="Direzione"><option value="out">In uscita</option><option value="in">In entrata</option></select>
                  <select name="esito" aria-label="Esito"><option value="">Esito</option><option>Risposta</option><option>Nessuna risposta</option><option>Occupato</option><option>Segreteria</option><option>Numero errato</option></select>
                  <input name="min" type="number" min={0} step="0.5" placeholder="Minuti" style={{ width: 90 }} aria-label="Durata in minuti" />
                  <select name="stato" aria-label="Nuovo stato" defaultValue=""><option value="">Stato invariato</option>{LEAD_STATI.filter(x => x !== 'Nuovo').map(x => <option key={x}>{x}</option>)}</select>
                </div>
                <input name="note" placeholder="Sintesi della chiamata" />
                <div className="row"><label className="row small muted">Richiamare il <input type="datetime-local" name="richiamo" /></label><button className="btn sm">Registra chiamata</button></div>
              </form>
            )}
            {!curCalls.length && <div className="empty">Nessuna chiamata registrata.</div>}
            <div className="timeline">{curCalls.map(c => (
              <div className="tl" key={c.id}>
                <div className="th"><span className="badge">{c.direction === 'in' ? 'In entrata' : 'In uscita'}</span><b>{dt(c.started_at)}</b>
                  {c.duration_sec != null && <span>{mmss(c.duration_sec)}</span>}{c.esito && <span className="badge">{c.esito}</span>}<span>{c.agente ?? s.userName(c.author_id)}</span></div>
                {c.note}
                {c.recording_url && <audio controls preload="none" src={c.recording_url} aria-label="Registrazione della chiamata" />}
              </div>))}</div>
          </div>
        </aside>
      )}
    </>
  )
}
