import { useState, type FormEvent } from 'react'
import { appUrl, authLinkError, MIN_PASSWORD, supabase } from '../lib/supabase'

type Mode = 'in' | 'up' | 'reset'

export default function Login() {
  const [mode, setMode] = useState<Mode>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [msg, setMsg] = useState<{ err: boolean; text: string } | null>(authLinkError ? { err: true, text: authLinkError } : null)
  const [busy, setBusy] = useState(false)
  const go = (m: Mode) => { setMode(m); setMsg(null) }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setMsg(null)
    if (mode === 'in') {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) setMsg({ err: true, text: error.message === 'Invalid login credentials' ? 'Credenziali non valide.' : error.message === 'Email not confirmed' ? 'Indirizzo email non ancora confermato: usare il link ricevuto via email.' : error.message })
    } else if (mode === 'up') {
      const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: name.trim() }, emailRedirectTo: appUrl() } })
      if (error) setMsg({ err: true, text: error.message })
      else if (!data.session) setMsg({ err: false, text: 'Registrazione completata. Confermare l\'indirizzo tramite il link ricevuto via email, poi accedere.' })
    } else {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: appUrl() })
      // stessa risposta in ogni caso: non si rivela se l'indirizzo è registrato
      if (error && error.status === 429) setMsg({ err: true, text: 'Troppe richieste ravvicinate. Riprovare tra qualche minuto.' })
      else setMsg({ err: false, text: 'Se l\'indirizzo è registrato, è stata inviata un\'email con il link per impostare una nuova password.' })
    }
    setBusy(false)
  }

  return (
    <div className="login">
      <form className="card" onSubmit={submit}>
        <div><h1>Deal CRM</h1><p className="muted" style={{ margin: '4px 0 0' }}>{mode === 'reset' ? 'Recupero della password' : 'Sanità privata · pipeline M&A'}</p></div>
        {mode === 'up' && <label className="f">Nome e cognome<input value={name} onChange={e => setName(e.target.value)} required autoComplete="name" /></label>}
        <label className="f">Email<input type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" /></label>
        {mode !== 'reset' && <label className="f">Password<input type="password" value={password} onChange={e => setPassword(e.target.value)} required
          minLength={mode === 'up' ? MIN_PASSWORD : undefined} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} /></label>}
        {msg && <div className={`banner ${msg.err ? '' : 'info'}`} style={{ margin: 0 }} role="status">{msg.text}</div>}
        <button className="btn" disabled={busy}>{mode === 'in' ? 'Accedi' : mode === 'up' ? 'Crea account' : 'Invia il link di recupero'}</button>
        {mode === 'in' && <button type="button" className="btn ghost" onClick={() => go('reset')}>Password dimenticata?</button>}
        <button type="button" className="btn ghost" onClick={() => go(mode === 'in' ? 'up' : 'in')}>
          {mode === 'in' ? 'Primo accesso? Crea un account' : 'Torna all\'accesso'}
        </button>
        {mode === 'up' && <p className="muted small" style={{ margin: 0 }}>Password di almeno {MIN_PASSWORD} caratteri. I nuovi account vengono abilitati da un amministratore.</p>}
      </form>
    </div>
  )
}
