-- ========================================
-- AGRIDESK v9.6.0 - BOLLE DA TELEGRAM (bozze)
-- Da eseguire UNA volta su Supabase > SQL Editor, DOPO bolle-setup.sql (si puo' rieseguire: aggiunge soltanto).
--
-- Le bolle mandate nel gruppo Telegram "AGRIDESK bolle" arrivano come BOZZE gia' lette da Claude:
-- chi le apre in AGRIDESK sceglie gli ordini e salva (allora diventano "da controllare").
-- ========================================

alter table public.macchine_bolle add column if not exists bozza      boolean not null default false;
alter table public.macchine_bolle add column if not exists origine    text;    -- TELEGRAM / APP
alter table public.macchine_bolle add column if not exists inviata_da text;    -- nome di chi l'ha mandata su Telegram
alter table public.macchine_bolle add column if not exists letta      jsonb;   -- quello che ha letto Claude (numero, data, righe...)

create index if not exists macchine_bolle_bozza_idx on public.macchine_bolle (bozza) where bozza;

notify pgrst, 'reload schema';

-- controllo: deve dare bozze = 0
select count(*) as bozze from public.macchine_bolle where bozza;
