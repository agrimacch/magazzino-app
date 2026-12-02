-- ============================================================
-- AGRIDESK v8.14.2 - Collaboratori del conto esposizione presi dai clienti EASY
-- ------------------------------------------------------------
-- macchine_collaboratori.easy_anagrafica_id = cliente EASY del collaboratore
-- macchine_collaboratori.easy_richiesta_id  = richiesta di crearlo in EASY (si collega da solo quando e' creato)
-- Da eseguire UNA volta: Supabase > SQL Editor > incolla > Run. Si puo' rieseguire.
-- ============================================================

alter table public.macchine_collaboratori add column if not exists easy_anagrafica_id bigint;
alter table public.macchine_collaboratori add column if not exists easy_richiesta_id bigint;

notify pgrst, 'reload schema';
