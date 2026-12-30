-- Stato dei pagamenti dei preventivi firmati, per progetto B2C. La coppia (progetto, external_id) rende idempotente il caricamento da esportazione.
create table public.b2c_pagamenti (
  id uuid primary key default gen_random_uuid(),
  progetto_id uuid not null references public.b2c_progetti(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  paziente text not null,
  stato text not null,
  contratto_firmato boolean not null default false,
  data_firma date,
  totale numeric(12,2) not null default 0,
  incassato numeric(12,2) not null default 0,
  residuo numeric(12,2) not null default 0,
  metodo text,
  importo_incasso numeric(12,2),
  commissione numeric(12,2),
  netto_incasso numeric(12,2),
  data_incasso date,
  riferimento text,
  external_id text,
  created_at timestamptz not null default now(),
  unique (progetto_id, external_id)
);
create index b2c_pagamenti_lead on public.b2c_pagamenti(lead_id);
alter table public.b2c_pagamenti enable row level security;
create policy b2c_pagamenti_select on public.b2c_pagamenti for select to authenticated
  using (exists (select 1 from public.b2c_progetti p where p.id = progetto_id and private.sees_azienda(p.azienda_id)));
create policy b2c_pagamenti_insert on public.b2c_pagamenti for insert to authenticated with check ((select private.is_admin()));
create policy b2c_pagamenti_update on public.b2c_pagamenti for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy b2c_pagamenti_delete on public.b2c_pagamenti for delete to authenticated using ((select private.is_admin()));
