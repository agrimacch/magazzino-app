-- AGRIDESK - PASSO 4 (MODIFICA): ordini al fornitore 12, 14, 17 (la 836 dell ordine 11 per ora resta com e).
-- Le macchine elencate sono state caricate col vecchio carico automatico "dentro" un ordine prestagionale
-- che in realta' non e' ancora arrivato.
-- Per ognuna:
--   - la macchina che c'e' in casa RESTA com'e' (matricola, netto, conto esposizione, movimenti), ma non e' piu'
--     legata all'ordine al fornitore;
--   - nell'ordine al fornitore torna una riga ORDINATA (stesso modello, stesso netto d'ordine), cioe' "in arrivo".
-- Si puo' rilanciare: le macchine gia' staccate vengono saltate.
do $$
declare
    p  record;
    n  int := 0;
    v_nuovo bigint;
begin
    for p in
        select * from public.macchine_pezzi
        where id in (864, 862, 858, 868, 856, 883, 876, 904)
          and ordine_fornitore_id in (12, 14, 17)
          and stato in ('IN_CASA', 'CONSEGNATA')
        order by id
    loop
        -- 1. nell'ordine torna la riga "in arrivo"
        insert into public.macchine_pezzi (articolo_id, stato, cliente, ordine_fornitore_id, netto_ordine, sconto_merce,
                                           created_at, updated_at, updated_by)
        values (p.articolo_id, 'ORDINATA', null, p.ordine_fornitore_id, p.netto_ordine, coalesce(p.sconto_merce, false),
                p.created_at, now(), 'SISTEMAZIONE ORDINI')
        returning id into v_nuovo;

        insert into public.macchine_movimenti (pezzo_id, articolo_id, tipo, stato_prima, stato_dopo, cliente, matricola, netto, dettaglio, utente)
        values (v_nuovo, p.articolo_id, 'MODIFICA', null, 'ORDINATA', null, null, p.netto_ordine,
                'RIGA RIMESSA IN ARRIVO NELL''ORDINE AL FORNITORE N. ' || p.ordine_fornitore_id ||
                ' (ERA STATA SEGNATA ARRIVATA PER ERRORE COL PEZZO ' || p.id || ')',
                coalesce(auth.jwt() ->> 'email', 'SQL'));

        -- 2. la macchina in casa non e' piu' legata a quell'ordine
        update public.macchine_pezzi
           set ordine_fornitore_id = null, netto_ordine = null, updated_at = now(), updated_by = 'SISTEMAZIONE ORDINI'
         where id = p.id;

        insert into public.macchine_movimenti (pezzo_id, articolo_id, tipo, stato_prima, stato_dopo, cliente, matricola, netto, dettaglio, utente)
        values (p.id, p.articolo_id, 'MODIFICA', p.stato, p.stato, p.cliente, p.matricola, null,
                'STACCATA DALL''ORDINE AL FORNITORE N. ' || p.ordine_fornitore_id || ' (NON ERA ARRIVATA DA QUELL''ORDINE)',
                coalesce(auth.jwt() ->> 'email', 'SQL'));
        n := n + 1;
    end loop;
    raise notice 'Macchine staccate dagli ordini e righe rimesse in arrivo: %', n;
end $$;
