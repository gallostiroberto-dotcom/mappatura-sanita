import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Head } from '../components/ui'
import { euro, nameOf, readSel, useRows, useRuolo } from '../lib/b2c'
import { num } from '../lib/format'
import { CAMPI_PAZIENTE, leggiConto, lista, pazienteCompleto, percento, primo, strDi, type Conto } from '../lib/preventivi'
import { supabase } from '../lib/supabase'

interface LeadMin { id: string; nome: string | null; cognome: string | null; telefono: string | null; email: string | null; sede: string | null; citta: string | null }
interface Prodotto { id: string; codice: string; nome: string; sede: string; prezzo: number | null; tipologia: string | null; attivo: boolean }
interface Medico { id: string; nome: string; attivo: boolean }
const LEAD_COLS = 'id,nome,cognome,telefono,email,sede,citta'
const pulisci = (q: string) => q.replace(/[%,()*\\]/g, ' ').trim()
const unisci = (p: Record<string, string>, l: LeadMin): Record<string, string> => ({ ...p, nome: p['nome'] || (l.nome ?? ''), cognome: p['cognome'] || (l.cognome ?? ''), email: p['email'] || (l.email ?? ''), telefono: p['telefono'] || (l.telefono ?? '') })
const numero = (v: string) => Math.max(0, Number(v.replace(',', '.')) || 0)

export default function B2CPreventivoForm() {
  const { id } = useParams()
  const [qs] = useSearchParams()
  const nav = useNavigate()
  const [sel] = useState(readSel)
  const { gestisce, scrive } = useRuolo()
  const prodotti = useRows<Prodotto>('b2c_prodotti', 'id,codice,nome,sede,prezzo,tipologia,attivo', 'nome')
  const medici = useRows<Medico>('b2c_medici', 'id,nome,attivo', 'nome')

  const [lead, setLead] = useState<LeadMin | null>(null)
  const [cerca, setCerca] = useState('')
  const [trovati, setTrovati] = useState<LeadMin[]>([])
  const [paz, setPaz] = useState<Record<string, string>>({})
  const [sede, setSede] = useState('')
  const [medico, setMedico] = useState('')
  const [codici, setCodici] = useState<string[]>([])
  const [filtro, setFiltro] = useState('')
  const [pct, setPct] = useState('0')
  const [eur, setEur] = useState('0')
  const [polizza, setPolizza] = useState(false)
  const [note, setNote] = useState('')
  const [conto, setConto] = useState<Conto | null>(null)
  const [errConto, setErrConto] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [salvo, setSalvo] = useState(false)
  const [pronto, setPronto] = useState(!id)

  // preventivo esistente
  useEffect(() => {
    if (!id) return
    let live = true
    void supabase.from('b2c_preventivi').select(`lead_id,medico_id,sede,paziente,stato,sconto_pct,sconto_eur,polizza_omaggio,note,b2c_preventivo_righe(codice,ordine),leads(${LEAD_COLS})`).eq('id', id).maybeSingle().then(r => {
      if (!live) return
      if (r.error || !r.data) { setErr(r.error?.message ?? 'Preventivo non trovato o non accessibile.'); return }
      const p = primo(r.data.paziente), l = primo(r.data.leads)
      if (l) setLead({ id: strDi(l, 'id'), nome: strDi(l, 'nome') || null, cognome: strDi(l, 'cognome') || null, telefono: strDi(l, 'telefono') || null, email: strDi(l, 'email') || null, sede: strDi(l, 'sede') || null, citta: strDi(l, 'citta') || null })
      setPaz(Object.fromEntries(CAMPI_PAZIENTE.map(([k]) => [k, strDi(p, k)])))
      setSede(r.data.sede); setMedico(r.data.medico_id ?? ''); setPct(String(r.data.sconto_pct)); setEur(String(r.data.sconto_eur)); setPolizza(r.data.polizza_omaggio); setNote(r.data.note ?? '')
      setCodici(lista(r.data.b2c_preventivo_righe).toSorted((a, b) => Number(a['ordine']) - Number(b['ordine'])).map(x => strDi(x, 'codice')))
      if (r.data.stato !== 'bozza' && r.data.stato !== 'da_approvare') setErr('Un preventivo già inviato non si modifica: annullalo e creane uno nuovo.')
      setPronto(true)
    })
    return () => { live = false }
  }, [id])

  // lead indicato dalla scheda lead
  const leadParam = qs.get('lead')
  useEffect(() => {
    if (id || !leadParam) return
    let live = true
    void supabase.from('leads').select(LEAD_COLS).eq('id', leadParam).maybeSingle().then(r => { const l = r.data; if (live && l) { setLead(l); setPaz(p => unisci(p, l)) } })
    return () => { live = false }
  }, [id, leadParam])

  // ricerca del lead
  useEffect(() => {
    const q = pulisci(cerca)
    if (lead || q.length < 2) return
    let live = true
    const t = setTimeout(() => {
      let x = supabase.from('leads').select(LEAD_COLS).or(`nome.ilike.%${q}%,cognome.ilike.%${q}%,telefono.ilike.%${q}%`).order('created_at', { ascending: false }).limit(8)
      if (sel.progetto) x = x.eq('progetto_id', sel.progetto)
      void x.then(r => { if (live) setTrovati(r.data ?? []) })
    }, 300)
    return () => { live = false; clearTimeout(t) }
  }, [cerca, lead, sel])

  function scegli(l: LeadMin) {
    setLead(l); setTrovati([]); setPaz(p => unisci(p, l))
  }

  const sedi = useMemo(() => [...new Set(prodotti.rows.filter(p => p.attivo).map(p => p.sede))].toSorted(), [prodotti.rows])
  const delSede = useMemo(() => prodotti.rows.filter(p => p.attivo && p.prezzo != null && p.sede === sede), [prodotti.rows, sede])
  const visibili = delSede.filter(p => !filtro.trim() || p.nome.toLowerCase().includes(filtro.trim().toLowerCase()) || codici.includes(p.codice))
  const scelti = codici.map(c => delSede.find(p => p.codice === c)).filter(p => p !== undefined)
  function cambiaSede(s: string) { setSede(s); setCodici([]); setConto(null) }
  const toggle = (c: string) => setCodici(x => (x.includes(c) ? x.filter(y => y !== c) : [...x, c]))

  // riepilogo: lo calcola il database, con 300 ms di attesa
  useEffect(() => {
    if (!sel.progetto || !sede || !codici.length) return
    let live = true
    const t = setTimeout(() => {
      void supabase.rpc('b2c_preventivo_calcola', { p: sel.progetto, p_sede: sede, p_codici: codici, p_pct: numero(pct), p_eur: numero(eur), p_polizza: polizza }).then(r => {
        if (!live) return
        const c = r.error ? null : leggiConto(r.data)
        setConto(c); setErrConto(r.error ? r.error.message : c ? null : 'Risposta del calcolo non leggibile.')
      })
    }, 300)
    return () => { live = false; clearTimeout(t) }
  }, [sel, sede, codici, pct, eur, polizza])
  const riepilogo = codici.length && sede ? conto : null
  const erroreCalcolo = codici.length && sede ? errConto : null

  async function salva() {
    if (!lead) { setErr('Scegli il lead a cui intestare il preventivo.'); return }
    if (!(paz['nome'] ?? '').trim() || !(paz['cognome'] ?? '').trim()) { setErr('Per salvare la bozza servono almeno nome e cognome del paziente.'); return }
    if (!sede || !codici.length) { setErr('Scegli la sede e almeno un intervento.'); return }
    setSalvo(true)
    const { error } = await supabase.rpc('b2c_preventivo_salva', { p_id: id ?? null, p_lead: lead.id, p_medico: medico || null, p_sede: sede, p_codici: codici, p_pct: numero(pct), p_eur: numero(eur), p_polizza: polizza,
      p_paziente: Object.fromEntries(CAMPI_PAZIENTE.map(([k]) => [k, (paz[k] ?? '').trim()])), p_note: note.trim() || null })
    setSalvo(false)
    if (error) { setErr(error.message); return }
    void nav('/preventivi')
  }

  if (!sel.progetto) return <><Head title="Preventivo" /><div className="card empty">Scegli un progetto dal contesto.</div></>
  if (!scrive) return <><Head title="Preventivo" /><div className="card empty">Il tuo ruolo non consente di creare preventivi.</div></>
  const completo = pazienteCompleto(paz)
  return (
    <>
      <Head title={id ? 'Modifica preventivo' : 'Nuovo preventivo'} sub="Prezzi, sconti e margini sono calcolati dal database: il riepilogo a destra si aggiorna a ogni modifica.">
        <Link className="btn ghost" to="/preventivi">Torna all'elenco</Link>
      </Head>
      {err && !pronto && <div className="banner" role="alert">{err}</div>}
      {!pronto ? <div className="card empty">Caricamento…</div> : (
        <div className="grid g23" data-testid="prev-form">
          <div>
            <div className="card" style={{ marginBottom: 14 }}>
              <h2>1. Paziente</h2>
              {lead ? (
                <p className="row" style={{ marginTop: 0 }}><span>Lead: <b>{nameOf(lead)}</b>{lead.citta ?? lead.sede ? ` · ${lead.citta ?? lead.sede}` : ''}</span>{!id && <button className="btn ghost sm" onClick={() => { setLead(null); setCerca('') }}>Cambia lead</button>}</p>
              ) : (
                <div style={{ marginBottom: 12 }}>
                  <input type="search" style={{ width: '100%' }} placeholder="Cerca il lead per nome, cognome o telefono" aria-label="Cerca lead" value={cerca} onChange={e => setCerca(e.target.value)} />
                  {pulisci(cerca).length >= 2 && <div className="scelte" data-testid="lead-trovati">
                    {trovati.map(l => <button key={l.id} className="btn ghost sm" onClick={() => scegli(l)}>{nameOf(l)}{l.telefono ? ` · ${l.telefono}` : ''}</button>)}
                    {!trovati.length && <span className="small muted">Nessun lead trovato.</span>}
                  </div>}
                </div>
              )}
              <div className="form-grid">
                {CAMPI_PAZIENTE.map(([k, l, t]) => <label className="f" key={k}>{l}<input type={t} name={k} value={paz[k] ?? ''} onChange={e => setPaz(p => ({ ...p, [k]: e.target.value }))} /></label>)}
              </div>
              <p className="small muted" style={{ margin: '10px 0 0' }}>{completo ? 'Dati completi per l\'invio.' : 'Per la bozza bastano nome e cognome; per l\'invio servono tutti i campi.'}</p>
            </div>
            <div className="card" style={{ marginBottom: 14 }}>
              <h2>2. Sede e chirurgo</h2>
              <div className="form-grid">
                <label className="f">Sede<select name="sede" value={sede} onChange={e => cambiaSede(e.target.value)}><option value="">Scegli la sede</option>{sedi.map(s => <option key={s}>{s}</option>)}</select></label>
                <label className="f">Chirurgo<select name="medico" value={medico} onChange={e => setMedico(e.target.value)}><option value="">Da definire</option>{medici.rows.filter(m => m.attivo || m.id === medico).map(m => <option key={m.id} value={m.id}>{m.nome}</option>)}</select></label>
              </div>
            </div>
            <div className="card" style={{ marginBottom: 14 }}>
              <h2>3. Interventi{codici.length ? ` · ${num(codici.length)} scelti` : ''}</h2>
              {!sede ? <p className="muted" style={{ margin: 0 }}>Scegli prima la sede: il listino cambia da sede a sede.</p> : (
                <>
                  <input type="search" style={{ width: '100%', marginBottom: 8 }} placeholder="Filtra gli interventi" aria-label="Filtra interventi" value={filtro} onChange={e => setFiltro(e.target.value)} />
                  <div className="scelta-lista" data-testid="interventi">
                    {visibili.map(p => (
                      <label key={p.id} className={codici.includes(p.codice) ? 'on' : ''}><input type="checkbox" checked={codici.includes(p.codice)} onChange={() => toggle(p.codice)} /><span>{p.nome}</span><span className="num">{euro(p.prezzo)}</span></label>
                    ))}
                    {!visibili.length && <span className="small muted">{prodotti.loading ? 'Caricamento…' : 'Nessun intervento per questa sede.'}</span>}
                  </div>
                </>
              )}
            </div>
            <div className="card">
              <h2>4. Sconto e note</h2>
              <div className="form-grid">
                <label className="f">Sconto in percentuale<input name="pct" inputMode="decimal" value={pct} onChange={e => setPct(e.target.value)} /></label>
                <label className="f">Sconto in euro<input name="eur" inputMode="decimal" value={eur} onChange={e => setEur(e.target.value)} /></label>
                <label className="row"><input type="checkbox" checked={polizza} onChange={e => setPolizza(e.target.checked)} /> Polizza in omaggio</label>
              </div>
              <label className="f" style={{ marginTop: 12 }}>Note<textarea name="note" rows={3} value={note} onChange={e => setNote(e.target.value)} /></label>
            </div>
          </div>
          <aside className="card riepilogo" data-testid="prev-riepilogo">
            <h2>Riepilogo</h2>
            {scelti.map(p => <div className="rr" key={p.id}><span>{p.nome}</span><span className="num">{euro(p.prezzo)}</span></div>)}
            {!scelti.length && <p className="muted" style={{ marginTop: 0 }}>Nessun intervento scelto.</p>}
            {erroreCalcolo && <div className="banner" role="alert">{erroreCalcolo}</div>}
            {riepilogo && (
              <>
                <div className="rr tot"><span>Listino</span><span className="num">{euro(riepilogo.listino)}</span></div>
                {riepilogo.sconto > 0 && <div className="rr"><span>Sconto</span><span className="num">− {euro(riepilogo.sconto)}</span></div>}
                <div className="rr grande"><span>Totale</span><span className="num" data-testid="prev-totale">{euro(riepilogo.totale)}</span></div>
                <p style={{ margin: '10px 0' }}><span className={`badge ${riepilogo.approvazione ? 'warn' : 'ok'}`} data-testid="prev-semaforo">{riepilogo.approvazione ? 'Serve l\'approvazione di un responsabile' : 'Inviabile senza approvazione'}</span></p>
                {gestisce && riepilogo.margine != null && (
                  <div data-testid="prev-costi">
                    <h3>Costi e margine</h3>
                    <div className="rr"><span>Sala e notte · {num(riepilogo.ore)} ore{riepilogo.oltre_fascia ? ' (oltre la fascia massima)' : ''}</span><span className="num">{euro(riepilogo.costo_sala)}</span></div>
                    <div className="rr"><span>Chirurgo</span><span className="num">{euro(riepilogo.costo_chirurgo)}</span></div>
                    <div className="rr"><span>Protesi</span><span className="num">{euro(riepilogo.costo_protesi)}</span></div>
                    <div className="rr"><span>Altro</span><span className="num">{euro(riepilogo.costo_altro)}</span></div>
                    <div className="rr tot"><span>Margine</span><span className="num" data-testid="prev-margine">{euro(riepilogo.margine)} · {percento(riepilogo.margine_pct)}</span></div>
                  </div>
                )}
              </>
            )}
            {err && <div className="banner" role="alert" data-testid="prev-errore" style={{ marginTop: 14, marginBottom: 0 }}>{err}</div>}
            <button className="btn" style={{ width: '100%', marginTop: 14 }} disabled={salvo || !riepilogo} onClick={() => void salva()}>{salvo ? 'Salvataggio…' : riepilogo?.approvazione ? 'Salva e manda in approvazione' : 'Salva bozza'}</button>
          </aside>
        </div>
      )}
    </>
  )
}
