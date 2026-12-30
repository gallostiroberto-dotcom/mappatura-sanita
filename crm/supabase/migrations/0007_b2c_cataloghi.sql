-- Cataloghi per progetto B2C: prodotti (listino per sede), medici e testi dei template WhatsApp.
create table public.b2c_prodotti (
  id uuid primary key default gen_random_uuid(),
  progetto_id uuid not null references public.b2c_progetti(id) on delete cascade,
  codice text not null, nome text not null, sede text, tipologia text,
  prezzo numeric(12,2), prezzo_scontato numeric(12,2), attivo boolean not null default true,
  created_at timestamptz not null default now(),
  unique (progetto_id, codice)
);
create table public.b2c_medici (
  id uuid primary key default gen_random_uuid(),
  progetto_id uuid not null references public.b2c_progetti(id) on delete cascade,
  nome text not null, telefono text, attivo boolean not null default true,
  durata_visita_min int not null default 30 check (durata_visita_min > 0), gap_min int not null default 0 check (gap_min >= 0), finestre_orarie int not null default 0,
  created_at timestamptz not null default now(),
  unique (progetto_id, nome)
);
create table public.b2c_template (
  id uuid primary key default gen_random_uuid(),
  progetto_id uuid not null references public.b2c_progetti(id) on delete cascade,
  titolo text not null, nome_meta text not null, stato text, categoria text, gruppo text, lingua text, invio text, corpo text,
  created_at timestamptz not null default now(),
  unique (progetto_id, nome_meta)
);
do $$ declare t text; begin
  foreach t in array array['b2c_prodotti','b2c_medici','b2c_template'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (exists (select 1 from public.b2c_progetti p where p.id = progetto_id and private.sees_azienda(p.azienda_id)))', t||'_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select private.is_admin()))', t||'_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()))', t||'_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select private.is_admin()))', t||'_delete', t);
  end loop; end $$;
