-- AGRIDESK - SOLO LETTURA: tutte le macchine caricate con la bolla V226015761 del 01/12/26 (con o senza ordine al fornitore)
select p.id as pezzo_id, trim(concat_ws(' ', a.marchio, a.modello)) as modello, p.matricola, p.stato, p.cliente,
       p.ordine_fornitore_id, o.consegna,
       to_char(p.data_carico at time zone 'Europe/Rome', 'DD/MM/YY HH24:MI') as caricata_il
from public.macchine_pezzi p
left join public.listino_articoli a on a.id = p.articolo_id
left join public.macchine_of_ordini o on o.id = p.ordine_fornitore_id
where p.ddt_numero = 'V226015761'
order by modello, p.id;
