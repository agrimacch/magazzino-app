-- ============================================================
-- AGRIDESK - CONSEGNA A DOMICILIO: VARIAZIONE DI DESTINAZIONE (dic 2026)
-- ------------------------------------------------------------
-- macchine_ordini_righe.destinazione_via / destinazione_paese: indirizzo di consegna diverso da quello del cliente
-- (solo sulla riga "Servizio di consegna a domicilio"; vuote = si consegna all'indirizzo del cliente).
--
-- Come si usa: Supabase > SQL Editor > New query, incolla tutto e premi Run. Si puo' rieseguire.
-- Solo aggiunte: non cancella, non rinomina e non tocca i dati esistenti. Serve DOPO supabase/consegna-domicilio.sql.
-- ============================================================

alter table public.macchine_ordini_righe add column if not exists destinazione_via text;
alter table public.macchine_ordini_righe add column if not exists destinazione_paese text;

-- L'app vede subito le colonne nuove
notify pgrst, 'reload schema';

-- Controllo: devono comparire 2 righe
select column_name as colonna, data_type as tipo
from information_schema.columns
where table_schema = 'public' and table_name = 'macchine_ordini_righe'
  and column_name in ('destinazione_via', 'destinazione_paese');
