-- ============================================================
-- AGRIDESK v9.7.1 - ACCESSORI NEGLI ORDINI AL FORNITORE
-- ------------------------------------------------------------
-- macchine_of_ordini.accessori = righe prese dai listini fornitori (es. accessori ECHO) SENZA creare l'articolo
-- nel Listino Agrimacch: codice, descrizione, quantita', netto, arrivati. Non entrano nel quaderno / magazzino.
--
-- Come si usa: Supabase > SQL Editor > New query, incolla tutto e premi Run. Si puo' rieseguire.
-- Solo un'aggiunta: non cancella e non rinomina nulla.
-- ============================================================

alter table public.macchine_of_ordini add column if not exists accessori jsonb not null default '[]'::jsonb;
-- accessori arrivati con una bolla delle macchine (con "Confermo: controllata" risultano arrivati nell'ordine)
alter table public.macchine_bolle add column if not exists accessori jsonb not null default '[]'::jsonb;

notify pgrst, 'reload schema';

-- CONTROLLO FINALE: deve dare 2
select count(*) as colonne_2 from information_schema.columns
where table_schema = 'public' and table_name in ('macchine_of_ordini', 'macchine_bolle') and column_name = 'accessori';
