-- ============================================================
-- AGRIDESK - ORDINI RICAMBI fase 4: PROPOSTE SOTTO SOGLIA
-- ------------------------------------------------------------
-- Quando uno scarico porta un articolo sotto la soglia (o a zero) nasce una
-- riga "proposta" nel libro del suo fornitore: si conferma (diventa da ordinare)
-- o si scarta. Serve solo una colonna in piu' in ricambi_of_righe.
-- Richiede ordini-ricambi-2-ordini.sql. Si puo' rieseguire.
-- ============================================================

alter table public.ricambi_of_righe add column if not exists proposta boolean not null default false;
create index if not exists ricambi_of_righe_proposta_idx on public.ricambi_of_righe (proposta) where proposta;

-- CONTROLLO FINALE (deve restituire 1 riga)
select 'colonna ricambi_of_righe.' || column_name as controllo from information_schema.columns
where table_schema = 'public' and table_name = 'ricambi_of_righe' and column_name = 'proposta';
