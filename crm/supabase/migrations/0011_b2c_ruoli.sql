-- Ruoli B2C per azienda: manager, capo squadra, operatore, sola lettura.
-- Il ruolo generale "b2c" dà accesso al solo B2C: chi lo ha non vede il contesto B2B (acquisizioni).
alter table public.profiles drop constraint profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('admin','member','viewer','b2c','pending'));

alter table public.b2c_membri add column ruolo text not null default 'operatore' check (ruolo in ('manager','capo','operatore','lettura'));
alter table public.b2c_membri add column operatore_id uuid references public.b2c_operatori(id) on delete set null;
create index b2c_membri_operatore on public.b2c_membri(operatore_id);

-- Ruolo effettivo dell'utente in un'azienda. Il profilo generale "sola lettura" prevale sul ruolo assegnato.
create function private.b2c_ruolo(a uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when p.role = 'admin' then 'admin'
    when p.role not in ('member','viewer','b2c') then null
    when p.role = 'viewer' then (select 'lettura' from public.b2c_membri m where m.azienda_id = a and m.user_id = p.id)
    else (select m.ruolo from public.b2c_membri m where m.azienda_id = a and m.user_id = p.id)
  end
  from public.profiles p where p.id = (select auth.uid())
$$;
create or replace function private.sees_azienda(a uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_admin() or (a is not null and private.b2c_ruolo(a) is not null)
$$;
create function private.b2c_scrive(a uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.b2c_ruolo(a) in ('admin','manager','capo','operatore'), false)
$$;
create function private.b2c_gestisce(a uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.b2c_ruolo(a) in ('admin','manager'), false)
$$;
create function private.b2c_gestisce_progetto(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.b2c_gestisce((select azienda_id from public.b2c_progetti where id = p))
$$;
-- L'operatore vede i lead non assegnati e quelli assegnati a lui; gli altri ruoli tutti i lead dell'azienda.
create function private.vede_lead(a uuid, operatore text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case private.b2c_ruolo(a)
    when 'operatore' then nullif(btrim(operatore), '') is null or exists (
      select 1 from public.b2c_membri m join public.b2c_operatori o on o.id = m.operatore_id
      where m.azienda_id = a and m.user_id = (select auth.uid())
        and lower(btrim(operatore)) in (select lower(btrim(x)) from unnest(array[o.nome, o.email] || o.alias) x where x is not null))
    else private.b2c_ruolo(a) is not null
  end
$$;

drop policy leads_select on public.leads;
drop policy leads_insert on public.leads;
drop policy leads_update on public.leads;
create policy leads_select on public.leads for select to authenticated using (private.vede_lead(azienda_id, operatore));
create policy leads_insert on public.leads for insert to authenticated with check (private.b2c_scrive(azienda_id));
create policy leads_update on public.leads for update to authenticated
  using (private.b2c_scrive(azienda_id) and private.vede_lead(azienda_id, operatore)) with check (private.b2c_scrive(azienda_id));

drop policy lead_calls_insert on public.lead_calls;
create policy lead_calls_insert on public.lead_calls for insert to authenticated
  with check (exists (select 1 from public.leads l where l.id = lead_id and private.b2c_scrive(l.azienda_id)));

drop policy b2c_appuntamenti_insert on public.b2c_appuntamenti;
drop policy b2c_appuntamenti_update on public.b2c_appuntamenti;
create policy b2c_appuntamenti_insert on public.b2c_appuntamenti for insert to authenticated
  with check (exists (select 1 from public.b2c_progetti p where p.id = progetto_id and private.b2c_scrive(p.azienda_id)));
create policy b2c_appuntamenti_update on public.b2c_appuntamenti for update to authenticated
  using (exists (select 1 from public.b2c_progetti p where p.id = progetto_id and private.b2c_scrive(p.azienda_id)))
  with check (exists (select 1 from public.b2c_progetti p where p.id = progetto_id and private.b2c_scrive(p.azienda_id)));

-- Pagamenti: non visibili all'operatore; li aggiornano amministratore e manager.
drop policy b2c_pagamenti_select on public.b2c_pagamenti;
drop policy b2c_pagamenti_update on public.b2c_pagamenti;
create policy b2c_pagamenti_select on public.b2c_pagamenti for select to authenticated
  using (exists (select 1 from public.b2c_progetti p where p.id = progetto_id and private.b2c_ruolo(p.azienda_id) in ('admin','manager','capo','lettura')));
create policy b2c_pagamenti_update on public.b2c_pagamenti for update to authenticated
  using ((select private.b2c_gestisce_progetto(progetto_id))) with check ((select private.b2c_gestisce_progetto(progetto_id)));

-- Operatori e regole WhatsApp: li gestisce anche il manager.
drop policy b2c_operatori_insert on public.b2c_operatori;
drop policy b2c_operatori_update on public.b2c_operatori;
drop policy b2c_operatori_delete on public.b2c_operatori;
create policy b2c_operatori_insert on public.b2c_operatori for insert to authenticated with check (private.b2c_gestisce_progetto(progetto_id));
create policy b2c_operatori_update on public.b2c_operatori for update to authenticated using (private.b2c_gestisce_progetto(progetto_id)) with check (private.b2c_gestisce_progetto(progetto_id));
create policy b2c_operatori_delete on public.b2c_operatori for delete to authenticated using (private.b2c_gestisce_progetto(progetto_id));
drop policy b2c_wa_regole_insert on public.b2c_wa_regole;
drop policy b2c_wa_regole_update on public.b2c_wa_regole;
drop policy b2c_wa_regole_delete on public.b2c_wa_regole;
create policy b2c_wa_regole_insert on public.b2c_wa_regole for insert to authenticated with check (private.b2c_gestisce_progetto(progetto_id));
create policy b2c_wa_regole_update on public.b2c_wa_regole for update to authenticated using (private.b2c_gestisce_progetto(progetto_id)) with check (private.b2c_gestisce_progetto(progetto_id));
create policy b2c_wa_regole_delete on public.b2c_wa_regole for delete to authenticated using (private.b2c_gestisce_progetto(progetto_id));

-- Membri: l'amministratore li gestisce, ciascuno legge il proprio ruolo, il manager legge quelli della sua azienda.
drop policy b2c_membri_select on public.b2c_membri;
create policy b2c_membri_select on public.b2c_membri for select to authenticated
  using (user_id = (select auth.uid()) or private.b2c_gestisce(azienda_id));
create policy b2c_membri_update on public.b2c_membri for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

-- Lettura dei lead: ruolo e sigle dell'operatore calcolati una volta per richiesta, non per riga.
create function private.b2c_aziende(ruoli text[]) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.azienda_id), '{}') from public.b2c_membri m
  where m.user_id = (select auth.uid()) and private.b2c_ruolo(m.azienda_id) = any(ruoli)
$$;
create function private.miei_alias() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(lower(btrim(x))), '{}')
  from public.b2c_membri m join public.b2c_operatori o on o.id = m.operatore_id, unnest(array[o.nome, o.email] || o.alias) x
  where m.user_id = (select auth.uid()) and x is not null
$$;
drop policy leads_select on public.leads;
drop policy leads_insert on public.leads;
create policy leads_select on public.leads for select to authenticated using (
  (select private.is_admin())
  or azienda_id = any((select private.b2c_aziende(array['manager','capo','lettura']))::uuid[])
  or (azienda_id = any((select private.b2c_aziende(array['operatore']))::uuid[])
      and (nullif(btrim(operatore), '') is null or lower(btrim(operatore)) = any((select private.miei_alias())::text[]))));
create policy leads_insert on public.leads for insert to authenticated with check (
  (select private.is_admin()) or azienda_id = any((select private.b2c_aziende(array['manager','capo','operatore']))::uuid[]));
