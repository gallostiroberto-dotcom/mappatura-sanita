import { useMemo, useState } from 'react'
import InterventoScheda from '../components/InterventoScheda'
import StatoSync from '../components/StatoSync'
import { Head, Kpi } from '../components/ui'
import { dt, euro, readSel, useRuolo } from '../lib/b2c'
import { isoGiorno } from '../lib/economia'
import { csvDownload } from '../lib/format'
import { anomalie, FASE_CLASSE, FASE_NOME, faseDi, FASI, pagamentoClasse, pagamentoNome, useAdesso, useAdvisor, useInterventi, useSync, valoriUnici, type Fase } from '../lib/interventi'

export default function B2CInterventi() {
  const adesso = useAdesso()
  const { interventi, loading, err, reload } = useInterventi(adesso)
  const ruolo = useRuolo()
  const sync = useSync(adesso)
  const advisor = useAdvisor(ruolo.scrive && !ruolo.finanza, adesso)
  const [sel] = useState(readSel)
  const [fase, setFase] = useState<Fase | 'tutti'>('futuro')
  const [sede, setSede] = useState('')
  const [chirurgo, setChirurgo] = useState('')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null) // id, oppure 'nuovo'

  const elenchi = useMemo(() => ({
    sedi: valoriUnici(interventi.map(i => i.sede)), prestazioni: valoriUnici(interventi.map(i => i.prestazione)),
    chirurghi: valoriUnici(interventi.flatMap(i => i.chirurghi)), advisor: valoriUnici(interventi.map(i => i.advisor)),
  }), [interventi])
  const conta = useMemo(() => {
    const c: Record<Fase, number> = { futuro: 0, eseguito: 0, bozza: 0, annullato: 0 }
    for (const i of interventi) c[faseDi(i, adesso)]++
    return c
  }, [interventi, adesso])
  const filtrati = useMemo(() => {
    const t = q.trim().toLowerCase()
    return interventi.filter(i => (!sede || i.sede === sede) && (!chirurgo || i.chirurghi.includes(chirurgo))
      && (!t || [i.paziente, i.telefono, i.email, i.prestazione].some(x => x?.toLowerCase().includes(t))))
  }, [interventi, sede, chirurgo, q])
  const lista = useMemo(() => {
    const l = fase === 'tutti' ? filtrati : filtrati.filter(i => faseDi(i, adesso) === fase)
    return fase === 'futuro' ? l : l.toReversed()
  }, [filtrati, fase, adesso])
  const cur = interventi.find(i => i.id === open) ?? null
  const daSaldare = interventi.filter(i => faseDi(i, adesso) === 'eseguito' && i.pagamento !== 'pagato').length

  const esporta = () => csvDownload(`interventi-${isoGiorno(new Date())}.csv`,
    ['Data', 'Stato', 'Paziente', 'Telefono', 'Email', 'Prestazione', 'Sede', 'Chirurghi', 'Advisor', 'Pagamento', 'Note'],
    lista.map(i => [dt(i.inizio), FASE_NOME[faseDi(i, adesso)], i.paziente, i.telefono, i.email, i.prestazione, i.sede, i.chirurghi.join(', '), i.advisor, pagamentoNome(i.pagamento), i.note]))

  return (
    <>
      <Head title="Interventi" sub="Elenco di tutte le prenotazioni di sala, con prezzo e margine.">
        <button className="btn ghost" onClick={esporta}>Esporta CSV</button>
        {ruolo.scrive && <button className="btn" disabled={!sel.progetto} title={sel.progetto ? undefined : 'Scegliere un progetto dal contesto'} onClick={() => setOpen('nuovo')}>Nuova prenotazione</button>}
      </Head>
      {err && <div className="banner">Errore: {err}</div>}
      <StatoSync sync={sync} adesso={adesso} interventi={interventi} onOpen={setOpen} />
      <div className="kpis">
        <Kpi label="In programma" value={conta.futuro} /><Kpi label="Eseguiti" value={conta.eseguito} sub={daSaldare ? `${daSaldare} non ancora saldati` : 'tutti saldati'} />
        <Kpi label="Bozze" value={conta.bozza} /><Kpi label="Annullati" value={conta.annullato} />
      </div>
      <div className="filters">
        <select value={fase} aria-label="Fase" onChange={e => { const v = e.target.value; setFase(FASI.find(f => f[0] === v)?.[0] ?? 'tutti') }}>{FASI.map(([k, n]) => <option key={k} value={k}>{n} ({conta[k]})</option>)}<option value="tutti">Tutti ({interventi.length})</option></select>
        <select value={sede} aria-label="Sede" onChange={e => setSede(e.target.value)}><option value="">Tutte le sedi</option>{elenchi.sedi.map(x => <option key={x}>{x}</option>)}</select>
        <select value={chirurgo} aria-label="Chirurgo" onChange={e => setChirurgo(e.target.value)}><option value="">Tutti i chirurghi</option>{elenchi.chirurghi.map(x => <option key={x}>{x}</option>)}</select>
        <input type="search" placeholder="Cerca paziente, telefono, prestazione" value={q} onChange={e => setQ(e.target.value)} />
      </div>
      <div className="tablewrap"><table>
          <thead><tr><th>Data</th><th>Paziente</th><th>Prestazione</th><th>Sede</th><th>Chirurgo</th><th>Stato</th><th>Pagamento</th>{ruolo.finanza && <><th className="right">Preventivo</th><th className="right">Margine</th></>}</tr></thead>
          <tbody>
            {lista.map(i => {
              const f = faseDi(i, adesso)
              return (
                <tr key={i.id} className="click" onClick={() => setOpen(i.id)}>
                  <td className="nowrap small">{dt(i.inizio)}</td>
                  <td><b>{i.paziente ?? 'Senza nome'}</b><div className="small muted">{i.telefono}</div></td>
                  <td>{i.prestazione}</td><td>{i.sede}</td><td className="small">{i.chirurghi.join(', ')}</td>
                  <td><span className={FASE_CLASSE[f]}>{FASE_NOME[f]}</span></td>
                  <td><span className={pagamentoClasse(i.pagamento)}>{pagamentoNome(i.pagamento)}</span></td>
                  {ruolo.finanza && <><td className="right num nowrap">{euro(i.eco?.preventivo)}</td><td className="right num nowrap">{euro(i.eco?.margine)}{anomalie(i, adesso).length > 0 && <div className="small" style={{ color: 'var(--warn-ink)' }}>da verificare</div>}</td></>}
                </tr>
              )
            })}
            {!lista.length && <tr><td colSpan={9} className="empty">{loading ? 'Caricamento…' : 'Nessun intervento corrisponde ai filtri.'}</td></tr>}
          </tbody>
        </table></div>
      {(cur || open === 'nuovo') && <InterventoScheda key={open} intervento={cur} progetto={sel.progetto} tutti={interventi} advisor={advisor} finanza={ruolo.finanza} collegato={!!sync} adesso={adesso} scrive={ruolo.scrive} gestisce={ruolo.gestisce} elenchi={{ ...elenchi, ...sync?.elenchi }} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); reload() }} />}
    </>
  )
}
