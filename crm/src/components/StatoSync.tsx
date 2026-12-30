import { dt } from '../lib/b2c'
import type { Sync } from '../lib/interventi'

/** Stato dell'allineamento con SurgyPro. Non mostra nulla quando il progetto non è collegato. */
export default function StatoSync({ sync, adesso }: { sync: Sync | null; adesso: number }) {
  if (!sync) return null
  const fermo = !sync.ultimo || adesso - Date.parse(sync.ultimo) > 2 * 36e5
  return (
    <>
      {fermo
        ? <div className="banner warn">Allineamento con SurgyPro fermo{sync.ultimo ? ` dal ${dt(sync.ultimo)}` : ''}: i dati potrebbero non essere aggiornati.</div>
        : <p className="small muted">Allineato con SurgyPro: ultimo controllo {sync.ultimo ? dt(sync.ultimo) : ''}. Per ora le prenotazioni si inseriscono e si modificano in SurgyPro.</p>}
      {sync.errori.length > 0 && <div className="banner warn">{sync.errori.length} prenotazioni di SurgyPro non importate per dati non validi: {sync.errori.map(e => e.rif).join(', ')}.</div>}
    </>
  )
}
