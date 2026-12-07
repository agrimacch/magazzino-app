-- ============================================================
-- AGRIDESK (dic 2026) - RAPPORTINI: cliente EASY, documento, pagamento
-- Da eseguire UNA volta su Supabase > SQL Editor (si puo' rieseguire: non cancella nulla).
--
-- 1) mezzi_rapportini: cliente collegato a EASY (o richiesta di crearlo), Scontrino/Fattura,
--    metodo di pagamento (elenco pagamenti di EASY), acconto, pagato con la data.
-- 2) I tecnici possono chiedere di creare un cliente nuovo in EASY (solo tipo CLIENTE)
--    e vedere a che punto e' la richiesta: prima potevano solo admin e operatori.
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

notify pgrst, 'reload schema';

-- CONTROLLO FINALE: deve dare 9 righe
select column_name from information_schema.columns
where table_schema = 'public' and table_name = 'mezzi_rapportini'
  and column_name in ('easy_anagrafica_id', 'easy_richiesta_id', 'documento', 'metodo_pagamento',
                      'acconto', 'acconto_data', 'pagato', 'pagato_data', 'pagato_da')
order by column_name;
