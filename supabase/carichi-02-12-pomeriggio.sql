-- AGRIDESK - SOLO LETTURA: cosa ha caricato/mosso vendite@agrimacch.it il 02/12/26 tra le 13:00 e le 17:00
-- (tutti i modelli), con l'ordine al fornitore a cui e' attaccata OGGI ogni macchina e la sua bolla.
select to_char(m.created_at at time zone 'Europe/Rome', 'HH24:MI:SS') as ora, m.tipo,
       trim(concat_ws(' ', a.marchio, a.modello)) as modello, m.pezzo_id, m.stato_prima, m.stato_dopo,
       m.cliente, m.matricola, m.dettaglio,
       p.ordine_fornitore_id as ordine_oggi, o.consegna, p.ddt_numero as bolla_oggi, p.esposizione_id, p.stato as stato_oggi
from public.macchine_movimenti m
left join public.listino_articoli a on a.id = m.articolo_id
left join public.macchine_pezzi p on p.id = m.pezzo_id
left join public.macchine_of_ordini o on o.id = p.ordine_fornitore_id
where m.utente = 'vendite@agrimacch.it'
  and m.created_at >= timestamptz '2026-12-02 13:00 Europe/Rome'
  and m.created_at <  timestamptz '2026-12-02 17:00 Europe/Rome'
order by m.created_at, m.id;
