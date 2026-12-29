import type { Deal, Row, Stage } from './types'

const nf = new Intl.NumberFormat('it-IT', { useGrouping: 'always' } as unknown as Intl.NumberFormatOptions)

export const todayISO = () => new Date().toLocaleDateString('sv-SE')

/** Importi in euro, compatti: 71,1 M€ / 257 k€. */
export function eur(v: number | null | undefined): string {
  if (v == null) return 'n.d.'
  const a = Math.abs(v)
  if (a >= 1e6) return `${nf.format(Math.round(v / 1e5) / 10)} M€`
  if (a >= 1e3) return `${nf.format(Math.round(v / 1e3))} k€`
  return `${nf.format(Math.round(v))} €`
}
export const num = (v: number) => nf.format(v)

export function dateIT(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso)
  return d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

export function daysSince(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 864e5))
}

export type SlaState = 'ok' | 'warn' | 'late'
export interface Sla { limit: number; elapsed: number; remaining: number; state: SlaState }

/** SLA di permanenza nello stadio: in ritardo oltre il limite, in scadenza nell'ultimo quarto. */
export function sla(deal: Deal, stage: Stage | undefined): Sla | null {
  if (!stage || stage.sla_days == null || stage.kind !== 'open') return null
  const elapsed = daysSince(deal.stage_since)
  const remaining = stage.sla_days - elapsed
  const state: SlaState = remaining < 0 ? 'late' : remaining <= Math.ceil(stage.sla_days * 0.25) ? 'warn' : 'ok'
  return { limit: stage.sla_days, elapsed, remaining, state }
}

export const slaLabel = (s: Sla) =>
  s.state === 'late' ? `In ritardo di ${-s.remaining} gg` : `${s.remaining} gg allo SLA`

export const probOf = (d: Deal, st: Stage | undefined) => d.probability ?? st?.probability ?? 0

/** Metriche di valutazione del deal: multiplo EV/EBITDA ed equity value (EV - PFN). */
export function valuation(r: Pick<Row, 'ebitda'> & { deal: Deal }) {
  const ebitda = r.deal.ebitda_normalizzato ?? r.ebitda
  const ev = r.deal.ev_offerta
  const multiple = ev != null && ebitda != null && ebitda > 0 ? ev / ebitda : null
  const equity = ev != null && r.deal.pfn != null ? ev - r.deal.pfn : null
  return { ebitda, ev, multiple, equity }
}

export function csvDownload(name: string, header: string[], rows: (string | number | null | undefined)[][]) {
  const esc = (v: string | number | null | undefined) => {
    const s = v == null ? '' : String(v)
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const body = [header, ...rows].map(r => r.map(esc).join(';')).join('\r\n')
  const url = URL.createObjectURL(new Blob(['\ufeff' + body], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Lunedi' della settimana della data indicata, in formato ISO. */
export function weekStart(d: Date): string {
  const x = new Date(d); x.setHours(12, 0, 0, 0)
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7))
  return x.toLocaleDateString('sv-SE')
}
