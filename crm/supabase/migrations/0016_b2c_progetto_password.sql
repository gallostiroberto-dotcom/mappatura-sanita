-- Password per progetto: oltre all'account personale, per entrare in un progetto serve la password del progetto.
-- L'impronta sta in uno schema non esposto: il browser non la legge mai, la verifica avviene nel database.
create table if not exists private.b2c_progetto_accesso (
  progetto_id uuid primary key references public.b2c_progetti(id) on delete cascade,
  hash text not null, updated_at timestamptz not null default now(), updated_by uuid
);
create table if not exists private.b2c_progetto_tentativi (
  user_id uuid not null, progetto_id uuid not null references public.b2c_progetti(id) on delete cascade, at timestamptz not null default now()
);
create index if not exists b2c_progetto_tentativi_idx on private.b2c_progetto_tentativi (user_id, progetto_id, at);

-- Progetti protetti tra quelli che l'utente può vedere.
create or replace function public.b2c_progetti_protetti() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select a.progetto_id from private.b2c_progetto_accesso a join public.b2c_progetti p on p.id = a.progetto_id
  where private.sees_azienda(p.azienda_id)
$$;

-- Verifica della password: cinque errori in quindici minuti bloccano i tentativi di quell'utente su quel progetto.
create or replace function public.b2c_progetto_sblocca(p_progetto uuid, p_password text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare h text; ok boolean;
begin
  if auth.uid() is null or not exists (select 1 from public.b2c_progetti p where p.id = p_progetto and private.sees_azienda(p.azienda_id)) then
    raise exception 'Operazione non consentita.';
  end if;
  select hash into h from private.b2c_progetto_accesso where progetto_id = p_progetto;
  if h is null then return true; end if;
  if (select count(*) from private.b2c_progetto_tentativi where user_id = auth.uid() and progetto_id = p_progetto and at > now() - interval '15 minutes') >= 5 then
    raise exception 'Troppi tentativi errati: riprova tra 15 minuti.';
  end if;
  ok := h = extensions.crypt(coalesce(p_password, ''), h);
  if ok then delete from private.b2c_progetto_tentativi where user_id = auth.uid() and progetto_id = p_progetto;
  else insert into private.b2c_progetto_tentativi (user_id, progetto_id) values (auth.uid(), p_progetto);
  end if;
  return ok;
end $$;

-- Imposta, cambia o toglie (password vuota) la password: solo amministratori e responsabili del progetto.
create or replace function public.b2c_progetto_password_imposta(p_progetto uuid, p_password text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (private.is_admin() or private.b2c_gestisce_progetto(p_progetto)) then raise exception 'Operazione non consentita.'; end if;
  if coalesce(p_password, '') = '' then delete from private.b2c_progetto_accesso where progetto_id = p_progetto; return; end if;
  if length(p_password) < 10 then raise exception 'La password del progetto deve avere almeno 10 caratteri.'; end if;
  insert into private.b2c_progetto_accesso (progetto_id, hash, updated_by) values (p_progetto, extensions.crypt(p_password, extensions.gen_salt('bf', 10)), auth.uid())
  on conflict (progetto_id) do update set hash = excluded.hash, updated_at = now(), updated_by = excluded.updated_by;
  delete from private.b2c_progetto_tentativi where progetto_id = p_progetto;
end $$;

revoke all on function public.b2c_progetti_protetti(), public.b2c_progetto_sblocca(uuid, text), public.b2c_progetto_password_imposta(uuid, text) from public, anon;
grant execute on function public.b2c_progetti_protetti(), public.b2c_progetto_sblocca(uuid, text), public.b2c_progetto_password_imposta(uuid, text) to authenticated;
