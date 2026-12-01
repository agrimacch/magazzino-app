-- ============================================================
-- AGRIDESK v8.7.0 - Anagrafiche clienti da EASY (copia di sola lettura)
-- ------------------------------------------------------------
-- Il ponte sul server legge le anagrafiche da EASY (ORDS, rete aziendale) e le copia qui
-- passando dalla funzione "server-ponte" (chiave di servizio). L'app le CERCA qui:
-- ricerca istantanea, funziona anche se il server e' spento.
--   - nessuno dall'app puo' scrivere in questa tabella (solo la funzione server-ponte)
--   - leggono admin, operatori e tecnici
-- Ordini clienti: macchine_ordini.easy_anagrafica_id = cliente di EASY scelto (facoltativo).
-- Da eseguire UNA volta: Supabase > SQL Editor > incolla > Run. Si puo' rieseguire.
-- ============================================================

create extension if not exists pg_trgm;

create table if not exists public.easy_anagrafiche (
    id               bigint primary key,          -- idanagrafiche di EASY
    ragsocfiscale    text,
    ragsocdoc1       text,
    ragsocdoc2       text,
    via              text,
    cap              text,
    citta            text,
    provincia        text,
    codfisc          text,
    piva             text,
    tel1             text,
    tel2             text,
    email            text,
    attivo           boolean not null default true,
    disabilitato     boolean not null default false,
    bloccato         boolean not null default false,
    datamodifica     timestamptz,
    dati             jsonb,                       -- riga completa di EASY (campi che serviranno in futuro)
    sincronizzato_il timestamptz not null default now(),
    -- testo per la ricerca (con || e coalesce: concat_ws non e' ammesso nelle colonne calcolate)
    cerca            text generated always as (
        upper(
            id::text || ' ' || coalesce(ragsocfiscale, '') || ' ' || coalesce(ragsocdoc1, '') || ' ' || coalesce(ragsocdoc2, '') || ' ' ||
            coalesce(via, '') || ' ' || coalesce(cap, '') || ' ' || coalesce(citta, '') || ' ' || coalesce(provincia, '') || ' ' ||
            coalesce(codfisc, '') || ' ' || coalesce(piva, '') || ' ' || coalesce(tel1, '') || ' ' || coalesce(tel2, '') || ' ' ||
            coalesce(email, '')
        )
    ) stored
);

create index if not exists easy_anagrafiche_cerca_idx on public.easy_anagrafiche using gin (cerca gin_trgm_ops);
create index if not exists easy_anagrafiche_ragsoc_idx on public.easy_anagrafiche (ragsocfiscale);
create index if not exists easy_anagrafiche_sinc_idx on public.easy_anagrafiche (sincronizzato_il);

-- Chi puo' leggere: admin, operatori, tecnici
create or replace function public.puo_leggere_anagrafiche()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1 from public.user_roles
        where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
          and role in ('admin', 'operatore', 'tecnico')
    );
$$;

alter table public.easy_anagrafiche enable row level security;
drop policy if exists easy_anagrafiche_lettura on public.easy_anagrafiche;
create policy easy_anagrafiche_lettura on public.easy_anagrafiche
    for select to authenticated using (public.puo_leggere_anagrafiche());
-- nessuna policy di scrittura: scrive solo la funzione server-ponte con la chiave di servizio

-- Stato della copia (per "Prova server" e il messaggio Telegram della mattina)
alter table public.server_stato add column if not exists easy_ultimo_giro    timestamptz;
alter table public.server_stato add column if not exists easy_ultimo_completo timestamptz;
alter table public.server_stato add column if not exists easy_totale         integer;
alter table public.server_stato add column if not exists easy_errore         text;

-- Ordini clienti: cliente di EASY collegato all'ordine
alter table public.macchine_ordini add column if not exists easy_anagrafica_id bigint;

notify pgrst, 'reload schema';

-- controllo
select count(*) as anagrafiche_copiate from public.easy_anagrafiche;
