-- ============================================================
-- AGRIDESK v9.6.7 - NOTA DEL NETTO
-- ------------------------------------------------------------
-- macchine_pezzi.netto_nota = perche' quel netto (es. "prezzo set", "promo autunno", "sconto 5%").
-- Si scrive nell'ordine al fornitore (Modifica -> accanto al netto di ogni modello), va sulle macchine
-- dell'ordine e resta sulla macchina anche dopo il carico (quaderno, report Valore magazzino).
--
-- Come si usa: Supabase > SQL Editor > New query, incolla tutto e premi Run. Si puo' rieseguire.
-- Solo un'aggiunta: non cancella e non rinomina nulla.
-- ============================================================

alter table public.macchine_pezzi add column if not exists netto_nota text;

notify pgrst, 'reload schema';

-- CONTROLLO FINALE: deve dare 1
select count(*) as colonna_1 from information_schema.columns
where table_schema = 'public' and table_name = 'macchine_pezzi' and column_name = 'netto_nota';
