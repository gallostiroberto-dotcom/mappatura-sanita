import { useMemo, useState } from 'react'
import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { todayISO } from './lib/format'
import { useStore } from './lib/store'
import { supabase } from './lib/supabase'
import PasswordForm from './components/PasswordForm'
import Agenda from './pages/Agenda'
import Analytics from './pages/Analytics'
import Automazioni from './pages/Automazioni'
import ContestoPage, { type Contesto } from './pages/Contesto'
import Dashboard from './pages/Dashboard'
import Impostazioni from './pages/Impostazioni'
import Lead from './pages/Lead'
import Login from './pages/Login'
import Pipeline from './pages/Pipeline'
import Scheda from './pages/Scheda'
import Strutture from './pages/Strutture'

const CTX_KEY = 'crm_ctx'
function readCtx(): Contesto | null {
  try { const v = JSON.parse(sessionStorage.getItem(CTX_KEY) ?? 'null') as Contesto | null; return v && (v.mode === 'b2b' || v.mode === 'b2c') ? v : null } catch { return null }
}

export default function App() {
  const navigate = useNavigate()
  // Il contesto vale per la sessione del browser: a ogni nuovo ingresso viene chiesto di nuovo.
  const [ctx, setCtx] = useState<Contesto | null>(readCtx)
  const choose = (c: Contesto) => {
    sessionStorage.setItem(CTX_KEY, JSON.stringify(c))
    if (c.mode === 'b2c') localStorage.setItem('b2c_sel', JSON.stringify({ azienda: c.azienda, progetto: c.progetto }))
    setCtx(c); navigate(c.mode === 'b2c' ? '/lead' : '/')
  }
  const leave = () => { sessionStorage.removeItem(CTX_KEY); setCtx(null) }
  const signOut = () => { sessionStorage.removeItem(CTX_KEY); setCtx(null); void supabase.auth.signOut() }
  const { session, profile, booting, error, tasks, reload, recovery, endRecovery } = useStore()
  const myOverdue = useMemo(() => {
    const today = todayISO()
    return tasks.filter(t => !t.done_at && t.due_date <= today && t.assignee_id === profile?.id).length
  }, [tasks, profile])

  if (!session) return booting ? <div className="spinner">Caricamento…</div> : <Login />
  if (recovery) {
    return (
      <div className="login"><div className="card">
        <div><h1>Imposta una nuova password</h1><p className="muted" style={{ margin: '4px 0 0' }}>Account {session.user.email}</p></div>
        <PasswordForm onDone={endRecovery} label="Salva e accedi" />
      </div></div>
    )
  }
  if (booting && !profile) return <div className="spinner">Caricamento dei dati…</div>

  if (!profile || profile.role === 'pending') {
    return (
      <div className="login"><div className="card">
        <h1>Accesso in attesa di approvazione</h1>
        <p className="muted">L'account {session.user.email} è stato creato. Un amministratore deve abilitarlo prima che sia possibile consultare i dati.</p>
        {error && <div className="banner">{error}</div>}
        <div className="row"><button className="btn" onClick={() => void reload()}>Verifica di nuovo</button>
          <button className="btn ghost" onClick={() => void supabase.auth.signOut()}>Esci</button></div>
      </div></div>
    )
  }

  if (!ctx) return <ContestoPage onChoose={choose} />
  const b2c = ctx.mode === 'b2c'

  return (
    <div className={b2c ? 'shell b2c' : 'shell'}>
      <nav className="side">
        <div className="brand">Deal CRM</div>
        <div className="brand-sub">Sanità privata</div>
        <div className="ctxbox" data-testid="ctx-attuale"><span>Contesto</span><b>{ctx.label}</b><button onClick={leave}>Cambia contesto</button></div>
        {b2c ? (
          <NavLink to="/lead">Lead pazienti</NavLink>
        ) : (
          <>
            <NavLink to="/" end>Dashboard</NavLink>
            <NavLink to="/pipeline">Pipeline</NavLink>
            <NavLink to="/strutture">Strutture</NavLink>
            <NavLink to="/agenda">Agenda e richiami{myOverdue > 0 && <span className="pill">{myOverdue}</span>}</NavLink>
            <NavLink to="/automazioni">Automazioni</NavLink>
            <NavLink to="/analytics">Analytics</NavLink>
          </>
        )}
        <div className="navsec">Sistema</div>
        <NavLink to="/impostazioni">Impostazioni</NavLink>
        <div className="foot">
          <b>{profile.full_name || profile.email}</b>
          {profile.role === 'admin' ? 'Amministratore' : profile.role === 'member' ? 'Operativo' : 'Sola lettura'}
          <div><button onClick={signOut}>Esci</button></div>
        </div>
      </nav>
      <main className="main">
        {error && <div className="banner">Errore: {error}</div>}
        {b2c ? (
          <Routes>
            <Route path="/lead" element={<Lead key={`${ctx.azienda}|${ctx.progetto}`} />} />
            <Route path="/impostazioni" element={<Impostazioni />} />
            <Route path="*" element={<Navigate to="/lead" replace />} />
          </Routes>
        ) : (
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/pipeline" element={<Pipeline />} />
            <Route path="/strutture" element={<Strutture />} />
            <Route path="/strutture/:id" element={<Scheda />} />
            <Route path="/agenda" element={<Agenda />} />
            <Route path="/automazioni" element={<Automazioni />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="/impostazioni" element={<Impostazioni />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        )}
      </main>
    </div>
  )
}
