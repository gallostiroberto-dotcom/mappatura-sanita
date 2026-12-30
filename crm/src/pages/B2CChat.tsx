import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Head } from '../components/ui'
import { dt, nameOf, readSel } from '../lib/b2c'
import { formStrings } from '../lib/forms'
import { fetchAll, supabase } from '../lib/supabase'
import type { Lead } from '../lib/types'

interface Msg { id: string; lead_id: string; direzione: 'in' | 'out'; tipo: string; testo: string | null; template_nome: string | null; stato: string; errore: string | null; causa: string; created_at: string }
interface Tpl { id: string; titolo: string; stato: string | null }
type Chi = Pick<Lead, 'id' | 'nome' | 'cognome' | 'telefono' | 'email' | 'stato'>
const SPUNTE: Record<string, string> = { inviato: 'Inviato', consegnato: 'Consegnato', letto: 'Letto', errore: 'Non inviato' }

async function invokeError(error: Error): Promise<string> {
  try {
    const context: unknown = 'context' in error ? error.context : undefined
    const body: unknown = context instanceof Response ? await context.json() : undefined
    return typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string' ? body.error : error.message
  } catch { return error.message }
}

export default function B2CChat() {
  const [sel] = useState(readSel)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [leads, setLeads] = useState<Map<string, Chi>>(new Map())
  const [tpl, setTpl] = useState<Tpl[]>([])
  const [aperta, setAperta] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [now, setNow] = useState(() => Date.now())

  const load = useCallback(async () => {
    try {
      const m = await fetchAll<Msg>((x, y) => {
        let s = supabase.from('b2c_wa_messaggi').select('id,lead_id,direzione,tipo,testo,template_nome,stato,errore,causa,created_at')
        if (sel.progetto) s = s.eq('progetto_id', sel.progetto)
        return s.order('created_at').order('id').range(x, y)
      })
      const ids = [...new Set(m.map(x => x.lead_id))]
      const l = ids.length ? await supabase.from('leads').select('id,nome,cognome,telefono,email,stato').in('id', ids.slice(0, 500)) : { data: [], error: null }
      if (l.error) throw new Error(l.error.message)
      setMsgs(m); setLeads(new Map((l.data ?? []).map(x => [x.id, x]))); setNow(Date.now())
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) } finally { setLoading(false) }
  }, [sel])
  useEffect(() => {
    void load()
    const t = setInterval(() => void load(), 30000)
    return () => clearInterval(t)
  }, [load])
  useEffect(() => {
    if (!sel.progetto) return
    void supabase.from('b2c_template').select('id,titolo,stato').eq('progetto_id', sel.progetto).order('titolo').then(r => setTpl((r.data ?? []).filter(t => t.stato === 'Approvato')))
  }, [sel])

  const conv = useMemo(() => {
    const m = new Map<string, Msg[]>()
    for (const x of msgs) m.set(x.lead_id, [...(m.get(x.lead_id) ?? []), x])
    const k = q.trim().toLowerCase()
    return [...m].map(([id, list]) => ({ id, list, lead: leads.get(id), ultimo: list[list.length - 1] }))
      .filter(c => !k || (c.lead && `${nameOf(c.lead)} ${c.lead.telefono ?? ''}`.toLowerCase().includes(k)))
      .toSorted((a, b) => b.ultimo.created_at.localeCompare(a.ultimo.created_at))
  }, [msgs, leads, q])
  const cur = conv.find(c => c.id === aperta) ?? null
  const ultimoIn = cur?.list.findLast(m => m.direzione === 'in')
  const finestra = !!ultimoIn && now - new Date(ultimoIn.created_at).getTime() < 24 * 36e5

  async function invia(body: Record<string, string>) {
    setBusy(true); setErr(null)
    const { data, error } = await supabase.functions.invoke<{ ok?: boolean; error?: string }>('whatsapp', { body: { action: 'invia', lead_id: aperta, ...body } })
    let msg = data?.error ?? null
    if (error && !msg) msg = await invokeError(error)
    setErr(msg); setBusy(false); void load()
    return !msg
  }
  async function testo(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const el = e.currentTarget, t = (formStrings(el)['testo'] ?? '').trim()
    if (t && await invia({ testo: t })) el.reset()
  }
  async function template(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const id = formStrings(e.currentTarget)['template'] ?? ''
    if (id) await invia({ template_id: id })
  }

  return (
    <>
      <Head title="Chat" sub="Conversazioni WhatsApp con i lead del progetto." />
      {err && <div className="banner">{err}</div>}
      <div className="chat" data-testid="chat">
        <div className="card chat-list">
          <input type="search" placeholder="Cerca nome o telefono" value={q} onChange={e => setQ(e.target.value)} />
          {conv.map(c => (
            <button key={c.id} className={`chat-item${c.id === aperta ? ' on' : ''}`} onClick={() => setAperta(c.id)}>
              <b>{c.lead ? nameOf(c.lead) : 'Lead non visibile'}</b>
              <span className="small muted">{c.ultimo.direzione === 'out' ? 'Tu: ' : ''}{(c.ultimo.testo ?? '').slice(0, 60)}</span>
              <span className="small muted">{dt(c.ultimo.created_at)}</span>
            </button>
          ))}
          {!conv.length && <div className="empty">{loading ? 'Caricamento…' : 'Nessuna conversazione. Compaiono qui i messaggi ricevuti e quelli inviati dagli automatismi.'}</div>}
        </div>
        <div className="card chat-thread">
          {cur ? (
            <>
              <h2>{cur.lead ? nameOf(cur.lead) : 'Lead'} <span className="small muted">· {cur.lead?.telefono ?? ''} · {cur.lead?.stato ?? ''}</span></h2>
              <div className="chat-msgs">
                {cur.list.map(m => (
                  <div key={m.id} className={`bubble ${m.direzione}${m.stato === 'errore' ? ' ko' : ''}`}>
                    {m.template_nome && <div className="small muted">Template {m.template_nome}{m.causa === 'automatismo' ? ' · automatico' : ''}</div>}
                    <div style={{ whiteSpace: 'pre-wrap' }}>{m.testo}</div>
                    <div className="small muted">{dt(m.created_at)}{m.direzione === 'out' ? ` · ${SPUNTE[m.stato] ?? m.stato}` : ''}{m.errore ? ` · ${m.errore}` : ''}</div>
                  </div>
                ))}
              </div>
              <form className="row" onSubmit={e => void testo(e)}>
                <input name="testo" style={{ flex: 1 }} maxLength={4000} disabled={!finestra || busy} placeholder={finestra ? 'Scrivi un messaggio' : 'Fuori dalle 24 ore dall\'ultimo messaggio del lead: invia un template'} />
                <button className="btn" disabled={!finestra || busy}>Invia</button>
              </form>
              <form className="row" style={{ marginTop: 8 }} onSubmit={e => void template(e)}>
                <select name="template" aria-label="Template" defaultValue="" style={{ flex: 1 }}><option value="" disabled>Invia un template</option>{tpl.map(t => <option key={t.id} value={t.id}>{t.titolo}</option>)}</select>
                <button className="btn ghost" disabled={busy}>Invia template</button>
              </form>
            </>
          ) : <div className="empty">Scegli una conversazione.</div>}
        </div>
      </div>
    </>
  )
}
