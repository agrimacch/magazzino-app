-- AGRIDESK - SOLO LETTURA: macchine che risultano ARRIVATE (in casa o consegnate) dentro un ordine al fornitore,
-- con QUANDO e COME sono state caricate. Non modifica niente.
-- Guarda la colonna "come_caricata": dice se e' stato un carico (singolo/raffica/Excel), un conto esposizione ecc.
select o.id as ordine_fornitore, to_char(o.data::date, 'DD/MM/YY') as data_ordine, o.operatore, o.consegna,
       trim(concat_ws(' ', a.marchio, a.modello)) as modello,
       p.id as pezzo_id, p.stato, p.cliente, p.matricola,
       to_char(p.data_carico at time zone 'Europe/Rome', 'DD/MM/YY HH24:MI') as caricata_il,
       (select m.utente from public.macchine_movimenti m where m.pezzo_id = p.id and m.tipo = 'CARICO' order by m.id desc limit 1) as caricata_da,
       (select m.dettaglio from public.macchine_movimenti m where m.pezzo_id = p.id and m.tipo = 'CARICO' order by m.id desc limit 1) as come_caricata,
       p.ddt_numero as bolla
from public.macchine_pezzi p
join public.macchine_of_ordini o on o.id = p.ordine_fornitore_id
left join public.listino_articoli a on a.id = p.articolo_id
where p.stato in ('IN_CASA', 'CONSEGNATA')
order by o.data desc, o.id, p.data_carico;
