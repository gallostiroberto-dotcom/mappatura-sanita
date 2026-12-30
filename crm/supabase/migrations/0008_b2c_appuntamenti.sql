-- Appuntamenti (welcome call, televisite) per progetto B2C. external_id rende idempotente il caricamento da esportazione.
create table public.b2c_appuntamenti (
  id uuid primary key default gen_random_uuid(),
  progetto_id uuid not null references public.b2c_progetti(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  titolo text not null,
  inizio timestamptz not null,
  fine timestamptz,
  stato text not null default 'scheduled' check (stato in ('scheduled','confirmed','completed','cancelled','no_show')),
  advisor text,
  telefono text,
  external_id text,
  created_at timestamptz not null default now(),
  unique (progetto_id, external_id)
);
create index b2c_appuntamenti_inizio on public.b2c_appuntamenti(progetto_id, inizio);
create index b2c_appuntamenti_lead on public.b2c_appuntamenti(lead_id);
alter table public.b2c_appuntamenti enable row level security;
create policy b2c_appuntamenti_select on public.b2c_appuntamenti for select to authenticated
  using (exists (select 1 from public.b2c_progetti p where p.id = progetto_id and private.sees_azienda(p.azienda_id)));
create policy b2c_appuntamenti_insert on public.b2c_appuntamenti for insert to authenticated
  with check ((select private.can_write()) and exists (select 1 from public.b2c_progetti p where p.id = progetto_id and private.sees_azienda(p.azienda_id)));
create policy b2c_appuntamenti_update on public.b2c_appuntamenti for update to authenticated
  using ((select private.can_write()) and exists (select 1 from public.b2c_progetti p where p.id = progetto_id and private.sees_azienda(p.azienda_id)))
  with check ((select private.can_write()) and exists (select 1 from public.b2c_progetti p where p.id = progetto_id and private.sees_azienda(p.azienda_id)));
create policy b2c_appuntamenti_delete on public.b2c_appuntamenti for delete to authenticated using ((select private.is_admin()));
