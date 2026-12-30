-- Collegamento diretto a Meta Lead Ads: abbinamento pagina Facebook → progetto e registro degli eventi ricevuti.
-- I segreti (app secret, token della pagina, token di verifica) stanno nei secrets delle Edge Functions, non nel database.
create table public.b2c_meta_pagine (
  page_id text primary key check (page_id ~ '^[0-9]{5,25}$'),
  nome text not null,
  progetto_id uuid not null references public.b2c_progetti(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index b2c_meta_pagine_progetto on public.b2c_meta_pagine(progetto_id);

create table public.b2c_meta_eventi (
  leadgen_id text primary key,
  page_id text,
  form_id text,
  ricevuto_at timestamptz not null default now(),
  stato text not null default 'ricevuto' check (stato in ('ricevuto', 'ok', 'errore')),
  errore text,
  lead_id uuid references public.leads(id) on delete set null
);
create index b2c_meta_eventi_ricevuto on public.b2c_meta_eventi(ricevuto_at desc);
create index b2c_meta_eventi_lead on public.b2c_meta_eventi(lead_id);

alter table public.b2c_meta_pagine enable row level security;
alter table public.b2c_meta_eventi enable row level security;
create policy meta_pagine_select on public.b2c_meta_pagine for select to authenticated using ((select private.is_admin()));
create policy meta_pagine_insert on public.b2c_meta_pagine for insert to authenticated with check ((select private.is_admin()));
create policy meta_pagine_delete on public.b2c_meta_pagine for delete to authenticated using ((select private.is_admin()));
-- Il registro eventi è scritto solo dalla funzione (service role); gli amministratori lo leggono.
create policy meta_eventi_select on public.b2c_meta_eventi for select to authenticated using ((select private.is_admin()));
