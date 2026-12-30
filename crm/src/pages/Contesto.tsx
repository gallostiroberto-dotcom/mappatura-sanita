import { useEffect, useState } from 'react'
import { useStore } from '../lib/store'
import { supabase } from '../lib/supabase'
import type { Azienda, Progetto } from '../lib/types'

export interface Contesto { mode: 'b2b' | 'b2c'; azienda: string; progetto: string; label: string }

/** Scelta del contesto di lavoro all'ingresso: B2B (acquisizioni) oppure B2C, e in quest'ultimo l'azienda e il progetto. */
export default function ContestoPage({ onChoose }: { onChoose: (c: Contesto) => void }) {
  const { profile, isAdmin } = useStore()
  const soloB2C = profile?.role === 'b2c'
  const [step, setStep] = useState<'mode' | 'b2c'>(soloB2C ? 'b2c' : 'mode')
  const [aziende, setAziende] = useState<Azienda[]>([])
  const [progetti, setProgetti] = useState<Progetto[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    void Promise.all([supabase.from('b2c_aziende').select('id,nome').order('nome'), supabase.from('b2c_progetti').select('id,azienda_id,nome,attivo').eq('attivo', true).order('nome')])
      .then(([a, p]) => { const e = a.error ?? p.error; if (e) setErr(e.message); setAziende(a.data ?? []); setProgetti(p.data ?? []); setLoading(false) })
  }, [])

  return (
    <div className="login">
      <div className="card" style={{ width: 'min(640px, 94vw)' }} data-testid="contesto">
        <div><h1>{step === 'mode' ? 'In quale contesto vuoi lavorare?' : 'Scegli azienda e progetto'}</h1>
          <p className="muted" style={{ margin: '4px 0 0' }}>{profile?.full_name || profile?.email} · si può cambiare in ogni momento dal menu.</p></div>
        {err && <div className="banner">{err}</div>}
        {step === 'mode' ? (
          <div className="grid g2">
            <button className="ctx" onClick={() => onChoose({ mode: 'b2b', azienda: '', progetto: '', label: 'B2B · Acquisizioni' })}>
              <b>B2B</b><span>Acquisizioni di strutture sanitarie: mappatura, pipeline M&A, agenda, automazioni e analytics.</span></button>
            <button className="ctx" onClick={() => setStep('b2c')}>
              <b>B2C</b><span>Lead dei pazienti per azienda e progetto: pipeline, chiamate, importazioni e integrazioni.</span></button>
          </div>
        ) : (
          <>
            {loading && <div className="muted">Caricamento…</div>}
            {!loading && !aziende.length && <div className="banner info">Nessuna azienda B2C disponibile per questo account.{isAdmin ? ' Crearne una in Impostazioni → Aziende e progetti B2C.' : ' Chiedere a un amministratore l\'assegnazione.'}</div>}
            {aziende.map(a => {
              const ps = progetti.filter(p => p.azienda_id === a.id)
              return (
                <div key={a.id} data-azienda={a.nome}>
                  <h3 style={{ margin: '0 0 6px' }}>{a.nome}</h3>
                  <div className="row">
                    {ps.map(p => <button key={p.id} className="btn" onClick={() => onChoose({ mode: 'b2c', azienda: a.id, progetto: p.id, label: ps.length === 1 && p.nome === a.nome ? a.nome : `${a.nome} · ${p.nome}` })}>{p.nome}</button>)}
                    {ps.length > 1 && <button className="btn ghost" onClick={() => onChoose({ mode: 'b2c', azienda: a.id, progetto: '', label: `${a.nome} · tutti i progetti` })}>Tutti i progetti</button>}
                    {!ps.length && <span className="muted small">Nessun progetto attivo</span>}
                  </div>
                </div>
              )
            })}
            <div className="row">
              {!soloB2C && <button className="btn ghost" onClick={() => setStep('mode')}>Indietro</button>}
              {aziende.length > 1 && <button className="btn ghost" onClick={() => onChoose({ mode: 'b2c', azienda: '', progetto: '', label: 'B2C · tutte le aziende' })}>Tutte le aziende</button>}
              {isAdmin && !aziende.length && !loading && <button className="btn" onClick={() => onChoose({ mode: 'b2c', azienda: '', progetto: '', label: 'B2C' })}>Entra e configura</button>}
            </div>
          </>
        )}
        <button type="button" className="btn ghost" onClick={() => void supabase.auth.signOut()}>Esci</button>
      </div>
    </div>
  )
}
