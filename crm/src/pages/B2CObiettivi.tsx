import { useMemo, useState } from 'react'
import { Head, Kpi } from '../components/ui'
import { isoGiorno, meseDi, meseNome, useEco } from '../lib/economia'
import { num } from '../lib/format'

function calendario() {
  const oggi = new Date()
  const ieri = new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate() - 1)
  const lunedi = new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate() - ((oggi.getDay() + 6) % 7))
  const prec = new Date(oggi.getFullYear(), oggi.getMonth() - 1, 1)
  const fineMese = new Date(oggi.getFullYear(), oggi.getMonth() + 1, 0).getDate()
  return {
    oggi: isoGiorno(oggi), ieri: isoGiorno(ieri), lunedi: isoGiorno(lunedi), mese: meseDi(isoGiorno(oggi)), mesePrec: meseDi(isoGiorno(prec)),
    giorno: oggi.getDate(), rimasti: fineMese - oggi.getDate() + 1,
  }
}

export default function B2CObiettivi() {
  const d = useEco()
  const [c] = useState(calendario)
  const opById = useMemo(() => new Map(d.operatori.map(o => [o.id, o])), [d.operatori])

  const v = useMemo(() => {
    const mese = d.punti.filter(p => meseDi(p.data) === c.mese)
    const precPari = d.punti.filter(p => meseDi(p.data) === c.mesePrec && Number(p.data.slice(8, 10)) <= c.giorno).length
    const perMese = new Map<string, number>()
    for (const p of d.punti) perMese.set(meseDi(p.data), (perMese.get(meseDi(p.data)) ?? 0) + 1)
    const record = [...perMese].filter(([k]) => k !== c.mese).toSorted((a, b) => b[1] - a[1])[0]
    const conta = (lista: typeof mese) => {
      const m = new Map<string, number>()
      for (const p of lista) { const k = p.operatore_id ? opById.get(p.operatore_id)?.nome ?? 'Operatore non più presente' : 'Non assegnato'; m.set(k, (m.get(k) ?? 0) + 1) }
      return [...m].map(([nome, n]) => ({ nome, n })).toSorted((a, b) => b.n - a.n)
    }
    return { mese, precPari, record, classifica: conta(mese), ieri: conta(d.punti.filter(p => p.data === c.ieri)), settimana: d.punti.filter(p => p.data >= c.lunedi && p.data <= c.oggi).length }
  }, [d.punti, c, opById])

  const target = d.squadre.reduce((a, s) => a + s.target, 0), minimo = d.squadre.reduce((a, s) => a + s.minimo, 0)
  const n = v.mese.length, mancano = Math.max(0, target - n)
  const mvp = v.ieri[0]

  if (!d.progetto) return <><Head title="Obiettivi" /><div className="card empty">Scegli un progetto dal contesto.</div></>
  return (
    <>
      <Head title="Obiettivi" sub={`La sfida di ${meseNome(c.mese)}: chiusure registrate rispetto all'obiettivo delle squadre.`} />
      {d.err && <div className="banner">{d.err}</div>}
      <div className="card" style={{ marginBottom: 14 }} data-testid="sfida">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
          <h2 style={{ margin: 0 }}>La sfida del mese</h2>
          <span className="sfida-n"><b>{num(n)}</b>{target > 0 && <> / {num(target)}</>}</span>
        </div>
        <div className="prog big"><i style={{ width: `${target ? Math.min(100, (n / target) * 100) : 0}%` }} />{target > 0 && minimo > 0 && minimo < target && <span className="tacca" style={{ left: `${(minimo / target) * 100}%` }} title={`Minimo ${minimo}`} />}</div>
        <p className="small muted" style={{ margin: '8px 0 0' }}>
          {target > 0
            ? mancano > 0 ? `Mancano ${num(mancano)} chiusure in ${num(c.rimasti)} giorni: ne servono ${(mancano / c.rimasti).toLocaleString('it-IT', { maximumFractionDigits: 1 })} al giorno.` : 'Obiettivo del mese raggiunto.'
            : 'Nessun obiettivo impostato: definiscilo nella pagina Squadre.'}
          {minimo > 0 && ` Minimo del mese ${num(minimo)}${n >= minimo ? ', superato.' : `, ne mancano ${num(minimo - n)}.`}`}
        </p>
      </div>
      <div className="kpis">
        <Kpi label="Migliore di ieri" value={mvp ? mvp.nome : 'Nessuna chiusura'} sub={mvp ? `${num(mvp.n)} chiusure ieri` : 'Ieri non sono state registrate chiusure'} />
        <Kpi label="Questa settimana" value={num(v.settimana)} sub="Chiusure da lunedì" />
        <Kpi label="Rispetto al mese scorso" value={`${n - v.precPari >= 0 ? '+' : ''}${num(n - v.precPari)}`} sub={`${num(v.precPari)} chiusure allo stesso giorno di ${meseNome(c.mesePrec)}`} />
        <Kpi label="Mese da battere" value={v.record ? num(v.record[1]) : 'n.d.'} sub={v.record ? meseNome(v.record[0]) : 'Nessuno storico'} />
      </div>
      <div className="grid g2">
        <div className="card" data-testid="sfida-squadre">
          <h2>Squadre</h2>
          {d.squadre.map(s => {
            const k = v.mese.filter(p => p.operatore_id && opById.get(p.operatore_id)?.squadra_id === s.id).length
            return (
              <div key={s.id} style={{ marginBottom: 12 }}>
                <div className="row" style={{ justifyContent: 'space-between' }}><b><i className="dot" style={{ background: s.colore, marginRight: 8 }} />{s.nome}</b><span className="num">{num(k)} / {num(s.target)}</span></div>
                <div className="prog"><i style={{ width: `${s.target ? Math.min(100, (k / s.target) * 100) : 0}%`, background: s.colore }} /></div>
              </div>
            )
          })}
          {!d.squadre.length && <div className="empty">{d.loading ? 'Caricamento…' : 'Nessuna squadra.'}</div>}
          {v.mese.some(p => !p.operatore_id || !opById.get(p.operatore_id)?.squadra_id) && <p className="small muted" style={{ margin: 0 }}>{num(v.mese.filter(p => !p.operatore_id || !opById.get(p.operatore_id)?.squadra_id).length)} chiusure del mese non sono attribuite a una squadra.</p>}
        </div>
        <div className="card" data-testid="sfida-classifica">
          <h2>Classifica del mese</h2>
          <table>
            <thead><tr><th>Posizione</th><th>Operatore</th><th className="right">Chiusure</th></tr></thead>
            <tbody>
              {v.classifica.map((r, i) => <tr key={r.nome}><td className="num">{i + 1}</td><td><b>{r.nome}</b></td><td className="right num">{num(r.n)}</td></tr>)}
              {!v.classifica.length && <tr><td colSpan={3} className="empty">{d.loading ? 'Caricamento…' : 'Nessuna chiusura questo mese.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}
