-- ============================================================
-- AGRIDESK v8.9.0 - Carico macchine verso EASY
-- ------------------------------------------------------------
-- A ogni carico (Carico macchine, piu' modelli, a raffica, Excel; NON il carico iniziale) l'app mette in easy_coda
-- una richiesta per ogni macchina caricata (tipo CARICO); e quando un ordine prende una macchina gia' in casa,
-- una richiesta "per il cliente". Il ponte la manda a EASY (POST .../erp/coda):
--   per un cliente:  { id_cliente, codice_articolo, descrizione_articolo, serial_number, prezzo }
--   per il magazzino: { codice_articolo, descrizione_articolo, serial_number, prezzo }
-- id_cliente = cliente EASY dell'ordine (macchine_ordini.easy_anagrafica_id): se l'ordine non e' ancora
-- collegato a EASY la richiesta ASPETTA (non parte) finche' non lo e'.
-- prezzo = prezzo di vendita IVA esclusa: per il cliente quello della riga dell'ordine (diviso per le macchine
-- della riga), per il magazzino quello del listino vendite.
-- Da eseguire dopo easy-coda.sql. Si puo' rieseguire.
-- ============================================================

alter table public.easy_coda add column if not exists pezzo_id   bigint;
alter table public.easy_coda add column if not exists per_cliente boolean not null default false;

-- niente doppioni: per ogni macchina al massimo UNA richiesta "magazzino" e UNA "per il cliente"
-- (es. arriva libera -> magazzino; poi si vende con un ordine -> per il cliente)
drop index if exists public.easy_coda_carico_pezzo_idx;
create unique index if not exists easy_coda_carico_pezzo_cliente_idx on public.easy_coda (pezzo_id, per_cliente)
    where tipo = 'CARICO' and stato <> 'ANNULLATA';

notify pgrst, 'reload schema';

select tipo, stato, count(*) from public.easy_coda group by tipo, stato order by tipo, stato;
