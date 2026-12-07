// ========================================
// LISTINO VENDITE - FUNZIONI DEDICATE
// ----------------------------------------
// - Vista listino raggruppata per attrezzo (ordine alfabetico)
// - Filtri: ricerca libera, attrezzo, marchio, alimentazione, tipologia
// - PC: tutte le colonne, netti oscurati di default (occhio nell'intestazione)
// - Mobile: colonne ridotte + pulsante "i" con netto 1 e note 1
// - Import Excel con anteprima delle modifiche e conferma
// - Scalamento automatico netti: netto 1 -> netto 2 -> netto 3
// - Storico completo dei netti (tabella listino_storico_netti)
// - Articoli rimossi dal file -> "Articoli cancellati"
// - Download del listino aggiornato in Excel
// - Notifiche delle modifiche: campanella in app (tempo reale) + Telegram
// - Codice a barre per modello (colonna CODICE A BARRE, facoltativa e senza doppioni):
//   non si vede nella tabella, serve per la ricerca e per il carico macchine col lettore
// Tabelle Supabase: listino_articoli, listino_storico_netti (solo admin)
// ========================================

let listinoArticoli = [];          // tutti gli articoli (attivi + cancellati)
let listinoCaricato = false;
let listinoNettiVisibili = false;  // di default i netti sono nascosti
let listinoImportPlan = null;      // piano di import in attesa di conferma
let listinoImportFileName = '';
let listinoSearchTimeout = null;

// Intestazioni del file Excel -> colonne della tabella Supabase
const LISTINO_COLONNE_EXCEL = {
    'ATTREZZO': 'attrezzo',
    'MARCHIO': 'marchio',
    'ALIMENTAZIONE': 'alimentazione',
    'TIPOLOGIA ALIM': 'tipologia_alimentazione',
    'TIPOLOGIA ALIMENTAZIONE': 'tipologia_alimentazione',
    'MODELLO': 'modello',
    'NOTE': 'note',
    'NETTO 1': 'netto_1',
    'NOTE 1': 'note_1',
    'NETTO 2': 'netto_2',
    'NOTE 2': 'note_2',
    'NETTO 3': 'netto_3',
    'NOTE 3': 'note_3',
    'VENDITA PROMO': 'vendita_promo',
    'SCADENZA PROMO': 'scadenza_promo',
    'VENDITA IN SCATOLA': 'vendita_scatola',
    'VENDITA NO PROMO': 'vendita_no_promo',
    'LISTINO': 'listino',
    'CODICE A BARRE': 'codice_barre',
    'CODICE BARRE': 'codice_barre',
    'CODICE A BARRA': 'codice_barre',
    'BARCODE': 'codice_barre',
    'BAR CODE': 'codice_barre',
    'COD BARRE': 'codice_barre',
    'COD A BARRE': 'codice_barre',
    'CODICE EAN': 'codice_barre',
    'EAN': 'codice_barre',
    'EAN13': 'codice_barre',
    'EAN 13': 'codice_barre',
    'CODICE ARTICOLO': 'codice_articolo',
    'COD ARTICOLO': 'codice_articolo',
    'CODICE ART': 'codice_articolo',
    'COD ART': 'codice_articolo',
    'CODICE FORNITORE': 'codice_articolo',
    'COD FORNITORE': 'codice_articolo'
};

// Ordine e intestazioni usati anche per il download Excel
const LISTINO_CAMPI = [
    { campo: 'attrezzo', titolo: 'ATTREZZO' },
    { campo: 'marchio', titolo: 'MARCHIO' },
    { campo: 'alimentazione', titolo: 'ALIMENTAZIONE' },
    { campo: 'tipologia_alimentazione', titolo: 'TIPOLOGIA ALIM.' },
    { campo: 'modello', titolo: 'MODELLO' },
    { campo: 'note', titolo: 'NOTE' },
    { campo: 'netto_1', titolo: 'NETTO 1' },
    { campo: 'note_1', titolo: 'NOTE 1' },
    { campo: 'netto_2', titolo: 'NETTO 2' },
    { campo: 'note_2', titolo: 'NOTE 2' },
    { campo: 'netto_3', titolo: 'NETTO 3' },
    { campo: 'note_3', titolo: 'NOTE 3' },
    { campo: 'vendita_promo', titolo: 'VENDITA PROMO' },
    { campo: 'scadenza_promo', titolo: 'SCADENZA PROMO' },
    { campo: 'vendita_scatola', titolo: 'VENDITA IN SCATOLA' },
    { campo: 'vendita_no_promo', titolo: 'VENDITA NO PROMO' },
    { campo: 'listino', titolo: 'LISTINO' },
    { campo: 'codice_barre', titolo: 'CODICE A BARRE' },
    { campo: 'codice_articolo', titolo: 'CODICE ARTICOLO' }
];

// Colonne che possono mancare nel file (i file vecchi non le hanno)
const LISTINO_CAMPI_FACOLTATIVI = ['codice_barre', 'codice_articolo'];

const LISTINO_CAMPI_NUMERICI = ['netto_1', 'netto_2', 'netto_3', 'listino'];
const LISTINO_CAMPI_VENDITA_TESTO = ['vendita_promo', 'vendita_scatola', 'vendita_no_promo'];
const LISTINO_CAMPI_FILE = ['attrezzo', 'marchio', 'alimentazione', 'tipologia_alimentazione',
    'modello', 'note', 'vendita_promo', 'scadenza_promo', 'vendita_scatola', 'vendita_no_promo', 'listino'];
const LISTINO_CAMPI_NETTI = ['netto_1', 'note_1', 'netto_2', 'note_2', 'netto_3', 'note_3'];

// ========================================
// UTILITA'
// ========================================
function listinoEsc(valore) {
    if (valore === null || valore === undefined) return '';
    return String(valore)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function listinoPulisciTesto(valore) {
    if (valore === null || valore === undefined) return null;
    const s = String(valore).replace(/\s+/g, ' ').trim().toUpperCase();
    return s === '' ? null : s;
}

// Codice a barre: senza spazi, maiuscolo. Vuoto -> null
// L'apostrofo diventa trattino: un lettore impostato con la tastiera americana su un
// computer con la tastiera italiana scrive ' al posto di - (es. 800293'01 = 800293-01)
function listinoPulisciCodiceBarre(valore) {
    if (valore === null || valore === undefined) return null;
    const s = String(valore).replace(/\s+/g, '').replace(/['\u2019\u2018`]/g, '-').toUpperCase();
    return s === '' ? null : s;
}

// Testo del codice a barre per la ricerca: con il trattino e con l'apostrofo,
// cosi' lo trova qualunque sia l'impostazione del lettore
function listinoCodiceBarrePerRicerca(valore) {
    const c = listinoPulisciCodiceBarre(valore);
    if (!c) return '';
    return c.indexOf('-') !== -1 ? c + ' ' + c.replace(/-/g, "'") : c;
}

// Due codici a barre sono lo stesso codice? (anche se uno e' salvato con l'apostrofo)
function listinoStessoCodiceBarre(a, b) {
    const x = listinoPulisciCodiceBarre(a);
    const y = listinoPulisciCodiceBarre(b);
    if (x === null || y === null) return false;
    if (x === y) return true;
    // Codici numerici lunghi (EAN-13 / UPC-A da 12 cifre): uguali anche con gli zeri davanti.
    // Alcuni lettori trasformano l'UPC-A 886661774678 in EAN-13 0886661774678.
    if (/^\d{11,14}$/.test(x) && /^\d{11,14}$/.test(y)) return x.replace(/^0+/, '') === y.replace(/^0+/, '');
    return false;
}

// Codice a barre letto da una cella Excel: se e' un numero (es. EAN 8012345678901)
// uso il testo mostrato in Excel (tiene gli eventuali zeri davanti), mai la notazione 8,01E+12
function listinoCodiceBarreDaCella(cell) {
    if (!cell) return null;
    if (cell.t === 'n') {
        if (cell.w && /^\d+$/.test(String(cell.w).trim())) return String(cell.w).trim();
        return String(Math.round(cell.v));
    }
    return listinoPulisciCodiceBarre(cell.v);
}

// La colonna codice_articolo c'e' su Supabase? (script supabase/listino-codice-articolo.sql)
// Finche' non c'e' il campo non viene mandato, cosi' import e salvataggi funzionano come prima.
function listinoHaCodiceArticolo() {
    return listinoArticoli.length === 0 || listinoArticoli.some(a => Object.prototype.hasOwnProperty.call(a, 'codice_articolo'));
}

function listinoTogliCodiceArticoloSeManca(riga) {
    if (!listinoHaCodiceArticolo()) delete riga.codice_articolo;
    return riga;
}

// Codice articolo del fornitore dal file Excel: sempre testo (11371200650 resta cosi', non 1,14E+10)
function listinoCodiceArticoloDaCella(cell) {
    if (!cell) return null;
    if (cell.t === 'n') {
        if (cell.w && /^[\d\s.\-\/]+$/.test(String(cell.w).trim()) && !/E\+/i.test(cell.w)) return listinoPulisciTesto(cell.w);
        return String(Math.round(cell.v));
    }
    return listinoPulisciTesto(cell.v);
}

// Articolo (attivo o cancellato) che ha questo codice a barre
function listinoArticoloDaCodiceBarre(codice, articoli) {
    const c = listinoPulisciCodiceBarre(codice);
    if (!c) return null;
    return (articoli || listinoArticoli).find(a => listinoStessoCodiceBarre(a.codice_barre, c)) || null;
}

function listinoArrotonda(n) {
    return Math.round(Number(n) * 100) / 100;
}

// Converte un testo in numero (gestisce "1.234,50", "1234,5", "€ 359", ecc.)
// Ritorna null se vuoto, NaN se non e' un numero
function listinoParseNumero(valore) {
    if (valore === null || valore === undefined) return null;
    if (typeof valore === 'number') return isFinite(valore) ? listinoArrotonda(valore) : NaN;
    let s = String(valore).replace(/€/g, '').replace(/\s+/g, '').trim();
    if (s === '') return null;
    if (s.indexOf('.') !== -1 && s.indexOf(',') !== -1) {
        s = s.replace(/\./g, '').replace(',', '.');
    } else if (s.indexOf(',') !== -1) {
        s = s.replace(',', '.');
    } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
        s = s.replace(/\./g, '');
    }
    if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
    return listinoArrotonda(parseFloat(s));
}

function listinoStessoNumero(a, b) {
    const aVuoto = a === null || a === undefined || a === '';
    const bVuoto = b === null || b === undefined || b === '';
    if (aVuoto || bVuoto) return aVuoto && bVuoto;
    return Math.abs(Number(a) - Number(b)) < 0.005;
}

function listinoStessoTesto(a, b) {
    const x = (a === null || a === undefined) ? '' : String(a);
    const y = (b === null || b === undefined) ? '' : String(b);
    return x === y;
}

function listinoFormatEuro(n) {
    if (n === null || n === undefined || n === '') return '-';
    const num = Number(n);
    if (!isFinite(num)) return listinoEsc(n);
    return '&#8364;&nbsp;' + num.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Le colonne vendita sono testo: se contengono solo un numero lo mostro come prezzo
function listinoFormatVendita(valore) {
    if (valore === null || valore === undefined || valore === '') return '-';
    const s = String(valore).trim();
    if (/^-?\d+(\.\d+)?$/.test(s)) return listinoFormatEuro(parseFloat(s));
    return listinoEsc(s);
}

function listinoVal(valore) {
    return (valore === null || valore === undefined || valore === '') ? '-' : listinoEsc(valore);
}

// Promo scaduta: cerca nel testo di SCADENZA PROMO una data (es. "VOLANTINO FINO 30/11/26",
// "FINO AL 15.02.2027") e la confronta con oggi. Se ci sono piu' date vale l'ultima.
// Senza data (es. "VERIFICA VOL. E CONTR.") la promo non risulta mai scaduta.
function listinoDataScadenza(testo) {
    if (!testo) return null;
    // Anno: prima le 4 cifre, poi le 2 (con l'ordine al contrario "30/11/2026" veniva letto come 2020)
    const trovate = String(testo).match(/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})\b/g);
    if (!trovate) return null;
    const m = trovate[trovate.length - 1].match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})$/);
    if (!m) return null;
    const giorno = parseInt(m[1], 10);
    const mese = parseInt(m[2], 10);
    let anno = parseInt(m[3], 10);
    if (anno < 100) anno += 2000;
    if (mese < 1 || mese > 12 || giorno < 1 || giorno > 31) return null;
    const d = new Date(anno, mese - 1, giorno, 23, 59, 59);
    if (d.getMonth() !== mese - 1) return null; // data impossibile (es. 31/02)
    return d;
}

function listinoPromoScaduta(testo) {
    const d = listinoDataScadenza(testo);
    return d !== null && d < new Date();
}

function listinoChiave(marchio, modello, note) {
    return [marchio || '', modello || '', note || ''].join('|');
}

function listinoNormalizzaIntestazione(h) {
    return String(h === null || h === undefined ? '' : h)
        .toUpperCase()
        .replace(/\./g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function listinoConfronta(a, b) {
    return String(a || '').localeCompare(String(b || ''), 'it', { numeric: true });
}

function listinoOrdina(articoli) {
    return articoli.slice().sort((a, b) =>
        listinoConfronta(a.attrezzo || 'ZZZ', b.attrezzo || 'ZZZ') ||
        listinoConfronta(a.marchio, b.marchio) ||
        listinoConfronta(a.modello, b.modello) ||
        listinoConfronta(a.note, b.note)
    );
}

// ========================================
// CARICAMENTO DATI DA SUPABASE
// ========================================
async function listinoFetchAll(tabella) {
    // Supabase restituisce al massimo 1000 righe per volta: leggo a blocchi
    let tutti = [];
    let da = 0;
    const blocco = 1000;
    while (true) {
        const { data, error } = await supabaseClient
            .from(tabella)
            .select('*')
            .order('id', { ascending: true })
            .range(da, da + blocco - 1);
        if (error) throw error;
        tutti = tutti.concat(data || []);
        if (!data || data.length < blocco) break;
        da += blocco;
    }
    return tutti;
}

// v8.8.2: rilegge gli articoli del listino (senza ridisegnare il listino) quando si apre una sezione che li usa
// (Inventario Macchine, Ordini Fornitore, Ordini, Carico a raffica): prima si teneva la copia del primo
// caricamento e un articolo rinominato o modificato (da un altro PC, da un collega) compariva col nome vecchio.
async function listinoArticoliAggiorna() {
    if (!listinoCaricato) { await loadListino(); return; }
    try {
        listinoArticoli = await listinoFetchAll('listino_articoli');
    } catch (error) {
        console.warn('Articoli del listino non riletti (resta la copia di prima):', error.message || error);
    }
}

// Sezioni che mostrano gli articoli del listino: le ridisegno dopo averli riletti
function listinoRidisegnaSezioniCollegate() {
    const visibile = id => { const el = document.getElementById(id); return el && !el.classList.contains('hidden'); };
    if (visibile('section-inventario-macchine') && typeof macRenderTutto === 'function') macRenderTutto();
}

async function loadListino() {
    const container = document.getElementById('listino-container');
    if (container && !listinoCaricato) {
        container.innerHTML = '<div class="card"><p style="text-align:center">&#8987; Caricamento listino...</p></div>';
    }
    try {
        listinoArticoli = await listinoFetchAll('listino_articoli');
        listinoCaricato = true;
        if (typeof easyColAggiornaPulsante === 'function') easyColAggiornaPulsante();   // v9.5.0: "Collega a EASY" solo admin
        // Inventario macchine: conteggi per il badge "in casa" (solo chi lo gestisce)
        if (typeof macCaricaPerListino === 'function') await macCaricaPerListino();
    } catch (error) {
        console.error('Errore caricamento listino:', error);
        if (container) {
            container.innerHTML = '<div class="card"><p style="text-align:center">&#10060; Errore caricamento listino: ' +
                listinoEsc(error.message) + '</p></div>';
        }
        return;
    }
    aggiornaContatoriListino();
    applyListinoFilters();
    renderListinoCancellati();
}

function aggiornaContatoriListino() {
    const nCancellati = listinoArticoli.filter(a => !a.attivo).length;
    const tabCancellati = document.getElementById('tab-listino-cancellati-btn');
    if (tabCancellati) {
        tabCancellati.innerHTML = '&#128465; Articoli cancellati' + (nCancellati > 0 ? ' (' + nCancellati + ')' : '');
    }
}

// ========================================
// APERTURA SEZIONE E TAB
// ========================================
async function openListinoVendite() {
    // Ripristina la scelta dell'utente (di default nascosti)
    listinoNettiVisibili = listinoLeggiPreferenza('listinoNettiVisibili');
    listinoStoriciVisibili = listinoLeggiPreferenza('listinoStoriciVisibili');
    applicaVisibilitaNetti();
    switchListinoTab(sessionStorage.getItem('listinoTab') || 'elenco');
    await loadListino();
    if (typeof ordBozzaAggiorna === 'function') ordBozzaAggiorna();
}

function switchListinoTab(tab) {
    if (['elenco', 'import', 'cancellati', 'storico'].indexOf(tab) === -1) tab = 'elenco';
    sessionStorage.setItem('listinoTab', tab);

    document.querySelectorAll('#tabs-listino .tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.listinoTab === tab);
    });
    document.querySelectorAll('#section-listino-vendite .tab-content').forEach(content => {
        content.classList.toggle('active', content.id === 'tab-listino-' + tab);
    });

    if (tab === 'cancellati') {
        renderListinoCancellati();
    } else if (tab === 'storico') {
        if (listinoStoricoCaricato) renderListinoStorico();
        else loadListinoStorico();
    }

    // La casellina "mostra netti e note" non serve nella scheda Import
    const toolbar = document.getElementById('listino-toolbar');
    if (toolbar) toolbar.classList.toggle('hidden', tab === 'import');
}

// ========================================
// CASELLINE IN ALTO: NETTI E NOTE / NETTO 2 E NETTO 3
// ========================================
// Le scelte vengono ricordate per ogni utente:
// - nel browser (localStorage)
// - sull'account Supabase (user_metadata), cosi' valgono anche su altri dispositivi
// Nomi preferenze: listinoNettiVisibili, listinoStoriciVisibili (di default false)
let listinoStoriciVisibili = false; // colonne netto 2, note 2, netto 3, note 3

function listinoEmailUtente() {
    return (typeof currentUser !== 'undefined' && currentUser && currentUser.email) ? currentUser.email : 'anonimo';
}

function listinoLeggiPreferenza(nome) {
    try {
        const meta = (typeof currentUser !== 'undefined' && currentUser) ? currentUser.user_metadata : null;
        if (meta && typeof meta[nome] === 'boolean') return meta[nome];
    } catch (e) { /* ignora */ }
    try {
        const v = localStorage.getItem(nome + '_' + listinoEmailUtente());
        if (v !== null) return v === 'true';
    } catch (e) { /* ignora */ }
    return false; // di default nascosti
}

function listinoSalvaPreferenza(nome, valore) {
    try {
        localStorage.setItem(nome + '_' + listinoEmailUtente(), String(valore));
    } catch (e) { /* ignora */ }
    if (typeof currentUser !== 'undefined' && currentUser) {
        const dati = {};
        dati[nome] = valore;
        currentUser.user_metadata = Object.assign({}, currentUser.user_metadata, dati);
        try {
            supabaseClient.auth.updateUser({ data: dati })
                .then(({ error }) => {
                    if (error) console.log('Salvataggio preferenza non riuscito:', error.message);
                })
                .catch(err => console.log('Salvataggio preferenza non riuscito:', err));
        } catch (e) {
            console.log('Salvataggio preferenza non riuscito:', e);
        }
    }
}

function applicaVisibilitaNetti() {
    const section = document.getElementById('section-listino-vendite');
    if (section) {
        section.classList.toggle('netti-nascosti', !listinoNettiVisibili);
        section.classList.toggle('storici-nascosti', !listinoStoriciVisibili);
    }
    const toggle = document.getElementById('listino-toggle-netti');
    if (toggle) toggle.checked = listinoNettiVisibili;
    const toggleStorici = document.getElementById('listino-toggle-storici');
    if (toggleStorici) toggleStorici.checked = listinoStoriciVisibili;
}

function impostaNettiVisibili(valore) {
    listinoNettiVisibili = !!valore;
    applicaVisibilitaNetti();
    listinoSalvaPreferenza('listinoNettiVisibili', listinoNettiVisibili);
}

function impostaStoriciVisibili(valore) {
    listinoStoriciVisibili = !!valore;
    applicaVisibilitaNetti();
    listinoSalvaPreferenza('listinoStoriciVisibili', listinoStoriciVisibili);
}

function toggleNettiListino() {
    impostaNettiVisibili(!listinoNettiVisibili);
}

// ========================================
// FILTRI
// ========================================
const LISTINO_FILTRI = [
    { id: 'listino-filter-attrezzo', campo: 'attrezzo', etichetta: 'Tutti gli attrezzi' },
    { id: 'listino-filter-marchio', campo: 'marchio', etichetta: 'Tutti i marchi' },
    { id: 'listino-filter-alimentazione', campo: 'alimentazione', etichetta: 'Tutte le alimentazioni' },
    { id: 'listino-filter-tipologia', campo: 'tipologia_alimentazione', etichetta: 'Tutte le tipologie' }
];

function listinoValoriFiltri() {
    const valori = {};
    LISTINO_FILTRI.forEach(f => {
        const el = document.getElementById(f.id);
        valori[f.campo] = el ? el.value : '';
    });
    return valori;
}

function listinoCorrispondeRicerca(articolo, ricerca) {
    if (!ricerca) return true;
    const testo = [
        articolo.attrezzo, articolo.marchio, articolo.alimentazione, articolo.tipologia_alimentazione,
        articolo.modello, articolo.note, articolo.scadenza_promo, articolo.vendita_promo,
        articolo.vendita_scatola, articolo.vendita_no_promo, listinoCodiceBarrePerRicerca(articolo.codice_barre),
        articolo.codice_articolo
    ].filter(Boolean).join(' ').toUpperCase();
    return ricerca.split(' ').every(parola => testo.indexOf(parola) !== -1);
}

function listinoCorrispondeFiltri(articolo, valori, escludiCampo) {
    return LISTINO_FILTRI.every(f => {
        if (f.campo === escludiCampo) return true;
        const v = valori[f.campo];
        return !v || (articolo[f.campo] || '') === v;
    });
}

function popolaFiltriListino(attivi, ricerca, valori) {
    // Filtri "a cascata": ogni menu mostra solo le voci compatibili con gli altri filtri
    LISTINO_FILTRI.forEach(f => {
        const select = document.getElementById(f.id);
        if (!select) return;
        const disponibili = attivi.filter(a =>
            listinoCorrispondeRicerca(a, ricerca) && listinoCorrispondeFiltri(a, valori, f.campo)
        );
        const opzioni = [...new Set(disponibili.map(a => a[f.campo]).filter(Boolean))]
            .sort(listinoConfronta);
        const corrente = valori[f.campo];

        let html = '<option value="">' + f.etichetta + '</option>';
        opzioni.forEach(o => {
            html += '<option value="' + listinoEsc(o) + '">' + listinoEsc(o) + '</option>';
        });
        if (corrente && opzioni.indexOf(corrente) === -1) {
            html += '<option value="' + listinoEsc(corrente) + '">' + listinoEsc(corrente) + '</option>';
        }
        select.innerHTML = html;
        select.value = corrente || '';
    });
}

function applyListinoFilters() {
    if (!listinoCaricato) return;
    const searchEl = document.getElementById('listino-search');
    const ricerca = listinoPulisciTesto(searchEl ? searchEl.value : '') || '';
    const valori = listinoValoriFiltri();

    const attivi = listinoArticoli.filter(a => a.attivo);
    popolaFiltriListino(attivi, ricerca, valori);

    const filtrati = attivi.filter(a =>
        listinoCorrispondeRicerca(a, ricerca) && listinoCorrispondeFiltri(a, valori, null)
    );

    const conteggio = document.getElementById('listino-count');
    if (conteggio) {
        conteggio.textContent = filtrati.length === attivi.length
            ? attivi.length + ' articoli'
            : filtrati.length + ' di ' + attivi.length + ' articoli';
    }

    renderListino(filtrati);
}

function resetListinoFilters() {
    const searchEl = document.getElementById('listino-search');
    if (searchEl) searchEl.value = '';
    LISTINO_FILTRI.forEach(f => {
        const el = document.getElementById(f.id);
        if (el) el.value = '';
    });
    applyListinoFilters();
}

// ========================================
// RENDERING LISTINO
// ========================================
function renderListino(articoli) {
    const container = document.getElementById('listino-container');
    if (!container) return;

    if (listinoArticoli.length === 0) {
        container.innerHTML =
            '<div class="card listino-vuoto">' +
            '<p><strong>&#128203; Il listino &#232; vuoto.</strong></p>' +
            '<p>Vai nella scheda <strong>Import Excel</strong> e carica il tuo file per riempirlo.</p>' +
            '</div>';
        return;
    }

    if (articoli.length === 0) {
        container.innerHTML = '<div class="card"><p style="text-align:center">Nessun articolo trovato con questi filtri</p></div>';
        return;
    }

    // Carrello "bozza ordine" (solo per chi puo' fare gli ordini clienti)
    const puoBozza = typeof macPuoGestire === 'function' && macPuoGestire() && typeof ordBozzaAggiungi === 'function';
    // Pulsante cartellino negozio (cartellini-functions.js, admin e operatori)
    const puoCartellino = typeof cartPuoVedere === 'function' && cartPuoVedere();

    // Raggruppa per attrezzo (ordine alfabetico)
    const gruppi = {};
    listinoOrdina(articoli).forEach(a => {
        const g = a.attrezzo || 'SENZA ATTREZZO';
        if (!gruppi[g]) gruppi[g] = [];
        gruppi[g].push(a);
    });

    const nomiGruppi = Object.keys(gruppi).sort((a, b) => {
        if (a === 'SENZA ATTREZZO') return 1;
        if (b === 'SENZA ATTREZZO') return -1;
        return listinoConfronta(a, b);
    });

    // dic 2026: si disegna solo la vista che serve (tabella PC oppure schede mobile) e a blocchi
    // mentre si scorre. Prima ogni filtro ricreava tutto il listino due volte: su iPad Safari
    // finiva la memoria e chiudeva la pagina ("si e' verificato ripetutamente un problema").
    const mobile = listinoVistaMobile();
    const rigaHtml = (a) => {
        // Pezzi in casa (inventario macchine), in piccolo accanto al modello
        const macBadge = (typeof macBadgeListino === 'function') ? macBadgeListino(a) : '';
        return (
                '<tr>' +
                '<td>' + listinoVal(a.marchio) + '</td>' +
                '<td>' + listinoVal(a.alimentazione) + '</td>' +
                '<td>' + listinoVal(a.tipologia_alimentazione) + '</td>' +
                '<td><strong>' + listinoVal(a.modello) + '</strong>' + macBadge + '</td>' +
                '<td class="listino-col-note">' + listinoVal(a.note) + '</td>' +
                '<td class="listino-col-netto"><span class="netto-val">' + listinoFormatEuro(a.netto_1) + '</span></td>' +
                '<td class="listino-col-note"><span class="netto-val">' + listinoVal(a.note_1) + '</span></td>' +
                '<td class="listino-col-netto col-storici"><span class="netto-val">' + listinoFormatEuro(a.netto_2) + '</span></td>' +
                '<td class="listino-col-note col-storici"><span class="netto-val">' + listinoVal(a.note_2) + '</span></td>' +
                '<td class="listino-col-netto col-storici"><span class="netto-val">' + listinoFormatEuro(a.netto_3) + '</span></td>' +
                '<td class="listino-col-note col-storici"><span class="netto-val">' + listinoVal(a.note_3) + '</span></td>' +
                '<td class="listino-col-prezzo">' + listinoFormatVendita(a.vendita_promo) + '</td>' +
                '<td class="listino-col-note' + (listinoPromoScaduta(a.scadenza_promo) ? ' listino-scaduta' : '') + '">' +
                    listinoVal(a.scadenza_promo) +
                    (listinoPromoScaduta(a.scadenza_promo) ? '<span class="listino-scaduta-badge">SCADUTA</span>' : '') +
                '</td>' +
                '<td class="listino-col-prezzo">' + listinoFormatVendita(a.vendita_scatola) + '</td>' +
                '<td class="listino-col-prezzo">' + listinoFormatVendita(a.vendita_no_promo) + '</td>' +
                '<td class="listino-col-prezzo"><strong>' + listinoFormatEuro(a.listino) + '</strong></td>' +
                '<td class="listino-col-azioni">' + (puoBozza ? '<button type="button" class="listino-bozza-btn" data-id="' + a.id + '" title="Aggiungi alla bozza ordine">&#128722;</button>' : '') +
                    '<button type="button" class="listino-edit-btn" data-id="' + a.id + '" title="Modifica">&#9997;&#65039;</button>' +
                    (puoCartellino ? '<button type="button" class="listino-cart-btn" onclick="cartApriDaListino(' + a.id + ')" title="Cartellino negozio">&#128204;</button>' : '') + '</td>' +
                '</tr>');
    };
    const schedaHtml = (a) => {
            const sotto = [a.alimentazione, a.tipologia_alimentazione].filter(Boolean).map(listinoEsc).join(' &middot; ');
        const macBadgeMobile = (typeof macBadgeListino === 'function') ? macBadgeListino(a) : '';
        return (
            '<div class="listino-card">' +
                '<div class="listino-card-top">' +
                    '<div class="listino-card-title">' +
                        '<span class="listino-card-marchio">' + listinoVal(a.marchio) + '</span> ' +
                        '<strong>' + listinoVal(a.modello || a.note) + '</strong>' + macBadgeMobile +
                    '</div>' +
                    '<div class="listino-card-btns">' +
                        (puoBozza ? '<button type="button" class="listino-bozza-btn" data-id="' + a.id + '" title="Aggiungi alla bozza ordine">&#128722;</button>' : '') +
                        '<button type="button" class="listino-edit-btn listino-edit-mobile" data-id="' + a.id + '" title="Modifica">&#9997;&#65039;</button>' +
                        (puoCartellino ? '<button type="button" class="listino-cart-btn" onclick="cartApriDaListino(' + a.id + ')" title="Cartellino negozio">&#128204;</button>' : '') +
                        '<button type="button" class="listino-info-btn" data-id="' + a.id + '" title="Informazioni">i</button>' +
                    '</div>' +
                '</div>' +
                (sotto ? '<div class="listino-card-sub">' + sotto + '</div>' : '') +
                (a.note && a.modello ? '<div class="listino-card-note">' + listinoEsc(a.note) + '</div>' : '') +
                '<div class="listino-card-prezzi">' +
                    '<div class="listino-prezzo"><span>Promo</span><strong>' + listinoFormatVendita(a.vendita_promo) + '</strong></div>' +
                    '<div class="listino-prezzo"><span>No promo</span><strong>' + listinoFormatVendita(a.vendita_no_promo) + '</strong></div>' +
                    '<div class="listino-prezzo"><span>In scatola</span><strong>' + listinoFormatVendita(a.vendita_scatola) + '</strong></div>' +
                    '<div class="listino-prezzo"><span>Listino</span><strong>' + listinoFormatEuro(a.listino) + '</strong></div>' +
                '</div>' +
                (a.scadenza_promo
                    ? (listinoPromoScaduta(a.scadenza_promo)
                        ? '<div class="listino-card-scadenza listino-card-scaduta">&#9888;&#65039; PROMO SCADUTA: ' + listinoEsc(a.scadenza_promo) + '</div>'
                        : '<div class="listino-card-scadenza">&#9200; ' + listinoEsc(a.scadenza_promo) + '</div>')
                    : '') +
            '</div>');
    };
    const gruppoHtml = (nome, lista) =>
        '<div class="listino-gruppo">' +
            '<div class="listino-gruppo-header">' +
                '<h3>' + listinoEsc(nome) + '</h3>' +
                '<span class="listino-gruppo-count">' + lista.length + (lista.length === 1 ? ' articolo' : ' articoli') + '</span>' +
            '</div>' +
            (mobile
                ? '<div class="listino-mobile"></div>'
                : '<div class="listino-desktop">' +
                    '<div class="table-container">' +
                        '<table class="listino-table">' +
                            '<thead><tr>' +
                                '<th>Marchio</th><th>Alim.</th><th>Tipologia</th><th>Modello</th><th>Note</th>' +
                                '<th class="listino-th-netto">Netto 1</th><th>Note 1</th>' +
                                '<th class="listino-th-netto col-storici">Netto 2</th><th class="col-storici">Note 2</th>' +
                                '<th class="listino-th-netto col-storici">Netto 3</th><th class="col-storici">Note 3</th>' +
                                '<th>Vend. promo</th><th>Scadenza promo</th><th>In scatola</th><th>No promo</th><th>Listino</th><th></th>' +
                            '</tr></thead>' +
                            '<tbody></tbody>' +
                        '</table>' +
                    '</div>' +
                  '</div>') +
        '</div>';

    container.innerHTML = '';
    listinoRenderAPezzi({
        container, gruppi, nomi: nomiGruppi, mobile,
        voce: mobile ? schedaHtml : rigaHtml, gruppoHtml,
        g: 0, r: 0, dove: null
    });
    applicaVisibilitaNetti();
}

// ----- Disegno a blocchi del listino -----
const LISTINO_BLOCCO = 120;
let listinoBloccoStato = null;

function listinoVistaMobile() {
    return !!(window.matchMedia && window.matchMedia('(max-width: 768px)').matches);
}

function listinoRenderAPezzi(stato) {
    if (listinoBloccoStato && listinoBloccoStato.obs) listinoBloccoStato.obs.disconnect();
    listinoBloccoStato = stato;
    listinoAggiungiBlocco(stato);
}

function listinoAggiungiBlocco(stato) {
    if (listinoBloccoStato !== stato) return;
    if (stato.obs) { stato.obs.disconnect(); stato.obs = null; }
    if (stato.altri) { stato.altri.remove(); stato.altri = null; }

    let fatti = 0;
    while (stato.g < stato.nomi.length && fatti < LISTINO_BLOCCO) {
        const nome = stato.nomi[stato.g];
        const lista = stato.gruppi[nome];
        if (stato.r === 0) {
            stato.container.insertAdjacentHTML('beforeend', stato.gruppoHtml(nome, lista));
            const gruppo = stato.container.lastElementChild;
            stato.dove = gruppo.querySelector(stato.mobile ? '.listino-mobile' : 'tbody');
        }
        const fino = Math.min(lista.length, stato.r + (LISTINO_BLOCCO - fatti));
        let html = '';
        for (let i = stato.r; i < fino; i++) html += stato.voce(lista[i]);
        stato.dove.insertAdjacentHTML('beforeend', html);
        fatti += fino - stato.r;
        stato.r = fino;
        if (stato.r >= lista.length) { stato.g++; stato.r = 0; }
    }

    if (stato.g >= stato.nomi.length) return;
    // Ne restano altri: pulsante + caricamento automatico quando ci si avvicina scorrendo
    let restanti = stato.gruppi[stato.nomi[stato.g]].length - stato.r;
    for (let i = stato.g + 1; i < stato.nomi.length; i++) restanti += stato.gruppi[stato.nomi[i]].length;
    const altri = document.createElement('div');
    altri.className = 'listino-altri';
    altri.innerHTML = '<button type="button" class="btn-back listino-altri-btn">Mostra altri ' + restanti + ' articoli</button>';
    altri.querySelector('button').addEventListener('click', () => listinoAggiungiBlocco(stato));
    stato.container.appendChild(altri);
    stato.altri = altri;
    if ('IntersectionObserver' in window) {
        stato.obs = new IntersectionObserver(voci => {
            if (voci.some(v => v.isIntersecting)) listinoAggiungiBlocco(stato);
        }, { rootMargin: '600px 0px' });
        stato.obs.observe(altri);
    }
}

// Se si passa da vista PC a vista mobile (es. iPad ruotato) si ridisegna la vista giusta
(function () {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 768px)');
    const cambia = () => {
        if (listinoBloccoStato && listinoBloccoStato.mobile !== mq.matches && typeof applyListinoFilters === 'function') {
            applyListinoFilters();
        }
    };
    if (mq.addEventListener) mq.addEventListener('change', cambia);
    else if (mq.addListener) mq.addListener(cambia);
})();

// ========================================
// POP-UP "i" (MOBILE): NETTO 1 + NOTE 1
// ========================================
function openListinoInfo(id) {
    const a = listinoArticoli.find(x => x.id === id);
    if (!a) return;
    document.getElementById('listino-info-titolo').innerHTML =
        listinoVal(a.marchio) + ' <strong>' + listinoVal(a.modello || a.note) + '</strong>';
    document.getElementById('listino-info-sottotitolo').innerHTML =
        listinoEsc([a.attrezzo, a.note].filter(Boolean).join(' - '));
    document.getElementById('listino-info-netto').innerHTML = listinoFormatEuro(a.netto_1);
    document.getElementById('listino-info-note').innerHTML = listinoVal(a.note_1);
    document.getElementById('listino-info-modal').classList.remove('hidden');
}

function closeListinoInfo() {
    document.getElementById('listino-info-modal').classList.add('hidden');
}

// ========================================
// ARTICOLI CANCELLATI
// ========================================
function renderListinoCancellati() {
    const container = document.getElementById('listino-cancellati-container');
    if (!container || !listinoCaricato) return;

    const cancellati = listinoArticoli.filter(a => !a.attivo).sort((a, b) =>
        String(b.data_cancellazione || '').localeCompare(String(a.data_cancellazione || '')) ||
        listinoConfronta(a.attrezzo, b.attrezzo) || listinoConfronta(a.modello, b.modello)
    );

    if (cancellati.length === 0) {
        container.innerHTML = '<div class="card"><p style="text-align:center">Nessun articolo cancellato</p></div>';
        return;
    }

    let righe = '';
    cancellati.forEach(a => {
        const data = a.data_cancellazione ? new Date(a.data_cancellazione).toLocaleDateString('it-IT') : '-';
        righe +=
            '<tr>' +
            '<td>' + data + '</td>' +
            '<td>' + listinoVal(a.attrezzo) + '</td>' +
            '<td>' + listinoVal(a.marchio) + '</td>' +
            '<td><strong>' + listinoVal(a.modello) + '</strong></td>' +
            '<td class="listino-col-note">' + listinoVal(a.note) + '</td>' +
            '<td class="listino-col-netto"><span class="netto-val">' + listinoFormatEuro(a.netto_1) + '</span></td>' +
            '<td class="listino-col-prezzo">' + listinoFormatEuro(a.listino) + '</td>' +
            '<td class="listino-col-azioni"><button type="button" class="listino-restore-btn btn-back" data-id="' + a.id + '">&#9851;&#65039; Ripristina</button>' +
                (listinoPuoEliminareDefinitivo() && listinoMacchineTutte(a.id) > 0 && typeof macSpostaApri === 'function'
                    ? '<button type="button" class="listino-sposta-btn" data-id="' + a.id + '" title="Ha macchine in Inventario Macchine: spostale sull\'articolo giusto">&#128256; Sposta su... (' + listinoMacchineTutte(a.id) + ' macchine)</button>' : '') +
                (listinoPuoEliminareDefinitivo() ? '<button type="button" class="listino-elimina-btn" data-id="' + a.id + '" title="Elimina per sempre (solo admin)">&#128465;&#65039; Elimina per sempre</button>' : '') + '</td>' +
            '</tr>';
    });

    container.innerHTML =
        '<div class="card">' +
            '<p class="listino-help">Articoli tolti dal file Excel o spostati qui dall\'app. ' +
            'Puoi ripristinarli con il pulsante, oppure rimetterli nel file: al prossimo caricamento tornano nel listino.' +
            (listinoPuoEliminareDefinitivo() ? ' <strong>Elimina per sempre</strong> (solo admin) lo toglie del tutto, con il suo storico dei netti: non si pu&ograve; annullare. ' +
                'Non si possono eliminare gli articoli che hanno macchine in Inventario Macchine (anche gi&agrave; consegnate).' : '') + '</p>' +
            '<div class="table-container">' +
                '<table class="listino-table listino-table-cancellati">' +
                    '<thead><tr><th>Cancellato il</th><th>Attrezzo</th><th>Marchio</th><th>Modello</th><th>Note</th>' +
                    '<th class="listino-th-netto">Netto 1</th>' +
                    '<th>Listino</th><th></th></tr></thead>' +
                    '<tbody>' + righe + '</tbody>' +
                '</table>' +
            '</div>' +
        '</div>';
    applicaVisibilitaNetti();
}

// ========================================
// IMPORT EXCEL - LETTURA FILE
// ========================================
function listinoLeggiCella(ws, r, c) {
    const cell = ws[XLSX.utils.encode_cell({ r: r, c: c })];
    if (!cell || cell.t === 'z' || cell.v === null || cell.v === undefined) return null;
    return cell;
}

// Legge il foglio e restituisce le righe pulite + avvisi
function listinoAnalizzaWorkbook(workbook) {
    const risultato = { righe: [], avvisi: [], errori: [], foglio: '' };

    // Foglio "Elenco_attrezzi" se c'e', altrimenti il primo
    let nomeFoglio = workbook.SheetNames.find(n => listinoNormalizzaIntestazione(n).replace(/[_\s]/g, '') === 'ELENCOATTREZZI');
    if (!nomeFoglio) nomeFoglio = workbook.SheetNames[0];
    risultato.foglio = nomeFoglio;
    const ws = workbook.Sheets[nomeFoglio];
    if (!ws || !ws['!ref']) {
        risultato.errori.push('Il foglio "' + nomeFoglio + '" &#232; vuoto.');
        return risultato;
    }
    const range = XLSX.utils.decode_range(ws['!ref']);

    // Cerca la riga delle intestazioni nelle prime 15 righe
    let rigaIntestazioni = -1;
    let mappa = {};
    for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + 15); r++) {
        const m = {};
        for (let c = range.s.c; c <= range.e.c; c++) {
            const cell = listinoLeggiCella(ws, r, c);
            if (!cell) continue;
            const campo = LISTINO_COLONNE_EXCEL[listinoNormalizzaIntestazione(cell.v)];
            if (campo && m[campo] === undefined) m[campo] = c;
        }
        if (m.modello !== undefined && m.attrezzo !== undefined) {
            rigaIntestazioni = r;
            mappa = m;
            break;
        }
    }

    if (rigaIntestazioni === -1) {
        risultato.errori.push('Non trovo la riga delle intestazioni (servono almeno le colonne ATTREZZO e MODELLO).');
        return risultato;
    }

    const mancanti = LISTINO_CAMPI.filter(c => mappa[c.campo] === undefined && LISTINO_CAMPI_FACOLTATIVI.indexOf(c.campo) === -1).map(c => c.titolo);
    risultato.haCodiceBarre = mappa.codice_barre !== undefined;
    if (mancanti.length > 0) {
        risultato.errori.push('Mancano queste colonne nel file: <strong>' + mancanti.join(', ') + '</strong>');
        return risultato;
    }

    const visti = {};
    for (let r = rigaIntestazioni + 1; r <= range.e.r; r++) {
        const numeroRiga = r + 1;
        const riga = {};

        LISTINO_CAMPI.forEach(({ campo, titolo }) => {
            if (mappa[campo] === undefined) { riga[campo] = null; return; }
            const cell = listinoLeggiCella(ws, r, mappa[campo]);

            if (campo === 'codice_barre') {
                riga[campo] = listinoCodiceBarreDaCella(cell);
            } else if (campo === 'codice_articolo') {
                riga[campo] = listinoCodiceArticoloDaCella(cell);
            } else if (LISTINO_CAMPI_NUMERICI.indexOf(campo) !== -1) {
                let valore = null;
                if (cell) {
                    valore = cell.t === 'n' ? listinoArrotonda(cell.v) : listinoParseNumero(cell.v);
                }
                if (typeof valore === 'number' && isNaN(valore)) {
                    risultato.avvisi.push('Riga ' + numeroRiga + ': ' + titolo + ' non &#232; un numero ("' +
                        listinoEsc(cell.v) + '") &#8594; lasciato vuoto');
                    valore = null;
                }
                riga[campo] = valore;
            } else if (LISTINO_CAMPI_VENDITA_TESTO.indexOf(campo) !== -1) {
                // Vendite: se e' un numero lo salvo come numero "pulito" (es. 359),
                // altrimenti il testo cosi' com'e'
                if (!cell) riga[campo] = null;
                else if (cell.t === 'n') riga[campo] = String(listinoArrotonda(cell.v));
                else riga[campo] = listinoPulisciTesto(cell.v);
            } else {
                // Testo. Se nella cella c'e' un numero: se e' una data la scrivo
                // come gg/mm/aa, altrimenti il numero semplice (es. 385)
                if (!cell) riga[campo] = null;
                else if (cell.t === 'n') {
                    if (cell.z && XLSX.SSF.is_date(cell.z)) riga[campo] = XLSX.SSF.format('dd/mm/yy', cell.v);
                    else riga[campo] = String(listinoArrotonda(cell.v));
                }
                else riga[campo] = listinoPulisciTesto(cell.v);
            }
        });

        // Righe vuote (o con solo il "-" del menu a tendina): ignorate
        if (!riga.attrezzo && !riga.modello && !riga.note) continue;

        riga.chiave = listinoChiave(riga.marchio, riga.modello, riga.note);
        riga.riga_excel = numeroRiga;

        if (visti[riga.chiave]) {
            risultato.avvisi.push('Riga ' + numeroRiga + ': doppione della riga ' + visti[riga.chiave] +
                ' (' + listinoEsc([riga.marchio, riga.modello, riga.note].filter(Boolean).join(' ')) + ') &#8594; ignorata');
            continue;
        }
        visti[riga.chiave] = numeroRiga;

        if (!riga.attrezzo) {
            risultato.avvisi.push('Riga ' + numeroRiga + ': manca l\'attrezzo (' +
                listinoEsc([riga.marchio, riga.modello].filter(Boolean).join(' ')) + ') &#8594; finir&#224; in "SENZA ATTREZZO"');
        }

        risultato.righe.push(riga);
    }

    if (risultato.righe.length === 0) {
        risultato.errori.push('Il file non contiene articoli.');
    }

    return risultato;
}

// ========================================
// IMPORT EXCEL - CONFRONTO CON IL LISTINO ATTUALE
// ========================================
function listinoCostruisciPiano(righeFile, articoliDb) {
    const piano = {
        primoCaricamento: articoliDb.length === 0,
        nuovi: [],
        nettiCambiati: [],
        aggiornati: [],
        riattivati: [],
        cancellati: [],
        invariati: 0,
        avvisi: [],
        errori: [],        // bloccano l'import (es. codice a barre doppio)
        codiciBarre: [],   // codici a barre nuovi o cambiati
        upserts: [],
        rinomine: [],      // v8.8.3: articoli rinominati nel file -> si aggiorna l'articolo esistente (per id)
        rinominati: [],    // [{ riga, vecchio }] per l'anteprima
        storico: []
    };

    const dbPerChiave = new Map();
    articoliDb.forEach(a => dbPerChiave.set(a.chiave, a));
    const chiaviFile = new Set();
    righeFile.forEach(r => chiaviFile.add(r.chiave));
    const origineNuovi = piano.primoCaricamento ? 'IMPORT INIZIALE' : 'NUOVO ARTICOLO';

    // v8.8.3: ARTICOLI RINOMINATI. Una riga del file che non corrisponde a nessun articolo (marchio/modello/note
    // cambiati) ma ha lo stesso CODICE A BARRE o CODICE ARTICOLO di un articolo attivo che nel file non c'e' piu'
    // e' lo stesso articolo con il nome nuovo: si aggiorna quello (restano macchine in inventario, ordini, storico).
    const rinominaDi = new Map();   // chiave nuova -> articolo esistente
    const rinominatiId = new Set();
    const normCod = c => String(c || '').toUpperCase().replace(/\s+/g, '');
    const orfani = articoliDb.filter(a => a.attivo && !chiaviFile.has(a.chiave));
    righeFile.forEach(r => {
        if (dbPerChiave.has(r.chiave)) return;
        const candidati = orfani.filter(a => !rinominatiId.has(a.id) && (
            (r.codice_barre && a.codice_barre && listinoStessoCodiceBarre(a.codice_barre, r.codice_barre)) ||
            (r.codice_articolo && a.codice_articolo && normCod(a.codice_articolo) === normCod(r.codice_articolo))));
        if (candidati.length === 1) {
            rinominaDi.set(r.chiave, candidati[0]);
            rinominatiId.add(candidati[0].id);
        }
    });
    // v8.4.0: NOTE CAMBIATE. Senza codici in comune: se per lo stesso MARCHIO + MODELLO c'e' UN solo articolo
    // sparito dal file e UNA sola riga nuova, e' lo stesso articolo con le note cambiate (non si cancella).
    // Se ce ne sono di piu' (es. stesso modello con note diverse) non si indovina: restano nuovo + cancellato.
    const mm = x => String(x.marchio || '') + '|' + String(x.modello || '');
    const righeNuove = righeFile.filter(r => !dbPerChiave.has(r.chiave) && !rinominaDi.has(r.chiave) && r.modello);
    const orfaniLiberi = orfani.filter(a => !rinominatiId.has(a.id) && a.modello);
    righeNuove.forEach(r => {
        const stessi = righeNuove.filter(x => mm(x) === mm(r));
        const candidati = orfaniLiberi.filter(a => !rinominatiId.has(a.id) && mm(a) === mm(r));
        if (stessi.length === 1 && candidati.length === 1) {
            rinominaDi.set(r.chiave, candidati[0]);
            rinominatiId.add(candidati[0].id);
        }
    });
    // v9.5.2: MARCHIO CAMBIATO (es. scritto come in EASY: "MM" -> "M.M."). Senza codici in comune: se per lo stesso
    // ATTREZZO + MODELLO + NOTE c'e' UN solo articolo sparito dal file e UNA sola riga nuova, e' lo stesso articolo
    // con il marchio scritto in un altro modo (non si cancella). Se sono piu' d'uno non si indovina.
    const amn = x => String(x.attrezzo || '') + '|' + String(x.modello || '') + '|' + String(x.note || '');
    const righeNuove2 = righeFile.filter(r => !dbPerChiave.has(r.chiave) && !rinominaDi.has(r.chiave) && r.modello);
    righeNuove2.forEach(r => {
        const stessi = righeNuove2.filter(x => amn(x) === amn(r));
        const candidati = orfaniLiberi.filter(a => !rinominatiId.has(a.id) && amn(a) === amn(r));
        if (stessi.length === 1 && candidati.length === 1) {
            rinominaDi.set(r.chiave, candidati[0]);
            rinominatiId.add(candidati[0].id);
        }
    });

    righeFile.forEach(r => {
        const rinominato = rinominaDi.get(r.chiave) || null;
        const esistente = dbPerChiave.get(r.chiave) || rinominato;

        if (!esistente) {
            // ARTICOLO NUOVO: prendo anche netto 2 e netto 3 dal file
            const nuovo = { chiave: r.chiave, attivo: true, data_cancellazione: null };
            LISTINO_CAMPI.forEach(({ campo }) => { nuovo[campo] = r[campo]; });
            piano.upserts.push(nuovo);
            piano.nuovi.push(r);
            if (r.codice_barre) piano.codiciBarre.push({ riga: r, vecchio: null, nuovo: r.codice_barre });

            // Storico: dal piu' vecchio al piu' recente
            [['netto_3', 'note_3'], ['netto_2', 'note_2'], ['netto_1', 'note_1']].forEach(([n, nt]) => {
                if (r[n] !== null) {
                    piano.storico.push({ chiave: r.chiave, modello: r.modello, netto: r[n], note: r[nt], origine: origineNuovi });
                }
            });
            return;
        }

        // ARTICOLO ESISTENTE: dati anagrafici e prezzi di vendita dal file,
        // netti gestiti dall'app (netto 2 e netto 3 del file vengono ignorati)
        const aggiornato = { chiave: r.chiave, attivo: true, data_cancellazione: null };
        LISTINO_CAMPI_FILE.forEach(campo => { aggiornato[campo] = r[campo]; });
        LISTINO_CAMPI_NETTI.forEach(campo => { aggiornato[campo] = esistente[campo]; });
        // Codice a barre e codice articolo: la cella vuota non cancella quello gia' salvato
        aggiornato.codice_barre = r.codice_barre || esistente.codice_barre || null;
        aggiornato.codice_articolo = r.codice_articolo || esistente.codice_articolo || null;
        if (r.codice_barre && !listinoStessoCodiceBarre(esistente.codice_barre, r.codice_barre)) {
            piano.codiciBarre.push({ riga: r, vecchio: esistente.codice_barre || null, nuovo: r.codice_barre });
        }

        let nettoCambiato = false;
        if (r.netto_1 !== null) {
            if (esistente.netto_1 === null || esistente.netto_1 === undefined) {
                aggiornato.netto_1 = r.netto_1;
                aggiornato.note_1 = r.note_1;
                nettoCambiato = true;
            } else if (!listinoStessoNumero(esistente.netto_1, r.netto_1)) {
                // SCALAMENTO: netto 2 -> netto 3, netto 1 -> netto 2, nuovo -> netto 1
                aggiornato.netto_3 = esistente.netto_2;
                aggiornato.note_3 = esistente.note_2;
                aggiornato.netto_2 = esistente.netto_1;
                aggiornato.note_2 = esistente.note_1;
                aggiornato.netto_1 = r.netto_1;
                aggiornato.note_1 = r.note_1;
                nettoCambiato = true;
            } else {
                // Stesso netto: aggiorno solo la nota se e' cambiata
                aggiornato.note_1 = r.note_1;
            }
        } else if (esistente.netto_1 !== null && esistente.netto_1 !== undefined) {
            piano.avvisi.push('Riga ' + r.riga_excel + ': NETTO 1 vuoto per ' +
                listinoEsc([r.marchio, r.modello, r.note].filter(Boolean).join(' ')) +
                ' &#8594; mantenuto il netto attuale (' + listinoFormatEuro(esistente.netto_1) + ')');
        } else {
            aggiornato.note_1 = r.note_1;
        }

        if (nettoCambiato) {
            piano.storico.push({ chiave: r.chiave, modello: r.modello, netto: r.netto_1, note: r.note_1, origine: 'AGGIORNAMENTO' });
            piano.nettiCambiati.push({ riga: r, vecchio: esistente.netto_1, nuovo: r.netto_1 });
        }

        const cambiato = LISTINO_CAMPI.some(({ campo }) =>
            LISTINO_CAMPI_NUMERICI.indexOf(campo) !== -1
                ? !listinoStessoNumero(esistente[campo], aggiornato[campo])
                : !listinoStessoTesto(esistente[campo], aggiornato[campo])
        ) || !esistente.attivo;

        if (!esistente.attivo) piano.riattivati.push(r);

        if (rinominato) {
            // stesso articolo con il nome nuovo: aggiorno per id (l'upsert per chiave ne creerebbe uno nuovo)
            piano.rinomine.push({ id: rinominato.id, dati: aggiornato });
            piano.rinominati.push({ riga: r, vecchio: rinominato });
            r._differenze = listinoNotDifferenze(esistente, aggiornato);
            return;
        }
        if (cambiato) {
            piano.upserts.push(aggiornato);
            // Per la notifica: quali campi sono cambiati
            r._differenze = listinoNotDifferenze(esistente, aggiornato);
            if (!nettoCambiato && esistente.attivo) piano.aggiornati.push(r);
        } else {
            piano.invariati++;
        }
    });

    // Articoli attivi che non sono piu' nel file -> cancellati
    articoliDb.forEach(a => {
        if (a.attivo && !chiaviFile.has(a.chiave) && !rinominatiId.has(a.id)) piano.cancellati.push(a);
    });

    // Codici a barre doppi: dopo l'import ogni codice deve appartenere a un solo articolo
    // (contano anche gli articoli che non sono nel file, compresi i cancellati)
    const codiceDi = new Map(); // codice -> [descrizioni]
    const aggiungi = (codice, descrizione) => {
        if (!codice) return;
        if (!codiceDi.has(codice)) codiceDi.set(codice, []);
        codiceDi.get(codice).push(descrizione);
    };
    righeFile.forEach(r => {
        const esistente = dbPerChiave.get(r.chiave);
        aggiungi(r.codice_barre || (esistente ? listinoPulisciCodiceBarre(esistente.codice_barre) : null),
            'riga ' + r.riga_excel + ' (' + listinoDescrizione(r) + ')');
    });
    articoliDb.forEach(a => {
        if (!chiaviFile.has(a.chiave) && !rinominatiId.has(a.id)) {
            aggiungi(listinoPulisciCodiceBarre(a.codice_barre), listinoDescrizione(a) + (a.attivo ? ' (non &#232; nel file)' : ' (tra gli articoli cancellati)'));
        }
    });
    codiceDi.forEach((descrizioni, codice) => {
        if (descrizioni.length > 1) {
            piano.errori.push('Codice a barre <strong>' + listinoEsc(codice) + '</strong> usato per pi&#249; articoli: ' +
                descrizioni.join(' &middot; '));
        }
    });

    return piano;
}

// ========================================
// IMPORT EXCEL - SELEZIONE FILE E ANTEPRIMA
// ========================================
function handleListinoFileSelect(event) {
    const file = event.target.files[0];
    if (!file) return;

    listinoImportFileName = file.name;
    const anteprima = document.getElementById('listino-import-anteprima');
    anteprima.classList.remove('hidden');
    anteprima.innerHTML = '<p style="text-align:center">&#8987; Lettura del file in corso...</p>';

    const reader = new FileReader();
    reader.onload = async function (e) {
        try {
            const workbook = XLSX.read(new Uint8Array(e.target.result), { type: 'array', cellNF: true });
            const analisi = listinoAnalizzaWorkbook(workbook);

            if (analisi.errori.length > 0) {
                listinoImportPlan = null;
                anteprima.innerHTML =
                    '<div class="listino-box listino-box-errore"><strong>&#10060; Il file non pu&#242; essere importato</strong><br>' +
                    analisi.errori.join('<br>') + '</div>' +
                    '<button type="button" class="btn-secondary listino-btn-annulla" id="listino-import-annulla">Chiudi</button>';
                document.getElementById('listino-import-annulla').addEventListener('click', cancelListinoImport);
                return;
            }

            // Ricarico il listino attuale per confrontarlo con il file
            const articoliDb = await listinoFetchAll('listino_articoli');
            const piano = listinoCostruisciPiano(analisi.righe, articoliDb);
            piano.avvisi = analisi.avvisi.concat(piano.avvisi);
            piano.foglio = analisi.foglio;
            if (!analisi.haCodiceBarre) {
                piano.avvisi.unshift('Nel file non c\'&#232; la colonna <strong>CODICE A BARRE</strong>: i codici a barre gi&#224; salvati restano come sono.');
            }
            piano.totaleRighe = analisi.righe.length;
            listinoImportPlan = piano;
            renderListinoAnteprima(piano);
        } catch (error) {
            console.error('Errore lettura Excel listino:', error);
            listinoImportPlan = null;
            anteprima.innerHTML =
                '<div class="listino-box listino-box-errore"><strong>&#10060; Errore durante la lettura del file</strong><br>' +
                listinoEsc(error.message) + '</div>' +
                '<button type="button" class="btn-secondary listino-btn-annulla" id="listino-import-annulla">Chiudi</button>';
            document.getElementById('listino-import-annulla').addEventListener('click', cancelListinoImport);
        }
    };
    reader.readAsArrayBuffer(file);
}

function listinoDescrizione(a) {
    return [a.attrezzo, a.marchio, a.modello, a.note].filter(Boolean).map(listinoEsc).join(' &middot; ');
}

function listinoElenco(titolo, voci, aperto) {
    if (voci.length === 0) return '';
    return '<details class="listino-dettagli"' + (aperto ? ' open' : '') + '>' +
        '<summary>' + titolo + ' (' + voci.length + ')</summary>' +
        '<ul>' + voci.map(v => '<li>' + v + '</li>').join('') + '</ul>' +
        '</details>';
}

// Tutte le macchine di un articolo (anche consegnate)
function listinoMacchineTutte(articoloId) {
    if (typeof macPezzi === 'undefined' || !Array.isArray(macPezzi)) return 0;
    return macPezzi.filter(p => p.articolo_id === articoloId).length;
}

// Macchine non ancora consegnate di un articolo (in casa, ordinate, da ordinare), se l'inventario e' caricato
function listinoMacchineInCasa(articoloId) {
    if (typeof macPezzi === 'undefined' || !Array.isArray(macPezzi)) return 0;
    return macPezzi.filter(p => p.articolo_id === articoloId && p.stato !== 'CONSEGNATA').length;
}

function renderListinoAnteprima(piano) {
    const anteprima = document.getElementById('listino-import-anteprima');
    const nAttiviPrima = piano.invariati + piano.aggiornati.length + piano.nettiCambiati.length +
        piano.cancellati.length - piano.riattivati.length;
    const tantiCancellati = !piano.primoCaricamento && piano.cancellati.length > 0 &&
        piano.cancellati.length >= Math.max(20, nAttiviPrima * 0.3);
    const nienteDaFare = piano.upserts.length === 0 && piano.cancellati.length === 0 && !(piano.rinomine || []).length;
    const bloccato = piano.errori && piano.errori.length > 0;

    let html =
        '<div class="listino-file-info">&#128221; <strong>' + listinoEsc(listinoImportFileName) + '</strong>' +
        ' &middot; foglio "' + listinoEsc(piano.foglio) + '" &middot; ' + piano.totaleRighe + ' articoli nel file</div>';

    if (piano.primoCaricamento) {
        html += '<div class="listino-box listino-box-info"><strong>&#128640; Primo caricamento</strong><br>' +
            'Il listino &#232; vuoto: verranno importati tutti gli articoli del file, con netto 1, netto 2 e netto 3 cos&#236; come sono. ' +
            'Dai prossimi caricamenti aggiorni solo NETTO 1 e NOTE 1: lo scalamento lo fa l\'app.</div>';
    }

    // v8.8.3: articoli che vanno in cancellati ma hanno macchine in inventario o ordinate per i clienti
    const conMacchine = piano.cancellati.filter(a => listinoMacchineInCasa(a.id) > 0);
    if (conMacchine.length) {
        html += '<div class="listino-box listino-box-errore"><strong>&#9888;&#65039; ' + conMacchine.length +
            (conMacchine.length === 1 ? ' articolo che va' : ' articoli che vanno') + ' in "Articoli cancellati" ' +
            (conMacchine.length === 1 ? 'ha' : 'hanno') + ' macchine in Inventario Macchine</strong> (in casa, ordinate o da ordinare):<ul>' +
            conMacchine.slice(0, 20).map(a => '<li>' + listinoDescrizione(a) + ' &mdash; ' + listinoMacchineInCasa(a.id) + '</li>').join('') + '</ul>' +
            'Le macchine non si perdono (restano sull&#39;articolo cancellato, che si pu&ograve; ripristinare), ma l&#39;articolo sparisce dal listino. ' +
            'Se l&#39;hai <strong>cancellato per sbaglio</strong> rimettilo nel file. Se l&#39;hai <strong>rinominato</strong>, scrivi nella riga nuova il suo ' +
            '<strong>codice a barre</strong> o <strong>codice articolo</strong>: l&#39;app lo riconosce e lo rinomina invece di crearne uno nuovo.</div>';
    }

    if (tantiCancellati) {
        html += '<div class="listino-box listino-box-errore"><strong>&#9888;&#65039; Attenzione</strong><br>' +
            piano.cancellati.length + ' articoli verrebbero spostati in "Articoli cancellati". ' +
            'Controlla di aver scelto il file giusto prima di confermare.</div>';
    }

    html +=
        '<div class="listino-riepilogo">' +
            '<div class="listino-riepilogo-item"><span>&#10133; Nuovi</span><strong>' + piano.nuovi.length + '</strong></div>' +
            '<div class="listino-riepilogo-item"><span>&#128176; Netti cambiati</span><strong>' + piano.nettiCambiati.length + '</strong></div>' +
            '<div class="listino-riepilogo-item"><span>&#9999;&#65039; Altre modifiche</span><strong>' + piano.aggiornati.length + '</strong></div>' +
            '<div class="listino-riepilogo-item"><span>&#9851;&#65039; Ripristinati</span><strong>' + piano.riattivati.length + '</strong></div>' +
            ((piano.rinominati || []).length ? '<div class="listino-riepilogo-item"><span>&#128260; Rinominati</span><strong>' + piano.rinominati.length + '</strong></div>' : '') +
            '<div class="listino-riepilogo-item"><span>&#128465; Cancellati</span><strong>' + piano.cancellati.length + '</strong></div>' +
            '<div class="listino-riepilogo-item"><span>&#10004; Invariati</span><strong>' + piano.invariati + '</strong></div>' +
        '</div>';

    html += listinoElenco('&#128176; Netti cambiati',
        piano.nettiCambiati.map(n => listinoDescrizione(n.riga) + ': <strong>' + listinoFormatEuro(n.vecchio) +
            ' &#8594; ' + listinoFormatEuro(n.nuovo) + '</strong>' + (n.riga.note_1 ? ' (' + listinoEsc(n.riga.note_1) + ')' : '')),
        !piano.primoCaricamento);
    html += listinoElenco('&#10133; Nuovi articoli', piano.primoCaricamento ? [] : piano.nuovi.map(listinoDescrizione), true);
    html += listinoElenco('&#9999;&#65039; Altre modifiche (descrizioni o prezzi di vendita)', piano.aggiornati.map(listinoDescrizione), false);
    html += listinoElenco('&#9851;&#65039; Tornano nel listino', piano.riattivati.map(listinoDescrizione), true);
    html += listinoElenco('&#128260; Rinominati (riconosciuti dal codice a barre o dal codice articolo: restano macchine, ordini e storico)',
        (piano.rinominati || []).map(x => listinoDescrizione(x.vecchio) + ' &#8594; <strong>' + listinoDescrizione(x.riga) + '</strong>'), true);
    html += listinoElenco('&#128465; Vanno in "Articoli cancellati"', piano.cancellati.map(a => {
        const n = listinoMacchineInCasa(a.id);
        return listinoDescrizione(a) + (n ? ' <strong class="listino-in-inventario">&#9888;&#65039; ' + n + ' in Inventario Macchine</strong>' : '');
    }), true);
    html += listinoElenco('&#127991;&#65039; Codici a barre nuovi o cambiati',
        piano.codiciBarre.map(c => listinoDescrizione(c.riga) + ': <strong>' +
            (c.vecchio ? listinoEsc(c.vecchio) + ' &#8594; ' : '') + listinoEsc(c.nuovo) + '</strong>'), false);
    html += listinoElenco('&#9888;&#65039; Avvisi', piano.avvisi, true);

    if (bloccato) {
        html += '<div class="listino-box listino-box-errore"><strong>&#10060; Il file non pu&#242; essere importato</strong><br>' +
            piano.errori.join('<br>') +
            '<br><br>Correggi il file (ogni codice a barre deve essere di un solo articolo) e ricaricalo.</div>' +
            '<div class="listino-import-azioni">' +
            '<button type="button" class="btn-secondary listino-btn-annulla" id="listino-import-annulla">Chiudi</button></div>';
    } else if (nienteDaFare) {
        html += '<div class="listino-box listino-box-info">&#10004; Il listino &#232; gi&#224; aggiornato: non c\'&#232; nulla da importare.</div>' +
            '<div class="listino-import-azioni">' +
            '<button type="button" class="btn-secondary listino-btn-annulla" id="listino-import-annulla">Chiudi</button></div>';
    } else {
        html += '<div class="listino-import-azioni">' +
            '<button type="button" class="btn-primary" id="listino-import-conferma">&#128229; CONFERMA IMPORT</button>' +
            '<button type="button" class="btn-secondary listino-btn-annulla" id="listino-import-annulla">Annulla</button>' +
            '</div>';
    }

    anteprima.innerHTML = html;
    document.getElementById('listino-import-annulla').addEventListener('click', cancelListinoImport);
    const btnConferma = document.getElementById('listino-import-conferma');
    if (btnConferma) btnConferma.addEventListener('click', confirmListinoImport);
}

function cancelListinoImport() {
    listinoImportPlan = null;
    listinoImportFileName = '';
    const input = document.getElementById('listino-file-input');
    if (input) input.value = '';
    const anteprima = document.getElementById('listino-import-anteprima');
    if (anteprima) {
        anteprima.innerHTML = '';
        anteprima.classList.add('hidden');
    }
}

// ========================================
// IMPORT EXCEL - SCRITTURA SU SUPABASE
// ========================================
async function confirmListinoImport() {
    const pianoCtrl = listinoImportPlan;
    const conMacchine = pianoCtrl ? pianoCtrl.cancellati.filter(a => listinoMacchineInCasa(a.id) > 0).length : 0;
    if (conMacchine && !window.confirm(conMacchine + (conMacchine === 1 ? ' articolo che va' : ' articoli che vanno') +
        ' in "Articoli cancellati" ' + (conMacchine === 1 ? 'ha' : 'hanno') + ' macchine in Inventario Macchine.\n\nConfermare lo stesso l\'import?')) return;
    const piano = listinoImportPlan;
    if (!piano || (piano.errori && piano.errori.length > 0)) return;

    const btn = document.getElementById('listino-import-conferma');
    const btnAnnulla = document.getElementById('listino-import-annulla');
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '&#8987; Importazione in corso...';
    }
    if (btnAnnulla) btnAnnulla.disabled = true;

    const utente = currentUser ? currentUser.email : null;
    const idPerChiave = {};

    try {
        // 1. Inserisce i nuovi e aggiorna gli esistenti (a blocchi)
        for (let i = 0; i < piano.upserts.length; i += 200) {
            const blocco = piano.upserts.slice(i, i + 200).map(listinoTogliCodiceArticoloSeManca);
            const { data, error } = await supabaseClient
                .from('listino_articoli')
                .upsert(blocco, { onConflict: 'chiave' })
                .select('id, chiave');
            if (error) throw error;
            (data || []).forEach(d => { idPerChiave[d.chiave] = d.id; });
        }
        // 1bis. Articoli rinominati (v8.8.3): aggiorno l'articolo esistente, con il nome nuovo
        for (const rn of (piano.rinomine || [])) {
            const { error } = await supabaseClient.from('listino_articoli')
                .update(listinoTogliCodiceArticoloSeManca(Object.assign({}, rn.dati))).eq('id', rn.id);
            if (error) throw error;
            idPerChiave[rn.dati.chiave] = rn.id;
        }

        // 2. Storico netti
        const storico = piano.storico
            .filter(s => idPerChiave[s.chiave])
            .map(s => ({
                articolo_id: idPerChiave[s.chiave],
                modello: s.modello,
                netto: s.netto,
                note: s.note,
                origine: s.origine,
                utente: utente
            }));
        for (let i = 0; i < storico.length; i += 500) {
            const { error } = await supabaseClient
                .from('listino_storico_netti')
                .insert(storico.slice(i, i + 500));
            if (error) throw error;
        }

        // 3. Articoli non piu' presenti nel file -> cancellati
        const idCancellati = piano.cancellati.map(a => a.id);
        const adesso = new Date().toISOString();
        for (let i = 0; i < idCancellati.length; i += 200) {
            const { error } = await supabaseClient
                .from('listino_articoli')
                .update({ attivo: false, data_cancellazione: adesso })
                .in('id', idCancellati.slice(i, i + 200));
            if (error) throw error;
        }
    } catch (error) {
        console.error('Errore import listino:', error);
        await showCustomAlert(
            'L\'import si &#232; interrotto per un errore:<br><br><strong>' + listinoEsc(error.message) + '</strong><br><br>' +
            'Ricarica il file e riprova: l\'anteprima ti mostrer&#224; cosa manca ancora.',
            'Errore Import',
            '&#10060;'
        );
        cancelListinoImport();
        await loadListino();
        return;
    }

    const messaggio =
        'Nuovi articoli: <strong>' + piano.nuovi.length + '</strong><br>' +
        'Netti cambiati: <strong>' + piano.nettiCambiati.length + '</strong><br>' +
        'Altre modifiche: <strong>' + piano.aggiornati.length + '</strong><br>' +
        'Ripristinati: <strong>' + piano.riattivati.length + '</strong><br>' +
        ((piano.rinominati || []).length ? 'Rinominati: <strong>' + piano.rinominati.length + '</strong><br>' : '') +
        'Spostati in cancellati: <strong>' + piano.cancellati.length + '</strong>';

    // Notifica (campanella + Telegram): un solo messaggio di riepilogo
    listinoRegistraNotifica('IMPORT', 'Import Excel: ' + (listinoImportFileName || 'file'), listinoNotRigheImport(piano), null);

    cancelListinoImport();
    listinoStoricoCaricato = false; // lo storico verra' ricaricato quando si apre la scheda
    await loadListino();
    await showCustomAlert(messaggio, 'Import Completato', '&#10004;');
    switchListinoTab('elenco');
    // Proposte di collegamento con i listini fornitori (listini-fornitori-functions.js)
    if (typeof lfDopoImportListino === 'function') lfDopoImportListino();
}

// ========================================
// DOWNLOAD LISTINO IN EXCEL
// ========================================
// Il file scaricato ha: prima riga bloccata, filtri su tutte le colonne,
// intestazioni colorate e prezzi in formato euro (libreria ExcelJS, caricata
// solo quando serve). Se ExcelJS non si carica, scarica comunque il file
// con i filtri (senza riga bloccata).
const LISTINO_EXCELJS_URL = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
const LISTINO_COLONNE_LARGHE = ['note', 'note_1', 'note_2', 'note_3', 'scadenza_promo', 'vendita_no_promo'];

function listinoCaricaExcelJS() {
    return new Promise((resolve, reject) => {
        if (window.ExcelJS) return resolve(window.ExcelJS);
        const script = document.createElement('script');
        script.src = LISTINO_EXCELJS_URL;
        script.onload = () => window.ExcelJS ? resolve(window.ExcelJS) : reject(new Error('ExcelJS non disponibile'));
        script.onerror = () => reject(new Error('Impossibile caricare ExcelJS'));
        document.head.appendChild(script);
    });
}

function listinoRigheExport() {
    return listinoOrdina(listinoArticoli.filter(a => a.attivo)).map(a =>
        LISTINO_CAMPI.map(({ campo }) => {
            const v = a[campo];
            if (v === null || v === undefined || v === '') return null;
            if (campo === 'codice_barre' || campo === 'codice_articolo') return String(v); // testo: Excel non lo trasforma in 8,01E+12
            if (LISTINO_CAMPI_NUMERICI.indexOf(campo) !== -1) return Number(v);
            if (LISTINO_CAMPI_VENDITA_TESTO.indexOf(campo) !== -1 && /^-?\d+(\.\d+)?$/.test(String(v))) return Number(v);
            return v;
        })
    );
}

function listinoNomeFileExport() {
    const oggi = new Date();
    const data = oggi.getFullYear() + '-' + String(oggi.getMonth() + 1).padStart(2, '0') + '-' + String(oggi.getDate()).padStart(2, '0');
    return 'LISTINO_AGRIMACCH_' + data + '.xlsx';
}

async function listinoCreaExcelFormattato(ExcelJS, righe) {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Elenco_attrezzi', {
        views: [{ state: 'frozen', xSplit: 0, ySplit: 1 }]
    });

    ws.columns = LISTINO_CAMPI.map(({ campo, titolo }) => ({
        header: titolo,
        key: campo,
        width: LISTINO_COLONNE_LARGHE.indexOf(campo) !== -1 ? 26 : (campo === 'attrezzo' || campo === 'modello' || campo === 'codice_barre' || campo === 'codice_articolo' ? 20 : 15)
    }));

    righe.forEach(r => ws.addRow(r));

    // Intestazione: grassetto, sfondo verde, testo bianco
    const intestazione = ws.getRow(1);
    intestazione.height = 22;
    intestazione.eachCell(cell => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF688E53' } };
        cell.alignment = { vertical: 'middle' };
    });

    // Codice a barre: colonna in formato testo (anche per i codici scritti dopo in Excel)
    const iCodice = LISTINO_CAMPI.findIndex(c => c.campo === 'codice_barre');
    if (iCodice !== -1) ws.getColumn(iCodice + 1).numFmt = '@';
    const iCodArt = LISTINO_CAMPI.findIndex(c => c.campo === 'codice_articolo');
    if (iCodArt !== -1) ws.getColumn(iCodArt + 1).numFmt = '@';

    // Prezzi in formato euro
    const formatoEuro = '#,##0.00 "€"';
    LISTINO_CAMPI.forEach(({ campo }, i) => {
        if (LISTINO_CAMPI_NUMERICI.indexOf(campo) !== -1 || LISTINO_CAMPI_VENDITA_TESTO.indexOf(campo) !== -1) {
            ws.getColumn(i + 1).numFmt = formatoEuro;
        }
    });

    // Filtri su tutte le colonne
    ws.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: 1, column: LISTINO_CAMPI.length }
    };

    return wb.xlsx.writeBuffer();
}

function listinoScaricaBlob(blob, nomeFile) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = nomeFile;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function downloadListinoExcel() {
    const righe = listinoRigheExport();
    if (righe.length === 0) {
        showCustomAlert('Il listino &#232; vuoto: non c\'&#232; nulla da scaricare.', 'Attenzione', '&#9888;&#65039;');
        return;
    }

    const btn = document.getElementById('listino-btn-download');
    const testoBtn = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '&#8987; Preparazione file...';
    }

    try {
        const ExcelJS = await listinoCaricaExcelJS();
        const buffer = await listinoCreaExcelFormattato(ExcelJS, righe);
        listinoScaricaBlob(
            new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
            listinoNomeFileExport()
        );
    } catch (error) {
        // Riserva: file semplice con i filtri (senza riga bloccata)
        console.log('ExcelJS non disponibile, uso il file semplice:', error);
        const ws = XLSX.utils.aoa_to_sheet([LISTINO_CAMPI.map(c => c.titolo)].concat(righe));
        ws['!cols'] = LISTINO_CAMPI.map(({ campo }) => ({ wch: LISTINO_COLONNE_LARGHE.indexOf(campo) !== -1 ? 24 : 14 }));
        ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: righe.length, c: LISTINO_CAMPI.length - 1 } }) };
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Elenco_attrezzi');
        XLSX.writeFile(wb, listinoNomeFileExport());
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = testoBtn;
        }
    }
}

// ========================================
// MODIFICA / NUOVO / CANCELLA / RIPRISTINA DALL'APP
// ========================================
// Regola: prima di lavorare sull'Excel scaricare sempre il listino aggiornato,
// cosi' le modifiche fatte dall'app non vengono sovrascritte dal file.
let listinoArticoloInModifica = null; // null = nuovo articolo

const LISTINO_CAMPI_FORM = [
    'attrezzo', 'marchio', 'alimentazione', 'tipologia_alimentazione', 'modello', 'note',
    'netto_1', 'note_1', 'vendita_promo', 'scadenza_promo', 'vendita_scatola', 'vendita_no_promo', 'listino',
    'codice_barre', 'codice_articolo'
];

function listinoFormEl(campo) {
    return document.getElementById('listino-edit-' + campo.replace(/_/g, '-'));
}

function listinoNumeroPerForm(v) {
    if (v === null || v === undefined || v === '') return '';
    return String(v).replace('.', ',');
}

function popolaSuggerimentiListino() {
    // Suggerimenti (menu a tendina sui campi) presi dai valori gia' presenti nel listino
    [['attrezzo', 'listino-sugg-attrezzo'], ['marchio', 'listino-sugg-marchio'],
     ['alimentazione', 'listino-sugg-alimentazione'], ['tipologia_alimentazione', 'listino-sugg-tipologia']]
        .forEach(([campo, id]) => {
            const lista = document.getElementById(id);
            if (!lista) return;
            const valori = [...new Set(listinoArticoli.map(a => a[campo]).filter(Boolean))].sort(listinoConfronta);
            lista.innerHTML = valori.map(v => '<option value="' + listinoEsc(v) + '"></option>').join('');
        });
}

function openListinoEdit(id) {
    const a = id ? listinoArticoli.find(x => x.id === id) : null;
    if (id && !a) return;
    listinoArticoloInModifica = a;

    popolaSuggerimentiListino();

    document.getElementById('listino-edit-titolo').innerHTML = a ? '&#9997;&#65039; Modifica articolo' : '&#10133; Nuovo articolo';

    LISTINO_CAMPI_FORM.forEach(campo => {
        const el = listinoFormEl(campo);
        if (!el) return;
        const v = a ? a[campo] : null;
        if (campo === 'netto_1' || campo === 'listino' ||
            (LISTINO_CAMPI_VENDITA_TESTO.indexOf(campo) !== -1 && /^-?\d+(\.\d+)?$/.test(String(v)))) {
            el.value = listinoNumeroPerForm(v);
        } else {
            el.value = v || '';
        }
    });

    // Netti precedenti: solo lettura (li gestisce l'app con lo scalamento)
    const precedenti = document.getElementById('listino-edit-precedenti');
    if (a && (a.netto_2 !== null || a.netto_3 !== null)) {
        precedenti.innerHTML =
            '<strong>Netti precedenti</strong> (si aggiornano da soli quando cambi il netto 1)<br>' +
            'Netto 2: ' + listinoFormatEuro(a.netto_2) + (a.note_2 ? ' (' + listinoEsc(a.note_2) + ')' : '') + '<br>' +
            'Netto 3: ' + listinoFormatEuro(a.netto_3) + (a.note_3 ? ' (' + listinoEsc(a.note_3) + ')' : '');
        precedenti.classList.remove('hidden');
    } else {
        precedenti.innerHTML = '';
        precedenti.classList.add('hidden');
    }

    document.getElementById('listino-edit-cancella').classList.toggle('hidden', !a);
    document.getElementById('listino-edit-modal').classList.remove('hidden');
}

function closeListinoEdit() {
    document.getElementById('listino-edit-modal').classList.add('hidden');
    listinoArticoloInModifica = null;
    // Se nel frattempo un altro utente ha modificato il listino, ricarico adesso
    if (listinoDaAggiornare) {
        listinoDaAggiornare = false;
        listinoAggiornaDaRemoto();
    }
}

async function saveListinoEdit(e) {
    e.preventDefault();
    const a = listinoArticoloInModifica;
    const dati = {};
    const errori = [];

    LISTINO_CAMPI_FORM.forEach(campo => {
        const el = listinoFormEl(campo);
        const grezzo = el ? el.value : '';
        if (campo === 'netto_1' || campo === 'listino') {
            const n = listinoParseNumero(grezzo);
            if (typeof n === 'number' && isNaN(n)) {
                errori.push((campo === 'netto_1' ? 'Netto 1' : 'Listino') + ' non &#232; un numero valido');
                dati[campo] = null;
            } else {
                dati[campo] = n;
            }
        } else if (campo === 'codice_barre') {
            dati[campo] = listinoPulisciCodiceBarre(grezzo);
        } else if (LISTINO_CAMPI_VENDITA_TESTO.indexOf(campo) !== -1) {
            const n = listinoParseNumero(grezzo);
            dati[campo] = (typeof n === 'number' && !isNaN(n)) ? String(n) : listinoPulisciTesto(grezzo);
        } else {
            dati[campo] = listinoPulisciTesto(grezzo);
        }
    });

    listinoTogliCodiceArticoloSeManca(dati);
    if (!dati.attrezzo) errori.push('Inserisci l\'attrezzo');
    if (!dati.modello && !dati.note) errori.push('Inserisci almeno il modello (o le note)');

    dati.chiave = listinoChiave(dati.marchio, dati.modello, dati.note);
    const doppione = listinoArticoli.find(x => x.chiave === dati.chiave && (!a || x.id !== a.id));
    if (doppione) {
        errori.push('Esiste gi&#224; un articolo con stesso marchio, modello e note' +
            (doppione.attivo ? '' : ' (&#232; tra gli articoli cancellati: ripristinalo da l&#236;)'));
    }
    if (dati.codice_barre) {
        const stessoCodice = listinoArticoli.find(x => listinoStessoCodiceBarre(x.codice_barre, dati.codice_barre) && (!a || x.id !== a.id));
        if (stessoCodice) {
            errori.push('Il codice a barre ' + listinoEsc(dati.codice_barre) + ' &#232; gi&#224; di <strong>' +
                listinoEsc(listinoNotNome(stessoCodice)) + '</strong>' + (stessoCodice.attivo ? '' : ' (tra gli articoli cancellati)'));
        }
    }

    if (errori.length > 0) {
        await showCustomAlert(errori.join('<br>'), 'Controlla i dati', '&#9888;&#65039;');
        return;
    }

    const utente = currentUser ? currentUser.email : null;
    const storico = [];
    let notifica = null; // { tipo, righe, articolo } da registrare dopo il salvataggio
    let idSalvato = a ? a.id : null; // serve all'inventario macchine (articolo creato dal carico)
    const btn = document.getElementById('listino-edit-salva');
    btn.disabled = true;

    try {
        if (!a) {
            // NUOVO ARTICOLO
            const nuovo = Object.assign({ netto_2: null, note_2: null, netto_3: null, note_3: null, attivo: true, data_cancellazione: null }, dati);
            const { data, error } = await supabaseClient.from('listino_articoli').insert([nuovo]).select('id').single();
            if (error) throw error;
            idSalvato = data.id;
            if (dati.netto_1 !== null) {
                storico.push({ articolo_id: data.id, modello: dati.modello, netto: dati.netto_1, note: dati.note_1, origine: 'NUOVO ARTICOLO', utente: utente });
            }
            const articoloNuovo = Object.assign({}, nuovo, { id: data.id });
            notifica = { tipo: 'NUOVO', righe: listinoNotRigheNuovo(articoloNuovo), articolo: articoloNuovo };
        } else {
            // MODIFICA: se il netto 1 cambia scala netto 1 -> 2 -> 3, come con l'Excel
            const agg = Object.assign({}, dati);
            if (dati.netto_1 !== null && a.netto_1 !== null && a.netto_1 !== undefined && !listinoStessoNumero(a.netto_1, dati.netto_1)) {
                agg.netto_3 = a.netto_2;
                agg.note_3 = a.note_2;
                agg.netto_2 = a.netto_1;
                agg.note_2 = a.note_1;
                storico.push({ articolo_id: a.id, modello: dati.modello, netto: dati.netto_1, note: dati.note_1, origine: 'MODIFICA APP', utente: utente });
            } else if (dati.netto_1 !== null && (a.netto_1 === null || a.netto_1 === undefined)) {
                storico.push({ articolo_id: a.id, modello: dati.modello, netto: dati.netto_1, note: dati.note_1, origine: 'MODIFICA APP', utente: utente });
            } else if (dati.netto_1 === null && a.netto_1 !== null && a.netto_1 !== undefined) {
                // Netto 1 cancellato dal campo: si tiene quello attuale
                agg.netto_1 = a.netto_1;
            }
            const { error } = await supabaseClient.from('listino_articoli').update(agg).eq('id', a.id);
            if (error) throw error;

            const articoloDopo = Object.assign({}, a, agg);
            const differenze = listinoNotDifferenze(a, articoloDopo);
            if (differenze.length > 0) {
                notifica = { tipo: 'MODIFICA', righe: differenze, articolo: articoloDopo };
            }
        }

        if (storico.length > 0) {
            const { error } = await supabaseClient.from('listino_storico_netti').insert(storico);
            if (error) throw error;
        }
    } catch (error) {
        console.error('Errore salvataggio articolo listino:', error);
        btn.disabled = false;
        const doppioCodice = error && error.code === '23505' && String(error.message || '').indexOf('codice_barre') !== -1;
        await showCustomAlert(doppioCodice
            ? 'Questo codice a barre &#232; gi&#224; di un altro articolo (forse appena salvato da un collega).<br>Ricarica la pagina e controlla.'
            : 'Errore durante il salvataggio:<br>' + listinoEsc(error.message), 'Errore', '&#10060;');
        return;
    }

    // Notifica (campanella + Telegram). Se non e' cambiato nulla non si manda niente.
    if (notifica) {
        listinoRegistraNotifica(notifica.tipo, listinoNotNome(notifica.articolo), notifica.righe, notifica.articolo);
    }

    btn.disabled = false;
    closeListinoEdit();
    listinoStoricoCaricato = false;
    await loadListino();
    listinoRidisegnaSezioniCollegate();
    // Se l'articolo e' stato creato dal carico dell'inventario macchine, lo seleziona li'
    if (typeof macDopoSalvataggioListino === 'function') macDopoSalvataggioListino(idSalvato, !a);
    // Se l'articolo e' stato creato da Listini Fornitori ("Crea"), lo collega li'
    if (typeof lfDopoSalvataggioListino === 'function') lfDopoSalvataggioListino(idSalvato, !a);
    // Se l'articolo e' stato creato dal Carico a raffica, sistema le scatole li'
    if (typeof rafDopoSalvataggioListino === 'function') rafDopoSalvataggioListino(idSalvato, !a);
    await showCustomAlert(
        (a ? 'Articolo modificato.' : 'Articolo aggiunto.') +
        '<br><br>Ricorda: prima di lavorare sul tuo Excel scarica il listino aggiornato dalla scheda Import Excel.',
        'Salvato', '&#10004;'
    );
    // Articolo nuovo creato a mano: Listini Fornitori propone di collegarlo (se lo trova nei listini dei fornitori)
    if (typeof lfDopoAvvisoSalvataggio === 'function') lfDopoAvvisoSalvataggio();
}

async function spostaInCancellatiListino() {
    const a = listinoArticoloInModifica;
    if (!a) return;
    const nome = [a.marchio, a.modello, a.note].filter(Boolean).join(' ');
    if (!window.confirm('Spostare "' + nome + '" negli articoli cancellati?\n\nPotrai ripristinarlo in qualsiasi momento.')) return;

    const { error } = await supabaseClient
        .from('listino_articoli')
        .update({ attivo: false, data_cancellazione: new Date().toISOString() })
        .eq('id', a.id);
    if (error) {
        await showCustomAlert('Errore:<br>' + listinoEsc(error.message), 'Errore', '&#10060;');
        return;
    }
    listinoRegistraNotifica('CANCELLATO', listinoNotNome(a), [], a);
    closeListinoEdit();
    await loadListino();
}

async function ripristinaListino(id) {
    const a = listinoArticoli.find(x => x.id === id);
    if (!a) return;
    const { error } = await supabaseClient
        .from('listino_articoli')
        .update({ attivo: true, data_cancellazione: null })
        .eq('id', id);
    if (error) {
        await showCustomAlert('Errore:<br>' + listinoEsc(error.message), 'Errore', '&#10060;');
        return;
    }
    listinoRegistraNotifica('RIPRISTINATO', listinoNotNome(a), [], a);
    await loadListino();
}

// ---------- Elimina per sempre (v8.9.0, solo admin, script supabase/listino-elimina-definitivo.sql) ----------
function listinoPuoEliminareDefinitivo() {
    return typeof currentUserRole !== 'undefined' && currentUserRole === 'admin';
}

async function eliminaDefinitivoListino(id) {
    const a = listinoArticoli.find(x => x.id === id);
    if (!a || a.attivo || !listinoPuoEliminareDefinitivo()) return;
    if (!window.confirm('Eliminare PER SEMPRE "' + listinoNotNome(a) + '"?\n\nSi cancella anche il suo storico dei netti. Non si pu\u00F2 annullare.')) return;
    const { data, error } = await supabaseClient.rpc('listino_elimina_definitivo', { p_id: id });
    if (error) {
        const manca = /listino_elimina_definitivo|schema cache|does not exist/i.test(error.message || '');
        await showCustomAlert(manca
            ? 'Per usare questa funzione esegui una volta su Supabase lo script <strong>supabase/listino-elimina-definitivo.sql</strong>.'
            : 'Non eliminato:<br>' + listinoEsc(error.message), 'Elimina per sempre', '&#10060;');
        return;
    }
    const esito = String(data || '');
    if (esito.indexOf('MACCHINE:') === 0) {
        await showCustomAlert('Non si pu&ograve; eliminare: ha <strong>' + esito.split(':')[1] + '</strong> macchine in Inventario Macchine (anche consegnate). ' +
            'Resta tra gli articoli cancellati.', 'Elimina per sempre', '&#9888;&#65039;');
        return;
    }
    if (esito.indexOf('COMPONENTE:') === 0) {
        await showCustomAlert('Non si pu&ograve; eliminare: &egrave; un componente di ' + esito.split(':')[1] + ' set. Toglilo prima dai set.', 'Elimina per sempre', '&#9888;&#65039;');
        return;
    }
    await loadListino();
    showCustomAlert('&quot;' + listinoEsc(listinoNotNome(a)) + '&quot; eliminato per sempre.', 'Elimina per sempre', '&#10004;');
}

// ========================================
// STORICO NETTI (tutti i netti e le note, per macchina)
// ========================================
let listinoStorico = [];
let listinoStoricoCaricato = false;
let listinoStoricoSearchTimeout = null;

const LISTINO_ORIGINI = {
    'IMPORT INIZIALE': 'Import iniziale',
    'AGGIORNAMENTO': 'Aggiornamento',
    'NUOVO ARTICOLO': 'Nuovo articolo',
    'MODIFICA APP': 'Modifica da app',
    'CARICO MACCHINE': 'Carico macchine (Excel)'
};

function listinoOrigineTesto(origine) {
    return LISTINO_ORIGINI[origine] || origine || '-';
}

function listinoDataBreve(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
}

function listinoEuroTesto(n) {
    if (n === null || n === undefined || n === '') return '-';
    return '€ ' + Number(n).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function listinoTitoloArticolo(a) {
    return [a.attrezzo, a.marchio, a.modello, a.note].filter(Boolean).join(' - ') || 'ARTICOLO';
}

async function loadListinoStorico() {
    const container = document.getElementById('listino-storico-container');
    if (container) {
        container.innerHTML = '<div class="card"><p style="text-align:center">&#8987; Caricamento storico netti...</p></div>';
    }
    try {
        if (!listinoCaricato) {
            listinoArticoli = await listinoFetchAll('listino_articoli');
            listinoCaricato = true;
        }
        listinoStorico = await listinoFetchAll('listino_storico_netti');
        listinoStoricoCaricato = true;
    } catch (error) {
        console.error('Errore caricamento storico netti:', error);
        if (container) {
            container.innerHTML = '<div class="card"><p style="text-align:center">&#10060; Errore caricamento storico: ' +
                listinoEsc(error.message) + '</p></div>';
        }
        return;
    }
    renderListinoStorico();
}

// Raggruppa lo storico per macchina, applicando la ricerca della scheda Storico
function listinoStoricoGruppi() {
    const searchEl = document.getElementById('listino-storico-search');
    const ricerca = listinoPulisciTesto(searchEl ? searchEl.value : '') || '';

    const articoliPerId = new Map();
    listinoArticoli.forEach(a => articoliPerId.set(a.id, a));

    const perArticolo = new Map();
    listinoStorico.forEach(s => {
        if (!perArticolo.has(s.articolo_id)) perArticolo.set(s.articolo_id, []);
        perArticolo.get(s.articolo_id).push(s);
    });

    const gruppi = [];
    perArticolo.forEach((voci, id) => {
        const articolo = articoliPerId.get(id) || { id: id, modello: voci[0].modello, attivo: true };
        if (!listinoCorrispondeRicerca(articolo, ricerca)) return;
        // Dal piu' recente al piu' vecchio
        voci.sort((x, y) => y.id - x.id);
        gruppi.push({ articolo: articolo, voci: voci });
    });

    const ordinati = listinoOrdina(gruppi.map(g => g.articolo));
    const posizione = new Map();
    ordinati.forEach((a, i) => posizione.set(a.id, i));
    gruppi.sort((a, b) => posizione.get(a.articolo.id) - posizione.get(b.articolo.id));
    return gruppi;
}

function renderListinoStorico() {
    const container = document.getElementById('listino-storico-container');
    const conteggio = document.getElementById('listino-storico-count');
    if (!container) return;

    if (listinoStorico.length === 0) {
        if (conteggio) conteggio.textContent = '';
        container.innerHTML = '<div class="card"><p style="text-align:center">Lo storico &#232; vuoto: si riempie a ogni caricamento del file Excel.</p></div>';
        return;
    }

    const gruppi = listinoStoricoGruppi();
    const totaleVoci = gruppi.reduce((s, g) => s + g.voci.length, 0);
    if (conteggio) {
        conteggio.textContent = gruppi.length + (gruppi.length === 1 ? ' macchina' : ' macchine') +
            ' · ' + totaleVoci + ' netti registrati';
    }

    if (gruppi.length === 0) {
        container.innerHTML = '<div class="card"><p style="text-align:center">Nessuna macchina trovata</p></div>';
        return;
    }

    let html = '';
    gruppi.forEach(g => {
        const a = g.articolo;
        let righe = '';
        g.voci.forEach(v => {
            righe +=
                '<tr>' +
                '<td>' + listinoDataBreve(v.data_registrazione) + '</td>' +
                '<td class="listino-col-netto"><span class="netto-val">' + listinoFormatEuro(v.netto) + '</span></td>' +
                '<td class="listino-col-note"><span class="netto-val">' + listinoVal(v.note) + '</span></td>' +
                '<td class="listino-col-note">' + listinoEsc(listinoOrigineTesto(v.origine)) + '</td>' +
                '</tr>';
        });

        html +=
            '<div class="listino-gruppo listino-storico-gruppo">' +
                '<div class="listino-gruppo-header">' +
                    '<h3 class="listino-storico-titolo">' +
                        listinoEsc(a.attrezzo || '') + (a.attrezzo ? ' &middot; ' : '') +
                        listinoEsc(a.marchio || '') + ' <strong>' + listinoVal(a.modello || a.note) + '</strong>' +
                        (a.note && a.modello ? ' <span class="listino-storico-note">' + listinoEsc(a.note) + '</span>' : '') +
                        (a.attivo === false ? ' <span class="listino-badge-cancellato">CANCELLATO</span>' : '') +
                    '</h3>' +
                    '<span class="listino-gruppo-count">' + g.voci.length + (g.voci.length === 1 ? ' netto' : ' netti') + '</span>' +
                '</div>' +
                '<div class="table-container">' +
                    '<table class="listino-table listino-table-storico">' +
                        '<thead><tr><th>Data</th>' +
                        '<th class="listino-th-netto">Netto</th>' +
                        '<th>Note</th><th>Origine</th></tr></thead>' +
                        '<tbody>' + righe + '</tbody>' +
                    '</table>' +
                '</div>' +
            '</div>';
    });

    container.innerHTML = html;
    applicaVisibilitaNetti();
}

// Scarica lo storico (quello visibile con la ricerca attuale) come file di testo
function downloadStoricoTxt() {
    const gruppi = listinoStoricoGruppi();
    if (gruppi.length === 0) {
        showCustomAlert('Non c\'&#232; nessun netto da esportare.', 'Attenzione', '&#9888;&#65039;');
        return;
    }

    const adesso = new Date();
    const righe = [
        'AGRIDESK - STORICO NETTI LISTINO VENDITE',
        'Generato il ' + adesso.toLocaleString('it-IT'),
        'Macchine: ' + gruppi.length,
        ''
    ];

    gruppi.forEach(g => {
        righe.push('='.repeat(78));
        righe.push(listinoTitoloArticolo(g.articolo) + (g.articolo.attivo === false ? '   [CANCELLATO]' : ''));
        righe.push('-'.repeat(78));
        righe.push('  ' + 'DATA'.padEnd(10) + '  ' + 'NETTO'.padStart(14) + '  ' + 'NOTE'.padEnd(30) + '  ORIGINE');
        g.voci.forEach(v => {
            righe.push('  ' + listinoDataBreve(v.data_registrazione).padEnd(10) + '  ' +
                listinoEuroTesto(v.netto).padStart(14) + '  ' +
                String(v.note || '-').padEnd(30) + '  ' + listinoOrigineTesto(v.origine));
        });
        righe.push('');
    });

    const testo = '﻿' + righe.join('\r\n');
    const blob = new Blob([testo], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const data = adesso.getFullYear() + '-' + String(adesso.getMonth() + 1).padStart(2, '0') + '-' + String(adesso.getDate()).padStart(2, '0');
    link.href = url;
    link.download = 'STORICO_NETTI_' + data + '.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// Stampa / PDF dello storico: documento nello stile dei report (si apre in una nuova scheda)
function stampaStorico() {
    const gruppi = listinoStoricoGruppi();
    if (gruppi.length === 0) {
        showCustomAlert('Non c\'&#232; nessun netto da stampare.', 'Attenzione', '&#9888;&#65039;');
        return;
    }
    const voci = gruppi.reduce((n, g) => n + g.voci.length, 0);
    const doc = {
        titolo: 'Storico netti listino vendite',
        sottotitolo: 'AGRIDESK &middot; creato il ' + rptOggiTesto(),
        kpi: [
            { e: 'Macchine', v: gruppi.length },
            { e: 'Netti registrati', v: voci }
        ],
        sezioni: gruppi.map(g => ({
            titolo: listinoEsc(listinoTitoloArticolo(g.articolo)) + (g.articolo.attivo === false ? ' (CANCELLATO)' : ''),
            piccola: true,
            colonne: [{ t: 'Data', w: '16%' }, { t: 'Netto', num: true, w: '16%' }, { t: 'Note' }, { t: 'Origine', w: '26%' }],
            righe: g.voci.map(v => [
                listinoDataBreve(v.data_registrazione),
                listinoFormatEuro(v.netto),
                listinoVal(v.note),
                listinoEsc(listinoOrigineTesto(v.origine))
            ])
        }))
    };
    const oggi = new Date();
    const data = oggi.getFullYear() + '-' + String(oggi.getMonth() + 1).padStart(2, '0') + '-' + String(oggi.getDate()).padStart(2, '0');
    pdfApriInScheda(() => rptCreaPdfBlob(doc), 'STORICO NETTI ' + data + '.pdf');
}

// ========================================
// NOTIFICHE LISTINO (campanella in app + Telegram)
// ----------------------------------------
// Ogni modifica al listino (modifica articolo, nuovo, cancellato, ripristinato,
// import Excel) salva una riga nella tabella listino_notifiche.
// - Campanella in alto: numerino con le modifiche fatte da ALTRI utenti
//   che non hai ancora visto. Si aggiorna da sola (tempo reale di Supabase).
// - Telegram: subito dopo il salvataggio l'app chiama la funzione Supabase
//   "notifica-telegram", che manda il messaggio al gruppo. Il token del bot
//   sta solo su Supabase, mai nell'app.
// - "Gia' viste": data dell'ultima notifica vista, salvata nel browser e
//   sull'account (user_metadata.listinoNotificheLette), cosi' vale su tutti i dispositivi.
// Se le notifiche non funzionano (tabella mancante, Telegram non configurato)
// il listino continua a funzionare normalmente: gli errori finiscono solo in console.
// ========================================
let listinoNotifiche = [];               // ultime notifiche caricate (dalla piu' recente)
let listinoNotificheNonLette = 0;
let listinoNotificheAvviate = false;
let listinoNotificheCanale = null;
let listinoNotificheToastTimer = null;
let listinoNotificheLetteAllApertura = null;
let listinoDaAggiornare = false;          // modifica arrivata mentre la finestra di modifica era aperta

const LISTINO_NOTIFICHE_MAX = 50;
const LISTINO_NOTIFICHE_RIGHE_MAX = 300;
const LISTINO_NOTIFICHE_RIGHE_VISIBILI = 4;
const LISTINO_NOT_FRECCIA = ' \u2192 ';
const LISTINO_NOT_DATA_ZERO = '1970-01-01T00:00:00.000Z';

const LISTINO_NOTIFICHE_ICONE = {
    MODIFICA: '&#9999;&#65039;',
    NUOVO: '&#10133;',
    CANCELLATO: '&#128465;&#65039;',
    RIPRISTINATO: '&#9851;&#65039;',
    IMPORT: '&#128194;',
    SOTTOSOGLIA_CONSUMABILI: '&#9888;&#65039;',
    ESAURITO_CONSUMABILI: '&#128683;',
    ESAURITO_RICAMBI: '&#128683;',
    SOTTOSOGLIA_SCORTE: '&#9888;&#65039;',
    SOTTOSOGLIA_FURGONE: '&#128656;'
};

const LISTINO_NOTIFICHE_TIPI = {
    MODIFICA: 'Modifica',
    NUOVO: 'Nuovo articolo',
    CANCELLATO: 'Spostato nei cancellati',
    RIPRISTINATO: 'Ripristinato',
    IMPORT: 'Import Excel',
    SOTTOSOGLIA_CONSUMABILI: 'Sotto soglia - consumabili e ricambi',
    ESAURITO_CONSUMABILI: 'Esaurito - consumabili e ricambi',
    ESAURITO_RICAMBI: 'Esaurito - scorte',
    SOTTOSOGLIA_SCORTE: 'Sotto soglia - scorte',
    SOTTOSOGLIA_FURGONE: 'Furgone da ricaricare'
};

const LISTINO_NOTIFICHE_AZIONI = {
    MODIFICA: 'ha modificato',
    NUOVO: 'ha aggiunto',
    CANCELLATO: 'ha spostato nei cancellati',
    RIPRISTINATO: 'ha ripristinato',
    IMPORT: 'ha caricato un Excel'
};

// ---------- Notifiche magazzino (promemoria ordini) ----------
// Consumabili e Ricambi e Scorte: quando un articolo scende sotto la soglia minima e quando finisce
// (dic 2026, Ordini Ricambi fase 4: anche le Scorte hanno la loro soglia).
// Ordini Ricambi fase 4: nasce anche una PROPOSTA d'ordine da confermare nel libro del fornitore
// (orProponiSottoSoglia in ordini-ricambi-libro.js) e il messaggio dice se e' gia' in ordine.
// Scattano solo nel momento in cui si supera il limite, non a ogni scarico successivo.
const MAGAZZINO_TIPI_SCORTE = {
    SOTTOSOGLIA_CONSUMABILI: { sezione: 'consumabili', testo: 'Sotto soglia: da ordinare' },
    ESAURITO_CONSUMABILI: { sezione: 'consumabili', testo: 'Esaurito: da ordinare' },
    ESAURITO_RICAMBI: { sezione: 'ricambi', testo: 'Ricambio esaurito: da ordinare' },
    SOTTOSOGLIA_SCORTE: { sezione: 'ricambi', testo: 'Scorte sotto soglia: da ordinare' },
    // v8.1.0: magazzino esterno mezzi (mezzi-functions.js, mzControllaSoglia)
    SOTTOSOGLIA_FURGONE: { sezione: 'mezzi', testo: 'Furgone: da ricaricare' }
};

function magazzinoENotificaScorta(tipo) {
    return Object.prototype.hasOwnProperty.call(MAGAZZINO_TIPI_SCORTE, tipo);
}

// prima / dopo = l'articolo prima e dopo il salvataggio (servono quantita, soglia_minima, nome, codice)
function magazzinoNotificaScorta(sezione, prima, dopo) {
    try {
        if (!prima || !dopo) return;
        const qPrima = Number(prima.quantita) || 0;
        const qDopo = Number(dopo.quantita) || 0;
        let tipo = null;

        if (qPrima > 0 && qDopo <= 0) {
            tipo = sezione === 'ricambi' ? 'ESAURITO_RICAMBI' : 'ESAURITO_CONSUMABILI';
        } else if ((sezione === 'consumabili' || sezione === 'ricambi') && qDopo > 0) {
            const sogliaPrima = Number(prima.soglia_minima) || 0;
            const sogliaDopo = Number(dopo.soglia_minima) || 0;
            if (qPrima > sogliaPrima && qDopo <= sogliaDopo) tipo = sezione === 'ricambi' ? 'SOTTOSOGLIA_SCORTE' : 'SOTTOSOGLIA_CONSUMABILI';
        }
        if (!tipo) return;

        const art = Object.assign({}, prima, dopo);
        const nome = art.nome || 'ARTICOLO';
        const codice = art.codice_articolo || '';
        const righe = [
            { e: 'Magazzino', v: sezione === 'ricambi' ? 'SCORTE' : 'CONSUMABILI E RICAMBI' },
            { e: 'Codice', v: codice || '-' },
            { e: 'Quantit\u00E0 rimasta', v: String(qDopo) + ' (soglia minima ' + (Number(art.soglia_minima) || 0) + ')' }
        ];
        if (art.marca_fornitore) righe.push({ e: 'Marca', v: art.marca_fornitore });
        if (art.fornitore) righe.push({ e: 'Fornitore', v: art.fornitore });

        // Ordini Ricambi fase 4: proposta d'ordine + "gia' in ordine" nel messaggio
        const proponi = (typeof orProponiSottoSoglia === 'function' && (sezione === 'consumabili' || sezione === 'ricambi'))
            ? orProponiSottoSoglia(sezione, art) : Promise.resolve([]);
        proponi.then(extra => {
            listinoRegistraNotifica(tipo, nome + (codice ? ' (' + codice + ')' : ''), righe.concat(extra || []),
                { id: dopo.id || prima.id }, codice || nome);
        }).catch(() => {
            listinoRegistraNotifica(tipo, nome + (codice ? ' (' + codice + ')' : ''), righe, { id: dopo.id || prima.id }, codice || nome);
        });
    } catch (err) {
        console.log('Notifica scorta non registrata:', err && err.message ? err.message : err);
    }
}

// ---------- Testi delle notifiche (testo semplice, salvato nel database) ----------
function listinoNotEuro(n) {
    if (n === null || n === undefined || n === '') return '-';
    const num = Number(n);
    if (!isFinite(num)) return String(n);
    return '\u20AC ' + num.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function listinoNotValore(campo, v) {
    if (v === null || v === undefined || v === '') return '-';
    if (LISTINO_CAMPI_NUMERICI.indexOf(campo) !== -1) return listinoNotEuro(v);
    if (LISTINO_CAMPI_VENDITA_TESTO.indexOf(campo) !== -1 && /^-?\d+(\.\d+)?$/.test(String(v))) return listinoNotEuro(v);
    return String(v);
}

function listinoNotNome(a) {
    if (!a) return 'ARTICOLO';
    const nome = [a.marchio, a.modello, a.note].filter(Boolean).join(' ') || 'ARTICOLO';
    return a.attrezzo ? nome + ' (' + a.attrezzo + ')' : nome;
}

// Testo da mettere nella ricerca del listino per ritrovare l'articolo
function listinoNotCerca(a) {
    if (!a) return null;
    return [a.marchio, a.modello].filter(Boolean).join(' ') || a.note || null;
}

// Differenze tra due versioni dello stesso articolo: [{ e: etichetta, v: valore, n: netto? }]
function listinoNotDifferenze(vecchio, nuovo) {
    const righe = [];
    if (!listinoStessoNumero(vecchio.netto_1, nuovo.netto_1)) {
        righe.push({
            e: 'NETTO 1',
            v: listinoNotValore('netto_1', vecchio.netto_1) + LISTINO_NOT_FRECCIA + listinoNotValore('netto_1', nuovo.netto_1) +
                (nuovo.note_1 ? ' (' + nuovo.note_1 + ')' : ''),
            n: true
        });
    } else if (!listinoStessoTesto(vecchio.note_1, nuovo.note_1)) {
        righe.push({
            e: 'NOTE 1',
            v: listinoNotValore('note_1', vecchio.note_1) + LISTINO_NOT_FRECCIA + listinoNotValore('note_1', nuovo.note_1),
            n: true
        });
    }
    LISTINO_CAMPI.forEach(({ campo, titolo }) => {
        if (LISTINO_CAMPI_NETTI.indexOf(campo) !== -1) return;
        if (campo === 'codice_barre' || campo === 'codice_articolo') return; // codice a barre e codice articolo non generano notifiche
        if (!(campo in nuovo)) return;
        const uguale = LISTINO_CAMPI_NUMERICI.indexOf(campo) !== -1
            ? listinoStessoNumero(vecchio[campo], nuovo[campo])
            : listinoStessoTesto(vecchio[campo], nuovo[campo]);
        if (!uguale) {
            righe.push({ e: titolo, v: listinoNotValore(campo, vecchio[campo]) + LISTINO_NOT_FRECCIA + listinoNotValore(campo, nuovo[campo]) });
        }
    });
    return righe;
}

function listinoNotRigheNuovo(a) {
    const righe = [];
    if (a.netto_1 !== null && a.netto_1 !== undefined) {
        righe.push({ e: 'NETTO 1', v: listinoNotEuro(a.netto_1) + (a.note_1 ? ' (' + a.note_1 + ')' : ''), n: true });
    }
    [['vendita_promo', 'VENDITA PROMO'], ['scadenza_promo', 'SCADENZA PROMO'], ['vendita_scatola', 'VENDITA IN SCATOLA'],
     ['vendita_no_promo', 'VENDITA NO PROMO'], ['listino', 'LISTINO']].forEach(([campo, titolo]) => {
        if (a[campo] !== null && a[campo] !== undefined && a[campo] !== '') {
            righe.push({ e: titolo, v: listinoNotValore(campo, a[campo]) });
        }
    });
    return righe;
}

function listinoNotRigheImport(piano) {
    const conteggi = [
        [piano.nettiCambiati.length, 'netti cambiati'],
        [piano.nuovi.length, 'nuovi'],
        [piano.aggiornati.length, 'altre modifiche'],
        [piano.riattivati.length, 'ripristinati'],
        [(piano.rinominati || []).length, 'rinominati'],
        [piano.cancellati.length, 'cancellati']
    ].filter(c => c[0] > 0).map(c => c[0] + ' ' + c[1]);

    if (piano.primoCaricamento) {
        return [{ e: 'Primo caricamento', v: piano.nuovi.length + ' articoli importati' }];
    }

    const righe = [{ e: 'Riepilogo', v: conteggi.join(', ') || 'nessuna modifica' }];
    piano.nettiCambiati.forEach(nc => {
        righe.push({
            e: listinoNotNome(nc.riga),
            v: listinoNotEuro(nc.vecchio) + LISTINO_NOT_FRECCIA + listinoNotEuro(nc.nuovo) + (nc.riga.note_1 ? ' (' + nc.riga.note_1 + ')' : ''),
            n: true
        });
        // Altri campi cambiati nella stessa riga (es. prezzo promo)
        (nc.riga._differenze || []).filter(d => !d.n).forEach(d => {
            righe.push({ e: listinoNotNome(nc.riga) + ' - ' + d.e, v: d.v });
        });
    });
    piano.nuovi.forEach(r => righe.push({ e: 'NUOVO', v: listinoNotNome(r) }));
    piano.aggiornati.forEach(r => {
        const diff = r._differenze || [];
        if (diff.length === 0) {
            righe.push({ e: 'MODIFICATO', v: listinoNotNome(r) });
        } else {
            diff.forEach(d => righe.push({ e: listinoNotNome(r) + ' - ' + d.e, v: d.v, n: !!d.n }));
        }
    });
    piano.riattivati.forEach(r => righe.push({ e: 'RIPRISTINATO', v: listinoNotNome(r) }));
    piano.cancellati.forEach(a => righe.push({ e: 'CANCELLATO', v: listinoNotNome(a) }));
    return righe;
}

// ---------- Salvataggio della notifica + invio Telegram ----------
// Non blocca mai il listino: se qualcosa va storto lo scrive solo in console.
async function listinoRegistraNotifica(tipo, titolo, righe, articolo, cercaTesto) {
    if (typeof currentUser === 'undefined' || !currentUser) return;
    try {
        let elenco = Array.isArray(righe) ? righe : [];
        if (elenco.length > LISTINO_NOTIFICHE_RIGHE_MAX) {
            const altre = elenco.length - LISTINO_NOTIFICHE_RIGHE_MAX;
            elenco = elenco.slice(0, LISTINO_NOTIFICHE_RIGHE_MAX).concat([{ e: '...', v: 'e altre ' + altre + ' righe' }]);
        }
        const riga = {
            utente: currentUser.email,
            utente_nome: (typeof userInitials !== 'undefined' && userInitials[currentUser.email]) || null,
            tipo: tipo,
            titolo: titolo,
            righe: elenco,
            articolo_id: articolo && articolo.id ? articolo.id : null,
            cerca: cercaTesto || listinoNotCerca(articolo)
        };
        const { data, error } = await supabaseClient.from('listino_notifiche').insert([riga]).select().single();
        if (error) throw error;
        listinoNotAggiungi(data);
        listinoNotInviaTelegram(data.id);
    } catch (err) {
        console.log('Notifica listino non registrata:', err && err.message ? err.message : err);
    }
}

function listinoNotInviaTelegram(id) {
    try {
        supabaseClient.functions.invoke('notifica-telegram', { body: { id: id } })
            .then(({ error }) => {
                if (error) console.log('Notifica Telegram non inviata:', error.message);
            })
            .catch(err => console.log('Notifica Telegram non inviata:', err));
    } catch (e) {
        console.log('Notifica Telegram non inviata:', e);
    }
}

// ---------- Stato "gia' viste" ----------
function listinoNotEMia(n) {
    return !!(n && typeof currentUser !== 'undefined' && currentUser && currentUser.email &&
        String(n.utente || '').toLowerCase() === currentUser.email.toLowerCase());
}

function listinoNotLetteIl() {
    try {
        const meta = (typeof currentUser !== 'undefined' && currentUser) ? currentUser.user_metadata : null;
        if (meta && typeof meta.listinoNotificheLette === 'string') return meta.listinoNotificheLette;
    } catch (e) { /* ignora */ }
    try {
        const v = localStorage.getItem('listinoNotificheLette_' + listinoEmailUtente());
        if (v) return v;
    } catch (e) { /* ignora */ }
    return LISTINO_NOT_DATA_ZERO;
}

function listinoNotSegnaLette() {
    // Uso l'ora della notifica piu' recente (ora del server), non quella del dispositivo
    let segno = listinoNotLetteIl();
    listinoNotifiche.forEach(n => {
        if (n.created_at && n.created_at > segno) segno = n.created_at;
    });
    listinoNotificheNonLette = 0;
    listinoNotAggiornaBadge();
    if (segno === listinoNotLetteIl()) return;

    try {
        localStorage.setItem('listinoNotificheLette_' + listinoEmailUtente(), segno);
    } catch (e) { /* ignora */ }
    if (typeof currentUser !== 'undefined' && currentUser) {
        currentUser.user_metadata = Object.assign({}, currentUser.user_metadata, { listinoNotificheLette: segno });
        try {
            supabaseClient.auth.updateUser({ data: { listinoNotificheLette: segno } })
                .then(({ error }) => { if (error) console.log('Salvataggio notifiche viste non riuscito:', error.message); })
                .catch(err => console.log('Salvataggio notifiche viste non riuscito:', err));
        } catch (e) {
            console.log('Salvataggio notifiche viste non riuscito:', e);
        }
    }
}

async function listinoNotContaNonLette() {
    if (typeof currentUser === 'undefined' || !currentUser) return;
    try {
        const { count, error } = await supabaseClient
            .from('listino_notifiche')
            .select('id', { count: 'exact', head: true })
            .gt('created_at', listinoNotLetteIl())
            .neq('utente', currentUser.email);
        if (error) throw error;
        listinoNotificheNonLette = count || 0;
    } catch (err) {
        console.log('Conteggio notifiche non riuscito:', err && err.message ? err.message : err);
        listinoNotificheNonLette = 0;
    }
    listinoNotAggiornaBadge();
}

function listinoNotAggiornaBadge() {
    const badge = document.getElementById('notifiche-badge');
    const btn = document.getElementById('notifiche-btn');
    if (!badge) return;
    if (listinoNotificheNonLette > 0) {
        badge.textContent = listinoNotificheNonLette > 99 ? '99+' : String(listinoNotificheNonLette);
        badge.classList.remove('hidden');
        if (btn) btn.classList.add('notifiche-btn-attivo');
    } else {
        badge.textContent = '';
        badge.classList.add('hidden');
        if (btn) btn.classList.remove('notifiche-btn-attivo');
    }
}

function listinoNotAggiungi(n) {
    if (!n || listinoNotifiche.some(x => x.id === n.id)) return false;
    listinoNotifiche.unshift(n);
    listinoNotifiche.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || b.id - a.id);
    if (listinoNotifiche.length > LISTINO_NOTIFICHE_MAX) listinoNotifiche.length = LISTINO_NOTIFICHE_MAX;
    if (listinoNotPannelloAperto()) renderNotificheListino();
    return true;
}

// ---------- Avvio (dopo il login) e tempo reale ----------
async function avviaNotificheListino() {
    if (listinoNotificheAvviate || typeof currentUser === 'undefined' || !currentUser) return;
    listinoNotificheAvviate = true;

    await listinoNotContaNonLette();

    try {
        listinoNotificheCanale = supabaseClient
            .channel('listino-notifiche')
            .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'listino_notifiche' },
                payload => listinoNotRicevuta(payload.new))
            .subscribe();
    } catch (err) {
        console.log('Tempo reale notifiche non disponibile:', err);
    }

    // Quando si torna sull'app (es. telefono sbloccato) ricontrollo: il tempo reale
    // puo' interrompersi mentre l'app e' in background
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || !currentUser) return;
        if (listinoNotPannelloAperto()) {
            listinoNotCaricaElenco().then(() => {
                renderNotificheListino();
                listinoNotSegnaLette();
            });
        } else {
            listinoNotContaNonLette();
        }
    });
}

function listinoNotRicevuta(n) {
    if (!n || typeof currentUser === 'undefined' || !currentUser) return;
    if (!listinoNotAggiungi(n)) return; // gia' presente (es. l'ho appena salvata io)

    if (magazzinoENotificaScorta(n.tipo)) {
        // Un altro utente ha cambiato le quantita' in magazzino: aggiorno la tabella
        // (i filtri impostati restano)
        if (MAGAZZINO_TIPI_SCORTE[n.tipo].sezione === 'mezzi') {
            // le quantita' dei furgoni si aggiornano da sole (tempo reale in mezzi-functions.js)
        } else if (MAGAZZINO_TIPI_SCORTE[n.tipo].sezione === 'ricambi') {
            if (typeof loadRicambi === 'function') loadRicambi();
        } else if (typeof loadInventory === 'function') {
            loadInventory();
        }
    } else {
        // Il listino e' cambiato: aggiorno i dati se lo sto guardando
        listinoAggiornaDaRemoto();
    }

    if (listinoNotEMia(n)) return; // fatta da me su un altro dispositivo: niente avviso

    if (listinoNotPannelloAperto()) {
        listinoNotSegnaLette();
    } else {
        listinoNotificheNonLette++;
        listinoNotAggiornaBadge();
        listinoNotMostraToast(n);
    }
}

// Ricarica listino / storico quando un altro utente fa una modifica
function listinoAggiornaDaRemoto() {
    listinoStoricoCaricato = false;
    if (!listinoCaricato) return; // il listino verra' caricato quando si apre

    const sezione = document.getElementById('section-listino-vendite');
    if (!sezione || sezione.classList.contains('hidden')) {
        // Listino chiuso: rileggo solo gli articoli, cosi' Inventario Macchine & co. mostrano i nomi nuovi
        listinoArticoliAggiorna().then(listinoRidisegnaSezioniCollegate);
        return;
    }

    const editModal = document.getElementById('listino-edit-modal');
    if ((editModal && !editModal.classList.contains('hidden')) || listinoImportPlan) {
        // Non disturbo chi sta modificando o importando: ricarico dopo
        listinoDaAggiornare = true;
        return;
    }

    loadListino();
    const tabStorico = document.getElementById('tab-listino-storico');
    if (tabStorico && tabStorico.classList.contains('active')) loadListinoStorico();
}

// ---------- Avviso a comparsa ----------
function listinoNotChi(n) {
    if (n.utente_nome) return n.utente_nome;
    return String(n.utente || '').split('@')[0].toUpperCase();
}

function listinoNotMostraToast(n) {
    const toast = document.getElementById('notifiche-toast');
    if (!toast) return;
    const scorta = magazzinoENotificaScorta(n.tipo);
    toast.classList.toggle('notifiche-toast-scorta', scorta);
    toast.innerHTML =
        '<span class="notifiche-toast-icona">' + (scorta ? LISTINO_NOTIFICHE_ICONE[n.tipo] : '&#128276;') + '</span>' +
        '<div class="notifiche-toast-testo">' +
            '<strong>' + (scorta
                ? MAGAZZINO_TIPI_SCORTE[n.tipo].testo
                : listinoEsc(listinoNotChi(n)) + ' ' + (LISTINO_NOTIFICHE_AZIONI[n.tipo] || 'ha modificato')) + '</strong>' +
            '<span>' + listinoEsc(n.titolo) + '</span>' +
        '</div>' +
        '<button type="button" class="notifiche-toast-chiudi" aria-label="Chiudi">&times;</button>';
    toast.classList.remove('hidden');
    clearTimeout(listinoNotificheToastTimer);
    listinoNotificheToastTimer = setTimeout(() => toast.classList.add('hidden'), 7000);
}

// ---------- Pannello notifiche ----------
function listinoNotPannelloAperto() {
    const modal = document.getElementById('notifiche-modal');
    return !!(modal && !modal.classList.contains('hidden'));
}

async function listinoNotCaricaElenco() {
    const { data, error } = await supabaseClient
        .from('listino_notifiche')
        .select('*')
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(LISTINO_NOTIFICHE_MAX);
    if (error) throw error;
    listinoNotifiche = data || [];
}

async function apriNotificheListino() {
    const modal = document.getElementById('notifiche-modal');
    const lista = document.getElementById('notifiche-lista');
    if (!modal || !lista) return;

    // Toast e scelta "mostra netti" (sfocati come nel listino, solo da PC)
    const toast = document.getElementById('notifiche-toast');
    if (toast) toast.classList.add('hidden');
    listinoNettiVisibili = listinoLeggiPreferenza('listinoNettiVisibili');
    modal.classList.toggle('notifiche-netti-nascosti', !listinoNettiVisibili);

    const btnProva = document.getElementById('notifiche-prova-telegram');
    if (btnProva) btnProva.classList.toggle('hidden', !(typeof currentUserRole !== 'undefined' && currentUserRole === 'admin'));

    listinoNotificheLetteAllApertura = listinoNotLetteIl();
    lista.innerHTML = '<p class="notifiche-vuoto">&#8987; Caricamento...</p>';
    modal.classList.remove('hidden');

    try {
        await listinoNotCaricaElenco();
    } catch (err) {
        console.log('Caricamento notifiche non riuscito:', err);
        lista.innerHTML = '<p class="notifiche-vuoto">&#10060; Notifiche non disponibili: ' + listinoEsc(err.message || err) + '</p>';
        return;
    }
    renderNotificheListino();
    listinoNotSegnaLette();
}

function chiudiNotificheListino() {
    const modal = document.getElementById('notifiche-modal');
    if (!modal || modal.classList.contains('hidden')) return;
    modal.classList.add('hidden');
    // Tutto quello che era nel pannello ora conta come visto
    listinoNotSegnaLette();
}

function listinoNotDataOra(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    const ora = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    const oggi = new Date();
    const ieri = new Date();
    ieri.setDate(oggi.getDate() - 1);
    if (d.toDateString() === oggi.toDateString()) return 'oggi ' + ora;
    if (d.toDateString() === ieri.toDateString()) return 'ieri ' + ora;
    return listinoDataBreve(iso) + ' ' + ora;
}

function listinoNotRigaHtml(r) {
    if (typeof r === 'string') return '<li class="notifica-riga">' + listinoEsc(r) + '</li>';
    const etichetta = r.e ? '<span class="notifica-etichetta">' + listinoEsc(r.e) + (r.v ? ':' : '') + '</span> ' : '';
    const valore = r.v ? '<span class="notifica-val"' + (r.n ? ' title="Clicca per mostrare"' : '') + '>' + listinoEsc(r.v) + '</span>' : '';
    return '<li class="notifica-riga' + (r.n ? ' notifica-riga-netti' : '') + '">' + etichetta + valore + '</li>';
}

function renderNotificheListino() {
    const lista = document.getElementById('notifiche-lista');
    if (!lista) return;

    const lette = listinoNotificheLetteAllApertura || LISTINO_NOT_DATA_ZERO;
    const eNuova = n => !listinoNotEMia(n) && String(n.created_at) > lette;

    // Solo le novita' (modifiche di altri non ancora viste all'apertura):
    // una volta viste e chiuso il pannello, spariscono.
    const elenco = listinoNotifiche.filter(eNuova);

    if (elenco.length === 0) {
        lista.innerHTML = '<p class="notifiche-vuoto">&#10004; Nessuna nuova modifica al listino.</p>';
        return;
    }

    let html = '';
    elenco.forEach(n => {
        const nuova = eNuova(n);
        const righe = Array.isArray(n.righe) ? n.righe : [];
        const visibili = righe.slice(0, LISTINO_NOTIFICHE_RIGHE_VISIBILI);
        const altre = righe.slice(LISTINO_NOTIFICHE_RIGHE_VISIBILI);
        const chi = listinoNotEMia(n) ? 'Tu' : listinoNotChi(n);

        html +=
            '<div class="notifica-item notifica-' + listinoEsc(String(n.tipo || '').toLowerCase()) + (nuova ? ' notifica-nuova' : '') + '">' +
                '<div class="notifica-testa">' +
                    '<span class="notifica-icona">' + (LISTINO_NOTIFICHE_ICONE[n.tipo] || '&#128276;') + '</span>' +
                    '<div class="notifica-info">' +
                        '<div class="notifica-titolo">' + listinoEsc(n.titolo) + '</div>' +
                        '<div class="notifica-meta">' +
                            (nuova ? '<span class="notifica-pallino">NUOVA</span> ' : '') +
                            listinoEsc(chi) + ' &middot; ' + listinoEsc(listinoNotDataOra(n.created_at)) +
                            ' &middot; ' + listinoEsc(LISTINO_NOTIFICHE_TIPI[n.tipo] || n.tipo) +
                        '</div>' +
                    '</div>' +
                '</div>' +
                (visibili.length > 0 ? '<ul class="notifica-righe">' + visibili.map(listinoNotRigaHtml).join('') + '</ul>' : '') +
                (altre.length > 0
                    ? '<details class="notifica-altre"><summary>Mostra altre ' + altre.length + ' righe</summary>' +
                        '<ul class="notifica-righe">' + altre.map(listinoNotRigaHtml).join('') + '</ul></details>'
                    : '') +
                (n.cerca
                    ? '<button type="button" class="btn-back notifica-vai" data-cerca="' + listinoEsc(n.cerca) + '" data-tipo="' +
                        listinoEsc(n.tipo) + '">&#128269; Vai all\'articolo</button>'
                    : '') +
            '</div>';
    });
    lista.innerHTML = html;
}

// Apre il listino gia' filtrato sull'articolo della notifica
function listinoNotVaiArticolo(cerca, tipo) {
    chiudiNotificheListino();

    // Notifiche magazzino: apre Consumabili o Ricambi gia' filtrati sul codice
    // Furgoni (v8.1.0): apre Magazzino esterno mezzi > Ricambi e furgoni, filtrato sul codice
    if (magazzinoENotificaScorta(tipo) && MAGAZZINO_TIPI_SCORTE[tipo].sezione === 'mezzi') {
        if (typeof mzGiacFiltro === 'object') { mzGiacFiltro.testo = cerca || ''; mzGiacFiltro.marca = ''; }
        sessionStorage.setItem('mzTab', 'giacenze');
        if (typeof openSection === 'function') openSection('mezzi');
        return;
    }
    if (magazzinoENotificaScorta(tipo)) {
        const ricambi = MAGAZZINO_TIPI_SCORTE[tipo].sezione === 'ricambi';
        if (typeof openSection === 'function') openSection(ricambi ? 'ricambi' : 'consumabili');
        if (typeof switchTab === 'function') switchTab('inventario', ricambi ? 'ricambi' : undefined);
        const search = document.getElementById(ricambi ? 'search-ricambi-input' : 'search-input');
        const fornitore = document.getElementById(ricambi ? 'filter-ricambi-brand' : 'filter-brand');
        if (fornitore) fornitore.value = '';
        if (search) search.value = cerca || '';
        if (ricambi && typeof applyRicambiFiltersAndSort === 'function') applyRicambiFiltersAndSort();
        if (!ricambi && typeof applyFiltersAndSort === 'function') applyFiltersAndSort();
        return;
    }
    sessionStorage.setItem('listinoTab', tipo === 'CANCELLATO' ? 'cancellati' : 'elenco');
    const search = document.getElementById('listino-search');
    if (search) search.value = cerca || '';
    LISTINO_FILTRI.forEach(f => {
        const el = document.getElementById(f.id);
        if (el) el.value = '';
    });
    if (typeof openSection === 'function') openSection('listino-vendite');
}

// Pulsante (solo admin) per controllare che Telegram sia configurato bene
async function provaTelegramListino() {
    const btn = document.getElementById('notifiche-prova-telegram');
    const testo = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '&#8987; Invio in corso...';
    }
    let esito = null;
    try {
        const { data, error } = await supabaseClient.functions.invoke('notifica-telegram', { body: { prova: true } });
        if (error) {
            let messaggio = error.message || String(error);
            try {
                if (error.context && typeof error.context.json === 'function') {
                    const corpo = await error.context.json();
                    if (corpo && corpo.errore) messaggio = corpo.errore;
                }
            } catch (e) { /* ignora */ }
            esito = { ok: false, errore: messaggio };
        } else if (data && data.ok === true) {
            esito = data;
        } else {
            // La funzione ha risposto, ma non con il codice di AGRIMAG
            // (es. e' rimasto il codice d'esempio di Supabase): mostro cosa ha risposto
            let testoRisposta = '';
            try {
                testoRisposta = typeof data === 'string' ? data : JSON.stringify(data);
            } catch (e) {
                testoRisposta = String(data);
            }
            esito = {
                ok: false,
                errore: (data && data.errore) ? data.errore
                    : 'Risposta inattesa dalla funzione: ' + String(testoRisposta || '(vuota)').slice(0, 200)
            };
        }
    } catch (err) {
        esito = { ok: false, errore: err && err.message ? err.message : String(err) };
    }
    if (btn) {
        btn.disabled = false;
        btn.innerHTML = testo;
    }

    if (esito && esito.ok) {
        await showCustomAlert('Messaggio di prova inviato: controlla il gruppo Telegram.', 'Telegram OK', '&#10004;');
    } else {
        await showCustomAlert(
            'Il messaggio non &#232; partito:<br><strong>' + listinoEsc(esito && esito.errore ? esito.errore : 'errore sconosciuto') + '</strong><br><br>' +
            'Controlla su Supabase che la funzione <strong>notifica-telegram</strong> sia pubblicata (con &quot;Verify JWT&quot; spento) ' +
            'e che i secrets TELEGRAM_BOT_TOKEN e TELEGRAM_CHAT_ID siano giusti.',
            'Telegram non configurato', '&#9888;&#65039;'
        );
    }
}

function listinoNotImpostaEventi() {
    const btn = document.getElementById('notifiche-btn');
    if (btn) btn.addEventListener('click', apriNotificheListino);

    const modal = document.getElementById('notifiche-modal');
    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                chiudiNotificheListino();
                return;
            }
            const vai = e.target.closest('.notifica-vai');
            if (vai) {
                listinoNotVaiArticolo(vai.dataset.cerca, vai.dataset.tipo);
                return;
            }
            // Netti sfocati: un clic sul valore lo mostra
            const riga = e.target.closest('.notifica-riga-netti');
            if (riga) riga.classList.toggle('svelata');
        });
    }

    const btnClose = document.getElementById('notifiche-close');
    if (btnClose) btnClose.addEventListener('click', chiudiNotificheListino);
    const btnOk = document.getElementById('notifiche-ok');
    if (btnOk) btnOk.addEventListener('click', chiudiNotificheListino);
    const btnProva = document.getElementById('notifiche-prova-telegram');
    if (btnProva) btnProva.addEventListener('click', provaTelegramListino);

    const toast = document.getElementById('notifiche-toast');
    if (toast) {
        toast.addEventListener('click', (e) => {
            toast.classList.add('hidden');
            // Da mobile la campanella non c'e': l'avviso si chiude e basta
            const mobile = window.matchMedia && window.matchMedia('(max-width: 768px)').matches;
            if (!mobile && !e.target.closest('.notifiche-toast-chiudi')) apriNotificheListino();
        });
    }

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && listinoNotPannelloAperto()) chiudiNotificheListino();
    });
}

// ========================================
// EVENT LISTENERS
// ========================================
document.addEventListener('DOMContentLoaded', () => {
    // Tab
    document.querySelectorAll('#tabs-listino .tab-btn').forEach(btn => {
        btn.addEventListener('click', () => switchListinoTab(btn.dataset.listinoTab));
    });

    // Ricerca (con piccolo ritardo per non rallentare mentre si scrive)
    const search = document.getElementById('listino-search');
    if (search) {
        search.addEventListener('input', () => {
            clearTimeout(listinoSearchTimeout);
            listinoSearchTimeout = setTimeout(applyListinoFilters, 200);
        });
    }

    LISTINO_FILTRI.forEach(f => {
        const el = document.getElementById(f.id);
        if (el) el.addEventListener('change', applyListinoFilters);
    });

    const reset = document.getElementById('listino-reset-filtri');
    if (reset) reset.addEventListener('click', resetListinoFilters);

    // Occhio netti e pulsante "i" (delegati: le tabelle vengono ridisegnate)
    const section = document.getElementById('section-listino-vendite');
    if (section) {
        section.addEventListener('click', (e) => {
            const info = e.target.closest('.listino-info-btn');
            if (info) {
                openListinoInfo(parseInt(info.dataset.id, 10));
                return;
            }
            const bozza = e.target.closest('.listino-bozza-btn');
            if (bozza) {
                ordBozzaAggiungi(parseInt(bozza.dataset.id, 10));
                return;
            }
            const edit = e.target.closest('.listino-edit-btn');
            if (edit) {
                openListinoEdit(parseInt(edit.dataset.id, 10));
                return;
            }
            const restore = e.target.closest('.listino-restore-btn');
            if (restore) {
                ripristinaListino(parseInt(restore.dataset.id, 10));
                return;
            }
            const sposta = e.target.closest('.listino-sposta-btn');
            if (sposta) { macSpostaApri(parseInt(sposta.dataset.id, 10)); return; }
            const elimina = e.target.closest('.listino-elimina-btn');
            if (elimina) eliminaDefinitivoListino(parseInt(elimina.dataset.id, 10));
        });
    }

    // Pop-up info
    const infoModal = document.getElementById('listino-info-modal');
    if (infoModal) {
        infoModal.addEventListener('click', (e) => {
            if (e.target === infoModal) closeListinoInfo();
        });
    }
    const infoClose = document.getElementById('listino-info-close');
    if (infoClose) infoClose.addEventListener('click', closeListinoInfo);
    const infoOk = document.getElementById('listino-info-ok');
    if (infoOk) infoOk.addEventListener('click', closeListinoInfo);

    // Import
    const btnSeleziona = document.getElementById('listino-btn-seleziona');
    if (btnSeleziona) {
        btnSeleziona.addEventListener('click', () => {
            cancelListinoImport();
            document.getElementById('listino-file-input').click();
        });
    }
    const fileInput = document.getElementById('listino-file-input');
    if (fileInput) fileInput.addEventListener('change', handleListinoFileSelect);

    const btnDownload = document.getElementById('listino-btn-download');
    if (btnDownload) btnDownload.addEventListener('click', downloadListinoExcel);

    // Casellina "Mostra netti e note"
    const toggleNetti = document.getElementById('listino-toggle-netti');
    if (toggleNetti) {
        toggleNetti.addEventListener('change', () => impostaNettiVisibili(toggleNetti.checked));
    }
    const toggleStorici = document.getElementById('listino-toggle-storici');
    if (toggleStorici) {
        toggleStorici.addEventListener('change', () => impostaStoriciVisibili(toggleStorici.checked));
    }

    // Nuovo / modifica articolo
    const btnNuovo = document.getElementById('listino-btn-nuovo');
    if (btnNuovo) btnNuovo.addEventListener('click', () => openListinoEdit(null));
    const formEdit = document.getElementById('listino-edit-form');
    if (formEdit) formEdit.addEventListener('submit', saveListinoEdit);
    // Il lettore di codici a barre preme Invio dopo il codice: non deve salvare la scheda
    const campoCodice = document.getElementById('listino-edit-codice-barre');
    if (campoCodice) {
        campoCodice.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                campoCodice.value = listinoPulisciCodiceBarre(campoCodice.value) || '';
            }
        });
    }
    const btnAnnullaEdit = document.getElementById('listino-edit-annulla');
    if (btnAnnullaEdit) btnAnnullaEdit.addEventListener('click', closeListinoEdit);
    const btnChiudiEdit = document.getElementById('listino-edit-close');
    if (btnChiudiEdit) btnChiudiEdit.addEventListener('click', closeListinoEdit);
    const btnCancellaEdit = document.getElementById('listino-edit-cancella');
    if (btnCancellaEdit) btnCancellaEdit.addEventListener('click', spostaInCancellatiListino);

    // Storico netti
    const storicoSearch = document.getElementById('listino-storico-search');
    if (storicoSearch) {
        storicoSearch.addEventListener('input', () => {
            clearTimeout(listinoStoricoSearchTimeout);
            listinoStoricoSearchTimeout = setTimeout(renderListinoStorico, 200);
        });
    }
    const btnStoricoTxt = document.getElementById('listino-storico-txt');
    if (btnStoricoTxt) btnStoricoTxt.addEventListener('click', downloadStoricoTxt);
    const btnStoricoPdf = document.getElementById('listino-storico-pdf');
    if (btnStoricoPdf) btnStoricoPdf.addEventListener('click', stampaStorico);
    // Notifiche (campanella, pannello, avviso a comparsa)
    listinoNotImpostaEventi();
});

// ========================================
// ESPONI FUNZIONI GLOBALMENTE
// ========================================
window.openListinoVendite = openListinoVendite;
window.switchListinoTab = switchListinoTab;
window.applyListinoFilters = applyListinoFilters;
window.toggleNettiListino = toggleNettiListino;
window.openListinoInfo = openListinoInfo;
window.closeListinoInfo = closeListinoInfo;
window.downloadListinoExcel = downloadListinoExcel;
window.downloadStoricoTxt = downloadStoricoTxt;
window.openListinoEdit = openListinoEdit;
window.closeListinoEdit = closeListinoEdit;
window.stampaStorico = stampaStorico;
window.avviaNotificheListino = avviaNotificheListino;
window.apriNotificheListino = apriNotificheListino;
window.chiudiNotificheListino = chiudiNotificheListino;
window.magazzinoNotificaScorta = magazzinoNotificaScorta;
