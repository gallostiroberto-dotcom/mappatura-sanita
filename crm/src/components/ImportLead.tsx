import { useMemo, useState, type ChangeEvent } from 'react'
import { num } from '../lib/format'
import { supabase } from '../lib/supabase'
import type { LeadStage, Progetto } from '../lib/types'

/** Campi del CRM e intestazioni riconosciute in automatico nelle esportazioni di altri sistemi. */
const FIELDS: { k: string; label: string; alias: string[] }[] = [
  { k: 'nome', label: 'Nome', alias: ['nome', 'first name', 'firstname', 'name'] },
  { k: 'cognome', label: 'Cognome', alias: ['cognome', 'last name', 'lastname', 'surname'] },
  { k: 'full', label: 'Nome completo', alias: ['nome completo', 'nominativo', 'full name', 'fullname', 'nome e cognome', 'contatto', 'lead', 'cliente', 'paziente'] },
  { k: 'telefono', label: 'Telefono', alias: ['telefono', 'cellulare', 'phone', 'phone number', 'numero', 'numero di telefono', 'tel', 'mobile'] },
  { k: 'email', label: 'Email', alias: ['email', 'e mail', 'mail', 'indirizzo email'] },
  { k: 'created_at', label: 'Data di arrivo', alias: ['data', 'creato', 'creazione', 'data creazione', 'data di creazione', 'creato il', 'created at', 'created time', 'created', 'data lead', 'data inserimento', 'data arrivo'] },
  { k: 'stato', label: 'Stadio', alias: ['stato', 'status', 'esito', 'fase', 'stage', 'stadio'] },
  { k: 'source', label: 'Fonte', alias: ['fonte', 'source', 'sorgente', 'origine', 'canale', 'platform', 'piattaforma'] },
  { k: 'campagna', label: 'Campagna', alias: ['campagna', 'campaign', 'campaign name', 'nome campagna', 'utm campaign'] },
  { k: 'form', label: 'Modulo', alias: ['form', 'form name', 'modulo', 'nome modulo'] },
  { k: 'prestazione', label: 'Prestazione', alias: ['prestazione', 'servizio', 'trattamento', 'intervento', 'interesse', 'service'] },
  { k: 'sede', label: 'Sede', alias: ['sede', 'struttura', 'location', 'centro'] },
  { k: 'citta', label: 'Città', alias: ['citta', 'city', 'comune'] },
  { k: 'operatore', label: 'Operatore', alias: ['operatore', 'operatrice', 'assegnatario', 'owner', 'agente'] },
  { k: 'tag', label: 'Etichetta di origine', alias: ['tag', 'mirror', 'etichetta'] },
  { k: 'messaggio', label: 'Messaggio', alias: ['messaggio', 'message', 'richiesta'] },
  { k: 'note', label: 'Note', alias: ['note', 'notes', 'commenti', 'commento'] },
  { k: 'external_id', label: 'Identificativo di origine', alias: ['id', 'lead id', 'leadgen id', 'external id', 'identificativo'] },
]
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

/** Lettura CSV con virgolette, separatore rilevato dalla prima riga (punto e virgola, virgola o tabulazione). */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, '')
  const first = t.slice(0, t.search(/\r?\n/) < 0 ? t.length : t.search(/\r?\n/))
  const sep = [';', '\t', ','].map(c => [c, first.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0]
  const rows: string[][] = []
  let row: string[] = [], cell = '', q = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++ } else q = false } else cell += c }
    else if (c === '"') q = true
    else if (c === sep) { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some(x => x.trim())) rows.push(row); row = [] }
    else cell += c
  }
  row.push(cell); if (row.some(x => x.trim())) rows.push(row)
  return rows
}

function parseDate(v: string): string | null {
  const m = v.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:[ ,T]+(\d{1,2})[:.](\d{2}))?/)
  const d = m ? new Date(Number(m[3].length === 2 ? '20' + m[3] : m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4] ?? 12), Number(m[5] ?? 0)) : new Date(v)
  return v.trim() && !Number.isNaN(d.getTime()) && d.getFullYear() > 2000 ? d.toISOString() : null
}
const sourceOf = (v: string) => { const n = norm(v); return /facebook|instagram|meta|fb|ig/.test(n) ? 'meta' : /google|adwords|gads|youtube/.test(n) ? 'google' : /sito|web|landing|form/.test(n) ? 'web' : /telefon|chiamat|phone/.test(n) ? 'telefono' : /manual/.test(n) ? 'manuale' : 'altro' }

export default function ImportLead({ progetti, stages, canCreateStages, label, initial, onClose, onDone }: { progetti: Progetto[]; stages: LeadStage[]; canCreateStages: boolean; label: (p: Progetto) => string; initial: string; onClose: () => void; onDone: () => void }) {
  const [rows, setRows] = useState<string[][]>([])
  const [map, setMap] = useState<Record<string, number>>({})
  const [progetto, setProgetto] = useState(initial)
  const [msg, setMsg] = useState<{ err: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const head = rows[0] ?? []
  const data = useMemo(() => rows.slice(1), [rows])

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return
    const parsed = parseCsv(await file.text())
    if (parsed.length < 2) return setMsg({ err: true, text: 'Il file non contiene righe da importare.' })
    const hs = parsed[0].map(norm), auto: Record<string, number> = {}, used = new Set<number>()
    for (const f of FIELDS) { const i = hs.findIndex((h, idx) => !used.has(idx) && f.alias.includes(h)); if (i >= 0) { auto[f.k] = i; used.add(i) } }
    setRows(parsed); setMap(auto); setMsg(null)
  }

  const get = (r: string[], k: string) => (map[k] != null && map[k] >= 0 ? (r[map[k]] ?? '').trim() : '')
  const valid = data.filter(r => get(r, 'telefono') || get(r, 'email'))
  // Stadi del file a confronto con quelli del progetto: quelli mancanti vengono creati (solo amministratori) o ricondotti al primo stadio.
  const prStages = stages.filter(x => x.progetto_id === progetto)
  const fileStages = useMemo(() => { const m = new Map<string, number>(); for (const r of valid) { const v = get(r, 'stato'); if (v) m.set(v, (m.get(v) ?? 0) + 1) } return m }, [valid, map]) // eslint-disable-line react-hooks/exhaustive-deps
  const missing = [...fileStages.keys()].filter(v => !prStages.some(x => norm(x.nome) === norm(v)))

  async function run() {
    if (!progetto) return setMsg({ err: true, text: 'Scegliere il progetto di destinazione.' })
    setBusy(true); setMsg(null)
    let known = prStages
    if (missing.length && canCreateStages) {
      const base = Math.max(0, ...prStages.map(x => x.ordine))
      const { data: made, error } = await supabase.from('b2c_stages').insert(missing.map((nome, i) => ({ progetto_id: progetto, nome, ordine: base + i + 1 }))).select('id,progetto_id,nome,ordine,colore,is_won,is_lost,is_pool')
      if (error) { setBusy(false); return setMsg({ err: true, text: `Creazione degli stadi non riuscita: ${error.message}` }) }
      known = [...prStages, ...(made as LeadStage[])]
    }
    const stageOf = (v: string) => known.find(x => norm(x.nome) === norm(v))?.id ?? null
    const payload = valid.map(r => {
      let nome = get(r, 'nome'), cognome = get(r, 'cognome'); const full = get(r, 'full')
      if (!nome && !cognome && full) { const i = full.indexOf(' '); nome = i < 0 ? full : full.slice(0, i); cognome = i < 0 ? '' : full.slice(i + 1) }
      const telefono = get(r, 'telefono'), email = get(r, 'email'), created = parseDate(get(r, 'created_at'))
      // identificativo stabile: una seconda importazione dello stesso file non crea doppioni
      const external_id = get(r, 'external_id') || `csv-${telefono.replace(/\D/g, '') || email.toLowerCase()}-${created ?? ''}`
      return {
        progetto_id: progetto, nome: nome || null, cognome: cognome || null, telefono: telefono || null, email: email || null,
        sede: get(r, 'sede') || null, citta: get(r, 'citta') || null, operatore: get(r, 'operatore') || null, tag: get(r, 'tag') || null, stage_id: stageOf(get(r, 'stato')), prestazione: get(r, 'prestazione') || null, messaggio: get(r, 'messaggio') || null, note: get(r, 'note') || null,
        campagna: get(r, 'campagna') || null, form: get(r, 'form') || null, source: map.source != null && map.source >= 0 ? sourceOf(get(r, 'source')) : 'altro',
        external_id, // il tempo al primo contatto non è noto per i lead storici: resta vuoto e non altera l'indicatore
        raw: Object.fromEntries(head.map((h, i) => [h || `colonna_${i + 1}`, r[i] ?? ''])), ...(created ? { created_at: created } : {}),
      }
    })
    let done = 0
    for (let i = 0; i < payload.length; i += 200) {
      const { data: ins, error } = await supabase.from('leads').upsert(payload.slice(i, i + 200), { onConflict: 'progetto_id,source,external_id', ignoreDuplicates: true }).select('id')
      if (error) { setBusy(false); onDone(); return setMsg({ err: true, text: `Importazione interrotta dopo ${num(done)} lead: ${error.message}` }) }
      done += ins?.length ?? 0
    }
    setBusy(false); onDone()
    setMsg({ err: false, text: `Importati ${num(done)} lead su ${num(data.length)} righe. Già presenti: ${num(payload.length - done)}. Scartate perché senza telefono né email: ${num(data.length - valid.length)}.` })
  }

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>Importa lead da CSV</h2><button className="btn ghost sm" onClick={onClose}>Chiudi</button></div>
      <p className="muted">Esportare i lead dal sistema di origine in formato CSV e caricarli qui. Le colonne vengono riconosciute in automatico e si possono correggere prima di importare; la riga originale resta archiviata con il lead.</p>
      <div className="row">
        <select value={progetto} onChange={e => setProgetto(e.target.value)} aria-label="Progetto di destinazione"><option value="">Progetto di destinazione</option>{progetti.map(p => <option key={p.id} value={p.id}>{label(p)}</option>)}</select>
        <input type="file" accept=".csv,text/csv,text/plain" onChange={e => void onFile(e)} aria-label="File CSV" />
      </div>
      {rows.length > 1 && (
        <>
          <div className="grid g3" style={{ marginTop: 12 }}>
            {FIELDS.map(f => (
              <label key={f.k} className="f">{f.label}
                <select value={map[f.k] ?? -1} onChange={e => setMap({ ...map, [f.k]: Number(e.target.value) })}>
                  <option value={-1}>Non importare</option>{head.map((h, i) => <option key={i} value={i}>{h || `Colonna ${i + 1}`}</option>)}</select></label>
            ))}
          </div>
          <p className="small muted">{num(data.length)} righe nel file, {num(valid.length)} con telefono o email. </p>
          {fileStages.size > 0 && progetto && (
            <p className="small" data-testid="stadi-file">Stadi nel file: {[...fileStages].map(([v, n]) => `${v} (${num(n)})`).join(', ')}.{' '}
              {missing.length ? (canCreateStages ? `Verranno creati nel progetto: ${missing.join(', ')}.` : `Non presenti nel progetto, i lead andranno nel primo stadio: ${missing.join(', ')}.`) : 'Tutti corrispondono agli stadi del progetto.'}</p>
          )}
          <button className="btn" disabled={busy || !valid.length} onClick={() => void run()}>{busy ? 'Importazione in corso…' : `Importa ${num(valid.length)} lead`}</button>
        </>
      )}
      {msg && <div className={`banner ${msg.err ? '' : 'info'}`} style={{ marginTop: 12, marginBottom: 0 }} role="status">{msg.text}</div>}
    </div>
  )
}
