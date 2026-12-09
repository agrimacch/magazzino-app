-- AGRIDESK - PASSO 2 (MODIFICA): rimette nell'ordine al fornitore le macchine tolte con la vecchia "Correzione inventario"
-- (versione 8/12/2026: SOLO la correzione n. 8 scelta da Donny). La macchina torna ORDINATA nel SUO ordine, come se il carico sbagliato non ci fosse mai stato
-- (senza matricola, data e netto di carico, bolla). Tornano anche i suoi movimenti, tranne quello di carico.
-- Lanciare DOPO aver guardato il PASSO 1. Si puo' rilanciare: quelle gia' rimesse vengono saltate.
do $$
declare
    c  record;
    n  int := 0;
begin
    for c in
        select * from public.macchine_correzioni
        where id = 8                       -- SOLO la correzione 8 (ECALBP56V125, ordine al fornitore del 27/11/26 DZ)
          and tipo = 'TOLTA'
          and (pezzo ->> 'ordine_fornitore_id') is not null
          and not exists (select 1 from public.macchine_pezzi p where p.id = macchine_correzioni.pezzo_id)
        order by id
    loop
        insert into public.macchine_pezzi
        select * from jsonb_populate_record(null::public.macchine_pezzi,
            c.pezzo || jsonb_build_object(
                'stato', 'ORDINATA', 'matricola', null, 'data_carico', null, 'netto_carico', null,
                'ddt_numero', null, 'ddt_data', null,
                'updated_at', now(), 'updated_by', 'RIPRISTINO CORREZIONE'));

        insert into public.macchine_movimenti
        select * from jsonb_populate_recordset(null::public.macchine_movimenti, coalesce(c.movimenti, '[]'::jsonb)) mv
        where mv.tipo <> 'CARICO'
          and not exists (select 1 from public.macchine_movimenti x where x.id = mv.id);

        insert into public.macchine_movimenti (pezzo_id, articolo_id, tipo, stato_prima, stato_dopo, cliente, matricola, netto, dettaglio, utente)
        values (c.pezzo_id, c.articolo_id, 'MODIFICA', null, 'ORDINATA', null, null, null,
                'RIMESSA NELL''ORDINE AL FORNITORE (ANNULLATA CORREZIONE DEL ' ||
                to_char(c.created_at at time zone 'Europe/Rome', 'DD/MM/YY HH24:MI') || ')',
                coalesce(auth.jwt() ->> 'email', 'SQL'));

        update public.macchine_correzioni set tipo = 'TOLTA - RIMESSA IN ORDINE' where id = c.id;
        n := n + 1;
    end loop;
    raise notice 'Macchine rimesse negli ordini al fornitore: %', n;
end $$;
