import { useMemo, useState } from 'react'
import { Head } from '../components/ui'
import { csvDownload, dateIT, num } from '../lib/format'
import { nameOf, useB2C } from '../lib/b2c'
import { LEAD_SOURCES } from '../lib/types'

export default function B2CContatti() {
  const d = useB2C()
  const [q, setQ] = useState('')
  const [shown, setShown] = useState(100)
  const rows = useMemo(() => {
    const k = q.trim().toLowerCase(), digits = k.replace(/\D/g, '')
    if (!k) return d.leads
    return d.leads.filter(l => nameOf(l).toLowerCase().includes(k) || (l.email ?? '').toLowerCase().includes(k) || (digits.length >= 3 && (l.telefono ?? '').replace(/\D/g, '').includes(digits)) || (l.citta ?? '').toLowerCase().includes(k))
  }, [d.leads, q])

  return (
    <>
      <Head title="Contatti" sub="Rubrica di tutte le persone del progetto, con stadio attuale ed etichetta di origine.">
        <button className="btn ghost" disabled={!rows.length} onClick={() => csvDownload('contatti.csv', ['Nome', 'Telefono', 'Email', 'Città', 'Stadio', 'Fonte', 'Etichetta', 'Creato'],
          rows.map(l => [nameOf(l), l.telefono, l.email, l.citta, l.stato, LEAD_SOURCES[l.source] ?? l.source, l.tag, l.created_at]))}>Esporta CSV</button>
      </Head>
      {d.err && <div className="banner">{d.err}</div>}
      <div className="filters">
        <input type="search" placeholder="Cerca per nome, telefono, email, città" value={q} onChange={e => { setQ(e.target.value); setShown(100) }} />
        <span className="muted small">{num(rows.length)} contatti</span>
      </div>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Nome</th><th>Telefono</th><th>Email</th><th>Città</th><th>Stadio</th><th>Origine</th><th>Creato</th></tr></thead>
          <tbody>
            {rows.slice(0, shown).map(l => (
              <tr key={l.id}>
                <td><b>{nameOf(l)}</b></td>
                <td className="nowrap">{l.telefono ? <a href={`tel:${l.telefono}`}>{l.telefono}</a> : ''}</td>
                <td>{l.email ?? ''}</td>
                <td>{l.citta ?? ''}</td>
                <td><span className="badge"><span className="dot" style={{ background: d.stageById.get(l.stage_id ?? '')?.colore ?? '#7f90ae' }} />{l.stato}</span></td>
                <td><span className="badge">{l.tag ?? LEAD_SOURCES[l.source] ?? l.source}</span></td>
                <td className="nowrap">{dateIT(l.created_at)}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={7} className="empty">{d.loading ? 'Caricamento…' : 'Nessun contatto trovato.'}</td></tr>}
          </tbody>
        </table>
      </div>
      {rows.length > shown && <div style={{ marginTop: 10 }}><button className="btn ghost" onClick={() => setShown(shown + 200)}>Mostra altri ({num(rows.length - shown)})</button></div>}
    </>
  )
}
