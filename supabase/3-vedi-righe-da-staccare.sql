-- AGRIDESK - PASSO 3 (SOLO LETTURA): le macchine che risultano arrivate negli ordini 11, 12, 14 e 17 ma non lo sono.
select p.id as pezzo_id, p.ordine_fornitore_id, o.consegna, trim(concat_ws(' ', a.marchio, a.modello)) as modello,
       p.stato, p.cliente, p.matricola, p.esposizione_id, p.netto_ordine, p.netto_carico,
       to_char(p.data_carico at time zone 'Europe/Rome', 'DD/MM/YY HH24:MI') as caricata_il
from public.macchine_pezzi p
left join public.macchine_of_ordini o on o.id = p.ordine_fornitore_id
left join public.listino_articoli a on a.id = p.articolo_id
where p.id in (836, 864, 862, 858, 868, 856, 883, 876, 904)
order by p.ordine_fornitore_id, p.id;
