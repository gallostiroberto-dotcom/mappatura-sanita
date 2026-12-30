import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Head } from '../components/ui'
import { dt } from '../lib/b2c'
import { CAMPI_BRIEF, ESITI, STATI_CAMP, briefDi, clsCamp, clsEsito, leggiConformita, leggiPiano, leggiRilievi } from '../lib/campagne'
import { euro } from '../lib/b2c'
import { formStrings } from '../lib/forms'
import { funzione, isRec, strDi } from '../lib/preventivi'
import { supabase } from '../lib/supabase'

interface Camp { id: string; nome: string; stato: string; brief: unknown; piano: unknown; conformita: unknown; approvata_at: string | null }
interface Variante { id: string; ordine: number; formato: string; angolo: string; titolo: string; testo: string; descrizione: string; cta: string; prompt_immagine: string; script_video: string; esito_conformita: string | null; rilievi: unknown; stato: string; immagine_path: string | null }
interface Evento { id: string; agente: string; esito: string; dettaglio: string | null; at: string }
const PASSI: [string, string, string][] = [
  ['strategia', '1. Strategia', 'Legge il brief e prepara piano, pubblico, budget, modulo contatti e angoli di comunicazione.'],
  ['testi', '2. Annunci', 'Scrive gli annunci statici e video con la descrizione delle immagini e gli script.'],
  ['conformita', '3. Conformità', 'Controlla ogni annuncio rispetto alle regole sulla pubblicità sanitaria e alle regole di Meta.'],
]
const AGENTI: Record<string, string> = { strategia: 'Strategia', testi: 'Annunci', conformita: 'Conformità', approvazione: 'Approvazione', immagine: 'Immagine' }

/** Una campagna: brief, lavoro degli agenti un passo alla volta, scelta degli annunci e approvazione finale di una persona. */
export default function B2CCampagna() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const [c, setC] = useState<Camp | null>(null)
  const [varianti, setVarianti] = useState<Variante[]>([])
  const [eventi, setEventi] = useState<Evento[]>([])
  const [pronto, setPronto] = useState(false)
  const [inCorso, setInCorso] = useState<string | null>(null)
  const [modifica, setModifica] = useState<string | null>(null)
  const [link, setLink] = useState<Record<string, string>>({})
  const [disegno, setDisegno] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ err: boolean; text: string } | null>(null)

  const carica = useCallback(async () => {
    const [a, b, e] = await Promise.all([
      supabase.from('b2c_campagne').select('id,nome,stato,brief,piano,conformita,approvata_at').eq('id', id).maybeSingle<Camp>(),
      supabase.from('b2c_campagna_varianti').select('id,ordine,formato,angolo,titolo,testo,descrizione,cta,prompt_immagine,script_video,esito_conformita,rilievi,stato,immagine_path').eq('campagna_id', id).order('ordine').returns<Variante[]>(),
      supabase.from('b2c_campagna_eventi').select('id,agente,esito,dettaglio,at').eq('campagna_id', id).order('at', { ascending: false }).limit(12).returns<Evento[]>(),
    ])
    setC(a.data ?? null); setVarianti(b.data ?? []); setEventi(e.data ?? []); setPronto(true)
    if ((b.data ?? []).some(v => v.immagine_path)) {
      const r = await funzione('campagne-immagini', { id, azione: 'link' })
      const l = r.dati['link']
      if (r.ok && isRec(l)) setLink(Object.fromEntries(Object.entries(l).filter((x): x is [string, string] => typeof x[1] === 'string')))
    }
  }, [id])
  useEffect(() => { let live = true; void Promise.resolve().then(() => { if (live) void carica() }); return () => { live = false } }, [carica])

  async function esegui(azione: string) {
    setInCorso(azione); setMsg(null)
    const { ok, dati } = await funzione('campagne-agenti', { id, azione })
    setInCorso(null)
    const avviso = strDi(dati, 'avviso')
    setMsg(ok ? (avviso ? { err: true, text: avviso } : { err: false, text: 'Passo completato.' }) : { err: true, text: strDi(dati, 'error') || 'Passo non riuscito.' })
    void carica()
  }
  async function genera(v: Variante, formato: string) {
    setDisegno(v.id); setMsg(null)
    const { ok, dati } = await funzione('campagne-immagini', { id: v.id, azione: 'genera', formato })
    setDisegno(null)
    setMsg(ok ? { err: false, text: `Immagine dell'annuncio ${v.ordine} generata: guardala prima di scegliere l'annuncio.` } : { err: true, text: strDi(dati, 'error') || 'Immagine non generata.' })
    void carica()
  }
  async function scegli(v: Variante, stato: string) {
    const { error } = await supabase.from('b2c_campagna_varianti').update({ stato }).eq('id', v.id)
    if (error) setMsg({ err: true, text: error.message })
    void carica()
  }
  async function salvaVariante(e: FormEvent<HTMLFormElement>, v: Variante) {
    e.preventDefault()
    const f = formStrings(e.currentTarget)
    const { error } = await supabase.from('b2c_campagna_varianti').update({ titolo: f['titolo'] ?? '', testo: f['testo'] ?? '', descrizione: f['descrizione'] ?? '', prompt_immagine: f['prompt_immagine'] ?? '' }).eq('id', v.id)
    setMsg(error ? { err: true, text: error.message } : { err: false, text: 'Annuncio modificato: ripeti il controllo di conformità prima di approvare.' })
    if (!error) setModifica(null)
    void carica()
  }
  async function approva() {
    if (!window.confirm('Approvare la campagna con gli annunci scelti? L\'approvazione resta registrata a tuo nome.')) return
    const { error } = await supabase.rpc('b2c_campagna_approva', { p_id: id })
    setMsg(error ? { err: true, text: error.message } : { err: false, text: 'Campagna approvata.' })
    void carica()
  }
  async function elimina() {
    if (!window.confirm('Eliminare la campagna con piano e annunci?')) return
    const { error } = await supabase.from('b2c_campagne').delete().eq('id', id)
    if (error) { setMsg({ err: true, text: error.message }); return }
    void nav('/campagne')
  }

  if (!pronto) return <><Head title="Campagna" /><div className="card empty">Caricamento…</div></>
  if (!c) return <><Head title="Campagna"><Link className="btn ghost" to="/campagne">Torna all'elenco</Link></Head><div className="card empty">Campagna non trovata o non accessibile.</div></>
  const brief = briefDi(c.brief), piano = leggiPiano(c.piano), conf = leggiConformita(c.conformita)
  const approvate = varianti.filter(v => v.stato === 'approvata')
  const fatto: Record<string, boolean> = { strategia: !!piano, testi: varianti.length > 0, conformita: !!conf }
  const bloccato: Record<string, boolean> = { strategia: false, testi: !piano, conformita: !varianti.length }
  const chiusa = c.stato === 'pubblicata'

  return (
    <>
      <Head title={c.nome} sub={<><span className={`badge ${clsCamp(c.stato)}`} data-testid="camp-stato">{STATI_CAMP[c.stato] ?? c.stato}</span>{c.approvata_at ? ` · approvata il ${dt(c.approvata_at)}` : ''}</>}>
        <Link className="btn ghost" to="/campagne">Torna all'elenco</Link>
        {!chiusa && <button className="btn ghost" onClick={() => void elimina()}>Elimina</button>}
      </Head>
      {msg && <div className={`banner ${msg.err ? '' : 'info'}`} role="status" data-testid="camp-msg">{msg.text}</div>}

      <div className="camp-passi" data-testid="camp-passi">
        {PASSI.map(([k, titolo, cosa]) => (
          <div className="card" key={k}>
            <h2>{titolo} {fatto[k] && <span className="badge ok">Fatto</span>}</h2>
            <p className="small muted">{cosa}</p>
            <button className={fatto[k] ? 'btn ghost' : 'btn'} disabled={chiusa || inCorso !== null || bloccato[k]} onClick={() => void esegui(k)}>{inCorso === k ? 'Al lavoro, circa un minuto…' : fatto[k] ? 'Rifai' : 'Avvia'}</button>
          </div>
        ))}
        <div className="card">
          <h2>4. Approvazione {c.stato === 'approvata' && <span className="badge ok">Fatto</span>}</h2>
          <p className="small muted">Scegli gli annunci da tenere, poi approva. {approvate.length} annunci scelti.</p>
          <button className="btn" disabled={c.stato !== 'da_approvare' || !approvate.length} onClick={() => void approva()}>Approva la campagna</button>
        </div>
      </div>
      {c.stato === 'approvata' && <div className="banner info">Campagna approvata. La pubblicazione su Meta (creazione in pausa nell'account pubblicitario) e la generazione di immagini e video si attivano quando l'account pubblicitario e le chiavi dei servizi sono collegati.</div>}

      <div className="grid g23">
        <div>
          {piano && (
            <div className="card" style={{ marginBottom: 14 }} data-testid="camp-piano">
              <h2>Piano</h2>
              <p>{piano.sintesi}</p>
              <div className="rr"><span>Obiettivo su Meta</span><span>{piano.obiettivo}</span></div>
              <div className="rr"><span>Budget</span><span className="num">{euro(piano.giornaliero)} al giorno · {piano.durata} giorni · {euro(piano.totale)}</span></div>
              {piano.notaBudget && <p className="small muted">{piano.notaBudget}</p>}
              <h3 style={{ marginTop: 14 }}>Gruppi di inserzioni</h3>
              <div className="tablewrap"><table><thead><tr><th>Gruppo</th><th>Pubblico</th><th>Posizionamenti</th><th className="right">Budget</th></tr></thead>
                <tbody>{piano.struttura.map(g => <tr key={g.gruppo}><td><b>{g.gruppo}</b></td><td>{g.pubblico}</td><td>{g.posizionamenti}</td><td className="right num">{g.quota}%</td></tr>)}</tbody></table></div>
              <h3 style={{ marginTop: 14 }}>Modulo contatti · {piano.moduloTitolo}</h3>
              <p className="small">{piano.moduloIntro}</p>
              <ol className="camp-lista">{piano.domande.map(q => <li key={q.testo}>{q.testo}{q.opzioni.length ? <span className="muted"> · {q.opzioni.join(' / ')}</span> : null}</li>)}</ol>
              {piano.informativa && <p className="small muted">Informativa: {piano.informativa}</p>}
              <h3 style={{ marginTop: 14 }}>Cosa controllare nei primi 7 giorni</h3>
              <ul className="camp-lista">{piano.misure.map(m => <li key={m}>{m}</li>)}</ul>
              {piano.aperte.length > 0 && <div className="banner warn" style={{ marginTop: 12, marginBottom: 0 }}><b>Da confermare prima di procedere</b><ul className="camp-lista">{piano.aperte.map(m => <li key={m}>{m}</li>)}</ul></div>}
            </div>
          )}
          {conf && (
            <div className="card" style={{ marginBottom: 14 }} data-testid="camp-conformita">
              <h2>Controllo di conformità</h2>
              <p>{conf.giudizio}</p>
              {conf.generali.length > 0 && <ul className="camp-lista">{conf.generali.map(m => <li key={m}>{m}</li>)}</ul>}
              <p className="small muted">Controllo automatico: riduce il rischio, non sostituisce la verifica del direttore sanitario.</p>
            </div>
          )}
          {varianti.map(v => (
            <div className={`card camp-ann ${v.stato}`} key={v.id} style={{ marginBottom: 14 }} data-testid="camp-annuncio">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <h2 style={{ margin: 0 }}>Annuncio {v.ordine} · {v.formato === 'video' ? 'Video' : 'Immagine'}</h2>
                <span className="row">
                  {v.esito_conformita ? <span className={`badge ${clsEsito(v.esito_conformita)}`}>{ESITI[v.esito_conformita] ?? v.esito_conformita}</span> : <span className="badge">Non controllato</span>}
                  {v.stato !== 'proposta' && <span className={`badge ${v.stato === 'approvata' ? 'ok' : ''}`}>{v.stato === 'approvata' ? 'Scelto' : 'Scartato'}</span>}
                </span>
              </div>
              <p className="small muted">Angolo: {v.angolo}</p>
              {modifica === v.id ? (
                <form className="firma-form" onSubmit={e => void salvaVariante(e, v)}>
                  <label>Titolo<input name="titolo" defaultValue={v.titolo} required maxLength={60} /></label>
                  <label>Testo<textarea name="testo" defaultValue={v.testo} required rows={6} maxLength={900} /></label>
                  <label>Descrizione<input name="descrizione" defaultValue={v.descrizione} maxLength={60} /></label>
                  <label>Descrizione dell'immagine<textarea name="prompt_immagine" defaultValue={v.prompt_immagine} rows={4} maxLength={1500} /></label>
                  <div className="row"><button className="btn sm">Salva</button><button type="button" className="btn ghost sm" onClick={() => setModifica(null)}>Annulla</button></div>
                </form>
              ) : (
                <>
                  <p><b>{v.titolo}</b></p>
                  <p className="camp-testo">{v.testo}</p>
                  <p className="small muted">{v.descrizione}{v.cta ? ` · pulsante: ${v.cta}` : ''}</p>
                  <h3>Immagine</h3><p className="small">{v.prompt_immagine}</p>
                  {link[v.id] && <img className="camp-img" src={link[v.id]} alt={`Immagine dell'annuncio ${v.ordine}`} data-testid="camp-img" />}
                  {!chiusa && (
                    <form className="row" style={{ marginBottom: 10 }} onSubmit={e => { e.preventDefault(); void genera(v, formStrings(e.currentTarget)['formato'] ?? 'quadrato') }}>
                      <select name="formato" aria-label="Formato dell'immagine" defaultValue="quadrato"><option value="quadrato">Quadrata (feed)</option><option value="verticale">Verticale (storie e reel)</option><option value="orizzontale">Orizzontale</option></select>
                      <button className="btn ghost sm" disabled={disegno !== null}>{disegno === v.id ? 'Generazione, circa un minuto…' : v.immagine_path ? 'Rigenera immagine' : 'Genera immagine'}</button>
                    </form>
                  )}
                  {v.script_video && <><h3>Script del video</h3><p className="small camp-testo">{v.script_video}</p></>}
                </>
              )}
              {leggiRilievi(v.rilievi).length > 0 && (
                <div className="banner warn" style={{ marginBottom: 10 }}>
                  {leggiRilievi(v.rilievi).map(r => <p key={strDi(r, 'problema')} style={{ margin: '0 0 6px' }}><b>{strDi(r, 'regola')}</b>: {strDi(r, 'problema')} <i>Correzione: {strDi(r, 'correzione')}</i></p>)}
                </div>
              )}
              {!chiusa && modifica !== v.id && (
                <div className="row">
                  {v.stato !== 'approvata' && <button className="btn sm" disabled={v.esito_conformita !== 'ok'} title={v.esito_conformita === 'ok' ? undefined : 'Si scelgono solo annunci conformi'} onClick={() => void scegli(v, 'approvata')}>Scegli</button>}
                  {v.stato !== 'scartata' && <button className="btn ghost sm" onClick={() => void scegli(v, 'scartata')}>Scarta</button>}
                  {v.stato !== 'proposta' && <button className="btn ghost sm" onClick={() => void scegli(v, 'proposta')}>Rimetti tra le proposte</button>}
                  <button className="btn ghost sm" onClick={() => setModifica(v.id)}>Modifica il testo</button>
                </div>
              )}
            </div>
          ))}
          {!piano && <div className="card empty">Avvia il primo passo: l'agente di strategia legge il brief e prepara il piano.</div>}
        </div>
        <aside>
          <div className="card" style={{ marginBottom: 14 }} data-testid="camp-brief-letto">
            <h2>Brief</h2>
            {CAMPI_BRIEF.filter(([k]) => brief[k]).map(([k, l]) => <div key={k} style={{ marginBottom: 8 }}><div className="small muted">{l}</div><div>{brief[k]}</div></div>)}
          </div>
          <div className="card">
            <h2>Registro</h2>
            {eventi.map(e => <div className="rr" key={e.id}><span>{AGENTI[e.agente] ?? e.agente} · <span className={e.esito === 'ok' ? '' : 'muted'}>{e.dettaglio ?? e.esito}</span></span><span className="small muted nowrap">{dt(e.at)}</span></div>)}
            {!eventi.length && <p className="small muted">Ancora nessun passo eseguito.</p>}
          </div>
        </aside>
      </div>
    </>
  )
}
