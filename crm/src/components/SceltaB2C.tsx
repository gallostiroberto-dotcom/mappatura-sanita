import { useEffect, useState, type FormEvent } from 'react'
import { formStrings } from '../lib/forms'
import { useStore } from '../lib/store'
import { supabase } from '../lib/supabase'
import type { Azienda, Progetto } from '../lib/types'
import type { Contesto } from '../pages/Contesto'

const CHIAVE = 'crm_progetti_aperti'
/** Progetti sbloccati con la loro password in questa sessione del browser: alla chiusura della scheda si richiede di nuovo. */
function aperti(): string[] {
  try { const v: unknown = JSON.parse(sessionStorage.getItem(CHIAVE) ?? '[]'); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [] } catch { return [] }
}

/** Elenco di aziende e progetti B2C tra cui scegliere. Un progetto protetto chiede la propria password, verificata dal database. */
export default function SceltaB2C({ onChoose }: { onChoose: (c: Contesto) => void }) {
  const { isAdmin } = useStore()
  const [aziende, setAziende] = useState<Azienda[]>([])
  const [progetti, setProgetti] = useState<Progetto[]>([])
  const [protetti, setProtetti] = useState<string[]>([])
  const [sbloccati, setSbloccati] = useState<string[]>(aperti)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [chiede, setChiede] = useState<Contesto | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void Promise.all([supabase.from('b2c_aziende').select('id,nome').order('nome'), supabase.from('b2c_progetti').select('id,azienda_id,nome,attivo').eq('attivo', true).order('nome'), supabase.rpc('b2c_progetti_protetti')])
      .then(([a, p, x]) => {
        const e = a.error ?? p.error ?? x.error; if (e) setErr(e.message)
        const ids: unknown = x.data
        setAziende(a.data ?? []); setProgetti(p.data ?? []); setProtetti(Array.isArray(ids) ? ids.filter((v): v is string => typeof v === 'string') : []); setLoading(false)
      })
  }, [])

  const chiuso = (id: string) => protetti.includes(id) && !sbloccati.includes(id)
  const scegli = (c: Contesto) => { if (c.progetto && chiuso(c.progetto)) { setErr(null); setChiede(c) } else onChoose(c) }
  async function sblocca(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (!chiede) return
    setBusy(true); setErr(null)
    const { data, error } = await supabase.rpc('b2c_progetto_sblocca', { p_progetto: chiede.progetto, p_password: formStrings(e.currentTarget)['password'] ?? '' })
    setBusy(false)
    if (error) { setErr(error.message); return }
    if (data !== true) { setErr('Password del progetto non corretta.'); return }
    const nuovi = [...sbloccati, chiede.progetto]
    sessionStorage.setItem(CHIAVE, JSON.stringify(nuovi)); setSbloccati(nuovi); setChiede(null); onChoose(chiede)
  }

  if (chiede) {
    return (
      <form className="scelta-pw" onSubmit={e => void sblocca(e)} data-testid="progetto-password">
        <b>{chiede.label}</b>
        <span className="small muted">Questo progetto è protetto: inserire la password del progetto.</span>
        {err && <div className="banner">{err}</div>}
        <input name="password" type="password" required autoFocus autoComplete="off" aria-label="Password del progetto" placeholder="Password del progetto" />
        <div className="row"><button className="btn" disabled={busy}>Entra</button><button type="button" className="btn ghost" onClick={() => { setChiede(null); setErr(null) }}>Indietro</button></div>
      </form>
    )
  }
  const tuttiAperti = (ps: Progetto[]) => ps.every(p => !chiuso(p.id))
  return (
    <>
      {err && <div className="banner">{err}</div>}
      {loading && <div className="muted">Caricamento…</div>}
      {!loading && !aziende.length && <div className="banner info">Nessuna azienda B2C disponibile per questo account.{isAdmin ? ' Crearne una in Impostazioni → Aziende e progetti B2C.' : ' Chiedere a un amministratore l\'assegnazione.'}</div>}
      {aziende.map(a => {
        const ps = progetti.filter(p => p.azienda_id === a.id)
        return (
          <div key={a.id} data-azienda={a.nome}>
            <h3 style={{ margin: '0 0 6px' }}>{a.nome}</h3>
            <div className="row">
              {ps.map(p => <button key={p.id} className="btn" onClick={() => scegli({ mode: 'b2c', azienda: a.id, progetto: p.id, label: ps.length === 1 && p.nome === a.nome ? a.nome : `${a.nome} · ${p.nome}` })}>{p.nome}{chiuso(p.id) ? ' · password' : ''}</button>)}
              {ps.length > 1 && tuttiAperti(ps) && <button className="btn ghost" onClick={() => onChoose({ mode: 'b2c', azienda: a.id, progetto: '', label: `${a.nome} · tutti i progetti` })}>Tutti i progetti</button>}
              {!ps.length && <span className="muted small">Nessun progetto attivo</span>}
            </div>
          </div>
        )
      })}
      {aziende.length > 1 && tuttiAperti(progetti) && <div className="row"><button className="btn ghost" onClick={() => onChoose({ mode: 'b2c', azienda: '', progetto: '', label: 'B2C · tutte le aziende' })}>Tutte le aziende</button></div>}
      {isAdmin && !aziende.length && !loading && <div className="row"><button className="btn" onClick={() => onChoose({ mode: 'b2c', azienda: '', progetto: '', label: 'B2C' })}>Entra e configura</button></div>}
    </>
  )
}
