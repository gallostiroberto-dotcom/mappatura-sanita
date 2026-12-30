import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Head } from '../components/ui'
import { readSel, useRuolo } from '../lib/b2c'
import { num } from '../lib/format'
import { formStrings } from '../lib/forms'
import { supabase } from '../lib/supabase'

interface Regole { margine_min: number; quota_sconto_chirurgo: number; sconto_eur_max: number; costo_ambulatoriale: number; costo_polizza: number; quota_polizza_chirurgo: number; arrotondamento: number; validita_giorni: number; caparra: number; contratto_versione: string; contratto_html: string | null }
interface Costo { codice_base: string; tipo: string; durata_h: number; costo_chirurgo: number; costo_protesi: number; costo_altro: number; scontabile: boolean }
interface Tariffa { sede: string; tipo: string; ore: number; costo: number }
const R_COLS = 'margine_min,quota_sconto_chirurgo,sconto_eur_max,costo_ambulatoriale,costo_polizza,quota_polizza_chirurgo,arrotondamento,validita_giorni,caparra,contratto_versione,contratto_html'
const CAMPI_REGOLE: [keyof Regole, string][] = [['margine_min', 'Margine minimo senza approvazione (%)'], ['sconto_eur_max', 'Sconto in euro massimo senza approvazione'], ['quota_sconto_chirurgo', 'Quota dello sconto a carico del chirurgo (da 0 a 1)'],
  ['costo_ambulatoriale', 'Costo clinica per intervento ambulatoriale (€)'], ['costo_polizza', 'Costo della polizza in omaggio (€)'], ['quota_polizza_chirurgo', 'Quota della polizza a carico del chirurgo (da 0 a 1)'],
  ['arrotondamento', 'Arrotondamento del prezzo scontato (€)'], ['validita_giorni', 'Validità dell\'offerta (giorni)'], ['caparra', 'Caparra confirmatoria (€)']]
const TIPI = ['ricovero', 'ambulatoriale', 'notte', 'accessorio']
const n0 = (v: string | undefined) => Math.max(0, Number((v ?? '').replace(',', '.')) || 0)

export default function B2CPreventiviImpostazioni() {
  const [sel] = useState(readSel)
  const { gestisce } = useRuolo()
  const [regole, setRegole] = useState<Regole | null>(null)
  const [costi, setCosti] = useState<Costo[]>([])
  const [tariffe, setTariffe] = useState<Tariffa[]>([])
  const [msg, setMsg] = useState<{ err: boolean; text: string } | null>(null)
  const p = sel.progetto

  const reload = useCallback(async () => {
    if (!p) return
    const [r, c, t] = await Promise.all([
      supabase.from('b2c_preventivi_regole').select(R_COLS).eq('progetto_id', p).maybeSingle(),
      supabase.from('b2c_costi_prestazione').select('codice_base,tipo,durata_h,costo_chirurgo,costo_protesi,costo_altro,scontabile').eq('progetto_id', p).order('codice_base'),
      supabase.from('b2c_tariffe_sala').select('sede,tipo,ore,costo').eq('progetto_id', p).order('sede').order('tipo', { ascending: false }).order('ore'),
    ])
    const e = r.error ?? c.error ?? t.error
    if (e) setMsg({ err: true, text: e.message })
    setRegole(r.data); setCosti(c.data ?? []); setTariffe(t.data ?? [])
  }, [p])
  useEffect(() => { void reload() }, [reload])

  const fatto = async (q: PromiseLike<{ error: { message: string } | null }>, ok: string) => { const { error } = await q; setMsg(error ? { err: true, text: error.message } : { err: false, text: ok }); await reload() }
  function salvaRegole(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = formStrings(e.currentTarget)
    void fatto(supabase.from('b2c_preventivi_regole').update(Object.fromEntries(CAMPI_REGOLE.map(([k]) => [k, n0(f[k])]))).eq('progetto_id', p), 'Regole salvate.')
  }
  function salvaContratto(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = formStrings(e.currentTarget)
    const versione = (f['contratto_versione'] ?? '').trim() || 'da-validare'
    if (versione !== 'da-validare' && !window.confirm(`Con la versione "${versione}" il contratto risulta validato e i preventivi diventano inviabili ai pazienti. Confermi che il testo è stato approvato dal legale?`)) return
    void fatto(supabase.from('b2c_preventivi_regole').update({ contratto_versione: versione, contratto_html: (f['contratto_html'] ?? '').trim() || null }).eq('progetto_id', p), versione === 'da-validare' ? 'Bozza del contratto salvata: l\'invio resta bloccato.' : `Contratto salvato come versione ${versione}.`)
  }
  const updCosto = (c: Costo, patch: Partial<Costo>) => fatto(supabase.from('b2c_costi_prestazione').update(patch).eq('progetto_id', p).eq('codice_base', c.codice_base), `Costi di ${c.codice_base} aggiornati.`)
  const updTariffa = (t: Tariffa, costo: number) => fatto(supabase.from('b2c_tariffe_sala').update({ costo }).eq('progetto_id', p).eq('sede', t.sede).eq('tipo', t.tipo).eq('ore', t.ore), `Tariffa di ${t.sede} aggiornata.`)
  const delTariffa = (t: Tariffa) => { if (window.confirm(`Eliminare la fascia ${t.tipo === 'notte' ? 'notte' : `${t.ore} ore`} di ${t.sede}?`)) void fatto(supabase.from('b2c_tariffe_sala').delete().eq('progetto_id', p).eq('sede', t.sede).eq('tipo', t.tipo).eq('ore', t.ore), 'Fascia eliminata.') }
  function addTariffa(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const el = e.currentTarget, f = formStrings(el)
    const sede = (f['sede'] ?? '').trim(); if (!sede) return
    const tipo = f['tipo'] === 'notte' ? 'notte' : 'sala'
    void fatto(supabase.from('b2c_tariffe_sala').insert({ progetto_id: p, sede, tipo, ore: tipo === 'notte' ? 0 : n0(f['ore']), costo: n0(f['costo']) }), 'Fascia aggiunta.'); el.reset()
  }
  const numCell = (c: Costo, k: 'durata_h' | 'costo_chirurgo' | 'costo_protesi' | 'costo_altro', etichetta: string) => (
    <td className="right"><input className="stretto" inputMode="decimal" defaultValue={c[k]} aria-label={`${etichetta} di ${c.codice_base}`} onBlur={e => { const v = n0(e.target.value); if (v !== c[k]) void updCosto(c, { [k]: v }) }} /></td>
  )

  if (!p) return <><Head title="Impostazioni preventivi" /><div className="card empty">Scegli un progetto dal contesto.</div></>
  if (!gestisce) return <><Head title="Impostazioni preventivi" /><div className="card empty">Sezione riservata a chi gestisce il progetto.</div></>
  const validato = regole != null && regole.contratto_html != null && regole.contratto_versione !== 'da-validare'
  return (
    <>
      <Head title="Impostazioni preventivi" sub="Regole di calcolo, costi riservati, tariffe di sala e testo del contratto."><Link className="btn ghost" to="/preventivi">Torna ai preventivi</Link></Head>
      {msg && <div className={`banner ${msg.err ? '' : 'info'}`} role="status">{msg.text}</div>}
      {!regole ? <div className="card empty">Regole non ancora configurate per questo progetto.</div> : (
        <>
          <div className="card" style={{ marginBottom: 14 }} data-testid="prev-regole">
            <h2>Regole</h2>
            <form className="form-grid" key={JSON.stringify(regole, CAMPI_REGOLE.map(([k]) => k))} onSubmit={salvaRegole}>
              {CAMPI_REGOLE.map(([k, l]) => <label className="f" key={k}>{l}<input name={k} inputMode="decimal" defaultValue={regole[k] ?? ''} /></label>)}
              <div className="row"><button className="btn">Salva regole</button></div>
            </form>
          </div>
          <div className="card" style={{ marginBottom: 14 }} data-testid="prev-contratto">
            <h2>Contratto <span className={`badge ${validato ? 'ok' : 'warn'}`}>{validato ? `Validato · versione ${regole.contratto_versione}` : 'Non validato: invio bloccato'}</span></h2>
            <form onSubmit={salvaContratto} key={`${regole.contratto_versione}|${(regole.contratto_html ?? '').length}`}>
              <label className="f" style={{ maxWidth: 320 }}>Versione<input name="contratto_versione" defaultValue={regole.contratto_versione} maxLength={40} /></label>
              <label className="f" style={{ marginTop: 10 }}>Testo con segnaposto<textarea name="contratto_html" rows={16} defaultValue={regole.contratto_html ?? ''} /></label>
              <p className="small muted">Finché la versione resta "da-validare" o il testo è vuoto, nessun preventivo può essere inviato. Cambia la versione solo dopo l'approvazione del legale. Segnaposto: {'{{PAZIENTE_NOME}}'}, {'{{PAZIENTE_CF}}'}, {'{{PAZIENTE_NASCITA}}'}, {'{{PAZIENTE_LUOGO_NASCITA}}'}, {'{{PAZIENTE_RESIDENZA}}'}, {'{{FORNITORE_LEGALE}}'}, {'{{FORNITORE_LEGALE_CF}}'}, {'{{IBAN}}'}.</p>
              <button className="btn">Salva contratto</button>
            </form>
          </div>
        </>
      )}
      <div className="card" style={{ marginBottom: 14 }} data-testid="prev-costi-tab">
        <h2>Costi per prestazione · {num(costi.length)}</h2>
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead><tr><th>Prestazione</th><th>Tipo</th><th className="right">Durata (ore)</th><th className="right">Chirurgo</th><th className="right">Protesi</th><th className="right">Altro</th><th>Scontabile</th></tr></thead>
            <tbody>
              {costi.map(c => (
                <tr key={c.codice_base}>
                  <td><b>{c.codice_base}</b></td>
                  <td><select value={c.tipo} aria-label={`Tipo di ${c.codice_base}`} onChange={e => void updCosto(c, { tipo: e.target.value })}>{TIPI.map(t => <option key={t}>{t}</option>)}</select></td>
                  {numCell(c, 'durata_h', 'Durata')}{numCell(c, 'costo_chirurgo', 'Costo chirurgo')}{numCell(c, 'costo_protesi', 'Costo protesi')}{numCell(c, 'costo_altro', 'Altri costi')}
                  <td><input type="checkbox" checked={c.scontabile} aria-label={`${c.codice_base} scontabile`} onChange={e => void updCosto(c, { scontabile: e.target.checked })} /></td>
                </tr>
              ))}
              {!costi.length && <tr><td colSpan={7} className="empty">Nessun costo configurato.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card" data-testid="prev-tariffe">
        <h2>Tariffe di sala e notte · {num(tariffe.length)}</h2>
        <table>
          <thead><tr><th>Sede</th><th>Tipo</th><th className="right">Fino a ore</th><th className="right">Costo</th><th /></tr></thead>
          <tbody>
            {tariffe.map(t => (
              <tr key={`${t.sede}|${t.tipo}|${t.ore}`}>
                <td><b>{t.sede}</b></td><td>{t.tipo === 'notte' ? 'Notte' : 'Sala'}</td><td className="right num">{t.tipo === 'notte' ? '' : num(t.ore)}</td>
                <td className="right"><input className="stretto" inputMode="decimal" defaultValue={t.costo} aria-label={`Costo ${t.sede} ${t.tipo} ${t.ore}`} onBlur={e => { const v = n0(e.target.value); if (v !== t.costo) void updTariffa(t, v) }} /></td>
                <td className="right"><button className="btn ghost sm" onClick={() => delTariffa(t)}>Elimina</button></td>
              </tr>
            ))}
            {!tariffe.length && <tr><td colSpan={5} className="empty">Nessuna tariffa configurata.</td></tr>}
          </tbody>
        </table>
        <form className="row" style={{ marginTop: 12 }} onSubmit={addTariffa}>
          <input name="sede" required placeholder="Sede" aria-label="Sede della nuova fascia" />
          <select name="tipo" aria-label="Tipo della nuova fascia"><option value="sala">Sala</option><option value="notte">Notte</option></select>
          <input name="ore" inputMode="decimal" placeholder="Fino a ore" style={{ width: 110 }} aria-label="Ore" />
          <input name="costo" required inputMode="decimal" placeholder="Costo (€)" style={{ width: 110 }} aria-label="Costo" />
          <button className="btn ghost">Aggiungi fascia</button>
        </form>
      </div>
    </>
  )
}
