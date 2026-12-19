-- ============================================================
-- AGRIDESK v9.8.0 - CONSEGNA A DOMICILIO (ordini clienti)
-- ------------------------------------------------------------
-- 1) macchine_ordini_righe.servizio = 'CONSEGNA' sulla riga "Servizio di consegna a domicilio" (vuoto = riga normale)
-- 2) impostazioni_azienda.consegna_zone = tariffe per comune, si modificano in Dati aziendali (come il diritto di uscita)
--
-- Come si usa: Supabase > SQL Editor > New query, incolla tutto e premi Run. Si puo' rieseguire.
-- Solo aggiunte: non cancella, non rinomina e non tocca i dati esistenti.
-- ============================================================

alter table public.macchine_ordini_righe add column if not exists servizio text;
alter table public.impostazioni_azienda  add column if not exists consegna_zone jsonb;

-- L'app vede subito le colonne nuove
notify pgrst, 'reload schema';

-- Controllo: devono comparire 2 righe
select table_name as tabella, column_name as colonna, data_type as tipo
from information_schema.columns
where table_schema = 'public'
  and ((table_name = 'macchine_ordini_righe' and column_name = 'servizio')
    or (table_name = 'impostazioni_azienda' and column_name = 'consegna_zone'));
