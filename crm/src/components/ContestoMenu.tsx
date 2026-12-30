import { useState } from 'react'
import SceltaB2C from './SceltaB2C'
import { useStore } from '../lib/store'
import type { Contesto } from '../pages/Contesto'

/** Menu nella barra laterale per passare da un contesto all'altro mentre si lavora, senza uscire dall'applicazione. */
export default function ContestoMenu({ ctx, onChoose }: { ctx: Contesto; onChoose: (c: Contesto) => void }) {
  const { profile } = useStore()
  const [aperto, setAperto] = useState(false)
  const scegli = (c: Contesto) => { setAperto(false); onChoose(c) }
  return (
    <div className="ctxbox" data-testid="ctx-attuale">
      <span>Contesto</span><b>{ctx.label}</b>
      <button aria-expanded={aperto} onClick={() => setAperto(!aperto)}>{aperto ? 'Chiudi' : 'Cambia contesto'}</button>
      {aperto && (
        <div className="ctxmenu" data-testid="ctx-menu">
          {profile?.role !== 'b2c' && ctx.mode !== 'b2b' && <button className="btn ghost" onClick={() => scegli({ mode: 'b2b', azienda: '', progetto: '', label: 'B2B · Acquisizioni' })}>B2B · Acquisizioni</button>}
          <SceltaB2C onChoose={scegli} />
        </div>
      )}
    </div>
  )
}
