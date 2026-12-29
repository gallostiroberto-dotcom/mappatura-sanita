import { useState, type FormEvent } from 'react'
import { MIN_PASSWORD, supabase } from '../lib/supabase'

/** Modulo per impostare una nuova password dell'utente che ha effettuato l'accesso. */
export default function PasswordForm({ onDone, label = 'Salva la nuova password' }: { onDone?: () => void; label?: string }) {
  const [msg, setMsg] = useState<{ err: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const el = e.currentTarget
    const d = Object.fromEntries(new FormData(el)) as Record<string, string>
    if (d.p1 !== d.p2) return setMsg({ err: true, text: 'Le due password non coincidono.' })
    setBusy(true); setMsg(null)
    const { error } = await supabase.auth.updateUser({ password: d.p1 })
    setBusy(false)
    if (error) {
      const same = /different from the old/i.test(error.message)
      return setMsg({ err: true, text: same ? 'La nuova password deve essere diversa da quella attuale.' : error.message })
    }
    el.reset()
    setMsg({ err: false, text: 'Password aggiornata.' })
    onDone?.()
  }

  return (
    <form className="grid" style={{ gap: 10 }} onSubmit={submit}>
      <label className="f">Nuova password (almeno {MIN_PASSWORD} caratteri)
        <input type="password" name="p1" required minLength={MIN_PASSWORD} autoComplete="new-password" /></label>
      <label className="f">Ripeti la nuova password
        <input type="password" name="p2" required minLength={MIN_PASSWORD} autoComplete="new-password" /></label>
      {msg && <div className={`banner ${msg.err ? '' : 'info'}`} style={{ margin: 0 }} role="status">{msg.text}</div>}
      <div><button className="btn" disabled={busy}>{label}</button></div>
    </form>
  )
}
