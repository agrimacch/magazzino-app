-- ============================================================
-- AGRIDESK v8.10.9 - A EASY vanno solo le macchine VENDUTE a un cliente
-- ------------------------------------------------------------
-- Da questa versione i carichi a magazzino (macchine senza cliente) non vanno piu' a EASY:
-- la matricola parte solo quando la macchina e' venduta con un ordine.
-- Questo script sistema le richieste "magazzino" gia' in coda. Non cancella niente:
-- cambia solo lo stato in ANNULLATA (cosi' il ponte non le manda).
-- Da eseguire UNA volta, subito dopo aver pubblicato la v8.10.9:
-- Supabase > SQL Editor > incolla > Run. Si puo' rieseguire.
-- ============================================================

-- 1) Quante richieste "magazzino" ci sono, per stato (solo per vedere)
select stato, count(*) as richieste
from public.easy_coda
where tipo = 'CARICO' and per_cliente = false
group by stato
order by stato;

-- 2) Annulla quelle non ancora arrivate a EASY (in attesa o in errore)
update public.easy_coda
set stato = 'ANNULLATA',
    errore = 'v8.10.9: i carichi a magazzino non vanno piu'' a EASY'
where tipo = 'CARICO'
  and per_cliente = false
  and stato in ('IN_ATTESA', 'ERRORE');

-- 3) Elenco di quelle GIA' arrivate a EASY: sono in EASY senza cliente.
--    Questo elenco va passato al programmatore di EASY (o si sistemano a mano in EASY).
select id,
       dati ->> 'codice_articolo'      as codice_articolo,
       dati ->> 'descrizione_articolo' as descrizione,
       dati ->> 'serial_number'        as matricola,
       easy_id                         as numero_coda_easy,
       inviata_at                      as mandata_il
from public.easy_coda
where tipo = 'CARICO' and per_cliente = false and stato = 'INVIATA'
order by id;
