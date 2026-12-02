-- ============================================================
-- AGRIDESK - LISTINO COLLABORATORI (Fase C conto esposizione)
-- ------------------------------------------------------------
-- impostazioni_azienda.sconto_collaboratori : sconto % STANDARD per tutti i collaboratori
-- impostazioni_azienda.promo_coll_fino      : fino a questa data i collaboratori pagano il prezzo PROMO
--                                             (meno lo sconto) anche se la promo al pubblico e' finita
-- macchine_collaboratori.sconto / promo_fino: gli stessi, per UN collaboratore (vuoto = usa lo standard)
-- Prezzo collaboratore = prezzo di vendita del Listino Agrimacch (PROMO se non scaduta, o se scaduta ma
-- "promo mantenuta" fino a quella data; altrimenti VENDITA NO PROMO, altrimenti LISTINO) meno lo sconto.
-- Chi puo' cambiare sconti e "promo mantenuta": ADMIN e operatori FB e DZ (funzioni qui sotto).
--
-- Come si usa: Supabase > SQL Editor > New query, incolla tutto e premi Run. Si puo' rieseguire.
-- Per aggiungere / togliere persone: cambia l'elenco ('FB', 'DZ') in collab_puo_sconti() e riesegui.
-- ============================================================

alter table public.impostazioni_azienda add column if not exists sconto_collaboratori numeric;
alter table public.impostazioni_azienda add column if not exists promo_coll_fino date;
alter table public.macchine_collaboratori add column if not exists sconto numeric;
alter table public.macchine_collaboratori add column if not exists promo_fino date;

alter table public.impostazioni_azienda drop constraint if exists impostazioni_azienda_sconto_coll_chk;
alter table public.impostazioni_azienda add constraint impostazioni_azienda_sconto_coll_chk
    check (sconto_collaboratori is null or (sconto_collaboratori >= 0 and sconto_collaboratori < 100));
alter table public.macchine_collaboratori drop constraint if exists macchine_collaboratori_sconto_chk;
alter table public.macchine_collaboratori add constraint macchine_collaboratori_sconto_chk
    check (sconto is null or (sconto >= 0 and sconto < 100));

-- Chi puo' cambiare gli sconti: admin + operatori con iniziali FB o DZ (Gestione Utenti)
create or replace function public.collab_puo_sconti()
returns boolean language sql stable security definer set search_path = public as $$
    select exists (
        select 1 from public.user_roles
        where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
          and (role = 'admin'
               or (role = 'operatore' and upper(trim(coalesce(iniziali, ''))) in ('FB', 'DZ')))
    );
$$;
grant execute on function public.collab_puo_sconti() to authenticated;

-- Sconto e promo mantenuta STANDARD (per tutti)
create or replace function public.collab_imposta_standard(p_sconto numeric, p_promo_fino date)
returns void language plpgsql security definer set search_path = public as $$
begin
    if not public.collab_puo_sconti() then raise exception 'Non autorizzato a cambiare gli sconti'; end if;
    update public.impostazioni_azienda set sconto_collaboratori = p_sconto, promo_coll_fino = p_promo_fino where id = 1;
end;
$$;
grant execute on function public.collab_imposta_standard(numeric, date) to authenticated;

-- Sconto e promo mantenuta di UN collaboratore (null = usa lo standard)
create or replace function public.collab_imposta_collaboratore(p_id bigint, p_sconto numeric, p_promo_fino date)
returns void language plpgsql security definer set search_path = public as $$
begin
    if not public.collab_puo_sconti() then raise exception 'Non autorizzato a cambiare gli sconti'; end if;
    update public.macchine_collaboratori set sconto = p_sconto, promo_fino = p_promo_fino where id = p_id;
end;
$$;
grant execute on function public.collab_imposta_collaboratore(bigint, numeric, date) to authenticated;

-- Controllo
select (select sconto_collaboratori from public.impostazioni_azienda where id = 1) as sconto_standard,
       (select promo_coll_fino from public.impostazioni_azienda where id = 1) as promo_mantenuta_fino,
       count(*) filter (where sconto is not null or promo_fino is not null) as collaboratori_personalizzati
from public.macchine_collaboratori;
