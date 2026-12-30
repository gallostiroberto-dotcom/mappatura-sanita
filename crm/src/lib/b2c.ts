import { useCallback, useEffect, useMemo, useState } from 'react'
import { fetchAll, supabase } from './supabase'
import type { Lead, LeadCall, LeadStage } from './types'

const COLS = 'id,nome,cognome,telefono,email,sede,citta,prestazione,messaggio,source,campagna,form,stato,stage_id,owner_id,operatore,tag,next_call_at,note,consenso_privacy,consenso_marketing,first_contact_at,created_at,azienda_id,progetto_id'
export const PERIODI: [string, string][] = [['sempre', 'Sempre'], ['oggi', 'Oggi'], ['7', 'Ultimi 7 giorni'], ['30', 'Ultimi 30 giorni'], ['90', 'Ultimi 90 giorni'], ['mese', 'Questo mese']]
export const nameOf = (l: Lead) => [l.nome, l.cognome].filter(Boolean).join(' ') || l.telefono || l.email || 'Senza nome'
export const dt = (iso: string) => new Date(iso).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
export const mmss = (s: number | null) => (s == null ? '' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`)
export const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toLocaleString('it-IT', { maximumFractionDigits: 1 })}%` : 'n.d.')

export function since(periodo: string): number {
  const now = new Date()
  if (periodo === 'oggi') return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  if (periodo === 'mese') return new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  return periodo === 'sempre' ? 0 : Date.now() - Number(periodo) * 864e5
}

function readSel(): { azienda: string; progetto: string } {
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

export const euro = (v: number | null | undefined) => (v == null ? '' : v.toLocaleString('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 }))

/** Righe di una tabella B2C limitate al progetto (o all'azienda, tramite le regole di accesso) del contesto scelto. */
export function useRows<T>(table: string, cols: string, order: string, ascending = true) {
  const [rows, setRows] = useState<T[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [sel] = useState(readSel)
  useEffect(() => {
    let live = true
    fetchAll<T>((x, y) => {
      let q = supabase.from(table).select(cols)
      if (sel.progetto) q = q.eq('progetto_id', sel.progetto)
      return q.order(order, { ascending }).order('id').range(x, y)
    }).then(r => { if (live) { setRows(r); setErr(null) } }, e => { if (live) setErr(e instanceof Error ? e.message : String(e)) }).finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [table, cols, order, ascending, sel])
  return { rows, loading, err }
}
