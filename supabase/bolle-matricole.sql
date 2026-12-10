-- AGRIDESK v9.6.0 - Bolle: matricole lette sulla bolla (es. Stihl "Serial-Nr", Honda, John Deere)
-- Da eseguire UNA volta su Supabase > SQL Editor (si puo' rieseguire: aggiunge soltanto).
-- Le matricole lette da Claude si propongono al carico (ufficio e magazziniere): si controllano e si confermano.
alter table public.macchine_bolle_righe add column if not exists matricole text[] not null default '{}';
notify pgrst, 'reload schema';
