-- ============================================================
-- AGRIDESK (7 dic 2026) - ASSISTENZA + EASY: SCRIPT UNICO
-- Da eseguire UNA volta su Supabase > SQL Editor (si puo' rieseguire: non cancella nulla).
-- Contiene, nell'ordine, i 4 script di oggi (anche se ne avevi gia' eseguito qualcuno va bene):
--   1. rapportini-pagamento.sql  (cliente EASY, Scontrino/Fattura, pagamento, scheda, macchina nelle richieste)
--   2. easy-stati-scheda.sql     (stati della scheda = stati delle riparazioni di EASY)
--   3. rapportini-scheda-easy.sql (scheda di riparazione verso EASY, note interne, ritiro, consegna, tariffa manodopera)
--   4. easy-macchine.sql         (macchine del cliente da EASY)
--   5. rapportini-nro-scheda.sql (numero scheda del rapportino)
-- ============================================================

-- ################ rapportini-pagamento.sql ################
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

-- ################ easy-stati-scheda.sql ################
-- ============================================================
-- AGRIDESK (dic 2026) - STATI DELLA SCHEDA (rapportino) = stati delle riparazioni di EASY
-- Da eseguire UNA volta su Supabase > SQL Editor, DOPO supabase/rapportini-pagamento.sql (si puo' rieseguire).
--
-- Mette subito l'elenco vero di EASY (.../erp/riparazioni_stato) al posto dei due stati provvisori.
-- Poi il ponte (v1.8.1) lo ricopia da EASY ogni ora. "SCHEDA CHIUSA_CONSEGNATO" e' lo stato che chiude
-- la scheda: segna la data di consegna, fa partire la scheda verso EASY e conta nel report dei non saldati.
-- ============================================================

alter table public.easy_stati_scheda add column if not exists sincronizzato_il timestamptz not null default now();

insert into public.easy_stati_scheda (descrizione, chiusa_consegnata) values
    ('ATT.RISP. FORNITORE RICAMBI', false),
    ('FATTO ROTTAMAZIONE', false),
    ('IN LAVORAZIONE', false),
    ('IN VENDITA COME USATO', false),
    ('LAVORO EFFETTUATO', false),
    ('LAVORO EFFETTUATO_CONTO DA FARE', false),
    ('LAVORO SOSPESO PER MOTIVI TECNICI', false),
    ('LAVORO SOSPESO X ATT.RIC.', false),
    ('LAVORO SOSPESO X CONF.PREV', false),
    ('RIP DA FARE', false),
    ('SCHEDA CHIUSA_CONSEGNATO', true)
on conflict (descrizione) do update set chiusa_consegnata = excluded.chiusa_consegnata;

-- i rapportini salvati con gli stati provvisori passano a quelli veri
update public.mezzi_rapportini set stato_scheda = 'SCHEDA CHIUSA_CONSEGNATO' where stato_scheda = 'SCHEDA CHIUSA CONSEGNATO';
update public.mezzi_rapportini set stato_scheda = 'IN LAVORAZIONE' where stato_scheda = 'APERTA';
delete from public.easy_stati_scheda where descrizione in ('APERTA', 'SCHEDA CHIUSA CONSEGNATO');

-- ################ rapportini-scheda-easy.sql ################
-- ============================================================
-- AGRIDESK (dic 2026) - RAPPORTINO -> SCHEDA DI RIPARAZIONE IN EASY
-- Da eseguire UNA volta su Supabase > SQL Editor, DOPO rapportini-pagamento.sql e easy-stati-scheda.sql
-- (si puo' rieseguire: non cancella nulla).
--
-- Quando il rapportino e' "SCHEDA CHIUSA_CONSEGNATO" (e il cliente e' di EASY) l'app mette in easy_coda una
-- richiesta tipo RIPARAZIONE; il ponte la manda a EASY (POST .../erp/coda) come per i clienti nuovi.
-- Nuovi campi del rapportino: note interne (NON vanno sul PDF), ritiro (CLIENTE / NOI / ASSISTENZA),
-- consegna (CLIENTE / NOI), tariffa manodopera in Dati aziendali, zona dell'uscita e il numero della richiesta in coda verso EASY.
-- ============================================================

alter table public.mezzi_rapportini add column if not exists note_interne        text;
alter table public.mezzi_rapportini add column if not exists ritiro              text;
alter table public.mezzi_rapportini add column if not exists consegna_modo       text;
alter table public.mezzi_rapportini add column if not exists easy_scheda_coda_id bigint;
-- zona dell'uscita (1 = DIR_1, 2 = DIR_2... in EASY)
alter table public.mezzi_rapportini add column if not exists uscita_zona         integer;
-- tariffa della manodopera dei rapportini (euro all'ora IVA esclusa): si cambia solo in Dati aziendali
alter table public.impostazioni_azienda add column if not exists tariffa_manodopera numeric(8,2) not null default 40;

alter table public.mezzi_rapportini drop constraint if exists mezzi_rapportini_ritiro_check;
alter table public.mezzi_rapportini add constraint mezzi_rapportini_ritiro_check
    check (ritiro is null or ritiro in ('CLIENTE', 'NOI', 'ASSISTENZA'));
alter table public.mezzi_rapportini drop constraint if exists mezzi_rapportini_consegna_modo_check;
alter table public.mezzi_rapportini add constraint mezzi_rapportini_consegna_modo_check
    check (consegna_modo is null or consegna_modo in ('CLIENTE', 'NOI'));

-- Anche i tecnici mandano la scheda (RIPARAZIONE) e ne vedono lo stato
drop policy if exists easy_coda_nuovo_cliente_tecnico on public.easy_coda;
create policy easy_coda_nuovo_cliente_tecnico on public.easy_coda
    for insert to authenticated
    with check (public.puo_leggere_anagrafiche() and tipo in ('CLIENTE', 'RIPARAZIONE') and stato = 'IN_ATTESA');
drop policy if exists easy_coda_lettura_clienti on public.easy_coda;
create policy easy_coda_lettura_clienti on public.easy_coda
    for select to authenticated
    using (public.puo_leggere_anagrafiche() and tipo in ('CLIENTE', 'RIPARAZIONE'));

notify pgrst, 'reload schema';

-- ################ easy-macchine.sql ################
-- ============================================================
-- AGRIDESK (dic 2026) - MACCHINE DEL CLIENTE DA EASY
-- Da eseguire UNA volta su Supabase > SQL Editor (si puo' rieseguire: non cancella nulla).
--
-- Quando nell'app si sceglie un cliente EASY (richiesta di intervento o rapportino), l'app scrive una
-- domanda in easy_macchine_richieste. Il ponte sul server la vede in pochi secondi, chiama EASY
-- (.../erp/macchine?idanagrafiche=...) e copia l'elenco in easy_macchine (una riga per ogni riga di EASY:
-- vendite GAR e riparazioni RIP). La volta dopo l'elenco si vede subito e intanto si aggiorna.
-- Leggono tutti gli utenti che possono cercare i clienti EASY (admin, operatori, tecnici).
-- ============================================================

create table if not exists public.easy_macchine_richieste (
    id             bigint generated by default as identity primary key,
    idanagrafiche  bigint not null,
    stato          text not null default 'IN_ATTESA' check (stato in ('IN_ATTESA', 'FATTA', 'ERRORE')),
    errore         text,
    created_at     timestamptz not null default now(),
    created_by     text,
    fatta_at       timestamptz
);
create index if not exists easy_macchine_richieste_stato_idx on public.easy_macchine_richieste (stato, created_at);

create table if not exists public.easy_macchine (
    idanagrafiche  bigint not null,
    riga           integer not null,
    data           date,
    attrezzo       text,
    marca          text,
    modello        text,
    matricola      text,
    descrizione    text,
    tipo           text,                 -- GAR = vendita (carico al cliente), RIP = riparazione
    aggiornato_il  timestamptz not null default now(),
    primary key (idanagrafiche, riga)
);

alter table public.easy_macchine_richieste enable row level security;
alter table public.easy_macchine enable row level security;

drop policy if exists easy_macchine_richieste_lettura on public.easy_macchine_richieste;
create policy easy_macchine_richieste_lettura on public.easy_macchine_richieste
    for select to authenticated using (public.puo_leggere_anagrafiche());
drop policy if exists easy_macchine_richieste_nuova on public.easy_macchine_richieste;
create policy easy_macchine_richieste_nuova on public.easy_macchine_richieste
    for insert to authenticated with check (public.puo_leggere_anagrafiche() and stato = 'IN_ATTESA');

drop policy if exists easy_macchine_lettura on public.easy_macchine;
create policy easy_macchine_lettura on public.easy_macchine
    for select to authenticated using (public.puo_leggere_anagrafiche());
-- nessuna policy di scrittura su easy_macchine: scrive solo la funzione server-ponte (chiave di servizio)

notify pgrst, 'reload schema';


-- ################ rapportini-nro-scheda.sql ################
-- ============================================================
-- AGRIDESK (7 dic 2026) - NUMERO SCHEDA DEL RAPPORTINO (per EASY e per il PDF)
-- Da eseguire UNA volta su Supabase > SQL Editor (si puo' rieseguire: non cancella nulla).
--   nro_scheda      = solo numero (va a EASY come nro_scheda)
--   nro_scheda_agg  = testo facoltativo dopo il + (a EASY va nro_scheda_note = "numero+testo", es. 1234+GARANZIA)
-- ============================================================

alter table public.mezzi_rapportini add column if not exists nro_scheda     bigint;
alter table public.mezzi_rapportini add column if not exists nro_scheda_agg text;

notify pgrst, 'reload schema';

-- ============================================================
-- CONTROLLO FINALE: deve dare 1 riga con tutti i numeri come indicato
select
    (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'mezzi_rapportini'
       and column_name in ('easy_anagrafica_id','documento','pagato','stato_scheda','data_consegna','numero_scontrino','operatore',
                           'note_interne','ritiro','consegna_modo','uscita_zona','easy_scheda_coda_id','attrezzo','marca')) as colonne_rapportino_14,
    (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'impostazioni_azienda'
       and column_name = 'tariffa_manodopera') as tariffa_manodopera_1,
    (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'richieste_robot'
       and column_name in ('attrezzo','marca','modello','matricola')) as colonne_richieste_4,
    (select count(*) from public.easy_stati_scheda) as stati_11,
    (select count(*) from public.easy_stati_scheda where chiusa_consegnata) as stato_chiusura_1,
    (select count(*) from information_schema.tables where table_schema = 'public' and table_name in ('easy_macchine','easy_macchine_richieste')) as tabelle_macchine_2;
