export type Role = 'admin' | 'member' | 'viewer' | 'b2c' | 'pending'
export type StageKind = 'open' | 'won' | 'parked' | 'lost'

export interface Profile { id: string; email: string; full_name: string; role: Role; created_at: string }
export interface Stage { key: string; position: number; kind: StageKind; sla_days: number | null; probability: number }

export interface Deal {
  id: string
  company_id: string
  stage: string
  stage_since: string
  priority: 'Alta' | 'Media' | 'Bassa' | null
  owner_id: string | null
  note: string | null
  next_action: string | null
  next_action_due: string | null
  probability: number | null
  ev_offerta: number | null
  ebitda_normalizzato: number | null
  pfn: number | null
  referente: string | null
  docs: Record<string, boolean>
}

/** Riga leggera caricata in memoria per pipeline, elenchi e analisi. */
export interface Row {
  id: string
  denominazione: string
  comune: string | null
  provincia: string | null
  regione: string | null
  perimetro: string | null
  tipo_cat: string | null
  regime_cat: string | null
  tier: 'A' | 'B' | 'C' | null
  fatturato: number | null
  utile: number | null
  ebitda: number | null
  contendibilita: string | null
  gruppo: string | null
  msk: string | null
  deal: Deal
}

export interface Company extends Omit<Row, 'deal'> {
  legacy_key: string
  ragione_sociale: string | null
  piva: string | null
  regime: string | null
  tipo: string | null
  specialita: string | null
  specialita_tags: string[]
  posti_letto: string | null
  sale_operatorie: string | null
  mix: string | null
  controllo: string | null
  immobile: string | null
  tipicita: string | null
  motivazione: string | null
  fonte: string | null
  note: string | null
  ceo: string | null
  pec: string | null
}

export const ACTIVITY_TYPES = ['Chiamata', 'Email/PEC', 'Incontro/Visita', 'Appuntamento', 'Documento', 'Nota', 'Altro'] as const
export type ActivityType = (typeof ACTIVITY_TYPES)[number]

export interface Activity {
  id: string
  company_id: string
  type: ActivityType
  occurred_at: string
  esito: number | null
  testo: string
  author_id: string | null
  author_name: string | null
}

export interface Task {
  id: string
  company_id: string
  title: string
  kind: 'Task' | 'Richiamo'
  due_date: string
  assignee_id: string | null
  done_at: string | null
  source: 'manual' | 'automation'
  created_at: string
}

export interface Contact { id: string; company_id: string; nome: string; ruolo: string | null; email: string | null; telefono: string | null; note: string | null }
export interface Rule { id: string; name: string; trigger_stage: string; task_title: string; due_in_days: number; active: boolean }
export interface StageChange { id: number; company_id: string; from_stage: string | null; to_stage: string; changed_by: string | null; changed_at: string }

export interface LeadStage { id: string; progetto_id: string; nome: string; ordine: number; colore: string; is_won: boolean; is_lost: boolean; is_pool: boolean }
export interface StageEvent { id: string; lead_id: string; from_nome: string | null; to_nome: string | null; at: string; by_user: string | null; causa: string }
export const LEAD_SOURCES: Record<string, string> = { meta: 'Meta', google: 'Google Ads', web: 'Sito web', n8n: 'n8n', telefono: 'Telefono', manuale: 'Manuale', whatsapp: 'WhatsApp', altro: 'Altro' }

export interface Lead {
  id: string
  nome: string | null
  cognome: string | null
  telefono: string | null
  email: string | null
  sede: string | null
  prestazione: string | null
  messaggio: string | null
  source: string
  campagna: string | null
  form: string | null
  stato: string
  stage_id: string | null
  citta: string | null
  operatore: string | null
  tag: string | null
  owner_id: string | null
  next_call_at: string | null
  note: string | null
  consenso_privacy: boolean
  consenso_marketing: boolean
  first_contact_at: string | null
  created_at: string
  azienda_id: string | null
  progetto_id: string | null
}

export interface Azienda { id: string; nome: string }
export interface Progetto { id: string; azienda_id: string; nome: string; attivo: boolean }

export interface LeadCall {
  id: string
  lead_id: string
  direction: 'in' | 'out'
  started_at: string
  duration_sec: number | null
  esito: string | null
  recording_url: string | null
  provider: string | null
  agente: string | null
  note: string | null
  author_id: string | null
}

export interface IntegrationKey { id: string; label: string; source: string; sede: string | null; progetto_id: string | null; key_prefix: string; active: boolean; created_at: string; last_used_at: string | null }

export const DOCS = [
  ['nda', 'NDA'], ['im', 'Info memorandum'], ['bp', 'Business plan'], ['loi', 'LOI'], ['dd', 'Due diligence'], ['spa', 'SPA'],
] as const
