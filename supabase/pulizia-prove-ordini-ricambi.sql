-- ============================================================
-- AGRIDESK - PULIZIA DEI DATI DI PROVA degli Ordini Ricambi
-- Toglie: libro ordini del fornitore PROVA (righe, ordini, programmi, colonne Excel)
-- e gli articoli con codice che inizia con PROVA- in Consumabili e Ricambi e Scorte
-- (con i loro movimenti). ATTENZIONE: non si puo' annullare.
-- Prima esegui solo la parte "CONTROLLO" e guarda cosa verrebbe tolto.
-- ============================================================

-- CONTROLLO (non cancella niente)
select 'riga libro' as cosa, codice as dettaglio from public.ricambi_of_righe where fornitore = 'PROVA' or codice like 'PROVA-%'
union all select 'ordine', fornitore || ' ' || data from public.ricambi_of_ordini where fornitore = 'PROVA'
union all select 'programma', nome from public.ricambi_of_sezioni where fornitore = 'PROVA'
union all select 'consumabili e ricambi', codice_articolo || ' ' || nome from public.articoli where codice_articolo like 'PROVA-%'
union all select 'scorte', codice_articolo || ' ' || nome from public.ricambi_stock where codice_articolo like 'PROVA-%';

-- PULIZIA: togli i due trattini davanti alle righe qui sotto e premi Run
-- delete from public.ricambi_of_righe where fornitore = 'PROVA' or codice like 'PROVA-%';
-- delete from public.ricambi_of_ordini where fornitore = 'PROVA';
-- delete from public.ricambi_of_sezioni where fornitore = 'PROVA';
-- delete from public.ricambi_of_fornitori where fornitore = 'PROVA';
-- delete from public.movimenti where articolo_id in (select id from public.articoli where codice_articolo like 'PROVA-%');
-- delete from public.movimenti_ricambi where ricambio_id in (select id from public.ricambi_stock where codice_articolo like 'PROVA-%');
-- delete from public.articoli where codice_articolo like 'PROVA-%';
-- delete from public.ricambi_stock where codice_articolo like 'PROVA-%';
