-- ============================================================
-- AGRIDESK (7 dic 2026) - BUONI: categoria MACCHINE / RICAMBI
-- Da eseguire UNA volta su Supabase > SQL Editor (si puo' rieseguire: non cancella nulla).
-- Serve DOPO supabase/contanti-setup.sql (gia' eseguito).
--
-- 1) buoni_regalo.categoria = MACCHINE o RICAMBI (obbligatoria nei buoni nuovi, la chiede l'app).
-- 2) Un buono MACCHINE pagato in CONTANTI entra nei Contanti come un incasso degli ordini clienti:
--    all'inizio i soldi sono di chi ha fatto il buono, poi si passano col QR e si versano come gli altri.
--    (I buoni OMAGGIO non sono un incasso. Buono annullato = incasso tolto, come un ordine annullato.)
-- 3) I buoni MACCHINE entrano anche nei report per e-mail (settimana: battute; mese: vendite per operatore):
--    lo fa la funzione report-incassi.
-- ============================================================

alter table public.buoni_regalo add column if not exists categoria text;
alter table public.buoni_regalo drop constraint if exists buoni_regalo_categoria_check;
alter table public.buoni_regalo add constraint buoni_regalo_categoria_check
    check (categoria is null or categoria in ('MACCHINE', 'RICAMBI'));

-- contanti: un incasso puo' venire da un ordine oppure da un buono
alter table public.contanti_incassi alter column ordine_id drop not null;
alter table public.contanti_incassi add column if not exists buono_id bigint references public.buoni_regalo(id) on delete cascade;
create unique index if not exists contanti_incassi_buono_uk on public.contanti_incassi (buono_id, chiave) where buono_id is not null;

-- Buoni MACCHINE pagati in contanti (dall'avvio dei Contanti in poi)
create or replace function public.contanti_da_buoni()
returns table (d_buono bigint, d_chiave text, d_tipo text, d_data date, d_importo numeric, d_registrato text)
language sql stable security definer set search_path = public as $$
    with cfg as (select dal from public.contanti_config where id = 1)
    select b.id, 'B', 'BUONO', b.data, round(b.importo, 2), lower(b.created_by)
    from public.buoni_regalo b
    cross join cfg
    where public.contanti_puo()
      and b.annullato_at is null
      and b.categoria = 'MACCHINE'
      and upper(coalesce(b.pagamento, '')) like '%CONTANTI%'
      and coalesce(b.created_by, '') <> ''
      and b.created_at >= cfg.dal;
$$;

-- Aggiorna gli incassi (ordini + buoni MACCHINE)
create or replace function public.contanti_sincronizza()
returns void language plpgsql security definer set search_path = public as $$
begin
    if not public.contanti_puo() then raise exception 'Non autorizzato'; end if;
    insert into public.contanti_incassi (ordine_id, chiave, tipo, data, importo, registrato_da, detentore)
        select d_ordine, d_chiave, d_tipo, d_data, d_importo, d_registrato, d_registrato
        from public.contanti_da_ordini()
    on conflict (ordine_id, chiave) do update
        set importo = excluded.importo, data = excluded.data, sparito = false;
    update public.contanti_incassi i set sparito = true
    where not i.sparito and i.ordine_id is not null
      and not exists (select 1 from public.contanti_da_ordini() d where d.d_ordine = i.ordine_id and d.d_chiave = i.chiave);
    -- dic 2026: buoni MACCHINE
    insert into public.contanti_incassi (buono_id, chiave, tipo, data, importo, registrato_da, detentore)
        select d_buono, d_chiave, d_tipo, d_data, d_importo, d_registrato, d_registrato
        from public.contanti_da_buoni()
    on conflict (buono_id, chiave) where buono_id is not null do update
        set importo = excluded.importo, data = excluded.data, sparito = false;
    update public.contanti_incassi i set sparito = true
    where not i.sparito and i.buono_id is not null
      and not exists (select 1 from public.contanti_da_buoni() d where d.d_buono = i.buono_id and d.d_chiave = i.chiave);
end;
$$;
grant execute on function public.contanti_sincronizza() to authenticated;

notify pgrst, 'reload schema';

-- CONTROLLO FINALE: deve dare 1 riga con categoria_1 = 1 e buono_id_1 = 1
select
    (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'buoni_regalo' and column_name = 'categoria') as categoria_1,
    (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'contanti_incassi' and column_name = 'buono_id') as buono_id_1;
