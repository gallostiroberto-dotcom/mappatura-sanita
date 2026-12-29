-- CRM M&A sanita privata: schema iniziale
-- Ruoli: admin (tutto), member (lettura/scrittura), viewer (sola lettura), pending (nessun accesso)

create schema if not exists private;

-- ---------------------------------------------------------------- profili
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  role text not null default 'pending' check (role in ('admin','member','viewer','pending')),
  created_at timestamptz not null default now()
);

create function private.user_role() returns text
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = (select auth.uid())
$$;

create function private.can_read() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.user_role() in ('admin','member','viewer'), false)
$$;

create function private.can_write() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.user_role() in ('admin','member'), false)
$$;

create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.user_role() = 'admin', false)
$$;

-- Il primo utente registrato diventa admin; i successivi restano in attesa di approvazione.
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    case when not exists (select 1 from public.profiles) then 'admin' else 'pending' end
  );
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------------------------------------------------------------- stadi pipeline
create table public.pipeline_stages (
  key text primary key,
  position int not null,
  kind text not null check (kind in ('open','won','parked','lost')),
  sla_days int,
  probability int not null default 0 check (probability between 0 and 100)
);

insert into public.pipeline_stages (key, position, kind, sla_days, probability) values
  ('Qualified', 1, 'open', 14, 2),
  ('First Contact / NDA', 2, 'open', 14, 5),
  ('Preliminary Analysis', 3, 'open', 21, 10),
  ('IOI', 4, 'open', 21, 20),
  ('Management Meeting', 5, 'open', 14, 30),
  ('LOI / Exclusivity', 6, 'open', 30, 50),
  ('Due Diligence', 7, 'open', 60, 65),
  ('Binding Offer / SPA', 8, 'open', 30, 80),
  ('Signing', 9, 'open', 14, 90),
  ('Closing', 10, 'open', 30, 95),
  ('Integration (PMI)', 11, 'won', 100, 100),
  ('On Hold', 12, 'parked', null, 0),
  ('Non-contestable (Group)', 13, 'parked', null, 0),
  ('Passed', 14, 'lost', null, 0),
  ('Lost', 15, 'lost', null, 0),
  ('Excluded', 16, 'lost', null, 0);

-- ---------------------------------------------------------------- strutture
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  legacy_key text not null unique,
  perimetro text,
  regione text,
  provincia text,
  denominazione text not null,
  ragione_sociale text,
  piva text,
  comune text,
  regime text,
  regime_cat text,
  tipo text,
  tipo_cat text,
  specialita text,
  specialita_tags text[] not null default '{}',
  posti_letto text,
  posti_letto_num int,
  sale_operatorie text,
  fatturato numeric,
  utile numeric,
  ebitda numeric,
  mix text,
  controllo text,
  immobile text,
  tipicita text,
  tier text check (tier in ('A','B','C')),
  motivazione text,
  fonte text,
  note text,
  msk text,
  contendibilita text,
  gruppo text,
  ceo text,
  pec text,
  lat double precision,
  lon double precision,
  created_at timestamptz not null default now()
);
create index companies_regione_idx on public.companies (regione);
create index companies_tier_idx on public.companies (tier);

-- ---------------------------------------------------------------- deal (uno per struttura)
create table public.deals (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null unique references public.companies(id) on delete cascade,
  stage text not null default 'Qualified' references public.pipeline_stages(key) on update cascade,
  stage_since timestamptz not null default now(),
  priority text check (priority in ('Alta','Media','Bassa')),
  owner_id uuid references public.profiles(id) on delete set null,
  note text,
  next_action text,
  next_action_due date,
  probability int check (probability between 0 and 100),
  ev_offerta numeric,
  ebitda_normalizzato numeric,
  pfn numeric,
  referente text,
  docs jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index deals_stage_idx on public.deals (stage);
create index deals_owner_idx on public.deals (owner_id);

create table public.stage_history (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  from_stage text,
  to_stage text not null,
  changed_by uuid references public.profiles(id) on delete set null,
  changed_at timestamptz not null default now()
);
create index stage_history_company_idx on public.stage_history (company_id);
create index stage_history_changed_by_idx on public.stage_history (changed_by);
create index stage_history_changed_at_idx on public.stage_history (changed_at);

-- ---------------------------------------------------------------- contatti, attivita, task
create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  nome text not null,
  ruolo text,
  email text,
  telefono text,
  note text,
  created_at timestamptz not null default now()
);
create index contacts_company_idx on public.contacts (company_id);

create table public.activities (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  type text not null check (type in ('Chiamata','Email/PEC','Incontro/Visita','Appuntamento','Documento','Nota','Altro')),
  occurred_at timestamptz not null default now(),
  esito int check (esito between 1 and 10),
  testo text not null default '',
  author_id uuid references public.profiles(id) on delete set null,
  author_name text,
  created_at timestamptz not null default now()
);
create index activities_company_idx on public.activities (company_id);
create index activities_author_idx on public.activities (author_id);
create index activities_occurred_idx on public.activities (occurred_at);

create table public.automation_rules (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  trigger_stage text not null references public.pipeline_stages(key) on update cascade on delete cascade,
  task_title text not null,
  due_in_days int not null default 3 check (due_in_days >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index automation_rules_stage_idx on public.automation_rules (trigger_stage);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  title text not null,
  kind text not null default 'Task' check (kind in ('Task','Richiamo')),
  due_date date not null default current_date,
  assignee_id uuid references public.profiles(id) on delete set null,
  done_at timestamptz,
  source text not null default 'manual' check (source in ('manual','automation')),
  rule_id uuid references public.automation_rules(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index tasks_company_idx on public.tasks (company_id);
create index tasks_assignee_idx on public.tasks (assignee_id);
create index tasks_rule_idx on public.tasks (rule_id);
create index tasks_created_by_idx on public.tasks (created_by);
create index tasks_open_due_idx on public.tasks (due_date) where done_at is null;

insert into public.automation_rules (name, trigger_stage, task_title, due_in_days) values
  ('Primo contatto', 'First Contact / NDA', 'Inviare NDA e fissare la call introduttiva con la proprietà', 3),
  ('Raccolta dati', 'Preliminary Analysis', 'Richiedere bilanci degli ultimi 3 esercizi e dati di produzione per branca', 5),
  ('Offerta indicativa', 'IOI', 'Predisporre IOI con range EV/EBITDA e ipotesi su PFN', 10),
  ('Management meeting', 'Management Meeting', 'Organizzare management meeting e visita della struttura', 7),
  ('Lettera di intenti', 'LOI / Exclusivity', 'Finalizzare LOI con esclusiva; verificare autorizzazioni e accreditamento', 10),
  ('Avvio due diligence', 'Due Diligence', 'Avviare DD finanziaria, legale, fiscale, autorizzativa e immobiliare', 5),
  ('Contratto', 'Binding Offer / SPA', 'Negoziare SPA: garanzie, earn-out, lock-up e condizioni sospensive', 14),
  ('Dossier sospeso', 'On Hold', 'Rivalutare il dossier sospeso', 60);

-- ---------------------------------------------------------------- automazioni su cambio stadio
create function private.deal_before_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE'
     and new.stage is distinct from old.stage
     and new.stage_since = old.stage_since then
    new.stage_since := now();
  end if;
  return new;
end $$;

create trigger deals_before_write
  before insert or update on public.deals
  for each row execute function private.deal_before_write();

create function private.deal_after_stage_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into public.stage_history (company_id, from_stage, to_stage, changed_by)
  values (new.company_id, old.stage, new.stage, (select auth.uid()));

  insert into public.tasks (company_id, title, due_date, assignee_id, source, rule_id, created_by)
  select new.company_id, r.task_title, current_date + r.due_in_days,
         coalesce(new.owner_id, (select auth.uid())), 'automation', r.id, (select auth.uid())
  from public.automation_rules r
  where r.active and r.trigger_stage = new.stage;
  return null;
end $$;

create trigger deals_after_stage_change
  after update of stage on public.deals
  for each row when (old.stage is distinct from new.stage)
  execute function private.deal_after_stage_change();

-- ---------------------------------------------------------------- permessi e RLS
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
revoke execute on all functions in schema private from public, anon;
grant execute on function private.user_role(), private.can_read(), private.can_write(), private.is_admin() to authenticated;

alter table public.profiles enable row level security;
alter table public.pipeline_stages enable row level security;
alter table public.companies enable row level security;
alter table public.deals enable row level security;
alter table public.stage_history enable row level security;
alter table public.contacts enable row level security;
alter table public.activities enable row level security;
alter table public.automation_rules enable row level security;
alter table public.tasks enable row level security;

create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.can_read()));
create policy profiles_update_admin on public.profiles for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy stages_select on public.pipeline_stages for select to authenticated using ((select private.can_read()));
create policy stages_update_admin on public.pipeline_stages for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy rules_select on public.automation_rules for select to authenticated using ((select private.can_read()));
create policy rules_insert_admin on public.automation_rules for insert to authenticated with check ((select private.is_admin()));
create policy rules_update_admin on public.automation_rules for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy rules_delete_admin on public.automation_rules for delete to authenticated using ((select private.is_admin()));

create policy companies_select on public.companies for select to authenticated using ((select private.can_read()));
create policy companies_insert on public.companies for insert to authenticated with check ((select private.can_write()));
create policy companies_update on public.companies for update to authenticated
  using ((select private.can_write())) with check ((select private.can_write()));
create policy companies_delete_admin on public.companies for delete to authenticated using ((select private.is_admin()));

create policy deals_select on public.deals for select to authenticated using ((select private.can_read()));
create policy deals_insert on public.deals for insert to authenticated with check ((select private.can_write()));
create policy deals_update on public.deals for update to authenticated
  using ((select private.can_write())) with check ((select private.can_write()));

create policy history_select on public.stage_history for select to authenticated using ((select private.can_read()));
create policy history_insert on public.stage_history for insert to authenticated with check ((select private.can_write()));

create policy contacts_select on public.contacts for select to authenticated using ((select private.can_read()));
create policy contacts_insert on public.contacts for insert to authenticated with check ((select private.can_write()));
create policy contacts_update on public.contacts for update to authenticated
  using ((select private.can_write())) with check ((select private.can_write()));
create policy contacts_delete on public.contacts for delete to authenticated using ((select private.can_write()));

create policy activities_select on public.activities for select to authenticated using ((select private.can_read()));
create policy activities_insert on public.activities for insert to authenticated with check ((select private.can_write()));
create policy activities_delete on public.activities for delete to authenticated
  using (author_id = (select auth.uid()) or (select private.is_admin()));

create policy tasks_select on public.tasks for select to authenticated using ((select private.can_read()));
create policy tasks_insert on public.tasks for insert to authenticated with check ((select private.can_write()));
create policy tasks_update on public.tasks for update to authenticated
  using ((select private.can_write())) with check ((select private.can_write()));
create policy tasks_delete on public.tasks for delete to authenticated using ((select private.can_write()));
