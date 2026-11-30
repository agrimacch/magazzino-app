-- ============================================================
-- AGRIDESK v8.6.0 - DDT del fornitore sulle macchine caricate
-- ------------------------------------------------------------
-- Nel "Carico piu' modelli" si puo' scrivere il numero e la data del DDT
-- del fornitore: restano su ogni macchina caricata (facoltativi).
-- Da eseguire UNA volta: Supabase > SQL Editor > incolla > Run.
-- ============================================================

alter table public.macchine_pezzi add column if not exists ddt_numero text;
alter table public.macchine_pezzi add column if not exists ddt_data   date;

create index if not exists macchine_pezzi_ddt_idx on public.macchine_pezzi (ddt_numero);

-- aggiorna la cache dello schema (cosi' l'app vede subito le colonne nuove)
notify pgrst, 'reload schema';
