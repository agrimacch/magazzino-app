-- ============================================================
-- AGRIDESK v9.7.2 - PROPOSTE D'ORDINE DELLE MACCHINE FINITE
-- ------------------------------------------------------------
-- Come per i consumabili: quando un modello del Listino Agrimacch FINISCE perche' venduto (le disponibili
-- passano da 1 o piu' a 0 con un ordine cliente o un'assegnazione nel quaderno) nasce una PROPOSTA d'ordine.
-- Si vede nella Scrivania e in Ordini Fornitore (pagina del marchio): CONFERMA = una riga "da ordinare per il
-- magazzino" (si ordina come sempre), SCARTA = non serve. I modelli gia' a zero prima di oggi non contano.
--
-- Come si usa: Supabase > SQL Editor > New query, incolla tutto e premi Run. Si puo' rieseguire.
-- Solo aggiunte: non cancella e non rinomina nulla.
-- ============================================================

create table if not exists public.macchine_proposte (
    id           bigserial primary key,
    articolo_id  bigint not null references public.listino_articoli(id) on delete cascade,
    stato        text not null default 'PROPOSTA' check (stato in ('PROPOSTA', 'CONFERMATA', 'SCARTATA')),
    quantita     integer not null default 1,
    motivo       text,                     -- es. "VENDUTA CON L'ORDINE 0034/2026 (ROSSI MARIO)"
    created_at   timestamptz not null default now(),
    created_by   text,
    chiusa_at    timestamptz,
    chiusa_by    text
);
-- una sola proposta aperta per modello
create unique index if not exists macchine_proposte_aperta_uk on public.macchine_proposte (articolo_id) where stato = 'PROPOSTA';

alter table public.macchine_proposte enable row level security;

do $$
begin
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'macchine_proposte' and policyname = 'macchine_proposte_tutto') then
        create policy "macchine_proposte_tutto" on public.macchine_proposte
            for all to authenticated
            using (not public.is_magazziniere())
            with check (not public.is_magazziniere());
    end if;
end $$;

notify pgrst, 'reload schema';

-- CONTROLLO FINALE: deve dare 1
select count(*) as tabella_1 from information_schema.tables where table_schema = 'public' and table_name = 'macchine_proposte';
