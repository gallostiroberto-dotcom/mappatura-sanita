-- Operatori di un progetto B2C. Gli alias riuniscono le sigle con cui la stessa persona compare in lead, chiamate e agenda.
create table public.b2c_operatori (
  id uuid primary key default gen_random_uuid(),
  progetto_id uuid not null references public.b2c_progetti(id) on delete cascade,
  nome text not null,
  email text,
  alias text[] not null default '{}',
  attivo boolean not null default true,
  created_at timestamptz not null default now(),
  unique (progetto_id, nome)
);
alter table public.b2c_operatori enable row level security;
create policy b2c_operatori_select on public.b2c_operatori for select to authenticated
  using (exists (select 1 from public.b2c_progetti p where p.id = progetto_id and private.sees_azienda(p.azienda_id)));
create policy b2c_operatori_insert on public.b2c_operatori for insert to authenticated with check ((select private.is_admin()));
create policy b2c_operatori_update on public.b2c_operatori for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy b2c_operatori_delete on public.b2c_operatori for delete to authenticated using ((select private.is_admin()));
