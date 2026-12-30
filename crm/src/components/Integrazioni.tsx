import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { dateIT } from '../lib/format'
import { useStore } from '../lib/store'
import { supabase, SUPABASE_URL } from '../lib/supabase'
import { LEAD_SOURCES, type Azienda, type IntegrationKey, type Progetto } from '../lib/types'

const ENDPOINT = `${SUPABASE_URL}/functions/v1/intake`
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b as ArrayBuffer)].map(x => x.toString(16).padStart(2, '0')).join('')

/** Chiavi per collegare fonti di lead e centralino. La chiave è mostrata una sola volta: nel database resta solo la sua impronta. */
export default function Integrazioni({ refresh = 0 }: { refresh?: number }) {
  const { profile } = useStore()
  const [keys, setKeys] = useState<IntegrationKey[]>([])
  const [fresh, setFresh] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [aziende, setAziende] = useState<Azienda[]>([])
  const [progetti, setProgetti] = useState<Progetto[]>([])
  const projLabel = (id: string | null) => { const p = progetti.find(x => x.id === id); return p ? `${aziende.find(a => a.id === p.azienda_id)?.nome ?? ''} · ${p.nome}` : 'Non assegnato' }

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('integration_keys').select('id,label,source,sede,progetto_id,key_prefix,active,created_at,last_used_at').order('created_at')
    if (error) setErr(error.message); else setKeys(data as IntegrationKey[])
    const [a, p] = await Promise.all([supabase.from('b2c_aziende').select('id,nome').order('nome'), supabase.from('b2c_progetti').select('id,azienda_id,nome,attivo').order('nome')])
    setAziende((a.data ?? []) as Azienda[]); setProgetti((p.data ?? []) as Progetto[])
  }, [])
  useEffect(() => { void load() }, [load, refresh])

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setErr(null)
    const el = e.currentTarget
    const d = Object.fromEntries(new FormData(el)) as Record<string, string>
    const key = 'crm_' + hex(crypto.getRandomValues(new Uint8Array(24)))
    const key_hash = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))
    const { error } = await supabase.from('integration_keys').insert({ label: d.label.trim(), source: d.source, sede: d.sede.trim() || null, progetto_id: d.progetto || null, key_hash, key_prefix: key.slice(0, 10), created_by: profile?.id })
    if (error) return setErr(error.message)
    setFresh(key); el.reset(); void load()
  }
  async function toggle(k: IntegrationKey) {
    const { error } = await supabase.from('integration_keys').update({ active: !k.active }).eq('id', k.id)
    if (error) setErr(error.message); else void load()
  }
  async function remove(k: IntegrationKey) {
    if (!window.confirm(`Eliminare la chiave "${k.label}"? Le integrazioni che la usano smetteranno di funzionare.`)) return
    const { error } = await supabase.from('integration_keys').delete().eq('id', k.id)
    if (error) setErr(error.message); else void load()
  }

  return (
    <div className="card" style={{ marginBottom: 20 }}>
      <h2>Integrazioni: lead e chiamate in ingresso</h2>
      <p className="muted" style={{ marginTop: -6 }}>Ogni fonte (Meta, Google Ads, sito, n8n, centralino) invia i dati a un unico indirizzo, autenticandosi con la propria chiave.</p>
      {err && <div className="banner">{err}</div>}
      {fresh && (
        <div className="banner info" role="status">
          <b>Chiave creata. Copiarla ora: non sarà più visibile.</b>
          <pre className="code" data-testid="new-key">{fresh}</pre>
          <button className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => setFresh(null)}>Ho copiato la chiave</button>
        </div>
      )}
      <table>
        <thead><tr><th>Nome</th><th>Fonte</th><th>Azienda e progetto</th><th>Sede</th><th>Chiave</th><th>Ultimo utilizzo</th><th /></tr></thead>
        <tbody>
          {keys.map(k => (
            <tr key={k.id}>
              <td><b>{k.label}</b></td><td>{LEAD_SOURCES[k.source] ?? k.source}</td><td>{projLabel(k.progetto_id)}</td><td>{k.sede ?? ''}</td>
              <td className="small muted">{k.key_prefix}…</td><td className="small">{k.last_used_at ? dateIT(k.last_used_at) : 'Mai utilizzata'}</td>
              <td className="right nowrap"><button className="btn ghost sm" onClick={() => void toggle(k)}>{k.active ? 'Disattiva' : 'Riattiva'}</button>{' '}
                <button className="btn danger sm" onClick={() => void remove(k)}>Elimina</button></td>
            </tr>
          ))}
          {!keys.length && <tr><td colSpan={7} className="empty">Nessuna chiave: crearne una per ogni fonte da collegare.</td></tr>}
        </tbody>
      </table>
      <form className="row" style={{ marginTop: 12 }} onSubmit={create}>
        <input name="label" placeholder="Nome (es. Moduli Meta sede di Parma)" required style={{ flex: '1 1 240px' }} />
        <select name="source" aria-label="Fonte">{Object.entries(LEAD_SOURCES).filter(([k]) => k !== 'manuale').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select name="progetto" aria-label="Progetto di destinazione" required={progetti.length > 0}><option value="">Progetto di destinazione</option>{progetti.map(p => <option key={p.id} value={p.id}>{projLabel(p.id)}</option>)}</select>
        <input name="sede" placeholder="Sede predefinita (facoltativa)" />
        <button className="btn">Genera chiave</button>
      </form>
      <h3 style={{ marginTop: 18 }}>Indirizzo di ingresso</h3>
      <pre className="code">POST {ENDPOINT}?type=lead{'\n'}POST {ENDPOINT}?type=call{'\n'}Header: x-api-key: LA_CHIAVE   ·   Content-Type: application/json</pre>
      <div className="grid g2" style={{ marginTop: 12 }}>
        <div><h3>Lead da form web o n8n</h3>
          <pre className="code">{`{
  "nome": "Maria", "cognome": "Rossi",
  "telefono": "3331234567", "email": "maria@example.com",
  "prestazione": "Visita ortopedica", "messaggio": "...",
  "sede": "Parma", "campagna": "Ortopedia primavera",
  "consenso_privacy": true, "consenso_marketing": false,
  "external_id": "id-univoco-della-fonte"
}`}</pre></div>
        <div><h3>Chiamata dal centralino</h3>
          <pre className="code">{`{
  "direction": "in", "telefono": "+39 333 1234567",
  "started_at": "2026-01-15T10:32:00+01:00",
  "duration_sec": 184, "agente": "interno 204",
  "esito": "risposta",
  "recording_url": "https://.../registrazione.mp3",
  "call_id": "id-univoco-della-chiamata"
}`}</pre></div>
      </div>
      <ul className="small muted" style={{ paddingLeft: 18, marginBottom: 0 }}>
        <li><b>Google Ads</b>: nel modulo per i lead, sezione "Consegna lead tramite webhook", inserire come URL l'indirizzo con ?type=lead e come chiave la chiave generata.</li>
        <li><b>Meta Lead Ads</b>: usare il collegamento diretto del riquadro "Facebook e Instagram" qui sopra; in alternativa, in n8n, il nodo "Facebook Lead Ads Trigger" seguito da una richiesta HTTP a questo indirizzo.</li>
        <li><b>Aircall</b>: in Integrations → Webhook creare un webhook con l'indirizzo seguito da ?key=LA_CHIAVE (Aircall non invia intestazioni personalizzate) e attivare l'evento call.ended. Il formato di Aircall viene riconosciuto in automatico.</li>
        <li><b>Altro centralino</b>: configurare il webhook di fine chiamata; se la registrazione arriva dopo, inviare di nuovo lo stesso call_id con recording_url.</li>
        <li>Ogni chiave appartiene a un progetto: i lead e le chiamate che la usano entrano in quel progetto e sono visibili solo agli utenti dell'azienda.</li>
        <li>Le chiamate vengono abbinate al lead tramite il numero di telefono; un numero sconosciuto crea un nuovo lead con fonte "Telefono".</li>
      </ul>
    </div>
  )
}
