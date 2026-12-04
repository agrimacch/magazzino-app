-- ============================================================
-- AGRIDESK - SCONTO MERCE (macchine date gratis dal fornitore)
-- Una colonna in piu' in macchine_pezzi: sconto_merce = true -> arriva con netto 0,
-- non pesa nel valore di magazzino, nel quaderno ha il quadratino con il buco bianco.
-- Si segna nella finestra dell'ordine al fornitore (riga "sconto merce") o nella finestra della macchina.
-- Come si usa: Supabase > SQL Editor > New query, incolla e premi Run. Si puo' rieseguire.
-- ============================================================

alter table public.macchine_pezzi add column if not exists sconto_merce boolean not null default false;

-- CONTROLLO FINALE (deve restituire 1 riga)
select 'colonna macchine_pezzi.' || column_name as controllo from information_schema.columns
where table_schema = 'public' and table_name = 'macchine_pezzi' and column_name = 'sconto_merce';
