-- AGRIDESK - SOLO LETTURA: storia completa della batteria ECHO ECALBP56V125 dal 20/11/26.
-- Lancia le 3 query UNA alla volta (seleziona il blocco e premi Run). Se possibile usa Export > JSON e incollamelo.

-- A) Tutti i movimenti di quel modello (carichi, ordini, consegne, modifiche), in ordine di tempo
select to_char(m.created_at at time zone 'Europe/Rome', 'DD/MM HH24:MI') as quando, m.utente, m.tipo,
       m.pezzo_id, m.stato_prima, m.stato_dopo, m.cliente, m.matricola, m.dettaglio
from public.macchine_movimenti m
join public.listino_articoli a on a.id = m.articolo_id
where a.modello = 'ECALBP56V125'
  and m.created_at >= timestamptz '2026-11-20 00:00 Europe/Rome'
order by m.created_at, m.id;

-- B) Tutte le righe di quel modello adesso (con ordine al fornitore e bolla)
select p.id as pezzo_id, p.stato, p.cliente, p.matricola, p.ordine_fornitore_id, o.consegna,
       to_char(o.data::date, 'DD/MM/YY') as data_ordine, p.ddt_numero as bolla,
       to_char(p.data_carico at time zone 'Europe/Rome', 'DD/MM HH24:MI') as caricata_il,
       to_char(p.created_at at time zone 'Europe/Rome', 'DD/MM HH24:MI') as riga_creata_il, p.esposizione_id
from public.macchine_pezzi p
join public.listino_articoli a on a.id = p.articolo_id
left join public.macchine_of_ordini o on o.id = p.ordine_fornitore_id
where a.modello = 'ECALBP56V125'
order by p.ordine_fornitore_id nulls last, p.id;

-- C) Correzioni "Togli" di quel modello (con i movimenti che erano stati cancellati)
select to_char(c.created_at at time zone 'Europe/Rome', 'DD/MM HH24:MI') as quando, c.id as correzione, c.tipo,
       c.pezzo_id, c.matricola, c.motivo, c.pezzo ->> 'ordine_fornitore_id' as ordine_fornitore_id,
       c.pezzo ->> 'ddt_numero' as bolla, c.movimenti
from public.macchine_correzioni c
where c.descrizione like '%ECALBP56V125%'
order by c.created_at;
