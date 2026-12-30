import { useMemo, useState, type FormEvent } from 'react'
import { Head, Kpi } from '../components/ui'
import { euro, useRuolo } from '../lib/b2c'
import { compensoDi, isoGiorno, useEco, type Chiusura } from '../lib/economia'
import { dateIT, num } from '../lib/format'
import { formStrings } from '../lib/forms'
import { useStore } from '../lib/store'
import { supabase } from '../lib/supabase'

const PERIODI: [string, string][] = [['mese', 'Questo mese'], ['scorso', 'Mese scorso'], ['settimana', 'Questa settimana'], ['oggi', 'Oggi'], ['90', 'Ultimi 90 giorni'], ['sempre', 'Sempre']]
function intervalli(): Record<string, [string, string]> {
  const o = new Date(), y = o.getFullYear(), m = o.getMonth(), g = o.getDate()
  const oggi = isoGiorno(o)
  return {
    mese: [isoGiorno(new Date(y, m, 1)), oggi], scorso: [isoGiorno(new Date(y, m - 1, 1)), isoGiorno(new Date(y, m, 0))],
    settimana: [isoGiorno(new Date(y, m, g - ((o.getDay() + 6) % 7))), oggi], oggi: [oggi, oggi],
    '90': [isoGiorno(new Date(y, m, g - 90)), oggi], sempre: ['0000-01-01', '9999-12-31'],
  }
}

export default function B2CProfit() {
  const d = useEco()
  const { gestisce, ruolo } = useRuolo()
  const { profile } = useStore()
  const [range] = useState(intervalli)
  const [oggi] = useState(() => isoGiorno(new Date()))
  const [periodo, setPeriodo] = useState('mese')
  const [err, setErr] = useState<string | null>(null)
  const opById = useMemo(() => new Map(d.operatori.map(o => [o.id, o])), [d.operatori])
  const sqById = useMemo(() => new Map(d.squadre.map(s => [s.id, s])), [d.squadre])

  const righe = useMemo(() => { const [a, b] = range[periodo] ?? ['0000-01-01', '9999-12-31']; return d.chiusure.filter(c => c.data >= a && c.data <= b) }, [d.chiusure, range, periodo])
  const perOperatore = useMemo(() => {
    const m = new Map<string, { nome: string; squadra: string; n: number; valore: number; unit: number }>()
    for (const r of righe) {
      const o = r.operatore_id ? opById.get(r.operatore_id) : undefined, k = o?.id ?? ''
      const cur = m.get(k) ?? { nome: o?.nome ?? 'Non assegnato', squadra: (o?.squadra_id ? sqById.get(o.squadra_id)?.nome : null) ?? 'Nessuna', n: 0, valore: 0, unit: compensoDi(o, d.eco) }
      cur.n++; cur.valore += Number(r.valore); m.set(k, cur)
    }
    return [...m.values()].toSorted((a, b) => b.n - a.n)
  }, [righe, opById, sqById, d.eco])
  const valore = righe.reduce((a, r) => a + Number(r.valore), 0)
  const daAssegnare = righe.filter(r => !r.operatore_id || !opById.has(r.operatore_id)).length
  const compensi = perOperatore.reduce((a, r) => a + r.n * r.unit, 0)

  async function aggiungi(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const el = e.currentTarget, f = formStrings(el)
    const { error } = await supabase.from('b2c_chiusure').insert({ progetto_id: d.progetto, data: f['data'] ?? oggi, intestatario: (f['intestatario'] ?? '').trim() || null, operatore_id: f['operatore'] || null, valore: Math.max(0, Number((f['valore'] ?? '').replace(',', '.')) || 0), note: 'Inserita a mano', created_by: profile?.id ?? null })
    setErr(error ? error.message : null)
    if (!error) el.reset()
    await d.reload()
  }
  async function elimina(c: Chiusura) {
    if (!window.confirm(`Eliminare la chiusura del ${dateIT(c.data)}${c.intestatario ? ` intestata a ${c.intestatario}` : ''}?`)) return
    const { error } = await supabase.from('b2c_chiusure').delete().eq('id', c.id)
    setErr(error ? error.message : null); await d.reload()
  }
  const assegna = async (c: Chiusura, operatore_id: string) => { const { error } = await supabase.from('b2c_chiusure').update({ operatore_id: operatore_id || null }).eq('id', c.id); setErr(error ? error.message : null); await d.reload() }

  if (!d.progetto) return <><Head title="Profit" /><div className="card empty">Scegli un progetto dal contesto.</div></>
  return (
    <>
      <Head title="Profit" sub={ruolo === 'operatore' ? 'Le tue chiusure e il compenso maturato nel periodo.' : 'Chiusure e compensi maturati per operatore, con il registro delle conversioni.'}>
        <select aria-label="Periodo" value={periodo} onChange={e => setPeriodo(e.target.value)}>{PERIODI.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      </Head>
      {(err ?? d.err) && <div className="banner">{err ?? d.err}</div>}
      <div className="kpis" data-testid="profit-kpi">
        <Kpi label="Chiusure" value={num(righe.length)} sub="Nel periodo scelto" />
        <Kpi label="Valore firmato" value={euro(valore)} sub={righe.length ? `Ticket medio ${euro(valore / righe.length)}` : 'Nessuna chiusura'} />
        <Kpi label="Compensi maturati" value={euro(compensi)} sub={daAssegnare ? `${num(daAssegnare)} chiusure senza operatore: nessun compenso` : 'Chiusure × compenso per chiusura'} />
      </div>
      <div className="card" style={{ marginBottom: 14 }} data-testid="profit-operatori">
        <h2>Chiusure per operatore</h2>
        <table>
          <thead><tr><th>Operatore</th><th>Squadra</th><th className="right">Chiusure</th><th className="right">Valore firmato</th><th className="right">Per chiusura</th><th className="right">Compenso</th></tr></thead>
          <tbody>
            {perOperatore.map(r => <tr key={r.nome}><td><b>{r.nome}</b></td><td>{r.squadra}</td><td className="right num">{num(r.n)}</td><td className="right num">{euro(r.valore)}</td><td className="right num">{euro(r.unit)}</td><td className="right num">{euro(r.n * r.unit)}</td></tr>)}
            {!perOperatore.length && <tr><td colSpan={6} className="empty">{d.loading ? 'Caricamento…' : 'Nessuna chiusura nel periodo.'}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="card" data-testid="profit-registro">
        <h2>Registro delle conversioni · {num(righe.length)}</h2>
        {gestisce && (
          <form className="row" style={{ marginBottom: 12 }} onSubmit={e => void aggiungi(e)}>
            <input name="data" type="date" required defaultValue={oggi} max={oggi} aria-label="Data della chiusura" />
            <input name="intestatario" required maxLength={120} placeholder="Intestatario del contratto" />
            <select name="operatore" aria-label="Chiuso da" defaultValue=""><option value="">Chiuso da: non assegnato</option>{d.operatori.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}</select>
            <input name="valore" required inputMode="decimal" placeholder="Valore (€)" style={{ width: 120 }} />
            <button className="btn">Aggiungi conversione</button>
          </form>
        )}
        <table>
          <thead><tr><th>Data</th><th>Intestatario</th><th>Chiuso da</th><th className="right">Valore</th><th>Origine</th>{gestisce && <th />}</tr></thead>
          <tbody>
            {righe.map(c => (
              <tr key={c.id}>
                <td className="nowrap">{dateIT(c.data)}</td><td><b>{c.intestatario ?? 'Non indicato'}</b></td>
                <td>{gestisce
                  ? <select value={c.operatore_id ?? ''} aria-label={`Chiuso da, ${dateIT(c.data)}`} onChange={e => void assegna(c, e.target.value)}><option value="">Non assegnato</option>{d.operatori.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}</select>
                  : (c.operatore_id ? opById.get(c.operatore_id)?.nome : null) ?? 'Non assegnato'}</td>
                <td className="right num">{euro(Number(c.valore))}</td><td className="small muted">{c.note ?? ''}</td>
                {gestisce && <td className="right"><button className="btn ghost sm" onClick={() => void elimina(c)}>Elimina</button></td>}
              </tr>
            ))}
            {!righe.length && <tr><td colSpan={gestisce ? 6 : 5} className="empty">{d.loading ? 'Caricamento…' : 'Nessuna conversione nel periodo.'}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  )
}
