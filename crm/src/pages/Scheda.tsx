import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Head, SlaBadge, Tier } from '../components/ui'
import { dateIT, eur, num, probOf, todayISO, valuation } from '../lib/format'
import { useStore } from '../lib/store'
import { supabase } from '../lib/supabase'
import { ACTIVITY_TYPES, DOCS, type Activity, type ActivityType, type Company, type Contact, type Deal, type StageChange } from '../lib/types'

const toNum = (v: string) => (v.trim() === '' ? null : Number(v.replace(/\./g, '').replace(',', '.')))
const numStr = (v: number | null) => (v == null ? '' : String(v))

export default function Scheda() {
  const { id = '' } = useParams()
  const s = useStore()
  const row = s.rowMap.get(id)
  const [co, setCo] = useState<Company | null>(null)
  const [acts, setActs] = useState<Activity[]>([])
  const [contacts, setContacts] = useState<Contact[]>([])
  const [hist, setHist] = useState<StageChange[]>([])
  const [form, setForm] = useState<Record<string, string>>({})
  const [docs, setDocs] = useState<Record<string, boolean>>({})
  const [msg, setMsg] = useState<{ err: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    const [c, a, k, h] = await Promise.all([
      supabase.from('companies').select('*').eq('id', id).maybeSingle(),
      supabase.from('activities').select('id,company_id,type,occurred_at,esito,testo,author_id,author_name').eq('company_id', id).order('occurred_at', { ascending: false }),
      supabase.from('contacts').select('*').eq('company_id', id).order('created_at'),
      supabase.from('stage_history').select('*').eq('company_id', id).order('changed_at', { ascending: false }),
    ])
    setCo(c.data as Company | null); setActs((a.data ?? []) as Activity[]); setContacts((k.data ?? []) as Contact[]); setHist((h.data ?? []) as StageChange[])
  }, [id])
  useEffect(() => { void load() }, [load])

  const deal = row?.deal
  useEffect(() => {
    if (!deal) return
    setForm({
      owner_id: deal.owner_id ?? '', priority: deal.priority ?? '', probability: numStr(deal.probability), next_action: deal.next_action ?? '',
      next_action_due: deal.next_action_due ?? '', referente: deal.referente ?? '', ev_offerta: numStr(deal.ev_offerta),
      ebitda_normalizzato: numStr(deal.ebitda_normalizzato), pfn: numStr(deal.pfn), note: deal.note ?? '',
    })
    setDocs(deal.docs ?? {})
    // il modulo si reinizializza solo al cambio di struttura, per non perdere modifiche non salvate
  }, [deal?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!row || !deal) return <div className="empty">Struttura non trovata. <Link to="/strutture">Torna all'elenco</Link></div>
  const stage = s.stageMap.get(deal.stage)
  const fld = (k: string) => ({ value: form[k] ?? '', disabled: !s.canWrite, onChange: (e: { target: { value: string } }) => setForm(f => ({ ...f, [k]: e.target.value })) })

  const draft = { ...row, deal: { ...deal, ev_offerta: toNum(form.ev_offerta ?? ''), ebitda_normalizzato: toNum(form.ebitda_normalizzato ?? ''), pfn: toNum(form.pfn ?? '') } }
  const v = valuation(draft)

  async function saveDeal(e: FormEvent) {
    e.preventDefault()
    const nums = [form.ev_offerta, form.ebitda_normalizzato, form.pfn, form.probability].map(toNum)
    if (nums.some(n => n != null && Number.isNaN(n))) return setMsg({ err: true, text: 'Controllare i valori numerici inseriti.' })
    const patch: Partial<Deal> = {
      owner_id: form.owner_id || null, priority: (form.priority || null) as Deal['priority'], probability: nums[3],
      next_action: form.next_action || null, next_action_due: form.next_action_due || null, referente: form.referente || null,
      ev_offerta: nums[0], ebitda_normalizzato: nums[1], pfn: nums[2], note: form.note || null, docs,
    }
    const err = await s.updateDeal(id, patch)
    setMsg(err ? { err: true, text: err } : { err: false, text: 'Dati del deal salvati.' })
  }

  async function changeStage(k: string) {
    const err = await s.updateDeal(id, { stage: k })
    if (err) setMsg({ err: true, text: err }); else { setMsg({ err: false, text: `Stadio aggiornato a "${k}".` }); void load() }
  }

  async function logActivity(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const el = e.currentTarget
    const d = Object.fromEntries(new FormData(el)) as Record<string, string>
    const err = await s.addActivity({ company_id: id, type: d.type as ActivityType, occurred_at: new Date(d.date + 'T' + (d.time || '12:00')).toISOString(), esito: d.esito ? Number(d.esito) : null, testo: d.testo.trim() })
    if (err) return setMsg({ err: true, text: err })
    if (d.richiamo) await s.addTask({ company_id: id, title: d.testo.trim() ? `Seguito: ${d.testo.trim().slice(0, 80)}` : 'Richiamare la struttura', kind: 'Richiamo', due_date: d.richiamo, assignee_id: deal!.owner_id ?? s.profile?.id ?? null })
    el.reset(); setMsg({ err: false, text: 'Attività registrata.' }); void load()
  }

  async function addContact(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const el = e.currentTarget
    const d = Object.fromEntries(new FormData(el)) as Record<string, string>
    const { error } = await supabase.from('contacts').insert({ company_id: id, nome: d.nome.trim(), ruolo: d.ruolo || null, email: d.email || null, telefono: d.telefono || null })
    if (error) return setMsg({ err: true, text: error.message })
    el.reset(); void load()
  }

  async function addTask(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const el = e.currentTarget
    const d = Object.fromEntries(new FormData(el)) as Record<string, string>
    const err = await s.addTask({ company_id: id, title: d.title.trim(), kind: 'Task', due_date: d.due, assignee_id: d.assignee || null })
    if (err) setMsg({ err: true, text: err }); else el.reset()
  }

  const tasks = s.tasks.filter(t => t.company_id === id).sort((a, b) => Number(!!a.done_at) - Number(!!b.done_at) || a.due_date.localeCompare(b.due_date))
  const today = todayISO()
  const users = s.profiles.filter(p => p.role !== 'pending')
  const kv = (label: string, value: string | number | null | undefined) =>
    value != null && value !== '' && value !== 'ND' ? <div><span>{label}</span>{value}</div> : null

  return (
    <>
      <Head title={row.denominazione} sub={<>{[row.comune, row.regione, row.perimetro].filter(Boolean).join(' · ')} · <Link to="/strutture">Elenco strutture</Link></>}>
        <Tier t={row.tier} />
        <SlaBadge deal={deal} stage={stage} />
        <select value={deal.stage} disabled={!s.canWrite} onChange={e => void changeStage(e.target.value)} aria-label="Stadio della pipeline">
          {s.stages.map(x => <option key={x.key}>{x.key}</option>)}
        </select>
      </Head>
      {msg && <div className={`banner ${msg.err ? '' : 'info'}`} role="status">{msg.text}</div>}

      <div className="grid g23">
        <div className="grid" style={{ alignContent: 'start' }}>
          <form className="card" onSubmit={saveDeal}>
            <h2>Deal</h2>
            <div className="grid g3">
              <label className="f">Responsabile<select {...fld('owner_id')}><option value="">Non assegnato</option>{users.map(p => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}</select></label>
              <label className="f">Priorità<select {...fld('priority')}><option value="">Non definita</option><option>Alta</option><option>Media</option><option>Bassa</option></select></label>
              <label className="f">Probabilità % (stadio: {stage?.probability ?? 0}%)<input inputMode="numeric" placeholder={String(stage?.probability ?? '')} {...fld('probability')} /></label>
              <label className="f" style={{ gridColumn: 'span 2' }}>Prossima azione<input {...fld('next_action')} /></label>
              <label className="f">Scadenza<input type="date" {...fld('next_action_due')} /></label>
              <label className="f">EV offerta (€)<input inputMode="decimal" {...fld('ev_offerta')} /></label>
              <label className="f">EBITDA normalizzato (€)<input inputMode="decimal" {...fld('ebitda_normalizzato')} /></label>
              <label className="f">PFN (€, debito positivo)<input inputMode="decimal" {...fld('pfn')} /></label>
            </div>
            <div className="kv" style={{ margin: '14px 0' }}>
              <div><span>Multiplo EV/EBITDA</span>{v.multiple != null ? `${v.multiple.toFixed(1).replace('.', ',')}x` : 'n.d.'}</div>
              <div><span>Equity value (EV − PFN)</span>{eur(v.equity)}</div>
              <div><span>EV ponderato</span>{v.ev != null ? eur(v.ev * probOf({ ...deal, probability: toNum(form.probability ?? '') }, stage) / 100) : 'n.d.'}</div>
              <div><span>Nello stadio dal</span>{dateIT(deal.stage_since)}</div>
            </div>
            <label className="f">Referente presso la struttura<input {...fld('referente')} /></label>
            <h3 style={{ marginTop: 14 }}>Documenti</h3>
            <div className="checks">{DOCS.map(([k, label]) => (
              <label key={k}><input type="checkbox" checked={!!docs[k]} disabled={!s.canWrite} onChange={e => setDocs(x => ({ ...x, [k]: e.target.checked }))} />{label}</label>))}</div>
            <label className="f" style={{ marginTop: 14 }}>Note sul deal<textarea {...fld('note')} /></label>
            {s.canWrite && <div style={{ marginTop: 12 }}><button className="btn">Salva deal</button></div>}
          </form>

          <div className="card">
            <h2>Attività</h2>
            {s.canWrite && (
              <form className="grid" style={{ marginBottom: 14 }} onSubmit={logActivity}>
                <div className="row">
                  <select name="type" aria-label="Tipo di attività">{ACTIVITY_TYPES.map(t => <option key={t}>{t}</option>)}</select>
                  <input type="date" name="date" defaultValue={today} required aria-label="Data" />
                  <input type="time" name="time" aria-label="Ora" />
                  <select name="esito" aria-label="Esito"><option value="">Esito (1-10)</option>{Array.from({ length: 10 }, (_, i) => <option key={i}>{i + 1}</option>)}</select>
                  <label className="row small muted">Richiamare il <input type="date" name="richiamo" min={today} /></label>
                </div>
                <textarea name="testo" placeholder="Sintesi del contatto, esito e prossimi passi" required />
                <div><button className="btn">Registra attività</button></div>
              </form>
            )}
            <div className="timeline">
              {!acts.length && <div className="empty">Nessuna attività registrata.</div>}
              {acts.map(a => (
                <div className="tl" key={a.id}>
                  <div className="th"><span className="badge">{a.type}</span><b>{dateIT(a.occurred_at)}</b>
                    {a.esito != null && <span className={`badge ${a.esito >= 7 ? 'ok' : a.esito >= 4 ? 'warn' : 'late'}`}>Esito {a.esito}/10</span>}
                    <span>{a.author_name ?? s.userName(a.author_id)}</span></div>
                  {a.testo}
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="grid" style={{ alignContent: 'start' }}>
          <div className="card">
            <h2>Task e richiami</h2>
            {!tasks.length && <div className="empty">Nessun task.</div>}
            {tasks.map(t => (
              <div className={`task ${t.done_at ? 'done' : ''}`} key={t.id}>
                <input type="checkbox" checked={!!t.done_at} disabled={!s.canWrite} onChange={e => void s.setTaskDone(t.id, e.target.checked)} aria-label="Completato" />
                <div className="tt">{t.title}<div className="small muted">{s.userName(t.assignee_id)}{t.source === 'automation' ? ' · da automazione' : ''}</div></div>
                <span className={`badge ${!t.done_at && t.due_date < today ? 'late' : ''}`}>{dateIT(t.due_date)}</span>
              </div>
            ))}
            {s.canWrite && (
              <form className="grid" style={{ marginTop: 10 }} onSubmit={addTask}>
                <input name="title" placeholder="Nuovo task" required />
                <div className="row"><input type="date" name="due" defaultValue={today} required aria-label="Scadenza" />
                  <select name="assignee" defaultValue={s.profile?.id} aria-label="Assegnatario">{users.map(p => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}</select>
                  <button className="btn sm">Aggiungi</button></div>
              </form>
            )}
          </div>

          <div className="card">
            <h2>Contatti</h2>
            {co && co.ceo && co.ceo !== 'ND' && <div className="task"><div className="tt"><b>{co.ceo}</b><div className="small muted">Vertice aziendale (da mappatura)</div></div></div>}
            {co?.pec && co.pec !== 'ND' && <div className="task"><div className="tt"><a href={`mailto:${co.pec}`}>{co.pec}</a><div className="small muted">PEC</div></div></div>}
            {contacts.map(c => (
              <div className="task" key={c.id}>
                <div className="tt"><b>{c.nome}</b>{c.ruolo ? ` · ${c.ruolo}` : ''}<div className="small muted">{[c.email, c.telefono].filter(Boolean).join(' · ')}</div></div>
                {s.canWrite && <button className="btn danger sm" onClick={async () => { await supabase.from('contacts').delete().eq('id', c.id); void load() }}>Rimuovi</button>}
              </div>
            ))}
            {s.canWrite && (
              <form className="grid g2" style={{ marginTop: 10 }} onSubmit={addContact}>
                <input name="nome" placeholder="Nome e cognome" required /><input name="ruolo" placeholder="Ruolo" />
                <input name="email" type="email" placeholder="Email" /><input name="telefono" placeholder="Telefono" />
                <div><button className="btn sm">Aggiungi contatto</button></div>
              </form>
            )}
          </div>

          <div className="card">
            <h2>Anagrafica e dati economici</h2>
            <div className="kv">
              {kv('Ricavi', row.fatturato != null ? eur(row.fatturato) : null)}{kv('Utile', row.utile != null ? eur(row.utile) : null)}{kv('EBITDA', row.ebitda != null ? eur(row.ebitda) : null)}
              {co && <>{kv('Ragione sociale', co.ragione_sociale)}{kv('Partita IVA', co.piva)}{kv('Tipologia', co.tipo)}{kv('Regime', co.regime)}{kv('Posti letto', co.posti_letto)}
                {kv('Sale operatorie', co.sale_operatorie)}{kv('Mix ricavi', co.mix)}{kv('Controllo', co.controllo)}{kv('Gruppo', co.gruppo)}{kv('Contendibilità', co.contendibilita)}
                {kv('Immobile', co.immobile)}{kv('Adiacenza MSK', co.msk)}</>}
            </div>
            {co && <div className="grid" style={{ marginTop: 12, gap: 8 }}>
              {co.specialita && <div><h3>Specialità</h3>{co.specialita}</div>}
              {co.tipicita && <div><h3>Profilo</h3>{co.tipicita}</div>}
              {co.motivazione && <div><h3>Motivazione del tier</h3>{co.motivazione}</div>}
              {co.note && <div><h3>Note di mappatura</h3>{co.note}</div>}
              {co.fonte && <div className="small muted">Fonte: {co.fonte}</div>}
            </div>}
          </div>

          <div className="card">
            <h2>Storico degli stadi</h2>
            {!hist.length && <div className="empty">Nessun cambio di stadio registrato.</div>}
            {hist.map(h => <div className="task" key={h.id}><div className="tt">{h.from_stage} → <b>{h.to_stage}</b><div className="small muted">{s.userName(h.changed_by)}</div></div><span className="small muted">{dateIT(h.changed_at)}</span></div>)}
          </div>
        </div>
      </div>
      <p className="small muted" style={{ marginTop: 14 }}>{num(acts.length)} attività · {num(tasks.length)} task</p>
    </>
  )
}
