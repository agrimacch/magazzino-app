-- ========================================
-- AGRIDESK v9.6.0 - APP MAGAZZINIERE: "DA CARICARE" (bolle controllate dall'ufficio)
-- Da eseguire UNA volta su Supabase > SQL Editor, DOPO bolle-setup.sql e magazziniere-setup.sql (si puo' rieseguire).
--
-- Il magazziniere non legge le tabelle (e non vede i prezzi): usa solo queste due funzioni.
--   mag_bolle_da_caricare()          -> le bolle CONTROLLATE, con le macchine e per chi sono (senza prezzi)
--   mag_carica_bolla(bolla, righe)   -> carica: matricole, "c'e'" / "non c'e'", bolla CARICATA
-- Il netto di carico lo mette il database: quello dell'ordine al fornitore (0 se sconto merce), altrimenti il netto 1.
-- Le macchine "non c'e'" restano in arrivo (con l'angolino bolla ricevuta) e diventano un PROBLEMA per l'ufficio (Scrivania).
-- ========================================

create or replace function public.mag_bolle_da_caricare()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    v jsonb;
begin
    if not public.mag_puo_usare() then
        raise exception 'Non autorizzato';
    end if;
    select coalesce(jsonb_agg(x.j order by x.ord), '[]'::jsonb) into v
    from (
        select b.controllata_at as ord, jsonb_build_object(
            'id', b.id, 'fornitore', b.fornitore, 'numero', b.numero, 'data', b.data,
            'controllata_by', b.controllata_by, 'controllata_at', b.controllata_at, 'note', b.note,
            'righe', coalesce((
                select jsonb_agg(jsonb_build_object(
                    'riga_id', r.id, 'articolo_id', r.articolo_id, 'qta', r.qta, 'matricole_lette', to_jsonb(coalesce(r.matricole, '{}'::text[])),
                    'marchio', a.marchio, 'attrezzo', a.attrezzo, 'modello', a.modello, 'note', a.note,
                    'macchine', coalesce((
                        select jsonb_agg(jsonb_build_object(
                            'pezzo_id', p.id, 'cliente', p.cliente, 'stato', p.stato,
                            'ordine_numero', o.numero, 'ordine_anno', o.anno, 'problema', p.problema
                        ) order by k.n)
                        from unnest(r.pezzi) with ordinality as k(pid, n)
                        join public.macchine_pezzi p on p.id = k.pid
                        left join public.macchine_ordini o on o.id = p.ordine_id
                        where p.stato in ('ORDINATA', 'DA_ORDINARE')
                    ), '[]'::jsonb)
                ) order by r.id)
                from public.macchine_bolle_righe r
                left join public.listino_articoli a on a.id = r.articolo_id
                where r.bolla_id = b.id
            ), '[]'::jsonb)
        ) as j
        from public.macchine_bolle b
        where b.stato = 'CONTROLLATA'
    ) x;
    return v;
end;
$$;

-- p_righe: [ { "riga_id": 12, "macchine": [ { "pezzo_id": 345 | null, "matricola": "ABC", "presente": true }, ... ] }, ... ]
-- pezzo_id null = macchina in piu' della bolla (entra come disponibile).
create or replace function public.mag_carica_bolla(p_bolla bigint, p_righe jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_b      public.macchine_bolle%rowtype;
    v_r      public.macchine_bolle_righe%rowtype;
    v_a      public.listino_articoli%rowtype;
    v_p      public.macchine_pezzi%rowtype;
    jr       jsonb;
    jm       jsonb;
    v_matr   text;
    v_netto  numeric;
    v_ddt    text;
    v_chi    text := coalesce(auth.jwt() ->> 'email', '');
    v_nome   text := public.mag_chi();
    v_nuovo  bigint;
    v_car    int := 0;
    v_manc   int := 0;
    v_elenco text := '';
begin
    if not public.mag_puo_usare() then
        raise exception 'Non autorizzato';
    end if;
    select * into v_b from public.macchine_bolle where id = p_bolla for update;
    if not found then raise exception 'Bolla non trovata'; end if;
    if v_b.stato <> 'CONTROLLATA' then
        raise exception 'La bolla non e'' da caricare (stato: %)', v_b.stato;
    end if;
    v_ddt := 'DDT ' || v_b.numero || coalesce(' DEL ' || to_char(v_b.data, 'DD/MM/YY'), '');

    for jr in select * from jsonb_array_elements(coalesce(p_righe, '[]'::jsonb)) loop
        select * into v_r from public.macchine_bolle_righe where id = (jr ->> 'riga_id')::bigint and bolla_id = v_b.id;
        if not found then raise exception 'Riga della bolla non trovata'; end if;
        select * into v_a from public.listino_articoli where id = v_r.articolo_id;

        for jm in select * from jsonb_array_elements(coalesce(jr -> 'macchine', '[]'::jsonb)) loop
            v_p := null;
            v_matr := nullif(upper(trim(coalesce(jm ->> 'matricola', ''))), '');

            -- NON C'E': resta in arrivo, problema per l'ufficio
            if coalesce((jm ->> 'presente')::boolean, true) = false then
                v_manc := v_manc + 1;
                if (jm ->> 'pezzo_id') is not null then
                    select * into v_p from public.macchine_pezzi where id = (jm ->> 'pezzo_id')::bigint for update;
                    if found then
                        update public.macchine_pezzi
                           set problema = 'NON ARRIVATA CON LA BOLLA ' || v_b.numero, problema_at = now(), problema_by = v_nome,
                               updated_at = now(), updated_by = v_chi
                         where id = v_p.id;
                        insert into public.macchine_movimenti (pezzo_id, articolo_id, tipo, stato_prima, stato_dopo, cliente, matricola, netto, dettaglio, utente)
                        values (v_p.id, v_p.articolo_id, 'MODIFICA', v_p.stato, v_p.stato, v_p.cliente, null, null,
                                'NON C''E'' AL CARICO (SEGNALATO DA ' || upper(v_nome) || ') - ' || v_ddt, v_chi);
                    end if;
                end if;
                v_elenco := v_elenco || case when v_elenco = '' then '' else ', ' end ||
                            coalesce(v_a.modello, '?') || coalesce(' (' || v_p.cliente || ')', '');
                continue;
            end if;

            if v_matr is not null and exists (select 1 from public.macchine_pezzi where upper(matricola) = v_matr) then
                raise exception 'Matricola % gia'' presente nel quaderno', v_matr;
            end if;

            if (jm ->> 'pezzo_id') is not null then
                select * into v_p from public.macchine_pezzi where id = (jm ->> 'pezzo_id')::bigint for update;
                if not found or not ((jm ->> 'pezzo_id')::bigint = any (v_r.pezzi)) then
                    raise exception 'Macchina non di questa bolla';
                end if;
                if v_p.stato not in ('ORDINATA', 'DA_ORDINARE') then
                    raise exception 'Una macchina della bolla e'' gia'' stata caricata (aggiorna la pagina)';
                end if;
                v_netto := case when v_p.sconto_merce then 0 else coalesce(v_p.netto_ordine, v_a.netto_1) end;
                update public.macchine_pezzi
                   set stato = 'IN_CASA', data_carico = now(), netto_carico = v_netto, matricola = v_matr,
                       ddt_numero = v_b.numero, ddt_data = v_b.data, problema = null, problema_at = null, problema_by = null,
                       updated_at = now(), updated_by = v_chi
                 where id = v_p.id;
                insert into public.macchine_movimenti (pezzo_id, articolo_id, tipo, stato_prima, stato_dopo, cliente, matricola, netto, dettaglio, utente)
                values (v_p.id, v_p.articolo_id, 'CARICO', v_p.stato, 'IN_CASA', v_p.cliente, v_matr, v_netto,
                        case when v_p.cliente is not null then 'ARRIVATA PER ' || v_p.cliente
                             else 'ARRIVATA (ORDINATA AL FORNITORE) - DISPONIBILE' end ||
                        case when v_p.sconto_merce then ' - IN SCONTO MERCE' else '' end ||
                        ' - BOLLA ' || v_b.numero || ' - ' || v_ddt || ' - CARICATA DA ' || upper(v_nome), v_chi);
                -- a EASY solo le macchine vendute a un cliente (come il carico dell'ufficio)
                if v_p.cliente is not null then
                    begin
                        insert into public.easy_coda (tipo, dati, pezzo_id, ordine_id, per_cliente, created_by)
                        values ('CARICO', jsonb_strip_nulls(jsonb_build_object(
                                    'codice_articolo', nullif(trim(coalesce(v_a.codice_articolo, v_a.modello, '')), ''),
                                    'descrizione_articolo', nullif(trim(concat_ws(' ', v_a.marchio, v_a.modello, v_a.note)), ''),
                                    'serial_number', v_matr)),
                                v_p.id, v_p.ordine_id, true, v_chi);
                    exception when others then
                        null;   -- richiesta gia' fatta o coda EASY non attiva: il carico vale lo stesso
                    end;
                end if;
            else
                -- macchina in piu' della bolla: entra come disponibile
                v_netto := v_a.netto_1;
                insert into public.macchine_pezzi (articolo_id, stato, cliente, matricola, netto_carico, data_carico, ddt_numero, ddt_data, updated_at, updated_by)
                values (v_r.articolo_id, 'IN_CASA', null, v_matr, v_netto, now(), v_b.numero, v_b.data, now(), v_chi)
                returning id into v_nuovo;
                insert into public.macchine_movimenti (pezzo_id, articolo_id, tipo, stato_prima, stato_dopo, cliente, matricola, netto, dettaglio, utente)
                values (v_nuovo, v_r.articolo_id, 'CARICO', null, 'IN_CASA', null, v_matr, v_netto,
                        'DISPONIBILE - BOLLA ' || v_b.numero || ' - ' || v_ddt || ' - CARICATA DA ' || upper(v_nome), v_chi);
            end if;
            v_car := v_car + 1;
        end loop;
    end loop;

    update public.macchine_bolle
       set stato = 'CARICATA', caricata_at = now(), caricata_by = v_chi, updated_at = now(), updated_by = v_chi,
           note = case when v_manc > 0 then trim(coalesce(note || ' - ', '') || 'NON ARRIVATE AL CARICO: ' || v_elenco) else note end
     where id = v_b.id;

    return jsonb_build_object('caricate', v_car, 'mancanti', v_manc);
end;
$$;

revoke all on function public.mag_bolle_da_caricare() from public;
grant execute on function public.mag_bolle_da_caricare() to authenticated;
revoke all on function public.mag_carica_bolla(bigint, jsonb) from public;
grant execute on function public.mag_carica_bolla(bigint, jsonb) to authenticated;

notify pgrst, 'reload schema';
