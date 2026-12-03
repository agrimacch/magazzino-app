// ============================================================
// ORDINI RICAMBI (dic 2026) - ordini ai fornitori per Inventario Consumabili
// e Inventario Ricambi Stock. Si costruisce a fasi:
//   FASE 1a: campi nuovi negli articoli (fornitore, riordino, confezione;
//            nei ricambi anche soglia e prezzi). Script: supabase/ordini-ricambi-1-campi.sql
// Prezzi: acquisto = NETTO IVA ESCLUSA; vendita/listino = IVA INCLUSA (come i consumabili).
// ============================================================

// Valore di un campo numerico: numero, oppure null se vuoto
function orNum(id, decimali) {
    const el = document.getElementById(id);
    if (!el) return null;
    const v = String(el.value || '').trim().replace(',', '.');
    if (v === '') return null;
    const n = decimali ? parseFloat(v) : parseInt(v, 10);
    return isNaN(n) ? null : n;
}

// Valore di un campo di testo in MAIUSCOLO, oppure null se vuoto
function orTesto(id) {
    const el = document.getElementById(id);
    if (!el) return null;
    const v = String(el.value || '').trim().toUpperCase();
    return v || null;
}

// Scrive un valore in un campo (vuoto se null)
function orScrivi(id, valore) {
    const el = document.getElementById(id);
    if (el) el.value = (valore === null || valore === undefined) ? '' : valore;
}

// Suggerimenti del campo Fornitore: tutti i fornitori gia' usati nei due magazzini
function orAggiornaListaFornitori() {
    const lista = document.getElementById('or-lista-fornitori');
    if (!lista) return;
    const insieme = new Set();
    try { (typeof allArticles !== 'undefined' ? allArticles : []).forEach(a => { if (a.fornitore) insieme.add(a.fornitore); }); } catch (e) { /* niente */ }
    try { (typeof allRicambi !== 'undefined' ? allRicambi : []).forEach(r => { if (r.fornitore) insieme.add(r.fornitore); }); } catch (e) { /* niente */ }
    lista.innerHTML = '';
    Array.from(insieme).sort((a, b) => a.localeCompare(b, 'it')).forEach(f => {
        const o = document.createElement('option');
        o.value = f;
        lista.appendChild(o);
    });
}

// I suggerimenti si aggiornano quando si entra in un campo Fornitore
document.addEventListener('focusin', function (e) {
    if (e.target && e.target.getAttribute && e.target.getAttribute('list') === 'or-lista-fornitori') orAggiornaListaFornitori();
});
