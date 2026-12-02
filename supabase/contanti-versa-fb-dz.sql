-- ============================================================
-- AGRIDESK - CONTANTI: "Versato in cassa / banca" solo per ADMIN e operatori FB e DZ
-- ------------------------------------------------------------
-- Prima potevano versare tutti gli operatori. Ora: admin + operatori con iniziali FB o DZ
-- (iniziali come in Gestione Utenti). Si versano sempre e SOLO i contanti che ha in mano chi preme.
-- Gli altri operatori continuano a vedere i loro contanti e a darli / riceverli con il QR.
-- Per aggiungere o togliere qualcuno: cambia l'elenco ('FB', 'DZ') qui sotto e riesegui.
-- Come si usa: Supabase > SQL Editor > New query, incolla tutto e premi Run. Si puo' rieseguire.
-- ============================================================

create or replace function public.contanti_puo_versare()
returns boolean language sql stable security definer set search_path = public as $$
    select exists (
        select 1 from public.user_roles
        where lower(email) = public.contanti_mia_email()
          and (role = 'admin'
               or (role = 'operatore' and upper(trim(coalesce(iniziali, ''))) in ('FB', 'DZ')))
    );
$$;

grant execute on function public.contanti_puo_versare() to authenticated;

create or replace function public.contanti_versa(p_incassi bigint[])
returns numeric language plpgsql security definer set search_path = public as $$
declare
    me   text := public.contanti_mia_email();
    n    integer;
    tot  numeric;
begin
    if not public.contanti_puo_versare() then raise exception 'Non autorizzato a versare'; end if;
    with u as (
        update public.contanti_incassi set versato_at = now(), versato_da = me
        where id = any(p_incassi) and lower(detentore) = me and versato_at is null
        returning id, importo
    )
    select count(*), coalesce(sum(importo), 0) into n, tot from u;
    if n = 0 then raise exception 'Nessun contante tuo da versare'; end if;
    insert into public.contanti_passaggi (tipo, incassi, importo, da_email, a_email)
        values ('VERSATO', p_incassi, tot, me, 'CASSA');
    return tot;
end;
$$;

grant execute on function public.contanti_versa(bigint[]) to authenticated;

-- Controllo: chi puo' versare
select email, role, iniziali from public.user_roles
where role = 'admin' or (role = 'operatore' and upper(trim(coalesce(iniziali, ''))) in ('FB', 'DZ'));
