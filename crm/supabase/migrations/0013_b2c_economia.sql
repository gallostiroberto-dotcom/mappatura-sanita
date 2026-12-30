-- Squadre, parametri economici del progetto e registro delle chiusure (contratti firmati).
create table public.b2c_squadre (
  id uuid primary key default gen_random_uuid(),
  progetto_id uuid not null references public.b2c_progetti(id) on delete cascade,
  nome text not null,
  colore text not null default '#0fb985',
  minimo int not null default 0 check (minimo >= 0),
  target int not null default 0 check (target >= 0),
  created_at timestamptz not null default now(),
  unique (progetto_id, nome)
);
alter table public.b2c_operatori add column squadra_id uuid references public.b2c_squadre(id) on delete set null;
alter table public.b2c_operatori add column compenso_lead numeric(10,2) check (compenso_lead >= 0);
create index b2c_operatori_squadra on public.b2c_operatori(squadra_id);

create table public.b2c_economia (
  progetto_id uuid primary key references public.b2c_progetti(id) on delete cascade,
  fee_base numeric(10,2) not null default 100 check (fee_base >= 0),
  soglia int not null default 18 check (soglia >= 0),
  fee_oltre numeric(10,2) not null default 300 check (fee_oltre >= 0),
  bonus jsonb not null default '[{"soglia":65000,"bonus":1000},{"soglia":100000,"bonus":3000}]',
  costo_template numeric(10,4) not null default 0.15 check (costo_template >= 0),
  compenso_operatore numeric(10,2) not null default 130 check (compenso_operatore >= 0),
  updated_at timestamptz not null default now()
);

create table public.b2c_chiusure (
  id uuid primary key default gen_random_uuid(),
  progetto_id uuid not null references public.b2c_progetti(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  pagamento_id uuid unique references public.b2c_pagamenti(id) on delete set null,
  data date not null,
  intestatario text,
  operatore_id uuid references public.b2c_operatori(id) on delete set null,
  valore numeric(12,2) not null default 0 check (valore >= 0),
  note text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index b2c_chiusure_progetto on public.b2c_chiusure(progetto_id, data desc);
create index b2c_chiusure_lead on public.b2c_chiusure(lead_id);
create index b2c_chiusure_operatore on public.b2c_chiusure(operatore_id);
create index b2c_chiusure_user on public.b2c_chiusure(created_by);

alter table public.b2c_squadre enable row level security;
alter table public.b2c_economia enable row level security;
alter table public.b2c_chiusure enable row level security;
create policy b2c_squadre_select on public.b2c_squadre for select to authenticated
  using (exists (select 1 from public.b2c_progetti p where p.id = progetto_id and private.sees_azienda(p.azienda_id)));
create policy b2c_squadre_insert on public.b2c_squadre for insert to authenticated with check (private.b2c_gestisce_progetto(progetto_id));
create policy b2c_squadre_update on public.b2c_squadre for update to authenticated using (private.b2c_gestisce_progetto(progetto_id)) with check (private.b2c_gestisce_progetto(progetto_id));
create policy b2c_squadre_delete on public.b2c_squadre for delete to authenticated using (private.b2c_gestisce_progetto(progetto_id));
-- Condizioni economiche: le leggono amministratore, manager e sola lettura; le modifica l'amministratore.
create policy b2c_economia_select on public.b2c_economia for select to authenticated
  using (exists (select 1 from public.b2c_progetti p where p.id = progetto_id and private.b2c_ruolo(p.azienda_id) in ('admin','manager','lettura')));
create policy b2c_economia_insert on public.b2c_economia for insert to authenticated with check ((select private.is_admin()));
create policy b2c_economia_update on public.b2c_economia for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
-- Chiusure: l'operatore vede solo le proprie; le registrano amministratore e manager.
create policy b2c_chiusure_select on public.b2c_chiusure for select to authenticated using (
  exists (select 1 from public.b2c_progetti p where p.id = progetto_id and private.b2c_ruolo(p.azienda_id) in ('admin','manager','capo','lettura'))
  or operatore_id in (select m.operatore_id from public.b2c_membri m where m.user_id = (select auth.uid())));
create policy b2c_chiusure_insert on public.b2c_chiusure for insert to authenticated with check (private.b2c_gestisce_progetto(progetto_id));
create policy b2c_chiusure_update on public.b2c_chiusure for update to authenticated using (private.b2c_gestisce_progetto(progetto_id)) with check (private.b2c_gestisce_progetto(progetto_id));
create policy b2c_chiusure_delete on public.b2c_chiusure for delete to authenticated using (private.b2c_gestisce_progetto(progetto_id));

-- Classifica degli obiettivi: date e operatore di ogni chiusura, senza nomi dei pazienti né importi, per tutti i membri dell'azienda.
create function public.b2c_sfida(p uuid) returns table (data date, operatore_id uuid)
language sql stable security definer set search_path = '' as $$
  select c.data, c.operatore_id from public.b2c_chiusure c
  where c.progetto_id = p and c.data >= (current_date - interval '14 months')
    and private.sees_azienda((select azienda_id from public.b2c_progetti where id = p))
$$;
revoke all on function public.b2c_sfida(uuid) from public, anon;
grant execute on function public.b2c_sfida(uuid) to authenticated;
