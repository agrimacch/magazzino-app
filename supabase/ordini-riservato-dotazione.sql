-- ============================================================
-- AGRIDESK v9.6.4 - ORDINI "RISERVATO AGRIMACCH" + DOTAZIONE DELLE MACCHINE DALLA BOLLA
-- ------------------------------------------------------------
-- 1) Ordini clienti:
--    macchine_ordini.note_interne       -> note solo per Agrimacch (NON vanno sul PDF del cliente)
--    macchine_ordini_righe.gestione     -> GIA_PRONTA (non passa dal magazziniere) | DA_PROVARE | vuoto
--    macchine_ordini_righe.consegnata_at-> riga libera consegnata al cliente (va anche sul PDF)
-- 2) Bolle: macchine_bolle_righe.dotazione -> accessori del kit letti sulla bolla (es. Stihl: guida, catena, copribarra)
-- 3) App magazziniere: mag_elenco (dotazione, DA_PROVARE, niente GIA_PRONTA) e mag_bolle_da_caricare (dotazione)
--
-- Come si usa: Supabase > SQL Editor > New query, incolla tutto e premi Run. Si puo' rieseguire.
-- Solo aggiunte: non cancella e non rinomina nulla.
-- ============================================================

alter table public.macchine_ordini add column if not exists note_interne text;
alter table public.macchine_ordini_righe add column if not exists gestione text;
alter table public.macchine_ordini_righe add column if not exists consegnata_at timestamptz;
alter table public.macchine_bolle_righe add column if not exists dotazione text;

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
            r.gestione        as gestione,          -- v9.6.4: DA_PROVARE (GIA_PRONTA non arriva qui)
            (select br.dotazione from public.macchine_bolle_righe br
              where br.bolla_id = p.bolla_id and p.id = any(br.pezzi) limit 1) as dotazione,   -- v9.6.4: dalla bolla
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
          and coalesce(r.gestione, '') <> 'GIA_PRONTA'   -- v9.6.4: gia' pronta = non passa dal magazziniere
    ) x;

    return risultato;
end;
$$;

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
                    'riga_id', r.id, 'articolo_id', r.articolo_id, 'qta', r.qta, 'matricole_lette', to_jsonb(coalesce(r.matricole, '{}'::text[])), 'dotazione', r.dotazione,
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

notify pgrst, 'reload schema';

-- CONTROLLO FINALE: deve dare 4
select count(*) as colonne_4 from information_schema.columns where table_schema = 'public' and (
    (table_name = 'macchine_ordini' and column_name = 'note_interne') or
    (table_name = 'macchine_ordini_righe' and column_name in ('gestione', 'consegnata_at')) or
    (table_name = 'macchine_bolle_righe' and column_name = 'dotazione'));
