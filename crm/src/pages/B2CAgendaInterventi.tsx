import { useMemo, useState } from 'react'
import InterventoScheda from '../components/InterventoScheda'
import StatoSync from '../components/StatoSync'
import { Head } from '../components/ui'
import { dayKey, readSel, useRuolo } from '../lib/b2c'
import { isoGiorno, meseDi, meseNome } from '../lib/economia'
import { conflitti, FASE_NOME, faseDi, pagamentoNome, raggruppa, useAdesso, useAdvisor, useInterventi, useSync, valoriUnici, type Intervento, type Occupato } from '../lib/interventi'

type Vista = 'giorno' | 'settimana' | 'mese'
const VISTE: [Vista, string][] = [['giorno', 'Giorno'], ['settimana', 'Settimana'], ['mese', 'Mese']]
const GIORNI = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom']
const PRIMA = 7, ULTIMA = 20, ALTEZZA = 52 // ore mostrate e pixel per ora
const ORE = Array.from({ length: ULTIMA - PRIMA }, (_, k) => PRIMA + k)
const data = (g: string) => new Date(`${g}T12:00:00`)
const piu = (g: string, n: number) => { const d = data(g); d.setDate(d.getDate() + n); return isoGiorno(d) }
const lunedi = (g: string) => piu(g, -((data(g).getDay() + 6) % 7))
const ora = (iso: string) => new Date(iso).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
const oreDi = (iso: string) => { const d = new Date(iso); return d.getHours() + d.getMinutes() / 60 }

/** Giorni della griglia mensile, a settimane intere. */
function griglia(g: string): string[] {
  const d = data(g), inizio = lunedi(isoGiorno(new Date(d.getFullYear(), d.getMonth(), 1)))
  const fine = piu(lunedi(isoGiorno(new Date(d.getFullYear(), d.getMonth() + 1, 0))), 6)
  const out: string[] = []
  for (let x = inizio; x <= fine; x = piu(x, 1)) out.push(x)
  return out
}
function sposta(g: string, v: Vista, di: number): string {
  if (v !== 'mese') return piu(g, di * (v === 'giorno' ? 1 : 7))
  const d = data(g)
  return isoGiorno(new Date(d.getFullYear(), d.getMonth() + di, 1))
}
function titolo(g: string, v: Vista): string {
  if (v === 'mese') return meseNome(meseDi(g))
  if (v === 'giorno') return data(g).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const da = lunedi(g)
  return `${data(da).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })} - ${data(piu(da, 6)).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' })}`
}

/** Affianca gli interventi che si sovrappongono nello stesso giorno. */
function corsie(l: Intervento[]): { i: Intervento; corsia: number; di: number }[] {
  const out: { i: Intervento; corsia: number; di: number }[] = []
  let gruppo: { i: Intervento; corsia: number; di: number }[] = [], finoA = 0, libere: number[] = []
  const chiudi = () => { for (const x of gruppo) x.di = libere.length; out.push(...gruppo); gruppo = []; libere = [] }
  for (const i of l.toSorted((a, b) => Date.parse(a.inizio) - Date.parse(b.inizio))) {
    const da = Date.parse(i.inizio), a = Date.parse(i.fine)
    if (gruppo.length && da >= finoA) chiudi()
    const trovata = libere.findIndex(x => x <= da), corsia = trovata < 0 ? libere.length : trovata
    libere[corsia] = a; finoA = gruppo.length ? Math.max(finoA, a) : a
    gruppo.push({ i, corsia, di: 1 })
  }
  chiudi()
  return out
}

interface Comuni { perGiorno: Map<string, Intervento[]>; occupati: Map<string, Occupato[]>; adesso: number; inConflitto: Set<string>; onOpen: (id: string) => void }

const descrivi = (i: Intervento, adesso: number) => `${ora(i.inizio)}-${ora(i.fine)} ${i.paziente ?? 'Senza nome'}, ${i.prestazione}, ${i.sede}, ${i.chirurghi.join(', ')}, ${FASE_NOME[faseDi(i, adesso)]}, ${pagamentoNome(i.pagamento)}`

function Orario({ giorni, perGiorno, occupati, adesso, inConflitto, onOpen, onNuovo }: Comuni & { giorni: string[]; onNuovo: ((inizio: string) => void) | null }) {
  const oggi = isoGiorno(new Date(adesso)), adessoOre = oreDi(new Date(adesso).toISOString())
  return (
    <div className="tablewrap"><div className="ag" style={{ gridTemplateColumns: `52px repeat(${giorni.length}, minmax(${giorni.length > 1 ? 118 : 200}px, 1fr))` }}>
      <div className="ag-h" />
      {giorni.map(g => <div key={g} className={g === oggi ? 'ag-h oggi' : 'ag-h'}>{GIORNI[(data(g).getDay() + 6) % 7]} {data(g).getDate()}</div>)}
      <div className="ag-ore">{ORE.map(h => <div key={h} style={{ height: ALTEZZA }}>{h}:00</div>)}</div>
      {giorni.map(g => (
        <div key={g} className="ag-g" style={{ height: ORE.length * ALTEZZA }}>
          {ORE.map(h => {
            const inizio = `${g}T${String(h).padStart(2, '0')}:00`
            return onNuovo ? <button key={h} className="ag-slot" style={{ height: ALTEZZA }} aria-label={`Nuova prenotazione ${g} ore ${h}`} onClick={() => onNuovo(inizio)} /> : <div key={h} className="ag-slot" style={{ height: ALTEZZA }} />
          })}
          {g === oggi && adessoOre >= PRIMA && adessoOre < ULTIMA && <div className="ag-ora" style={{ top: (adessoOre - PRIMA) * ALTEZZA }} />}
          {(occupati.get(g) ?? []).map(o => {
            const da = Math.min(Math.max(oreDi(o.inizio), PRIMA), ULTIMA - 0.5), durata = (Date.parse(o.fine) - Date.parse(o.inizio)) / 36e5
            return <div key={o.id} className="ag-occ" style={{ top: (da - PRIMA) * ALTEZZA + 1, height: Math.min(durata, ULTIMA - da) * ALTEZZA - 2 }}>Occupato {ora(o.inizio)}-{ora(o.fine)}<br />{o.sede} · {o.chirurghi.join(', ')}</div>
          })}
          {corsie(perGiorno.get(g) ?? []).map(({ i, corsia, di }) => {
            const da = Math.min(Math.max(oreDi(i.inizio), PRIMA), ULTIMA - 0.5), durata = (Date.parse(i.fine) - Date.parse(i.inizio)) / 36e5
            return (
              <button key={i.id} className={`mese-i ag-i ${faseDi(i, adesso)}`} title={descrivi(i, adesso)} onClick={() => onOpen(i.id)}
                style={{ top: (da - PRIMA) * ALTEZZA + 1, height: Math.max(26, Math.min(durata, ULTIMA - da) * ALTEZZA - 2), left: `${(corsia / di) * 100}%`, width: `calc(${100 / di}% - 3px)` }}>
                <b>{ora(i.inizio)}</b> {i.paziente ?? 'Senza nome'}{inConflitto.has(i.id) && <span className="ag-av"> sovrapposto</span>}<br />{i.sede} · {i.chirurghi.join(', ')}<br />{i.prestazione}<br />{pagamentoNome(i.pagamento)}
              </button>
            )
          })}
        </div>
      ))}
    </div></div>
  )
}

function Mese({ giorno, perGiorno, occupati, adesso, inConflitto, onOpen, onGiorno }: Comuni & { giorno: string; onGiorno: (g: string) => void }) {
  const oggi = isoGiorno(new Date(adesso))
  return (
    <div className="tablewrap"><div className="mese">
      {GIORNI.map(g => <div className="mese-h" key={g}>{g}</div>)}
      {griglia(giorno).map(g => (
        <div key={g} className={`mese-g${meseDi(g) === meseDi(giorno) ? '' : ' fuori'}${g === oggi ? ' oggi' : ''}`}>
          <button className="mese-n" aria-label={`Apri il giorno ${g}`} onClick={() => onGiorno(g)}>{data(g).getDate()}</button>
          {(occupati.get(g) ?? []).map(o => <div key={o.id} className="ag-occ fisso">{ora(o.inizio)} Occupato<br />{o.sede} · {o.chirurghi.join(', ')}</div>)}
          {(perGiorno.get(g) ?? []).map(i => <button key={i.id} className={`mese-i ${faseDi(i, adesso)}`} title={descrivi(i, adesso)} onClick={() => onOpen(i.id)}><b>{ora(i.inizio)}</b> {i.paziente ?? 'Senza nome'}{inConflitto.has(i.id) && <span className="ag-av"> sovrapposto</span>}<br />{i.sede} · {i.chirurghi.join(', ')}</button>)}
        </div>
      ))}
    </div></div>
  )
}

export default function B2CAgendaInterventi() {
  const adesso = useAdesso()
  const { interventi, loading, err, reload } = useInterventi(adesso)
  const sync = useSync(adesso)
  const ruolo = useRuolo()
  const advisor = useAdvisor(ruolo.scrive && !ruolo.finanza, adesso)
  const [sel] = useState(readSel)
  const [vista, setVista] = useState<Vista>(() => (window.innerWidth < 900 ? 'giorno' : 'settimana'))
  const [giorno, setGiorno] = useState(() => isoGiorno(new Date()))
  const [sede, setSede] = useState('')
  const [chirurgo, setChirurgo] = useState('')
  const [chi, setChi] = useState('')
  const [annullati, setAnnullati] = useState(false)
  const [soloDaSaldare, setSoloDaSaldare] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [nuovo, setNuovo] = useState<string | null>(null) // inizio proposto

  const elenchi = useMemo(() => ({
    sedi: valoriUnici(interventi.map(i => i.sede)), prestazioni: valoriUnici(interventi.map(i => i.prestazione)),
    chirurghi: valoriUnici(interventi.flatMap(i => i.chirurghi)), advisor: valoriUnici(interventi.map(i => i.advisor)),
  }), [interventi])
  const lista = useMemo(() => interventi.filter(i => (annullati || i.stato !== 'annullato') && (!sede || i.sede === sede) && (!chirurgo || i.chirurghi.includes(chirurgo)) && (!chi || i.advisor === chi) && (!soloDaSaldare || i.pagamento !== 'pagato')), [interventi, annullati, sede, chirurgo, chi, soloDaSaldare])
  const perGiorno = useMemo(() => raggruppa(lista, i => dayKey(i.inizio)), [lista])
  const occupati = useMemo(() => raggruppa(advisor.occupati.filter(o => (!sede || o.sede === sede) && (!chirurgo || o.chirurghi.includes(chirurgo))), o => dayKey(o.inizio)), [advisor.occupati, sede, chirurgo])
  const futuri = useMemo(() => interventi.filter(i => i.stato !== 'annullato' && Date.parse(i.fine) > adesso), [interventi, adesso])
  const inConflitto = useMemo(() => new Set(futuri.filter(i => conflitti([...futuri, ...advisor.occupati], i).length).map(i => i.id)), [futuri, advisor.occupati])

  const puoScrivere = ruolo.scrive && !!sel.progetto
  const cur = interventi.find(i => i.id === open) ?? null
  const ultimoGiorno = vista === 'mese' ? griglia(giorno).at(-1) ?? giorno : vista === 'settimana' ? piu(lunedi(giorno), 6) : giorno
  const prossimo = lista.find(i => i.stato !== 'annullato' && Date.parse(i.fine) > adesso && dayKey(i.inizio) > ultimoGiorno)
  const comuni: Comuni = { perGiorno, occupati, adesso, inConflitto, onOpen: id => { setNuovo(null); setOpen(id) } }
  const giorni = vista === 'giorno' ? [giorno] : Array.from({ length: 7 }, (_, k) => piu(lunedi(giorno), k))
  const chiudi = () => { setOpen(null); setNuovo(null) }

  return (
    <>
      <Head title="Agenda interventi" sub="Calendario delle sale operatorie. Si aggiorna da sola ogni minuto.">
        {puoScrivere && <button className="btn" onClick={() => { setOpen(null); setNuovo(`${giorno}T09:00`) }}>Nuova prenotazione</button>}
      </Head>
      {err && <div className="banner">Errore: {err}</div>}
      <StatoSync sync={sync} adesso={adesso} interventi={interventi} onOpen={comuni.onOpen} />
      {inConflitto.size > 0 && (
        <div className="banner warn">Sovrapposizioni da risolvere: {futuri.filter(i => inConflitto.has(i.id)).map((i, k) => <span key={i.id}>{k > 0 && ', '}<button className="linkbtn" onClick={() => { setGiorno(dayKey(i.inizio)); comuni.onOpen(i.id) }}>{i.paziente ?? 'Senza nome'} {data(dayKey(i.inizio)).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })}</button></span>)}.</div>
      )}
      <div className="filters">
        <div className="seg" role="group" aria-label="Vista">{VISTE.map(([k, n]) => <button key={k} aria-pressed={vista === k} onClick={() => setVista(k)}>{n}</button>)}</div>
        <button className="btn ghost sm" aria-label="Precedente" onClick={() => setGiorno(g => sposta(g, vista, -1))}>‹</button>
        <button className="btn ghost sm" onClick={() => setGiorno(isoGiorno(new Date()))}>Oggi</button>
        <button className="btn ghost sm" aria-label="Successivo" onClick={() => setGiorno(g => sposta(g, vista, 1))}>›</button>
        <b className="ag-t">{titolo(giorno, vista)}</b>
        {prossimo && <button className="btn ghost sm" onClick={() => setGiorno(dayKey(prossimo.inizio))}>Prossimo: {data(dayKey(prossimo.inizio)).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })}</button>}
      </div>
      <div className="filters">
        <select value={sede} aria-label="Sede" onChange={e => setSede(e.target.value)}><option value="">Tutte le sedi</option>{elenchi.sedi.map(x => <option key={x}>{x}</option>)}</select>
        <select value={chirurgo} aria-label="Chirurgo" onChange={e => setChirurgo(e.target.value)}><option value="">Tutti i chirurghi</option>{elenchi.chirurghi.map(x => <option key={x}>{x}</option>)}</select>
        {elenchi.advisor.length > 1 && <select value={chi} aria-label="Advisor" onChange={e => setChi(e.target.value)}><option value="">Tutti gli advisor</option>{elenchi.advisor.map(x => <option key={x}>{x}</option>)}</select>}
        <label className="row small"><input type="checkbox" checked={soloDaSaldare} onChange={e => setSoloDaSaldare(e.target.checked)} />Solo da saldare</label>
        <label className="row small"><input type="checkbox" checked={annullati} onChange={e => setAnnullati(e.target.checked)} />Mostra annullati</label>
        {loading && <span className="small muted">Caricamento…</span>}
      </div>
      {vista === 'mese'
        ? <Mese {...comuni} giorno={giorno} onGiorno={g => { setGiorno(g); setVista('giorno') }} />
        : <Orario {...comuni} giorni={giorni} onNuovo={puoScrivere ? inizio => { setOpen(null); setNuovo(inizio) } : null} />}
      {(cur || nuovo) && <InterventoScheda key={open ?? nuovo} intervento={cur} iniziale={nuovo ?? undefined} progetto={sel.progetto} tutti={interventi} advisor={advisor} finanza={ruolo.finanza} collegato={!!sync} adesso={adesso} scrive={ruolo.scrive} gestisce={ruolo.gestisce} elenchi={{ ...elenchi, ...sync?.elenchi }} onClose={chiudi} onSaved={() => { chiudi(); reload() }} />}
    </>
  )
}
