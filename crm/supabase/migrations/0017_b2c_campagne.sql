-- Campagne Meta preparate dagli agenti: brief scritto dal responsabile, piano e annunci scritti dagli agenti,
-- controllo di conformità e approvazione di una persona prima di qualunque pubblicazione.
begin;

create table public.b2c_campagne (
  id uuid primary key default gen_random_uuid(),
  progetto_id uuid not null references public.b2c_progetti(id) on delete cascade,
  nome text not null check (length(trim(nome)) between 3 and 120),
  stato text not null default 'bozza' check (stato in ('bozza','in_lavorazione','da_approvare','approvata','pubblicata','errore')),
  brief jsonb not null default '{}',        -- prestazione, sede, obiettivo, budget_giorno, durata_giorni, pubblico, punti_forza, tono, vincoli, landing
  piano jsonb,                              -- scritto dall'agente di strategia
  conformita jsonb,                         -- giudizio complessivo dell'agente di conformità
  meta jsonb,                               -- identificativi su Meta dopo la pubblicazione
  created_by uuid references public.profiles(id) on delete set null,
  approvata_da uuid references public.profiles(id) on delete set null, approvata_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index on public.b2c_campagne (progetto_id, created_at desc);

create table public.b2c_campagna_varianti (
  id uuid primary key default gen_random_uuid(),
  campagna_id uuid not null references public.b2c_campagne(id) on delete cascade,
  ordine integer not null default 0,
  formato text not null check (formato in ('statica','video')),
  angolo text not null default '',
  titolo text not null, testo text not null, descrizione text not null default '', cta text not null default '',
  prompt_immagine text not null default '', script_video text not null default '',
  esito_conformita text check (esito_conformita in ('ok','da_correggere','bloccata')),
  rilievi jsonb not null default '[]',
  stato text not null default 'proposta' check (stato in ('proposta','approvata','scartata')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index on public.b2c_campagna_varianti (campagna_id, ordine);

create table public.b2c_campagna_eventi (
  id uuid primary key default gen_random_uuid(),
  campagna_id uuid not null references public.b2c_campagne(id) on delete cascade,
  agente text not null, esito text not null, dettaglio text,
  token_in integer, token_out integer,
  user_id uuid references public.profiles(id) on delete set null,
  at timestamptz not null default now());
create index on public.b2c_campagna_eventi (campagna_id, at desc);

-- Una variante modificata a mano perde il giudizio di conformità: va ricontrollata prima dell'approvazione.
create function private.b2c_campagna_variante_tocca() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  if (new.titolo, new.testo, new.descrizione, new.cta, new.prompt_immagine, new.script_video)
     is distinct from (old.titolo, old.testo, old.descrizione, old.cta, old.prompt_immagine, old.script_video)
     and new.esito_conformita is not distinct from old.esito_conformita then
    new.esito_conformita := null; new.rilievi := '[]'::jsonb;
    update public.b2c_campagne set stato = 'in_lavorazione', approvata_da = null, approvata_at = null, updated_at = now()
      where id = new.campagna_id and stato in ('da_approvare','approvata');
  elsif new.stato is distinct from old.stato then
    -- la scelta degli annunci cambiata dopo l'approvazione va approvata di nuovo
    update public.b2c_campagne set stato = 'da_approvare', approvata_da = null, approvata_at = null, updated_at = now()
      where id = new.campagna_id and stato = 'approvata';
  end if;
  return new;
end $$;
create trigger b2c_campagna_variante_tocca before update on public.b2c_campagna_varianti for each row execute function private.b2c_campagna_variante_tocca();

-- Il brief modificato riporta la campagna in bozza: piano e annunci non corrispondono più.
create function private.b2c_campagna_tocca() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if new.brief is distinct from old.brief and new.stato is not distinct from old.stato and old.stato <> 'pubblicata' then
    new.stato := 'bozza'; new.approvata_da := null; new.approvata_at := null;
  end if;
  return new;
end $$;
create trigger b2c_campagna_tocca before update on public.b2c_campagne for each row execute function private.b2c_campagna_tocca();

create function public.b2c_campagna_gestibile(p_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.b2c_campagne c where c.id = p_id and private.b2c_gestisce_progetto(c.progetto_id));
$$;

-- Approvazione: solo un responsabile, solo dopo il controllo di conformità, solo con annunci senza rilievi aperti.
create function public.b2c_campagna_approva(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.b2c_campagne; n integer; aperti integer;
begin
  select * into c from public.b2c_campagne where id = p_id for update;
  if c.id is null or not private.b2c_gestisce_progetto(c.progetto_id) then raise exception 'Campagna non trovata o non gestibile.'; end if;
  if c.stato <> 'da_approvare' then raise exception 'La campagna non è in attesa di approvazione: esegui prima il controllo di conformità.'; end if;
  select count(*) filter (where stato = 'approvata'), count(*) filter (where stato = 'approvata' and esito_conformita is distinct from 'ok')
    into n, aperti from public.b2c_campagna_varianti where campagna_id = p_id;
  if n = 0 then raise exception 'Approva almeno un annuncio prima di approvare la campagna.'; end if;
  if aperti > 0 then raise exception 'Ci sono annunci approvati con rilievi di conformità aperti o non ancora controllati.'; end if;
  update public.b2c_campagne set stato = 'approvata', approvata_da = (select auth.uid()), approvata_at = now() where id = p_id;
  insert into public.b2c_campagna_eventi (campagna_id, agente, esito, dettaglio, user_id) values (p_id, 'approvazione', 'ok', n || ' annunci approvati', (select auth.uid()));
end $$;

alter table public.b2c_campagne enable row level security;
alter table public.b2c_campagna_varianti enable row level security;
alter table public.b2c_campagna_eventi enable row level security;

-- Le campagne spendono budget: le vede e le gestisce solo chi gestisce il progetto.
create policy campagne_lettura on public.b2c_campagne for select to authenticated using (private.b2c_gestisce_progetto(progetto_id));
create policy campagne_crea on public.b2c_campagne for insert to authenticated with check (private.b2c_gestisce_progetto(progetto_id) and created_by = (select auth.uid()));
create policy campagne_modifica on public.b2c_campagne for update to authenticated using (private.b2c_gestisce_progetto(progetto_id) and stato <> 'pubblicata') with check (private.b2c_gestisce_progetto(progetto_id));
create policy campagne_elimina on public.b2c_campagne for delete to authenticated using (private.b2c_gestisce_progetto(progetto_id) and stato <> 'pubblicata');
create policy varianti_lettura on public.b2c_campagna_varianti for select to authenticated using (exists (select 1 from public.b2c_campagne c where c.id = campagna_id));
create policy varianti_modifica on public.b2c_campagna_varianti for update to authenticated
  using (exists (select 1 from public.b2c_campagne c where c.id = campagna_id and c.stato <> 'pubblicata')) with check (exists (select 1 from public.b2c_campagne c where c.id = campagna_id));
create policy eventi_lettura on public.b2c_campagna_eventi for select to authenticated using (exists (select 1 from public.b2c_campagne c where c.id = campagna_id));

revoke all on public.b2c_campagne, public.b2c_campagna_varianti, public.b2c_campagna_eventi from anon, authenticated;
grant select, delete on public.b2c_campagne to authenticated;
grant insert (progetto_id, nome, brief, created_by) on public.b2c_campagne to authenticated;
grant update (nome, brief) on public.b2c_campagne to authenticated;
grant select on public.b2c_campagna_varianti, public.b2c_campagna_eventi to authenticated;
grant update (titolo, testo, descrizione, cta, prompt_immagine, script_video, stato) on public.b2c_campagna_varianti to authenticated;
grant all on public.b2c_campagne, public.b2c_campagna_varianti, public.b2c_campagna_eventi to service_role;

revoke all on function public.b2c_campagna_gestibile(uuid), public.b2c_campagna_approva(uuid) from public, anon;
grant execute on function public.b2c_campagna_gestibile(uuid), public.b2c_campagna_approva(uuid) to authenticated;

commit;
