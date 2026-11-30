-- ========================================
-- AGRIDESK v8.5.5 - Listini Fornitori: prezzo minimo
-- Con il calcolo "netto + ricarico", se un prezzo cliente sotto 10 euro viene piu' basso del listino del fornitore
-- (IVA inclusa) l'app usa listino IVA incl. x minimo_molt. 0 = regola spenta. Default 2 per tutti.
-- Si puo' eseguire piu' volte.
-- ========================================
alter table public.lf_listini
    add column if not exists minimo_molt numeric(5,2) not null default 2;

do $$
begin
    if not exists (select 1 from pg_constraint where conname = 'lf_listini_minimo_molt_check') then
        alter table public.lf_listini
            add constraint lf_listini_minimo_molt_check check (minimo_molt = 0 or (minimo_molt >= 1 and minimo_molt <= 20));
    end if;
end $$;

notify pgrst, 'reload schema';

-- controllo
select id, nome, ricarico, prezzo_cliente, minimo_molt from public.lf_listini order by nome;
