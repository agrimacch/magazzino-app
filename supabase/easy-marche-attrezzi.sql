-- ============================================================
-- AGRIDESK v9.5.0 - Marche e attrezzi di EASY + collegamento con il Listino
-- ------------------------------------------------------------
-- Il ponte sul server legge da EASY (ORDS, solo "descrizione"):
--   http://192.168.1.102:8081/ords/easydata1/erp/marche    -> easy_marche
--   http://192.168.1.102:8081/ords/easydata1/erp/attrezzi  -> easy_attrezzi
-- e li copia qui ogni ora (funzione "server-ponte", chiave di servizio). EASY NON crea marche o attrezzi:
-- al carico di una macchina venduta vanno mandati ESATTAMENTE come sono in EASY.
-- easy_collegamenti: per ogni marca / attrezzo del NOSTRO Listino, il nome giusto in EASY (si sceglie una volta
-- dalla pagina "Collega a EASY" del Listino, solo admin). Se il nostro testo e' identico a quello di EASY
-- (maiuscole e spazi a parte) si collega da solo. Il Listino non viene toccato.
--   - leggono admin, operatori e tecnici; scrivono i collegamenti solo gli admin; gli elenchi di EASY solo il ponte
-- Da eseguire UNA volta: Supabase > SQL Editor > incolla > Run. Si puo' rieseguire.
-- Serve prima supabase/easy-anagrafiche.sql (funzione puo_leggere_anagrafiche).
-- ============================================================

create table if not exists public.easy_marche (
    descrizione      text primary key,
    sincronizzato_il timestamptz not null default now()
);
create table if not exists public.easy_attrezzi (
    descrizione      text primary key,
    sincronizzato_il timestamptz not null default now()
);

create table if not exists public.easy_collegamenti (
    tipo        text not null check (tipo in ('MARCA', 'ATTREZZO')),
    nostro      text not null,          -- testo del nostro Listino, in MAIUSCOLO e senza spazi doppi
    easy        text not null,          -- descrizione esatta in EASY
    updated_at  timestamptz not null default now(),
    updated_by  text,
    primary key (tipo, nostro)
);

create or replace function public.easy_puo_collegare()
returns boolean language sql stable security definer set search_path = public as $$
    select exists (
        select 1 from public.user_roles
        where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
          and role = 'admin'
    );
$$;

alter table public.easy_marche enable row level security;
alter table public.easy_attrezzi enable row level security;
alter table public.easy_collegamenti enable row level security;

drop policy if exists easy_marche_lettura on public.easy_marche;
create policy easy_marche_lettura on public.easy_marche
    for select to authenticated using (public.puo_leggere_anagrafiche());
drop policy if exists easy_attrezzi_lettura on public.easy_attrezzi;
create policy easy_attrezzi_lettura on public.easy_attrezzi
    for select to authenticated using (public.puo_leggere_anagrafiche());

drop policy if exists easy_collegamenti_lettura on public.easy_collegamenti;
create policy easy_collegamenti_lettura on public.easy_collegamenti
    for select to authenticated using (public.puo_leggere_anagrafiche());
drop policy if exists easy_collegamenti_nuovo on public.easy_collegamenti;
create policy easy_collegamenti_nuovo on public.easy_collegamenti
    for insert to authenticated with check (public.easy_puo_collegare());
drop policy if exists easy_collegamenti_modifica on public.easy_collegamenti;
create policy easy_collegamenti_modifica on public.easy_collegamenti
    for update to authenticated using (public.easy_puo_collegare()) with check (public.easy_puo_collegare());
drop policy if exists easy_collegamenti_togli on public.easy_collegamenti;
create policy easy_collegamenti_togli on public.easy_collegamenti
    for delete to authenticated using (public.easy_puo_collegare());

notify pgrst, 'reload schema';
