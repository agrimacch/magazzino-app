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

-- CONTROLLO FINALE: 11 stati, uno solo con chiusa_consegnata = true
select descrizione, chiusa_consegnata from public.easy_stati_scheda order by descrizione;
