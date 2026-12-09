-- AGRIDESK v9.4.0 - Report Carichi: avvisi "Visto, e' giusto"
-- Da eseguire UNA volta su Supabase > SQL Editor (si puo' rieseguire).
-- Quando un avviso del report Carichi e' stato controllato ed e' giusto, si segna "Visto": l'avviso non conta piu'
-- tra quelli da controllare e resta scritto chi l'ha visto e quando. Si puo' togliere il "Visto".
create table if not exists public.macchine_carichi_visti (
    movimento_id  bigint primary key,
    visto_by      text,
    visto_at      timestamptz not null default now(),
    nota          text
);

alter table public.macchine_carichi_visti enable row level security;

drop policy if exists "carichi_visti_tutto" on public.macchine_carichi_visti;
create policy "carichi_visti_tutto" on public.macchine_carichi_visti
    for all to authenticated
    using (not public.is_magazziniere())
    with check (not public.is_magazziniere());

notify pgrst, 'reload schema';
