-- ============================================================
-- AGRIDESK - ORDINI RICAMBI fase 2b: impostazioni per FORNITORE
-- ------------------------------------------------------------
--   ricambi_of_fornitori   una riga per fornitore: le colonne dell'Excel dell'ordine
--                          (quali, in che ordine e con che titolo, come le vuole lui),
--                          se mettere l'intestazione sopra la tabella, email e note.
-- Permessi: admin e operatori (come il libro degli ordini ricambi).
-- Come si usa: Supabase > SQL Editor > New query, incolla tutto e premi Run.
-- Si puo' rieseguire. Non tocca nessuna tabella esistente.
-- ============================================================

create table if not exists public.ricambi_of_fornitori (
    fornitore          text primary key,
    excel_colonne      jsonb,                          -- [{ "k": "codice", "t": "ART." }, ...]
    excel_intestazione boolean not null default false, -- righe con data/consegna sopra la tabella
    email              text,
    note               text,
    updated_at         timestamptz not null default now(),
    updated_by         text
);

-- precodice del fornitore (es. STI-): va davanti al nostro codice nella colonna CODICE FORNITORE
alter table public.ricambi_of_fornitori add column if not exists precodice text;

alter table public.ricambi_of_fornitori enable row level security;

drop policy if exists "ricambi_of_fornitori_tutto" on public.ricambi_of_fornitori;
create policy "ricambi_of_fornitori_tutto" on public.ricambi_of_fornitori
    for all to authenticated
    using (public.puo_gestire_macchine())
    with check (public.puo_gestire_macchine());

-- CONTROLLO FINALE (deve restituire 1 riga)
select 'tabella ' || table_name as controllo from information_schema.tables
where table_schema = 'public' and table_name = 'ricambi_of_fornitori';
