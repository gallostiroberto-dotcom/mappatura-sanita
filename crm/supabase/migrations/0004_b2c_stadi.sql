-- Stadi dei lead configurabili per progetto, con storico dei cambi di stadio.

create table public.b2c_stages (
  id uuid primary key default gen_random_uuid(),
  progetto_id uuid not null references public.b2c_progetti(id) on delete cascade,
  nome text not null,
  ordine int not null default 0,
  colore text not null default '#7f90ae' check (colore ~ '^#[0-9a-fA-F]{6}$'),
  is_won boolean not null default false,
  is_lost boolean not null default false,
  is_pool boolean not null default false,
  created_at timestamptz not null default now(),
  unique (progetto_id, nome)
);
create index b2c_stages_progetto_idx on public.b2c_stages (progetto_id, ordine);

alter table public.leads drop constraint leads_stato_check;
alter table public.leads
  add column stage_id uuid references public.b2c_stages(id) on delete restrict,
  add column citta text,
  add column operatore text,
  add column tag text;
create index leads_stage_idx on public.leads (stage_id);

create table public.b2c_stage_events (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  from_nome text,
  to_nome text,
  at timestamptz not null default now(),
  by_user uuid references public.profiles(id) on delete set null,
  causa text not null default 'cambio stadio'
);
create index b2c_stage_events_lead_idx on public.b2c_stage_events (lead_id, at);
create index b2c_stage_events_user_idx on public.b2c_stage_events (by_user);

-- Ogni nuovo progetto parte con una pipeline predefinita, modificabile.
create function private.progetto_default_stages() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.b2c_stages (progetto_id, nome, ordine, colore, is_won, is_lost) values
    (new.id, 'Nuovo', 1, '#257de0', false, false),
    (new.id, 'Da richiamare', 2, '#c98a00', false, false),
    (new.id, 'Contattato', 3, '#6b5bd2', false, false),
    (new.id, 'Prenotato', 4, '#1f9d62', true, false),
    (new.id, 'Non interessato', 5, '#7f90ae', false, true),
    (new.id, 'Non raggiungibile', 6, '#7f90ae', false, true);
  return null;
end $$;
create trigger b2c_progetti_default_stages after insert on public.b2c_progetti
  for each row execute function private.progetto_default_stages();

-- Lo stadio appartiene sempre al progetto del lead; `stato` ne riporta il nome.
create or replace function private.lead_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  new.telefono_norm := private.norm_phone(new.telefono);
  if new.progetto_id is not null then
    new.azienda_id := (select p.azienda_id from public.b2c_progetti p where p.id = new.progetto_id);
    if new.stage_id is null or not exists (select 1 from public.b2c_stages s where s.id = new.stage_id and s.progetto_id = new.progetto_id) then
      new.stage_id := (select s.id from public.b2c_stages s where s.progetto_id = new.progetto_id order by s.ordine, s.created_at limit 1);
    end if;
  else
    new.stage_id := null;
  end if;
  if new.stage_id is not null then
    new.stato := (select s.nome from public.b2c_stages s where s.id = new.stage_id);
  end if;
  if tg_op = 'UPDATE' and new.first_contact_at is null and old.stage_id is not null and new.stage_id is distinct from old.stage_id then
    new.first_contact_at := now();
  end if;
  return new;
end $$;

create function private.lead_stage_event() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.b2c_stage_events (lead_id, to_nome, at, by_user, causa)
    values (new.id, new.stato, new.created_at, (select auth.uid()), 'acquisizione');
  elsif new.stage_id is distinct from old.stage_id then
    insert into public.b2c_stage_events (lead_id, from_nome, to_nome, by_user)
    values (new.id, old.stato, new.stato, (select auth.uid()));
  end if;
  return null;
end $$;
create trigger leads_stage_event after insert or update of stage_id on public.leads
  for each row execute function private.lead_stage_event();

-- Rinominare uno stadio aggiorna il nome riportato sui lead.
create function private.stage_after_rename() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.nome is distinct from old.nome then
    update public.leads set stato = new.nome where stage_id = new.id;
  end if;
  return null;
end $$;
create trigger b2c_stages_rename after update of nome on public.b2c_stages
  for each row execute function private.stage_after_rename();

revoke execute on all functions in schema private from public, anon;
grant execute on function private.user_role(), private.can_read(), private.can_write(), private.is_admin(), private.sees_azienda(uuid) to authenticated;

alter table public.b2c_stages enable row level security;
alter table public.b2c_stage_events enable row level security;

create policy b2c_stages_select on public.b2c_stages for select to authenticated
  using (exists (select 1 from public.b2c_progetti p where p.id = progetto_id));
create policy b2c_stages_insert on public.b2c_stages for insert to authenticated with check ((select private.is_admin()));
create policy b2c_stages_update on public.b2c_stages for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy b2c_stages_delete on public.b2c_stages for delete to authenticated using ((select private.is_admin()));

create policy b2c_stage_events_select on public.b2c_stage_events for select to authenticated
  using (exists (select 1 from public.leads l where l.id = lead_id));

-- Progetti già esistenti senza stadi ricevono la pipeline predefinita.
insert into public.b2c_stages (progetto_id, nome, ordine, colore, is_won, is_lost)
select p.id, v.nome, v.ordine, v.colore, v.won, v.lost
from public.b2c_progetti p
cross join (values ('Nuovo', 1, '#257de0', false, false), ('Da richiamare', 2, '#c98a00', false, false), ('Contattato', 3, '#6b5bd2', false, false),
  ('Prenotato', 4, '#1f9d62', true, false), ('Non interessato', 5, '#7f90ae', false, true), ('Non raggiungibile', 6, '#7f90ae', false, true)) as v(nome, ordine, colore, won, lost)
where not exists (select 1 from public.b2c_stages s where s.progetto_id = p.id);
