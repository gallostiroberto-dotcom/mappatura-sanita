# Deal CRM · Sanità privata

CRM multiutente per la gestione della pipeline M&A sulle strutture sanitarie private mappate.
Applicazione statica (React + Vite) con backend Supabase (Postgres, autenticazione, Row Level Security).

## Funzioni

- **Dashboard**: dossier in lavorazione, EV ponderato, attività, task scaduti, dossier oltre SLA.
- **Pipeline**: kanban a 16 stadi con trascinamento, filtri per regione, tier e responsabile.
- **Strutture**: elenco con ricerca, filtri, ordinamento ed esportazione CSV; creazione di nuove strutture.
- **Scheda struttura**: deal (responsabile, priorità, EV offerta, EBITDA normalizzato, PFN, multiplo EV/EBITDA, equity value), documenti, contatti, registro attività, task, storico degli stadi.
- **Agenda e richiami**: scadenze in ritardo, di oggi e future; chiusura del richiamo con esito della chiamata.
- **Automazioni**: regole eseguite dal database a ogni cambio di stadio (creazione automatica di task), SLA e probabilità per stadio.
- **Analytics**: scorecard per responsabile, tempi di permanenza, ingressi per stadio, copertura per regione.
- **Impostazioni**: utenti e ruoli, importazione della mappatura e della pipeline del dashboard precedente.

## Ruoli

| Ruolo | Permessi |
|---|---|
| Amministratore | Tutto, inclusi utenti, regole, SLA e importazioni |
| Operativo | Lettura e scrittura su deal, attività, task e contatti |
| Sola lettura | Consultazione |
| In attesa | Nessun accesso ai dati fino all'abilitazione |

Il primo account registrato diventa amministratore; i successivi restano in attesa finché un amministratore non li abilita.
I permessi sono applicati dal database (RLS), non dall'interfaccia.

## Avvio in locale

```bash
cd crm
npm install
npm run dev
```

## Pubblicazione

```bash
npm run build   # produce la cartella dist/, pubblicabile su qualsiasi hosting statico
```

Su Vercel: importare il repository, impostare `crm` come Root Directory (framework Vite). Le variabili in `.env` sono pubbliche per costruzione.
Dopo la pubblicazione, inserire l'indirizzo del sito in Supabase → Authentication → URL Configuration (Site URL), così il link di conferma email riporta all'applicazione.

## Dati

- `supabase/migrations/0001_init.sql`: schema, trigger delle automazioni e policy di sicurezza.
- `public/data/strutture.json`: mappatura (2.050 strutture), rigenerabile con `python3 scripts/estrai_dati.py "<dashboard.html>" public/data/strutture.json`.

## Replica su un altro perimetro

1. Creare un nuovo progetto Supabase e applicare la migrazione.
2. Sostituire URL e chiave pubblica in `.env`.
3. Sostituire `strutture.json` e importarlo da Impostazioni.

## Sezione B2C: lead pazienti

La sezione B2C gestisce le richieste dei pazienti provenienti da campagne e canali diretti, separata dalla pipeline M&A.

- **Multi azienda e multi progetto**: ogni lead appartiene a un progetto di un'azienda. Gli amministratori vedono tutte le aziende; gli altri utenti solo quelle a cui sono assegnati (Impostazioni → Aziende e progetti B2C). La separazione è applicata dal database tramite Row Level Security.
- **Ingresso dei lead**: un unico indirizzo (`/functions/v1/intake?type=lead`) riceve i dati da Google Ads (webhook del modulo per i lead), Meta Lead Ads (tramite n8n), form dei siti e flussi n8n. Ogni fonte usa una chiave propria, legata a un progetto; nel database è conservata solo l'impronta SHA-256 della chiave.
- **Chiamate e registrazioni**: il centralino invia a `?type=call` i dati di fine chiamata (direzione, numero, durata, esito, indirizzo https della registrazione). La chiamata viene abbinata al lead tramite il numero di telefono all'interno della stessa azienda; la registrazione si ascolta dalla scheda del lead.
- **Importazione CSV**: dalla pagina Lead pazienti è possibile importare l'esportazione di un altro sistema, con riconoscimento automatico delle colonne e senza doppioni in caso di importazioni ripetute.
- **Indicatori**: lead del giorno, lead da lavorare, richiami scaduti, tasso di prenotazione e tempo mediano al primo contatto.

Migrazioni: `0002_lead_pazienti.sql`, `0003_b2c_multi_azienda.sql`. Funzione: `supabase/functions/intake`.

Nota sul trattamento dei dati: i lead dei pazienti possono contenere dati relativi alla salute (categoria particolare ai sensi dell'art. 9 GDPR). Prima dell'uso in produzione occorre definire titolarità e nomine a responsabile per ciascuna azienda, informativa e consensi dei moduli, tempi di conservazione di lead e registrazioni, informativa sulla registrazione delle chiamate.
