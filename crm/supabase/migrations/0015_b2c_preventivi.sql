-- Area preventivi: tabelle, calcolo, permessi. Costi, tariffe e testo del contratto sono dati riservati e non stanno nel repository.
-- 01 · Area preventivi per il Deal CRM (Supabase crm-ma-sanita). Usa le funzioni di accesso già presenti nello schema private.
begin;

create table public.b2c_costi_prestazione (
  progetto_id uuid not null references public.b2c_progetti(id) on delete cascade,
  codice_base text not null,               -- codice di b2c_prodotti senza il suffisso di sede (-BO, -MI, ...)
  tipo text not null check (tipo in ('ricovero','ambulatoriale','notte','accessorio')),
  durata_h numeric not null default 0 check (durata_h >= 0),
  costo_chirurgo numeric not null default 0 check (costo_chirurgo >= 0),
  costo_protesi numeric not null default 0 check (costo_protesi >= 0),
  costo_altro numeric not null default 0 check (costo_altro >= 0),
  scontabile boolean not null default true,
  primary key (progetto_id, codice_base));

create table public.b2c_tariffe_sala (
  progetto_id uuid not null references public.b2c_progetti(id) on delete cascade,
  sede text not null, tipo text not null default 'sala' check (tipo in ('sala','notte')),
  ore numeric not null, costo numeric not null check (costo >= 0),
  primary key (progetto_id, sede, tipo, ore));

create table public.b2c_preventivi_regole (
  progetto_id uuid primary key references public.b2c_progetti(id) on delete cascade,
  margine_min numeric not null default 30,           -- % sotto cui serve l'approvazione
  quota_sconto_chirurgo numeric not null default 0.5 check (quota_sconto_chirurgo between 0 and 1),
  sconto_eur_max numeric not null default 500,       -- sconto in euro oltre cui serve l'approvazione
  costo_ambulatoriale numeric not null default 550,  -- costo clinica per intervento ambulatoriale
  costo_polizza numeric not null default 200,        -- polizza offerta al paziente
  quota_polizza_chirurgo numeric not null default 0.5 check (quota_polizza_chirurgo between 0 and 1),
  arrotondamento numeric not null default 100 check (arrotondamento > 0),
  validita_giorni integer not null default 15 check (validita_giorni > 0),
  caparra numeric not null default 1000,
  contratto_versione text not null default 'da-validare',
  contratto_html text);                              -- testo con segnaposto, validato dal legale

create table public.b2c_preventivi (
  id uuid primary key default gen_random_uuid(),
  progetto_id uuid not null references public.b2c_progetti(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  medico_id uuid references public.b2c_medici(id) on delete set null,
  numero bigint generated always as identity,
  sede text not null,
  paziente jsonb not null default '{}',              -- nome, cognome, cf, nascita, luogo_nascita, residenza, email, telefono
  stato text not null default 'bozza' check (stato in ('bozza','da_approvare','inviato','firmato','rifiutato','scaduto','annullato')),
  listino numeric not null, sconto_pct numeric not null default 0, sconto_eur numeric not null default 0,
  totale numeric not null, caparra numeric not null, polizza_omaggio boolean not null default false,
  note text,
  approvato_da uuid references public.profiles(id) on delete set null, approvato_at timestamptz, motivo_approvazione text,
  token_hash text unique, scade_at timestamptz, inviato_at timestamptz, aperto_at timestamptz, firmato_at timestamptz, rifiutato_at timestamptz,
  contratto_versione text, documento_path text, documento_sha256 text, firmato_path text, firmato_sha256 text,
  pagamento_id uuid references public.b2c_pagamenti(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index on public.b2c_preventivi (progetto_id, stato, created_at desc);
create index on public.b2c_preventivi (lead_id);

create table public.b2c_preventivo_righe (
  id uuid primary key default gen_random_uuid(),
  preventivo_id uuid not null references public.b2c_preventivi(id) on delete cascade,
  prodotto_id uuid references public.b2c_prodotti(id) on delete set null,
  codice text not null, nome text not null, prezzo numeric not null, ordine integer not null);
create index on public.b2c_preventivo_righe (preventivo_id);

-- costi e margine separati: li legge solo chi gestisce
create table public.b2c_preventivo_economia (
  preventivo_id uuid primary key references public.b2c_preventivi(id) on delete cascade,
  ore numeric not null, costo_sala numeric not null, costo_chirurgo numeric not null, costo_protesi numeric not null,
  costo_altro numeric not null, margine numeric not null, margine_pct numeric not null);

create table public.b2c_preventivo_eventi (
  id uuid primary key default gen_random_uuid(),
  preventivo_id uuid not null references public.b2c_preventivi(id) on delete cascade,
  tipo text not null, at timestamptz not null default now(), by_user uuid, dati jsonb not null default '{}');
create index on public.b2c_preventivo_eventi (preventivo_id, at);

create table public.b2c_preventivo_firme (             -- solo service_role: nessuna policy
  preventivo_id uuid primary key references public.b2c_preventivi(id) on delete cascade,
  otp_hash text, otp_inviato_at timestamptz, otp_canale text, tentativi integer not null default 0, bloccato_fino timestamptz,
  firma_testo text, accetta_contratto boolean not null default false, accetta_clausole boolean not null default false,
  ip text, user_agent text, verificato_at timestamptz);

-- ---------- motore di calcolo ----------
create function private.b2c_preventivo_conto(p uuid, p_sede text, p_codici text[], p_pct numeric, p_eur numeric, p_polizza boolean)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare
  r public.b2c_preventivi_regole; n int; ok int;
  v_listino numeric; v_scontabile numeric; v_ore numeric; v_ricovero boolean; v_amb int; v_notti int;
  v_chir numeric; v_prot numeric; v_altro numeric; v_sala numeric := 0; v_oltre boolean := false; v_notte numeric := 0;
  v_scontato numeric; v_sconto numeric; v_totale numeric; v_margine numeric; v_pct numeric;
begin
  select * into r from public.b2c_preventivi_regole where progetto_id = p;
  if not found then raise exception 'Regole dei preventivi non configurate.'; end if;
  n := coalesce(array_length(p_codici, 1), 0);
  if n = 0 then raise exception 'Aggiungere almeno un intervento.'; end if;
  if (select count(distinct x) from unnest(p_codici) x) <> n then raise exception 'Lo stesso intervento compare due volte.'; end if;
  if p_pct is null or p_pct < 0 or p_pct > 100 or p_eur is null or p_eur < 0 then raise exception 'Sconto non valido.'; end if;

  select count(*), sum(pr.prezzo), coalesce(sum(pr.prezzo) filter (where c.scontabile), 0), sum(c.durata_h), bool_or(c.tipo = 'ricovero'),
         count(*) filter (where c.tipo = 'ambulatoriale'), count(*) filter (where c.tipo = 'notte'),
         sum(c.costo_chirurgo), sum(c.costo_protesi), sum(c.costo_altro)
    into ok, v_listino, v_scontabile, v_ore, v_ricovero, v_amb, v_notti, v_chir, v_prot, v_altro
    from public.b2c_prodotti pr
    join public.b2c_costi_prestazione c on c.progetto_id = pr.progetto_id and c.codice_base = regexp_replace(pr.codice, '-[A-Z]{2}$', '')
   where pr.progetto_id = p and pr.sede = p_sede and pr.attivo and pr.prezzo is not null and pr.codice = any(p_codici);
  if ok <> n then raise exception 'Intervento non attivo, di un''altra sede o senza costi configurati.'; end if;

  if v_ricovero then        -- un solo ingresso in sala: fascia sulle ore totali, arrotondata per eccesso
    select t.costo into v_sala from public.b2c_tariffe_sala t
     where t.progetto_id = p and t.sede = p_sede and t.tipo = 'sala' and t.ore >= v_ore order by t.ore limit 1;
    if not found then
      v_oltre := true;
      select t.costo into v_sala from public.b2c_tariffe_sala t where t.progetto_id = p and t.sede = p_sede and t.tipo = 'sala' order by t.ore desc limit 1;
      if not found then raise exception 'Tariffe di sala non configurate per la sede %.', p_sede; end if;
    end if;
  else
    v_sala := v_amb * r.costo_ambulatoriale;
  end if;
  if v_notti > 0 then
    select t.costo into v_notte from public.b2c_tariffe_sala t where t.progetto_id = p and t.sede = p_sede and t.tipo = 'notte';
    if not found then raise exception 'Costo della notte non configurato per la sede %.', p_sede; end if;
  end if;

  v_scontato := v_scontabile * (1 - p_pct / 100);
  if p_pct > 0 then v_scontato := least(v_scontabile, ceil(v_scontato / r.arrotondamento) * r.arrotondamento); end if;
  v_scontato := v_scontato - p_eur;
  if v_scontato < 0 then raise exception 'Lo sconto supera il prezzo.'; end if;
  v_sconto := v_scontabile - v_scontato;
  v_totale := round(v_listino - v_sconto, 2);
  v_chir := v_chir - least(v_chir, v_sconto * r.quota_sconto_chirurgo);
  if p_polizza then
    v_altro := v_altro + r.costo_polizza;
    v_chir := v_chir - least(v_chir, r.costo_polizza * r.quota_polizza_chirurgo);
  end if;
  v_chir := round(v_chir, 2);
  v_margine := v_totale - v_sala - v_notte - v_chir - v_prot - v_altro;
  v_pct := case when v_totale > 0 then round(v_margine / v_totale * 100, 1) else 0 end;
  return jsonb_build_object('listino', v_listino, 'sconto', v_sconto, 'totale', v_totale, 'ore', v_ore, 'costo_sala', v_sala + v_notte,
    'costo_chirurgo', v_chir, 'costo_protesi', v_prot, 'costo_altro', v_altro, 'margine', v_margine, 'margine_pct', v_pct, 'oltre_fascia', v_oltre,
    'approvazione', v_pct < r.margine_min or p_eur > r.sconto_eur_max or v_oltre);
end $$;

-- anteprima: chi gestisce vede costi e margine, gli altri solo prezzo e semaforo
create function public.b2c_preventivo_calcola(p uuid, p_sede text, p_codici text[], p_pct numeric default 0, p_eur numeric default 0, p_polizza boolean default false)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare c jsonb;
begin
  if not coalesce(private.b2c_scrive((select azienda_id from public.b2c_progetti where id = p)), false) then raise exception 'Operazione non consentita.'; end if;
  c := private.b2c_preventivo_conto(p, p_sede, p_codici, p_pct, p_eur, p_polizza);
  if private.b2c_gestisce_progetto(p) then return c; end if;
  return jsonb_build_object('listino', c->'listino', 'sconto', c->'sconto', 'totale', c->'totale', 'ore', c->'ore', 'approvazione', c->'approvazione');
end $$;

create function public.b2c_preventivo_salva(p_id uuid, p_lead uuid, p_medico uuid, p_sede text, p_codici text[], p_pct numeric, p_eur numeric, p_polizza boolean, p_paziente jsonb, p_note text)
returns uuid language plpgsql security definer set search_path to '' as $$
declare l public.leads; c jsonb; v uuid := p_id; r public.b2c_preventivi_regole; q public.b2c_preventivi; st text;
begin
  select * into l from public.leads where id = p_lead;
  if not found or l.progetto_id is null or not private.b2c_scrive(l.azienda_id) or not private.vede_lead(l.azienda_id, l.operatore) then raise exception 'Operazione non consentita.'; end if;
  if p_medico is not null and not exists (select 1 from public.b2c_medici m where m.id = p_medico and m.progetto_id = l.progetto_id and m.attivo) then raise exception 'Chirurgo non valido.'; end if;
  c := private.b2c_preventivo_conto(l.progetto_id, p_sede, p_codici, p_pct, p_eur, p_polizza);
  select * into r from public.b2c_preventivi_regole where progetto_id = l.progetto_id;
  st := case when (c->>'approvazione')::boolean then 'da_approvare' else 'bozza' end;
  if v is null then
    insert into public.b2c_preventivi (progetto_id, lead_id, medico_id, sede, paziente, stato, listino, sconto_pct, sconto_eur, totale, caparra, polizza_omaggio, note, created_by)
    values (l.progetto_id, l.id, p_medico, p_sede, coalesce(p_paziente, '{}'), st, (c->>'listino')::numeric, p_pct, p_eur, (c->>'totale')::numeric, least(r.caparra, (c->>'totale')::numeric), p_polizza, p_note, (select auth.uid()))
    returning id into v;
  else
    select * into q from public.b2c_preventivi where id = v for update;
    if not found or q.lead_id is distinct from l.id then raise exception 'Preventivo non trovato.'; end if;
    if q.stato not in ('bozza','da_approvare') then raise exception 'Un preventivo già inviato non si modifica: annullarlo e crearne uno nuovo.'; end if;
    update public.b2c_preventivi set medico_id = p_medico, sede = p_sede, paziente = coalesce(p_paziente, '{}'), stato = st, listino = (c->>'listino')::numeric, sconto_pct = p_pct, sconto_eur = p_eur,
      totale = (c->>'totale')::numeric, caparra = least(r.caparra, (c->>'totale')::numeric), polizza_omaggio = p_polizza, note = p_note, approvato_da = null, approvato_at = null, motivo_approvazione = null, updated_at = now() where id = v;
    delete from public.b2c_preventivo_righe where preventivo_id = v;
    delete from public.b2c_preventivo_economia where preventivo_id = v;
  end if;
  insert into public.b2c_preventivo_righe (preventivo_id, prodotto_id, codice, nome, prezzo, ordine)
    select v, pr.id, pr.codice, pr.nome, pr.prezzo, array_position(p_codici, pr.codice) from public.b2c_prodotti pr where pr.progetto_id = l.progetto_id and pr.codice = any(p_codici);
  insert into public.b2c_preventivo_economia values (v, (c->>'ore')::numeric, (c->>'costo_sala')::numeric, (c->>'costo_chirurgo')::numeric, (c->>'costo_protesi')::numeric, (c->>'costo_altro')::numeric, (c->>'margine')::numeric, (c->>'margine_pct')::numeric);
  insert into public.b2c_preventivo_eventi (preventivo_id, tipo, by_user, dati) values (v, case when p_id is null then 'creato' else 'modificato' end, (select auth.uid()), jsonb_build_object('totale', c->'totale', 'stato', st));
  return v;
end $$;

create function public.b2c_preventivo_approva(p_id uuid, p_motivo text) returns void language plpgsql security definer set search_path to '' as $$
declare q public.b2c_preventivi;
begin
  select * into q from public.b2c_preventivi where id = p_id for update;
  if not found or not private.b2c_gestisce_progetto(q.progetto_id) then raise exception 'Operazione non consentita.'; end if;
  if q.stato <> 'da_approvare' then raise exception 'Il preventivo non è in attesa di approvazione.'; end if;
  if coalesce(btrim(p_motivo), '') = '' then raise exception 'Indicare la motivazione.'; end if;
  update public.b2c_preventivi set stato = 'bozza', approvato_da = (select auth.uid()), approvato_at = now(), motivo_approvazione = p_motivo, updated_at = now() where id = p_id;
  insert into public.b2c_preventivo_eventi (preventivo_id, tipo, by_user, dati) values (p_id, 'approvato', (select auth.uid()), jsonb_build_object('motivo', p_motivo));
end $$;

create function public.b2c_preventivo_annulla(p_id uuid) returns void language plpgsql security definer set search_path to '' as $$
declare q public.b2c_preventivi; l public.leads;
begin
  select * into q from public.b2c_preventivi where id = p_id for update;
  if not found then raise exception 'Operazione non consentita.'; end if;
  select * into l from public.leads where id = q.lead_id;
  if not (private.b2c_gestisce_progetto(q.progetto_id) or (l.id is not null and private.b2c_scrive(l.azienda_id) and private.vede_lead(l.azienda_id, l.operatore))) then raise exception 'Operazione non consentita.'; end if;
  if q.stato = 'firmato' then raise exception 'Un contratto firmato non si annulla da qui.'; end if;
  update public.b2c_preventivi set stato = 'annullato', token_hash = null, updated_at = now() where id = p_id;
  insert into public.b2c_preventivo_eventi (preventivo_id, tipo, by_user) values (p_id, 'annullato', (select auth.uid()));
end $$;

-- ---------- riservate alle edge function (service_role) ----------
create function public.b2c_preventivo_registra_invio(p_id uuid, p_token_hash text, p_path text, p_sha256 text, p_user uuid) returns timestamptz language plpgsql security definer set search_path to '' as $$
declare q public.b2c_preventivi; r public.b2c_preventivi_regole; s timestamptz;
begin
  select * into q from public.b2c_preventivi where id = p_id for update;
  if not found or q.stato <> 'bozza' then raise exception 'Il preventivo non è inviabile.'; end if;
  if q.medico_id is null then raise exception 'Indicare il chirurgo.'; end if;
  if exists (select 1 from unnest(array['nome','cognome','cf','nascita','luogo_nascita','residenza','email','telefono']) k where coalesce(btrim(q.paziente->>k), '') = '') then raise exception 'Dati anagrafici del paziente incompleti.'; end if;
  select * into r from public.b2c_preventivi_regole where progetto_id = q.progetto_id;
  if r.contratto_html is null or r.contratto_versione = 'da-validare' then raise exception 'Testo del contratto non ancora validato.'; end if;
  s := now() + make_interval(days => r.validita_giorni);
  update public.b2c_preventivi set stato = 'inviato', token_hash = p_token_hash, scade_at = s, inviato_at = now(), documento_path = p_path, documento_sha256 = p_sha256, contratto_versione = r.contratto_versione, updated_at = now() where id = p_id;
  insert into public.b2c_preventivo_eventi (preventivo_id, tipo, by_user, dati) values (p_id, 'inviato', p_user, jsonb_build_object('sha256', p_sha256));
  return s;
end $$;

create function public.b2c_preventivo_registra_firma(p_id uuid, p_path text, p_sha256 text) returns void language plpgsql security definer set search_path to '' as $$
declare q public.b2c_preventivi; f public.b2c_preventivo_firme; l public.leads; v_pag uuid; v_op uuid; v_stage uuid; v_nome text;
begin
  select * into q from public.b2c_preventivi where id = p_id for update;
  if not found then raise exception 'Preventivo non trovato.'; end if;
  if q.stato = 'firmato' then return; end if;          -- richiesta ripetuta: nessun doppione
  if q.stato <> 'inviato' or q.scade_at < now() then raise exception 'Offerta non più valida.'; end if;
  select * into f from public.b2c_preventivo_firme where preventivo_id = p_id;
  if f.verificato_at is null or not f.accetta_contratto or not f.accetta_clausole then raise exception 'Firma non verificata.'; end if;
  select * into l from public.leads where id = q.lead_id;
  v_nome := btrim(concat_ws(' ', q.paziente->>'nome', q.paziente->>'cognome'));
  insert into public.b2c_pagamenti (progetto_id, lead_id, paziente, stato, contratto_firmato, data_firma, totale, incassato, residuo, external_id)
    values (q.progetto_id, q.lead_id, v_nome, 'Da pagare', true, (now() at time zone 'Europe/Rome')::date, q.totale, 0, q.totale, 'prev:' || q.id) returning id into v_pag;
  select o.id into v_op from public.b2c_operatori o where o.progetto_id = q.progetto_id
    and lower(btrim(l.operatore)) in (select lower(btrim(x)) from unnest(array[o.nome, o.email] || o.alias) x where x is not null) limit 1;
  insert into public.b2c_chiusure (progetto_id, lead_id, pagamento_id, data, intestatario, operatore_id, valore, note, created_by)
    values (q.progetto_id, q.lead_id, v_pag, (now() at time zone 'Europe/Rome')::date, v_nome, v_op, q.totale, 'Preventivo n. ' || q.numero, q.created_by);
  select s.id into v_stage from public.b2c_stages s where s.progetto_id = q.progetto_id and s.is_won order by s.ordine limit 1;
  if v_stage is not null then update public.leads set stage_id = v_stage where id = q.lead_id; end if;
  update public.b2c_preventivi set stato = 'firmato', firmato_at = now(), firmato_path = p_path, firmato_sha256 = p_sha256, pagamento_id = v_pag, updated_at = now() where id = p_id;
  insert into public.b2c_preventivo_eventi (preventivo_id, tipo, dati) values (p_id, 'firmato', jsonb_build_object('sha256', p_sha256, 'ip', f.ip));
end $$;

-- ---------- accessi: lettura con RLS, scrittura solo tramite funzioni ----------
alter table public.b2c_costi_prestazione enable row level security;
alter table public.b2c_tariffe_sala enable row level security;
alter table public.b2c_preventivi_regole enable row level security;
alter table public.b2c_preventivi enable row level security;
alter table public.b2c_preventivo_righe enable row level security;
alter table public.b2c_preventivo_economia enable row level security;
alter table public.b2c_preventivo_eventi enable row level security;
alter table public.b2c_preventivo_firme enable row level security;

create policy costi_gestione on public.b2c_costi_prestazione for all to authenticated using (private.b2c_gestisce_progetto(progetto_id)) with check (private.b2c_gestisce_progetto(progetto_id));
create policy tariffe_gestione on public.b2c_tariffe_sala for all to authenticated using (private.b2c_gestisce_progetto(progetto_id)) with check (private.b2c_gestisce_progetto(progetto_id));
create policy regole_gestione on public.b2c_preventivi_regole for all to authenticated using (private.b2c_gestisce_progetto(progetto_id)) with check (private.b2c_gestisce_progetto(progetto_id));
create policy preventivi_lettura on public.b2c_preventivi for select to authenticated using (
  private.b2c_gestisce_progetto(progetto_id) or exists (select 1 from public.leads l where l.id = lead_id));   -- le regole di leads limitano l'operatore ai propri
create policy righe_lettura on public.b2c_preventivo_righe for select to authenticated using (exists (select 1 from public.b2c_preventivi q where q.id = preventivo_id));
create policy eventi_lettura on public.b2c_preventivo_eventi for select to authenticated using (exists (select 1 from public.b2c_preventivi q where q.id = preventivo_id));
create policy economia_lettura on public.b2c_preventivo_economia for select to authenticated using (exists (select 1 from public.b2c_preventivi q where q.id = preventivo_id and private.b2c_gestisce_progetto(q.progetto_id)));

revoke all on public.b2c_costi_prestazione, public.b2c_tariffe_sala, public.b2c_preventivi_regole, public.b2c_preventivi, public.b2c_preventivo_righe, public.b2c_preventivo_economia, public.b2c_preventivo_eventi, public.b2c_preventivo_firme from anon, authenticated;
grant select, insert, update, delete on public.b2c_costi_prestazione, public.b2c_tariffe_sala, public.b2c_preventivi_regole to authenticated;
grant select on public.b2c_preventivi, public.b2c_preventivo_righe, public.b2c_preventivo_economia, public.b2c_preventivo_eventi to authenticated;
grant all on public.b2c_costi_prestazione, public.b2c_tariffe_sala, public.b2c_preventivi_regole, public.b2c_preventivi, public.b2c_preventivo_righe, public.b2c_preventivo_economia, public.b2c_preventivo_eventi, public.b2c_preventivo_firme to service_role;

revoke execute on function private.b2c_preventivo_conto(uuid, text, text[], numeric, numeric, boolean) from public, anon, authenticated;
revoke execute on function public.b2c_preventivo_calcola(uuid, text, text[], numeric, numeric, boolean), public.b2c_preventivo_salva(uuid, uuid, uuid, text, text[], numeric, numeric, boolean, jsonb, text), public.b2c_preventivo_approva(uuid, text), public.b2c_preventivo_annulla(uuid),
  public.b2c_preventivo_registra_invio(uuid, text, text, text, uuid), public.b2c_preventivo_registra_firma(uuid, text, text) from public, anon, authenticated;
grant execute on function public.b2c_preventivo_calcola(uuid, text, text[], numeric, numeric, boolean), public.b2c_preventivo_salva(uuid, uuid, uuid, text, text[], numeric, numeric, boolean, jsonb, text), public.b2c_preventivo_approva(uuid, text), public.b2c_preventivo_annulla(uuid) to authenticated;
grant execute on function public.b2c_preventivo_registra_invio(uuid, text, text, text, uuid), public.b2c_preventivo_registra_firma(uuid, text, text) to service_role;

insert into storage.buckets (id, name, public) values ('contratti-surgypro', 'contratti-surgypro', false) on conflict (id) do nothing;
commit;
