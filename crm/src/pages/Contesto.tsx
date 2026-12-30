import { useState } from 'react'
import SceltaB2C from '../components/SceltaB2C'
import { useStore } from '../lib/store'
import { supabase } from '../lib/supabase'

export interface Contesto { mode: 'b2b' | 'b2c'; azienda: string; progetto: string; label: string }

/** Scelta del contesto di lavoro all'ingresso: B2B (acquisizioni) oppure B2C, e in quest'ultimo l'azienda e il progetto. */
export default function ContestoPage({ onChoose }: { onChoose: (c: Contesto) => void }) {
  const { profile } = useStore()
  const soloB2C = profile?.role === 'b2c'
  const [step, setStep] = useState<'mode' | 'b2c'>(soloB2C ? 'b2c' : 'mode')

  return (
    <div className="login">
      <div className="card" style={{ width: 'min(640px, 94vw)' }} data-testid="contesto">
        <div><h1>{step === 'mode' ? 'In quale contesto vuoi lavorare?' : 'Scegli azienda e progetto'}</h1>
          <p className="muted" style={{ margin: '4px 0 0' }}>{profile?.full_name || profile?.email} · si può cambiare in ogni momento dal menu.</p></div>
        {step === 'mode' ? (
          <div className="grid g2">
            <button className="ctx" onClick={() => onChoose({ mode: 'b2b', azienda: '', progetto: '', label: 'B2B · Acquisizioni' })}>
              <b>B2B</b><span>Acquisizioni di strutture sanitarie: mappatura, pipeline M&A, agenda, automazioni e analytics.</span></button>
            <button className="ctx" onClick={() => setStep('b2c')}>
              <b>B2C</b><span>Lead dei pazienti per azienda e progetto: pipeline, chiamate, importazioni e integrazioni.</span></button>
          </div>
        ) : (
          <>
            <SceltaB2C onChoose={onChoose} />
            {!soloB2C && <div className="row"><button className="btn ghost" onClick={() => setStep('mode')}>Indietro</button></div>}
          </>
        )}
        <button type="button" className="btn ghost" onClick={() => void supabase.auth.signOut()}>Esci</button>
      </div>
    </div>
  )
}
