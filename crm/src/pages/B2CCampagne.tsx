import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Head, Kpi } from '../components/ui'
import { readSel, useRows } from '../lib/b2c'
import { CAMPI_BRIEF, OBBLIGATORI, STATI_CAMP, briefDi, clsCamp } from '../lib/campagne'
import { dateIT, num } from '../lib/format'
import { formStrings } from '../lib/forms'
import { useStore } from '../lib/store'
import { supabase } from '../lib/supabase'

interface Camp { id: string; nome: string; stato: string; brief: unknown; created_at: string; updated_at: string }

/** Elenco delle campagne Meta del progetto e modulo del brief: il brief è l'unica cosa che la persona deve scrivere. */
export default function B2CCampagne() {
  const d = useRows<Camp>('b2c_campagne', 'id,nome,stato,brief,created_at,updated_at', 'created_at', false)
  const { profile } = useStore()
  const nav = useNavigate()
  const [sel] = useState(readSel)
  const [nuova, setNuova] = useState(false)
  const [salvo, setSalvo] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function crea(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = formStrings(e.currentTarget)
    const brief: Record<string, string | number> = {}
    for (const [k, , tipo] of CAMPI_BRIEF) { const v = (f[k] ?? '').trim(); if (v) brief[k] = tipo === 'number' ? Number(v.replace(',', '.')) : v }
    if (!sel.progetto || !profile) { setErr('Scegli un progetto dal contesto.'); return }
    setSalvo(true)
    const { data, error } = await supabase.from('b2c_campagne').insert({ progetto_id: sel.progetto, nome: (f['nome'] ?? '').trim(), brief, created_by: profile.id }).select('id').single<{ id: string }>()
    setSalvo(false)
    if (error) { setErr(error.message); return }
    void nav(`/campagne/${data.id}`)
  }

  if (!sel.progetto) return <><Head title="Campagne Meta" /><div className="card empty">Scegli un progetto dal contesto.</div></>
  const attive = d.rows.filter(r => r.stato === 'approvata' || r.stato === 'pubblicata')
  return (
    <>
      <Head title="Campagne Meta" sub="Scrivi il brief: gli agenti preparano piano, annunci e controllo di conformità. Nulla viene pubblicato senza la tua approvazione.">
        <button className="btn" onClick={() => setNuova(v => !v)}>{nuova ? 'Chiudi' : 'Nuova campagna'}</button>
      </Head>
      {d.err && <div className="banner">{d.err}</div>}
      <div className="kpis">
        <Kpi label="Campagne" value={num(d.rows.length)} sub="Nel progetto" />
        <Kpi label="Da approvare" value={num(d.rows.filter(r => r.stato === 'da_approvare').length)} sub="Controllo di conformità eseguito" />
        <Kpi label="Approvate" value={num(attive.length)} sub="Pronte per la pubblicazione" />
      </div>
      {nuova && (
        <form className="card" style={{ marginBottom: 14 }} onSubmit={e => void crea(e)} data-testid="camp-brief">
          <h2>Brief della campagna</h2>
          <p className="small muted" style={{ marginTop: 0 }}>Scrivi come parleresti a un collaboratore. Indica solo fatti veri e verificabili: gli agenti non inventano ciò che manca, lo chiedono.</p>
          {err && <div className="banner" role="alert">{err}</div>}
          <div className="form-grid">
            <label className="f">Nome della campagna<input name="nome" required minLength={3} maxLength={120} placeholder="Ad esempio: Rinoplastica Bologna gennaio" /></label>
            {CAMPI_BRIEF.filter(c => c[2] !== 'area').map(([k, l, t, aiuto]) => (
              <label className="f" key={k}>{l}<input name={k} type={t} required={OBBLIGATORI.includes(k)} min={t === 'number' ? 1 : undefined} step={t === 'number' ? 'any' : undefined} placeholder={aiuto} /></label>
            ))}
          </div>
          <div className="form-grid" style={{ marginTop: 12, alignItems: 'start' }}>
            {CAMPI_BRIEF.filter(c => c[2] === 'area').map(([k, l, , aiuto]) => (
              <label className="f" key={k}>{l}<textarea name={k} rows={4} required={OBBLIGATORI.includes(k)} maxLength={1500} placeholder={aiuto} /></label>
            ))}
          </div>
          <div className="row" style={{ marginTop: 14 }}><button className="btn" disabled={salvo}>{salvo ? 'Salvataggio…' : 'Salva e apri la campagna'}</button></div>
        </form>
      )}
      <div className="tablewrap" data-testid="campagne">
        <table>
          <thead><tr><th>Campagna</th><th>Prestazione</th><th>Sede</th><th className="right">Budget al giorno</th><th>Stato</th><th>Creata</th><th /></tr></thead>
          <tbody>
            {d.rows.map(r => { const b = briefDi(r.brief); return (
              <tr key={r.id}>
                <td><b>{r.nome}</b></td><td>{b['prestazione']}</td><td>{b['sede']}</td><td className="right num">{b['budget_giorno'] ? `${b['budget_giorno']} €` : ''}</td>
                <td><span className={`badge ${clsCamp(r.stato)}`}>{STATI_CAMP[r.stato] ?? r.stato}</span></td><td className="nowrap">{dateIT(r.created_at)}</td>
                <td className="right"><Link className="btn ghost sm" to={`/campagne/${r.id}`}>Apri</Link></td>
              </tr>
            ) })}
            {!d.loading && !d.rows.length && <tr><td colSpan={7} className="empty">Nessuna campagna: inizia da «Nuova campagna».</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  )
}
