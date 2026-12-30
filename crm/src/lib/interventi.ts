import { useEffect, useMemo, useState } from 'react'
import { readSel, useRows } from './b2c'
import { supabase } from './supabase'

export interface Rata { metodo: string; importo: number }
export interface EcoIntervento {
  preventivo: number; costo_clinica: number | null; costo_protesi: number | null; costo_chirurgo: number | null
  margine: number | null; provvigione_advisor: number | null; piano_pagamenti: Rata[]; incassato_banca: number | null
}
export interface Intervento {
  id: string; progetto_id: string; lead_id: string | null; paziente: string | null; cognome: string | null; telefono: string | null; email: string | null
  sede: string; prestazione: string; chirurghi: string[]; advisor: string | null; inizio: string; fine: string
  stato: string; pagamento: string; spostamenti: number; note: string | null; motivo_annullamento: string | null; rif_origine: string | null
  sync_stato: string | null; sync_errore: string | null
  eco: EcoIntervento | null
}
type Riga = Omit<Intervento, 'eco'> & { b2c_interventi_economia: EcoIntervento | EcoIntervento[] | null }

const COLS = 'id,progetto_id,lead_id,paziente,cognome,telefono,email,sede,prestazione,chirurghi,advisor,inizio,fine,stato,pagamento,spostamenti,note,motivo_annullamento,rif_origine,sync_stato,sync_errore,b2c_interventi_economia(preventivo,costo_clinica,costo_protesi,costo_chirurgo,margine,provvigione_advisor,piano_pagamenti,incassato_banca)'

export type Fase = 'eseguito' | 'futuro' | 'bozza' | 'annullato'
export const FASI: [Fase, string][] = [['futuro', 'Futuri'], ['eseguito', 'Eseguiti'], ['bozza', 'Bozze'], ['annullato', 'Annullati']]
export const FASE_NOME: Record<Fase, string> = { futuro: 'In programma', eseguito: 'Eseguito', bozza: 'Bozza', annullato: 'Annullato' }
export const FASE_CLASSE: Record<Fase, string> = { futuro: 'badge ok', eseguito: 'badge', bozza: 'badge warn', annullato: 'badge late' }
export const PAGAMENTI: [string, string][] = [['da_pagare', 'Da pagare'], ['parziale', 'Parziale'], ['pagato', 'Pagato']]
export const pagamentoNome = (v: string) => PAGAMENTI.find(p => p[0] === v)?.[1] ?? v
export const pagamentoClasse = (v: string) => (v === 'pagato' ? 'badge ok' : v === 'parziale' ? 'badge warn' : 'badge')

/** Un intervento confermato risulta eseguito quando il suo orario di fine è trascorso: non esiste uno stato da aggiornare a mano. */
export function faseDi(i: Pick<Intervento, 'stato' | 'fine'>, adesso: number): Fase {
  if (i.stato === 'annullato') return 'annullato'
  if (i.stato === 'bozza') return 'bozza'
  return new Date(i.fine).getTime() <= adesso ? 'eseguito' : 'futuro'
}

export const costiDiretti = (e: EcoIntervento) => (e.costo_clinica ?? 0) + (e.costo_protesi ?? 0) + (e.costo_chirurgo ?? 0)

/** Incongruenze da verificare. Il margine importato è quello dichiarato nella vecchia app: qui viene confrontato con i costi. */
export function anomalie(i: Intervento, adesso: number): string[] {
  const fase = faseDi(i, adesso), out: string[] = []
  if (fase === 'annullato') return out
  if (fase === 'eseguito' && i.pagamento !== 'pagato') out.push('Eseguito ma non saldato')
  const e = i.eco
  if (!e) return out
  if (e.margine == null) out.push('Costi non inseriti')
  else {
    const scarto = e.margine - (e.preventivo - costiDiretti(e))
    if (Math.abs(scarto) >= 1) out.push(`Il margine non quadra con i costi per ${Math.abs(scarto).toLocaleString('it-IT')} €`)
    if (e.preventivo > 0 && e.margine / e.preventivo < 0.3) out.push('Margine inferiore al 30%')
  }
  if (e.incassato_banca != null && e.incassato_banca > e.preventivo) out.push('Incassato in banca superiore al preventivo')
  return out
}

/** Ora corrente, aggiornata ogni minuto e quando si torna sulla pagina: fa da battito per rileggere i dati. */
export function useAdesso(): number {
  const [adesso, setAdesso] = useState(() => Date.now())
  useEffect(() => {
    const batti = () => { if (document.visibilityState === 'visible') setAdesso(Date.now()) }
    const t = setInterval(batti, 6e4)
    document.addEventListener('visibilitychange', batti)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', batti) }
  }, [])
  return adesso
}

/** Orario già preso da un altro advisor: senza nome del paziente. */
export interface Occupato { id: string; sede: string; chirurghi: string[]; inizio: string; fine: string }
export interface Advisor { operatore: string | null; occupati: Occupato[]; prezzi: Map<string, { preventivo: number; provvigione: number | null }> }
const NESSUNO: Advisor = { operatore: null, occupati: [], prezzi: new Map() }

/** Dati per chi non vede l'economia: il proprio nome, gli orari occupati dagli altri e i prezzi dei propri interventi. */
export function useAdvisor(attivo: boolean, battito: number): Advisor {
  const [sel] = useState(readSel)
  const [dati, setDati] = useState<Advisor>(NESSUNO)
  useEffect(() => {
    if (!attivo || !sel.progetto) return
    let live = true
    void supabase.rpc('b2c_agenda_advisor', { p_progetto: sel.progetto }).then(r => {
      if (!live || r.error) return
      const d: { operatore: string | null; occupati: Occupato[]; prezzi: { id: string; preventivo: number; provvigione: number | null }[] } = r.data
      setDati({ operatore: d.operatore, occupati: d.occupati, prezzi: new Map(d.prezzi.map(p => [p.id, p])) })
    })
    return () => { live = false }
  }, [attivo, sel, battito])
  return dati
}

/** Sovrapposizioni con altri interventi attivi: stessa sede (ogni sede ha una sola sala) o stesso chirurgo. */
export function conflitti(lista: (Occupato & { stato?: string; paziente?: string | null })[], x: Pick<Intervento, 'sede' | 'chirurghi' | 'inizio' | 'fine'> & { id?: string }): string[] {
  const da = Date.parse(x.inizio), a = Date.parse(x.fine), out: string[] = []
  for (const i of lista) {
    if (i.id === x.id || i.stato === 'annullato' || Date.parse(i.inizio) >= a || Date.parse(i.fine) <= da) continue
    const chi = i.paziente ?? 'altro intervento', medici = i.chirurghi.filter(c => x.chirurghi.includes(c))
    if (i.sede === x.sede) out.push(`sala di ${i.sede} già occupata (${chi})`)
    if (medici.length) out.push(`${medici.join(', ')} già impegnato a ${i.sede} (${chi})`)
  }
  return out
}

/** Con `battito` rilegge i dati a ogni suo cambiamento. */
export function useInterventi(battito?: number) {
  const d = useRows<Riga>('b2c_interventi', COLS, 'inizio')
  const { reload } = d
  useEffect(() => { if (battito) reload() }, [battito, reload])
  const interventi = useMemo(() => d.rows.map(({ b2c_interventi_economia: e, ...r }): Intervento => ({ ...r, eco: Array.isArray(e) ? e[0] ?? null : e })), [d.rows])
  return { interventi, loading: d.loading, err: d.err, reload }
}

export interface Elenchi { sedi: string[]; prestazioni: string[]; chirurghi: string[]; advisor: string[] }
export interface Sync { ultimo: string | null; errori: { rif: string; errore: string }[]; elenchi: Partial<Elenchi> }
/** Stato della sincronizzazione nei due sensi con SurgyPro; null se il progetto non è collegato. */
export function useSync(adesso: number): Sync | null {
  const [sel] = useState(readSel)
  const [sync, setSync] = useState<Sync | null>(null)
  useEffect(() => {
    if (!sel.progetto) return
    let live = true
    void supabase.from('b2c_sync').select('ultimo,errori,elenchi').eq('progetto_id', sel.progetto).maybeSingle().then(r => { if (live) setSync(r.data) })
    return () => { live = false }
  }, [sel, adesso])
  return sync
}

export const valoriUnici = (v: (string | null)[]) => [...new Set(v.filter((x): x is string => !!x))].toSorted((a, b) => a.localeCompare(b, 'it'))

export function raggruppa<T>(l: T[], chiave: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>()
  for (const x of l) { const k = chiave(x), g = m.get(k); if (g) g.push(x); else m.set(k, [x]) }
  return m
}
