-- Immagini degli annunci generate dal servizio esterno: file in un archivio privato, letti solo con link temporanei firmati dalla funzione.
begin;
alter table public.b2c_campagna_varianti add column immagine_path text;
insert into storage.buckets (id, name, public) values ('campagne-creativi', 'campagne-creativi', false) on conflict (id) do nothing;
commit;
