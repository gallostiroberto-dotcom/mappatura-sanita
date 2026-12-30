import { useMemo, useState } from 'react'
import { Head } from '../components/ui'
import { num } from '../lib/format'
import { euro, useRows } from '../lib/b2c'

interface Prodotto { id: string; codice: string; nome: string; sede: string | null; tipologia: string | null; prezzo: number | null; prezzo_scontato: number | null; attivo: boolean }
interface Medico { id: string; nome: string; telefono: string | null; attivo: boolean; durata_visita_min: number; gap_min: number; finestre_orarie: number }
interface Template { id: string; titolo: string; nome_meta: string; stato: string | null; categoria: string | null; gruppo: string | null; invio: string | null; corpo: string | null }
const uniq = (v: (string | null)[]) => [...new Set(v.filter((x): x is string => !!x))].slice().sort()

export function B2CProdotti() {
  const d = useRows<Prodotto>('b2c_prodotti', 'id,codice,nome,sede,tipologia,prezzo,prezzo_scontato,attivo', 'nome')
  const [f, setF] = useState({ q: '', sede: '', tipo: '' })
  const sedi = useMemo(() => uniq(d.rows.map(r => r.sede)), [d.rows]), tipi = useMemo(() => uniq(d.rows.map(r => r.tipologia)), [d.rows])
  const k = f.q.trim().toLowerCase()
  const rows = d.rows.filter(r => (!f.sede || r.sede === f.sede) && (!f.tipo || r.tipologia === f.tipo) && (!k || r.nome.toLowerCase().includes(k) || r.codice.toLowerCase().includes(k)))
  return (
    <>
      <Head title="Prodotti" sub="Listino delle prestazioni per sede, usato per preventivi e script." />
      {d.err && <div className="banner">{d.err}</div>}
      <div className="filters">
        <input type="search" placeholder="Cerca per nome o codice" value={f.q} onChange={e => setF({ ...f, q: e.target.value })} />
        <select aria-label="Sede" value={f.sede} onChange={e => setF({ ...f, sede: e.target.value })}><option value="">Tutte le sedi</option>{sedi.map(s => <option key={s}>{s}</option>)}</select>
        <select aria-label="Tipologia" value={f.tipo} onChange={e => setF({ ...f, tipo: e.target.value })}><option value="">Tutte le tipologie</option>{tipi.map(s => <option key={s}>{s}</option>)}</select>
        <span className="muted small">{num(rows.length)} prodotti</span>
      </div>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Codice</th><th>Nome</th><th>Sede</th><th>Tipologia</th><th className="right">Prezzo</th><th className="right">Scontato</th><th>Stato</th></tr></thead>
          <tbody>
            {rows.map(r => <tr key={r.id}><td className="num small">{r.codice}</td><td><b>{r.nome}</b></td><td>{r.sede ?? ''}</td><td>{r.tipologia ?? ''}</td><td className="right num">{euro(r.prezzo == null ? null : Number(r.prezzo))}</td><td className="right num">{euro(r.prezzo_scontato == null ? null : Number(r.prezzo_scontato))}</td><td><span className={`badge ${r.attivo ? 'ok' : ''}`}>{r.attivo ? 'Attivo' : 'Non attivo'}</span></td></tr>)}
            {!rows.length && <tr><td colSpan={7} className="empty">{d.loading ? 'Caricamento…' : 'Nessun prodotto.'}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  )
}

export function B2CMedici() {
  const d = useRows<Medico>('b2c_medici', 'id,nome,telefono,attivo,durata_visita_min,gap_min,finestre_orarie', 'nome')
  return (
    <>
      <Head title="Medici" sub="Anagrafica dei chirurghi con durata della visita e finestre di disponibilità." />
      {d.err && <div className="banner">{d.err}</div>}
      <div className="tablewrap">
        <table>
          <thead><tr><th>Medico</th><th>Telefono</th><th className="right">Durata visita</th><th className="right">Intervallo</th><th className="right">Finestre orarie</th><th>Stato</th></tr></thead>
          <tbody>
            {d.rows.map(r => <tr key={r.id}><td><b>{r.nome}</b></td><td className="nowrap">{r.telefono ? <a href={`tel:${r.telefono}`}>{r.telefono}</a> : ''}</td><td className="right num">{r.durata_visita_min} min</td><td className="right num">{r.gap_min} min</td><td className="right num">{r.finestre_orarie}</td><td><span className={`badge ${r.attivo ? 'ok' : ''}`}>{r.attivo ? 'Attivo' : 'Non attivo'}</span></td></tr>)}
            {!d.rows.length && <tr><td colSpan={6} className="empty">{d.loading ? 'Caricamento…' : 'Nessun medico.'}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  )
}

export function B2CTemplate() {
  const d = useRows<Template>('b2c_template', 'id,titolo,nome_meta,stato,categoria,gruppo,invio,corpo', 'titolo')
  return (
    <>
      <Head title="Template" sub="Testi dei messaggi WhatsApp approvati da Meta. L'invio dal CRM richiede il collegamento del numero WhatsApp." />
      {d.err && <div className="banner">{d.err}</div>}
      <div className="grid g2">
        {d.rows.map(t => (
          <div className="card" key={t.id}>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <b>{t.titolo}</b>
              <span className="row">{t.categoria && <span className="badge">{t.categoria}</span>}<span className={`badge ${t.stato === 'Approvato' ? 'ok' : 'warn'}`}>{t.stato ?? 'n.d.'}</span></span>
            </div>
            <div className="small muted" style={{ marginBottom: 8 }}><code>{t.nome_meta}</code>{t.invio ? ` · invio ${t.invio}` : ''}</div>
            <div style={{ whiteSpace: 'pre-wrap' }}>{t.corpo}</div>
          </div>
        ))}
      </div>
      {!d.rows.length && <div className="card empty">{d.loading ? 'Caricamento…' : 'Nessun template.'}</div>}
    </>
  )
}
