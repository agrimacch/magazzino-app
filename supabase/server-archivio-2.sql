-- ============================================================
-- AGRIDESK v8.6.0 - Archivio sul server aziendale (passo 2: backup notturno e avviso del mattino)
-- Da eseguire UNA volta su Supabase > SQL Editor, DOPO server-archivio.sql.
--
-- PRIMA DI ESEGUIRE: qui sotto, nella riga 'chiave', metti al posto di INCOLLA_QUI_LA_CHIAVE_PONTE_KEY
-- la stessa parola segreta del secret PONTE_KEY (lasciando gli apici).
--
-- server_backup = esito del backup di ogni notte (lo scrive il ponte sul server)
-- Ogni mattina Supabase chiama la funzione server-ponte (azione "controllo"), che manda UN messaggio
-- Telegram nel gruppo "AGRIDESK sistema": backup OK / con errori / non arrivato, ponte spento, PDF bloccati.
-- Orario: 6:00 UTC = 7:00 d'inverno, 8:00 d'estate (pg_cron lavora in UTC).
-- Si puo' rieseguire: la pianificazione viene sostituita.
-- ============================================================

create table if not exists public.server_backup (
    giorno     date primary key,
    tabelle    integer not null default 0,
    righe      integer not null default 0,
    errori     integer not null default 0,
    dettaglio  text,
    at         timestamptz not null default now()
);
alter table public.server_backup enable row level security;

drop policy if exists server_backup_lettura_admin on public.server_backup;
create policy server_backup_lettura_admin on public.server_backup
    for select to authenticated using (public.is_admin());

-- Pianificazione del controllo del mattino
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.unschedule(jobid) from cron.job where jobname = 'agridesk-controllo-server';

select cron.schedule(
    'agridesk-controllo-server',
    '0 6 * * *',
    $$
    select net.http_post(
        url     := 'https://uiypndhemhgljceylqzl.supabase.co/functions/v1/server-ponte',
        headers := '{"Content-Type": "application/json", "apikey": "sb_publishable_OVFwbbEr_x9ElXSwu7tNcQ_5qtiUwjE"}'::jsonb,
        body    := jsonb_build_object('azione', 'controllo', 'chiave', 'INCOLLA_QUI_LA_CHIAVE_PONTE_KEY')
    );
    $$
);

-- controllo: deve dare una riga con l'orario 0 6 * * *
select jobname, schedule, active from cron.job where jobname = 'agridesk-controllo-server';
