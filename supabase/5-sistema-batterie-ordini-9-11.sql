-- AGRIDESK - PASSO 5 (MODIFICA): batterie ECHO ECALBP56V125, ordini al fornitore 9 (dicembre) e 11 (gennaio).
--  - pezzo 822 (E83935006834): era un RIENTRO DA CONTO VISIONE caricato il 02/12 -> resta in casa, staccato dall'ordine 9
--  - pezzo 836 (E83935026806): arrivato con la bolla V226015761 -> passa dall'ordine 11 all'ordine 9 (al posto della 822)
--  - ordine 11: torna una riga "in arrivo" (gennaio) al posto della 836
-- Si puo' rilanciare: se e' gia' stato fatto non cambia niente.
do $$
declare
    v822 public.macchine_pezzi%rowtype;
    v836 public.macchine_pezzi%rowtype;
    v_nuovo bigint;
    v_chi text := coalesce(auth.jwt() ->> 'email', 'SQL');
begin
    select * into v822 from public.macchine_pezzi where id = 822 for update;
    select * into v836 from public.macchine_pezzi where id = 836 for update;
    if v822.ordine_fornitore_id is distinct from 9 or v836.ordine_fornitore_id is distinct from 11 then
        raise notice 'Niente da fare: gia'' sistemato (822 ordine %, 836 ordine %)', v822.ordine_fornitore_id, v836.ordine_fornitore_id;
        return;
    end if;

    -- 1. ordine 11: torna la riga "in arrivo"
    insert into public.macchine_pezzi (articolo_id, stato, cliente, ordine_fornitore_id, netto_ordine, sconto_merce, created_at, updated_at, updated_by)
    values (v836.articolo_id, 'ORDINATA', null, 11, v836.netto_ordine, coalesce(v836.sconto_merce, false), v836.created_at, now(), 'SISTEMAZIONE ORDINI')
    returning id into v_nuovo;
    insert into public.macchine_movimenti (pezzo_id, articolo_id, tipo, stato_prima, stato_dopo, cliente, matricola, netto, dettaglio, utente)
    values (v_nuovo, v836.articolo_id, 'MODIFICA', null, 'ORDINATA', null, null, v836.netto_ordine,
            'RIGA RIMESSA IN ARRIVO NELL''ORDINE AL FORNITORE N. 11 (LA 836 ARRIVATA CON BOLLA V226015761 ERA DELL''ORDINE 9)', v_chi);

    -- 2. la 836 passa all'ordine 9 (prende il posto e il netto d'ordine della 822)
    update public.macchine_pezzi
       set ordine_fornitore_id = 9, netto_ordine = v822.netto_ordine, updated_at = now(), updated_by = 'SISTEMAZIONE ORDINI'
     where id = 836;
    insert into public.macchine_movimenti (pezzo_id, articolo_id, tipo, stato_prima, stato_dopo, cliente, matricola, netto, dettaglio, utente)
    values (836, v836.articolo_id, 'MODIFICA', v836.stato, v836.stato, v836.cliente, v836.matricola, null,
            'SPOSTATA DALL''ORDINE AL FORNITORE N. 11 ALL''ORDINE N. 9 (ARRIVATA CON BOLLA V226015761)', v_chi);

    -- 3. la 822 resta in casa, senza ordine al fornitore (rientro da conto visione)
    update public.macchine_pezzi
       set ordine_fornitore_id = null, netto_ordine = null, updated_at = now(), updated_by = 'SISTEMAZIONE ORDINI'
     where id = 822;
    insert into public.macchine_movimenti (pezzo_id, articolo_id, tipo, stato_prima, stato_dopo, cliente, matricola, netto, dettaglio, utente)
    values (822, v822.articolo_id, 'MODIFICA', v822.stato, v822.stato, v822.cliente, v822.matricola, null,
            'STACCATA DALL''ORDINE AL FORNITORE N. 9: RIENTRO DA CONTO VISIONE, NON ARRIVATA DA QUELL''ORDINE', v_chi);

    raise notice 'Fatto: 822 in casa senza ordine, 836 nell''ordine 9, ordine 11 con riga in arrivo (pezzo %)', v_nuovo;
end $$;
