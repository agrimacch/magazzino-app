-- AGRIDESK - SOLO LETTURA: cosa e' successo alle macchine il 7 dicembre 2026 (ora italiana)
-- Lancia UNA query alla volta: seleziona il blocco e premi Run (oppure Run lancia tutto e mostra l'ultima).

-- A) Tutti i movimenti del quaderno macchine di ieri
select to_char(m.created_at at time zone 'Europe/Rome', 'HH24:MI') as ora, m.utente, m.tipo,
       m.stato_prima, m.stato_dopo, m.cliente, m.matricola, m.netto, m.dettaglio,
       trim(concat_ws(' ', a.marchio, a.modello)) as modello, m.pezzo_id
from public.macchine_movimenti m
left join public.listino_articoli a on a.id = m.articolo_id
where (m.created_at at time zone 'Europe/Rome')::date = date '2026-12-07'
order by m.created_at;

-- B) Correzioni inventario ("Togli") di ieri: qui finiscono le macchine tolte E i loro movimenti cancellati
select to_char(c.created_at at time zone 'Europe/Rome', 'HH24:MI') as ora, c.utente, c.tipo, c.descrizione,
       c.matricola, c.netto, c.motivo,
       c.pezzo ->> 'stato' as stato_era, c.pezzo ->> 'cliente' as cliente_era,
       c.pezzo ->> 'ordine_fornitore_id' as ordine_fornitore_id,
       jsonb_array_length(coalesce(c.movimenti, '[]'::jsonb)) as movimenti_tolti, c.id as correzione
from public.macchine_correzioni c
where (c.created_at at time zone 'Europe/Rome')::date = date '2026-12-07'
order by c.created_at;

-- C) Macchine modificate ieri (stato attuale)
select to_char(p.updated_at at time zone 'Europe/Rome', 'HH24:MI') as ora, p.updated_by, p.id as pezzo_id,
       trim(concat_ws(' ', a.marchio, a.modello)) as modello, p.stato, p.cliente, p.matricola, p.ordine_fornitore_id
from public.macchine_pezzi p
left join public.listino_articoli a on a.id = p.articolo_id
where (p.updated_at at time zone 'Europe/Rome')::date = date '2026-12-07'
order by p.updated_at;
