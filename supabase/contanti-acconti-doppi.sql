-- ============================================================
-- AGRIDESK - INCASSO MACCHINE: ACCONTI DOPPI (21/12/2026)
-- ------------------------------------------------------------
-- Errore "ON CONFLICT DO UPDATE command cannot affect row a second time":
-- in un ordine ci sono due acconti con la stessa ora di registrazione.
-- 1) La prima query MOSTRA quali ordini (da controllare a mano nell'ordine).
-- 2) Poi la funzione degli incassi diventa a prova di doppioni:
--    acconti uguali in tutto si contano una volta, acconti diversi restano due.
--    Gli incassi gia' registrati e i loro passaggi di mano non cambiano.
--
-- Come si usa: Supabase > SQL Editor > New query, incolla tutto e premi Run.
-- Non cancella e non modifica dati: cambia solo la funzione. Si puo' rieseguire.
-- ============================================================

create or replace function public.contanti_da_ordini_metodo()
returns table (d_ordine bigint, d_chiave text, d_tipo text, d_data date, d_importo numeric, d_registrato text, d_metodo text)
language sql stable security definer set search_path = public as $$
    with cfg as (select dal, coalesce(dal_assegni, now()) as dal_ass from public.contanti_config where id = 1),
    acc as (
        select o.id as oid, a, x.n,
               case when upper(coalesce(a ->> 'metodo', '')) like '%CONTANT%' then 'CONTANTI'
                    when upper(coalesce(a ->> 'metodo', '')) like '%ASSEGN%' then 'ASSEGNO' end as met
        from public.macchine_ordini o
        cross join lateral jsonb_array_elements(coalesce(o.acconti, '[]'::jsonb)) with ordinality x(a, n)
        where o.annullato_at is null
    ),
    -- dic 2026: due acconti con la stessa ora di registrazione (es. salvati due volte) bloccavano il calcolo.
    -- Uguali in tutto (importo, operatore, metodo, data) = lo stesso acconto: si conta una volta.
    -- Diversi = due acconti: il secondo prende il codice con #2 (il primo tiene quello di prima).
    acc1 as (
        select distinct on (oid, a ->> 'at', a ->> 'importo', lower(a ->> 'operatore'), met, a ->> 'data') *
        from acc
        order by oid, a ->> 'at', a ->> 'importo', lower(a ->> 'operatore'), met, a ->> 'data', n
    ),
    acc2 as (
        select acc1.*, row_number() over (partition by oid, a ->> 'at' order by n) as rn from acc1
    ),
    sal as (
        select o.*,
               case when upper(coalesce(case when coalesce(o.acconto, 0) > 0 then coalesce(o.metodo_saldo, o.metodo_pagamento) else o.metodo_pagamento end, '')) like '%CONTANT%' then 'CONTANTI'
                    when upper(coalesce(case when coalesce(o.acconto, 0) > 0 then coalesce(o.metodo_saldo, o.metodo_pagamento) else o.metodo_pagamento end, '')) like '%ASSEGN%' then 'ASSEGNO' end as met
        from public.macchine_ordini o
        where o.annullato_at is null and o.pagato
    )
    select acc.oid, 'A:' || (a ->> 'at') || case when acc.rn > 1 then '#' || acc.rn else '' end, 'ACCONTO', nullif(a ->> 'data', '')::date,
           round((a ->> 'importo')::numeric, 2), lower(a ->> 'operatore'), acc.met
    from acc2 acc cross join cfg
    where public.contanti_puo()
      and acc.met is not null
      and coalesce(a ->> 'at', '') <> '' and coalesce(a ->> 'operatore', '') <> ''
      and (a ->> 'at')::timestamptz >= (case when acc.met = 'ASSEGNO' then cfg.dal_ass else cfg.dal end)
    union all
    select sal.id, 'S', 'SALDO', sal.saldo_data,
           round(sal.totale - coalesce(sal.acconto, 0), 2), lower(sal.saldo_operatore), sal.met
    from sal cross join cfg
    where public.contanti_puo()
      and sal.met is not null
      and sal.saldo_operatore is not null
      and sal.saldo_data >= ((case when sal.met = 'ASSEGNO' then cfg.dal_ass else cfg.dal end) at time zone 'Europe/Rome')::date
      and sal.totale - coalesce(sal.acconto, 0) > 0;
$$;

notify pgrst, 'reload schema';

-- Ordini con acconti registrati alla stessa ora (guardali nell'app: Ordini clienti, cerca il numero)
select o.numero || '/' || o.anno as ordine, o.cliente,
       a ->> 'at' as registrato_alle, a ->> 'importo' as importo, a ->> 'metodo' as metodo,
       a ->> 'operatore' as operatore, a ->> 'data' as data_acconto, o.acconto as acconto_totale_ordine
from public.macchine_ordini o
cross join lateral jsonb_array_elements(coalesce(o.acconti, '[]'::jsonb)) a
where (o.id, a ->> 'at') in (
    select o2.id, a2 ->> 'at'
    from public.macchine_ordini o2
    cross join lateral jsonb_array_elements(coalesce(o2.acconti, '[]'::jsonb)) a2
    where coalesce(a2 ->> 'at', '') <> ''
    group by o2.id, a2 ->> 'at' having count(*) > 1)
order by o.anno, o.numero;
