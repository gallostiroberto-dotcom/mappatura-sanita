-- WhatsApp Cloud API per i progetti B2C: numeri, messaggi, regole di invio all'ingresso in una fase e coda di esecuzione.
create extension if not exists pg_net;
create extension if not exists pg_cron;

alter table public.leads drop constraint leads_source_check;
alter table public.leads add constraint leads_source_check check (source in ('meta','google','web','n8n','telefono','manuale','whatsapp','altro'));
alter table public.leads add column wa_optout boolean not null default false;

create table public.b2c_wa_numeri (
  phone_number_id text primary key check (phone_number_id ~ '^\d{5,25}$'),
  progetto_id uuid not null references public.b2c_progetti(id) on delete cascade,
  nome text not null,
  numero text,
  booking_url text,
  created_at timestamptz not null default now()
);
create index b2c_wa_numeri_progetto on public.b2c_wa_numeri(progetto_id);

create table public.b2c_wa_messaggi (
  id uuid primary key default gen_random_uuid(),
  progetto_id uuid not null references public.b2c_progetti(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  direzione text not null check (direzione in ('in','out')),
  tipo text not null default 'testo' check (tipo in ('testo','template','altro')),
  testo text,
  template_nome text,
  wa_id text unique,
  stato text not null default 'ricevuto' check (stato in ('ricevuto','inviato','consegnato','letto','errore')),
  errore text,
  causa text not null default 'manuale' check (causa in ('manuale','automatismo','ingresso')),
  by_user uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index b2c_wa_messaggi_lead on public.b2c_wa_messaggi(lead_id, created_at);
create index b2c_wa_messaggi_progetto on public.b2c_wa_messaggi(progetto_id, created_at desc);
create index b2c_wa_messaggi_user on public.b2c_wa_messaggi(by_user);

create table public.b2c_wa_regole (
  id uuid primary key default gen_random_uuid(),
  progetto_id uuid not null references public.b2c_progetti(id) on delete cascade,
  nome text not null,
  stage_id uuid not null references public.b2c_stages(id) on delete cascade,
  template_id uuid not null references public.b2c_template(id) on delete cascade,
  ritardo_min int not null default 0 check (ritardo_min between 0 and 43200),
  richiede_consenso boolean not null default false,
  attivo boolean not null default false,
  created_at timestamptz not null default now()
);
create index b2c_wa_regole_stage on public.b2c_wa_regole(stage_id) where attivo;
create index b2c_wa_regole_progetto on public.b2c_wa_regole(progetto_id);
create index b2c_wa_regole_template on public.b2c_wa_regole(template_id);

create table public.b2c_wa_coda (
  id uuid primary key default gen_random_uuid(),
  regola_id uuid not null references public.b2c_wa_regole(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  esegui_at timestamptz not null,
  stato text not null default 'attesa' check (stato in ('attesa','in_corso','inviato','saltato','errore')),
  esito text,
  created_at timestamptz not null default now(),
  eseguito_at timestamptz,
  unique (regola_id, lead_id)
);
create index b2c_wa_coda_attesa on public.b2c_wa_coda(esegui_at) where stato = 'attesa';
create index b2c_wa_coda_lead on public.b2c_wa_coda(lead_id);

alter table public.b2c_wa_numeri enable row level security;
alter table public.b2c_wa_messaggi enable row level security;
alter table public.b2c_wa_regole enable row level security;
alter table public.b2c_wa_coda enable row level security;
-- Messaggi e coda si scrivono solo dalla funzione server; numeri e regole li gestisce l'amministratore.
create policy b2c_wa_numeri_select on public.b2c_wa_numeri for select to authenticated
  using (exists (select 1 from public.b2c_progetti p where p.id = progetto_id and private.sees_azienda(p.azienda_id)));
create policy b2c_wa_numeri_insert on public.b2c_wa_numeri for insert to authenticated with check ((select private.is_admin()));
create policy b2c_wa_numeri_update on public.b2c_wa_numeri for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy b2c_wa_numeri_delete on public.b2c_wa_numeri for delete to authenticated using ((select private.is_admin()));
create policy b2c_wa_messaggi_select on public.b2c_wa_messaggi for select to authenticated
  using (exists (select 1 from public.b2c_progetti p where p.id = progetto_id and private.sees_azienda(p.azienda_id)));
create policy b2c_wa_regole_select on public.b2c_wa_regole for select to authenticated
  using (exists (select 1 from public.b2c_progetti p where p.id = progetto_id and private.sees_azienda(p.azienda_id)));
create policy b2c_wa_regole_insert on public.b2c_wa_regole for insert to authenticated with check ((select private.is_admin()));
create policy b2c_wa_regole_update on public.b2c_wa_regole for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy b2c_wa_regole_delete on public.b2c_wa_regole for delete to authenticated using ((select private.is_admin()));
create policy b2c_wa_coda_select on public.b2c_wa_coda for select to authenticated
  using (exists (select 1 from public.leads l join public.b2c_progetti p on p.id = l.progetto_id where l.id = lead_id and private.sees_azienda(p.azienda_id)));

-- Ingresso in una fase: mette in coda gli invii delle regole attive.
-- I lead caricati con una data di acquisizione vecchia (importazioni) non generano messaggi.
create function private.wa_enqueue() returns trigger
language plpgsql security definer set search_path = '' as $$
declare l record;
begin
  select id, progetto_id, stage_id, created_at into l from public.leads where id = new.lead_id;
  if l.id is null or l.stage_id is null then return null; end if;
  if new.causa = 'acquisizione' and l.created_at < now() - interval '1 day' then return null; end if;
  insert into public.b2c_wa_coda (regola_id, lead_id, esegui_at)
  select r.id, l.id, now() + make_interval(mins => r.ritardo_min)
  from public.b2c_wa_regole r
  where r.attivo and r.stage_id = l.stage_id and r.progetto_id = l.progetto_id
  on conflict (regola_id, lead_id) do nothing;
  return null;
end $$;
create trigger b2c_stage_events_wa after insert on public.b2c_stage_events
  for each row execute function private.wa_enqueue();

-- Chiave interna con cui il pianificatore si presenta alla funzione server.
create table private.config (key text primary key, value text not null);
insert into private.config values ('wa_cron_key', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''));
create function public.wa_cron_key_ok(k text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.config where key = 'wa_cron_key' and value = k)
$$;
revoke all on function public.wa_cron_key_ok(text) from public, anon, authenticated;
grant execute on function public.wa_cron_key_ok(text) to service_role;

-- Ogni minuto, solo se c'è qualcosa da inviare.
select cron.schedule('wa-coda', '* * * * *', $job$
  select net.http_post(
    url := 'https://sezacnrpxfydmdiexaly.supabase.co/functions/v1/whatsapp',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-key', (select value from private.config where key = 'wa_cron_key')),
    body := '{"action":"coda"}'::jsonb)
  where exists (select 1 from public.b2c_wa_coda where stato = 'attesa' and esegui_at <= now())
$job$);
