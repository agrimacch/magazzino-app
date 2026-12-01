-- AGRIDESK - fa ripartire i PDF rimasti bloccati nella coda del server (es. PDF aperto su un PC durante il salvataggio).
-- Si puo' eseguire quando serve: il ponte li riprova entro un minuto.
update public.server_coda set tentativi = 0, errore = null
where fatto_at is null and tentativi > 0;

select id, percorso, tentativi, errore from public.server_coda where fatto_at is null order by id;
