-- ============================================================
-- AGRIDESK - ARTICOLI VISIBILI A UN COLLABORATORE (pagina del collaboratore)
-- ------------------------------------------------------------
-- Nella sua pagina il collaboratore vede (e puo' ordinare) i modelli che ha in conto esposizione
-- PIU' gli articoli scelti qui per lui, anche se non li ha in esposizione.
-- Si scelgono dall'app (scheda del collaboratore -> "articoli"): admin e operatori FB e DZ.
-- Richiede gli script gia' eseguiti: collaboratori-listino.sql (funzione collab_puo_sconti).
--
-- Come si usa: Supabase > SQL Editor > New query, incolla tutto e premi Run. Si puo' rieseguire.
-- ============================================================

create table if not exists public.collab_articoli_visibili (
    collaboratore_id  bigint not null references public.macchine_collaboratori(id) on delete cascade,
    articolo_id       bigint not null references public.listino_articoli(id) on delete cascade,
    created_at        timestamptz not null default now(),
    created_by        text,
    primary key (collaboratore_id, articolo_id)
);

alter table public.collab_articoli_visibili enable row level security;

drop policy if exists "collab_articoli_lettura" on public.collab_articoli_visibili;
create policy "collab_articoli_lettura" on public.collab_articoli_visibili
    for select to authenticated using (public.puo_gestire_macchine());

drop policy if exists "collab_articoli_inserimento" on public.collab_articoli_visibili;
create policy "collab_articoli_inserimento" on public.collab_articoli_visibili
    for insert to authenticated with check (public.collab_puo_sconti());

drop policy if exists "collab_articoli_cancellazione" on public.collab_articoli_visibili;
create policy "collab_articoli_cancellazione" on public.collab_articoli_visibili
    for delete to authenticated using (public.collab_puo_sconti());

-- Controllo
select c.nome, count(v.articolo_id) as articoli_visibili
from public.macchine_collaboratori c
left join public.collab_articoli_visibili v on v.collaboratore_id = c.id
group by c.nome order by c.nome;
