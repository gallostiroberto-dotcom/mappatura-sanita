import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Head, Kpi } from '../components/ui'
import { euro, pct } from '../lib/b2c'
import { bonusFatturato, compensoChiusure, compensoDi, isoGiorno, meseDi, meseNome, mesiIndietro, useEco } from '../lib/economia'
import { num } from '../lib/format'
import { formStrings } from '../lib/forms'
import { useStore } from '../lib/store'
import { supabase } from '../lib/supabase'

const numero = (v: string | undefined) => Math.max(0, Number((v ?? '').replace(',', '.')) || 0)

export default function B2CEconomia() {
  const d = useEco()
  const { isAdmin } = useStore()
  const [mesi] = useState(() => mesiIndietro(12, new Date()))
  const [mese, setMese] = useState(() => meseDi(isoGiorno(new Date())))
  const [template, setTemplate] = useState(0)
  const [msg, setMsg] = useState<{ err: boolean; text: string } | null>(null)

  useEffect(() => {
    if (!d.progetto) return
    let live = true
    const [y, m] = mese.split('-').map(Number)
    void supabase.from('b2c_wa_messaggi').select('id', { count: 'exact', head: true }).eq('progetto_id', d.progetto).eq('direzione', 'out').eq('tipo', 'template').neq('stato', 'errore')
      .gte('created_at', new Date(y, m - 1, 1).toISOString()).lt('created_at', new Date(y, m, 1).toISOString())
      .then(r => { if (live) setTemplate(r.count ?? 0) })
    return () => { live = false }
  }, [d.progetto, mese])

  const conto = useMemo(() => {
    const di = (k: string) => {
      const righe = d.chiusure.filter(c => meseDi(c.data) === k)
      const fatturato = righe.reduce((a, c) => a + Number(c.valore), 0)
      const chiusura = compensoChiusure(righe.length, d.eco), bonus = bonusFatturato(fatturato, d.eco)
      const operatori = righe.reduce((a, c) => a + compensoDi(d.operatori.find(o => o.id === c.operatore_id), d.eco), 0)
      return { k, righe, n: righe.length, fatturato, chiusura, bonus, operatori }
    }
    return { cur: di(mese), storico: mesi.slice(0, 6).map(di) }
  }, [d.chiusure, d.eco, d.operatori, mese, mesi])
  const c = conto.cur
  const daAssegnare = c.righe.filter(r => !d.operatori.some(o => o.id === r.operatore_id)).length
  const costoTemplate = template * d.eco.costo_template
  const totale = c.chiusura + c.bonus + costoTemplate
  const perOperatore = useMemo(() => {
    const m = new Map<string, { nome: string; n: number; unit: number }>()
    for (const r of c.righe) {
      const o = d.operatori.find(x => x.id === r.operatore_id), k = o?.id ?? ''
      const cur = m.get(k) ?? { nome: o?.nome ?? 'Non assegnato', n: 0, unit: compensoDi(o, d.eco) }
      cur.n++; m.set(k, cur)
    }
    return [...m.values()].toSorted((a, b) => b.n - a.n)
  }, [c.righe, d.operatori, d.eco])

  async function salva(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = formStrings(e.currentTarget)
    const bonus = [[f['s1'], f['b1']], [f['s2'], f['b2']]].map(([s, b]) => ({ soglia: numero(s), bonus: numero(b) })).filter(x => x.soglia > 0)
    const { error } = await supabase.from('b2c_economia').upsert({ progetto_id: d.progetto, fee_base: numero(f['fee_base']), soglia: Math.round(numero(f['soglia'])), fee_oltre: numero(f['fee_oltre']), bonus, costo_template: numero(f['costo_template']), compenso_operatore: numero(f['compenso_operatore']), updated_at: new Date().toISOString() })
    setMsg(error ? { err: true, text: error.message } : { err: false, text: 'Condizioni economiche salvate.' })
    await d.reload()
  }

  if (!d.progetto) return <><Head title="Economia" /><div className="card empty">Scegli un progetto dal contesto.</div></>
  return (
    <>
      <Head title="Economia" sub="Fatturato firmato e costo del canale di acquisizione nel mese: compenso a chiusura, premio sul fatturato, messaggi WhatsApp e compensi degli operatori.">
        <select aria-label="Mese" value={mese} onChange={e => setMese(e.target.value)}>{mesi.map(k => <option key={k} value={k}>{meseNome(k)}</option>)}</select>
      </Head>
      {d.err && <div className="banner">{d.err}</div>}
      {msg && <div className={`banner ${msg.err ? '' : 'info'}`} role="status">{msg.text}</div>}
      <div className="kpis" data-testid="eco-kpi">
        <Kpi label="Fatturato firmato" value={euro(c.fatturato)} sub={`${num(c.n)} chiusure · ticket medio ${c.n ? euro(c.fatturato / c.n) : 'n.d.'}`} />
        <Kpi label="Compenso a chiusura" value={euro(c.chiusura)} sub={`${num(Math.min(c.n, d.eco.soglia))} × ${euro(d.eco.fee_base)}${c.n > d.eco.soglia ? ` + ${num(c.n - d.eco.soglia)} × ${euro(d.eco.fee_oltre)}` : ''}`} />
        <Kpi label="Premio sul fatturato" value={euro(c.bonus)} sub={d.eco.bonus.map(s => `${euro(s.bonus)} da ${euro(s.soglia)}`).join(' · ') || 'Nessuno scaglione'} />
        <Kpi label="Template WhatsApp" value={euro(costoTemplate)} sub={`${num(template)} inviati × ${euro(d.eco.costo_template)}`} />
        <Kpi label="Costo del canale" value={euro(totale)} sub={`${pct(totale, c.fatturato)} del fatturato firmato`} />
        <Kpi label="Compensi operatori" value={euro(c.operatori)} sub={daAssegnare ? `${num(daAssegnare)} chiusure senza operatore: nessun compenso` : 'Maturati sulle chiusure del mese'} />
      </div>
      <div className="grid g2" style={{ marginBottom: 14 }}>
        <div className="card" data-testid="eco-operatori">
          <h2>Compensi operatori · {meseNome(mese)}</h2>
          <table>
            <thead><tr><th>Operatore</th><th className="right">Chiusure</th><th className="right">Per chiusura</th><th className="right">Compenso</th></tr></thead>
            <tbody>
              {perOperatore.map(r => <tr key={r.nome}><td><b>{r.nome}</b></td><td className="right num">{num(r.n)}</td><td className="right num">{euro(r.unit)}</td><td className="right num">{euro(r.n * r.unit)}</td></tr>)}
              {!perOperatore.length && <tr><td colSpan={4} className="empty">{d.loading ? 'Caricamento…' : 'Nessuna chiusura nel mese.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="card" data-testid="eco-storico">
          <h2>Ultimi sei mesi</h2>
          <table>
            <thead><tr><th>Mese</th><th className="right">Chiusure</th><th className="right">Fatturato</th><th className="right">A chiusura</th><th className="right">Premio</th></tr></thead>
            <tbody>{conto.storico.map(r => <tr key={r.k}><td>{meseNome(r.k)}</td><td className="right num">{num(r.n)}</td><td className="right num">{euro(r.fatturato)}</td><td className="right num">{euro(r.chiusura)}</td><td className="right num">{euro(r.bonus)}</td></tr>)}</tbody>
          </table>
          <p className="small muted" style={{ margin: '10px 0 0' }}>Lo storico è calcolato con le condizioni attuali. I messaggi WhatsApp sono contati solo sul mese scelto.</p>
        </div>
      </div>
      <div className="card" data-testid="eco-condizioni">
        <h2>Condizioni economiche</h2>
        {isAdmin ? (
          <form className="form-grid" key={JSON.stringify(d.eco)} onSubmit={e => void salva(e)}>
            <label className="f">Compenso per chiusura fino alla soglia (€)<input name="fee_base" inputMode="decimal" defaultValue={d.eco.fee_base} /></label>
            <label className="f">Soglia mensile di chiusure<input name="soglia" inputMode="numeric" defaultValue={d.eco.soglia} /></label>
            <label className="f">Compenso per chiusura oltre la soglia (€)<input name="fee_oltre" inputMode="decimal" defaultValue={d.eco.fee_oltre} /></label>
            <label className="f">Primo scaglione di fatturato (€)<input name="s1" inputMode="decimal" defaultValue={d.eco.bonus[0]?.soglia ?? ''} /></label>
            <label className="f">Premio al primo scaglione (€)<input name="b1" inputMode="decimal" defaultValue={d.eco.bonus[0]?.bonus ?? ''} /></label>
            <label className="f">Secondo scaglione di fatturato (€)<input name="s2" inputMode="decimal" defaultValue={d.eco.bonus[1]?.soglia ?? ''} /></label>
            <label className="f">Premio al secondo scaglione (€)<input name="b2" inputMode="decimal" defaultValue={d.eco.bonus[1]?.bonus ?? ''} /></label>
            <label className="f">Costo di un template WhatsApp (€)<input name="costo_template" inputMode="decimal" defaultValue={d.eco.costo_template} /></label>
            <label className="f">Compenso predefinito dell'operatore per chiusura (€)<input name="compenso_operatore" inputMode="decimal" defaultValue={d.eco.compenso_operatore} /></label>
            <div className="row"><button className="btn">Salva condizioni</button></div>
          </form>
        ) : (
          <p className="muted" style={{ margin: 0 }}>{euro(d.eco.fee_base)} per chiusura fino a {num(d.eco.soglia)} al mese, poi {euro(d.eco.fee_oltre)}. Premi: {d.eco.bonus.map(s => `${euro(s.bonus)} da ${euro(s.soglia)}`).join(', ') || 'nessuno'}. Template WhatsApp {euro(d.eco.costo_template)}. Operatore {euro(d.eco.compenso_operatore)} per chiusura. Le condizioni le modifica un amministratore.</p>
        )}
        <p className="small muted" style={{ margin: '10px 0 0' }}>Del premio sul fatturato vale lo scaglione più alto raggiunto nel mese. Verifica queste regole sul contratto in essere: i valori iniziali sono quelli rilevati nel sistema precedente.</p>
      </div>
    </>
  )
}
