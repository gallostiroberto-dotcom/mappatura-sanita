import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Head } from '../components/ui'
import { dt, readSel, useRuolo } from '../lib/b2c'
import { formStrings } from '../lib/forms'
import { useStore } from '../lib/store'
import { supabase, SUPABASE_URL } from '../lib/supabase'

interface Numero { phone_number_id: string; nome: string; numero: string | null; booking_url: string | null }
interface Regola { id: string; nome: string; stage_id: string; template_id: string; ritardo_min: number; richiede_consenso: boolean; attivo: boolean }
interface Coda { id: string; regola_id: string; esegui_at: string; stato: string; esito: string | null; leads: { nome: string | null; cognome: string | null } | null }
interface Opt { id: string; nome: string }
interface Tpl { id: string; titolo: string; nome_meta: string; stato: string | null; categoria: string | null }
const WEBHOOK = `${SUPABASE_URL}/functions/v1/whatsapp`
const RITARDI: [number, string][] = [[0, 'Subito'], [5, 'Dopo 5 minuti'], [60, 'Dopo 1 ora'], [1440, 'Dopo 1 giorno'], [2880, 'Dopo 2 giorni'], [4320, 'Dopo 3 giorni'], [10080, 'Dopo 7 giorni']]
const ritardo = (m: number) => RITARDI.find(r => r[0] === m)?.[1] ?? `Dopo ${m} minuti`
const STATI: Record<string, [string, string]> = { attesa: ['In attesa', 'warn'], in_corso: ['In corso', 'warn'], inviato: ['Inviato', 'ok'], saltato: ['Saltato', ''], errore: ['Errore', 'late'] }

function isCoda(v: unknown): v is Coda {
  if (typeof v !== 'object' || v === null) return false
  const leads: unknown = 'leads' in v ? v.leads : undefined
  return 'id' in v && typeof v.id === 'string'
    && 'regola_id' in v && typeof v.regola_id === 'string'
    && 'esegui_at' in v && typeof v.esegui_at === 'string'
    && 'stato' in v && typeof v.stato === 'string'
    && 'esito' in v && (typeof v.esito === 'string' || v.esito === null)
    && (leads === null || (typeof leads === 'object' && leads !== null
      && 'nome' in leads && (typeof leads.nome === 'string' || leads.nome === null)
      && 'cognome' in leads && (typeof leads.cognome === 'string' || leads.cognome === null)))
}
function isCodaList(v: unknown): v is Coda[] { return Array.isArray(v) && v.every(isCoda) }

export default function B2CAutomatismi() {
  const admin = useRuolo().gestisce
  const { isAdmin } = useStore()
  const [sel] = useState(readSel)
  const [numeri, setNumeri] = useState<Numero[]>([])
  const [regole, setRegole] = useState<Regola[]>([])
  const [coda, setCoda] = useState<Coda[]>([])
  const [stadi, setStadi] = useState<Opt[]>([])
  const [tpl, setTpl] = useState<Tpl[]>([])
  const [err, setErr] = useState<string | null>(null)

  const load = useCallback(async () => {
    const p = sel.progetto
    const [n, r, c, s, t] = await Promise.all([
      supabase.from('b2c_wa_numeri').select('phone_number_id,nome,numero,booking_url').eq('progetto_id', p).order('created_at'),
      supabase.from('b2c_wa_regole').select('id,nome,stage_id,template_id,ritardo_min,richiede_consenso,attivo').eq('progetto_id', p).order('created_at'),
      supabase.from('b2c_wa_coda').select('id,regola_id,esegui_at,stato,esito,leads!inner(nome,cognome,progetto_id)').eq('leads.progetto_id', p).order('created_at', { ascending: false }).limit(30),
      supabase.from('b2c_stages').select('id,nome').eq('progetto_id', p).order('ordine'),
      supabase.from('b2c_template').select('id,titolo,nome_meta,stato,categoria').eq('progetto_id', p).order('titolo'),
    ])
    const e = n.error ?? r.error ?? c.error ?? s.error ?? t.error
    setErr(e ? e.message : null)
    setNumeri(n.data ?? []); setRegole(r.data ?? []); setCoda(isCodaList(c.data) ? c.data : []); setStadi(s.data ?? []); setTpl(t.data ?? [])
  }, [sel])
  useEffect(() => { void load() }, [load])
  const fail = (e: { message: string; code?: string } | null, dup: string) => { if (e) setErr(e.code === '23505' ? dup : e.message); else void load() }

  async function addNumero(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setErr(null)
    const el = e.currentTarget, d = formStrings(el)
    const phone_number_id = (d['pnid'] ?? '').trim()
    if (!/^\d{5,25}$/.test(phone_number_id)) return setErr("L'identificativo del numero (Phone Number ID) è composto da sole cifre.")
    const { error } = await supabase.from('b2c_wa_numeri').insert({ phone_number_id, progetto_id: sel.progetto, nome: (d['nome'] ?? '').trim(), numero: (d['numero'] ?? '').trim() || null, booking_url: (d['booking'] ?? '').trim() || null })
    if (!error) el.reset()
    fail(error, 'Questo numero è già abbinato a un progetto.')
  }
  async function addRegola(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setErr(null)
    const el = e.currentTarget, d = formStrings(el)
    const { error } = await supabase.from('b2c_wa_regole').insert({ progetto_id: sel.progetto, nome: (d['nome'] ?? '').trim(), stage_id: d['stage'] ?? '', template_id: d['template'] ?? '', ritardo_min: Number(d['ritardo'] ?? 0), richiede_consenso: d['consenso'] === 'on' })
    if (!error) el.reset()
    fail(error, 'Regola già presente.')
  }
  const toggle = async (r: Regola) => fail((await supabase.from('b2c_wa_regole').update({ attivo: !r.attivo }).eq('id', r.id)).error, '')
  const delRegola = async (r: Regola) => { if (confirm(`Eliminare la regola "${r.nome}"? Gli invii in attesa vengono annullati.`)) fail((await supabase.from('b2c_wa_regole').delete().eq('id', r.id)).error, '') }
  const delNumero = async (n: Numero) => { if (confirm(`Scollegare il numero "${n.nome}"? Gli invii si fermano.`)) fail((await supabase.from('b2c_wa_numeri').delete().eq('phone_number_id', n.phone_number_id)).error, '') }
  const nomeStadio = (id: string) => stadi.find(s => s.id === id)?.nome ?? 'Fase eliminata'
  const nomeTpl = (id: string) => tpl.find(t => t.id === id)?.titolo ?? 'Template eliminato'

  if (!sel.progetto) return <><Head title="Automatismi" /><div className="card empty">Scegli un progetto dal contesto per configurare gli automatismi.</div></>
  return (
    <>
      <Head title="Automatismi" sub="Messaggi WhatsApp inviati da soli quando un lead entra in una fase, e ingresso automatico di chi scrive sul numero." />
      {err && <div className="banner">{err}</div>}
      {!numeri.length && <div className="banner info">Nessun numero WhatsApp collegato a questo progetto: le regole si possono preparare, ma non parte alcun messaggio finché il numero non è collegato.</div>}

      <div className="card" style={{ marginBottom: 14 }} data-testid="wa-regole">
        <h2>Regole · {regole.length}</h2>
        <table>
          <thead><tr><th>Regola</th><th>Quando il lead entra in</th><th>Invia</th><th>Tempo</th><th>Consenso</th><th>Stato</th>{admin && <th />}</tr></thead>
          <tbody>
            {regole.map(r => (
              <tr key={r.id}><td><b>{r.nome}</b></td><td>{nomeStadio(r.stage_id)}</td><td>{nomeTpl(r.template_id)}</td><td>{ritardo(r.ritardo_min)}</td><td>{r.richiede_consenso ? 'Solo con consenso marketing' : 'Non richiesto'}</td>
                <td><span className={`badge ${r.attivo ? 'ok' : ''}`}>{r.attivo ? 'Attiva' : 'Spenta'}</span></td>
                {admin && <td className="right nowrap"><button className="btn ghost" onClick={() => void toggle(r)}>{r.attivo ? 'Spegni' : 'Attiva'}</button> <button className="btn ghost" onClick={() => void delRegola(r)}>Elimina</button></td>}</tr>
            ))}
            {!regole.length && <tr><td colSpan={admin ? 7 : 6} className="empty">Nessuna regola. Le regole nascono spente: si attivano dopo averle controllate.</td></tr>}
          </tbody>
        </table>
        {admin && (
          <form className="row" style={{ marginTop: 12 }} onSubmit={e => void addRegola(e)}>
            <input name="nome" required maxLength={80} placeholder="Nome della regola" />
            <select name="stage" required aria-label="Fase" defaultValue=""><option value="" disabled>Fase di ingresso</option>{stadi.map(s => <option key={s.id} value={s.id}>{s.nome}</option>)}</select>
            <select name="template" required aria-label="Template" defaultValue=""><option value="" disabled>Template</option>{tpl.filter(t => t.stato === 'Approvato').map(t => <option key={t.id} value={t.id}>{t.titolo}</option>)}</select>
            <select name="ritardo" aria-label="Tempo">{RITARDI.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <label className="row small"><input type="checkbox" name="consenso" /> Solo con consenso marketing</label>
            <button className="btn">Aggiungi regola</button>
          </form>
        )}
        <p className="small muted" style={{ margin: '12px 0 0' }}>Protezioni sempre attive: un lead riceve la stessa regola una sola volta; i lead importati con data di acquisizione più vecchia di un giorno non ricevono nulla; l'invio salta se nel frattempo il lead ha cambiato fase o ha risposto; chi risponde STOP non viene più contattato; se manca un dato del template il messaggio non parte.</p>
      </div>

      <div className="card" style={{ marginBottom: 14 }} data-testid="wa-coda">
        <h2>Ultimi invii automatici</h2>
        <table>
          <thead><tr><th>Lead</th><th>Regola</th><th>Previsto</th><th>Stato</th><th>Esito</th></tr></thead>
          <tbody>
            {coda.map(c => <tr key={c.id}><td><b>{[c.leads?.nome, c.leads?.cognome].filter(Boolean).join(' ') || 'Senza nome'}</b></td><td>{regole.find(r => r.id === c.regola_id)?.nome ?? ''}</td><td className="nowrap">{dt(c.esegui_at)}</td><td><span className={`badge ${STATI[c.stato]?.[1] ?? ''}`}>{STATI[c.stato]?.[0] ?? c.stato}</span></td><td className="small">{c.esito ?? ''}</td></tr>)}
            {!coda.length && <tr><td colSpan={5} className="empty">Nessun invio automatico registrato.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card" data-testid="wa-numeri">
        <h2>Numero WhatsApp del progetto</h2>
        {numeri.map(n => (
          <div className="task" key={n.phone_number_id}>
            <span className="tt"><b>{n.nome}</b> <span className="small muted">· {n.numero ?? 'numero non indicato'} · ID {n.phone_number_id}{n.booking_url ? ` · prenotazioni ${n.booking_url}` : ''}</span></span>
            {isAdmin && <button className="btn ghost" onClick={() => void delNumero(n)}>Scollega</button>}
          </div>
        ))}
        {isAdmin && !numeri.length && (
          <form className="row" style={{ marginTop: 8 }} onSubmit={e => void addNumero(e)}>
            <input name="nome" required maxLength={60} placeholder="Nome (es. linea principale)" />
            <input name="pnid" required inputMode="numeric" placeholder="Phone Number ID" />
            <input name="numero" maxLength={20} placeholder="Numero mostrato (+39…)" />
            <input name="booking" type="url" maxLength={300} placeholder="Link di prenotazione" />
            <button className="btn">Collega numero</button>
          </form>
        )}
        <ol className="small muted" style={{ margin: '12px 0 0', paddingLeft: 18 }}>
          <li>Nell'app Meta già usata per i lead di Facebook aggiungi il prodotto WhatsApp e registra il numero.</li>
          <li>In WhatsApp, Configurazione, imposta come URL di callback <code>{WEBHOOK}</code> con lo stesso token di verifica usato per Facebook, e iscrivi il campo <code>messages</code>.</li>
          <li>Crea un token permanente (utente di sistema con permesso whatsapp_business_messaging) e salvalo in Supabase, Edge Functions, Secrets, con nome <code>WA_TOKEN</code>. Non incollarlo in chat.</li>
          <li>Copia qui sopra il Phone Number ID che trovi in WhatsApp, Configurazione API.</li>
        </ol>
      </div>
    </>
  )
}
