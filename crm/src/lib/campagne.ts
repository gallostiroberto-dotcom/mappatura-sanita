import { isRec, lista, numDi, strDi, type Rec } from './preventivi'

/** Tipi e letture dell'area campagne. I contenuti li scrivono gli agenti sul server: qui si leggono e basta. */
export const STATI_CAMP: Record<string, string> = { bozza: 'Bozza', in_lavorazione: 'In lavorazione', da_approvare: 'Da approvare', approvata: 'Approvata', pubblicata: 'Pubblicata', errore: 'Errore' }
export const clsCamp = (s: string) => (s === 'approvata' || s === 'pubblicata' ? 'ok' : s === 'da_approvare' || s === 'in_lavorazione' ? 'warn' : s === 'errore' ? 'late' : '')
export const ESITI: Record<string, string> = { ok: 'Conforme', da_correggere: 'Da correggere', bloccata: 'Bloccata' }
export const clsEsito = (s: string | null) => (s === 'ok' ? 'ok' : s === 'da_correggere' ? 'warn' : s === 'bloccata' ? 'late' : '')

/** Campi del brief: chiave, etichetta, tipo, aiuto. Sono le informazioni che una persona non esperta sa dare. */
export const CAMPI_BRIEF: [string, string, 'text' | 'number' | 'area' | 'url', string][] = [
  ['prestazione', 'Prestazione o servizio da promuovere', 'text', 'Ad esempio: rinoplastica, visita senologica, check-up'],
  ['sede', 'Sede e zona da raggiungere', 'text', 'Città della sede e raggio in chilometri'],
  ['obiettivo', 'Cosa vuoi ottenere', 'text', 'Ad esempio: 40 richieste di prima visita in un mese'],
  ['budget_giorno', 'Budget al giorno in euro', 'number', ''],
  ['durata_giorni', 'Durata in giorni', 'number', ''],
  ['pubblico', 'A chi ti rivolgi', 'area', 'Età, genere, interessi, situazioni di vita. Solo maggiorenni'],
  ['punti_forza', 'Perché scegliere questa struttura', 'area', 'Fatti verificabili: équipe, tecnologie, percorso, tempi, prezzi trasparenti'],
  ['tono', 'Tono di voce', 'text', 'Ad esempio: rassicurante, diretto, istituzionale'],
  ['vincoli', 'Cosa non si deve dire o mostrare', 'area', 'Indicazioni del direttore sanitario, parole da evitare'],
  ['landing', 'Pagina di destinazione (se non usi il modulo Meta)', 'url', 'Lascia vuoto per usare il modulo contatti di Meta'],
]
export const OBBLIGATORI = ['prestazione', 'sede', 'obiettivo', 'budget_giorno', 'durata_giorni', 'pubblico']

export interface Gruppo { gruppo: string; pubblico: string; posizionamenti: string; quota: number }
export interface Domanda { testo: string; tipo: string; opzioni: string[] }
export interface Piano { sintesi: string; obiettivo: string; struttura: Gruppo[]; giornaliero: number | null; durata: number | null; totale: number | null; notaBudget: string
  moduloTitolo: string; moduloIntro: string; domande: Domanda[]; informativa: string; angoli: { nome: string; idea: string }[]; misure: string[]; aperte: string[] }
const testi = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

export function leggiPiano(v: unknown): Piano | null {
  if (!isRec(v)) return null
  const b = isRec(v['budget']) ? v['budget'] : {}, m = isRec(v['modulo']) ? v['modulo'] : {}
  return { sintesi: strDi(v, 'sintesi'), obiettivo: strDi(v, 'obiettivo_meta'),
    struttura: lista(v['struttura']).map(g => ({ gruppo: strDi(g, 'gruppo'), pubblico: strDi(g, 'pubblico'), posizionamenti: strDi(g, 'posizionamenti'), quota: numDi(g, 'quota_budget_pct') ?? 0 })),
    giornaliero: numDi(b, 'giornaliero_eur'), durata: numDi(b, 'durata_giorni'), totale: numDi(b, 'totale_eur'), notaBudget: strDi(b, 'nota'),
    moduloTitolo: strDi(m, 'titolo'), moduloIntro: strDi(m, 'introduzione'), informativa: strDi(m, 'informativa'),
    domande: lista(m['domande']).map(d => ({ testo: strDi(d, 'testo'), tipo: strDi(d, 'tipo'), opzioni: testi(d['opzioni']) })),
    angoli: lista(v['angoli']).map(a => ({ nome: strDi(a, 'nome'), idea: strDi(a, 'idea') })), misure: testi(v['misure']), aperte: testi(v['domande_aperte']) }
}
export function leggiConformita(v: unknown): { giudizio: string; generali: string[]; at: string } | null {
  return isRec(v) ? { giudizio: strDi(v, 'giudizio'), generali: testi(v['rilievi_generali']), at: strDi(v, 'at') } : null
}
export const leggiRilievi = (v: unknown): Rec[] => lista(v)
export const briefDi = (v: unknown): Record<string, string> => {
  const out: Record<string, string> = {}
  if (isRec(v)) for (const [k] of CAMPI_BRIEF) { const x = v[k]; out[k] = typeof x === 'string' ? x : typeof x === 'number' ? String(x) : '' }
  return out
}
