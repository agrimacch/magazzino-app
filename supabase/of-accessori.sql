-- ============================================================
-- AGRIDESK v9.7.1 - ACCESSORI NEGLI ORDINI AL FORNITORE
-- ------------------------------------------------------------
-- macchine_of_ordini.accessori = righe prese dai listini fornitori (es. accessori ECHO) SENZA creare l'articolo
-- nel Listino Agrimacch: codice, descrizione, quantita', netto, arrivati. Non entrano nel quaderno / magazzino.
--
-- Come si usa: Supabase > SQL Editor > New query, incolla tutto e premi Run. Si puo' rieseguire.
-- Solo un'aggiunta: non cancella e non rinomina nulla.
-- ============================================================

alter table public.macchine_of_ordini add column if not exists accessori jsonb not null default '[]'::jsonb;
-- accessori arrivati con una bolla delle macchine (con "Confermo: controllata" risultano arrivati nell'ordine)
alter table public.macchine_bolle add column if not exists accessori jsonb not null default '[]'::jsonb;

-- v9.7.2: accessori DA ORDINARE (Ordini Fornitore > Da ordinare > Aggiungi riga): quando si segnano come ordinati
-- passano nell'ordine (macchine_of_ordini.accessori) e la riga qui si cancella
create table if not exists public.macchine_of_acc_dao (
    id           bigserial primary key,
    marchio      text not null,
    sezione_id   bigint,
    codice       text not null,
    descrizione  text,
    qta          integer not null default 1,
    netto        numeric,
    nota         text,
    lf_id        bigint,
    fornitore    text,
    created_at   timestamptz not null default now(),
    created_by   text
);
alter table public.macchine_of_acc_dao enable row level security;
do $$
begin
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'macchine_of_acc_dao' and policyname = 'macchine_of_acc_dao_tutto') then
        create policy "macchine_of_acc_dao_tutto" on public.macchine_of_acc_dao
            for all to authenticated
            using (not public.is_magazziniere())
            with check (not public.is_magazziniere());
    end if;
end $$;

notify pgrst, 'reload schema';

-- CONTROLLO FINALE: deve dare 3 (2 colonne accessori + la tabella degli accessori da ordinare)
select (select count(*) from information_schema.columns
        where table_schema = 'public' and table_name in ('macchine_of_ordini', 'macchine_bolle') and column_name = 'accessori')
     + (select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'macchine_of_acc_dao') as totale_3;
