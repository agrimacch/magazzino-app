-- ============================================================
-- AGRIDESK (dic 2026) - Report "consegnati non saldati" + destinatari scelti per report
-- Da eseguire UNA volta su Supabase > SQL Editor (si puo' rieseguire: non cancella nulla).
-- Serve dopo supabase/report-incassi.sql (gia' eseguito).
--
-- 1) impostazioni_azienda.report_destinatari = per ogni e-mail i report che riceve:
--    [{ "email": "...", "report": ["SETTIMANA", "MESE", "NON_SALDATI"] }]
--    Le e-mail che ci sono gia' (report_email) vengono copiate con i report che ricevevano
--    finora (settimana e mese). Il nuovo report si attiva con i pulsanti in Dati aziendali.
-- 2) report_richieste accetta anche il tipo NON_SALDATI (invio a mano dal pannello).
-- ============================================================

alter table public.impostazioni_azienda
    add column if not exists report_destinatari jsonb not null default '[]'::jsonb;

update public.impostazioni_azienda
set report_destinatari = (
    select coalesce(jsonb_agg(jsonb_build_object('email', e, 'report', jsonb_build_array('SETTIMANA', 'MESE'))), '[]'::jsonb)
    from unnest(report_email) as e
)
where id = 1
  and report_destinatari = '[]'::jsonb
  and coalesce(array_length(report_email, 1), 0) > 0;

alter table public.report_richieste drop constraint if exists report_richieste_tipo_check;
alter table public.report_richieste add constraint report_richieste_tipo_check
    check (tipo in ('SETTIMANA', 'MESE', 'NON_SALDATI'));

-- CONTROLLO FINALE: deve dare una riga con i destinatari e i loro report
select report_destinatari from public.impostazioni_azienda where id = 1;
