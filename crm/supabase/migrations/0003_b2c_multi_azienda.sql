-- B2C multi azienda e multi progetto: ogni lead appartiene a un progetto di un'azienda.
-- Gli amministratori vedono tutto; gli altri utenti solo le aziende a cui sono assegnati.

create table public.b2c_aziende (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  created_at timestamptz not null default now()
);
create table public.b2c_progetti (
  id uuid primary key default gen_random_uuid(),
  azienda_id uuid not null references public.b2c_aziende(id) on delete cascade,
  nome text not null,
  attivo boolean not null default true,
  created_at timestamptz not null default now(),
  unique (azienda_id, nome)
);
create table public.b2c_membri (
  azienda_id uuid not null references public.b2c_aziende(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (azienda_id, user_id)
);
create index b2c_membri_user_idx on public.b2c_membri (user_id);

alter table public.leads
  add column azienda_id uuid references public.b2c_aziende(id) on delete restrict,
  add column progetto_id uuid references public.b2c_progetti(id) on delete restrict;
create index leads_azienda_idx on public.leads (azienda_id);
create index leads_progetto_idx on public.leads (progetto_id);

alter table public.integration_keys add column progetto_id uuid references public.b2c_progetti(id) on delete cascade;
create index integration_keys_progetto_idx on public.integration_keys (progetto_id);

create function private.sees_azienda(a uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_admin() or (
    a is not null and private.can_read()
    and exists (select 1 from public.b2c_membri m where m.azienda_id = a and m.user_id = (select auth.uid()))
  )
$$;
revoke execute on function private.sees_azienda(uuid) from public, anon;
grant execute on function private.sees_azienda(uuid) to authenticated;

-- L'azienda del lead deriva sempre dal progetto.
create or replace function private.lead_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  new.telefono_norm := private.norm_phone(new.telefono);
  if new.progetto_id is not null then
    new.azienda_id := (select p.azienda_id from public.b2c_progetti p where p.id = new.progetto_id);
  end if;
  if tg_op = 'UPDATE' and new.first_contact_at is null and old.stato = 'Nuovo' and new.stato <> 'Nuovo' then
    new.first_contact_at := now();
  end if;
  return new;
end $$;

alter table public.b2c_aziende enable row level security;
alter table public.b2c_progetti enable row level security;
alter table public.b2c_membri enable row level security;

create policy b2c_aziende_select on public.b2c_aziende for select to authenticated using ((select private.sees_azienda(id)));
create policy b2c_aziende_insert on public.b2c_aziende for insert to authenticated with check ((select private.is_admin()));
create policy b2c_aziende_update on public.b2c_aziende for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy b2c_aziende_delete on public.b2c_aziende for delete to authenticated using ((select private.is_admin()));

create policy b2c_progetti_select on public.b2c_progetti for select to authenticated using (private.sees_azienda(azienda_id));
create policy b2c_progetti_insert on public.b2c_progetti for insert to authenticated with check ((select private.is_admin()));
create policy b2c_progetti_update on public.b2c_progetti for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy b2c_progetti_delete on public.b2c_progetti for delete to authenticated using ((select private.is_admin()));

create policy b2c_membri_select on public.b2c_membri for select to authenticated using ((select private.is_admin()) or user_id = (select auth.uid()));
create policy b2c_membri_insert on public.b2c_membri for insert to authenticated with check ((select private.is_admin()));
create policy b2c_membri_delete on public.b2c_membri for delete to authenticated using ((select private.is_admin()));

drop policy leads_select on public.leads;
drop policy leads_insert on public.leads;
drop policy leads_update on public.leads;
create policy leads_select on public.leads for select to authenticated using (private.sees_azienda(azienda_id));
create policy leads_insert on public.leads for insert to authenticated
  with check ((select private.can_write()) and private.sees_azienda(azienda_id));
create policy leads_update on public.leads for update to authenticated
  using ((select private.can_write()) and private.sees_azienda(azienda_id))
  with check ((select private.can_write()) and private.sees_azienda(azienda_id));

-- Le chiamate seguono la visibilità del lead a cui appartengono.
drop policy lead_calls_select on public.lead_calls;
drop policy lead_calls_insert on public.lead_calls;
create policy lead_calls_select on public.lead_calls for select to authenticated
  using (exists (select 1 from public.leads l where l.id = lead_id));
create policy lead_calls_insert on public.lead_calls for insert to authenticated
  with check ((select private.can_write()) and exists (select 1 from public.leads l where l.id = lead_id));

-- Lo stesso identificativo di origine può ripetersi in progetti diversi: l'unicità vale dentro il progetto.
alter table public.leads drop constraint leads_source_external_id_key;
alter table public.leads add constraint leads_progetto_source_external_key unique (progetto_id, source, external_id);
