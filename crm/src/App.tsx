import { useMemo } from 'react'
import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { todayISO } from './lib/format'
import { useStore } from './lib/store'
import { supabase } from './lib/supabase'
import PasswordForm from './components/PasswordForm'
import Agenda from './pages/Agenda'
import Analytics from './pages/Analytics'
import Automazioni from './pages/Automazioni'
import Dashboard from './pages/Dashboard'
import Impostazioni from './pages/Impostazioni'
import Lead from './pages/Lead'
import Login from './pages/Login'
import Pipeline from './pages/Pipeline'
import Scheda from './pages/Scheda'
import Strutture from './pages/Strutture'

export default function App() {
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

  return (
    <div className="shell">
      <nav className="side">
        <div className="brand">Deal CRM</div>
        <div className="brand-sub">Sanità privata</div>
        <div className="navsec">M&A</div>
        <NavLink to="/" end>Dashboard</NavLink>
        <NavLink to="/pipeline">Pipeline</NavLink>
        <NavLink to="/strutture">Strutture</NavLink>
        <NavLink to="/agenda">Agenda e richiami{myOverdue > 0 && <span className="pill">{myOverdue}</span>}</NavLink>
        <NavLink to="/automazioni">Automazioni</NavLink>
        <NavLink to="/analytics">Analytics</NavLink>
        <div className="navsec">B2C</div>
        <NavLink to="/lead">Lead pazienti</NavLink>
        <div className="navsec">Sistema</div>
        <NavLink to="/impostazioni">Impostazioni</NavLink>
        <div className="foot">
          <b>{profile.full_name || profile.email}</b>
          {profile.role === 'admin' ? 'Amministratore' : profile.role === 'member' ? 'Operativo' : 'Sola lettura'}
          <div><button onClick={() => void supabase.auth.signOut()}>Esci</button></div>
        </div>
      </nav>
      <main className="main">
        {error && <div className="banner">Errore: {error}</div>}
        {(
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/pipeline" element={<Pipeline />} />
            <Route path="/strutture" element={<Strutture />} />
            <Route path="/strutture/:id" element={<Scheda />} />
            <Route path="/agenda" element={<Agenda />} />
            <Route path="/automazioni" element={<Automazioni />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="/lead" element={<Lead />} />
            <Route path="/impostazioni" element={<Impostazioni />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        )}
      </main>
    </div>
  )
}
