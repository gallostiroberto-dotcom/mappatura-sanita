import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { RUOLI_B2C } from '../lib/b2c'
import { formStrings } from '../lib/forms'
import { useStore } from '../lib/store'
import { supabase } from '../lib/supabase'
import type { Azienda, Progetto } from '../lib/types'

interface Membro { azienda_id: string; user_id: string; ruolo: string; operatore_id: string | null }
interface Op { id: string; progetto_id: string; nome: string }
const GENERALE: Record<string, string> = { member: 'anche B2B', viewer: 'sola lettura ovunque', b2c: 'solo B2C', pending: 'da abilitare' }

async function messaggio(error: Error): Promise<string> {
  try {
    const context: unknown = 'context' in error ? error.context : undefined
    const body: unknown = context instanceof Response ? await context.json() : undefined
    return typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string' ? body.error : error.message
  } catch { return error.message }
}

/** Aziende e progetti del B2C, con gli utenti di ciascuna azienda e il loro ruolo. */
export default function AziendeB2C({ onChange }: { onChange?: () => void }) {
  const { profiles, setProfiles, reload } = useStore()
  const [aziende, setAziende] = useState<Azienda[]>([])
  const [progetti, setProgetti] = useState<Progetto[]>([])
  const [membri, setMembri] = useState<Membro[]>([])
  const [operatori, setOperatori] = useState<Op[]>([])
  const [err, setErr] = useState<string | null>(null)
  const [invito, setInvito] = useState<{ testo: string; link: string | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [protetti, setProtetti] = useState<string[]>([])
  const [pwDi, setPwDi] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [a, p, m, o, x] = await Promise.all([
      supabase.from('b2c_aziende').select('id,nome').order('nome'),
      supabase.from('b2c_progetti').select('id,azienda_id,nome,attivo').order('nome'),
      supabase.from('b2c_membri').select('azienda_id,user_id,ruolo,operatore_id'),
      supabase.from('b2c_operatori').select('id,progetto_id,nome').order('nome'),
      supabase.rpc('b2c_progetti_protetti'),
    ])
    const ids: unknown = x.data
    setProtetti(Array.isArray(ids) ? ids.filter((v): v is string => typeof v === 'string') : [])
    const e = a.error ?? p.error ?? m.error ?? o.error
    if (e) return setErr(e.message)
    setAziende(a.data ?? []); setProgetti(p.data ?? []); setMembri(m.data ?? []); setOperatori(o.data ?? [])
  }, [])
  useEffect(() => { void load() }, [load])

  const run = async (q: PromiseLike<{ error: { message: string; code?: string } | null }>) => {
    const { error } = await q
    setErr(!error ? null : error.code === '23505' ? 'Esiste già un elemento con questo nome.' : error.code === '23503' ? 'Impossibile eliminare: sono presenti lead collegati.' : error.message)
    await load(); onChange?.()
  }
  function addAzienda(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const el = e.currentTarget
    const nome = (formStrings(el)['nome'] ?? '').trim(); if (!nome) return
    void run(supabase.from('b2c_aziende').insert({ nome })); el.reset()
  }
  function addProgetto(e: FormEvent<HTMLFormElement>, azienda_id: string) {
    e.preventDefault(); const el = e.currentTarget
    const nome = (formStrings(el)['nome'] ?? '').trim(); if (!nome) return
    void run(supabase.from('b2c_progetti').insert({ azienda_id, nome })); el.reset()
  }
  async function setRuolo(azienda_id: string, user_id: string, ruolo: string) {
    if (!ruolo) return run(supabase.from('b2c_membri').delete().eq('azienda_id', azienda_id).eq('user_id', user_id))
    // chi era in attesa viene abilitato al solo B2C; i ruoli generali già assegnati restano
    if (profiles.find(p => p.id === user_id)?.role === 'pending') {
      const { error } = await supabase.from('profiles').update({ role: 'b2c' }).eq('id', user_id)
      if (error) return setErr(error.message)
      setProfiles(profiles.map(p => (p.id === user_id ? { ...p, role: 'b2c' } : p)))
    }
    return run(supabase.from('b2c_membri').upsert({ azienda_id, user_id, ruolo }, { onConflict: 'azienda_id,user_id' }))
  }
  // per il ruolo operatore il collegamento è obbligatorio: senza, non vede i propri lead né i propri interventi
  const setOperatore = (azienda_id: string, user_id: string, operatore_id: string) => {
    if (!operatore_id && membri.find(x => x.azienda_id === azienda_id && x.user_id === user_id)?.ruolo === 'operatore') { setErr('Per il ruolo operatore il collegamento a un operatore è obbligatorio.'); return }
    return run(supabase.from('b2c_membri').update({ operatore_id: operatore_id || null }).eq('azienda_id', azienda_id).eq('user_id', user_id))
  }

  async function salvaPassword(e: FormEvent<HTMLFormElement>, progetto: string) {
    e.preventDefault()
    await run(supabase.rpc('b2c_progetto_password_imposta', { p_progetto: progetto, p_password: formStrings(e.currentTarget)['password'] ?? '' }))
    setPwDi(null)
  }
  const togliPassword = (progetto: string, nome: string) => {
    if (window.confirm(`Togliere la password del progetto ${nome}? Chi ha accesso all'azienda entrerà senza password.`)) void run(supabase.rpc('b2c_progetto_password_imposta', { p_progetto: progetto, p_password: '' }))
  }

  async function invita(e: FormEvent<HTMLFormElement>, azienda_id: string) {
    e.preventDefault(); const el = e.currentTarget, d = formStrings(el)
    setBusy(true); setErr(null); setInvito(null)
    const { data, error } = await supabase.functions.invoke<{ esito?: string; link?: string | null; error?: string }>('utenti', { body: { azienda_id, email: d['email'] ?? '', nome: d['nome'] ?? '', ruolo: d['ruolo'] ?? '' } })
    setBusy(false)
    if (error) return setErr(await messaggio(error))
    if (data?.error) return setErr(data.error)
    setInvito({ testo: data?.esito ?? 'Utente aggiunto.', link: data?.link ?? null })
    el.reset(); await reload(); await load()
  }

  const users = profiles.filter(p => p.role !== 'admin')

  return (
    <div className="card" style={{ marginBottom: 20 }} data-testid="aziende-b2c">
      <h2>Aziende, progetti e utenti B2C</h2>
      <p className="muted" style={{ marginTop: -6 }}>Ogni lead appartiene a un progetto di un'azienda. Gli amministratori vedono tutto; gli altri utenti solo le aziende in cui hanno un ruolo.</p>
      <p className="small muted" style={{ marginTop: -4 }}><b>Manager</b>: tutti i lead, pagamenti, operatori e automatismi. <b>Capo squadra</b>: tutti i lead e le analisi, senza gestione. <b>Operatore</b>: solo i lead assegnati a lui e quelli non assegnati, senza pagamenti né analisi. <b>Solo lettura</b>: consulta tutto, non modifica nulla.</p>
      {err && <div className="banner">{err}</div>}
      {invito && <div className="banner info" role="status" data-testid="esito-invito">{invito.testo}{invito.link && <><br /><input readOnly value={invito.link} aria-label="Link di invito" style={{ width: '100%', marginTop: 6 }} onFocus={e => e.currentTarget.select()} /></>}</div>}
      {aziende.map(a => {
        const ops = operatori.filter(o => progetti.some(p => p.id === o.progetto_id && p.azienda_id === a.id))
        return (
          <div key={a.id} style={{ borderTop: '1px solid var(--line)', padding: '12px 0' }} data-azienda={a.nome}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h3 style={{ margin: 0 }}>{a.nome}</h3>
              <button className="btn danger sm" onClick={() => { if (window.confirm(`Eliminare l'azienda "${a.nome}" con i suoi progetti?`)) void run(supabase.from('b2c_aziende').delete().eq('id', a.id)) }}>Elimina azienda</button>
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <span className="muted small">Progetti:</span>
              {progetti.filter(p => p.azienda_id === a.id).map(p => (
                <span key={p.id} className="badge" style={{ opacity: p.attivo ? 1 : 0.5 }}>{p.nome}
                  <button className="btn ghost sm" style={{ marginLeft: 6, padding: '0 6px' }} title={p.attivo ? 'Archivia il progetto' : 'Riattiva il progetto'}
                    onClick={() => void run(supabase.from('b2c_progetti').update({ attivo: !p.attivo }).eq('id', p.id))}>{p.attivo ? 'Archivia' : 'Riattiva'}</button>
                  <button className="btn ghost sm" style={{ marginLeft: 4, padding: '0 6px' }} onClick={() => setPwDi(pwDi === p.id ? null : p.id)}>{protetti.includes(p.id) ? 'Cambia password' : 'Imposta password'}</button>
                  {protetti.includes(p.id) && <button className="btn ghost sm" style={{ marginLeft: 4, padding: '0 6px' }} onClick={() => togliPassword(p.id, p.nome)}>Togli password</button>}</span>
              ))}
              <form className="row" onSubmit={e => addProgetto(e, a.id)}><input name="nome" placeholder="Nuovo progetto" required aria-label={`Nuovo progetto per ${a.nome}`} /><button className="btn ghost sm">Aggiungi</button></form>
            </div>
            {progetti.filter(p => p.azienda_id === a.id && p.id === pwDi).map(p => (
              <form key={p.id} className="row" style={{ marginTop: 8 }} onSubmit={e => void salvaPassword(e, p.id)} data-testid="progetto-pw-form">
                <b>Password del progetto {p.nome}</b>
                <input name="password" type="password" required minLength={10} autoComplete="new-password" placeholder="Almeno 10 caratteri" aria-label={`Nuova password del progetto ${p.nome}`} />
                <button className="btn sm">Salva</button><button type="button" className="btn ghost sm" onClick={() => setPwDi(null)}>Annulla</button>
                <span className="small muted">Viene chiesta, oltre all'accesso personale, a chiunque entri nel progetto. Va comunicata a voce o su un canale separato.</span>
              </form>
            ))}
            <table style={{ marginTop: 10 }} data-testid="membri">
              <thead><tr><th>Utente</th><th>Ruolo nell'azienda</th><th>Operatore collegato</th></tr></thead>
              <tbody>
                {users.map(u => {
                  const m = membri.find(x => x.azienda_id === a.id && x.user_id === u.id)
                  return (
                    <tr key={u.id}>
                      <td><b>{u.full_name || u.email}</b> <span className="small muted">· {u.email} · {GENERALE[u.role] ?? u.role}</span></td>
                      <td><select value={m?.ruolo ?? ''} aria-label={`Ruolo di ${u.email} in ${a.nome}`} onChange={e => void setRuolo(a.id, u.id, e.target.value)}>
                        <option value="">Nessun accesso</option>{RUOLI_B2C.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
                      <td>{m ? <select value={m.operatore_id ?? ''} aria-label={`Operatore di ${u.email}`} onChange={e => void setOperatore(a.id, u.id, e.target.value)}>
                        <option value="">Nessuno</option>{ops.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}</select> : null}
                        {m?.ruolo === 'operatore' && !m.operatore_id && <span className="badge late" style={{ marginLeft: 6 }}>Obbligatorio: da collegare</span>}</td>
                    </tr>
                  )
                })}
                {!users.length && <tr><td colSpan={3} className="empty">Nessun utente oltre agli amministratori. Invitane uno qui sotto.</td></tr>}
              </tbody>
            </table>
            <form className="row" style={{ marginTop: 10 }} onSubmit={e => void invita(e, a.id)}>
              <input name="nome" required maxLength={120} placeholder="Nome e cognome" aria-label={`Nome del nuovo utente di ${a.nome}`} />
              <input name="email" type="email" required placeholder="Email" aria-label={`Email del nuovo utente di ${a.nome}`} />
              <select name="ruolo" aria-label="Ruolo del nuovo utente" defaultValue="operatore">{RUOLI_B2C.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              <button className="btn ghost" disabled={busy}>Invita utente</button>
            </form>
          </div>
        )
      })}
      <form className="row" style={{ marginTop: 12 }} onSubmit={addAzienda}><input name="nome" placeholder="Nome della nuova azienda" required aria-label="Nome della nuova azienda" /><button className="btn">Aggiungi azienda</button></form>
      <p className="small muted" style={{ margin: '10px 0 0' }}>L'operatore collegato indica con quale nome l'utente compare in lead, chiamate e agenda: serve per mostrare all'operatore i suoi lead.</p>
    </div>
  )
}
