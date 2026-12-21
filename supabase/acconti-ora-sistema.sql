-- ============================================================
-- AGRIDESK - ACCONTI CON L'ORA SBAGLIATA (21/12/2026)
-- ------------------------------------------------------------
-- Modificando un ordine vecchio, gli acconti che non avevano l'ora di registrazione
-- prendevano l'ora della modifica (tutti uguali) e finivano negli Incassi macchine come
-- contanti ricevuti quel giorno. L'app ora e' corretta (ordini-functions.js).
--
-- PARTE 1: ordine 71/2026 (LA DELFA): agli acconti con l'ora della modifica di stamattina
--          si toglie quell'ora, come erano prima. Alla prossima apertura di Incasso macchine
--          quei 350 euro escono dagli incassi da versare.
-- PARTE 2: elenco di ALTRI acconti con lo stesso problema (ora di registrazione molto
--          dopo la data dell'acconto). Non tocca niente: guardali e dimmi.
--
-- Come si usa: Supabase > SQL Editor > New query, incolla tutto e premi Run.
-- ============================================================

-- PARTE 1
update public.macchine_ordini o
   set acconti = (select jsonb_agg(case when x.a ->> 'at' = '2026-12-21T10:46:40.818Z' then x.a - 'at' else x.a end order by x.n)
                    from jsonb_array_elements(o.acconti) with ordinality x(a, n))
 where o.numero = 71 and o.anno = 2026
   and exists (select 1 from jsonb_array_elements(o.acconti) a where a ->> 'at' = '2026-12-21T10:46:40.818Z');

-- controllo: i due acconti senza ora
select o.numero || '/' || o.anno as ordine, o.cliente, a ->> 'data' as data_acconto, a ->> 'importo' as importo,
       coalesce(a ->> 'at', '(nessuna)') as ora_registrazione
from public.macchine_ordini o cross join lateral jsonb_array_elements(o.acconti) a
where o.numero = 71 and o.anno = 2026;

-- PARTE 2: acconti registrati piu' di 3 giorni dopo la loro data (possibile stesso problema)
select o.numero || '/' || o.anno as ordine, o.cliente, a ->> 'data' as data_acconto,
       (a ->> 'at')::timestamptz as ora_registrazione, a ->> 'importo' as importo, a ->> 'metodo' as metodo, a ->> 'operatore' as operatore
from public.macchine_ordini o cross join lateral jsonb_array_elements(coalesce(o.acconti, '[]'::jsonb)) a
where coalesce(a ->> 'at', '') <> '' and coalesce(a ->> 'data', '') <> ''
  and (a ->> 'at')::timestamptz::date > (a ->> 'data')::date + 3
order by (a ->> 'at')::timestamptz desc;
