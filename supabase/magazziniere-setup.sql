-- ============================================================
-- AGRIDESK v9.6.0 - RUOLO "MAGAZZINIERE" E APP MAGAZZINIERE
-- ------------------------------------------------------------
-- 1. Permette di salvare il ruolo "magazziniere" in Gestione Utenti
-- 2. Nuove colonne delle macchine (solo aggiunte, niente cancellato):
--      posto        dove e' stata messa (scaffale o zona, facoltativo)
--      pronta_at    quando il magazziniere l'ha segnata PRONTA (+ pronta_by chi)
--      problema     "manca un pezzo / c'e' un problema" (+ problema_at, problema_by)
--      avvisato_at  quando il cliente e' stato avvisato su WhatsApp (+ avvisato_by)
-- 3. Ordini clienti: casella "consenso privacy" (facoltativa) + data
-- 4. Due funzioni per l'app del magazziniere (le usano anche ufficio e admin):
--      mag_elenco()  le macchine su cui lavora il magazziniere, SENZA PREZZI
--      mag_azione()  PRONTA, posto, problema, matricola, avvisato
-- 5. Il magazziniere NON legge e NON scrive le altre tabelle (prezzi, ordini,
--    listini...): vede solo quello che gli danno le due funzioni.
--
-- Come si usa: Supabase > SQL Editor > New query, incolla tutto e premi Run.
-- Si puo' rieseguire senza problemi.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Ruolo "magazziniere" ammesso nella tabella user_roles
-- ------------------------------------------------------------
do $$
declare
    c record;
    tipo_colonna text;
    nome_tipo text;
    ruoli text[];
begin
    select data_type, udt_name into tipo_colonna, nome_tipo
    from information_schema.columns
    where table_schema = 'public' and table_name = 'user_roles' and column_name = 'role';

    if tipo_colonna = 'USER-DEFINED' then
        execute format('alter type public.%I add value if not exists %L', nome_tipo, 'magazziniere');
    else
        -- i ruoli che ci sono gia' restano tutti ammessi, piu' il nuovo
        select array_agg(distinct r) into ruoli from (
            select role::text as r from public.user_roles where role is not null
            union select unnest(array['admin', 'operatore', 'tecnico', 'magazziniere'])
        ) x;
        for c in
            select conname from pg_constraint
            where conrelid = 'public.user_roles'::regclass
              and contype = 'c'
              and pg_get_constraintdef(oid) ilike '%role%'
        loop
            execute format('alter table public.user_roles drop constraint %I', c.conname);
        end loop;
        execute format('alter table public.user_roles add constraint user_roles_role_check check (role = any (%L::text[]))', ruoli);
    end if;
end $$;

-- ------------------------------------------------------------
-- 2. Funzioni: l'utente collegato e' un magazziniere? Puo' usare l'app magazzino?
-- ------------------------------------------------------------
create or replace function public.is_magazziniere()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1 from public.user_roles
        where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
          and role = 'magazziniere'
    );
$$;

create or replace function public.mag_puo_usare()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1 from public.user_roles
        where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
          and role in ('admin', 'operatore', 'magazziniere')
    );
$$;

-- Nome di chi fa l'azione (nome in Gestione Utenti, altrimenti la prima parte dell'e-mail)
create or replace function public.mag_chi()
returns text
language sql
stable
security definer
set search_path = public
as $$
    select coalesce(
        (select nullif(trim(nome), '') from public.user_roles
          where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1),
        upper(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1))
    );
$$;

-- ------------------------------------------------------------
-- 3. Nuove colonne
-- ------------------------------------------------------------
alter table public.user_roles add column if not exists nome text;

alter table public.macchine_pezzi add column if not exists posto       text;
alter table public.macchine_pezzi add column if not exists pronta_at   timestamptz;
alter table public.macchine_pezzi add column if not exists pronta_by   text;
alter table public.macchine_pezzi add column if not exists problema    text;
alter table public.macchine_pezzi add column if not exists problema_at timestamptz;
alter table public.macchine_pezzi add column if not exists problema_by text;
alter table public.macchine_pezzi add column if not exists avvisato_at timestamptz;
alter table public.macchine_pezzi add column if not exists avvisato_by text;

alter table public.macchine_ordini add column if not exists privacy_consenso boolean;
alter table public.macchine_ordini add column if not exists privacy_data     date;

-- Ordine arrivato solo in parte: di solito il magazziniere aspetta il resto. Se l'ufficio lo decide
-- ("il cliente ritira lo stesso") le macchine arrivate si preparano subito.
alter table public.macchine_ordini add column if not exists prepara_parziale    boolean not null default false;
alter table public.macchine_ordini add column if not exists prepara_parziale_by text;

-- ------------------------------------------------------------
-- 4a. Elenco per l'app del magazziniere: macchine in casa o in arrivo per un ordine cliente
--     (le macchine per il magazzino non ci sono: si sa che restano in casa o in esposizione).
--     Per ogni macchina: quante macchine dello stesso ordine non sono ancora arrivate,
--     se l'ufficio ha detto di preparare lo stesso, se l'ordine e' senza installazione.
--     NIENTE PREZZI (ne' netti ne' prezzi di vendita).
-- ------------------------------------------------------------
create or replace function public.mag_elenco()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    risultato jsonb;
begin
    if not public.mag_puo_usare() then
        raise exception 'Non hai i permessi per l''app magazzino';
    end if;

    select coalesce(jsonb_agg(x order by x.ordinamento, x.id), '[]'::jsonb) into risultato
    from (
        select
            p.id,
            p.stato,
            p.cliente,
            p.matricola,
            p.posto,
            p.pronta_at,
            p.pronta_by,
            p.problema,
            p.problema_at,
            p.problema_by,
            p.avvisato_at,
            p.avvisato_by,
            p.data_carico,
            p.ordine_id,
            o.anno            as ordine_anno,
            o.numero          as ordine_numero,
            o.data            as ordine_data,
            o.telefono        as ordine_telefono,
            o.note            as ordine_note,
            coalesce(o.senza_installazione, false) as senza_installazione,
            coalesce(o.prepara_parziale, false)    as prepara_parziale,
            (select count(*) from public.macchine_pezzi q
              where q.ordine_id = p.ordine_id and q.stato in ('DA_ORDINARE', 'ORDINATA')) as ordine_mancanti,
            r.descrizione     as riga_descrizione,
            r.montaggio       as montaggio,
            a.marchio,
            a.attrezzo,
            a.modello,
            a.note            as articolo_note,
            coalesce(p.data_carico, p.created_at) as ordinamento
        from public.macchine_pezzi p
        left join public.macchine_ordini o on o.id = p.ordine_id
        left join public.macchine_ordini_righe r on r.id = p.ordine_riga_id
        left join public.listino_articoli a on a.id = p.articolo_id
        where p.ordine_id is not null
          and o.annullato_at is null
          and p.stato in ('IN_CASA', 'ORDINATA')
    ) x;

    return risultato;
end;
$$;

-- ------------------------------------------------------------
-- 4b. Azioni del magazziniere (e dell'ufficio) su UNA macchina
--     PRONTA / NON_PRONTA / POSTO / PROBLEMA / RISOLTO / MATRICOLA / AVVISATO
-- ------------------------------------------------------------
create or replace function public.mag_azione(p_pezzo bigint, p_azione text, p_valore text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
    chi text := public.mag_chi();
    pz public.macchine_pezzi%rowtype;
    val text := nullif(trim(coalesce(p_valore, '')), '');
    doppione bigint;
begin
    if not public.mag_puo_usare() then
        raise exception 'Non hai i permessi per l''app magazzino';
    end if;

    select * into pz from public.macchine_pezzi where id = p_pezzo for update;
    if not found then
        raise exception 'Macchina non trovata';
    end if;

    if p_azione = 'PRONTA' then
        if pz.stato <> 'IN_CASA' then raise exception 'La macchina non e'' in casa'; end if;
        update public.macchine_pezzi set pronta_at = now(), pronta_by = chi, updated_at = now(), updated_by = chi where id = p_pezzo;
    elsif p_azione = 'NON_PRONTA' then
        update public.macchine_pezzi set pronta_at = null, pronta_by = null, updated_at = now(), updated_by = chi where id = p_pezzo;
    elsif p_azione = 'POSTO' then
        update public.macchine_pezzi set posto = upper(val), updated_at = now(), updated_by = chi where id = p_pezzo;
    elsif p_azione = 'PROBLEMA' then
        if val is null then raise exception 'Scrivi cosa manca o qual e'' il problema'; end if;
        update public.macchine_pezzi set problema = upper(val), problema_at = now(), problema_by = chi, updated_at = now(), updated_by = chi where id = p_pezzo;
    elsif p_azione = 'RISOLTO' then
        update public.macchine_pezzi set problema = null, problema_at = null, problema_by = null, updated_at = now(), updated_by = chi where id = p_pezzo;
    elsif p_azione = 'MATRICOLA' then
        if pz.stato <> 'IN_CASA' then raise exception 'La macchina non e'' in casa'; end if;
        if val is null then raise exception 'Matricola vuota'; end if;
        val := upper(regexp_replace(val, '\s+', '', 'g'));
        select id into doppione from public.macchine_pezzi
         where upper(coalesce(matricola, '')) = val and id <> p_pezzo and stato <> 'CONSEGNATA' limit 1;
        if doppione is not null then
            raise exception 'Matricola % gia'' usata da un''altra macchina in casa', val;
        end if;
        update public.macchine_pezzi set matricola = val, updated_at = now(), updated_by = chi where id = p_pezzo;
        -- la richiesta a EASY ancora in attesa prende la matricola (il ponte la manda solo con la matricola)
        if to_regclass('public.easy_coda') is not null then
            update public.easy_coda
               set dati = coalesce(dati, '{}'::jsonb) || jsonb_build_object('serial_number', val)
             where tipo = 'CARICO' and pezzo_id = p_pezzo and stato in ('IN_ATTESA', 'ERRORE');
        end if;
    elsif p_azione = 'AVVISATO' then
        update public.macchine_pezzi set avvisato_at = now(), avvisato_by = chi, updated_at = now(), updated_by = chi where id = p_pezzo;
    else
        raise exception 'Azione sconosciuta: %', p_azione;
    end if;

    -- storico (se la tabella dei movimenti macchine c'e')
    if to_regclass('public.macchine_movimenti') is not null then
        begin
            insert into public.macchine_movimenti (pezzo_id, articolo_id, tipo, stato_prima, stato_dopo, cliente, matricola, dettaglio, utente)
            values (p_pezzo, pz.articolo_id, 'MAGAZZINIERE', pz.stato, pz.stato, pz.cliente,
                    case when p_azione = 'MATRICOLA' then val else pz.matricola end,
                    p_azione || coalesce(': ' || val, ''), chi);
        exception when others then
            null;   -- lo storico non deve mai bloccare il lavoro
        end;
    end if;

    return jsonb_build_object('ok', true, 'chi', chi);
end;
$$;

grant execute on function public.mag_elenco() to authenticated;
grant execute on function public.mag_azione(bigint, text, text) to authenticated;

-- ------------------------------------------------------------
-- 5. Il magazziniere non legge e non scrive le altre tabelle.
--    Regola "restrittiva" su tutte le tabelle con le regole di accesso attive,
--    tranne user_roles (serve al login) e impostazioni_azienda (logo e intestazioni).
--    Per admin, operatori e tecnici non cambia nulla.
-- ------------------------------------------------------------
do $$
declare
    t record;
begin
    for t in
        select c.relname
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
          and c.relname not in ('user_roles', 'impostazioni_azienda')
    loop
        execute format('drop policy if exists "blocco_magazzinieri" on public.%I', t.relname);
        execute format(
            'create policy "blocco_magazzinieri" on public.%I as restrictive for all to authenticated ' ||
            'using (not public.is_magazziniere()) with check (not public.is_magazziniere())', t.relname);
    end loop;
end $$;

notify pgrst, 'reload schema';

-- Controllo: chi e' magazziniere
select email, role from public.user_roles where role = 'magazziniere';
