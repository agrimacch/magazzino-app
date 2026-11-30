-- ============================================================
-- AGRIDESK v8.6.0 - Archivio sul server aziendale (passo 4: "Apri dal server" nell'app)
-- Da eseguire UNA volta su Supabase > SQL Editor, DOPO server-archivio.sql e server-archivio-2.sql.
--
-- server_stato.indirizzo_lan = indirizzo del ponte nella rete dell'azienda (es. http://192.168.1.10:8787),
-- lo scrive il ponte da solo. L'app lo legge per il pulsante "Apri dal server".
-- Lo stato del server ora lo leggono tutti gli utenti collegati (non contiene dati dei clienti).
-- Si puo' rieseguire.
-- ============================================================

alter table public.server_stato add column if not exists indirizzo_lan text;

drop policy if exists server_stato_lettura_admin on public.server_stato;
drop policy if exists server_stato_lettura on public.server_stato;
create policy server_stato_lettura on public.server_stato
    for select to authenticated using (true);

-- controllo: una riga con l'ultimo contatto del ponte (indirizzo_lan si compila dopo l'aggiornamento del ponte)
select ultimo_contatto, versione_ponte, cartella, indirizzo_lan from public.server_stato where id = 1;
