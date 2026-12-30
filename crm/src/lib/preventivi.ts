import { supabase } from './supabase'

/** Tipi e letture dell'area preventivi. Prezzi e margini arrivano sempre dal database: qui non si calcola nulla. */
export type Rec = Record<string, unknown>
export const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v)
export const numDi = (o: Rec, k: string): number | null => { const v = o[k]; return typeof v === 'number' ? v : null }
export const strDi = (o: Rec | null | undefined, k: string): string => { const v = o?.[k]; return typeof v === 'string' ? v : '' }
/** Una relazione incorporata può arrivare come oggetto o come lista con un elemento. */
export const primo = (v: unknown): Rec | null => (Array.isArray(v) ? (isRec(v[0]) ? v[0] : null) : isRec(v) ? v : null)
export const lista = (v: unknown): Rec[] => (Array.isArray(v) ? v.filter(isRec) : [])

export interface Conto { listino: number; sconto: number; totale: number; ore: number; approvazione: boolean; costo_sala: number | null; costo_chirurgo: number | null; costo_protesi: number | null; costo_altro: number | null; margine: number | null; margine_pct: number | null; oltre_fascia: boolean }
export function leggiConto(v: unknown): Conto | null {
  if (!isRec(v)) return null
  const totale = numDi(v, 'totale'), listino = numDi(v, 'listino')
  if (totale == null || listino == null) return null
  return { listino, totale, sconto: numDi(v, 'sconto') ?? 0, ore: numDi(v, 'ore') ?? 0, approvazione: v['approvazione'] === true, oltre_fascia: v['oltre_fascia'] === true,
    costo_sala: numDi(v, 'costo_sala'), costo_chirurgo: numDi(v, 'costo_chirurgo'), costo_protesi: numDi(v, 'costo_protesi'), costo_altro: numDi(v, 'costo_altro'), margine: numDi(v, 'margine'), margine_pct: numDi(v, 'margine_pct') }
}

export const STATI_PREV: Record<string, string> = { bozza: 'Bozza', da_approvare: 'Da approvare', inviato: 'Inviato', firmato: 'Firmato', rifiutato: 'Rifiutato', scaduto: 'Scaduto', annullato: 'Annullato' }
export const clsStato = (s: string) => (s === 'firmato' ? 'ok' : s === 'da_approvare' || s === 'inviato' ? 'warn' : s === 'rifiutato' || s === 'scaduto' ? 'late' : '')
export const CAMPI_PAZIENTE: [string, string, string][] = [['nome', 'Nome', 'text'], ['cognome', 'Cognome', 'text'], ['cf', 'Codice fiscale', 'text'], ['nascita', 'Data di nascita', 'date'], ['luogo_nascita', 'Luogo di nascita', 'text'], ['residenza', 'Residenza (via, CAP, comune)', 'text'], ['email', 'Email', 'email'], ['telefono', 'Telefono', 'tel']]
export const pazienteCompleto = (p: Rec | null) => CAMPI_PAZIENTE.every(([k]) => strDi(p, k).trim() !== '')
export const percento = (v: number | null) => (v == null ? '' : `${v.toLocaleString('it-IT', { maximumFractionDigits: 1 })}%`)

/** Chiamata a una funzione server: in caso di rifiuto restituisce il messaggio scritto dalla funzione, non quello generico. */
export async function funzione(nome: string, body: Rec): Promise<{ ok: boolean; dati: Rec }> {
  const { data, error } = await supabase.functions.invoke<unknown>(nome, { body })
  if (!error) return { ok: true, dati: isRec(data) ? data : {} }
  const ctx: unknown = isRec(error) ? error['context'] : null
  if (ctx instanceof Response) { try { const j: unknown = await ctx.json(); if (isRec(j)) return { ok: false, dati: j } } catch { /* resta il messaggio generico */ } }
  return { ok: false, dati: { error: 'Servizio non raggiungibile: riprova tra poco.' } }
}
