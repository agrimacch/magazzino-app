-- ========================================
-- AGRIDESK v9.4.0 - CORREZIONE INVENTARIO: non tocca piu' gli ordini al fornitore
-- Da eseguire UNA volta su Supabase > SQL Editor (si puo' rieseguire).
--
-- Prima: "Togli" cancellava la riga della macchina. Se quella macchina era arrivata da un ordine
-- al fornitore, spariva anche la sua riga nell'ordine.
-- Ora:
--   - macchina arrivata da un ordine al fornitore -> si annulla SOLO il carico: torna ORDINATA
--     nello stesso ordine (via matricola, data e netto di carico, bolla); si tolgono solo i movimenti di CARICO
--   - macchina entrata senza ordine al fornitore -> come prima (riga tolta)
-- In entrambi i casi tutto resta copiato nel registro Correzioni.
-- ========================================

create or replace function public.macchine_correzione_togli(p_pezzo_id bigint, p_codice text, p_motivo text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
    v_p     public.macchine_pezzi%rowtype;
    v_descr text;
    v_mov   jsonb;
begin
    if not public.is_admin() then
        raise exception 'Solo l''admin puo'' correggere l''inventario';
    end if;

    select * into v_p from public.macchine_pezzi where id = p_pezzo_id for update;
    if not found then
        raise exception 'Macchina non trovata (forse e'' gia'' stata tolta)';
    end if;
    if v_p.stato <> 'IN_CASA' then
        raise exception 'Si possono togliere solo macchine in casa';
    end if;
    if coalesce(trim(v_p.cliente), '') <> '' then
        raise exception 'La macchina e'' assegnata al cliente %: toglila prima dal cliente', v_p.cliente;
    end if;
    if v_p.ordine_id is not null then
        raise exception 'La macchina e'' legata a un ordine cliente';
    end if;

    select trim(concat_ws(' ', a.marchio, a.modello, a.note)) into v_descr
    from public.listino_articoli a where a.id = v_p.articolo_id;

    if v_p.ordine_fornitore_id is not null then
        -- Arrivata da un ordine al fornitore: si annulla solo il carico, la riga dell'ordine resta
        select coalesce(jsonb_agg(to_jsonb(m) order by m.id), '[]'::jsonb) into v_mov
        from public.macchine_movimenti m where m.pezzo_id = v_p.id and m.tipo = 'CARICO';

        insert into public.macchine_correzioni
            (utente, tipo, pezzo_id, articolo_id, descrizione, matricola, netto, data_carico, codice_letto, motivo, pezzo, movimenti)
        values
            (coalesce(auth.jwt() ->> 'email', ''), 'CARICO ANNULLATO', v_p.id, v_p.articolo_id, v_descr, v_p.matricola, v_p.netto_carico,
             v_p.data_carico, nullif(trim(coalesce(p_codice, '')), ''), nullif(trim(coalesce(p_motivo, '')), ''), to_jsonb(v_p), v_mov);

        delete from public.macchine_movimenti where pezzo_id = v_p.id and tipo = 'CARICO';
        update public.macchine_pezzi
           set stato = 'ORDINATA', matricola = null, data_carico = null, netto_carico = null,
               ddt_numero = null, ddt_data = null, updated_at = now(),
               updated_by = coalesce(auth.jwt() ->> 'email', '')
         where id = v_p.id;

        return coalesce(v_descr, 'MACCHINA') || ' (TORNATA ORDINATA, ORDINE AL FORNITORE INVARIATO)';
    end if;

    -- Entrata senza ordine al fornitore: come prima, la riga si toglie
    select coalesce(jsonb_agg(to_jsonb(m) order by m.id), '[]'::jsonb) into v_mov
    from public.macchine_movimenti m where m.pezzo_id = v_p.id;

    insert into public.macchine_correzioni
        (utente, tipo, pezzo_id, articolo_id, descrizione, matricola, netto, data_carico, codice_letto, motivo, pezzo, movimenti)
    values
        (coalesce(auth.jwt() ->> 'email', ''), 'TOLTA', v_p.id, v_p.articolo_id, v_descr, v_p.matricola, v_p.netto_carico,
         v_p.data_carico, nullif(trim(coalesce(p_codice, '')), ''), nullif(trim(coalesce(p_motivo, '')), ''), to_jsonb(v_p), v_mov);

    delete from public.macchine_movimenti where pezzo_id = v_p.id;
    delete from public.macchine_pezzi where id = v_p.id;

    return coalesce(v_descr, 'MACCHINA');
end;
$$;

revoke all on function public.macchine_correzione_togli(bigint, text, text) from public;
grant execute on function public.macchine_correzione_togli(bigint, text, text) to authenticated;
