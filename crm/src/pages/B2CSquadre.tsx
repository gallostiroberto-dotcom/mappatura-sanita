import { useMemo, useState, type FormEvent } from 'react'
import { Head } from '../components/ui'
import { euro, useRuolo } from '../lib/b2c'
import { isoGiorno, meseDi, useEco, type OpEco, type Squadra } from '../lib/economia'
import { num } from '../lib/format'
import { formStrings } from '../lib/forms'
import { supabase } from '../lib/supabase'

const intero = (v: string | undefined) => Math.max(0, Math.round(Number(v ?? 0)) || 0)

export default function B2CSquadre() {
  const d = useEco()
  const { gestisce } = useRuolo()
  const [err, setErr] = useState<string | null>(null)
  const [mese] = useState(() => meseDi(isoGiorno(new Date())))
  const delMese = useMemo(() => d.punti.filter(p => meseDi(p.data) === mese), [d.punti, mese])
  const opById = useMemo(() => new Map(d.operatori.map(o => [o.id, o])), [d.operatori])

  const fatto = async (q: PromiseLike<{ error: { message: string; code?: string } | null }>) => {
    const { error } = await q
    setErr(!error ? null : error.code === '23505' ? 'Esiste già un elemento con questo nome.' : error.message)
    await d.reload()
  }
  function addSquadra(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const el = e.currentTarget, f = formStrings(el)
    const nome = (f['nome'] ?? '').trim(); if (!nome) return
    void fatto(supabase.from('b2c_squadre').insert({ progetto_id: d.progetto, nome, colore: f['colore'] ?? '#0fb985', minimo: intero(f['minimo']), target: intero(f['target']) })); el.reset()
  }
  function addOperatore(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const el = e.currentTarget, f = formStrings(el)
    const nome = (f['nome'] ?? '').trim(); if (!nome) return
    void fatto(supabase.from('b2c_operatori').insert({ progetto_id: d.progetto, nome, email: (f['email'] ?? '').trim() || null, squadra_id: f['squadra'] || null })); el.reset()
  }
  const updSquadra = (s: Squadra, patch: Partial<Squadra>) => fatto(supabase.from('b2c_squadre').update(patch).eq('id', s.id))
  const updOp = (o: OpEco, patch: Partial<OpEco>) => fatto(supabase.from('b2c_operatori').update(patch).eq('id', o.id))
  const delSquadra = (s: Squadra) => { if (window.confirm(`Eliminare la squadra "${s.nome}"? Gli operatori restano, senza squadra.`)) void fatto(supabase.from('b2c_squadre').delete().eq('id', s.id)) }

  if (!d.progetto) return <><Head title="Squadre" /><div className="card empty">Scegli un progetto dal contesto.</div></>
  return (
    <>
      <Head title="Squadre" sub="Squadre del progetto con minimo e obiettivo mensile di chiusure, e operatori assegnati." />
      {(err ?? d.err) && <div className="banner">{err ?? d.err}</div>}
      <div className="grid g2" style={{ marginBottom: 14 }} data-testid="squadre">
        {d.squadre.map(s => {
          const membri = d.operatori.filter(o => o.squadra_id === s.id)
          const n = delMese.filter(p => p.operatore_id && opById.get(p.operatore_id)?.squadra_id === s.id).length
          return (
            <div className="card" key={s.id} data-squadra={s.nome}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <h2 style={{ margin: 0 }}><i className="dot" style={{ background: s.colore, marginRight: 8 }} />{s.nome}</h2>
                {gestisce && <button className="btn ghost sm" onClick={() => delSquadra(s)}>Elimina</button>}
              </div>
              <div className="prog" title={`${n} di ${s.target}`}><i style={{ width: `${s.target ? Math.min(100, (n / s.target) * 100) : 0}%`, background: s.colore }} /></div>
              <p className="small muted" style={{ margin: '6px 0 10px' }}><b>{num(n)}</b> chiusure questo mese · minimo {num(s.minimo)} · obiettivo {num(s.target)} · {num(membri.length)} operatori</p>
              {gestisce && (
                <div className="row small">
                  <label className="row">Minimo <input type="number" min={0} style={{ width: 80 }} defaultValue={s.minimo} aria-label={`Minimo di ${s.nome}`} onBlur={e => { const v = intero(e.target.value); if (v !== s.minimo) void updSquadra(s, { minimo: v }) }} /></label>
                  <label className="row">Obiettivo <input type="number" min={0} style={{ width: 80 }} defaultValue={s.target} aria-label={`Obiettivo di ${s.nome}`} onBlur={e => { const v = intero(e.target.value); if (v !== s.target) void updSquadra(s, { target: v }) }} /></label>
                  <label className="row">Colore <input type="color" defaultValue={s.colore} aria-label={`Colore di ${s.nome}`} onBlur={e => { if (e.target.value !== s.colore) void updSquadra(s, { colore: e.target.value }) }} /></label>
                </div>
              )}
            </div>
          )
        })}
        {!d.squadre.length && <div className="card empty">{d.loading ? 'Caricamento…' : 'Nessuna squadra.'}</div>}
      </div>
      {gestisce && (
        <form className="row" style={{ marginBottom: 20 }} onSubmit={addSquadra}>
          <input name="nome" required maxLength={60} placeholder="Nome della nuova squadra" />
          <input name="minimo" type="number" min={0} placeholder="Minimo" style={{ width: 100 }} aria-label="Minimo mensile" />
          <input name="target" type="number" min={0} placeholder="Obiettivo" style={{ width: 100 }} aria-label="Obiettivo mensile" />
          <input name="colore" type="color" defaultValue="#0fb985" aria-label="Colore" />
          <button className="btn">Aggiungi squadra</button>
        </form>
      )}
      <div className="card" data-testid="operatori-squadre">
        <h2>Operatori · {num(d.operatori.length)}</h2>
        <table>
          <thead><tr><th>Operatore</th><th>Squadra</th><th className="right">Compenso per chiusura</th><th>Stato</th></tr></thead>
          <tbody>
            {d.operatori.map(o => (
              <tr key={o.id}>
                <td><b>{o.nome}</b></td>
                <td>{gestisce
                  ? <select value={o.squadra_id ?? ''} aria-label={`Squadra di ${o.nome}`} onChange={e => void updOp(o, { squadra_id: e.target.value || null })}><option value="">Nessuna</option>{d.squadre.map(s => <option key={s.id} value={s.id}>{s.nome}</option>)}</select>
                  : d.squadre.find(s => s.id === o.squadra_id)?.nome ?? 'Nessuna'}</td>
                <td className="right">{gestisce
                  ? <input type="number" min={0} step="10" style={{ width: 110 }} defaultValue={o.compenso_lead ?? ''} placeholder={String(d.eco.compenso_operatore)} aria-label={`Compenso di ${o.nome}`}
                      onBlur={e => { const v = e.target.value === '' ? null : Math.max(0, Number(e.target.value) || 0); if (v !== o.compenso_lead) void updOp(o, { compenso_lead: v }) }} />
                  : euro(o.compenso_lead ?? d.eco.compenso_operatore)}</td>
                <td>{gestisce
                  ? <label className="row small"><input type="checkbox" checked={o.attivo} onChange={e => void updOp(o, { attivo: e.target.checked })} /> Attivo</label>
                  : <span className={`badge ${o.attivo ? 'ok' : ''}`}>{o.attivo ? 'Attivo' : 'Non attivo'}</span>}</td>
              </tr>
            ))}
            {!d.operatori.length && <tr><td colSpan={4} className="empty">Nessun operatore.</td></tr>}
          </tbody>
        </table>
        {gestisce && (
          <form className="row" style={{ marginTop: 12 }} onSubmit={addOperatore}>
            <input name="nome" required maxLength={80} placeholder="Nome e cognome" aria-label="Nome del nuovo operatore" />
            <input name="email" type="email" placeholder="Email (facoltativa)" aria-label="Email del nuovo operatore" />
            <select name="squadra" aria-label="Squadra del nuovo operatore" defaultValue=""><option value="">Nessuna squadra</option>{d.squadre.map(s => <option key={s.id} value={s.id}>{s.nome}</option>)}</select>
            <button className="btn ghost">Aggiungi operatore</button>
          </form>
        )}
        <p className="small muted" style={{ margin: '10px 0 0' }}>Se il compenso è vuoto vale quello predefinito del progetto ({euro(d.eco.compenso_operatore)}). Per dare l'accesso al CRM a un operatore, invitalo da Impostazioni e collegalo al suo nome.</p>
      </div>
    </>
  )
}
