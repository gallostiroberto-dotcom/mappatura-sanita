-- Lead pazienti da campagne (Meta, Google, siti, n8n) e chiamate dal centralino

create table public.integration_keys (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  source text not null default 'web' check (source in ('meta','google','web','n8n','telefono','altro')),
  sede text,
  key_hash text not null unique,
  key_prefix text not null,
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index integration_keys_created_by_idx on public.integration_keys (created_by);

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  nome text,
  cognome text,
  telefono text,
  telefono_norm text,
  email text,
  sede text,
  prestazione text,
  messaggio text,
  source text not null default 'manuale' check (source in ('meta','google','web','n8n','telefono','manuale','altro')),
  campagna text,
  form text,
  external_id text,
  stato text not null default 'Nuovo' check (stato in ('Nuovo','Da richiamare','Contattato','Prenotato','Non interessato','Non raggiungibile')),
  owner_id uuid references public.profiles(id) on delete set null,
  next_call_at timestamptz,
  note text,
  consenso_privacy boolean not null default false,
  consenso_marketing boolean not null default false,
  consenso_at timestamptz,
  first_contact_at timestamptz,
  raw jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source, external_id)
);
create index leads_created_idx on public.leads (created_at desc);
create index leads_stato_idx on public.leads (stato);
create index leads_phone_idx on public.leads (telefono_norm);
create index leads_owner_idx on public.leads (owner_id);

create table public.lead_calls (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  direction text not null default 'out' check (direction in ('in','out')),
  started_at timestamptz not null default now(),
  duration_sec int check (duration_sec >= 0),
  esito text,
  recording_url text check (recording_url is null or recording_url like 'https://%'),
  provider text,
  external_id text unique,
  agente text,
  telefono text,
  note text,
  author_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index lead_calls_lead_idx on public.lead_calls (lead_id);
create index lead_calls_author_idx on public.lead_calls (author_id);

-- Numero normalizzato per l'abbinamento chiamata-lead: solo cifre, prefisso 39 per i numeri italiani.
create function private.norm_phone(p text) returns text
language sql immutable set search_path = '' as $$
  select case
    when d = '' then null
    when d like '00%' then substr(d, 3)
    when length(d) between 6 and 11 and left(d, 1) in ('3', '0') then '39' || d
    else d
  end
  from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) x
$$;

create function private.lead_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  new.telefono_norm := private.norm_phone(new.telefono);
  if tg_op = 'UPDATE' and new.first_contact_at is null and old.stato = 'Nuovo' and new.stato <> 'Nuovo' then
    new.first_contact_at := now();
  end if;
  return new;
end $$;

create trigger leads_before_write before insert or update on public.leads
  for each row execute function private.lead_before_write();

-- La prima chiamata registrata segna il primo contatto (tempo di risposta al lead).
create function private.lead_call_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.leads set first_contact_at = new.started_at
  where id = new.lead_id and first_contact_at is null;
  return null;
end $$;

create trigger lead_calls_after_insert after insert on public.lead_calls
  for each row execute function private.lead_call_after_insert();

revoke execute on all functions in schema private from public, anon;
grant execute on function private.user_role(), private.can_read(), private.can_write(), private.is_admin() to authenticated;

alter table public.integration_keys enable row level security;
alter table public.leads enable row level security;
alter table public.lead_calls enable row level security;

create policy keys_select_admin on public.integration_keys for select to authenticated using ((select private.is_admin()));
create policy keys_insert_admin on public.integration_keys for insert to authenticated with check ((select private.is_admin()));
create policy keys_update_admin on public.integration_keys for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy keys_delete_admin on public.integration_keys for delete to authenticated using ((select private.is_admin()));

create policy leads_select on public.leads for select to authenticated using ((select private.can_read()));
create policy leads_insert on public.leads for insert to authenticated with check ((select private.can_write()));
create policy leads_update on public.leads for update to authenticated
  using ((select private.can_write())) with check ((select private.can_write()));
create policy leads_delete_admin on public.leads for delete to authenticated using ((select private.is_admin()));

create policy lead_calls_select on public.lead_calls for select to authenticated using ((select private.can_read()));
create policy lead_calls_insert on public.lead_calls for insert to authenticated with check ((select private.can_write()));
create policy lead_calls_delete_admin on public.lead_calls for delete to authenticated using ((select private.is_admin()));
