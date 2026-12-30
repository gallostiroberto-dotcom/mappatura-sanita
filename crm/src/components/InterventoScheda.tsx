import { useState, type FormEvent } from 'react'
import { dt, euro, pct } from '../lib/b2c'
import { formStrings } from '../lib/forms'
import { anomalie, conflitti, FASE_CLASSE, FASE_NOME, faseDi, PAGAMENTI, pagamentoClasse, pagamentoNome, type Advisor, type Intervento } from '../lib/interventi'
import { supabase } from '../lib/supabase'

interface Props {
  intervento: Intervento | null // null = nuova prenotazione
  progetto: string
  iniziale?: string // inizio proposto per una nuova prenotazione, AAAA-MM-GGTHH:MM
  tutti: Intervento[]
  advisor: Advisor
  collegato: boolean // sincronizzazione con SurgyPro attiva
  adesso: number
  scrive: boolean
  gestisce: boolean
  finanza: boolean
  elenchi: { sedi: string[]; prestazioni: string[]; chirurghi: string[]; advisor: string[] }
  onClose: () => void
  onSaved: () => void
}

const importo = (v: string | undefined) => (v?.trim() ? Number(v) : null)
const locale = (iso: string) => { const d = new Date(iso); return `${d.toLocaleDateString('sv-SE')}T${d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })}` }
const minuti = (i: Intervento) => Math.round((new Date(i.fine).getTime() - new Date(i.inizio).getTime()) / 6e4)

const euroCampo = (nome: string, label: string, v: number | null | undefined) => (
  <label className="f">{label}<input name={nome} type="number" min={0} step="0.01" defaultValue={v ?? ''} /></label>
)

function Economia({ i }: { i: Intervento }) {
  const e = i.eco
  if (!e) return null
  const voci: [string, number | null][] = [['Clinica', e.costo_clinica], ['Protesi', e.costo_protesi], ['Chirurgo', e.costo_chirurgo]]
  return (
    <div>
      <h2>Economia dell'intervento</h2>
      <div className="tablewrap"><table><tbody>
        <tr><td><b>Preventivo</b></td><td className="right num"><b>{euro(e.preventivo)}</b></td><td className="right num small">100%</td></tr>
        {voci.map(([n, v]) => <tr key={n}><td>{n}</td><td className="right num">{v == null ? 'non inserito' : `- ${euro(v)}`}</td><td className="right num small">{v == null ? '' : pct(v, e.preventivo)}</td></tr>)}
        <tr><td><b>Margine</b></td><td className="right num"><b>{e.margine == null ? 'da calcolare' : euro(e.margine)}</b></td><td className="right num small">{e.margine == null ? '' : pct(e.margine, e.preventivo)}</td></tr>
        <tr><td>Provvigione advisor</td><td className="right num">{e.provvigione_advisor == null ? 'non inserita' : `- ${euro(e.provvigione_advisor)}`}</td><td /></tr>
        {e.margine != null && <tr><td><b>Margine dopo provvigione</b></td><td className="right num"><b>{euro(e.margine - (e.provvigione_advisor ?? 0))}</b></td><td className="right num small">{pct(e.margine - (e.provvigione_advisor ?? 0), e.preventivo)}</td></tr>}
      </tbody></table></div>
      {e.piano_pagamenti.length > 0 && <p className="small muted">Pagamenti dichiarati: {e.piano_pagamenti.map(p => `${p.metodo} ${euro(p.importo)}`).join(' · ')}</p>}
      <p className="small muted">Bonifici abbinati in banca: {e.incassato_banca == null ? 'nessuno' : euro(e.incassato_banca)}</p>
    </div>
  )
}

/** Separa nome e cognome; senza un cognome noto, la prima parola è il nome. */
function spezza(paziente: string, cognome: string | null): [string, string] {
  if (cognome && paziente.endsWith(cognome)) return [paziente.slice(0, -cognome.length).trim(), cognome]
  const k = paziente.indexOf(' ')
  return k < 0 ? [paziente, ''] : [paziente.slice(0, k), paziente.slice(k + 1)]
}

/** Elenco chiuso quando il valore deve esistere in SurgyPro, altrimenti testo con suggerimenti. */
function Select({ nome, valore, voci, chiusa, lista }: { nome: string; valore: string; voci: string[]; chiusa: boolean; lista: string }) {
  if (!chiusa) return <input name={nome} required list={lista} defaultValue={valore} />
  return <select name={nome} required defaultValue={valore}><option value="">Scegliere…</option>{valore && !voci.includes(valore) && <option>{valore}</option>}{voci.map(v => <option key={v}>{v}</option>)}</select>
}

export default function InterventoScheda({ intervento: i, progetto, iniziale = '', tutti, advisor, collegato, adesso, scrive, gestisce, finanza, elenchi, onClose, onSaved }: Props) {
  const [stato, setStato] = useState(i?.stato ?? 'bozza')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [avviso, setAvviso] = useState('')
  const [creato, setCreato] = useState<string | null>(null) // evita un doppione se fallisce solo il salvataggio dei costi
  const fase = i ? faseDi(i, adesso) : null
  const prezzo = i ? advisor.prezzi.get(i.id) : undefined
  const anagrafica = !(collegato && i?.rif_origine)
  const [nome, cognome] = spezza(i?.paziente ?? '', i?.cognome ?? null)
  const impegni = [...tutti, ...advisor.occupati]
  const avvisi = i ? [...anomalie(i, adesso), ...(fase === 'futuro' || fase === 'bozza' ? conflitti(impegni, i) : [])] : []

  const salva = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault()
    const f = formStrings(ev.currentTarget)
    const inizio = new Date(f.inizio), fine = new Date(inizio.getTime() + Number(f.durata) * 6e4)
    // l'anagrafica di un paziente già in SurgyPro si cambia solo lì
    const persona = anagrafica ? { paziente: `${f.nome.trim()} ${f.cognome.trim()}`, cognome: f.cognome.trim(), telefono: f.telefono.trim() || null, email: f.email.trim() || null } : {}
    const riga = {
      ...persona,
      sede: f.sede.trim(), prestazione: f.prestazione.trim(), chirurghi: f.chirurghi.split(',').map(x => x.trim()).filter(Boolean),
      advisor: f.advisor.trim() || null, inizio: inizio.toISOString(), fine: fine.toISOString(), stato: f.stato, pagamento: f.pagamento,
      note: f.note.trim() || null, motivo_annullamento: f.stato === 'annullato' ? f.motivo?.trim() || null : null,
      spostamenti: (i?.spostamenti ?? 0) + (i && locale(i.inizio) !== f.inizio ? 1 : 0),
    }
    // al primo tentativo segnala la sovrapposizione, al secondo salva comunque
    const spostato = !i || locale(i.inizio) !== f.inizio || minuti(i) !== Number(f.durata) || i.sede !== riga.sede
    const trovati = f.stato === 'annullato' || !spostato ? [] : conflitti(impegni, { ...riga, id: i?.id }), c = trovati.join('; ')
    if (collegato && trovati.some(x => x.startsWith('sala'))) { setAvviso(''); setErr(`Orario non disponibile: ${c}`); return } // SurgyPro la rifiuterebbe
    if (c && c !== avviso) { setErr(null); setAvviso(c); return }
    setBusy(true); setErr(null)
    const id = i?.id ?? creato
    const r = id
      ? await supabase.from('b2c_interventi').update(riga).eq('id', id).select('id').single()
      : await supabase.from('b2c_interventi').insert({ ...riga, progetto_id: progetto }).select('id').single()
    if (r.error) { setBusy(false); setErr(r.error.message); return }
    setCreato(r.data.id)
    if (gestisce && f.preventivo?.trim()) {
      const costi = { preventivo: Number(f.preventivo), costo_clinica: importo(f.costo_clinica), costo_protesi: importo(f.costo_protesi), costo_chirurgo: importo(f.costo_chirurgo) }
      const eco = { ...costi, intervento_id: r.data.id, ...(collegato ? {} : { provvigione_advisor: importo(f.provvigione_advisor) }) }
      // alla prima scrittura il margine si calcola qui; nelle modifiche lo ricalcola il database solo se cambiano prezzo o costi
      const margine = costi.costo_clinica == null && costi.costo_chirurgo == null ? null : costi.preventivo - (costi.costo_clinica ?? 0) - (costi.costo_protesi ?? 0) - (costi.costo_chirurgo ?? 0)
      const e = i?.eco
        ? await supabase.from('b2c_interventi_economia').update(eco).eq('intervento_id', i.id)
        : await supabase.from('b2c_interventi_economia').upsert({ ...eco, margine })
      if (e.error) { setBusy(false); setErr(`Prenotazione salvata, economia non salvata: ${e.error.message}`); return }
    }
    if (!finanza && f.preventivo?.trim() && Number(f.preventivo) !== prezzo?.preventivo) {
      const e = await supabase.rpc('b2c_intervento_prezzo', { p_id: r.data.id, p_prezzo: Number(f.preventivo) })
      if (e.error) { setBusy(false); setErr(`Prenotazione salvata, prezzo non salvato: ${e.error.message}`); return }
    }
    setBusy(false); onSaved()
  }

  return (
    <aside className="drawer" aria-label={i ? 'Scheda intervento' : 'Nuova prenotazione'}>
      <div className="row" style={{ justifyContent: 'space-between' }}><h1>{i ? i.paziente ?? 'Paziente non indicato' : 'Nuova prenotazione'}</h1><button className="btn ghost sm" onClick={onClose}>Chiudi</button></div>
      {i && fase && (
        <>
          <div className="row"><span className={FASE_CLASSE[fase]}>{FASE_NOME[fase]}</span><span className={pagamentoClasse(i.pagamento)}>{pagamentoNome(i.pagamento)}</span>{i.lead_id && <span className="badge">Collegato al lead</span>}{i.spostamenti > 0 && <span className="badge">Spostato {i.spostamenti} volte</span>}</div>
          {avvisi.length > 0 && <div className="banner warn" style={{ margin: 0 }}>Da verificare: {avvisi.join('; ')}.</div>}
          <div className="kv">
            <div><span>Data</span>{dt(i.inizio)} · {minuti(i)} minuti</div><div><span>Sede</span>{i.sede}</div>
            <div><span>Prestazione</span>{i.prestazione}</div><div><span>Chirurgo</span>{i.chirurghi.join(', ') || 'Non indicato'}</div>
            <div><span>Advisor</span>{i.advisor ?? 'Non indicato'}</div>
            {prezzo && <div><span>Preventivo</span>{euro(prezzo.preventivo)}</div>}
            {prezzo?.provvigione != null && <div><span>Provvigione</span>{euro(prezzo.provvigione)}</div>}
            {i.telefono && <div><span>Telefono</span><a href={`tel:${i.telefono}`}>{i.telefono}</a></div>}
            {i.email && <div><span>Email</span><a href={`mailto:${i.email}`}>{i.email}</a></div>}
            {i.motivo_annullamento && <div><span>Motivo annullamento</span>{i.motivo_annullamento}</div>}
          </div>
          {i.note && <div><h3>Note</h3>{i.note}</div>}
          <Economia i={i} />
        </>
      )}
      {err && <div className="banner" style={{ margin: 0 }}>{err}</div>}
      {i?.sync_stato === 'in_attesa' && <div className="banner info" style={{ margin: 0 }}>Modifica in invio a SurgyPro: di solito richiede meno di due minuti.</div>}
      {i?.sync_stato === 'errore' && <div className="banner" style={{ margin: 0 }}>SurgyPro non ha accettato l'ultima modifica: {i.sync_errore}. {i.rif_origine ? 'Sono tornati i dati di SurgyPro.' : 'La prenotazione esiste solo nel CRM: correggerla e salvare di nuovo.'}</div>}
      {scrive && (
        <details open={!i}>
          <summary style={{ cursor: 'pointer', fontWeight: 600, marginBottom: 10 }}>{i ? 'Modifica' : 'Dati della prenotazione'}</summary>
          <form className="grid" onSubmit={e => void salva(e)}>
            <div className="grid g2">
              {anagrafica && <>
                <label className="f">Nome<input name="nome" required defaultValue={nome} /></label>
                <label className="f">Cognome<input name="cognome" required defaultValue={cognome} /></label>
                <label className="f">Telefono<input name="telefono" defaultValue={i?.telefono ?? ''} /></label>
                <label className="f">Email<input name="email" type="email" defaultValue={i?.email ?? ''} /></label>
              </>}
              <label className="f">Sede<Select nome="sede" valore={i?.sede ?? ''} voci={elenchi.sedi} chiusa={collegato} lista="int-sedi" /></label>
              <label className="f">Prestazione<Select nome="prestazione" valore={i?.prestazione ?? ''} voci={elenchi.prestazioni} chiusa={collegato} lista="int-prestazioni" /></label>
              <label className="f">Chirurghi (separati da virgola)<input name="chirurghi" required={collegato} list="int-chirurghi" defaultValue={i?.chirurghi.join(', ') ?? ''} /></label>
              <label className="f">Inizio<input name="inizio" type="datetime-local" required defaultValue={i ? locale(i.inizio) : iniziale} /></label>
              <label className="f">Durata in minuti<input name="durata" type="number" min={15} step={5} required defaultValue={i ? minuti(i) : 90} /></label>
              <label className="f">Advisor<input name="advisor" list="int-advisor" required={!finanza} readOnly={!!advisor.operatore && !finanza} defaultValue={i?.advisor ?? advisor.operatore ?? ''} /></label>
              <label className="f">Stato<select name="stato" value={stato} onChange={e => setStato(e.target.value)}>{(i?.stato !== 'confermato' || !collegato) && <option value="bozza">Bozza</option>}{(gestisce || i?.stato === 'confermato') && <option value="confermato">Confermato</option>}<option value="annullato">Annullato</option></select></label>
              <label className="f">Pagamento<select name="pagamento" defaultValue={i?.pagamento ?? 'da_pagare'}>{PAGAMENTI.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
              {stato === 'annullato' && <label className="f">Motivo annullamento<input name="motivo" required defaultValue={i?.motivo_annullamento ?? ''} /></label>}
            </div>
            {gestisce && (
              <div className="grid g2">
                {euroCampo('preventivo', 'Preventivo (€)', i?.eco?.preventivo)}
                {euroCampo('costo_clinica', 'Costo clinica (€)', i?.eco?.costo_clinica)}
                {euroCampo('costo_protesi', 'Costo protesi (€)', i?.eco?.costo_protesi)}
                {euroCampo('costo_chirurgo', 'Compenso chirurgo (€)', i?.eco?.costo_chirurgo)}
                {!collegato && euroCampo('provvigione_advisor', 'Provvigione advisor (€)', i?.eco?.provvigione_advisor)}
              </div>
            )}
            {!gestisce && <p className="small muted" style={{ margin: 0 }}>La prenotazione resta in bozza finché un amministratore o un manager non la conferma.</p>}
            {!finanza && i?.stato !== 'confermato' && <div className="grid g2">{euroCampo('preventivo', 'Preventivo (€)', prezzo?.preventivo)}</div>}
            <label className="f">Note<textarea name="note" defaultValue={i?.note ?? ''} /></label>
            {avviso && <div className="banner warn" style={{ margin: 0 }}>Sovrapposizione: {avviso}.</div>}
            <div><button className="btn" disabled={busy}>{busy ? 'Salvataggio…' : avviso ? 'Salva comunque' : 'Salva'}</button></div>
          </form>
          <datalist id="int-sedi">{elenchi.sedi.map(x => <option key={x} value={x} />)}</datalist>
          <datalist id="int-prestazioni">{elenchi.prestazioni.map(x => <option key={x} value={x} />)}</datalist>
          <datalist id="int-chirurghi">{elenchi.chirurghi.map(x => <option key={x} value={x} />)}</datalist>
          <datalist id="int-advisor">{elenchi.advisor.map(x => <option key={x} value={x} />)}</datalist>
        </details>
      )}
    </aside>
  )
}
