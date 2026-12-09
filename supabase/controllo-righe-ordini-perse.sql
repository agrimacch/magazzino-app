-- AGRIDESK - CONTROLLO (solo lettura, non modifica niente)
-- Righe di ordini al fornitore cancellate negli ultimi 15 giorni da correzioni o carichi automatici.

-- 1) Correzioni inventario che hanno tolto una macchina arrivata da un ordine al fornitore
select c.id as correzione, c.created_at, c.utente, c.descrizione, c.matricola,
       (c.pezzo ->> 'ordine_fornitore_id') as ordine_fornitore_id, c.motivo
from public.macchine_correzioni c
where c.created_at > now() - interval '15 days'
  and c.tipo = 'TOLTA'
  and (c.pezzo ->> 'ordine_fornitore_id') is not null
order by c.created_at desc;

-- 2) Carichi che hanno tolto righe "ordinata senza cliente" o rimesso clienti "da ordinare"
select m.created_at, m.utente, m.cliente, m.dettaglio, m.pezzo_id, m.articolo_id
from public.macchine_movimenti m
where m.created_at > now() - interval '15 days'
  and (m.dettaglio like '%RIGA TOLTA%' or m.dettaglio like 'TORNA DA ORDINARE%')
order by m.created_at desc;
