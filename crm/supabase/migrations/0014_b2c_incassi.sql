-- Registro degli incassi: ogni conferma è un movimento, annullabile, che aggiorna il pagamento in modo atomico.
create table public.b2c_incassi (
  id uuid primary key default gen_random_uuid(),
  pagamento_id uuid not null references public.b2c_pagamenti(id) on delete cascade,
  data date not null,
  importo numeric(12,2) not null check (importo > 0),
  metodo text not null,
  riferimento text,
  stato_prima text not null,
  metodo_prima text,
  data_prima date,
  riferimento_prima text,
  importo_prima numeric(12,2),
  by_user uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index b2c_incassi_pagamento on public.b2c_incassi(pagamento_id, created_at desc);
create index b2c_incassi_user on public.b2c_incassi(by_user);
alter table public.b2c_incassi enable row level security;
-- Sola lettura, per chi vede il pagamento: le scritture passano dalle due funzioni qui sotto.
create policy b2c_incassi_select on public.b2c_incassi for select to authenticated
  using (exists (select 1 from public.b2c_pagamenti p where p.id = pagamento_id));

create function public.b2c_incasso(pag uuid, p_importo numeric, p_data date, p_metodo text, p_riferimento text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.b2c_pagamenti; nuovo numeric; res numeric;
begin
  select * into r from public.b2c_pagamenti where id = pag for update;
  if not found then raise exception 'Pagamento non trovato.'; end if;
  if not private.b2c_gestisce_progetto(r.progetto_id) then raise exception 'Non hai i permessi per confermare incassi.' using errcode = '42501'; end if;
  if p_importo is null or p_importo <= 0 then raise exception 'L''importo deve essere maggiore di zero.'; end if;
  if p_importo > r.totale - r.incassato then raise exception 'L''importo supera il residuo da incassare.'; end if;
  if p_data is null or p_data > current_date + 1 then raise exception 'La data di incasso non può essere futura.'; end if;
  if coalesce(btrim(p_metodo), '') = '' then raise exception 'Indica il metodo di pagamento.'; end if;
  nuovo := r.incassato + p_importo; res := r.totale - nuovo;
  insert into public.b2c_incassi (pagamento_id, data, importo, metodo, riferimento, stato_prima, metodo_prima, data_prima, riferimento_prima, importo_prima, by_user)
    values (pag, p_data, p_importo, btrim(p_metodo), nullif(btrim(p_riferimento), ''), r.stato, r.metodo, r.data_incasso, r.riferimento, r.importo_incasso, (select auth.uid()));
  update public.b2c_pagamenti set incassato = nuovo, residuo = res, importo_incasso = p_importo, data_incasso = p_data, metodo = btrim(p_metodo),
    riferimento = coalesce(nullif(btrim(p_riferimento), ''), riferimento), stato = case when res = 0 then 'Saldato' else 'Acconto ricevuto' end where id = pag;
  return jsonb_build_object('incassato', nuovo, 'residuo', res);
end $$;

-- Annulla l'ultimo incasso confermato di un pagamento e ripristina lo stato precedente.
create function public.b2c_incasso_annulla(pag uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.b2c_pagamenti; m public.b2c_incassi;
begin
  select * into r from public.b2c_pagamenti where id = pag for update;
  if not found then raise exception 'Pagamento non trovato.'; end if;
  if not private.b2c_gestisce_progetto(r.progetto_id) then raise exception 'Non hai i permessi per annullare incassi.' using errcode = '42501'; end if;
  select * into m from public.b2c_incassi where pagamento_id = pag order by created_at desc, id desc limit 1;
  if not found then raise exception 'Nessun incasso confermato da annullare.'; end if;
  delete from public.b2c_incassi where id = m.id;
  update public.b2c_pagamenti set incassato = incassato - m.importo, residuo = residuo + m.importo, stato = m.stato_prima, metodo = m.metodo_prima, data_incasso = m.data_prima,
    riferimento = m.riferimento_prima, importo_incasso = m.importo_prima where id = pag;
  return jsonb_build_object('annullato', m.importo);
end $$;
revoke all on function public.b2c_incasso(uuid, numeric, date, text, text) from public, anon;
revoke all on function public.b2c_incasso_annulla(uuid) from public, anon;
grant execute on function public.b2c_incasso(uuid, numeric, date, text, text) to authenticated;
grant execute on function public.b2c_incasso_annulla(uuid) to authenticated;
