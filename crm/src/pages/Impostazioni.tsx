import { useState } from 'react'
import AziendeB2C from '../components/AziendeB2C'
import Integrazioni from '../components/Integrazioni'
import MetaPagine from '../components/MetaPagine'
import PasswordForm from '../components/PasswordForm'
import { Head } from '../components/ui'
import { num } from '../lib/format'
import { useStore } from '../lib/store'
import { supabase } from '../lib/supabase'
import { ACTIVITY_TYPES, type ActivityType, type Role } from '../lib/types'

const ROLES: [Role, string][] = [['admin', 'Amministratore'], ['member', 'Operativo'], ['viewer', 'Sola lettura'], ['b2c', 'Solo B2C (ruolo per azienda)'], ['pending', 'In attesa (nessun accesso)']]
const BATCH = 250

type Src = Record<string, unknown> & { legacy_key: string; _deal: { stage: string; priority: string | null; note: string | null } }
interface LegacyEntry { deal?: string; since?: string; note?: string; log?: Record<string, string>[]; mgmt?: { next?: string; owner?: string; due?: string; prob?: string; price?: string; ref?: string; docs?: Record<string, boolean> } }

export default function Impostazioni() {
  const s = useStore()
  const [msg, setMsg] = useState<{ err: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [b2cVersion, setB2cVersion] = useState(0)
  const [legacy, setLegacy] = useState('')

  async function setRole(id: string, role: Role) {
    if (id === s.profile?.id && role !== 'admin' && s.profiles.filter(p => p.role === 'admin').length < 2)
      return setMsg({ err: true, text: 'Deve restare almeno un amministratore.' })
    const { error } = await supabase.from('profiles').update({ role }).eq('id', id)
    if (error) return setMsg({ err: true, text: error.message })
    s.setProfiles(s.profiles.map(p => (p.id === id ? { ...p, role } : p)))
    setMsg({ err: false, text: 'Ruolo aggiornato.' })
  }

  async function importStrutture() {
    setBusy(true); setMsg(null)
    try {
      const src = (await (await fetch('./data/strutture.json')).json()) as Src[]
      for (let i = 0; i < src.length; i += BATCH) {
        const chunk = src.slice(i, i + BATCH)
        const { data, error } = await supabase.from('companies')
          .upsert(chunk.map(({ _deal, ...c }) => c), { onConflict: 'legacy_key' }).select('id,legacy_key')
        if (error) throw new Error(error.message)
        const ids = new Map((data as { id: string; legacy_key: string }[]).map(d => [d.legacy_key, d.id]))
        const { error: e2 } = await supabase.from('deals').upsert(
          chunk.map(c => ({ company_id: ids.get(c.legacy_key)!, stage: s.stageMap.has(c._deal.stage) ? c._deal.stage : 'Qualified', priority: c._deal.priority, note: c._deal.note })),
          { onConflict: 'company_id', ignoreDuplicates: true })
        if (e2) throw new Error(e2.message)
        setMsg({ err: false, text: `Importazione in corso: ${Math.min(i + BATCH, src.length)} di ${src.length} strutture…` })
      }
      await s.reload()
      setMsg({ err: false, text: `Importazione completata: ${src.length} strutture. I deal già presenti non sono stati modificati.` })
    } catch (e) {
      setMsg({ err: true, text: `Importazione interrotta: ${e instanceof Error ? e.message : e}` })
    } finally { setBusy(false) }
  }

  /** Importa pipeline, note e registro attività salvati nel browser dal dashboard storico (chiave mediviva_pipeline_v1). */
  async function importLegacy() {
    setBusy(true); setMsg(null)
    try {
      const obj = JSON.parse(legacy) as Record<string, LegacyEntry | string>
      const byName = new Map(s.rows.map(r => [r.denominazione, r]))
      let deals = 0, acts = 0, skipped = 0
      for (const [den, raw] of Object.entries(obj)) {
        const e: LegacyEntry = typeof raw === 'string' ? { deal: raw } : raw
        const row = byName.get(den)
        if (!row) { skipped++; continue }
        const m = e.mgmt ?? {}
        const price = m.price ? Number(String(m.price).replace(/[^\d,-]/g, '').replace(',', '.')) : NaN
        const prob = m.prob ? Number(String(m.prob).replace(/[^\d]/g, '')) : NaN
        const patch: Record<string, unknown> = {}
        if (e.deal && s.stageMap.has(e.deal) && e.deal !== row.deal.stage) patch.stage = e.deal
        if (e.since && !Number.isNaN(Date.parse(e.since))) patch.stage_since = new Date(e.since).toISOString()
        if (e.note) patch.note = e.note
        if (m.next) patch.next_action = m.next
        if (m.due && /^\d{4}-\d{2}-\d{2}$/.test(m.due)) patch.next_action_due = m.due
        if (m.ref) patch.referente = m.ref
        if (m.docs) patch.docs = m.docs
        if (!Number.isNaN(price) && price > 0) patch.ev_offerta = price
        if (!Number.isNaN(prob) && prob >= 0 && prob <= 100) patch.probability = prob
        if (Object.keys(patch).length) {
          const { error } = await supabase.from('deals').update(patch).eq('company_id', row.id)
          if (error) throw new Error(`${den}: ${error.message}`)
          deals++
        }
        const logs = (Array.isArray(e.log) ? e.log : []).map(l => {
          const when = Date.parse(`${l.date ?? ''}T${l.time || '12:00'}`)
          const score = Number(l.score)
          return {
            company_id: row.id, type: ((ACTIVITY_TYPES as readonly string[]).includes(l.type) ? l.type : l.type === 'Promemoria' ? 'Nota' : 'Altro') as ActivityType,
            occurred_at: new Date(Number.isNaN(when) ? Date.now() : when).toISOString(), esito: score >= 1 && score <= 10 ? Math.round(score) : null,
            testo: l.text ?? '', author_name: l.author || null, author_id: null,
          }
        })
        if (logs.length) {
          const { error } = await supabase.from('activities').insert(logs)
          if (error) throw new Error(`${den}: ${error.message}`)
          acts += logs.length
        }
      }
      await s.reload()
      setLegacy('')
      setMsg({ err: false, text: `Importazione completata: ${deals} deal aggiornati, ${acts} attività importate, ${skipped} voci senza corrispondenza.` })
    } catch (e) {
      setMsg({ err: true, text: `Importazione non riuscita: ${e instanceof Error ? e.message : e}` })
    } finally { setBusy(false) }
  }

  return (
    <>
      <Head title="Impostazioni" sub="Utenti, ruoli e caricamento dei dati." />
      {msg && <div className={`banner ${msg.err ? '' : 'info'}`} role="status">{msg.text}</div>}
      <h2>Utenti e ruoli</h2>
      <div className="tablewrap" style={{ marginBottom: 20 }}>
        <table>
          <thead><tr><th>Utente</th><th>Email</th><th>Ruolo</th></tr></thead>
          <tbody>{s.profiles.map(p => (
            <tr key={p.id}>
              <td><b>{p.full_name || 'Nome non indicato'}</b>{p.id === s.profile?.id ? ' (tu)' : ''}</td><td>{p.email}</td>
              <td>{s.isAdmin
                ? <select value={p.role} onChange={e => void setRole(p.id, e.target.value as Role)} aria-label={`Ruolo di ${p.email}`}>{ROLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                : ROLES.find(r => r[0] === p.role)?.[1]}{p.role === 'pending' && <span className="badge warn" style={{ marginLeft: 8 }}>Da abilitare</span>}</td>
            </tr>))}</tbody>
        </table>
      </div>
      <div className="card" style={{ maxWidth: 460, marginBottom: 20 }}>
        <h2>Cambia la password</h2>
        <p className="muted" style={{ marginTop: -6 }}>Account {s.profile?.email}</p>
        <PasswordForm />
      </div>
      {s.isAdmin && <AziendeB2C onChange={() => setB2cVersion(v => v + 1)} />}
      {s.isAdmin && <MetaPagine refresh={b2cVersion} />}
      {s.isAdmin && <Integrazioni refresh={b2cVersion} />}
      {s.isAdmin && (
        <div className="grid g2">
          <div className="card">
            <h2>Mappatura delle strutture</h2>
            <p className="muted">Nel database sono presenti {num(s.rows.length)} strutture. L'importazione carica o aggiorna l'anagrafica della mappatura (2.050 strutture, 9 regioni) senza modificare stadi, note e attività già registrati.</p>
            <button className="btn" disabled={busy} onClick={() => void importStrutture()}>{s.rows.length ? 'Aggiorna anagrafiche dalla mappatura' : 'Importa la mappatura'}</button>
          </div>
          <div className="card">
            <h2>Pipeline del dashboard precedente</h2>
            <p className="muted">Nel browser in cui si usava il vecchio dashboard, aprire la console ed eseguire <code>copy(localStorage.getItem('mediviva_pipeline_v1'))</code>, quindi incollare qui il contenuto. Vengono importati stadi, note, prossime azioni e registro attività.</p>
            <textarea value={legacy} onChange={e => setLegacy(e.target.value)} placeholder='{"Denominazione struttura": {"deal": "IOI", …}}' aria-label="Dati della pipeline precedente" />
            <div style={{ marginTop: 8 }}><button className="btn" disabled={busy || !legacy.trim() || !s.rows.length} onClick={() => void importLegacy()}>Importa pipeline precedente</button></div>
          </div>
        </div>
      )}
    </>
  )
}
