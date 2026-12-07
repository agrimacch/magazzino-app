-- ============================================================
-- AGRIDESK (7 dic 2026) - NUMERO SCHEDA DEL RAPPORTINO (per EASY e per il PDF)
-- Da eseguire UNA volta su Supabase > SQL Editor (si puo' rieseguire: non cancella nulla).
--   nro_scheda      = solo numero (va a EASY come nro_scheda)
--   nro_scheda_agg  = testo facoltativo dopo il + (a EASY va nro_scheda_note = "numero+testo", es. 1234+GARANZIA)
-- ============================================================

alter table public.mezzi_rapportini add column if not exists nro_scheda     bigint;
alter table public.mezzi_rapportini add column if not exists nro_scheda_agg text;

notify pgrst, 'reload schema';

-- CONTROLLO FINALE: deve dare 2 righe
select column_name from information_schema.columns
where table_schema = 'public' and table_name = 'mezzi_rapportini' and column_name in ('nro_scheda', 'nro_scheda_agg') order by 1;
