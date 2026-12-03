-- ============================================================
-- ORDINI RICAMBI - FASE 1: campi nuovi nei due magazzini (dic 2026)
-- Solo AGGIUNTE (nessun dato cambia, nessuna colonna tolta):
-- l'app pubblicata le ignora finche' non si usano.
--   fornitore   = a chi si ordina (la marca resta in marca_fornitore)
--   riordino    = quanti pezzi ordinare quando si va sotto soglia
--   confezione  = si ordina a multipli di (es. 10)
-- Ricambi stock: anche prezzi (come i consumabili)
--   prezzo_acquisto = NETTO, IVA ESCLUSA
--   iva_percentuale = IVA % (di default 22)
--   prezzo_vendita  = listino, IVA INCLUSA
-- Si puo' eseguire piu' volte. Supabase > SQL Editor > incolla > Run
-- ============================================================
alter table public.articoli      add column if not exists fornitore  text;
alter table public.articoli      add column if not exists riordino   integer;
alter table public.articoli      add column if not exists confezione integer;

alter table public.ricambi_stock add column if not exists fornitore       text;
alter table public.ricambi_stock add column if not exists riordino        integer;
alter table public.ricambi_stock add column if not exists confezione      integer;
alter table public.ricambi_stock add column if not exists prezzo_acquisto numeric(10,2);
alter table public.ricambi_stock add column if not exists iva_percentuale numeric(5,2) default 22;
alter table public.ricambi_stock add column if not exists prezzo_vendita  numeric(10,2);

create index if not exists articoli_fornitore_idx      on public.articoli (fornitore);
create index if not exists ricambi_stock_fornitore_idx on public.ricambi_stock (fornitore);
