import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import type { LeadStage } from '../lib/types'

/** Editor della pipeline di un progetto: ordine, nome, colore e significato di ogni stadio. */
export default function StageEditor({ progettoId, stages, counts, onChange, onClose }: { progettoId: string; stages: LeadStage[]; counts: Map<string, number>; onChange: () => void; onClose: () => void }) {
  const [err, setErr] = useState<string | null>(null)
  const run = async (q: PromiseLike<{ error: { message: string; code?: string } | null }>) => {
    const { error } = await q
    setErr(!error ? null : error.code === '23505' ? 'Esiste già uno stadio con questo nome.' : error.code === '23503' ? 'Lo stadio contiene dei lead: spostarli in un altro stadio prima di eliminarlo.' : error.message)
    onChange()
  }
  const upd = (s: LeadStage, p: Partial<LeadStage>) => void run(supabase.from('b2c_stages').update(p).eq('id', s.id))
  async function move(i: number, dir: -1 | 1) {
    const a = stages[i], b = stages[i + dir]; if (!a || !b) return
    await supabase.from('b2c_stages').update({ ordine: b.ordine }).eq('id', a.id)
    await run(supabase.from('b2c_stages').update({ ordine: a.ordine }).eq('id', b.id))
  }
  function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const el = e.currentTarget
    const nome = String(new FormData(el).get('nome')).trim(); if (!nome) return
    void run(supabase.from('b2c_stages').insert({ progetto_id: progettoId, nome, ordine: Math.max(0, ...stages.map(s => s.ordine)) + 1 })); el.reset()
  }
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>Stadi della pipeline</h2><button className="btn ghost sm" onClick={onClose}>Chiudi</button></div>
      <p className="muted">"Vinto" e "Perso" determinano gli indicatori di conversione; "Pool" indica lo stadio in cui i lead attendono l'assegnazione.</p>
      {err && <div className="banner">{err}</div>}
      {stages.map((s, i) => (
        <div className="stage-row" key={s.id} data-stage={s.nome}>
          <span className="row" style={{ gap: 2 }}>
            <button className="btn ghost sm" disabled={i === 0} onClick={() => void move(i, -1)} aria-label={`Sposta su ${s.nome}`}>↑</button>
            <button className="btn ghost sm" disabled={i === stages.length - 1} onClick={() => void move(i, 1)} aria-label={`Sposta giù ${s.nome}`}>↓</button>
          </span>
          <input type="color" defaultValue={s.colore} aria-label={`Colore di ${s.nome}`} onBlur={e => { if (e.target.value !== s.colore) upd(s, { colore: e.target.value }) }} />
          <input key={s.nome} defaultValue={s.nome} aria-label={`Nome dello stadio ${s.nome}`} onBlur={e => { const v = e.target.value.trim(); if (v && v !== s.nome) upd(s, { nome: v }) }} />
          <label className="row small"><input type="checkbox" checked={s.is_won} onChange={e => upd(s, { is_won: e.target.checked, ...(e.target.checked ? { is_lost: false } : {}) })} />Vinto</label>
          <label className="row small"><input type="checkbox" checked={s.is_lost} onChange={e => upd(s, { is_lost: e.target.checked, ...(e.target.checked ? { is_won: false } : {}) })} />Perso</label>
          <label className="row small"><input type="checkbox" checked={s.is_pool} onChange={e => upd(s, { is_pool: e.target.checked })} />Pool</label>
          <span className="row"><span className="small muted">{counts.get(s.id) ?? 0} lead</span>
            <button className="btn danger sm" disabled={(counts.get(s.id) ?? 0) > 0} title={(counts.get(s.id) ?? 0) > 0 ? 'Spostare prima i lead in un altro stadio' : ''}
              onClick={() => { if (window.confirm(`Eliminare lo stadio "${s.nome}"?`)) void run(supabase.from('b2c_stages').delete().eq('id', s.id)) }}>Elimina</button></span>
        </div>
      ))}
      <form className="row" style={{ marginTop: 12 }} onSubmit={add}><input name="nome" placeholder="Nuovo stadio" required aria-label="Nuovo stadio" /><button className="btn">Aggiungi stadio</button></form>
    </div>
  )
}
