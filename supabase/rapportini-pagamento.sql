-- ============================================================
-- AGRIDESK (dic 2026) - RAPPORTINI: cliente EASY, documento, pagamento, scheda EASY
-- Da eseguire UNA volta su Supabase > SQL Editor (si puo' rieseguire: non cancella nulla).
--
-- 1) mezzi_rapportini: cliente collegato a EASY (o richiesta di crearlo), Scontrino/Fattura,
--    metodo di pagamento (elenco pagamenti di EASY), acconto, pagato con la data.
-- 2) I tecnici possono chiedere di creare un cliente nuovo in EASY (solo tipo CLIENTE)
--    e vedere a che punto e' la richiesta: prima potevano solo admin e operatori.
-- 3) Scheda EASY: id della scheda (lo scrive il ponte quando EASY l'ha creata), stato della scheda,
--    data di consegna (si compila quando lo stato e' "chiusa consegnato"), operatore (iniziali),
--    numero scontrino, marca e attrezzo (verranno dalle macchine del cliente in EASY).
--    Anche le richieste interventi robot hanno attrezzo, marca, modello, matricola (passano al rapportino).
--    easy_scheda_invio: DA_MANDARE / DA_AGGIORNARE quando la scheda va mandata a EASY (lo fara' il ponte).
-- 4) easy_stati_scheda = elenco degli stati della scheda. Per ora ci sono due stati PROVVISORI:
--    verranno sostituiti dall'elenco di EASY. chiusa_consegnata = true per lo stato che chiude la scheda.
-- ============================================================

alter table public.mezzi_rapportini add column if not exists easy_anagrafica_id bigint;
alter table public.mezzi_rapportini add column if not exists easy_richiesta_id  bigint;
alter table public.mezzi_rapportini add column if not exists documento          text;
alter table public.mezzi_rapportini add column if not exists metodo_pagamento   text;
alter table public.mezzi_rapportini add column if not exists acconto            numeric(12,2) not null default 0;
alter table public.mezzi_rapportini add column if not exists acconto_data       date;
alter table public.mezzi_rapportini add column if not exists pagato             boolean not null default false;
alter table public.mezzi_rapportini add column if not exists pagato_data        date;
alter table public.mezzi_rapportini add column if not exists pagato_da          text;

alter table public.mezzi_rapportini add column if not exists numero_scontrino   text;
alter table public.mezzi_rapportini add column if not exists operatore          text;
alter table public.mezzi_rapportini add column if not exists stato_scheda       text;
alter table public.mezzi_rapportini add column if not exists data_consegna      date;
alter table public.mezzi_rapportini add column if not exists easy_scheda_id     bigint;
alter table public.mezzi_rapportini add column if not exists easy_scheda_invio  text;
alter table public.mezzi_rapportini add column if not exists marca              text;
alter table public.mezzi_rapportini add column if not exists attrezzo           text;

-- Richieste interventi robot: macchina del cliente (passa al rapportino)
alter table public.richieste_robot add column if not exists attrezzo  text;
alter table public.richieste_robot add column if not exists marca     text;
alter table public.richieste_robot add column if not exists modello   text;
alter table public.richieste_robot add column if not exists matricola text;

alter table public.mezzi_rapportini drop constraint if exists mezzi_rapportini_documento_check;
alter table public.mezzi_rapportini add constraint mezzi_rapportini_documento_check
    check (documento is null or documento in ('SCONTRINO', 'FATTURA'));

-- Tecnici: nuovo cliente in EASY dal rapportino
drop policy if exists easy_coda_nuovo_cliente_tecnico on public.easy_coda;
create policy easy_coda_nuovo_cliente_tecnico on public.easy_coda
    for insert to authenticated
    with check (public.puo_leggere_anagrafiche() and tipo = 'CLIENTE' and stato = 'IN_ATTESA');

drop policy if exists easy_coda_lettura_clienti on public.easy_coda;
create policy easy_coda_lettura_clienti on public.easy_coda
    for select to authenticated
    using (public.puo_leggere_anagrafiche() and tipo = 'CLIENTE');

-- Stati della scheda (li leggono tutti gli utenti dell'assistenza; li scrive il ponte o l'SQL)
create table if not exists public.easy_stati_scheda (
    descrizione        text primary key,
    ordine             integer not null default 0,
    chiusa_consegnata  boolean not null default false
);
alter table public.easy_stati_scheda enable row level security;
drop policy if exists easy_stati_scheda_lettura on public.easy_stati_scheda;
create policy easy_stati_scheda_lettura on public.easy_stati_scheda
    for select to authenticated using (public.puo_leggere_anagrafiche());
-- stati PROVVISORI (solo se l'elenco e' vuoto): verranno sostituiti da quelli di EASY
insert into public.easy_stati_scheda (descrizione, ordine, chiusa_consegnata)
select x.d, x.o, x.c from (values ('APERTA', 1, false), ('SCHEDA CHIUSA CONSEGNATO', 9, true)) as x(d, o, c)
where not exists (select 1 from public.easy_stati_scheda);

notify pgrst, 'reload schema';

-- CONTROLLO FINALE: deve dare 17 righe
select column_name from information_schema.columns
where table_schema = 'public' and table_name = 'mezzi_rapportini'
  and column_name in ('easy_anagrafica_id', 'easy_richiesta_id', 'documento', 'metodo_pagamento',
                      'acconto', 'acconto_data', 'pagato', 'pagato_data', 'pagato_da',
                      'numero_scontrino', 'operatore', 'stato_scheda', 'data_consegna',
                      'easy_scheda_id', 'easy_scheda_invio', 'marca', 'attrezzo')
order by column_name;
