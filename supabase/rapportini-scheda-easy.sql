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

-- CONTROLLO FINALE: deve dare 5 righe
select column_name from information_schema.columns
where table_schema = 'public' and table_name = 'mezzi_rapportini'
  and column_name in ('note_interne', 'ritiro', 'consegna_modo', 'easy_scheda_coda_id', 'uscita_zona') order by 1;
