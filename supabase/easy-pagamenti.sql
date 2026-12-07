-- ============================================================
-- AGRIDESK v9.2.0 - Pagamenti di EASY (copia di sola lettura)
-- ------------------------------------------------------------
-- Il ponte sul server legge l'elenco dei pagamenti da EASY
--   (ORDS: http://192.168.1.102:8081/ords/easydata1/erp/pagamenti -> solo "descrizione")
-- e lo copia qui passando dalla funzione "server-ponte" (chiave di servizio).
-- L'app lo usa per l'elenco a tendina "Pagamento EASY" nel nuovo cliente e nell'ordine.
-- I pagamenti in EASY NON si modificano: dall'app si scelgono soltanto.
--   - nessuno dall'app puo' scrivere in questa tabella (solo la funzione server-ponte)
--   - leggono admin, operatori e tecnici (stessa regola delle anagrafiche)
-- Ordini clienti: macchine_ordini.easy_pagamento = descrizione del pagamento EASY scelto (facoltativo).
-- Si puo' rieseguire anche se era gia' stata eseguita la prima versione (tabella con "id"): la copia viene rifatta
-- (e' solo una copia di EASY, il ponte la riempie di nuovo entro un'ora o con: node ponte.mjs pagamenti).
-- Da eseguire UNA volta: Supabase > SQL Editor > incolla > Run. Si puo' rieseguire.
-- Serve prima supabase/easy-anagrafiche.sql (funzione puo_leggere_anagrafiche).
-- ============================================================

-- prima versione (con la colonna id): la tolgo e la rifaccio
do $$ begin
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'easy_pagamenti' and column_name = 'id') then
        drop table public.easy_pagamenti;
    end if;
end $$;

create table if not exists public.easy_pagamenti (
    descrizione      text primary key,            -- descrizione del pagamento in EASY (EASY passa solo questa)
    sincronizzato_il timestamptz not null default now()
);

alter table public.easy_pagamenti enable row level security;
drop policy if exists easy_pagamenti_lettura on public.easy_pagamenti;
create policy easy_pagamenti_lettura on public.easy_pagamenti
    for select to authenticated using (public.puo_leggere_anagrafiche());
-- nessuna policy di scrittura: scrive solo la funzione server-ponte con la chiave di servizio

-- Ordini clienti: pagamento EASY scelto nell'ordine
alter table public.macchine_ordini add column if not exists easy_pagamento    text;

notify pgrst, 'reload schema';
