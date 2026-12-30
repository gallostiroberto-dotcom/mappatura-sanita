import { dt } from '../lib/b2c'
import type { Intervento, Sync } from '../lib/interventi'

/** Stato della sincronizzazione con SurgyPro e modifiche che SurgyPro non ha accettato. Non mostra nulla quando il progetto non è collegato. */
export default function StatoSync({ sync, adesso, interventi, onOpen }: { sync: Sync | null; adesso: number; interventi: Intervento[]; onOpen: (id: string) => void }) {
  if (!sync) return null
  const fermo = !sync.ultimo || adesso - Date.parse(sync.ultimo) > 10 * 6e4
  const attesa = interventi.filter(i => i.sync_stato === 'in_attesa').length, rifiutate = interventi.filter(i => i.sync_stato === 'errore')
  return (
    <>
      {fermo
        ? <div className="banner warn">Sincronizzazione con SurgyPro ferma{sync.ultimo ? ` dal ${dt(sync.ultimo)}` : ''}. Le modifiche fatte qui restano in coda e partiranno alla ripresa: nel frattempo controllare la sala anche in SurgyPro.</div>
        : <p className="small muted">Sincronizzato con SurgyPro nei due sensi: ultimo scambio {sync.ultimo ? dt(sync.ultimo) : ''}.{attesa > 0 && ` ${attesa} in invio.`}</p>}
      {rifiutate.length > 0 && (
        <div className="banner">Modifiche non accettate da SurgyPro, da correggere:{rifiutate.map(i => <div key={i.id}><button className="linkbtn" onClick={() => onOpen(i.id)}>{i.paziente ?? 'Senza nome'}, {dt(i.inizio)}</button>: {i.sync_errore}</div>)}</div>
      )}
      {sync.errori.length > 0 && <div className="banner warn">{sync.errori.length} prenotazioni di SurgyPro non importate per dati non validi: {sync.errori.map(e => e.rif).join(', ')}.</div>}
    </>
  )
}
