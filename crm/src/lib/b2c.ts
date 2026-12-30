import { useCallback, useEffect, useMemo, useState } from 'react'
import { useStore } from './store'
import { fetchAll, supabase } from './supabase'
import type { Lead, LeadCall, LeadStage } from './types'

const COLS = 'id,nome,cognome,telefono,email,sede,citta,prestazione,messaggio,source,campagna,form,stato,stage_id,owner_id,operatore,tag,next_call_at,note,consenso_privacy,consenso_marketing,first_contact_at,created_at,azienda_id,progetto_id'
export const PERIODI: [string, string][] = [['sempre', 'Sempre'], ['oggi', 'Oggi'], ['7', 'Ultimi 7 giorni'], ['30', 'Ultimi 30 giorni'], ['90', 'Ultimi 90 giorni'], ['mese', 'Questo mese']]
export const nameOf = (l: Pick<Lead, 'nome' | 'cognome' | 'telefono' | 'email'>) => [l.nome, l.cognome].filter(Boolean).join(' ') || l.telefono || l.email || 'Senza nome'
export const dt = (iso: string) => new Date(iso).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
export const mmss = (s: number | null) => (s == null ? '' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`)
export const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toLocaleString('it-IT', { maximumFractionDigits: 1 })}%` : 'n.d.')

export function since(periodo: string): number {
  const now = new Date()
  if (periodo === 'oggi') return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  if (periodo === 'mese') return new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  return periodo === 'sempre' ? 0 : Date.now() - Number(periodo) * 864e5
}

export function readSel(): { azienda: string; progetto: string } {
  try {
    const v: unknown = JSON.parse(localStorage.getItem('b2c_sel') ?? '')
    if (typeof v === 'object' && v !== null && 'azienda' in v && 'progetto' in v && typeof v.azienda === 'string' && typeof v.progetto === 'string') return { azienda: v.azienda, progetto: v.progetto }
  } catch { /* nessuna scelta salvata */ }
  return { azienda: '', progetto: '' }
}

/** Lead, chiamate e stadi del contesto B2C scelto all'ingresso (azienda e progetto). */
export function useB2C() {
  const [leads, setLeads] = useState<Lead[]>([])
  const [calls, setCalls] = useState<LeadCall[]>([])
  const [stages, setStages] = useState<LeadStage[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [sel] = useState(readSel)

  const reload = useCallback(async () => {
    try {
      const [l, c, st] = await Promise.all([
        fetchAll<Lead>((x, y) => {
          let q = supabase.from('leads').select(COLS)
          if (sel.progetto) q = q.eq('progetto_id', sel.progetto); else if (sel.azienda) q = q.eq('azienda_id', sel.azienda)
          return q.order('created_at', { ascending: false }).order('id').range(x, y)
        }),
        fetchAll<LeadCall>((x, y) => supabase.from('lead_calls').select('id,lead_id,direction,started_at,duration_sec,esito,recording_url,provider,agente,note,author_id').order('started_at', { ascending: false }).order('id').range(x, y)),
        supabase.from('b2c_stages').select('id,progetto_id,nome,ordine,colore,is_won,is_lost,is_pool').order('ordine').order('created_at'),
      ])
      if (st.error) throw new Error(st.error.message)
      setLeads(l); setCalls(c); setStages(st.data ?? []); setErr(null)
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) } finally { setLoading(false) }
  }, [sel])
  useEffect(() => { void reload() }, [reload])

  const leadById = useMemo(() => new Map(leads.map(l => [l.id, l])), [leads])
  const stageById = useMemo(() => new Map(stages.map(s => [s.id, s])), [stages])
  // le chiamate seguono l'ambito dei lead caricati
  const scopedCalls = useMemo(() => calls.filter(c => leadById.has(c.lead_id)), [calls, leadById])
  const scopedStages = useMemo(() => {
    const used = new Set(leads.map(l => l.progetto_id))
    return stages.filter(s => (sel.progetto ? s.progetto_id === sel.progetto : used.has(s.progetto_id)))
  }, [stages, leads, sel])
  return { leads, calls: scopedCalls, stages: scopedStages, leadById, stageById, loading, err, reload }
}

export const euro = (v: number | null | undefined) => (v == null ? '' : v.toLocaleString('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2, useGrouping: 'always' }))

/** Righe di una tabella B2C limitate al progetto (o all'azienda, tramite le regole di accesso) del contesto scelto. */
export function useRows<T>(table: string, cols: string, order: string, ascending = true, initialRows: T[] = []): { rows: T[]; loading: boolean; err: string | null; reload: () => void } {
  const [rows, setRows] = useState<T[]>(initialRows)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [sel] = useState(readSel)
  const [giro, setGiro] = useState(0)
  const reload = useCallback(() => setGiro(g => g + 1), [])
  useEffect(() => {
    let live = true
    fetchAll<T>((x, y) => {
      let q = supabase.from(table).select(cols)
      if (sel.progetto) q = q.eq('progetto_id', sel.progetto)
      return q.order(order, { ascending }).order('id').range(x, y)
    }).then(r => { if (live) { setRows(r); setErr(null) } }, e => { if (live) setErr(e instanceof Error ? e.message : String(e)) }).finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [table, cols, order, ascending, sel, giro])
  return { rows, loading, err, reload }
}

export const answered = (esito: string | null, dur: number | null) => (esito ? /rispost|answered|ok/i.test(esito) && !/senza|non|no_|miss|nessuna/i.test(esito) : (dur ?? 0) > 0)
export const ms = (iso: string) => new Date(iso).getTime()
export const dayKey = (iso: string) => new Date(iso).toLocaleDateString('sv-SE')
export const giorni = (v: number) => `${v.toLocaleString('it-IT', { maximumFractionDigits: 1 })} g`
export function mediana(v: number[]): number | null {
  if (!v.length) return null
  const s = v.toSorted((a, b) => a - b), m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export interface StageEvent { id: string; lead_id: string; from_nome: string | null; to_nome: string | null; at: string; causa: string }
export interface Appuntamento { id: string; lead_id: string | null; titolo: string; inizio: string; fine: string | null; stato: string; advisor: string | null; telefono: string | null }
export interface Pagamento { id: string; lead_id: string | null; paziente: string; totale: number; incassato: number; residuo: number; data_firma: string | null }
export interface Operatore { id: string; nome: string; email: string | null; alias: string[]; attivo: boolean }
export const APP_COLS = 'id,lead_id,titolo,inizio,fine,stato,advisor,telefono'
export const PAG_COLS = 'id,lead_id,paziente,totale,incassato,residuo,data_firma'

/** Storico dei passaggi di stadio: le regole di accesso lo limitano alle aziende visibili. */
export function useStageEvents(): StageEvent[] {
  const [rows, setRows] = useState<StageEvent[]>([])
  useEffect(() => {
    let live = true
    fetchAll<StageEvent>((x, y) => supabase.from('b2c_stage_events').select('id,lead_id,from_nome,to_nome,at,causa').order('at').order('id').range(x, y))
      .then(r => { if (live) setRows(r) }, () => { /* lo storico è accessorio: la pagina resta utilizzabile */ })
    return () => { live = false }
  }, [])
  return rows
}

/** Riporta a un solo nome le sigle con cui lo stesso operatore compare in lead, chiamate e agenda. */
export function useOperatori() {
  const d = useRows<Operatore>('b2c_operatori', 'id,nome,email,alias,attivo', 'nome')
  const nomeDi = useMemo(() => {
    const m = new Map<string, string>()
    for (const o of d.rows) for (const k of [o.nome, o.email, ...o.alias]) if (k) m.set(k.trim().toLowerCase(), o.nome)
    return (v: string | null | undefined) => (v?.trim() ? m.get(v.trim().toLowerCase()) ?? v.trim() : 'Non assegnato')
  }, [d.rows])
  return { operatori: d.rows, nomeDi }
}

export type RuoloB2C = 'admin' | 'manager' | 'capo' | 'operatore' | 'lettura'
export const RUOLI_B2C: [Exclude<RuoloB2C, 'admin'>, string][] = [['manager', 'Manager'], ['capo', 'Capo squadra'], ['operatore', 'Operatore'], ['lettura', 'Solo lettura']]
const RUOLO_NOME: Record<RuoloB2C, string> = { admin: 'Amministratore', manager: 'Manager', capo: 'Capo squadra', operatore: 'Operatore', lettura: 'Solo lettura' }
const isRuolo = (v: string): v is RuoloB2C => v in RUOLO_NOME
// senza un'azienda scelta vale il ruolo più restrittivo tra quelli assegnati
const PRUDENZA: RuoloB2C[] = ['operatore', 'lettura', 'capo', 'manager']

/** Ruolo dell'utente nell'azienda del contesto e ciò che gli è consentito. Le stesse regole sono applicate dal database. */
export function useRuolo() {
  const { profile } = useStore()
  const [sel] = useState(readSel)
  const [miei, setMiei] = useState<{ azienda_id: string; ruolo: string }[]>([])
  const uid = profile?.id, generale = profile?.role
  useEffect(() => {
    if (!uid || generale === 'admin') return
    let live = true
    void supabase.from('b2c_membri').select('azienda_id,ruolo').eq('user_id', uid).then(r => { if (live) setMiei(r.data ?? []) })
    return () => { live = false }
  }, [uid, generale])
  return useMemo(() => {
    let ruolo: RuoloB2C | null = null
    if (generale === 'admin') ruolo = 'admin'
    else if (generale === 'member' || generale === 'viewer' || generale === 'b2c') {
      const validi = miei.filter(m => !sel.azienda || m.azienda_id === sel.azienda).map(m => m.ruolo).filter(isRuolo)
      ruolo = generale === 'viewer' ? (validi.length ? 'lettura' : null) : PRUDENZA.find(r => validi.includes(r)) ?? null
    }
    return {
      ruolo, nome: ruolo ? RUOLO_NOME[ruolo] : 'Nessun ruolo',
      scrive: ruolo === 'admin' || ruolo === 'manager' || ruolo === 'capo' || ruolo === 'operatore',
      gestisce: ruolo === 'admin' || ruolo === 'manager',
      analisi: ruolo !== null && ruolo !== 'operatore',
      finanza: ruolo === 'admin' || ruolo === 'manager' || ruolo === 'lettura',
    }
  }, [generale, miei, sel])
}
