import { useMemo, useState } from 'react'
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { todayISO } from './lib/format'
import { useRuolo } from './lib/b2c'
import { useStore } from './lib/store'
import { supabase } from './lib/supabase'
import ContestoMenu from './components/ContestoMenu'
import PasswordForm from './components/PasswordForm'
import Agenda from './pages/Agenda'
import Analytics from './pages/Analytics'
import Automazioni from './pages/Automazioni'
import B2CAutomatismi from './pages/B2CAutomatismi'
import B2CAgendaInterventi from './pages/B2CAgendaInterventi'
import B2CCalendario from './pages/B2CCalendario'
import B2CChat from './pages/B2CChat'
import { B2CMedici, B2CProdotti, B2CTemplate } from './pages/B2CCataloghi'
import B2CChiamate from './pages/B2CChiamate'
import B2CHome from './pages/B2CHome'
import B2COperatori from './pages/B2COperatori'
import B2CPipelineSquadre from './pages/B2CPipelineSquadre'
import B2CTempi from './pages/B2CTempi'
import B2CContatti from './pages/B2CContatti'
import B2CEconomia from './pages/B2CEconomia'
import B2CEconomiaInterventi from './pages/B2CEconomiaInterventi'
import B2CInterventi from './pages/B2CInterventi'
import B2CObiettivi from './pages/B2CObiettivi'
import Firma from './pages/Firma'
import B2CCampagna from './pages/B2CCampagna'
import B2CCampagne from './pages/B2CCampagne'
import B2CPreventivi from './pages/B2CPreventivi'
import B2CPreventiviImpostazioni from './pages/B2CPreventiviImpostazioni'
import B2CPreventivoForm from './pages/B2CPreventivoForm'
import B2CProfit from './pages/B2CProfit'
import B2CSquadre from './pages/B2CSquadre'
import B2CPagamenti from './pages/B2CPagamenti'
import B2CStats from './pages/B2CStats'
import B2CVinti from './pages/B2CVinti'
import ContestoPage, { type Contesto } from './pages/Contesto'
import Dashboard from './pages/Dashboard'
import Impostazioni from './pages/Impostazioni'
import Lead from './pages/Lead'
import Login from './pages/Login'
import Pipeline from './pages/Pipeline'
import Scheda from './pages/Scheda'
import Strutture from './pages/Strutture'

const CTX_KEY = 'crm_ctx'
function isContesto(v: unknown): v is Contesto {
  return typeof v === 'object' && v !== null && 'mode' in v && (v.mode === 'b2b' || v.mode === 'b2c') && 'azienda' in v && typeof v.azienda === 'string' && 'progetto' in v && typeof v.progetto === 'string' && 'label' in v && typeof v.label === 'string'
}
function readCtx(): Contesto | null {
  try { const v: unknown = JSON.parse(sessionStorage.getItem(CTX_KEY) ?? 'null'); return isContesto(v) ? v : null } catch { return null }
}

export default function App() {
  const navigate = useNavigate()
  // Il contesto vale per la sessione del browser: a ogni nuovo ingresso viene chiesto di nuovo.
  const [ctx, setCtx] = useState<Contesto | null>(readCtx)
  const choose = (c: Contesto) => {
    sessionStorage.setItem(CTX_KEY, JSON.stringify(c))
    if (c.mode === 'b2c') localStorage.setItem('b2c_sel', JSON.stringify({ azienda: c.azienda, progetto: c.progetto }))
    setCtx(c); void navigate(c.mode === 'b2c' ? '/home' : '/')
  }
  const signOut = () => { sessionStorage.removeItem(CTX_KEY); setCtx(null); void supabase.auth.signOut() }
  const { session, profile, booting, error, tasks, reload, recovery, endRecovery } = useStore()
  const ruolo = useRuolo()
  const firmaToken = /^\/firma\/([A-Za-z0-9_-]{40,50})$/.exec(useLocation().pathname)?.[1]
  const myOverdue = useMemo(() => {
    const today = todayISO()
    return tasks.filter(t => !t.done_at && t.due_date <= today && t.assignee_id === profile?.id).length
  }, [tasks, profile])

  // pagina pubblica di firma: si apre dal link personale del paziente, senza account
  if (firmaToken) return <Firma token={firmaToken} />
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
        <ContestoMenu ctx={ctx} onChoose={choose} />
        {b2c ? (
          <>
            <NavLink to="/home">Home</NavLink>
            <div className="navsec">Operatività</div>
            <NavLink to="/chat">Chat</NavLink>
            <NavLink to="/lead">Lead</NavLink>
            <NavLink to="/chiamate">Chiamate</NavLink>
            <NavLink to="/calendario">Calendario</NavLink>
            <NavLink to="/agenda-interventi">Agenda interventi</NavLink>
            <NavLink to="/interventi">Interventi</NavLink>
            <NavLink to="/preventivi">Preventivi</NavLink>
            <NavLink to="/obiettivi">Obiettivi</NavLink>
            <NavLink to="/profit">Profit</NavLink>
            <div className="navsec">Anagrafiche</div>
            <NavLink to="/contatti">Contatti</NavLink>
            {ruolo.analisi && (
              <>
                <div className="navsec">Analisi</div>
                <NavLink to="/vinti">Vinti</NavLink>
                <NavLink to="/pagamenti">Pagamenti</NavLink>
                <NavLink to="/pipeline-squadre">Pipeline squadre</NavLink>
                <NavLink to="/stats">Stats</NavLink>
                <NavLink to="/tempi">Tempi conversione</NavLink>
                <NavLink to="/operatori">Operatori</NavLink>
                <NavLink to="/squadre">Squadre</NavLink>
                {ruolo.finanza && <NavLink to="/economia">Economia</NavLink>}
                {ruolo.finanza && <NavLink to="/economia-interventi">Economia interventi</NavLink>}
              </>
            )}
            <div className="navsec">Sistema</div>
            {ruolo.gestisce && <NavLink to="/campagne">Campagne Meta</NavLink>}
            {ruolo.gestisce && <NavLink to="/automatismi">Automatismi</NavLink>}
            <NavLink to="/template">Template</NavLink>
            <NavLink to="/prodotti">Prodotti</NavLink>
            <NavLink to="/medici">Medici</NavLink>
          </>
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
        {!b2c && <div className="navsec">Sistema</div>}
        <NavLink to="/impostazioni">Impostazioni</NavLink>
        <div className="foot">
          <b>{profile.full_name || profile.email}</b>
          <span data-testid="ruolo">{b2c ? ruolo.nome : profile.role === 'admin' ? 'Amministratore' : profile.role === 'member' ? 'Operativo' : 'Sola lettura'}</span>
          <div><button onClick={signOut}>Esci</button></div>
        </div>
      </nav>
      <main className="main">
        {error && <div className="banner">Errore: {error}</div>}
        {b2c ? (
          <Routes>
            <Route path="/home" element={<B2CHome />} />
            <Route path="/chat" element={<B2CChat />} />
            <Route path="/obiettivi" element={<B2CObiettivi />} />
            {ruolo.gestisce && <Route path="/campagne" element={<B2CCampagne />} />}
            {ruolo.gestisce && <Route path="/campagne/:id" element={<B2CCampagna />} />}
            <Route path="/preventivi" element={<B2CPreventivi />} />
            <Route path="/preventivi/nuovo" element={<B2CPreventivoForm />} />
            {ruolo.gestisce && <Route path="/preventivi/impostazioni" element={<B2CPreventiviImpostazioni />} />}
            <Route path="/preventivi/:id" element={<B2CPreventivoForm />} />
            <Route path="/profit" element={<B2CProfit />} />
            {ruolo.analisi && <Route path="/squadre" element={<B2CSquadre />} />}
            {ruolo.finanza && <Route path="/economia" element={<B2CEconomia />} />}
            {ruolo.gestisce && <Route path="/automatismi" element={<B2CAutomatismi />} />}
            {ruolo.analisi && <Route path="/pipeline-squadre" element={<B2CPipelineSquadre />} />}
            {ruolo.analisi && <Route path="/tempi" element={<B2CTempi />} />}
            {ruolo.analisi && <Route path="/operatori" element={<B2COperatori />} />}
            <Route path="/lead" element={<Lead key={`${ctx.azienda}|${ctx.progetto}`} />} />
            <Route path="/chiamate" element={<B2CChiamate />} />
            <Route path="/contatti" element={<B2CContatti />} />
            {ruolo.analisi && <Route path="/vinti" element={<B2CVinti />} />}
            {ruolo.analisi && <Route path="/stats" element={<B2CStats />} />}
            <Route path="/calendario" element={<B2CCalendario />} />
            <Route path="/agenda-interventi" element={<B2CAgendaInterventi />} />
            <Route path="/interventi" element={<B2CInterventi />} />
            {ruolo.finanza && <Route path="/economia-interventi" element={<B2CEconomiaInterventi />} />}
            {ruolo.analisi && <Route path="/pagamenti" element={<B2CPagamenti />} />}
            <Route path="/template" element={<B2CTemplate />} />
            <Route path="/prodotti" element={<B2CProdotti />} />
            <Route path="/medici" element={<B2CMedici />} />
            <Route path="/impostazioni" element={<Impostazioni />} />
            <Route path="*" element={<Navigate to="/home" replace />} />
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
