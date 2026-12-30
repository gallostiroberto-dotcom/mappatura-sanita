-- Caricamento dello storico delle conversazioni WhatsApp da un altro sistema (solo amministratore).
-- Ogni messaggio ha un identificativo stabile: ricaricare lo stesso file non crea duplicati.
-- I messaggi di numeri che non corrispondono a un lead del progetto vengono ignorati: non si creano lead.
create function public.b2c_wa_importa(p uuid, righe jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ins int; tot int; orfani int;
begin
  if not private.is_admin() then raise exception 'Solo un amministratore può importare le conversazioni.'; end if;
  with r as (
    select x.*, (select l.id from public.leads l where l.progetto_id = p and l.telefono_norm = private.norm_phone(x.telefono) order by l.created_at desc limit 1) as lead_id
    from jsonb_to_recordset(righe) as x(wa_id text, telefono text, direzione text, tipo text, testo text, stato text, errore text, at timestamptz)
  ), i as (
    insert into public.b2c_wa_messaggi (progetto_id, lead_id, direzione, tipo, testo, wa_id, stato, errore, causa, created_at)
    select p, lead_id, direzione, tipo, left(testo, 4000), wa_id, stato, left(errore, 300), case direzione when 'in' then 'ingresso' else 'manuale' end, at
    from r where lead_id is not null and wa_id is not null and at is not null
    on conflict (wa_id) do nothing returning 1
  )
  select (select count(*) from i), (select count(*) from r), (select count(*) from r where lead_id is null) into ins, tot, orfani;
  return jsonb_build_object('ricevuti', tot, 'inseriti', ins, 'senza_lead', orfani);
end $$;
revoke all on function public.b2c_wa_importa(uuid, jsonb) from public, anon;
grant execute on function public.b2c_wa_importa(uuid, jsonb) to authenticated;
