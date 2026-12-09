-- AGRIDESK - PASSO 1 (SOLO LETTURA): macchine di un ORDINE AL FORNITORE tolte con la vecchia "Correzione inventario"
-- dal 6 dicembre 2026 in poi. Non modifica niente.
select to_char(c.created_at at time zone 'Europe/Rome', 'DD/MM HH24:MI') as quando, c.utente,
       c.descrizione as modello, c.matricola as matricola_tolta, c.motivo,
       (c.pezzo ->> 'ordine_fornitore_id') as ordine_fornitore_id,
       to_char((o.data)::date, 'DD/MM/YY') as data_ordine_fornitore, o.operatore,
       case when exists (select 1 from public.macchine_pezzi p where p.id = c.pezzo_id) then 'GIA'' RIMESSA' else 'DA RIMETTERE' end as stato,
       c.id as correzione
from public.macchine_correzioni c
left join public.macchine_of_ordini o on o.id = (c.pezzo ->> 'ordine_fornitore_id')::bigint
where c.created_at >= timestamptz '2026-12-06 00:00 Europe/Rome'
  and c.tipo = 'TOLTA'
  and (c.pezzo ->> 'ordine_fornitore_id') is not null
order by c.created_at;
