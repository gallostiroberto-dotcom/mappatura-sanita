import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { dateIT } from '../lib/format'
import { supabase, SUPABASE_URL } from '../lib/supabase'
import type { Azienda, Progetto } from '../lib/types'

interface Pagina { page_id: string; nome: string; progetto_id: string }
interface Evento { leadgen_id: string; page_id: string | null; ricevuto_at: string; stato: string; errore: string | null }
const WEBHOOK = `${SUPABASE_URL}/functions/v1/meta-leads`

/** Collegamento diretto a Meta Lead Ads: abbina ogni pagina Facebook a un progetto e mostra gli ultimi eventi ricevuti. */
export default function MetaPagine({ refresh = 0 }: { refresh?: number }) {
  const [pagine, setPagine] = useState<Pagina[]>([])
  const [eventi, setEventi] = useState<Evento[]>([])
  const [aziende, setAziende] = useState<Azienda[]>([])
  const [progetti, setProgetti] = useState<Progetto[]>([])
  const [err, setErr] = useState<string | null>(null)
  const projLabel = (id: string) => { const p = progetti.find(x => x.id === id); return p ? `${aziende.find(a => a.id === p.azienda_id)?.nome ?? ''} · ${p.nome}` : 'Progetto non trovato' }

  const load = useCallback(async () => {
    const [pg, ev, a, p] = await Promise.all([
      supabase.from('b2c_meta_pagine').select('page_id,nome,progetto_id').order('nome'),
      supabase.from('b2c_meta_eventi').select('leadgen_id,page_id,ricevuto_at,stato,errore').order('ricevuto_at', { ascending: false }).limit(8),
      supabase.from('b2c_aziende').select('id,nome').order('nome'),
      supabase.from('b2c_progetti').select('id,azienda_id,nome,attivo').order('nome'),
    ])
    const e = pg.error ?? ev.error
    if (e) setErr(e.message)
    setPagine(pg.data ?? []); setEventi(ev.data ?? []); setAziende(a.data ?? []); setProgetti(p.data ?? [])
  }, [])
  useEffect(() => { void load() }, [load, refresh])

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setErr(null)
    const el = e.currentTarget
    const d = new FormData(el)
    const page_id = String(d.get('page_id') ?? '').trim(), nome = String(d.get('nome') ?? '').trim(), progetto_id = String(d.get('progetto') ?? '')
    if (!/^\d{5,25}$/.test(page_id)) return setErr("L'ID della pagina è composto da sole cifre.")
    const { error } = await supabase.from('b2c_meta_pagine').insert({ page_id, nome, progetto_id })
    if (error) return setErr(error.code === '23505' ? 'Questa pagina è già abbinata a un progetto.' : error.message)
    el.reset(); void load()
  }
  async function remove(p: Pagina) {
    if (!window.confirm(`Scollegare la pagina "${p.nome}"? I nuovi lead di questa pagina non verranno più acquisiti.`)) return
    const { error } = await supabase.from('b2c_meta_pagine').delete().eq('page_id', p.page_id)
    if (error) setErr(error.message); else void load()
  }

  return (
    <div className="card" style={{ marginBottom: 14 }} data-testid="meta-pagine">
      <h2>Facebook e Instagram: moduli Lead Ads</h2>
      <p className="muted" style={{ marginTop: 0 }}>Collegamento diretto con Meta: ogni lead compilato sui moduli della pagina entra nel progetto abbinato, con fonte "Meta".</p>
      {err && <div className="banner">{err}</div>}
      <div className="tablewrap" style={{ marginBottom: 12 }}>
        <table>
          <thead><tr><th>Pagina</th><th>ID pagina</th><th>Progetto</th><th /></tr></thead>
          <tbody>
            {pagine.map(p => (
              <tr key={p.page_id}><td>{p.nome}</td><td className="num">{p.page_id}</td><td>{projLabel(p.progetto_id)}</td>
                <td className="right"><button className="btn sm danger" onClick={() => void remove(p)}>Scollega</button></td></tr>
            ))}
            {!pagine.length && <tr><td colSpan={4} className="empty">Nessuna pagina abbinata.</td></tr>}
          </tbody>
        </table>
      </div>
      <form className="row" onSubmit={e => void add(e)} style={{ alignItems: 'flex-end', marginBottom: 12 }}>
        <label className="f">ID pagina Facebook<input name="page_id" required inputMode="numeric" placeholder="solo cifre" /></label>
        <label className="f">Nome<input name="nome" required maxLength={80} placeholder="nome della pagina" /></label>
        <label className="f">Progetto<select name="progetto" required defaultValue="">
          <option value="" disabled>Scegli…</option>
          {progetti.map(p => <option key={p.id} value={p.id}>{projLabel(p.id)}</option>)}
        </select></label>
        <button className="btn">Abbina pagina</button>
      </form>
      <div className="small muted">Indirizzo del webhook (Callback URL) da inserire nell'app Meta:</div>
      <pre className="code">{WEBHOOK}</pre>
      <ol className="small muted" style={{ paddingLeft: 18 }}>
        <li>Su developers.facebook.com creare un'app di tipo Business nello stesso Business Manager della pagina e aggiungere il prodotto Webhooks.</li>
        <li>In Supabase, Edge Functions → Secrets, impostare META_VERIFY_TOKEN (una frase a scelta), META_APP_SECRET (chiave segreta dell'app) e META_PAGE_TOKEN (token della pagina senza scadenza, con i permessi leads_retrieval, pages_manage_ads, pages_show_list, pages_read_engagement, pages_manage_metadata).</li>
        <li>In Webhooks scegliere l'oggetto Page, inserire l'indirizzo qui sopra e lo stesso META_VERIFY_TOKEN, quindi sottoscrivere il campo leadgen.</li>
        <li>Iscrivere la pagina all'app (subscribed_apps con campo leadgen) e, in Business Manager → Integrazioni → Accesso ai lead, autorizzare l'app.</li>
        <li>Abbinare qui la pagina al progetto e provare con lo strumento di test dei Lead Ads di Meta: l'esito compare sotto.</li>
      </ol>
      <h3>Ultimi eventi ricevuti</h3>
      {eventi.length ? (
        <div className="tablewrap"><table>
          <thead><tr><th>Ricevuto</th><th>Lead Meta</th><th>Esito</th></tr></thead>
          <tbody>{eventi.map(ev => (
            <tr key={ev.leadgen_id}><td className="nowrap">{dateIT(ev.ricevuto_at)}</td><td className="num">{ev.leadgen_id}</td>
              <td>{ev.stato === 'ok' ? <span className="badge ok">Acquisito</span> : <span className="badge late">{ev.errore ?? ev.stato}</span>}</td></tr>
          ))}</tbody>
        </table></div>
      ) : <div className="muted small">Nessun evento ricevuto finora.</div>}
    </div>
  )
}
