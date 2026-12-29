import type { ReactNode } from 'react'
import { sla, slaLabel } from '../lib/format'
import type { Deal, Stage } from '../lib/types'

export const Tier = ({ t }: { t: string | null }) => (t ? <span className={`badge t${t}`}>Tier {t}</span> : null)

export function SlaBadge({ deal, stage }: { deal: Deal; stage: Stage | undefined }) {
  const s = sla(deal, stage)
  if (!s) return null
  return <span className={`badge ${s.state}`}><i className={`dot ${s.state}`} />{slaLabel(s)}</span>
}

export const Head = ({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) => (
  <div className="head">
    <div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
    {children && <div className="row">{children}</div>}
  </div>
)

export const Kpi = ({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) => (
  <div className="kpi"><div className="l">{label}</div><div className="v">{value}</div>{sub && <div className="s">{sub}</div>}</div>
)

/** Barre orizzontali, una sola serie: il valore e' sempre scritto accanto alla barra. */
export function Bars({ data, fmt = String }: { data: { label: string; value: number; hint?: string }[]; fmt?: (v: number) => string }) {
  const max = Math.max(1, ...data.map(d => d.value))
  if (!data.length) return <div className="empty">Nessun dato disponibile.</div>
  return (
    <div className="bars" role="list">
      {data.map(d => (
        <div className="bar" key={d.label} role="listitem">
          <span className="bl" title={d.label}>{d.label}</span>
          <span className="bt">{d.value > 0 && <span className="bf" style={{ width: `${(d.value / max) * 100}%` }} />}</span>
          <span className="bv">{fmt(d.value)}</span>
          <span className="tip">{d.label}: {fmt(d.value)}{d.hint ? ` · ${d.hint}` : ''}</span>
        </div>
      ))}
    </div>
  )
}

/** Colonne verticali per serie temporali brevi (una sola serie). */
export function Columns({ data, unit }: { data: { label: string; value: number }[]; unit: string }) {
  const max = Math.max(1, ...data.map(d => d.value))
  return (
    <div>
      <div className="cols">
        {data.map(d => (
          <div className="colw" key={d.label}>
            <span className="cv">{d.value}</span>
            {d.value > 0 && <span className="cf" style={{ height: `${(d.value / max) * 100}%` }} />}
            <span className="tip">Settimana del {d.label}: {d.value} {unit}</span>
          </div>
        ))}
      </div>
      <div className="collabels">{data.map(d => <span key={d.label}>{d.label}</span>)}</div>
    </div>
  )
}
