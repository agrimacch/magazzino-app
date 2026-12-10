-- ============================================================
-- AGRIDESK v9.6.1 - ASSEGNI NEI CONTANTI
-- ------------------------------------------------------------
-- Gli acconti e i saldi pagati con ASSEGNO (es. "ASSEGNO BANCARIO") fanno lo stesso giro dei contanti:
-- all'inizio li ha chi li ha registrati, si passano col QR e alla fine si segna "Versato in cassa / banca".
-- Vale per gli ordini (scontrino o fattura) e per i buoni MACCHINE.
-- Entrano solo gli assegni registrati DA OGGI (quelli vecchi sono gia' stati versati).
--
-- Come si usa: Supabase > SQL Editor > New query, incolla tutto e premi Run. Si puo' rieseguire.
-- Solo aggiunte: non cancella e non rinomina nulla (le funzioni vecchie restano come sono).
-- ============================================================

-- metodo dell'incasso: CONTANTI (tutti quelli che ci sono gia') o ASSEGNO
alter table public.contanti_incassi add column if not exists metodo text not null default 'CONTANTI';

-- da quando contare gli assegni (la prima volta = adesso)
alter table public.contanti_config add column if not exists dal_assegni timestamptz;
update public.contanti_config set dal_assegni = now() where id = 1 and dal_assegni is null;

-- Incassi degli ordini: contanti (da contanti_config.dal) e assegni (da contanti_config.dal_assegni)
create or replace function public.contanti_da_ordini_metodo()
returns table (d_ordine bigint, d_chiave text, d_tipo text, d_data date, d_importo numeric, d_registrato text, d_metodo text)
language sql stable security definer set search_path = public as $$
    with cfg as (select dal, coalesce(dal_assegni, now()) as dal_ass from public.contanti_config where id = 1),
    acc as (
        select o.id as oid, a,
               case when upper(coalesce(a ->> 'metodo', '')) like '%CONTANT%' then 'CONTANTI'
                    when upper(coalesce(a ->> 'metodo', '')) like '%ASSEGN%' then 'ASSEGNO' end as met
        from public.macchine_ordini o
        cross join lateral jsonb_array_elements(coalesce(o.acconti, '[]'::jsonb)) a
        where o.annullato_at is null
    ),
    sal as (
        select o.*,
               case when upper(coalesce(case when coalesce(o.acconto, 0) > 0 then coalesce(o.metodo_saldo, o.metodo_pagamento) else o.metodo_pagamento end, '')) like '%CONTANT%' then 'CONTANTI'
                    when upper(coalesce(case when coalesce(o.acconto, 0) > 0 then coalesce(o.metodo_saldo, o.metodo_pagamento) else o.metodo_pagamento end, '')) like '%ASSEGN%' then 'ASSEGNO' end as met
        from public.macchine_ordini o
        where o.annullato_at is null and o.pagato
    )
    select acc.oid, 'A:' || (a ->> 'at'), 'ACCONTO', nullif(a ->> 'data', '')::date,
           round((a ->> 'importo')::numeric, 2), lower(a ->> 'operatore'), acc.met
    from acc cross join cfg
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

-- Buoni MACCHINE: contanti e assegni
create or replace function public.contanti_da_buoni_metodo()
returns table (d_buono bigint, d_chiave text, d_tipo text, d_data date, d_importo numeric, d_registrato text, d_metodo text)
language sql stable security definer set search_path = public as $$
    with cfg as (select dal, coalesce(dal_assegni, now()) as dal_ass from public.contanti_config where id = 1),
    b as (
        select x.*,
               case when upper(coalesce(x.pagamento, '')) like '%CONTANT%' then 'CONTANTI'
                    when upper(coalesce(x.pagamento, '')) like '%ASSEGN%' then 'ASSEGNO' end as met
        from public.buoni_regalo x
        where x.annullato_at is null and x.categoria = 'MACCHINE'
    )
    select b.id, 'B', 'BUONO', b.data, round(b.importo, 2), lower(b.created_by), b.met
    from b cross join cfg
    where public.contanti_puo()
      and b.met is not null
      and coalesce(b.created_by, '') <> ''
      and b.created_at >= (case when b.met = 'ASSEGNO' then cfg.dal_ass else cfg.dal end);
$$;

-- Aggiorna gli incassi (ordini + buoni MACCHINE, contanti + assegni)
create or replace function public.contanti_sincronizza()
returns void language plpgsql security definer set search_path = public as $$
begin
    if not public.contanti_puo() then raise exception 'Non autorizzato'; end if;
    insert into public.contanti_incassi (ordine_id, chiave, tipo, data, importo, registrato_da, detentore, metodo)
        select d_ordine, d_chiave, d_tipo, d_data, d_importo, d_registrato, d_registrato, d_metodo
        from public.contanti_da_ordini_metodo()
    on conflict (ordine_id, chiave) do update
        set importo = excluded.importo, data = excluded.data, metodo = excluded.metodo, sparito = false;
    update public.contanti_incassi i set sparito = true
    where not i.sparito and i.ordine_id is not null
      and not exists (select 1 from public.contanti_da_ordini_metodo() d where d.d_ordine = i.ordine_id and d.d_chiave = i.chiave);
    -- buoni MACCHINE
    insert into public.contanti_incassi (buono_id, chiave, tipo, data, importo, registrato_da, detentore, metodo)
        select d_buono, d_chiave, d_tipo, d_data, d_importo, d_registrato, d_registrato, d_metodo
        from public.contanti_da_buoni_metodo()
    on conflict (buono_id, chiave) where buono_id is not null do update
        set importo = excluded.importo, data = excluded.data, metodo = excluded.metodo, sparito = false;
    update public.contanti_incassi i set sparito = true
    where not i.sparito and i.buono_id is not null
      and not exists (select 1 from public.contanti_da_buoni_metodo() d where d.d_buono = i.buono_id and d.d_chiave = i.chiave);
end;
$$;
grant execute on function public.contanti_sincronizza() to authenticated;

notify pgrst, 'reload schema';

-- CONTROLLO FINALE: deve dare 1 riga con metodo_1 = 1 e dal_assegni pieno (la data di oggi)
select
    (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'contanti_incassi' and column_name = 'metodo') as metodo_1,
    (select dal_assegni from public.contanti_config where id = 1) as dal_assegni;
