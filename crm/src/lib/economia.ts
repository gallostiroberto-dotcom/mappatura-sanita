import { useCallback, useEffect, useState } from 'react'
import { readSel } from './b2c'
import { supabase } from './supabase'

export interface Squadra { id: string; nome: string; colore: string; minimo: number; target: number }
export interface OpEco { id: string; nome: string; attivo: boolean; squadra_id: string | null; compenso_lead: number | null }
export interface Chiusura { id: string; data: string; intestatario: string | null; operatore_id: string | null; valore: number; note: string | null }
export interface Scaglione { soglia: number; bonus: number }
export interface Economia { fee_base: number; soglia: number; fee_oltre: number; bonus: Scaglione[]; costo_template: number; compenso_operatore: number }
export interface Punto { data: string; operatore_id: string | null }
export const ECO_DEFAULT: Economia = { fee_base: 100, soglia: 18, fee_oltre: 300, bonus: [{ soglia: 65000, bonus: 1000 }, { soglia: 100000, bonus: 3000 }], costo_template: 0.15, compenso_operatore: 130 }

const isScaglione = (v: unknown): v is Scaglione => typeof v === 'object' && v !== null && 'soglia' in v && typeof v.soglia === 'number' && 'bonus' in v && typeof v.bonus === 'number'
export const leggiBonus = (v: unknown): Scaglione[] => (Array.isArray(v) ? v.filter(isScaglione).toSorted((a, b) => a.soglia - b.soglia) : [])

/** Compenso a chiusura a scaglioni: tariffa base fino alla soglia mensile, tariffa maggiorata oltre. */
export const compensoChiusure = (n: number, e: Economia) => Math.min(n, e.soglia) * e.fee_base + Math.max(0, n - e.soglia) * e.fee_oltre
/** Premio sul fatturato firmato nel mese: vale lo scaglione più alto raggiunto, non la somma degli scaglioni. */
export const bonusFatturato = (fatturato: number, e: Economia) => e.bonus.reduce((b, s) => (fatturato >= s.soglia ? Math.max(b, s.bonus) : b), 0)
/** Compenso dell'operatore per una chiusura. Una chiusura non attribuita a un operatore non matura compenso. */
export const compensoDi = (o: OpEco | undefined, e: Economia) => (o ? o.compenso_lead ?? e.compenso_operatore : 0)

export const meseDi = (data: string) => data.slice(0, 7)
export const isoGiorno = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const meseNome = (k: string) => new Date(`${k}-15T12:00:00`).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })
export function mesiIndietro(quanti: number, da: Date): string[] {
  return Array.from({ length: quanti }, (_, i) => meseDi(isoGiorno(new Date(da.getFullYear(), da.getMonth() - i, 1))))
}

/** Squadre, operatori, chiusure e condizioni economiche del progetto scelto. Le regole di accesso decidono cosa arriva a ciascun ruolo. */
export function useEco() {
  const [sel] = useState(readSel)
  const [squadre, setSquadre] = useState<Squadra[]>([])
  const [operatori, setOperatori] = useState<OpEco[]>([])
  const [chiusure, setChiusure] = useState<Chiusura[]>([])
  const [punti, setPunti] = useState<Punto[]>([])
  const [eco, setEco] = useState<Economia>(ECO_DEFAULT)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)

  const reload = useCallback(async () => {
    const p = sel.progetto
    if (!p) { setLoading(false); return }
    const [s, o, c, e, f] = await Promise.all([
      supabase.from('b2c_squadre').select('id,nome,colore,minimo,target').eq('progetto_id', p).order('created_at'),
      supabase.from('b2c_operatori').select('id,nome,attivo,squadra_id,compenso_lead').eq('progetto_id', p).order('nome'),
      supabase.from('b2c_chiusure').select('id,data,intestatario,operatore_id,valore,note').eq('progetto_id', p).order('data', { ascending: false }).order('id').limit(2000),
      supabase.from('b2c_economia').select('fee_base,soglia,fee_oltre,bonus,costo_template,compenso_operatore').eq('progetto_id', p).maybeSingle(),
      supabase.rpc('b2c_sfida', { p }),
    ])
    const x = s.error ?? o.error ?? c.error ?? e.error ?? f.error
    setErr(x ? x.message : null)
    setSquadre(s.data ?? []); setOperatori(o.data ?? []); setChiusure(c.data ?? []); setPunti(f.data ?? [])
    if (e.data) setEco({ fee_base: Number(e.data.fee_base), soglia: Number(e.data.soglia), fee_oltre: Number(e.data.fee_oltre), bonus: leggiBonus(e.data.bonus), costo_template: Number(e.data.costo_template), compenso_operatore: Number(e.data.compenso_operatore) })
    setLoading(false)
  }, [sel])
  useEffect(() => { void reload() }, [reload])
  return { progetto: sel.progetto, squadre, operatori, chiusure, punti, eco, loading, err, reload }
}
