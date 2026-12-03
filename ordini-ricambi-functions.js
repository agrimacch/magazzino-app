// ============================================================
// ORDINI RICAMBI (dic 2026) - ordini ai fornitori per "Consumabili e Ricambi"
// (tabella articoli) e "Scorte" (tabella ricambi_stock). Si costruisce a fasi:
//   FASE 1a: campi nuovi negli articoli (fornitore, riordino, confezione;
//            nelle scorte anche soglia e prezzi). Script: supabase/ordini-ricambi-1-campi.sql
//   FASE 1b: - ALLINEAMENTO: lo stesso codice articolo nei due posti ha gli stessi
//              dati (descrizione, marca, fornitore, codice a barre, prezzi, confezione).
//              Soglia, riordino, note e giacenza restano di ogni posto.
//            - Sezione "Ordini Ricambi" (dentro Magazzino) con l'EXCEL PER FORNITORE:
//              si scarica, si corregge, si ricarica con anteprima e si salva.
//   FASE 2:  il LIBRO ORDINI (ordini-ricambi-libro.js, script supabase/ordini-ricambi-2-ordini.sql).
// Prezzi: acquisto = NETTO IVA ESCLUSA; vendita/listino = IVA INCLUSA.
// ============================================================

// Chi vede la sezione Ordini Ricambi (anche il caricamento dell'Excel)
const OR_RUOLI = ['admin', 'operatore'];

function orPuoVedere() {
    return typeof currentUserRole !== 'undefined' && OR_RUOLI.includes(currentUserRole);
}

// ------------------------------------------------------------
// Piccoli aiuti per i moduli
// ------------------------------------------------------------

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

function orEsc(s) {
    return String(s === null || s === undefined ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function orCodice(c) {
    return String(c === null || c === undefined ? '' : c).trim().toUpperCase();
}

function orArticoli() { try { return typeof allArticles !== 'undefined' ? (allArticles || []) : []; } catch (e) { return []; } }
function orScorte() { try { return typeof allRicambi !== 'undefined' ? (allRicambi || []) : []; } catch (e) { return []; } }

// Tutti i fornitori gia' usati nei due magazzini (in ordine alfabetico)
function orFornitori() {
    const insieme = new Set();
    orArticoli().forEach(a => { if (a.fornitore) insieme.add(a.fornitore); });
    orScorte().forEach(r => { if (r.fornitore) insieme.add(r.fornitore); });
    return Array.from(insieme).sort((a, b) => a.localeCompare(b, 'it'));
}

// Suggerimenti del campo Fornitore
function orAggiornaListaFornitori() {
    const lista = document.getElementById('or-lista-fornitori');
    if (!lista) return;
    lista.innerHTML = '';
    orFornitori().forEach(f => {
        const o = document.createElement('option');
        o.value = f;
        lista.appendChild(o);
    });
}

// I suggerimenti si aggiornano quando si entra in un campo Fornitore
document.addEventListener('focusin', function (e) {
    if (e.target && e.target.getAttribute && e.target.getAttribute('list') === 'or-lista-fornitori') orAggiornaListaFornitori();
});

// ============================================================
// ALLINEAMENTO TRA I DUE POSTI (stesso codice articolo)
// Dopo una modifica da app, i dati comuni vengono copiati sull'articolo
// con lo stesso codice nell'altro posto. I campi vuoti non cancellano niente.
// Ritorna quanti articoli sono stati aggiornati nell'altro posto.
// ============================================================
const OR_CAMPI_COMUNI = ['nome', 'marca_fornitore', 'fornitore', 'codice_barre',
    'prezzo_acquisto', 'iva_percentuale', 'prezzo_vendita', 'confezione'];

async function orAllinea(daTabella, codicePrima, codiceNuovo, valori) {
    const cercaCodice = orCodice(codicePrima) || orCodice(codiceNuovo);
    if (!cercaCodice || typeof supabaseClient === 'undefined') return 0;
    const altra = daTabella === 'articoli' ? 'ricambi_stock' : 'articoli';
    const campi = {};
    OR_CAMPI_COMUNI.forEach(k => {
        const v = valori ? valori[k] : undefined;
        if (v === null || v === undefined || v === '' || (typeof v === 'number' && isNaN(v))) return;
        campi[k] = v;
    });
    // se e' cambiato il codice, cambia anche nell'altro posto
    if (orCodice(codiceNuovo) && orCodice(codiceNuovo) !== cercaCodice) campi.codice_articolo = orCodice(codiceNuovo);
    if (!Object.keys(campi).length) return 0;
    try {
        const { data, error } = await supabaseClient.from(altra).update(campi).eq('codice_articolo', cercaCodice).select('id');
        if (error) { console.warn('Allineamento non riuscito:', error.message); return 0; }
        const n = (data || []).length;
        if (n) {
            if (altra === 'articoli' && typeof loadInventory === 'function') loadInventory();
            if (altra === 'ricambi_stock' && typeof loadRicambi === 'function') loadRicambi();
        }
        return n;
    } catch (e) {
        console.warn('Allineamento non riuscito:', e);
        return 0;
    }
}

// Testo da aggiungere al messaggio "modificato con successo"
function orTestoAllineati(n, altroPosto) {
    if (!n) return '';
    return '<br><small>Dati aggiornati anche in <strong>' + altroPosto + '</strong>.</small>';
}

// ============================================================
// SEZIONE ORDINI RICAMBI
// ============================================================
function openOrdiniRicambi() {
    orRiempiSceltaFornitori();
    // fase 2: scheda Libro ordini (predefinita) o Excel per fornitore
    if (typeof orTab === 'function') orTab(sessionStorage.getItem('orTab') || 'libro');
    const attese = [];
    if (!orArticoli().length && typeof loadInventory === 'function') attese.push(loadInventory());
    if (!orScorte().length && typeof loadRicambi === 'function') attese.push(loadRicambi());
    if (attese.length) Promise.all(attese).then(() => {
        orRiempiSceltaFornitori();
        if (typeof orLibroRender === 'function') orLibroRender();
    }).catch(() => {});
}

// Elenco a tendina per lo scarico
function orRiempiSceltaFornitori() {
    const sel = document.getElementById('or-xls-fornitore');
    if (!sel) return;
    const prima = sel.value;
    const gruppi = orRaggruppa();
    const conta = {};
    let senza = 0;
    gruppi.forEach(g => {
        const fs = new Set();
        g.a.concat(g.s).forEach(x => { if (x.fornitore) fs.add(x.fornitore); });
        if (!fs.size) senza++;
        fs.forEach(f => { conta[f] = (conta[f] || 0) + 1; });
    });
    let html = '<option value="">Scegli un fornitore...</option>';
    orFornitori().forEach(f => {
        html += '<option value="' + orEsc(f) + '">' + orEsc(f) + ' (' + (conta[f] || 0) + ')</option>';
    });
    html += '<option value="__senza__">Articoli senza fornitore, da assegnare (' + senza + ')</option>';
    html += '<option value="__tutti__">Tutti gli articoli (' + gruppi.size + ')</option>';
    html += '<option value="__vuoto__">File vuoto (fornitore nuovo)</option>';
    sel.innerHTML = html;
    if (prima && Array.from(sel.options).some(o => o.value === prima)) sel.value = prima;
}

// Raggruppa i due magazzini per codice: codice -> { a: [articoli], s: [scorte] }
function orRaggruppa() {
    const gruppi = new Map();
    const prendi = cod => {
        if (!gruppi.has(cod)) gruppi.set(cod, { cod: cod, a: [], s: [] });
        return gruppi.get(cod);
    };
    orArticoli().forEach(x => { const c = orCodice(x.codice_articolo); if (c) prendi(c).a.push(x); });
    orScorte().forEach(x => { const c = orCodice(x.codice_articolo); if (c) prendi(c).s.push(x); });
    return gruppi;
}

// ------------------------------------------------------------
// Colonne del file (l'ordine e' quello del file scaricato)
// ------------------------------------------------------------
const OR_XLS_COLONNE = [
    { k: 'codice',          t: 'CODICE ARTICOLO',                               w: 18, testo: true },
    { k: 'nome',            t: 'DESCRIZIONE',                                   w: 42 },
    { k: 'marca_fornitore', t: 'MARCA',                                         w: 16 },
    { k: 'fornitore',       t: 'FORNITORE',                                     w: 18 },
    { k: 'codice_barre',    t: 'CODICE A BARRE',                                w: 18, testo: true },
    { k: 'prezzo_acquisto', t: 'PREZZO ACQUISTO NETTO \u20AC (IVA ESCLUSA)',     w: 20, euro: true },
    { k: 'iva_percentuale', t: 'IVA %',                                         w: 8 },
    { k: 'prezzo_vendita',  t: 'PREZZO VENDITA / LISTINO \u20AC (IVA INCLUSA)',  w: 20, euro: true },
    { k: 'confezione',      t: 'CONFEZIONE (SI ORDINA A MULTIPLI DI)',          w: 15 },
    { k: 'soglia',          t: 'SOGLIA',                                        w: 10 },
    { k: 'riordino',        t: 'RIORDINO',                                      w: 11 },
    { k: 'soglia_scorte',   t: 'SOGLIA SCORTE',                                 w: 11 },
    { k: 'riordino_scorte', t: 'RIORDINO SCORTE',                               w: 12 },
    { k: 'note',            t: 'NOTE',                                          w: 30 },
    { k: 'giacenza',        t: 'GIACENZA (SOLO LETTURA)',                       w: 14, sola: true },
    { k: 'giacenza_scorte', t: 'GIACENZA SCORTE (SOLO LETTURA)',                w: 16, sola: true }
];

// Nomi dei dati nell'anteprima
const OR_ETICHETTE = {
    nome: 'Descrizione', marca_fornitore: 'Marca', fornitore: 'Fornitore', codice_barre: 'Codice a barre',
    prezzo_acquisto: 'Prezzo acquisto', iva_percentuale: 'IVA', prezzo_vendita: 'Prezzo vendita',
    confezione: 'Confezione', soglia_minima: 'Soglia', riordino: 'Riordino', note: 'Note'
};

const OR_ISTRUZIONI = [
    'COME SI USA QUESTO FILE (AGRIDESK - Ordini Ricambi)',
    '',
    '1. Ogni riga \u00E8 un articolo. Il CODICE ARTICOLO \u00E8 obbligatorio: \u00E8 quello che fa riconoscere l\'articolo.',
    '2. Correggi o completa le colonne che ti servono, poi ricarica il file in AGRIDESK: Magazzino > Ordini Ricambi > Carica Excel compilato.',
    '3. Prima di salvare AGRIDESK mostra un\'anteprima: NUOVO, AGGIORNA, UGUALE o ERRORE per ogni riga. Si salva solo quando confermi.',
    '',
    'CELLA VUOTA = NON CAMBIA NIENTE. Il dato gi\u00E0 salvato in AGRIDESK resta com\'\u00E8 (una cella vuota non cancella).',
    '',
    'PREZZI',
    '- PREZZO ACQUISTO NETTO: IVA ESCLUSA (come in fattura del fornitore, gi\u00E0 scontato).',
    '- PREZZO VENDITA / LISTINO: IVA INCLUSA (il prezzo al cliente).',
    '- IVA %: scrivi 22, 10, 4... (se vuota resta quella salvata; per gli articoli nuovi vale 22).',
    '- Scrivi i numeri senza simbolo dell\'euro, con la virgola: 12,50',
    '',
    'DUE POSTI FISICI, UN SOLO CODICE',
    '- Lo stesso codice pu\u00F2 stare in Consumabili e Ricambi e nelle Scorte.',
    '- Descrizione, marca, fornitore, codice a barre, prezzi e confezione valgono per tutti e due i posti.',
    '- SOGLIA e RIORDINO valgono per Consumabili e Ricambi; SOGLIA SCORTE e RIORDINO SCORTE valgono per le Scorte.',
    '- NOTE vale per Consumabili e Ricambi.',
    '- SOGLIA = quanti pezzi tenere almeno. RIORDINO = quanti pezzi ordinare quando si scende sotto la soglia.',
    '- CONFEZIONE = il fornitore vende a multipli di (es. 5: si ordinano 5, 10, 15...).',
    '',
    'ARTICOLI NUOVI',
    '- Un codice che non esiste viene creato in Consumabili e Ricambi con giacenza 0. Serve almeno la DESCRIZIONE.',
    '- Viene creato anche nelle Scorte solo se compili SOGLIA SCORTE o RIORDINO SCORTE.',
    '',
    'GIACENZE',
    '- Le colonne GIACENZA sono solo da leggere: le quantit\u00E0 cambiano solo con carichi e scarichi, mai da questo file.',
    '',
    'Non cambiare i titoli delle colonne. Puoi togliere le colonne che non ti servono e aggiungere righe.'
];

// ------------------------------------------------------------
// SCARICA L'EXCEL
// ------------------------------------------------------------
function orRigheDaScaricare(scelta) {
    if (scelta === '__vuoto__') return [];
    const righe = [];
    orRaggruppa().forEach(g => {
        const tutti = g.a.concat(g.s);
        let dentro = false;
        if (scelta === '__tutti__') dentro = true;
        else if (scelta === '__senza__') dentro = tutti.every(x => !x.fornitore);
        else dentro = tutti.some(x => x.fornitore === scelta);
        if (!dentro) return;
        const a = g.a[0] || null;
        const s = g.s[0] || null;
        const b = a || s;
        const prendi = k => {
            const v = (a && a[k] !== null && a[k] !== undefined && a[k] !== '') ? a[k] : (s ? s[k] : null);
            return (v === undefined || v === '') ? null : v;
        };
        righe.push({
            codice: g.cod,
            nome: prendi('nome'),
            marca_fornitore: prendi('marca_fornitore'),
            fornitore: prendi('fornitore'),
            codice_barre: prendi('codice_barre'),
            prezzo_acquisto: prendi('prezzo_acquisto'),
            iva_percentuale: prendi('iva_percentuale'),
            prezzo_vendita: prendi('prezzo_vendita'),
            confezione: prendi('confezione'),
            soglia: a ? a.soglia_minima : null,
            riordino: a ? a.riordino : null,
            soglia_scorte: s ? s.soglia_minima : null,
            riordino_scorte: s ? s.riordino : null,
            note: a ? (a.note || null) : null,
            giacenza: g.a.length ? g.a.reduce((t, x) => t + (Number(x.quantita) || 0), 0) : null,
            giacenza_scorte: g.s.length ? g.s.reduce((t, x) => t + (Number(x.quantita) || 0), 0) : null,
            _ordine: ((b && b.marca_fornitore) || '') + ' ' + ((b && b.nome) || '')
        });
    });
    righe.sort((x, y) => x._ordine.localeCompare(y._ordine, 'it'));
    righe.forEach(r => { delete r._ordine; });
    return righe;
}

function orNomeFile(scelta) {
    const oggi = new Date();
    const d = oggi.getFullYear() + '-' + String(oggi.getMonth() + 1).padStart(2, '0') + '-' + String(oggi.getDate()).padStart(2, '0');
    let nome = 'ARTICOLI';
    if (scelta === '__senza__') nome += '_SENZA_FORNITORE';
    else if (scelta === '__tutti__') nome += '_TUTTI';
    else if (scelta === '__vuoto__') nome += '_NUOVO_FORNITORE';
    else nome += '_' + String(scelta).replace(/[^A-Z0-9]+/gi, '_').replace(/^_+|_+$/g, '');
    return nome + '_' + d + '.xlsx';
}

const OR_EXCELJS_URL = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';

function orCaricaExcelJS() {
    return new Promise((resolve, reject) => {
        if (window.ExcelJS) return resolve(window.ExcelJS);
        const script = document.createElement('script');
        script.src = OR_EXCELJS_URL;
        script.onload = () => window.ExcelJS ? resolve(window.ExcelJS) : reject(new Error('ExcelJS non disponibile'));
        script.onerror = () => reject(new Error('Impossibile caricare ExcelJS'));
        document.head.appendChild(script);
    });
}

async function orScaricaExcel() {
    const sel = document.getElementById('or-xls-fornitore');
    const scelta = sel ? sel.value : '';
    if (!scelta) {
        await showCustomAlert('Scegli prima un fornitore (oppure "Tutti gli articoli" o "File vuoto").', 'Excel fornitore', '&#9888;&#65039;');
        return;
    }
    const righe = orRigheDaScaricare(scelta);
    const fornitoreNuovo = (scelta.indexOf('__') === 0) ? null : scelta;
    const nome = orNomeFile(scelta);
    const btn = document.getElementById('or-xls-scarica');
    if (btn) btn.disabled = true;
    try {
        const ExcelJS = await orCaricaExcelJS();
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet('ARTICOLI', { views: [{ state: 'frozen', ySplit: 1 }] });
        ws.columns = OR_XLS_COLONNE.map(c => ({ header: c.t, key: c.k, width: c.w }));
        righe.forEach(r => ws.addRow(r));
        // per il file vuoto: righe gia' pronte con il fornitore scritto
        if (!righe.length && fornitoreNuovo) ws.addRow({ fornitore: fornitoreNuovo });
        const testa = ws.getRow(1);
        testa.height = 44;
        OR_XLS_COLONNE.forEach((c, i) => {
            const col = ws.getColumn(i + 1);
            if (c.testo) col.numFmt = '@';
            if (c.euro) col.numFmt = '#,##0.00';
            const cella = testa.getCell(i + 1);
            cella.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
            cella.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.sola ? 'FF6B7280' : 'FF2F5D2B' } };
            cella.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
            if (c.sola) {
                for (let r = 2; r <= Math.max(2, righe.length + 1); r++) {
                    const x = ws.getRow(r).getCell(i + 1);
                    x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } };
                    x.font = { color: { argb: 'FF4B5563' } };
                }
            }
        });
        ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: OR_XLS_COLONNE.length } };
        const wi = wb.addWorksheet('ISTRUZIONI');
        wi.getColumn(1).width = 120;
        OR_ISTRUZIONI.forEach((t, i) => {
            const riga = wi.addRow([t]);
            if (i === 0 || /^[A-Z][A-Z ,=\/]+$/.test(t)) riga.getCell(1).font = { bold: true, size: i === 0 ? 13 : 11 };
            riga.getCell(1).alignment = { wrapText: true, vertical: 'top' };
        });
        const buffer = await wb.xlsx.writeBuffer();
        const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = nome;
        document.body.appendChild(link);
        link.click();
        setTimeout(() => { URL.revokeObjectURL(link.href); link.remove(); }, 1500);
    } catch (e) {
        // senza ExcelJS: stesso file senza colori
        console.warn('Excel con colori non disponibile, scarico semplice:', e);
        try {
            const aoa = [OR_XLS_COLONNE.map(c => c.t)];
            righe.forEach(r => aoa.push(OR_XLS_COLONNE.map(c => (r[c.k] === null || r[c.k] === undefined) ? '' : r[c.k])));
            if (!righe.length && fornitoreNuovo) aoa.push(OR_XLS_COLONNE.map(c => c.k === 'fornitore' ? fornitoreNuovo : ''));
            const wb = XLSX.utils.book_new();
            const ws = XLSX.utils.aoa_to_sheet(aoa);
            ws['!cols'] = OR_XLS_COLONNE.map(c => ({ wch: c.w }));
            XLSX.utils.book_append_sheet(wb, ws, 'ARTICOLI');
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(OR_ISTRUZIONI.map(t => [t])), 'ISTRUZIONI');
            XLSX.writeFile(wb, nome);
        } catch (e2) {
            await showCustomAlert('Non sono riuscito a creare il file:<br>' + orEsc(e2.message || e2), 'Errore', '&#10060;');
        }
    } finally {
        if (btn) btn.disabled = false;
    }
}

// ------------------------------------------------------------
// CARICA L'EXCEL COMPILATO: lettura
// ------------------------------------------------------------
function orChiaveColonna(titolo) {
    const n = String(titolo || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!n) return null;
    if (n.indexOf('GIACENZA') === 0) return null;
    if (n.indexOf('CODICEABARRE') === 0 || n.indexOf('CODICEBARRE') === 0 || n === 'BARCODE' || n === 'EAN') return 'codice_barre';
    if (n.indexOf('CODICEARTICOLO') === 0 || n === 'CODICE') return 'codice';
    if (n.indexOf('DESCRIZIONE') === 0) return 'nome';
    if (n.indexOf('MARCA') === 0) return 'marca_fornitore';
    if (n.indexOf('FORNITORE') === 0) return 'fornitore';
    if (n.indexOf('PREZZOACQUISTO') === 0) return 'prezzo_acquisto';
    if (n.indexOf('PREZZOVENDITA') === 0 || n.indexOf('LISTINO') === 0) return 'prezzo_vendita';
    if (n.indexOf('IVA') === 0) return 'iva_percentuale';
    if (n.indexOf('CONFEZIONE') === 0) return 'confezione';
    if (n.indexOf('SOGLIASCORTE') === 0) return 'soglia_scorte';
    if (n.indexOf('RIORDINOSCORTE') === 0) return 'riordino_scorte';
    if (n.indexOf('SOGLIA') === 0) return 'soglia';
    if (n.indexOf('RIORDINO') === 0) return 'riordino';
    if (n.indexOf('NOTE') === 0) return 'note';
    return null;
}

function orVuoto(v) {
    return v === null || v === undefined || String(v).trim() === '';
}

// Testo di una cella (i numeri lunghi, es. codici a barre, senza virgole ne' esponenti)
function orCellaTesto(v) {
    if (orVuoto(v)) return undefined;
    if (typeof v === 'number') {
        if (Number.isInteger(v)) return v.toLocaleString('fullwide', { useGrouping: false });
        return String(v);
    }
    return String(v).trim().toUpperCase();
}

// Numero di una cella: { v } oppure { errore }
function orCellaNumero(v, tipo) {
    if (orVuoto(v)) return { v: undefined };
    let n;
    if (typeof v === 'number') n = v;
    else {
        let t = String(v).replace(/\u20AC|EUR|\s/gi, '').replace('%', '');
        if (t.indexOf(',') >= 0 && t.indexOf('.') >= 0) t = t.replace(/\./g, '').replace(',', '.');
        else t = t.replace(',', '.');
        n = Number(t);
    }
    if (isNaN(n)) return { errore: 'non \u00E8 un numero' };
    if (n < 0) return { errore: 'non pu\u00F2 essere negativo' };
    if (tipo === 'intero') {
        if (!Number.isInteger(n)) return { errore: 'deve essere un numero intero' };
        return { v: n };
    }
    if (tipo === 'iva') {
        if (n > 0 && n < 1) n = n * 100;          // 0,22 scritto come percentuale di Excel
        if (n > 100) return { errore: 'IVA non valida' };
    }
    return { v: Math.round(n * 100) / 100 };
}

const OR_TIPI_CAMPO = {
    codice: 'testo', nome: 'testo', marca_fornitore: 'testo', fornitore: 'testo', codice_barre: 'testo', note: 'testo',
    prezzo_acquisto: 'euro', prezzo_vendita: 'euro', iva_percentuale: 'iva',
    confezione: 'intero', soglia: 'intero', riordino: 'intero', soglia_scorte: 'intero', riordino_scorte: 'intero'
};

const OR_TITOLI_ERRORE = {
    prezzo_acquisto: 'PREZZO ACQUISTO', prezzo_vendita: 'PREZZO VENDITA', iva_percentuale: 'IVA %',
    confezione: 'CONFEZIONE', soglia: 'SOGLIA', riordino: 'RIORDINO', soglia_scorte: 'SOGLIA SCORTE', riordino_scorte: 'RIORDINO SCORTE'
};

let orImport = null;     // anteprima in corso: { nomeFile, righe: [...] }

function orScegliFile() {
    const f = document.getElementById('or-xls-file');
    if (f) { f.value = ''; f.click(); }
}

function orLeggiFile(input) {
    const file = input && input.files && input.files[0];
    if (!file) return;
    const lettore = new FileReader();
    lettore.onload = async function (ev) {
        try {
            const wb = XLSX.read(new Uint8Array(ev.target.result), { type: 'array' });
            const nomeFoglio = wb.SheetNames.find(n => n.toUpperCase() === 'ARTICOLI') || wb.SheetNames[0];
            const righe = XLSX.utils.sheet_to_json(wb.Sheets[nomeFoglio], { header: 1, raw: true, defval: null });
            // riga dei titoli: la prima (nelle prime 5) con il CODICE
            let iTesta = -1;
            for (let i = 0; i < Math.min(5, righe.length); i++) {
                if ((righe[i] || []).some(t => orChiaveColonna(t) === 'codice')) { iTesta = i; break; }
            }
            if (iTesta < 0) {
                await showCustomAlert('Nel file non trovo la colonna <strong>CODICE ARTICOLO</strong>.<br>Usa il file scaricato da qui, senza cambiare i titoli delle colonne.', 'Excel fornitore', '&#9888;&#65039;');
                return;
            }
            const colonne = (righe[iTesta] || []).map(orChiaveColonna);
            const dati = [];
            for (let i = iTesta + 1; i < righe.length; i++) {
                const r = righe[i] || [];
                const o = { _riga: i + 1 };
                let qualcosa = false;
                colonne.forEach((k, j) => {
                    if (!k) return;
                    o[k] = r[j];
                    if (!orVuoto(r[j])) qualcosa = true;
                });
                if (qualcosa) dati.push(o);
            }
            if (!dati.length) {
                await showCustomAlert('Il file non ha righe compilate.', 'Excel fornitore', '&#9888;&#65039;');
                return;
            }
            orImport = { nomeFile: file.name, righe: orAnalizza(dati) };
            orMostraAnteprima();
        } catch (e) {
            console.error(e);
            await showCustomAlert('Non riesco a leggere il file:<br>' + orEsc(e.message || e), 'Errore', '&#10060;');
        }
    };
    lettore.readAsArrayBuffer(file);
}

// ------------------------------------------------------------
// CARICA L'EXCEL COMPILATO: confronto con AGRIDESK
// ------------------------------------------------------------
function orUguale(prima, dopo) {
    if (typeof dopo === 'number') {
        if (prima === null || prima === undefined || prima === '') return false;
        return Math.abs(Number(prima) - dopo) < 0.005;
    }
    return orCodice(prima) === orCodice(dopo);
}

function orMostraValore(k, v) {
    if (v === null || v === undefined || v === '') return '(vuoto)';
    if (k === 'prezzo_acquisto' || k === 'prezzo_vendita') return Number(v).toFixed(2).replace('.', ',') + ' &euro;';
    if (k === 'iva_percentuale') return String(v).replace('.', ',') + '%';
    return orEsc(v);
}

// Differenze tra un articolo salvato e i valori nuovi
function orDifferenze(riga, nuovi) {
    const campi = {};
    const testi = [];
    Object.keys(nuovi).forEach(k => {
        const v = nuovi[k];
        if (v === undefined) return;
        if (orUguale(riga[k], v)) return;
        campi[k] = v;
        testi.push((OR_ETICHETTE[k] || k) + ': ' + orMostraValore(k, riga[k]) + ' &rarr; <strong>' + orMostraValore(k, v) + '</strong>');
    });
    return { campi: campi, testi: testi };
}

function orAnalizza(dati) {
    const gruppi = orRaggruppa();
    // codice a barre -> codice articolo (per non darne uno gia' usato da un altro articolo)
    const barre = new Map();
    orArticoli().concat(orScorte()).forEach(x => {
        const b = orCodice(x.codice_barre);
        if (b) barre.set(b, orCodice(x.codice_articolo));
    });
    const visti = new Map();
    const barreFile = new Map();
    const risultato = [];

    dati.forEach(d => {
        const p = { riga: d._riga, cod: '', nome: '', esito: 'UGUALE', dove: [], testi: [], errori: [], ops: [] };
        const v = {};
        Object.keys(OR_TIPI_CAMPO).forEach(k => {
            if (!(k in d)) return;
            const tipo = OR_TIPI_CAMPO[k];
            if (tipo === 'testo') { v[k] = orCellaTesto(d[k]); return; }
            const n = orCellaNumero(d[k], tipo === 'euro' ? 'euro' : tipo);
            if (n.errore) p.errori.push((OR_TITOLI_ERRORE[k] || k) + ': ' + n.errore);
            else v[k] = n.v;
        });
        p.cod = v.codice || '';
        const g = p.cod ? gruppi.get(p.cod) : null;
        p.nome = v.nome || (g && (g.a[0] || g.s[0]) ? (g.a[0] || g.s[0]).nome : '') || '';

        if (!p.cod) p.errori.push('manca il CODICE ARTICOLO');
        else if (visti.has(p.cod)) p.errori.push('codice ripetuto nel file (anche alla riga ' + visti.get(p.cod) + ')');
        if (p.cod && !visti.has(p.cod)) visti.set(p.cod, p.riga);
        if (v.codice_barre) {
            const di = barre.get(v.codice_barre);
            if (di && di !== p.cod) p.errori.push('il codice a barre ' + orEsc(v.codice_barre) + ' \u00E8 gi\u00E0 dell\'articolo ' + orEsc(di));
            const nelFile = barreFile.get(v.codice_barre);
            if (nelFile && nelFile !== p.cod) p.errori.push('codice a barre ripetuto nel file (articolo ' + orEsc(nelFile) + ')');
            barreFile.set(v.codice_barre, p.cod);
        }

        const comuni = {};
        ['nome', 'marca_fornitore', 'fornitore', 'codice_barre', 'prezzo_acquisto', 'iva_percentuale', 'prezzo_vendita', 'confezione']
            .forEach(k => { if (v[k] !== undefined) comuni[k] = v[k]; });
        const propriA = {};
        if (v.soglia !== undefined) propriA.soglia_minima = v.soglia;
        if (v.riordino !== undefined) propriA.riordino = v.riordino;
        if (v.note !== undefined) propriA.note = v.note;
        const propriS = {};
        if (v.soglia_scorte !== undefined) propriS.soglia_minima = v.soglia_scorte;
        if (v.riordino_scorte !== undefined) propriS.riordino = v.riordino_scorte;

        const aRighe = g ? g.a : [];
        const sRighe = g ? g.s : [];
        const nuovoInA = !aRighe.length && (!sRighe.length || propriA.soglia_minima !== undefined || propriA.riordino !== undefined);
        const nuovoInS = !sRighe.length && (propriS.soglia_minima !== undefined || propriS.riordino !== undefined);
        const base = aRighe[0] || sRighe[0] || {};
        if ((nuovoInA || nuovoInS) && !aRighe.length && !sRighe.length && !comuni.nome) {
            p.errori.push('articolo nuovo: serve la DESCRIZIONE');
        }

        if (p.errori.length) {
            p.esito = 'ERRORE';
            risultato.push(p);
            return;
        }

        // Consumabili e Ricambi
        aRighe.forEach(x => {
            const diff = orDifferenze(x, Object.assign({}, comuni, propriA));
            if (Object.keys(diff.campi).length) {
                p.ops.push({ tipo: 'modifica', tab: 'articoli', id: x.id, campi: diff.campi });
                if (p.dove.indexOf('Consumabili e Ricambi') < 0) p.dove.push('Consumabili e Ricambi');
                diff.testi.forEach(t => { if (p.testi.indexOf(t) < 0) p.testi.push(t); });
            }
        });
        if (nuovoInA) {
            const nuovo = {
                codice_articolo: p.cod,
                nome: comuni.nome || base.nome,
                marca_fornitore: comuni.marca_fornitore !== undefined ? comuni.marca_fornitore : (base.marca_fornitore || null),
                fornitore: comuni.fornitore !== undefined ? comuni.fornitore : (base.fornitore || null),
                codice_barre: comuni.codice_barre !== undefined ? comuni.codice_barre : (base.codice_barre || null),
                prezzo_acquisto: comuni.prezzo_acquisto !== undefined ? comuni.prezzo_acquisto : (base.prezzo_acquisto ?? null),
                iva_percentuale: comuni.iva_percentuale !== undefined ? comuni.iva_percentuale : (base.iva_percentuale ?? 22),
                prezzo_vendita: comuni.prezzo_vendita !== undefined ? comuni.prezzo_vendita : (base.prezzo_vendita ?? null),
                confezione: comuni.confezione !== undefined ? comuni.confezione : (base.confezione ?? null),
                quantita: 0,
                soglia_minima: propriA.soglia_minima !== undefined ? propriA.soglia_minima : 1,
                riordino: propriA.riordino !== undefined ? propriA.riordino : null,
                note: propriA.note !== undefined ? propriA.note : null
            };
            p.ops.push({ tipo: 'nuovo', tab: 'articoli', campi: nuovo });
            if (p.dove.indexOf('Consumabili e Ricambi') < 0) p.dove.push('Consumabili e Ricambi');
            p.testi.unshift('<strong>Nuovo in Consumabili e Ricambi</strong>, giacenza 0');
        }

        // Scorte
        sRighe.forEach(x => {
            const diff = orDifferenze(x, Object.assign({}, comuni, propriS));
            if (Object.keys(diff.campi).length) {
                p.ops.push({ tipo: 'modifica', tab: 'ricambi_stock', id: x.id, campi: diff.campi });
                if (p.dove.indexOf('Scorte') < 0) p.dove.push('Scorte');
                diff.testi.forEach(t => {
                    const testo = t.replace(/^(Soglia|Riordino):/, '$1 scorte:');
                    if (p.testi.indexOf(testo) < 0) p.testi.push(testo);
                });
            }
        });
        if (nuovoInS) {
            const nuovo = {
                codice_articolo: p.cod,
                nome: comuni.nome || base.nome,
                marca_fornitore: comuni.marca_fornitore !== undefined ? comuni.marca_fornitore : (base.marca_fornitore || null),
                fornitore: comuni.fornitore !== undefined ? comuni.fornitore : (base.fornitore || null),
                codice_barre: comuni.codice_barre !== undefined ? comuni.codice_barre : (base.codice_barre || null),
                prezzo_acquisto: comuni.prezzo_acquisto !== undefined ? comuni.prezzo_acquisto : (base.prezzo_acquisto ?? null),
                iva_percentuale: comuni.iva_percentuale !== undefined ? comuni.iva_percentuale : (base.iva_percentuale ?? 22),
                prezzo_vendita: comuni.prezzo_vendita !== undefined ? comuni.prezzo_vendita : (base.prezzo_vendita ?? null),
                confezione: comuni.confezione !== undefined ? comuni.confezione : (base.confezione ?? null),
                quantita: 0,
                soglia_minima: propriS.soglia_minima !== undefined ? propriS.soglia_minima : 1,
                riordino: propriS.riordino !== undefined ? propriS.riordino : null
            };
            p.ops.push({ tipo: 'nuovo', tab: 'ricambi_stock', campi: nuovo });
            if (p.dove.indexOf('Scorte') < 0) p.dove.push('Scorte');
            p.testi.push('<strong>Nuovo nelle Scorte</strong>, giacenza 0');
        }

        if (!aRighe.length && !sRighe.length && p.ops.length) p.esito = 'NUOVO';
        else if (p.ops.length) p.esito = 'AGGIORNA';
        else p.esito = 'UGUALE';
        risultato.push(p);
    });
    return risultato;
}

// ------------------------------------------------------------
// ANTEPRIMA
// ------------------------------------------------------------
function orMostraAnteprima() {
    const box = document.getElementById('or-xls-anteprima');
    if (!box || !orImport) return;
    const righe = orImport.righe;
    const conta = { NUOVO: 0, AGGIORNA: 0, UGUALE: 0, ERRORE: 0 };
    righe.forEach(r => { conta[r.esito]++; });
    const vediUguali = !!(document.getElementById('or-xls-uguali') || {}).checked;
    const daFare = conta.NUOVO + conta.AGGIORNA;

    let html = '<div class="or-xls-testa">'
        + '<div class="or-xls-file"><strong>' + orEsc(orImport.nomeFile) + '</strong><span>' + righe.length + ' righe lette</span></div>'
        + '<button type="button" class="or-xls-chiudi" onclick="orAnnullaImport()" aria-label="Annulla" title="Annulla">&#10006;</button>'
        + '</div>'
        + '<div class="or-xls-conti">'
        + '<span class="or-esito or-esito-nuovo">Nuovi: ' + conta.NUOVO + '</span>'
        + '<span class="or-esito or-esito-aggiorna">Da aggiornare: ' + conta.AGGIORNA + '</span>'
        + '<span class="or-esito or-esito-uguale">Uguali: ' + conta.UGUALE + '</span>'
        + '<span class="or-esito or-esito-errore">Errori: ' + conta.ERRORE + '</span>'
        + '</div>';
    if (conta.ERRORE) {
        html += '<p class="or-xls-avviso">Le righe con <strong>ERRORE</strong> non vengono salvate: correggile nel file e ricaricalo, oppure salva intanto le altre.</p>';
    }
    html += '<label class="or-xls-check"><input type="checkbox" id="or-xls-uguali" onchange="orMostraAnteprima()"' + (vediUguali ? ' checked' : '') + '> Mostra anche le righe uguali</label>';

    const elenco = righe.filter(r => vediUguali || r.esito !== 'UGUALE');
    if (elenco.length) {
        html += '<div class="or-xls-tabella-box"><table class="or-xls-tabella"><thead><tr>'
            + '<th>Riga</th><th>Esito</th><th>Codice</th><th>Descrizione</th><th>Cosa cambia</th></tr></thead><tbody>';
        elenco.forEach(r => {
            const cls = { NUOVO: 'nuovo', AGGIORNA: 'aggiorna', UGUALE: 'uguale', ERRORE: 'errore' }[r.esito];
            let dettaglio = '';
            if (r.errori.length) dettaglio = '<span class="or-xls-errore">' + r.errori.join('<br>') + '</span>';
            else if (r.esito === 'UGUALE') dettaglio = '<span class="or-xls-grigio">nessuna modifica</span>';
            else {
                if (r.dove.length) dettaglio += '<div class="or-xls-dove">' + r.dove.map(orEsc).join(' &middot; ') + '</div>';
                dettaglio += r.testi.map(t => '<div>' + t + '</div>').join('');
            }
            html += '<tr class="or-riga-' + cls + '"><td class="or-xls-n">' + r.riga + '</td>'
                + '<td class="or-xls-es"><span class="or-esito or-esito-' + cls + '">' + r.esito + '</span></td>'
                + '<td class="or-xls-cod">' + orEsc(r.cod) + '</td>'
                + '<td class="or-xls-nome">' + orEsc(r.nome) + '</td>'
                + '<td class="or-xls-det">' + dettaglio + '</td></tr>';
        });
        html += '</tbody></table></div>';
    } else {
        html += '<p class="or-xls-grigio">Nessuna differenza: il file \u00E8 uguale a quello che c\'\u00E8 gi\u00E0 in AGRIDESK.</p>';
    }

    html += '<div class="or-xls-azioni">'
        + '<button type="button" class="btn-secondary" onclick="orAnnullaImport()">Annulla</button>'
        + '<button type="button" class="btn-primary" id="or-xls-salva" onclick="orSalvaImport()"' + (daFare ? '' : ' disabled') + '>'
        + 'Salva ' + daFare + (daFare === 1 ? ' articolo' : ' articoli') + '</button>'
        + '</div>';
    box.innerHTML = html;
    box.hidden = false;
}

function orAnnullaImport() {
    orImport = null;
    const box = document.getElementById('or-xls-anteprima');
    if (box) { box.innerHTML = ''; box.hidden = true; }
    const f = document.getElementById('or-xls-file');
    if (f) f.value = '';
}

// ------------------------------------------------------------
// SALVATAGGIO
// ------------------------------------------------------------
async function orSalvaImport() {
    if (!orImport) return;
    const righe = orImport.righe.filter(r => r.esito === 'NUOVO' || r.esito === 'AGGIORNA');
    if (!righe.length) return;
    const btn = document.getElementById('or-xls-salva');
    const totale = righe.length;
    let fatti = 0;
    const errori = [];
    if (btn) btn.disabled = true;

    for (const r of righe) {
        let ok = true;
        for (const op of r.ops) {
            let risposta;
            if (op.tipo === 'modifica') risposta = await supabaseClient.from(op.tab).update(op.campi).eq('id', op.id);
            else risposta = await supabaseClient.from(op.tab).insert([op.campi]);
            if (risposta.error) {
                ok = false;
                errori.push('Riga ' + r.riga + ' (' + orEsc(r.cod) + '): ' + orEsc(risposta.error.message));
                break;
            }
        }
        if (ok) fatti++;
        if (btn) btn.textContent = 'Salvataggio... ' + (fatti + errori.length) + ' / ' + totale;
    }

    if (typeof loadInventory === 'function') await loadInventory();
    if (typeof loadRicambi === 'function') await loadRicambi();
    orAnnullaImport();
    orRiempiSceltaFornitori();

    let msg = '<strong>' + fatti + '</strong> ' + (fatti === 1 ? 'articolo salvato' : 'articoli salvati') + '.';
    if (errori.length) msg += '<br><br>Non salvati:<br><small>' + errori.join('<br>') + '</small>';
    await showCustomAlert(msg, errori.length ? 'Salvato in parte' : 'Excel caricato', errori.length ? '&#9888;&#65039;' : '&#10004;');
}

// ------------------------------------------------------------
// INFORMATIVA (pulsante "i")
// ------------------------------------------------------------
function orApriInfo() {
    const m = document.getElementById('or-info-modal');
    if (m) m.classList.remove('hidden');
}

function orChiudiInfo() {
    const m = document.getElementById('or-info-modal');
    if (m) m.classList.add('hidden');
}

window.openOrdiniRicambi = openOrdiniRicambi;
window.orScaricaExcel = orScaricaExcel;
window.orScegliFile = orScegliFile;
window.orLeggiFile = orLeggiFile;
window.orMostraAnteprima = orMostraAnteprima;
window.orAnnullaImport = orAnnullaImport;
window.orSalvaImport = orSalvaImport;
window.orApriInfo = orApriInfo;
window.orChiudiInfo = orChiudiInfo;
