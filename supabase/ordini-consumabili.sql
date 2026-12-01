-- ============================================================
-- AGRIDESK v8.14.0 - Ordini clienti: righe dall'Inventario Consumabili
-- ------------------------------------------------------------
-- Una riga dell'ordine puo' venire dall'Inventario Consumabili (tabella articoli):
--   consumabile_id          = articolo consumabile
--   consumabile_provenienza = SCORTA (scarica il magazzino) | ESPOSTO (non tocca il magazzino)
--   consumabile_scaricati   = pezzi gia' scaricati dal magazzino per questa riga (per le modifiche e i resi)
-- Da eseguire UNA volta: Supabase > SQL Editor > incolla > Run. Si puo' rieseguire.
-- ============================================================

alter table public.macchine_ordini_righe add column if not exists consumabile_id bigint;
alter table public.macchine_ordini_righe add column if not exists consumabile_provenienza text;
alter table public.macchine_ordini_righe add column if not exists consumabile_scaricati integer not null default 0;

notify pgrst, 'reload schema';
