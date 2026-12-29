import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useStore } from '../lib/store'
import { supabase } from '../lib/supabase'
import type { Azienda, Progetto } from '../lib/types'

/** Aziende e progetti del B2C, con gli utenti che possono vedere i lead di ciascuna azienda. */
export default function AziendeB2C({ onChange }: { onChange?: () => void }) {
  const { profiles } = useStore()
  const [aziende, setAziende] = useState<Azienda[]>([])
  const [progetti, setProgetti] = useState<Progetto[]>([])
  const [membri, setMembri] = useState<{ azienda_id: string; user_id: string }[]>([])
  const [err, setErr] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [a, p, m] = await Promise.all([
      supabase.from('b2c_aziende').select('id,nome').order('nome'),
      supabase.from('b2c_progetti').select('id,azienda_id,nome,attivo').order('nome'),
      supabase.from('b2c_membri').select('azienda_id,user_id'),
    ])
    const e = a.error ?? p.error ?? m.error
    if (e) return setErr(e.message)
    setAziende(a.data as Azienda[]); setProgetti(p.data as Progetto[]); setMembri(m.data ?? [])
  }, [])
  useEffect(() => { void load() }, [load])

  const run = async (q: PromiseLike<{ error: { message: string; code?: string } | null }>) => {
    const { error } = await q
    setErr(!error ? null : error.code === '23505' ? 'Esiste già un elemento con questo nome.' : error.code === '23503' ? 'Impossibile eliminare: sono presenti lead collegati.' : error.message)
    await load(); onChange?.()
  }
  function addAzienda(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const el = e.currentTarget
    const nome = String(new FormData(el).get('nome')).trim(); if (!nome) return
    void run(supabase.from('b2c_aziende').insert({ nome })); el.reset()
  }
  function addProgetto(e: FormEvent<HTMLFormElement>, azienda_id: string) {
    e.preventDefault(); const el = e.currentTarget
    const nome = String(new FormData(el).get('nome')).trim(); if (!nome) return
    void run(supabase.from('b2c_progetti').insert({ azienda_id, nome })); el.reset()
  }
  const toggleMembro = (azienda_id: string, user_id: string, on: boolean) => {
    // aggiornamento immediato della casella; in caso di errore il ricaricamento ripristina lo stato reale
    setMembri(ms => (on ? [...ms, { azienda_id, user_id }] : ms.filter(m => !(m.azienda_id === azienda_id && m.user_id === user_id))))
    void run(on ? supabase.from('b2c_membri').insert({ azienda_id, user_id }) : supabase.from('b2c_membri').delete().eq('azienda_id', azienda_id).eq('user_id', user_id))
  }

  const users = profiles.filter(p => p.role === 'member' || p.role === 'viewer')

  return (
    <div className="card" style={{ marginBottom: 20 }}>
      <h2>Aziende e progetti B2C</h2>
      <p className="muted" style={{ marginTop: -6 }}>Ogni lead appartiene a un progetto di un'azienda. Gli amministratori vedono tutte le aziende; gli altri utenti solo quelle a cui sono assegnati.</p>
      {err && <div className="banner">{err}</div>}
      {aziende.map(a => (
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
                  onClick={() => void run(supabase.from('b2c_progetti').update({ attivo: !p.attivo }).eq('id', p.id))}>{p.attivo ? 'Archivia' : 'Riattiva'}</button></span>
            ))}
            <form className="row" onSubmit={e => addProgetto(e, a.id)}><input name="nome" placeholder="Nuovo progetto" required aria-label={`Nuovo progetto per ${a.nome}`} /><button className="btn ghost sm">Aggiungi</button></form>
          </div>
          <div className="row" style={{ marginTop: 8 }}>
            <span className="muted small">Utenti abilitati:</span>
            {users.map(u => (
              <label key={u.id} className="row small"><input type="checkbox" checked={membri.some(m => m.azienda_id === a.id && m.user_id === u.id)} onChange={e => toggleMembro(a.id, u.id, e.target.checked)} />{u.full_name || u.email}</label>
            ))}
            {!users.length && <span className="muted small">nessun utente operativo o in sola lettura registrato</span>}
          </div>
        </div>
      ))}
      <form className="row" style={{ marginTop: 12 }} onSubmit={addAzienda}><input name="nome" placeholder="Nome della nuova azienda" required aria-label="Nome della nuova azienda" /><button className="btn">Aggiungi azienda</button></form>
    </div>
  )
}
