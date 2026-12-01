-- ============================================================
-- AGRIDESK v8.11.0 - Clienti EASY anche nelle richieste interventi robot
-- ------------------------------------------------------------
-- 1. La ricerca dei clienti cerca SOLO in: codice EASY, nome, C.F., P.IVA, telefoni, e-mail
--    (NON via, CAP, citta', provincia). La colonna "cerca" si ricrea da sola dai dati gia' copiati.
-- 2. Richieste robot collegate al cliente EASY (easy_anagrafica_id) o alla richiesta di crearlo (easy_richiesta_id).
-- Da eseguire UNA volta: Supabase > SQL Editor > incolla > Run. Si puo' rieseguire.
-- ============================================================

drop index if exists public.easy_anagrafiche_cerca_idx;
alter table public.easy_anagrafiche drop column if exists cerca;
alter table public.easy_anagrafiche add column cerca text generated always as (
    upper(
        id::text || ' ' || coalesce(ragsocfiscale, '') || ' ' || coalesce(ragsocdoc1, '') || ' ' || coalesce(ragsocdoc2, '') || ' ' ||
        coalesce(codfisc, '') || ' ' || coalesce(piva, '') || ' ' || coalesce(tel1, '') || ' ' || coalesce(tel2, '') || ' ' ||
        coalesce(email, '')
    )
) stored;
create index if not exists easy_anagrafiche_cerca_idx on public.easy_anagrafiche using gin (cerca gin_trgm_ops);

alter table public.richieste_robot add column if not exists easy_anagrafica_id bigint;
alter table public.richieste_robot add column if not exists easy_richiesta_id bigint;

notify pgrst, 'reload schema';

select count(*) as clienti_in_copia from public.easy_anagrafiche;
