import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'

export default function Login() {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [msg, setMsg] = useState<{ err: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setMsg(null)
    if (mode === 'in') {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) setMsg({ err: true, text: error.message === 'Invalid login credentials' ? 'Credenziali non valide.' : error.message })
    } else {
      const { data, error } = await supabase.auth.signUp({
        email, password,
        options: { data: { full_name: name.trim() }, emailRedirectTo: window.location.origin + window.location.pathname },
      })
      if (error) setMsg({ err: true, text: error.message })
      else if (!data.session) setMsg({ err: false, text: 'Registrazione completata. Confermare l\'indirizzo tramite il link ricevuto via email, poi accedere.' })
    }
    setBusy(false)
  }

  return (
    <div className="login">
      <form className="card" onSubmit={submit}>
        <div><h1>Deal CRM</h1><p className="muted" style={{ margin: '4px 0 0' }}>Sanità privata · pipeline M&A</p></div>
        {mode === 'up' && <label className="f">Nome e cognome<input value={name} onChange={e => setName(e.target.value)} required autoComplete="name" /></label>}
        <label className="f">Email<input type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" /></label>
        <label className="f">Password<input type="password" value={password} onChange={e => setPassword(e.target.value)} required minLength={8}
          autoComplete={mode === 'in' ? 'current-password' : 'new-password'} /></label>
        {msg && <div className={`banner ${msg.err ? '' : 'info'}`} style={{ margin: 0 }}>{msg.text}</div>}
        <button className="btn" disabled={busy}>{mode === 'in' ? 'Accedi' : 'Crea account'}</button>
        <button type="button" className="btn ghost" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setMsg(null) }}>
          {mode === 'in' ? 'Primo accesso? Crea un account' : 'Ho già un account'}
        </button>
        {mode === 'up' && <p className="muted small" style={{ margin: 0 }}>Il primo account registrato diventa amministratore; i successivi vengono abilitati dall'amministratore.</p>}
      </form>
    </div>
  )
}
