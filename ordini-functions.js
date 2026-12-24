// ========================================
// ORDINI CLIENTI (commissioni) - Vendite
// ----------------------------------------
// Sostituisce il blocchetto delle commissioni e alimenta il quaderno:
// - Numero progressivo che riparte ogni anno (es. 12/2026)
// - Dati cliente scritti ogni volta (Sig., indirizzo, tel, e-mail, C.F., P.IVA, note)
// - Pagamento: testo libero
// - Righe: articolo del Listino Agrimacch (collegato alle macchine del quaderno)
//   oppure riga libera (accessori, olio... non tocca il magazzino)
//   Per ogni riga del listino: DISPONIBILE (prende una macchina in casa e la
//   assegna al cliente) oppure DA ORDINARE (crea la riga bianca nel quaderno)
// - Firma del cliente sullo schermo
// - Stato calcolato dalle macchine: da ordinare -> ordinato -> in casa -> consegnato
// - Stampa (e "Salva come PDF") con lo stesso aspetto del modulo cartaceo
// - Operatore che ha fatto il contratto
// - PDF salvato in automatico su Google Drive (cartella ORDINI CLIENTI / ORDINI CLIENTI <anno>)
//   tramite la Edge Function "ordini-drive" e lo script Google google/ordini-drive.gs
// - Eliminazione dell'ordine SOLO ADMIN (ORD_RUOLI_ELIMINA): libera le macchine, manda il PDF nel cestino
//   di Drive e cancella anche i movimenti di quell'ordine (funzione Supabase ordine_elimina_tracce,
//   supabase/ordini-elimina-admin.sql): non resta traccia. Gli operatori possono solo annullare.
// Tabelle Supabase: macchine_ordini, macchine_ordini_righe (+ macchine_pezzi)
// Permessi: come l'inventario macchine (macPuoGestire: admin e operatori)
// ========================================

// Consegnato (v7.8): casellina "Consegnato subito al cliente" nel nuovo ordine (solo se tutte le macchine sono disponibili)
// e data di consegna chiesta da "Consegnato al cliente" (finestra ord-consegna-modal). La data (consegnato_at) va sul PDF,
// che si aggiorna anche su Drive.
// Pagamento: acconto versato (si scala dal totale: "da saldare") e ordine pagato (timbro sul PDF).
// Colonne acconto / pagato di macchine_ordini: supabase/ordini-pagamento.sql
// Timbro: immagine timbro-pagato.png nella cartella dell'app; se manca si usa un timbro scritto.
const ORD_TIMBRO_PAGATO = 'timbro-pagato.png';
// Metodi di pagamento (complessivo; con l'acconto: metodo dell'acconto e del saldo). Colonne metodo_pagamento,
// metodo_acconto, metodo_saldo di macchine_ordini (supabase/ordini-pagamento.sql)
const ORD_METODI = ['CONTANTI', 'CARTA DI CREDITO', 'BONIFICO', 'BONIFICO ANTICIPATO', 'ASSEGNO', 'FINANZIAMENTO'];   // v7.11.7: + FINANZIAMENTO
// v7.11.4: il metodo dell'acconto e' su ogni acconto (metodo_acconto = metodi degli acconti, per compatibilita')
const ORD_CAMPI_METODO = { 'ord-metodo': 'metodo_pagamento', 'ord-metodo-saldo': 'metodo_saldo' };

// ---------- v9.2.0: Pagamenti di EASY (sola lettura: in EASY non si modificano) ----------
// Il ponte copia l'elenco da EASY (.../erp/pagamenti: solo la DESCRIZIONE) nella tabella easy_pagamenti
// (supabase/easy-pagamenti.sql). Si usa nel nuovo cliente EASY e (v9.2.1) per Metodo di pagamento, saldo e acconti dell'ordine.
// Senza tabella o con elenco vuoto: il campo dell'ordine resta nascosto e tutto funziona come prima.
let ordPagEasy = null;          // [descrizione, ...] (null = non ancora letto)
let ordPagEasyLettura = null;

function ordPagEasyCarica() {
    if (ordPagEasy) return Promise.resolve(ordPagEasy);
    if (!ordPagEasyLettura) {
        ordPagEasyLettura = (async () => {
            try {
                const { data, error } = await supabaseClient.from('easy_pagamenti').select('descrizione').order('descrizione', { ascending: true });
                if (error) { console.warn('Pagamenti EASY non disponibili:', error.message); ordPagEasy = []; }
                else ordPagEasy = (data || []).map(p => String(p.descrizione || '').trim()).filter(d => d && d !== '.');
            } catch (e) { ordPagEasy = []; }
            ordPagEasyLettura = null;
            return ordPagEasy;
        })();
    }
    return ordPagEasyLettura;
}

// Riempie un elenco a tendina con i pagamenti e sceglie quello indicato (stessa descrizione, maiuscole/spazi esclusi).
// Un pagamento salvato che non c'e' piu' nell'elenco resta comunque visibile.
function ordPagEasyRiempi(sel, testo) {
    if (!sel) return;
    const lista = ordPagEasy || [];
    const t = String(testo || '').trim();
    const norm = v => String(v).replace(/\s+/g, ' ').trim().toUpperCase();
    let scelto = t ? (lista.find(d => norm(d) === norm(t)) || '') : '';
    let html = '<option value="">- nessuno -</option>' +
        lista.map(d => '<option value="' + macEsc(d) + '">' + macEsc(d) + '</option>').join('');
    if (t && !scelto ) {
        // salvato nell'ordine ma non (piu') nell'elenco: lo tengo
        if (sel.dataset.tieni === '1') { html += '<option value="' + macEsc(t) + '">' + macEsc(t) + '</option>'; scelto = t; }
    }
    sel.innerHTML = html;
    sel.value = scelto;
}

// v9.2.1: Metodo di pagamento, saldo e acconti dell'ordine usano l'elenco dei pagamenti di EASY.
// Senza elenco (tabella non creata / ponte spento) si usa il vecchio elenco fisso ORD_METODI.
// Un metodo gia' salvato che non e' nell'elenco (ordini vecchi: CARTA DI CREDITO...) resta visibile e scelto.
function ordMetodiLista() {
    return ordPagEasy && ordPagEasy.length ? ordPagEasy : ORD_METODI;
}

function ordMetodiOpzioni(valore, vuoto) {
    const lista = ordMetodiLista();
    const v = String(valore || '').trim();
    const extra = v && !lista.includes(v) ? [v] : [];
    return '<option value="">' + vuoto + '</option>' +
        extra.concat(lista).map(m => '<option value="' + macEsc(m) + '"' + (m === v ? ' selected' : '') + '>' + macEsc(m) + '</option>').join('');
}

// Imposta un elenco Metodo (ord-metodo / ord-metodo-saldo) con il valore indicato
function ordMetodoImposta(id, valore) {
    const sel = document.getElementById(id);
    if (!sel) return;
    sel.innerHTML = ordMetodiOpzioni(valore, '- scegli -');
    sel.value = String(valore || '').trim();
}

// All'apertura del modulo: imposta i metodi e, se l'elenco EASY non e' ancora letto, lo legge e ridisegna
// tenendo quello che nel frattempo e' stato scelto (anche negli acconti)
function ordMetodiForm(valori) {
    Object.keys(ORD_CAMPI_METODO).forEach(id => ordMetodoImposta(id, valori[id] || ''));
    if (ordPagEasy === null) {
        ordPagEasyCarica().then(() => {
            if (!ordPagEasy.length) return;
            Object.keys(ORD_CAMPI_METODO).forEach(id => ordMetodoImposta(id, document.getElementById(id).value));
            ordRenderAcconti();
        });
    }
}
// v7.11.4: PIU' ACCONTI, ognuno con data, importo e metodo (colonna acconti jsonb di macchine_ordini:
// [{data, importo, metodo, operatore, at}]); acconto = somma degli acconti. Data del saldo: colonna saldo_data
// (chiesta quando si segna "Pagato"). Script supabase/ordini-acconti.sql. Vecchi ordini con un solo acconto senza
// data: in modifica diventa un acconto con la data dell'ordine.
let ordAcconti = [];   // acconti nel modulo: {data, importo (testo), metodo, operatore, at}
let ordTimbroPronto = false;
(function () {
    const img = new Image();
    img.onload = () => { ordTimbroPronto = true; };
    img.src = ORD_TIMBRO_PAGATO;
})();

// Chi puo' eliminare un ordine (senza lasciare traccia). Gli altri vedono solo "Annulla ordine".
const ORD_RUOLI_ELIMINA = ['admin'];

function ordPuoEliminare() {
    return typeof currentUserRole !== 'undefined' && ORD_RUOLI_ELIMINA.indexOf(currentUserRole) !== -1;
}

// Dati aziendali stampati sull'ordine: dal pannello "Dati aziendali" (azienda-functions.js, solo admin)

const ORD_CONDIZIONI =
    'CONDIZIONI DI VENDITA - Gli ordini pervenuti sia direttamente che tramite Agente sono da considerarsi effettivi solo se approvati ' +
    'dalla ditta venditrice che si riserva comunque la facolt&agrave; di apporre eventuali cambiamenti. I termini di consegna indicati vengono ' +
    'rispettati compatibilmente con le esigenze aziendali, eventuali ritardi non danno comunque diritto a richieste di indennizzo o annullamento ' +
    'di ordini. La merce viaggia per conto e a rischio del committente quando &egrave; fornita in porto assegnato. Non si accettano reclami ' +
    'trascorsi otto giorni dal ricevimento di quanto fornito. Trascorso il termine stabilito per il pagamento, la ditta venditrice resta ' +
    'autorizzata ad emettere tratta a vista per l\'importo spettante, aumentato degli interessi di mora ad un tasso minimo pari a quello ' +
    'corrente applicato dagli Istituti Bancari sugli utilizzi in conto corrente. La vendita sar&agrave; conclusa con patto di riservato dominio. ' +
    'Per qualsiasi controversia quale Autorit&agrave; Giudiziaria competente &egrave; inteso il Tribunale di Venezia. &Egrave; responsabilit&agrave; ' +
    'dell\'acquirente, il quale assume su di s&eacute; ogni onere e responsabilit&agrave; in merito sin d\'ora liberando il venditore, l\'ottenimento ' +
    'di ogni autorizzazione, concessione e/o invio di comunicazioni (ivi compresa denuncia di inizio attivit&agrave;) necessarie per ' +
    'l\'installazione dei prodotti acquistati in base alla vigente legislazione.';

// Dichiarazione per gli ordini SENZA servizio di installazione (robot e prodotti che monta il cliente).
// Ha una firma propria e nel PDF sta dentro il riquadro dell'ordine.
const ORD_CONDIZIONI_NO_INSTALLAZIONE =
    'Con la sottoscrizione del presente atto, l\'acquirente dichiara di acquistare il suddetto bene e di non avvalersi del servizio ' +
    'd\'installazione. In tale caso, le parti concordano che il Venditore resta espressamente esonerato da ogni responsabilit&agrave; per danni, ' +
    'malfunzionamenti o prestazioni non conformi del prodotto imputabili, anche indirettamente, ad un\'errata ed impropria installazione.';

const ORD_STATI = {
    DA_ORDINARE: { etichetta: 'Da ordinare', classe: 'st-daordinare' },
    ORDINATO:    { etichetta: 'Ordinato',    classe: 'st-ordinata' },
    IN_CASA:     { etichetta: 'In casa',     classe: 'st-incasa' },
    CONSEGNATO:  { etichetta: 'Consegnato',  classe: 'st-consegnata' },
    ANNULLATO:   { etichetta: 'Annullato',   classe: 'st-annullato' }
};
const ORD_MIN_RIGHE_STAMPA = 8;       // righe minime della tabella articoli (poi si riempie il foglio)
const ORD_ALTEZZA_A4_PX = 1040;       // altezza utile di un A4 con margini 10 mm (larghezza 718 px)

let ordOrdini = [];
let ordRighe = [];
let ordCaricati = false;
let ordEasyCarichi = null;   // v8.10.7: stato verso EASY delle macchine vendute (pezzo_id -> richiesta easy_coda); null = non disponibile
let ordSearchTimeout = null;

// Ordine in compilazione
let ordFormRighe = [];          // [{ articolo_id, descrizione, codice, quantita, prezzo_totale, disponibilita, prezzoManuale }]
let ordInModifica = null;       // ordine esistente in modifica (dati, firma, pagamento e righe)
let ordModuloPronto = false;
let ordEasyId = null;           // v8.7.0: cliente di EASY scelto dalla ricerca (macchine_ordini.easy_anagrafica_id)
let ordEasyRichiesta = null;
let ordCliModo = 'cerca';       // v8.10.0: 'cerca' (barra di ricerca) | 'scheda' (cliente scelto) | 'campi' (modifica dei dati)
let ordEasyCliente = null;      // cliente EASY scelto (per SDI e pagamento nella scheda)   // v8.8.0: richiesta "Crea in EASY" di questo ordine (riga di easy_coda)
let ordEasyNome = '';           // nome com'era quando e' stato scelto (se lo cambi a mano il collegamento si toglie)    // il modulo e' stato preparato dopo l'apertura della pagina

// ========================================
// UTILITA'
// ========================================
let ordUtenti = [];   // utenti dell'app (per scegliere l'operatore)

function ordNomeUtente(email) {
    if (!email) return '';
    if (typeof userInitials === 'object' && userInitials[email]) return userInitials[email];
    return String(email).split('@')[0].toUpperCase();
}

function ordPopolaOperatori() {
    const lista = document.getElementById('ord-operatori');
    if (!lista) return;
    const nomi = [...new Set(ordUtenti.map(u => ordNomeUtente(u.email)).filter(Boolean))].sort();
    lista.innerHTML = nomi.map(n => '<option value="' + macEsc(n) + '"></option>').join('');
}

function ordNumero(o) {
    return o ? o.numero + '/' + o.anno : '';
}

function ordOggiISO() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// Data locale (YYYY-MM-DD) di un timestamp (consegnato_at): non quella UTC
function ordDataLocaleISO(ts) {
    if (!ts) return null;
    const d = new Date(ts);
    if (isNaN(d.getTime())) return String(ts).slice(0, 10);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// Data scelta (YYYY-MM-DD) -> timestamp da salvare: oggi = adesso, altrimenti mezzogiorno di quel giorno
function ordTimestampConsegna(dataISO) {
    if (!dataISO || dataISO === ordOggiISO()) return new Date().toISOString();
    const p = dataISO.split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2], 12, 0, 0).toISOString();
}

// Chiede la data di consegna (oggi proposto). Restituisce 'YYYY-MM-DD' oppure null (annullato)
// opzioni (v7.11.4, per la data del saldo): { titolo, etichetta, aiuto, ok, errore }
function ordChiediDataConsegna(testo, opzioni) {
    const op = opzioni || {};
    return new Promise(resolve => {
        const modal = document.getElementById('ord-consegna-modal');
        const campo = document.getElementById('ord-consegna-data');
        document.getElementById('ord-consegna-testo').innerHTML = testo;
        document.getElementById('ord-consegna-titolo').innerHTML = op.titolo || '&#9989; Consegnato al cliente';
        document.getElementById('ord-consegna-etichetta').innerHTML = op.etichetta || 'Data di consegna';
        document.getElementById('ord-consegna-aiuto').innerHTML = op.aiuto || 'La data va sul PDF dell&#39;ordine (che si aggiorna da solo, anche nell&#39;archivio) e nel quaderno.';
        document.getElementById('ord-consegna-ok').innerHTML = op.ok || '&#10004; Conferma consegna';
        campo.value = ordOggiISO();
        campo.max = ordOggiISO();
        const fine = (valore) => {
            modal.classList.add('hidden');
            ['ord-consegna-ok', 'ord-consegna-annulla', 'ord-consegna-close'].forEach(id => { document.getElementById(id).onclick = null; });
            resolve(valore);
        };
        document.getElementById('ord-consegna-ok').onclick = () => {
            if (!campo.value) { campo.focus(); return; }
            if (campo.value > ordOggiISO()) { showCustomAlert(op.errore || 'La data di consegna non pu&ograve; essere nel futuro', 'Controlla', '&#9888;&#65039;'); return; }
            fine(campo.value);
        };
        document.getElementById('ord-consegna-annulla').onclick = () => fine(null);
        document.getElementById('ord-consegna-close').onclick = () => fine(null);
        modal.classList.remove('hidden');
        setTimeout(() => campo.focus(), 50);
    });
}

function ordDataIt(iso) {
    if (!iso) return '-';
    const p = String(iso).slice(0, 10).split('-');
    return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : iso;
}

function ordNumeroDiPezzo(p) {
    if (!p || !p.ordine_id) return '';
    const o = ordOrdini.find(x => x.id === p.ordine_id);
    return o ? ordNumero(o) : '';
}

// Prezzo di vendita proposto (unitario): promo valida, altrimenti no promo, altrimenti listino
function ordPrezzoUnitario(a) {
    if (!a) return null;
    const num = v => {
        if (v === null || v === undefined || v === '') return null;
        const s = String(v).trim();
        return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
    };
    const promo = num(a.vendita_promo);
    if (promo !== null && !listinoPromoScaduta(a.scadenza_promo)) return promo;
    const noPromo = num(a.vendita_no_promo);
    if (noPromo !== null) return noPromo;
    return num(a.listino);
}

// Montata / in scatola sulla riga: la colonna c'e' su Supabase? (supabase/ordini-montaggio.sql)
function ordColonnaMontaggio() {
    return ordRighe.some(r => Object.prototype.hasOwnProperty.call(r, 'montaggio'));
}

// Campo montaggio da salvare con la riga (niente se la colonna non c'e' e la riga non lo usa)
function ordCampoMontaggio(r) {
    if (!r.articolo_id) return ordColonnaMontaggio() ? { montaggio: null } : {};
    if (r.montaggio) return { montaggio: r.montaggio };
    return ordColonnaMontaggio() ? { montaggio: null } : {};
}

// ---------- v9.6.4: RISERVATO AGRIMACCH (supabase/ordini-riservato-dotazione.sql) ----------
// Note interne dell'ordine e, per ogni macchina, GIA' PRONTA (non passa dal magazziniere) o DA PROVARE: NON vanno sul PDF.
// Righe libere: "consegnata al cliente" (questa SI' va sul PDF). In scatola / montata restano come prima (sul PDF).
const ORD_GESTIONE = {
    GIA_PRONTA: 'Gi&agrave; pronta: non va al magazziniere',
    DA_PROVARE: 'Da provare: il magazziniere la prova'
};
function ordColonnaGestione() {
    return ordRighe.some(r => Object.prototype.hasOwnProperty.call(r, 'gestione'));
}
function ordCampoGestione(r) {
    const c = ordColonnaGestione();
    if (r.articolo_id) return (r.gestione || c) ? { gestione: ORD_GESTIONE[r.gestione] ? r.gestione : null } : {};
    return (r.consegnataAt || c) ? { consegnata_at: r.consegnataAt || null } : {};
}
function ordCampiNoteInterne(prima) {
    const el = document.getElementById('ord-note-interne');
    const v = el ? String(el.value || '').trim() : '';
    if (v || (prima && prima.note_interne)) return { note_interne: v || null };
    return {};
}
// Riquadrino "Riservato Agrimacch" sotto ogni riga del modulo
function ordHtmlRiservatoRiga(r, i) {
    if (r.articolo_id) {
        return '<div class="ord-riserv-riga"><span class="ord-riserv-et">&#128274; Agrimacch</span>' +
            '<select data-gestione="1" data-i="' + i + '" title="Solo per Agrimacch: non va sul PDF del cliente">' +
                '<option value="">Da preparare: va al magazziniere</option>' +
                Object.keys(ORD_GESTIONE).map(k => '<option value="' + k + '"' + (r.gestione === k ? ' selected' : '') + '>' + ORD_GESTIONE[k] + '</option>').join('') +
            '</select></div>';
    }
    return '<div class="ord-riserv-riga"><label class="ord-mont' + (r.consegnataAt ? ' scelta' : '') + '"><input type="checkbox" data-consegnata="1" data-i="' + i + '"' + (r.consegnataAt ? ' checked' : '') + '> ' +
        'Consegnata al cliente' + (r.consegnataAt ? ' il ' + ordDataIt(ordDataLocaleISO(r.consegnataAt)) : '') + '</label></div>';
}

function ordDescrizioneArticolo(a) {
    return [a.attrezzo, a.marchio, a.modello, a.note].filter(Boolean).join(' ');
}

// Quante macchine NUOVE servono per una riga: tutta la quantita' per le righe nuove,
// solo quelle in piu' per le righe gia' salvate di un ordine in modifica
function ordQtaNuove(riga) {
    return riga.rigaId ? Math.max(0, riga.quantita - riga.quantitaOrig) : riga.quantita;
}

// Cosa serve dal magazzino per una riga: [{ art, n }] (un set = i suoi componenti)
function ordFabbisogno(riga, quantita) {
    const a = macArticolo(riga.articolo_id);
    if (!a) return [];
    const q = quantita === undefined ? ordQtaNuove(riga) : quantita;
    if (q <= 0) return [];
    if (macIsSet(a.id)) {
        return macComponenti(a.id).map(c => ({ art: macArticolo(c.componente_id), n: c.quantita * q })).filter(x => x.art);
    }
    return [{ art: a, n: q }];
}

// Righe gia' salvate: macchine collegate e quante sono gia' consegnate (minimo della quantita')
function ordPezziRiga(rigaId) {
    return macPezzi.filter(p => p.ordine_riga_id === rigaId);
}

function ordQtaMinima(r) {
    if (!r.articolo_id) return 0;   // riga libera: anche 0 (riga di testo)
    if (!r.rigaId) return 1;
    return 1;   // v9.6.0: anche le macchine consegnate si possono togliere (tornano in casa disponibili, con conferma)
    const a = macArticolo(r.articolo_id);
    const consegnate = ordPezziRiga(r.rigaId).filter(p => p.stato === 'CONSEGNATA');
    if (!consegnate.length) return 1;
    if (a && macIsSet(a.id)) {
        let min = 1;
        macComponenti(a.id).forEach(c => {
            const n = consegnate.filter(p => p.articolo_id === c.componente_id).length;
            min = Math.max(min, Math.ceil(n / c.quantita));
        });
        return min;
    }
    return Math.max(1, consegnate.length);
}

// v8.15.0: macchine in conto esposizione vendute al collaboratore ("Venduta" dal conto esposizione):
// solo per l'ordine che si sta compilando possono essere scelte anche se sono in esposizione.
let ordEspPermessi = new Set();
function ordPezzoLibero(p) {
    return !!p && p.stato === 'IN_CASA' && !p.cliente &&
        (!(typeof macInEsposizione === 'function' && macInEsposizione(p)) || ordEspPermessi.has(p.id));
}

function ordDisponibiliArticolo(articoloId) {
    return macPezzi.filter(p => p.articolo_id === articoloId && ordPezzoLibero(p))
        .sort((x, y) => x.id - y.id);
}

// Macchine ordinate al fornitore senza cliente (es. prestagionale): "in arrivo, libere".
// Si prende per prima quella ordinata prima (arriva prima).
function ordInArrivoArticolo(articoloId) {
    return macPezzi.filter(p => p.articolo_id === articoloId && p.stato === 'ORDINATA' && !p.cliente && !p.ordine_id)
        .sort(macConfrontaOf);
}

// Proposta per una riga: in casa se ci sono, altrimenti in arrivo (prestagionale libero), altrimenti da ordinare
function ordDisponibilitaProposta(r) {
    const fab = ordFabbisogno(r);
    if (fab.every(f => ordDisponibiliArticolo(f.art.id).length >= f.n)) return 'DISPONIBILE';
    if (fab.length && fab.every(f => ordInArrivoArticolo(f.art.id).length >= f.n)) return 'IN_ARRIVO';
    return 'DA_ORDINARE';
}

// Testo "consegna" delle prime N macchine in arrivo di un articolo (dagli ordini al fornitore)
function ordTestoInArrivo(articoloId, n) {
    const lista = ordInArrivoArticolo(articoloId).slice(0, Math.max(1, n));
    const testi = [...new Set(lista.map(p => macOfTesto(p)).filter(Boolean))];
    return testi.join(' / ');
}

// ========================================
// CARICAMENTO
// ========================================
async function ordCaricaDati() {
    // v8.19.0: ordini e righe insieme (prima uno dopo l'altro)
    const [ordini, righe] = await Promise.all([
        macFetchAll('macchine_ordini', 'id'),
        macFetchAll('macchine_ordini_righe', 'id'),
        ordEasyCaricaStati()   // v8.10.7: stato verso EASY (gestisce da solo i suoi errori)
    ]);
    ordOrdini = ordini;
    ordRighe = righe;
    ordCaricati = true;
}

async function openOrdiniClienti() {
    if (!macPuoGestire()) return;
    // dic 2026: i programmi per il PDF si scaricano subito (il primo PDF non deve aspettarli)
    setTimeout(() => { if (typeof pdfCaricaLibrerie === 'function') pdfCaricaLibrerie().catch(() => {}); }, 1500);
    // Pulsanti di prova (Drive) solo per l'admin
    const provaDrive = document.getElementById('ord-prova-drive');
    if (provaDrive) provaDrive.classList.toggle('hidden', currentUserRole !== 'admin');
    ordSwitchTab(sessionStorage.getItem('ordiniTab') || 'elenco', true);
    const container = document.getElementById('ord-container');
    if (container && !ordCaricati) {
        container.innerHTML = '<div class="card"><p style="text-align:center">&#8987; Caricamento ordini...</p></div>';
    }
    const inizio = Date.now();
    try {
        // v8.19.0: listino, macchine, ordini e utenti insieme (prima uno dopo l'altro)
        const [, , , utenti] = await Promise.all([
            listinoArticoliAggiorna(),   // v8.8.2: sempre gli articoli aggiornati
            macCaricaDati(),
            ordCaricaDati(),
            typeof loadAllUsers === 'function' ? loadAllUsers() : Promise.resolve(null)
        ]);
        if (typeof loadAllUsers === 'function') {
            ordUtenti = utenti;
            ordPopolaOperatori();
        }
        console.log('Ordini clienti caricati in ' + (Date.now() - inizio) + ' ms');
    } catch (error) {
        console.error('Errore caricamento ordini:', error);
        if (container) {
            container.innerHTML = '<div class="card"><p style="text-align:center">&#10060; Errore caricamento ordini: ' + macEsc(error.message) +
                '</p><p style="text-align:center">Hai eseguito lo script <strong>ordini-clienti-setup.sql</strong> su Supabase?</p></div>';
        }
        return;
    }
    // Modulo pulito alla prima apertura (il browser a volte rimette i dati scritti prima del ricaricamento)
    // e quando si rientra lasciando a meta' una modifica
    if (!ordModuloPronto || ordInModifica) { ordNuovoModulo(); ordModuloPronto = true; }
    ordRenderElenco();
    ordRenderFormRighe();
    ordFirmaAdatta();
    // Listini fornitori in sottofondo: servono alla ricerca articoli (sezione "Dai listini fornitori")
    if (typeof lfCaricaDati === 'function' && typeof lfPuoVedere === 'function' && lfPuoVedere() && !lfCaricato) {
        lfCaricaDati().catch(err => console.warn('Listini fornitori non caricati:', err));
    }
    // Bozza dal listino
    await ordBozzaAggiorna();
    if (sessionStorage.getItem('ordBozzaDaUsare')) {
        sessionStorage.removeItem('ordBozzaDaUsare');
        await ordBozzaUsa();
    }
    // v8.15.0: "Venduta" dal conto esposizione
    if (typeof macEdVenditaUsa === 'function') await macEdVenditaUsa();
}

function ordSwitchTab(tab, senzaRender) {
    if (['elenco', 'nuovo'].indexOf(tab) === -1) tab = 'elenco';
    sessionStorage.setItem('ordiniTab', tab);
    document.querySelectorAll('#tabs-ordini .tab-btn').forEach(b => b.classList.toggle('active', b.dataset.ordTab === tab));
    document.querySelectorAll('#section-ordini-clienti .tab-content').forEach(c => c.classList.toggle('active', c.id === 'tab-ord-' + tab));
    if (senzaRender) return;
    if (tab === 'elenco') ordRenderElenco();
    else { ordRenderFormRighe(); setTimeout(ordFirmaAdatta, 30); }
}

async function ordRicarica() {
    try {
        await Promise.all([macCaricaDati(), ordCaricaDati()]);   // v8.19.0: insieme
    } catch (error) {
        console.error('Errore ricarica ordini:', error);
    }
    ordRenderElenco();
}

// ========================================
// STATO DELL'ORDINE (calcolato dalle macchine collegate)
// ========================================
function ordPezziOrdine(o) {
    return macPezzi.filter(p => p.ordine_id === o.id);
}

function ordStato(o) {
    if (o.annullato_at) return 'ANNULLATO';
    const pezzi = ordPezziOrdine(o);
    if (pezzi.length === 0) return o.consegnato_at ? 'CONSEGNATO' : 'IN_CASA';
    const ordine = ['DA_ORDINARE', 'ORDINATA', 'IN_CASA', 'CONSEGNATA'];
    const minimo = Math.min.apply(null, pezzi.map(p => ordine.indexOf(p.stato)));
    return ['DA_ORDINARE', 'ORDINATO', 'IN_CASA', 'CONSEGNATO'][minimo];
}

function ordBadgeStato(stato) {
    const s = ORD_STATI[stato] || ORD_STATI.IN_CASA;
    return '<span class="ord-stato ord-stato-' + stato.toLowerCase() + '"><span class="mac-quadro mac-quadro-mini ' + s.classe + '">' +
        (stato === 'CONSEGNATO' ? '&#10005;' : '') + '</span>' + s.etichetta + '</span>';
}

function ordRigheOrdine(o) {
    // v9.8.0: la consegna a domicilio sempre per ultima
    return ordRighe.filter(r => r.ordine_id === o.id).sort((a, b) => (a.servizio ? 1 : 0) - (b.servizio ? 1 : 0) || a.posizione - b.posizione);
}

// dic 2026: ordine CON SCONTRINO con almeno una macchina consegnata e non ancora saldato
// (le fatture hanno i loro tempi di pagamento: non contano). Lo stesso calcolo e' nel report del sabato
// (supabase/report-incassi.ts, calcolaNonSaldati).
function ordDaSaldareEuro(o) {
    return Math.round(((Number(o.totale) || 0) - (Number(o.acconto) || 0)) * 100) / 100;
}
function ordConsegnatoNonSaldato(o) {
    if (!o || o.annullato_at || o.pagato || o.documento !== 'SCONTRINO') return false;
    if (!(ordDaSaldareEuro(o) > 0)) return false;
    return !!o.consegnato_at || ordPezziOrdine(o).some(p => p.stato === 'CONSEGNATA');
}
// dic 2026: consegna parziale (alcune macchine consegnate, altre no)
function ordBadgeParziale(o) {
    if (o.annullato_at) return '';
    const pz = ordPezziOrdine(o);
    const cons = pz.filter(p => p.stato === 'CONSEGNATA').length;
    return cons > 0 && cons < pz.length
        ? ' <span class="ord-badge-parziale" title="Consegnate ' + cons + ' macchine su ' + pz.length + '">CONSEGNATO IN PARTE ' + cons + '/' + pz.length + '</span>'
        : '';
}
function ordBadgeNonSaldato(o) {
    return ordConsegnatoNonSaldato(o)
        ? ' <span class="ord-badge-nonsaldato" title="Consegnato con scontrino e non ancora saldato">DA SALDARE ' + macEuro(ordDaSaldareEuro(o)) + '</span>'
        : '';
}

// Ordini che passano i filtri dell'elenco (anno, stato, ricerca). v8.10.8: usata anche dal report
function ordFiltraOrdini() {
    const selAnno = document.getElementById('ord-f-anno');
    const anno = selAnno ? selAnno.value : 'TUTTI';
    const stato = document.getElementById('ord-f-stato').value;
    const ricerca = listinoPulisciTesto(document.getElementById('ord-search').value) || '';
    return ordOrdini.filter(o => {
        if (anno && anno !== 'TUTTI' && String(o.anno) !== anno) return false;
        if (stato === 'EASY') { if (!ordEasyDaSistemare(o)) return false; }
        else if (stato === 'NON_SALDATI') { if (!ordConsegnatoNonSaldato(o)) return false; }
        else if (stato && ordStato(o) !== stato) return false;
        if (!ricerca) return true;
        const testo = [ordNumero(o), o.cliente, o.indirizzo, o.telefono, o.note, o.operatore]
            .concat(ordRigheOrdine(o).map(r => r.descrizione + ' ' + (r.codice || '')))
            .concat(ordPezziOrdine(o).map(p => p.matricola || ''))
            .filter(Boolean).join(' ').toUpperCase();
        return ricerca.split(' ').every(p => testo.indexOf(p) !== -1);
    }).sort((a, b) => (b.anno - a.anno) || (b.numero - a.numero));
}

// ========================================
// ELENCO ORDINI
// ========================================
function ordRenderElenco() {
    const container = document.getElementById('ord-container');
    if (!container || !ordCaricati) return;

    // Anni disponibili
    const selAnno = document.getElementById('ord-f-anno');
    const annoCorrente = new Date().getFullYear();
    const anni = [...new Set(ordOrdini.map(o => o.anno).concat([annoCorrente]))].sort((a, b) => b - a);
    const annoScelto = selAnno.value || String(annoCorrente);
    selAnno.innerHTML = '<option value="TUTTI">Tutti gli anni</option>' + anni.map(a => '<option value="' + a + '">' + a + '</option>').join('');
    selAnno.value = anni.map(String).indexOf(annoScelto) !== -1 || annoScelto === 'TUTTI' ? annoScelto : String(annoCorrente);

    const lista = ordFiltraOrdini();

    document.getElementById('ord-count').textContent = lista.length + (lista.length === 1 ? ' ordine' : ' ordini');

    if (lista.length === 0) {
        container.innerHTML = '<div class="card"><p style="text-align:center">' +
            (ordOrdini.length ? 'Nessun ordine con questi filtri' : 'Nessun ordine. Crea il primo dalla scheda <strong>Nuovo ordine</strong>.') + '</p></div>';
        return;
    }

    let righeTab = '';
    let schede = '';
    lista.forEach(o => {
        const righe = ordRigheOrdine(o);
        const articoli = righe.map(r => (r.quantita > 1 ? r.quantita + ' x ' : '') + r.descrizione).join(', ');
        const st = ordStato(o);
        righeTab +=
            '<tr class="ord-riga-click' + (st === 'ANNULLATO' ? ' ord-annullato' : '') + '" data-ordine="' + o.id + '">' +
                '<td><strong>' + ordNumero(o) + '</strong></td>' +
                '<td>' + ordDataIt(o.data) + '</td>' +
                '<td><strong>' + macEsc(o.cliente) + '</strong>' + (o.operatore ? '<br><small class="ord-operatore">' + macEsc(o.operatore) + '</small>' : '') +
                    (o.senza_installazione ? ' <span class="ord-badge-noinst" title="Senza servizio di installazione">NO INST.</span>' : '') + '</td>' +
                '<td class="ord-col-articoli">' + macEsc(articoli) + '</td>' +
                '<td class="ord-col-totale">' + macEuro(o.totale) + '</td>' +
                '<td>' + ordBadgeStato(st) + ordBadgeParziale(o) + ordBadgeNonSaldato(o) + '</td>' +
            '</tr>';
        schede +=
            '<div class="ord-card' + (st === 'ANNULLATO' ? ' ord-annullato' : '') + '" data-ordine="' + o.id + '">' +
                '<div class="ord-card-top"><strong>N. ' + ordNumero(o) + '</strong><span>' + ordDataIt(o.data) + (o.operatore ? ' &middot; ' + macEsc(o.operatore) : '') + '</span></div>' +
                '<div class="ord-card-cliente">' + macEsc(o.cliente) + (o.senza_installazione ? ' <span class="ord-badge-noinst">NO INST.</span>' : '') + '</div>' +
                '<div class="ord-card-articoli">' + macEsc(articoli) + '</div>' +
                '<div class="ord-card-bottom"><span>' + ordBadgeStato(st) + ordBadgeParziale(o) + ordBadgeNonSaldato(o) + '</span><strong>' + macEuro(o.totale) + '</strong></div>' +
            '</div>';
    });

    container.innerHTML =
        '<div class="listino-gruppo">' +
            '<div class="listino-desktop"><div class="table-container">' +
                '<table class="listino-table ord-table"><thead><tr><th>N.</th><th>Data</th><th>Cliente</th><th>Articoli</th><th>Totale</th><th>Stato</th></tr></thead>' +
                '<tbody>' + righeTab + '</tbody></table>' +
            '</div></div>' +
            '<div class="listino-mobile">' + schede + '</div>' +
        '</div>';
}

// ========================================
// NUOVO ORDINE (modulo)
// ========================================
const ORD_CAMPI = ['data', 'operatore', 'cliente', 'indirizzo', 'telefono', 'email', 'cf', 'piva', 'pec', 'note', 'pagamento'];

// ---------- Documento fiscale: SCONTRINO o FATTURA (obbligatorio, uno solo) ----------
const ORD_DOCUMENTI = { SCONTRINO: 'Scontrino', FATTURA: 'Fattura' };

function ordLeggiDocumento() {
    const el = document.querySelector('#ord-documento-box input[data-documento]:checked');
    return el ? el.dataset.documento : null;
}

function ordImpostaDocumento(val) {
    document.querySelectorAll('#ord-documento-box input[data-documento]').forEach(el => {
        el.checked = el.dataset.documento === val;
        el.closest('label').classList.toggle('scelta', el.checked);
    });
    ordRenderFatture();
}

// ---------- Fatture (v8.3.0): con "Fattura" si scrivono numero e data (anche dopo) ----------
// Colonna fatture di macchine_ordini: [{ tipo: ACCONTO | SALDO | COMPLESSIVA, numero, data }] (supabase/ordini-fatture.sql)
const ORD_TIPI_FATTURA = { ACCONTO: 'di acconto', SALDO: 'di saldo', COMPLESSIVA: 'complessiva' };
let ordFatture = [];   // fatture nel modulo: { tipo, numero, data }

function ordRenderFatture() {
    const box = document.getElementById('ord-fatture-box');
    if (!box) return;
    const fattura = ordLeggiDocumento() === 'FATTURA';
    box.classList.toggle('hidden', !fattura);
    if (!fattura) return;
    const lista = document.getElementById('ord-fatture-lista');
    // v9.6.1: si scrive il riferimento del DDT (numero e data), non piu' la fattura (stessa colonna "fatture")
    lista.innerHTML = !ordFatture.length
        ? '<div class="ord-acconti-vuoto">Nessun DDT ancora: aggiungi il riferimento quando lo fai (anche dopo).</div>'
        : ordFatture.map((f, i) => '<div class="ord-fattura-riga ord-ddt-riga">' +
            '<span class="ord-ddt-etich">Rif. DDT n.</span>' +
            '<input type="text" autocomplete="off" placeholder="numero DDT" value="' + macEsc(f.numero || '') + '" oninput="ordFatturaCampo(' + i + ', \'numero\', this.value)">' +
            '<input type="date" value="' + macEsc(f.data || '') + '" max="' + ordOggiISO() + '" title="Data del DDT" onchange="ordFatturaCampo(' + i + ', \'data\', this.value)">' +
            '<button type="button" class="ord-acconto-togli" title="Togli questo DDT" onclick="ordTogliFattura(' + i + ')">&#10006;</button>' +
        '</div>').join('');
}

function ordAggiungiFattura() {
    ordFatture.push({ tipo: 'DDT', numero: '', data: ordOggiISO() });   // v9.6.1: riferimento DDT
    ordRenderFatture();
    const campi = document.querySelectorAll('#ord-fatture-lista .ord-fattura-riga input[type="text"]');
    if (campi.length) campi[campi.length - 1].focus();
}

function ordTogliFattura(i) {
    ordFatture.splice(i, 1);
    ordRenderFatture();
}

function ordFatturaCampo(i, campo, valore) {
    if (ordFatture[i]) ordFatture[i][campo] = valore;
}

// Fatture del modulo: { lista, errore }
function ordLeggiFatture() {
    if (ordLeggiDocumento() !== 'FATTURA') return { lista: [], errore: null };
    const lista = [];
    let errore = null;
    ordFatture.forEach((f, i) => {
        const numero = listinoPulisciTesto(f.numero);
        if (!numero) return;   // senza numero la riga si ignora (la fattura si scrive anche dopo)
        if (!f.data) { errore = errore || 'DDT ' + (i + 1) + ': manca la data'; return; }
        if (f.data > ordOggiISO()) { errore = errore || 'DDT ' + (i + 1) + ': la data &egrave; nel futuro'; return; }
        lista.push({ tipo: f.tipo === 'DDT' || !ORD_TIPI_FATTURA[f.tipo] ? 'DDT' : f.tipo, numero: numero, data: f.data });
    });
    lista.sort((x, y) => String(x.data).localeCompare(String(y.data)));
    return { lista: errore ? [] : lista, errore: errore };
}

// Mandate solo se ci sono (o se c'erano): l'app funziona anche prima dello script
function ordCampiFatture(prima) {
    const f = ordLeggiFatture();
    if (f.lista.length || (prima && Array.isArray(prima.fatture) && prima.fatture.length)) return { fatture: f.lista };
    return {};
}

// v9.6.1: "rif. DDT n. 120 del 21/11/2026" (le righe vecchie scritte come fattura restano "fatt. n. ...")
function ordFattureTesto(o) {
    const lista = o && Array.isArray(o.fatture) ? o.fatture : [];
    return lista.map(f => (ORD_TIPI_FATTURA[f.tipo] ? 'fatt. n. ' : 'rif. DDT n. ') + f.numero + ' del ' + ordDataIt(f.data)).join('; ');
}

// Cliente "MACCHINA DA PROVE" (macchine per le prove): scontrino / fattura non obbligatori
function ordMacchinaDaProve(cliente) {
    return /^MACCHIN[AE]\s+(DA|PER)\s+PROV[AE]$/.test(String(cliente || '').trim().toUpperCase().replace(/\s+/g, ' '));
}

// La colonna c'e' su Supabase? (se gli ordini caricati hanno il campo)
function ordColonnaDocumento() {
    return ordOrdini.some(o => Object.prototype.hasOwnProperty.call(o, 'documento'));
}

function ordNuovoModulo() {
    ordInModifica = null;
    ordEspPermessi = new Set();   // v8.15.0
    if (typeof macEdVenditaInCorso !== 'undefined') macEdVenditaInCorso = null;
    ordFormRighe = [];
    ORD_CAMPI.forEach(c => { document.getElementById('ord-' + c).value = ''; });
    ordEasyRichiesta = null;
    ordEasyCliente = null;
    ordImpostaEasy(null);
    ordCliImpostaModo('cerca');
    document.getElementById('ord-data').value = ordOggiISO();
    document.getElementById('ord-operatore').value = ordNomeUtente(macUtente());
    document.getElementById('ord-art-search').value = '';
    document.getElementById('ord-form-titolo').innerHTML = '&#128221; Nuovo ordine';
    document.getElementById('ord-salva').innerHTML = '&#128190; Salva ordine';
    document.getElementById('ord-annulla-form').innerHTML = 'Svuota';
    document.getElementById('ord-aggiungi-box').classList.remove('hidden');
    ordFirmaPulisci();
    ordFatture = [];
    ordImpostaDocumento(null);
    if (document.getElementById('ord-note-interne')) document.getElementById('ord-note-interne').value = '';   // v9.6.4
    document.getElementById('ord-senza-installazione').checked = false;
    if (document.getElementById('ord-privacy')) document.getElementById('ord-privacy').checked = false;   // v9.6.0
    document.getElementById('ord-sconto').value = '';
    ordAcconti = [];
    ordRenderAcconti();
    document.getElementById('ord-pagato').checked = false;
    document.getElementById('ord-saldo-data').value = '';
    document.getElementById('ord-consegnato').checked = false;
    document.getElementById('ord-consegnato-data').value = ordOggiISO();
    document.getElementById('ord-consegnato-data-box').classList.add('hidden');
    document.getElementById('ord-consegnato-box').classList.remove('hidden');
    ordMetodiForm({});   // v9.2.1: elenco dei pagamenti EASY
    ordAggiornaSenzaInstallazione();
    ordRenderFormRighe();
}

function ordAggiungiArticolo(a) {
    document.getElementById('ord-art-search').value = '';
    const unitario = ordPrezzoUnitario(a);
    const riga = {
        articolo_id: a.id,
        descrizione: ordDescrizioneArticolo(a),
        codice: a.modello || '',
        quantita: 1,
        prezzo_totale: unitario,
        disponibilita: 'DISPONIBILE',
        prezzoManuale: false
    };
    // Se non ce n'e' in casa: "in arrivo" se c'e' un prestagionale libero, altrimenti "da ordinare"
    riga.disponibilita = ordDisponibilitaProposta(riga);
    ordFormRighe.push(riga);
    ordRenderFormRighe();
}

// ========================================
// CONSUMABILI NELL'ORDINE (v8.14.0)
// ----------------------------------------
// Riga presa dall'Inventario Consumabili (tabella articoli): descrizione, codice e prezzo di vendita (IVA inclusa).
// Provenienza: SCORTA = al salvataggio scarica il magazzino; ESPOSTO = pezzo in esposizione, il magazzino non si tocca.
// Le modifiche (quantita', provenienza, riga tolta, ordine annullato o eliminato) rimettono a posto il magazzino:
// consumabile_scaricati = pezzi gia' scaricati per la riga (script supabase/ordini-consumabili.sql).
// ========================================
let ordConsumabili = [];
let ordConsCaricati = 0;
let ordConsTimer = null;

async function ordCaricaConsumabili(forza) {
    if (!forza && ordConsumabili.length && Date.now() - ordConsCaricati < 60000) return ordConsumabili;
    const { data, error } = await supabaseClient.from('articoli')
        .select('id,nome,codice_articolo,codice_barre,marca_fornitore,quantita,soglia_minima,prezzo_vendita').order('nome');
    if (error) { console.warn('Consumabili non letti:', error.message); return ordConsumabili; }
    ordConsumabili = data || [];
    ordConsCaricati = Date.now();
    return ordConsumabili;
}

function ordConsTrova(id) {
    return ordConsumabili.find(x => x.id === id) || null;
}

function ordConsNorm(v) {
    return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

async function ordConsCerca() {
    const box = document.getElementById('ord-cons-results');
    const testo = listinoPulisciTesto(document.getElementById('ord-cons-search').value) || '';
    if (testo.length < 2) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    await ordCaricaConsumabili();
    const parole = testo.split(' ').filter(Boolean);
    const trovati = ordConsumabili.filter(x => {
        const t = [x.nome, x.codice_articolo, x.codice_barre, x.marca_fornitore].filter(Boolean).join(' ').toUpperCase();
        return parole.every(p => t.indexOf(p) !== -1);
    }).slice(0, 15);
    box.innerHTML = trovati.length ? trovati.map(x =>
        '<button type="button" class="mac-picker-voce" data-cons="' + x.id + '">' +
            '<span><strong>' + macEsc(x.nome) + '</strong>' + (x.marca_fornitore ? ' <small>' + macEsc(x.marca_fornitore) + '</small>' : '') +
            (x.codice_articolo ? ' <small>cod. ' + macEsc(x.codice_articolo) + '</small>' : '') + '</span>' +
            '<span class="mac-picker-disp' + (Number(x.quantita) > 0 ? '' : ' ord-cons-zero') + '">' + (Number(x.quantita) || 0) + ' in magazzino</span>' +
            '<span class="ord-cons-prezzo">' + macEuro(x.prezzo_vendita) + '</span></button>').join('')
        : '<div class="mac-picker-vuoto">Nessun consumabile trovato: per una cosa che non &egrave; in inventario usa la riga libera a mano.</div>';
    box.classList.remove('hidden');
}

function ordConsAggiungi(x) {
    if (!x) return;
    const box = document.getElementById('ord-cons-results');
    box.classList.add('hidden');
    box.innerHTML = '';
    document.getElementById('ord-cons-search').value = '';
    // stesso consumabile gia' aggiunto (riga nuova): +1
    const gia = ordFormRighe.find(r => r.consumabile_id === x.id && !r.rigaId);
    const prezzo = x.prezzo_vendita !== null && x.prezzo_vendita !== undefined ? Number(x.prezzo_vendita) : null;
    if (gia) {
        gia.quantita = (gia.quantita || 0) + 1;
        if (gia.unitario !== null && gia.unitario !== undefined) gia.prezzo_totale = Math.round(gia.unitario * gia.quantita * 100) / 100;
    } else {
        ordFormRighe.push({
            // v8.14.1: di default "pezzo esposto" (non scarica); "dalle scorte" si sceglie sotto la riga
            articolo_id: null, consumabile_id: x.id, provenienza: 'ESPOSTO', scaricati: 0,
            descrizione: listinoPulisciTesto([x.nome, x.marca_fornitore].filter(Boolean).join(' ')) || '',
            codice: listinoPulisciTesto(x.codice_articolo) || '', quantita: 1,
            unitario: prezzo, prezzo_totale: prezzo, disponibilita: 'LIBERA', prezzoManuale: true
        });
    }
    ordRenderFormRighe();
}

// Codice letto con la fotocamera: codice a barre o codice articolo del consumabile
async function ordConsScan(testo) {
    await ordCaricaConsumabili(true);
    const c = ordConsNorm(testo);
    const x = ordConsumabili.find(z => (z.codice_barre && ordConsNorm(z.codice_barre) === c) || (z.codice_articolo && ordConsNorm(z.codice_articolo) === c));
    if (x) { ordConsAggiungi(x); return; }
    const campo = document.getElementById('ord-cons-search');
    campo.value = String(testo || '').trim();
    ordConsCerca();
}

// Riga consumabile: provenienza e pezzi in magazzino
function ordConsRigaHtml(r, i) {
    if (!r.consumabile_id) return '';
    const x = ordConsTrova(r.consumabile_id);
    const inMag = x ? (Number(x.quantita) || 0) : null;
    return '<div class="ord-riga-info ord-cons-info">&#128230; Consumabile' + (inMag !== null ? ' &middot; in magazzino: <strong>' + inMag + '</strong>' : '') +
        (r.scaricati ? ' &middot; gi&agrave; scaricati: ' + r.scaricati : '') +
        '<select data-campo="provenienza" data-i="' + i + '">' +
            '<option value="SCORTA"' + (r.provenienza === 'SCORTA' ? ' selected' : '') + '>Dalle scorte del magazzino (scarica)</option>' +
            '<option value="ESPOSTO"' + (r.provenienza === 'ESPOSTO' ? ' selected' : '') + '>Pezzo esposto (non scarica)</option>' +
        '</select></div>';
}

// Prima di salvare: abbastanza pezzi in magazzino per le righe "dalle scorte"
async function ordConsControlla(errori) {
    // colonne non ancora create: blocco prima di salvare (se no l'ordine resterebbe a meta')
    if (ordFormRighe.some(r => r.consumabile_id) && ordRighe.length &&
        !ordRighe.some(r => Object.prototype.hasOwnProperty.call(r, 'consumabile_id'))) {
        errori.push('Per le righe dei consumabili esegui prima su Supabase lo script <strong>supabase/ordini-consumabili.sql</strong>');
        return;
    }
    const righe = ordFormRighe.filter(r => r.consumabile_id && r.provenienza === 'SCORTA');
    if (!righe.length) return;
    await ordCaricaConsumabili(true);
    const serve = {};
    righe.forEach(r => { serve[r.consumabile_id] = (serve[r.consumabile_id] || 0) + Math.max(0, (r.quantita || 0) - (r.scaricati || 0)); });
    Object.keys(serve).forEach(id => {
        const x = ordConsTrova(Number(id));
        const q = x ? (Number(x.quantita) || 0) : 0;
        if (serve[id] > q) errori.push('<strong>' + macEsc(x ? x.nome : 'Consumabile') + '</strong>: in magazzino ce ne sono ' + q +
            ', ne servono ' + serve[id] + '. Scegli &quot;Pezzo esposto&quot; o cambia la quantit&agrave;');
    });
}

// Movimento sul magazzino consumabili: quanti > 0 = scarico, < 0 = carico (reso)
async function ordConsMovimento(consId, quanti, nota) {
    if (!consId || !quanti) return;
    const { data: art, error: e1 } = await supabaseClient.from('articoli').select('*').eq('id', consId).single();
    if (e1 || !art) throw new Error('Consumabile ' + consId + ' non trovato: ' + (e1 ? e1.message : ''));
    const nuova = (Number(art.quantita) || 0) - quanti;
    const { error: e2 } = await supabaseClient.from('articoli').update({ quantita: nuova }).eq('id', consId);
    if (e2) throw e2;
    if (typeof magazzinoNotificaScorta === 'function') magazzinoNotificaScorta('consumabili', art, Object.assign({}, art, { quantita: nuova }));
    const { error: e3 } = await supabaseClient.from('movimenti').insert([{
        articolo_id: consId, tipo: quanti > 0 ? 'scarico' : 'carico', quantita: Math.abs(quanti),
        utente: (typeof currentUser !== 'undefined' && currentUser && currentUser.email) || macUtente(), note: nota
    }]);
    if (e3) console.error('Movimento consumabile non registrato:', e3);
}

// Riga salvata: porta il magazzino al giusto (scaricati = quantita' se dalle scorte, 0 se esposto)
async function ordConsAllinea(r, rigaId, nota) {
    if (!r.consumabile_id || !rigaId) return;
    const target = r.provenienza === 'SCORTA' ? Math.max(0, r.quantita || 0) : 0;
    const diff = target - (r.scaricati || 0);
    if (diff) await ordConsMovimento(r.consumabile_id, diff, nota + (diff < 0 ? ' (RESO)' : ''));
    const { error } = await supabaseClient.from('macchine_ordini_righe').update({ consumabile_scaricati: target }).eq('id', rigaId);
    if (error) throw error;
    r.scaricati = target;
}

// Riga tolta / ordine annullato o eliminato: rimette in magazzino quello che era stato scaricato
async function ordConsRendi(rigaDb, nota) {
    if (rigaDb && rigaDb.consumabile_id && Number(rigaDb.consumabile_scaricati) > 0) {
        await ordConsMovimento(rigaDb.consumabile_id, -Number(rigaDb.consumabile_scaricati), nota);
        await supabaseClient.from('macchine_ordini_righe').update({ consumabile_scaricati: 0 }).eq('id', rigaDb.id);
    }
}

function ordConsCampi(r) {
    return r.consumabile_id ? { consumabile_id: r.consumabile_id, consumabile_provenienza: r.provenienza || 'SCORTA' } : {};
}

function ordAggiungiLibera() {
    // v7.11.7: riga libera con quantita' 0 se non la scrivi (cosi' si usa anche come riga di solo testo)
    ordFormRighe.push({ articolo_id: null, descrizione: '', codice: '', quantita: 0, prezzo_totale: null, disponibilita: 'LIBERA', prezzoManuale: true, unitario: null });
    ordRenderFormRighe();
    const inputs = document.querySelectorAll('#ord-righe [data-campo="descrizione"]');
    if (inputs.length) inputs[inputs.length - 1].focus();
}

// Quante macchine servono "disponibili" per articolo, sommando tutte le righe del modulo
function ordRichiesteDisponibili() {
    const tot = {};
    ordFormRighe.forEach(r => {
        if (!r.articolo_id || r.disponibilita !== 'DISPONIBILE') return;
        ordFabbisogno(r).forEach(f => { tot[f.art.id] = (tot[f.art.id] || 0) + f.n; });
    });
    return tot;
}

// Quante macchine "in arrivo" servono per articolo, sommando tutte le righe del modulo
function ordRichiesteInArrivo() {
    const tot = {};
    ordFormRighe.forEach(r => {
        if (!r.articolo_id || r.disponibilita !== 'IN_ARRIVO') return;
        ordFabbisogno(r).forEach(f => { tot[f.art.id] = (tot[f.art.id] || 0) + f.n; });
    });
    return tot;
}

// ---------- Scelta delle macchine / matricole (righe "Disponibile") ----------
// La macchina da consegnare la sceglie SEMPRE l'operatore (niente scelta automatica).
// Per i set si sceglie ogni componente. r.pezziScelti = id delle macchine scelte.

// Macchine gia' scelte da UN'ALTRA riga del modulo
function ordPezziSceltiAltrove(i) {
    const scelti = {};
    ordFormRighe.forEach((r, j) => {
        if (j !== i && r.disponibilita === 'DISPONIBILE') (r.pezziScelti || []).forEach(id => { scelti[id] = true; });
    });
    return scelti;
}

// Macchine scelte della riga che sono di un certo articolo (componente)
function ordSceltiDi(r, articoloId) {
    return (r.pezziScelti || []).filter(id => {
        const p = macPezzi.find(x => x.id === id);
        return p && p.articolo_id === articoloId;
    });
}

// Toglie le scelte in piu' (quantita' scesa) o non piu' valide
function ordSistemaScelte(r) {
    if (r.disponibilita !== 'DISPONIBILE' || !r.articolo_id) { r.pezziScelti = []; return; }
    const tenuti = [];
    ordFabbisogno(r).forEach(f => {
        ordSceltiDi(r, f.art.id).slice(0, f.n).forEach(id => tenuti.push(id));
    });
    r.pezziScelti = tenuti;
}

function ordHtmlSceltaMatricole(r, i) {
    const altrove = ordPezziSceltiAltrove(i);
    const isSet = macIsSet(r.articolo_id);
    const scelti = r.pezziScelti || [];
    return ordFabbisogno(r).map(f => {
        const pezzi = ordDisponibiliArticolo(f.art.id).filter(p => !altrove[p.id]);
        const conta = ordSceltiDi(r, f.art.id).length;
        const stato = conta === f.n
            ? '&#9989; ' + (f.n === 1 ? 'scelta' : 'scelte ' + conta)
            : '&#9888;&#65039; scegli ' + (f.n === 1 ? 'quale consegni' : (f.n - conta) + ' di ' + f.n);
        const titolo = isSet ? macEsc(macNome(f.art)) : 'Quale macchina consegni?';
        return '<div class="ord-matricole' + (conta === f.n ? ' ord-matricole-ok' : '') + '">' +
            '<div class="ord-matricole-testa">' + titolo + ' <small>(' + stato + ')</small></div>' +
            (pezzi.length === 0 ? '<div class="ord-matricole-vuoto">Nessuna macchina libera in casa</div>' :
            pezzi.map(p => {
                const on = scelti.indexOf(p.id) !== -1;
                return '<label class="ord-matr' + (on ? ' scelta' : '') + '">' +
                    '<input type="checkbox" data-scegli="' + i + '" value="' + p.id + '"' + (on ? ' checked' : '') + '>' +
                    '<span class="ord-matr-num">' + (p.matricola ? macEsc(p.matricola) : '<em>senza matricola</em>') + '</span>' +
                    (p.data_carico ? '<small>caricata ' + macData(p.data_carico) + '</small>' : '') +
                '</label>';
            }).join('')) +
        '</div>';
    }).join('');
}

// Dalla ricerca per matricola: mette nell'ordine proprio quella macchina
// ---------- Scanner (v8.13.0) ----------
// Codice letto nell'ordine: codice a barre di un articolo del listino -> lo aggiunge; matricola di una macchina in casa
// libera -> aggiunge proprio quella; EAN di un listino fornitori -> come sceglierlo dall'elenco; altrimenti lo scrive
// nella ricerca (compaiono i risultati).
async function ordScanArticolo(testo) {
    const codice = String(testo || '').trim();
    if (!codice) return;
    const campo = document.getElementById('ord-art-search');
    // 1. codice a barre di un articolo del Listino Agrimacch
    const a = typeof listinoArticoloDaCodiceBarre === 'function' ? listinoArticoloDaCodiceBarre(codice) : null;
    if (a && a.attivo !== false) { campo.value = ''; ordAggiungiArticolo(a); return; }
    // 2. matricola di una macchina (in casa, libera)
    const norm = v => String(v || '').toUpperCase().replace(/[\s\-\/.]/g, '');
    const n = norm(codice);
    const pezzi = (typeof macPezzi !== 'undefined' ? macPezzi : []).filter(p => p.matricola && norm(p.matricola) === n);
    const libero = pezzi.find(ordPezzoLibero);
    if (libero) { await ordAggiungiPezzo(libero); return; }
    if (pezzi.length) {
        const p = pezzi[0];
        const stato = p.stato === 'CONSEGNATA' ? 'consegnata' : p.cliente ? 'gi&agrave; di ' + macEsc(p.cliente) : (p.stato === 'IN_CASA' ? 'in esposizione' : 'non ancora in casa');
        await showCustomAlert('La macchina con matricola <strong>' + macEsc(p.matricola) + '</strong> &egrave; ' + stato + ': non si pu&ograve; aggiungere.', 'Matricola', '&#9888;&#65039;');
        return;
    }
    // 3. EAN di un articolo dei listini fornitori (non ancora nel Listino Agrimacch)
    if (typeof lfArticoli !== 'undefined' && typeof lfUsaInOrdine === 'function') {
        const x = lfArticoli.find(z => z.ean && String(z.ean).replace(/\s/g, '') === codice.replace(/\s/g, ''));
        if (x) {
            const collegato = x.articolo_id ? listinoArticoli.find(y => y.id === x.articolo_id && y.attivo) : null;
            if (collegato) { campo.value = ''; ordAggiungiArticolo(collegato); }
            else lfUsaInOrdine(x.id, ordAggiungiArticolo);
            return;
        }
    }
    // 4. non riconosciuto: lo scrivo nella ricerca
    campo.value = codice;
    campo.dispatchEvent(new Event('input'));
    campo.focus();
}

// Codice fiscale dalla tessera sanitaria (codice a barre sul retro)
async function ordScanCodiceFiscale(testo) {
    const cf = String(testo || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!/^[A-Z]{6}[0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/.test(cf)) {
        await showCustomAlert('Il codice letto (<strong>' + macEsc(testo) + '</strong>) non sembra un codice fiscale.<br>' +
            'Inquadra il <strong>codice a barre sul retro</strong> della tessera sanitaria, oppure scrivilo a mano.', 'Codice fiscale', '&#9888;&#65039;');
        return;
    }
    const campo = ordEasyCampo('codice_fiscale');
    campo.value = cf;
    campo.dispatchEvent(new Event('change'));   // controlla se il cliente c'e' gia' in EASY
}

async function ordAggiungiPezzo(p) {
    document.getElementById('ord-art-search').value = '';
    const a = macArticolo(p.articolo_id);
    if (!a) return;
    if (ordFormRighe.some(r => (r.pezziScelti || []).indexOf(p.id) !== -1)) {
        await showCustomAlert('La macchina con matricola <strong>' + macEsc(p.matricola || '') + '</strong> &egrave; gi&agrave; in questo ordine.', 'Matricola', '&#8505;&#65039;');
        return;
    }
    let r = ordFormRighe.find(x => x.articolo_id === a.id && x.disponibilita === 'DISPONIBILE' && !macIsSet(a.id));
    if (r) {
        r.pezziScelti = (r.pezziScelti || []).concat([p.id]);
        if (r.pezziScelti.length > r.quantita) {
            r.quantita = r.pezziScelti.length;
            if (!r.prezzoManuale) {
                const unit = ordPrezzoUnitario(a);
                r.prezzo_totale = unit !== null ? Math.round(unit * r.quantita * 100) / 100 : null;
            }
        }
    } else {
        r = {
            articolo_id: a.id, descrizione: ordDescrizioneArticolo(a), codice: a.modello || '',
            quantita: 1, prezzo_totale: ordPrezzoUnitario(a), disponibilita: 'DISPONIBILE',
            prezzoManuale: false, pezziScelti: [p.id]
        };
        ordFormRighe.push(r);
    }
    ordRenderFormRighe();
}

// Riquadrini "Montata pronta all'uso" / "In scatola" (solo righe con articolo, MAC_MONTAGGIO_RUOLI)
function ordHtmlMontaggio(r, i) {
    if (!r.articolo_id || !macPuoMontaggio()) return '';
    const casella = (val) => '<label class="ord-mont' + (r.montaggio === val ? ' scelta' : '') + '">' +
        '<input type="checkbox" data-montaggio="' + val + '" data-i="' + i + '"' + (r.montaggio === val ? ' checked' : '') + '> ' +
        MAC_MONTAGGIO[val].testo + '</label>';
    return '<div class="ord-montaggio">' + casella('MONTATA') + casella('SCATOLA') + '</div>';
}

// v8.12.1: "Senza servizio di installazione" solo se nell'ordine c'e' un robot o un antizanzare
// (stessa regola della richiesta di montaggio: attrezzo del listino o descrizione con ROBOT o ZANZAR)
function ordCeInstallabile() {
    return ordFormRighe.some(r => {
        if (r.consumabile_id) return false;   // le righe dei consumabili non sono robot / antizanzare
        const a = r.articolo_id ? macArticolo(r.articolo_id) : null;
        const testo = ((a && a.attrezzo) || '') + ' ' + (r.descrizione || '');
        return /ROBOT|ZANZAR/i.test(testo);
    });
}

function ordAggiornaNoInst() {
    const casella = document.getElementById('ord-senza-installazione');
    const riga = casella ? casella.closest('.ord-check-noinst') : null;
    if (!riga) return;
    const serve = ordCeInstallabile();
    // ordine vecchio gia' firmato "senza installazione": la dichiarazione resta com'era
    const giaFirmato = !!(ordInModifica && ordInModifica.senza_installazione);
    // niente robot / antizanzare: casella nascosta e tolta (con la sua dichiarazione)
    if (!serve && casella.checked && !giaFirmato) {
        casella.checked = false;
        ordAggiornaSenzaInstallazione();
    }
    riga.classList.toggle('hidden', !serve && !(giaFirmato && casella.checked));
}

function ordRenderFormRighe() {
    const box = document.getElementById('ord-righe');
    if (!box) return;
    ordAggiornaNoInst();
    ordConsegnaRender();   // v9.8.0
    if (!ordFormRighe.some(r => !r.servizio)) {
        box.innerHTML = '<p class="mac-aiuto">Nessun articolo. Cerca qui sotto nel listino oppure aggiungi una riga libera.</p>';
        ordAggiornaTotale();
        return;
    }
    const richieste = ordRichiesteDisponibili();
    box.innerHTML = ordFormRighe.map((r, i) => {
        if (r.servizio) return '';   // consegna a domicilio: ha il suo riquadro
        const a = r.articolo_id ? macArticolo(r.articolo_id) : null;
        const nuove = ordQtaNuove(r);
        // Riga gia' salvata (ordine in modifica): cosa c'e' gia' nell'ordine
        let giaHtml = '';
        if (r.rigaId && a) {
            const pz = ordPezziRiga(r.rigaId);
            const conta = {};
            pz.forEach(p => { conta[p.stato] = (conta[p.stato] || 0) + 1; });
            const consegnate = conta.CONSEGNATA || 0;
            giaHtml = '<div class="ord-riga-info ord-riga-gia">&#128203; Gi&agrave; nell\'ordine (' + r.quantitaOrig + '): ' +
                (MAC_ORDINE_STATI.filter(st => conta[st]).map(st => conta[st] + ' ' + MAC_STATI[st].etichetta.toLowerCase()).join(', ') || 'nessuna macchina') +
                (r.quantita < r.quantitaOrig ? '<br>&#8617;&#65039; Ne togli ' + (r.quantitaOrig - r.quantita) + ': prima le da ordinare, poi le ordinate (restano ordinate senza cliente), poi quelle in casa (tornano disponibili)' : '') +
                (consegnate ? '<br>&#9888;&#65039; ' + consegnate + ' gi&agrave; consegnat' + (consegnate === 1 ? 'a' : 'e') + ': si tolgono per ultime e tornano in casa disponibili' : '') +
                (nuove > 0 ? '<br>&#10133; Ne aggiungi ' + nuove + ': scegli qui sotto da dove arrivano' : '') +
                '</div>';
        }
        let info = '';
        if (a && nuove > 0) {
            const fab = ordFabbisogno(r);
            const isSet = macIsSet(a.id);
            const disp = isSet ? macSetComponibili(a.id) : ordDisponibiliArticolo(a.id).length;
            const pochi = r.disponibilita === 'DISPONIBILE' && fab.some(f => ordDisponibiliArticolo(f.art.id).length < (richieste[f.art.id] || 0));
            const unit = ordPrezzoUnitario(a);
            // In arrivo libere (ordinate al fornitore senza cliente, es. prestagionale)
            const inArrivo = fab.map(f => ({ f: f, n: ordInArrivoArticolo(f.art.id).length }));
            const totArrivo = inArrivo.reduce((t, x) => t + x.n, 0);
            const richArrivo = r.disponibilita === 'IN_ARRIVO' ? ordRichiesteInArrivo() : {};
            const pochiArrivo = r.disponibilita === 'IN_ARRIVO' && fab.some(f => ordInArrivoArticolo(f.art.id).length < (richArrivo[f.art.id] || 0));
            let rigaArrivo = '';
            if (totArrivo || r.disponibilita === 'IN_ARRIVO') {
                rigaArrivo = '<br>&#128666; In arrivo libere: <strong>' +
                    (isSet ? inArrivo.map(x => macEsc(macNome(x.f.art)) + ' ' + x.n).join(', ') : inArrivo[0].n) + '</strong>';
                const testo = fab.map(f => ordTestoInArrivo(f.art.id, f.n)).filter(Boolean).join(' / ');
                if (testo) rigaArrivo += ' <span class="ord-riga-arrivo">(' + macEsc(testo) + ')</span>';
                if (r.disponibilita === 'IN_ARRIVO') {
                    rigaArrivo += pochiArrivo ? ' &mdash; &#9888;&#65039; non bastano: metti &quot;Da ordinare&quot; o dividi la riga'
                        : '<br><small>Se al cliente la consegna non va bene, metti &quot;Da ordinare&quot;: finisce negli ordini da fare.</small>';
                }
            }
            info = '<div class="ord-riga-info' + (pochi || pochiArrivo ? ' ord-riga-poche' : '') + '">' +
                (isSet ? '&#129513; Set: ' + macEsc(macDescrizioneComponenti(a.id)) + '<br>' : '') +
                '&#127968; In casa disponibili: <strong>' + disp + (isSet ? ' set' : '') + '</strong>' +
                (pochi ? ' &mdash; &#9888;&#65039; non bastano: metti &quot;Da ordinare&quot; o dividi la riga' : '') +
                (unit !== null ? ' &middot; prezzo proposto ' + macEuro(unit) + ' cad.' : '') +
                rigaArrivo +
                '</div>';
            if (r.disponibilita === 'DISPONIBILE') info += ordHtmlSceltaMatricole(r, i);
        }
        const sceltaDisp = a && r.rigaId && nuove === 0
            ? '<span class="ord-libera">Gi&agrave; nell\'ordine</span>'
            : a
            ? '<select data-campo="disponibilita" data-i="' + i + '">' +
                '<option value="DISPONIBILE"' + (r.disponibilita === 'DISPONIBILE' ? ' selected' : '') + '>Disponibile</option>' +
                (r.disponibilita === 'IN_ARRIVO' || ordFabbisogno(r).some(f => ordInArrivoArticolo(f.art.id).length)
                    ? '<option value="IN_ARRIVO"' + (r.disponibilita === 'IN_ARRIVO' ? ' selected' : '') + '>In arrivo (gi&agrave; ordinata)</option>' : '') +
                '<option value="DA_ORDINARE"' + (r.disponibilita === 'DA_ORDINARE' ? ' selected' : '') + '>Da ordinare</option>' +
              '</select>'
            : '<span class="ord-libera">Riga libera</span>';
        return '<div class="ord-riga-form' + (a ? '' : ' ord-riga-libera') + '">' +
            '<div class="ord-riga-campi">' +
                '<div class="ord-campo ord-campo-descr"><label>Articolo</label>' +
                    '<input type="text" data-campo="descrizione" data-i="' + i + '" value="' + macEsc(r.descrizione) + '" placeholder="Descrizione" autocomplete="off"></div>' +
                '<div class="ord-campo ord-campo-codice"><label>Codice</label>' +
                    '<input type="text" data-campo="codice" data-i="' + i + '" value="' + macEsc(r.codice || '') + '" autocomplete="off"></div>' +
                '<div class="ord-campo ord-campo-qta"><label>Q.t&agrave;</label>' +
                    '<input type="number" min="' + ordQtaMinima(r) + '" max="999" inputmode="numeric" data-campo="quantita" data-i="' + i + '" value="' + r.quantita + '" autocomplete="off"></div>' +
                (a
                    ? '<div class="ord-campo ord-campo-prezzo"><label>P. totale &#8364;</label>' +
                        '<input type="text" inputmode="decimal" data-campo="prezzo_totale" data-i="' + i + '" value="' + listinoNumeroPerForm(r.prezzo_totale) + '" autocomplete="off"></div>' +
                      '<div class="ord-campo ord-campo-disp"><label>Magazzino</label>' + sceltaDisp + '</div>'
                    // v8.4.0: riga libera: prezzo a pezzo, il totale si calcola da solo (quantita' x prezzo)
                    : '<div class="ord-campo ord-campo-prezzo"><label>P. cad. &#8364;</label>' +
                        // v8.5.2: tasto +/- (la tastiera numerica di iPhone non ha il segno meno: sconti, resi, permute)
                        '<div class="ord-segno-box"><input type="text" inputmode="decimal" data-campo="unitario" data-i="' + i + '" value="' + listinoNumeroPerForm(r.unitario) + '" placeholder="a pezzo" autocomplete="off">' +
                        '<button type="button" class="ord-segno" data-segno="' + i + '" title="Cambia segno (importo negativo)">&#177;</button></div></div>' +
                      '<div class="ord-campo ord-campo-disp"><label>P. totale &#8364;</label>' +
                        '<input type="text" inputmode="decimal" data-campo="prezzo_totale" data-i="' + i + '" value="' + listinoNumeroPerForm(r.prezzo_totale) + '" autocomplete="off" title="Si calcola da solo: quantit&agrave; x prezzo a pezzo"></div>') +
                '<button type="button" class="mac-set-togli ord-togli" data-togli="' + i + '" title="Togli riga">&times;</button>' +
            '</div>' + ordHtmlMontaggio(r, i) + ordHtmlRiservatoRiga(r, i) + ordConsRigaHtml(r, i) + giaHtml + info +
        '</div>';
    }).join('');
    ordAggiornaTotale();
}

// ---------- Sconto sul totale ----------
// Si scrive in euro (50) o in percentuale (10%). Le righe restano a prezzo pieno: lo sconto si vede solo sul totale.
function ordSubtotale() {
    return Math.round(ordFormRighe.reduce((s, r) => s + (Number(r.prezzo_totale) || 0), 0) * 100) / 100;
}

// v9.8.0: solo gli articoli, senza la consegna a domicilio (lo sconto vale su questi)
function ordSubtotaleArticoli() {
    return Math.round(ordFormRighe.filter(r => !r.servizio).reduce((s, r) => s + (Number(r.prezzo_totale) || 0), 0) * 100) / 100;
}

// Legge il campo sconto: { euro, percento, errore }
function ordLeggiSconto() {
    const el = document.getElementById('ord-sconto');
    const testo = el ? String(el.value || '').trim() : '';
    if (!testo) return { euro: 0, percento: null, errore: null };
    const sub = ordSubtotaleArticoli();
    if (testo.indexOf('%') !== -1) {
        const p = listinoParseNumero(testo.replace(/%/g, ''));
        if (typeof p !== 'number' || isNaN(p) || p < 0 || p > 100) return { euro: 0, percento: null, errore: 'Sconto: la percentuale deve essere tra 0 e 100' };
        return { euro: Math.round(sub * p) / 100, percento: p, errore: null };
    }
    const n = listinoParseNumero(testo);
    if (typeof n !== 'number' || isNaN(n) || n < 0) return { euro: 0, percento: null, errore: 'Sconto: scrivi un importo in euro (es. 50) o una percentuale (es. 10%)' };
    if (n > sub) return { euro: 0, percento: null, errore: 'Sconto: non pu&ograve; essere pi&ugrave; alto del totale degli articoli' };
    return { euro: Math.round(n * 100) / 100, percento: null, errore: null };
}

// ========================================
// CONSEGNA A DOMICILIO (v9.8.0)
// ----------------------------------------
// E' una riga dell'ordine (libera, non tocca il magazzino) con servizio = 'CONSEGNA' (supabase/consegna-domicilio.sql).
// Nel modulo non sta tra le righe degli articoli ma nel suo riquadro con la spunta; al salvataggio va SEMPRE per ultima
// (cosi' la posizione delle macchine mandata a EASY non cambia). Prezzo dal paese del cliente (Dati aziendali),
// modificabile; 0 = OMAGGIO. Lo sconto dell'ordine vale solo sugli articoli, non sulla consegna.
// ========================================
const ORD_SERV_CONSEGNA = 'CONSEGNA';

function ordConsegnaRiga() {
    return ordFormRighe.find(r => r.servizio === ORD_SERV_CONSEGNA) || null;
}

function ordConsegnaDescrizione(prezzo) {
    return 'SERVIZIO DI CONSEGNA A DOMICILIO' + (prezzo === 0 ? ' OMAGGIO' : '');
}

// Campo servizio da salvare con la riga (mandato solo per la consegna: gli altri ordini funzionano anche senza la colonna)
function ordCampoServizio(r) {
    if (!r.servizio) return {};
    const c = { servizio: r.servizio };
    // variazione di destinazione: mandata solo se c'e' (o se c'era)
    if (r.destSi || r.destPrima) {
        c.destinazione_via = r.destSi ? listinoPulisciTesto(r.destVia) : null;
        c.destinazione_paese = r.destSi ? listinoPulisciTesto(r.destPaese) : null;
    }
    return c;
}

// Importo della consegna di un ordine salvato (0 se non c'e' o se e' omaggio)
function ordConsegnaEuro(o) {
    return Math.round(ordRigheOrdine(o).filter(r => r.servizio === ORD_SERV_CONSEGNA).reduce((t, r) => t + (Number(r.prezzo_totale) || 0), 0) * 100) / 100;
}

// "VIA ROMA 5, NOALE" della riga di consegna di un ordine salvato ('' = indirizzo del cliente)
function ordConsegnaDestinazione(r) {
    return r && r.servizio === ORD_SERV_CONSEGNA ? [r.destinazione_via, r.destinazione_paese].filter(Boolean).join(', ') : '';
}

// Con la variazione di destinazione la tariffa segue il paese di destinazione, non quello del cliente.
// Tariffa per il paese del cliente: { importo, comune } | null. Si guarda la citta' dell'indirizzo ("VIA TREVISO 5, 30035 MIRANO"
// = MIRANO); se l'indirizzo e' scritto senza CAP si cerca in tutto il testo.
function ordConsegnaTariffa(riga) {
    const c = riga || ordConsegnaRiga();
    if (c && c.destSi) {
        const p = String(c.destPaese || '').trim();
        return p && typeof aziendaConsegnaPer === 'function' ? aziendaConsegnaPer(p) : null;
    }
    const ind = String((document.getElementById('ord-indirizzo') || {}).value || '').trim();
    if (!ind || typeof aziendaConsegnaPer !== 'function') return null;
    return aziendaConsegnaPer(ordSpezzaIndirizzo(ind).citta || ind);
}

function ordConsegnaImposta(r, prezzo) {
    r.prezzo_totale = prezzo;
    r.descrizione = ordConsegnaDescrizione(prezzo);
}

function ordConsegnaSpunta(si) {
    const c = ordConsegnaRiga();
    if (si && !c) {
        const r = { articolo_id: null, servizio: ORD_SERV_CONSEGNA, descrizione: '', codice: '', quantita: 1, prezzo_totale: null,
            disponibilita: 'LIBERA', prezzoManuale: true, unitario: null, consegnaManuale: false, consegnaErrore: false,
            destSi: false, destVia: '', destPaese: '' };
        const t = ordConsegnaTariffa(r);
        ordConsegnaImposta(r, t && t.importo !== null ? t.importo : null);
        ordFormRighe.push(r);
    } else if (!si && c) {
        ordFormRighe = ordFormRighe.filter(r => r !== c);
    }
    ordRenderFormRighe();
}

// Cliente o indirizzo cambiato: il prezzo segue il paese, salvo che sia stato scritto a mano
function ordConsegnaAggiorna() {
    const c = ordConsegnaRiga();
    if (c && !c.consegnaManuale) {
        const t = ordConsegnaTariffa();
        ordConsegnaImposta(c, t && t.importo !== null ? t.importo : null);
    }
    ordConsegnaRender();
    if (c) ordAggiornaTotale();
}

function ordConsegnaPrezzoScritto(testo) {
    const c = ordConsegnaRiga();
    if (!c) return;
    const t = String(testo || '').trim();
    const n = t ? listinoParseNumero(t) : null;
    c.consegnaErrore = !!t && (typeof n !== 'number' || isNaN(n) || n < 0);
    c.consegnaManuale = true;
    ordConsegnaImposta(c, !t || c.consegnaErrore ? null : Math.round(n * 100) / 100);
    ordConsegnaRender();
    ordAggiornaTotale();
}

// "usa la tariffa" del paese del cliente
function ordConsegnaUsaTariffa() {
    const c = ordConsegnaRiga();
    if (!c) return;
    c.consegnaManuale = false;
    c.consegnaErrore = false;
    ordConsegnaAggiorna();
}

// Variazione di destinazione: spunta e campi
function ordConsegnaDestSpunta(si) {
    const c = ordConsegnaRiga();
    if (!c) return;
    c.destSi = si;
    ordConsegnaAggiorna();
    if (si) document.getElementById('ord-domicilio-via').focus();
}

function ordConsegnaDestCampo(campo, valore) {
    const c = ordConsegnaRiga();
    if (!c) return;
    c[campo] = valore;
    if (campo === 'destPaese') ordConsegnaAggiorna();
}

function ordConsegnaRender() {
    const casella = document.getElementById('ord-domicilio-si');
    if (!casella) return;
    const c = ordConsegnaRiga();
    casella.checked = !!c;
    document.getElementById('ord-domicilio-box').classList.toggle('hidden', !c);
    if (!c) return;
    document.getElementById('ord-domicilio-dest-si').checked = !!c.destSi;
    document.getElementById('ord-domicilio-dest').classList.toggle('hidden', !c.destSi);
    [['ord-domicilio-via', c.destVia], ['ord-domicilio-paese', c.destPaese]].forEach(([id, v]) => {
        const el = document.getElementById(id);
        if (document.activeElement !== el) el.value = v || '';
    });
    const paesi = document.getElementById('ord-domicilio-paesi');
    if (typeof aziendaZoneConsegna === 'function') {
        paesi.innerHTML = aziendaZoneConsegna().reduce((t, z) => t.concat(z.comuni), []).sort().map(x => '<option value="' + macEsc(x) + '"></option>').join('');
    }
    document.getElementById('ord-domicilio-testo').textContent = ordConsegnaDescrizione(c.prezzo_totale);
    const campo = document.getElementById('ord-domicilio-importo');
    if (document.activeElement !== campo) campo.value = c.prezzo_totale === null || c.prezzo_totale === undefined ? (c.consegnaErrore ? campo.value : '') : listinoNumeroPerForm(c.prezzo_totale);
    const t = ordConsegnaTariffa();
    const indirizzo = String((document.getElementById('ord-indirizzo') || {}).value || '').trim();
    let nota;
    if (c.consegnaErrore) nota = '&#9888;&#65039; Prezzo non valido: scrivi un importo in euro (0 = omaggio).';
    else if (c.destSi && !String(c.destPaese || '').trim()) nota = 'Scrivi il paese di destinazione: il prezzo si compila da solo. Oppure scrivilo tu.';
    else if (!c.destSi && !indirizzo) nota = 'Scegli il cliente: il prezzo si compila dal suo paese. Oppure scrivilo tu.';
    else if (!t) nota = '&#9888;&#65039; Il paese ' + (c.destSi ? 'di destinazione' : 'del cliente') + ' non &egrave; in nessuna zona di consegna: scrivi tu il prezzo.';
    else if (t.importo === null) nota = '&#9888;&#65039; Per ' + macEsc(t.comune) + ' la tariffa non &egrave; ancora impostata in Dati aziendali: scrivi tu il prezzo.';
    else if (c.prezzo_totale === t.importo) nota = 'Tariffa di <strong>' + macEsc(t.comune) + '</strong> (zona ' + t.zona + ').';
    else nota = 'Prezzo scritto a mano. La tariffa di <strong>' + macEsc(t.comune) + '</strong> &egrave; ' + macEuro(t.importo) + ' <button type="button" class="mac-link" id="ord-domicilio-usa">usa questa</button>';
    document.getElementById('ord-domicilio-nota').innerHTML = nota;
}

// Prima di salvare: controllo del prezzo e riga messa in fondo
function ordConsegnaControlla(errori) {
    const c = ordConsegnaRiga();
    if (!c) return;
    if (c.consegnaErrore || c.prezzo_totale === null || c.prezzo_totale === undefined) {
        errori.push('<strong>Consegna a domicilio</strong>: scrivi il prezzo (0 = omaggio)');
    }
    if (c.destSi && (!listinoPulisciTesto(c.destVia) || !listinoPulisciTesto(c.destPaese))) {
        errori.push('<strong>Variazione di destinazione</strong>: scrivi via e paese di consegna');
    }
    if (ordFormRighe[ordFormRighe.length - 1] !== c) {
        ordFormRighe = ordFormRighe.filter(r => r !== c).concat([c]);
        ordRenderFormRighe();   // gli indici delle righe sono cambiati
    }
}

// Colonna nuova mancante su Supabase: quale script eseguire
function ordSuggerisciScript(error) {
    const msg = String(error && error.message || '');
    if (/destinazione_/i.test(msg)) return '<br><br>Esegui su Supabase lo script <strong>supabase/consegna-destinazione.sql</strong> (variazione di destinazione).';
    if (/servizio/i.test(msg)) return '<br><br>Esegui su Supabase lo script <strong>supabase/consegna-domicilio.sql</strong> (consegna a domicilio).';
    if (/consumabile/i.test(msg)) return '<br><br>Esegui su Supabase lo script <strong>supabase/ordini-consumabili.sql</strong> (righe dei consumabili).';
    if (/quantita_check/i.test(msg)) return '<br><br>Esegui su Supabase lo script <strong>supabase/ordini-riga-testo.sql</strong> (righe libere con quantit&agrave; 0).';
    if (/fatture/i.test(msg)) return '<br><br>Esegui su Supabase lo script <strong>supabase/ordini-fatture.sql</strong> (numero e data delle fatture).';
    if (/saldo_operatore/i.test(msg)) return '<br><br>Esegui su Supabase lo script <strong>supabase/ordini-incasso.sql</strong> (iniziali di chi riceve il saldo).';
    if (/acconti|saldo_data/i.test(msg)) return '<br><br>Esegui su Supabase lo script <strong>supabase/ordini-acconti.sql</strong> (acconti con la data e data del saldo).';
    return '';
}

// ---------- Acconti (v7.11.4: piu' acconti, ognuno con la sua data) ----------
// Acconti di un ordine salvato: dalla colonna acconti; vecchi ordini: un acconto senza data
function ordAccontiOrdine(o) {
    if (!o) return [];
    if (Array.isArray(o.acconti) && o.acconti.length) return o.acconti;
    return Number(o.acconto) > 0 ? [{ data: null, importo: Number(o.acconto), metodo: o.metodo_acconto || null }] : [];
}

// v8.3.0: iniziali di chi ha registrato un acconto / il saldo (chi ha ricevuto i soldi)
function ordChi(email) {
    return email && typeof macChi === 'function' ? macChi(email) : '';
}

// Testo "Acconto del 21/11/2026" (o "Acconto versato" se manca la data)
function ordEtichettaAcconto(a) {
    return a && a.data ? 'Acconto del ' + ordDataIt(a.data) : 'Acconto versato';
}

function ordRenderAcconti() {
    const box = document.getElementById('ord-acconti-lista');
    if (!box) return;
    const opz = (sel) => ordMetodiOpzioni(sel, '- metodo -');   // v9.2.1: elenco dei pagamenti EASY (o quello fisso)
    box.innerHTML = !ordAcconti.length ? '<div class="ord-acconti-vuoto">Nessun acconto.</div>' :
        ordAcconti.map((a, i) => '<div class="ord-acconto-riga">' +
            '<input type="date" value="' + macEsc(a.data || '') + '" max="' + ordOggiISO() + '" title="Data dell&#39;acconto" onchange="ordAccontoCampo(' + i + ', \'data\', this.value)">' +
            '<input type="text" inputmode="decimal" autocomplete="off" placeholder="euro" value="' + macEsc(a.importo === null || a.importo === undefined ? '' : String(a.importo).replace('.', ',')) + '" oninput="ordAccontoCampo(' + i + ', \'importo\', this.value)">' +
            '<select title="Pagato con" onchange="ordAccontoCampo(' + i + ', \'metodo\', this.value)">' + opz(a.metodo) + '</select>' +
            '<span class="ord-chi" title="Registrato da (chi ha ricevuto i soldi)">' + macEsc(ordChi(a.operatore || macUtente())) + '</span>' +
            '<button type="button" class="ord-acconto-togli" title="Togli questo acconto" onclick="ordTogliAcconto(' + i + ')">&#10006;</button>' +
        '</div>').join('');
}

function ordAggiungiAcconto() {
    // il primo acconto di un ordine nuovo e' di solito di oggi (versato insieme all'ordine)
    ordAcconti.push({ data: ordOggiISO(), importo: '', metodo: '' });
    ordRenderAcconti();
    ordAggiornaTotale();
    const campi = document.querySelectorAll('#ord-acconti-lista .ord-acconto-riga input[inputmode="decimal"]');
    if (campi.length) campi[campi.length - 1].focus();
}

function ordTogliAcconto(i) {
    ordAcconti.splice(i, 1);
    ordRenderAcconti();
    ordAggiornaTotale();
}

function ordAccontoCampo(i, campo, valore) {
    if (!ordAcconti[i]) return;
    ordAcconti[i][campo] = valore;
    ordAggiornaTotale();
}

// Acconti del modulo: { euro (somma), lista (validi, da salvare), errore }
function ordLeggiAcconto(totale) {
    const lista = [];
    let errore = null;
    ordAcconti.forEach((a, i) => {
        const testo = String(a.importo === null || a.importo === undefined ? '' : a.importo).trim();
        if (!testo && !a.metodo) return;   // riga vuota: si ignora
        const n = listinoParseNumero(testo);
        if (!testo || typeof n !== 'number' || isNaN(n) || n <= 0) { errore = errore || 'Acconto ' + (i + 1) + ': scrivi l&#39;importo in euro (es. 200)'; return; }
        if (!a.data) { errore = errore || 'Acconto ' + (i + 1) + ': manca la data'; return; }
        if (a.data > ordOggiISO()) { errore = errore || 'Acconto ' + (i + 1) + ': la data &egrave; nel futuro'; return; }
        // 21/12/2026: l'ora di registrazione la prende solo un acconto nuovo (una diversa per ognuno);
        // un acconto gia' salvato senza ora resta senza (prima diventava "adesso" e finiva negli incassi di oggi)
        lista.push({ data: a.data, importo: Math.round(n * 100) / 100, metodo: a.metodo || null,
            operatore: a.gia ? (a.operatore || null) : (a.operatore || (typeof macUtente === 'function' ? macUtente() : null)),
            at: a.gia ? (a.at || null) : (a.at || new Date(Date.now() + i).toISOString()) });
    });
    lista.sort((x, y) => String(x.data).localeCompare(String(y.data)));
    const euro = Math.round(lista.reduce((t, a) => t + a.importo, 0) * 100) / 100;
    if (!errore && totale !== undefined && euro > totale + 0.001) errore = 'Acconti: la somma (' + macEuro(euro) + ') &egrave; pi&ugrave; alta del totale';
    return { euro: errore ? 0 : euro, lista: errore ? [] : lista, errore: errore };
}

function ordTotaleForm() {
    return Math.round((ordSubtotale() - ordLeggiSconto().euro) * 100) / 100;
}

function ordErroreAcconto() {
    return ordLeggiAcconto(ordTotaleForm()).errore;
}

// Campi pagamento da salvare: mandati solo se ci sono (o se c'erano), come lo sconto
function ordCampiPagamento(prima) {
    const ac = ordLeggiAcconto(ordTotaleForm());
    const pagato = document.getElementById('ord-pagato').checked;
    const c = {};
    if (ac.euro > 0 || (prima && Number(prima.acconto) > 0)) c.acconto = ac.euro > 0 ? ac.euro : null;
    // elenco degli acconti con le date (mandato solo se c'e' o c'era: i vecchi ordini funzionano anche senza la colonna)
    if (ac.lista.length || (prima && Array.isArray(prima.acconti) && prima.acconti.length)) c.acconti = ac.lista;
    const metodiAcc = [...new Set(ac.lista.map(a => a.metodo).filter(Boolean))].join(' + ') || null;
    if (metodiAcc || (prima && prima.metodo_acconto)) c.metodo_acconto = metodiAcc;
    if (pagato || (prima && prima.pagato)) c.pagato = pagato;
    // data del saldo (quando e' stato pagato tutto)
    const dataSaldo = pagato ? (document.getElementById('ord-saldo-data').value || ordOggiISO()) : null;
    if (dataSaldo || (prima && prima.saldo_data)) c.saldo_data = dataSaldo;
    // v8.3.0: chi registra il saldo (resta quello di prima se era gia' pagato)
    if (pagato && !(prima && prima.pagato)) c.saldo_operatore = macUtente();
    else if (!pagato && prima && prima.saldo_operatore) c.saldo_operatore = null;
    Object.keys(ORD_CAMPI_METODO).forEach(id => {
        const campo = ORD_CAMPI_METODO[id];
        let v = document.getElementById(id).value || null;
        if (campo !== 'metodo_pagamento' && !(ac.euro > 0)) v = null;   // senza acconto niente metodo acconto / saldo
        if (v || (prima && prima[campo])) c[campo] = v;
    });
    return c;
}

// Totale dell'ordine (gia' scontato)
function ordAggiornaTotale() {
    const sub = ordSubtotale();
    const sc = ordLeggiSconto();
    const tot = Math.round((sub - sc.euro) * 100) / 100;
    const ac = ordLeggiAcconto(tot);
    const pagato = document.getElementById('ord-pagato') && document.getElementById('ord-pagato').checked;
    const cSaldo = document.getElementById('ord-saldo-data');
    if (pagato && cSaldo && !cSaldo.value) cSaldo.value = ordOggiISO();   // data del saldo: oggi proposto
    const el = document.getElementById('ord-totale');
    if (el) el.innerHTML = macEuro(tot);
    const det = document.getElementById('ord-totale-dettaglio');
    if (det) {
        const mostra = sc.euro > 0 || sc.errore || ac.errore;
        det.classList.toggle('hidden', !mostra);
        det.innerHTML = !mostra ? '' : (sc.errore ? '<span class="ord-sconto-errore">&#9888;&#65039; ' + sc.errore + '</span>' :
            ac.errore ? '<span class="ord-sconto-errore">&#9888;&#65039; ' + ac.errore + '</span>' :
            '<div><span>Totale articoli</span><span>' + macEuro(ordSubtotaleArticoli()) + '</span></div>' +
            '<div><span>Sconto' + (sc.percento !== null ? ' ' + String(sc.percento).replace('.', ',') + '%' : '') + '</span><span>&minus; ' + macEuro(sc.euro) + '</span></div>' +
            (sub > ordSubtotaleArticoli() ? '<div><span>Consegna a domicilio</span><span>' + macEuro(sub - ordSubtotaleArticoli()) + '</span></div>' : ''));
    }
    // Acconto e saldo sotto il totale
    let saldo = document.getElementById('ord-saldo-dettaglio');
    if (!saldo && el) {
        saldo = document.createElement('div');
        saldo.id = 'ord-saldo-dettaglio';
        saldo.className = 'ord-totale-dettaglio';
        el.closest('.ord-totale-box').insertAdjacentElement('afterend', saldo);
    }
    if (saldo) {
        const mostraSaldo = (ac.euro > 0 && !ac.errore) || pagato;
        const mSal = document.getElementById('ord-metodo-saldo').value;
        const dSal = document.getElementById('ord-saldo-data').value;
        const righeAcc = ac.lista.map(a => '<div><span>' + ordEtichettaAcconto(a) + (a.metodo ? ' (' + macEsc(a.metodo) + ')' : '') + '</span><span>&minus; ' + macEuro(a.importo) + '</span></div>').join('');
        saldo.classList.toggle('hidden', !mostraSaldo);
        saldo.innerHTML = !mostraSaldo ? '' : (pagato ? righeAcc + '<div><span>&#128182; <strong>PAGATO</strong>' + (dSal ? ' il ' + ordDataIt(dSal) : '') + '</span><span>' + macEuro(tot) + '</span></div>' :
            righeAcc +
            '<div><span><strong>DA SALDARE</strong>' + (mSal ? ' (' + macEsc(mSal) + ')' : '') + '</span><strong>' + macEuro(Math.round((tot - ac.euro) * 100) / 100) + '</strong></div>');
    }
    // Metodo dell'acconto e del saldo: solo se c'e' un acconto
    const conAcconto = ac.euro > 0 && !ac.errore;
    document.querySelectorAll('.ord-solo-acconto').forEach(x => x.classList.toggle('hidden', !conAcconto));
    // data del saldo: solo con "Pagato" (oggi proposto)
    const boxSaldo = document.getElementById('ord-saldo-data-box');
    if (boxSaldo) boxSaldo.classList.toggle('hidden', !pagato);
    return tot;
}

// Campo sconto da salvare: mandato solo se c'e' (o se c'era), cosi' funziona anche prima di aggiungere la colonna su Supabase
function ordCampiSconto(prima) {
    const sc = ordLeggiSconto();
    if (!(sc.euro > 0) && !(prima && Number(prima.sconto) > 0)) return {};
    return { sconto: sc.euro > 0 ? sc.euro : null };
}

// Ridisegna le righe subito DOPO l'evento: se si ridisegna mentre un campo
// sta perdendo il fuoco (blur -> change) il browser da' errore
let ordRidisegnoInAttesa = false;
function ordRidisegnaRighe() {
    if (ordRidisegnoInAttesa) return;
    ordRidisegnoInAttesa = true;
    setTimeout(() => {
        ordRidisegnoInAttesa = false;
        ordRenderFormRighe();
    }, 0);
}

// Modifiche ai campi delle righe
function ordCampoRigaCambiato(e) {
    const el = e.target;
    // descrizione di una riga libera cambiata: forse ora c'e' (o non c'e' piu') un robot / antizanzare
    if (el.dataset && el.dataset.campo === 'descrizione') setTimeout(ordAggiornaNoInst, 0);
    // v8.14.0: consumabile dalle scorte / esposto
    if (el.dataset && el.dataset.campo === 'provenienza') {
        const rc = ordFormRighe[parseInt(el.dataset.i, 10)];
        if (rc) rc.provenienza = el.value === 'ESPOSTO' ? 'ESPOSTO' : 'SCORTA';
        return;
    }
    // v9.6.4: riservato Agrimacch
    if (el.dataset && el.dataset.gestione !== undefined) {
        const r = ordFormRighe[parseInt(el.dataset.i, 10)];
        if (r) r.gestione = el.value || null;
        return;
    }
    if (el.dataset && el.dataset.consegnata !== undefined) {
        if (e.type !== 'change') return;
        const r = ordFormRighe[parseInt(el.dataset.i, 10)];
        if (!r) return;
        r.consegnataAt = el.checked ? (r.consegnataAtOrig || new Date().toISOString()) : null;
        ordRidisegnaRighe();
        return;
    }
    // Riquadrini montata / in scatola (uno solo dei due)
    if (el.dataset && el.dataset.montaggio !== undefined) {
        if (e.type !== 'change') return;
        const r = ordFormRighe[parseInt(el.dataset.i, 10)];
        if (!r) return;
        r.montaggio = el.checked ? el.dataset.montaggio : null;
        ordRidisegnaRighe();
        return;
    }
    // Casellina di una matricola
    if (el.dataset && el.dataset.scegli !== undefined) {
        if (e.type !== 'change') return;
        const r = ordFormRighe[parseInt(el.dataset.scegli, 10)];
        if (!r) return;
        const id = parseInt(el.value, 10);
        r.pezziScelti = (r.pezziScelti || []).filter(x => x !== id);
        if (el.checked && macIsSet(r.articolo_id)) {
            // set: per ogni componente al massimo quelle che servono (la nuova sostituisce la piu' vecchia)
            const p = macPezzi.find(x => x.id === id);
            const f = p ? ordFabbisogno(r).find(x => x.art.id === p.articolo_id) : null;
            if (f) {
                const gia = ordSceltiDi(r, f.art.id);
                if (gia.length >= f.n) r.pezziScelti = r.pezziScelti.filter(x => x !== gia[0]);
                r.pezziScelti.push(id);
            }
        } else if (el.checked) {
            r.pezziScelti.push(id);
            // se ne ha scelte piu' della quantita', la quantita' sale
            if (r.pezziScelti.length > r.quantita) {
                r.quantita = r.pezziScelti.length;
                if (!r.prezzoManuale && r.articolo_id) {
                    const unit = ordPrezzoUnitario(macArticolo(r.articolo_id));
                    r.prezzo_totale = unit !== null ? Math.round(unit * r.quantita * 100) / 100 : null;
                }
            }
        }
        ordRidisegnaRighe();
        return;
    }
    const campo = el.dataset.campo;
    const i = parseInt(el.dataset.i, 10);
    const r = ordFormRighe[i];
    if (!campo || !r) return;
    // Le tendine si leggono solo al "change" (non due volte)
    if (el.tagName === 'SELECT' && e.type !== 'change') return;
    if (campo === 'quantita') {
        const q = parseInt(el.value, 10);
        const minimo = r.articolo_id ? 1 : 0;   // riga libera: vuota o 0 = riga di testo
        r.quantita = (q >= minimo && q <= 999) ? q : minimo;
        // Riga gia' salvata: per le macchine in piu' propongo da dove arrivano (in casa / in arrivo / da ordinare)
        if (r.rigaId && r.articolo_id && !r.dispScelta && ordQtaNuove(r) > 0) r.disponibilita = ordDisponibilitaProposta(r);
        ordSistemaScelte(r);
        if (!r.articolo_id && r.unitario !== null && r.unitario !== undefined) {
            // v8.4.0: riga libera: totale = quantita' x prezzo a pezzo (quantita' 0 = riga di testo: il prezzo una volta)
            r.prezzo_totale = Math.round(r.unitario * (r.quantita > 0 ? r.quantita : 1) * 100) / 100;
        } else if (!r.prezzoManuale && r.articolo_id) {
            const unit = ordPrezzoUnitario(macArticolo(r.articolo_id));
            r.prezzo_totale = unit !== null ? Math.round(unit * r.quantita * 100) / 100 : null;
        } else if (r.rigaId && !r.prezzoToccato && r.prezzoOrig !== null && r.prezzoOrig !== undefined && r.quantitaOrig > 0) {
            // Riga gia' salvata: il prezzo segue la quantita' (stesso prezzo a pezzo), finche' non lo cambi a mano
            r.prezzo_totale = Math.round(Number(r.prezzoOrig) / r.quantitaOrig * r.quantita * 100) / 100;
        }
        if (e.type === 'change') ordRidisegnaRighe();
        else { ordAggiornaTotale(); ordAggiornaPrezzoVisibile(i); }
    } else if (campo === 'unitario') {
        // v8.4.0: riga libera: prezzo a pezzo -> totale
        const n = listinoParseNumero(el.value);
        r.unitario = (typeof n === 'number' && !isNaN(n)) ? n : null;
        r.prezzo_totale = r.unitario !== null ? Math.round(r.unitario * (r.quantita > 0 ? r.quantita : 1) * 100) / 100 : null;
        r.prezzoManuale = true;
        r.prezzoToccato = true;
        ordAggiornaTotale();
        ordAggiornaPrezzoVisibile(i);
    } else if (campo === 'prezzo_totale') {
        const n = listinoParseNumero(el.value);
        r.prezzo_totale = (typeof n === 'number' && !isNaN(n)) ? n : null;
        r.prezzoManuale = true;
        r.prezzoToccato = true;
        // riga libera: se scrivi il totale, il prezzo a pezzo si adegua
        if (!r.articolo_id) {
            r.unitario = r.prezzo_totale !== null ? Math.round(r.prezzo_totale / (r.quantita > 0 ? r.quantita : 1) * 100) / 100 : null;
            const u = document.querySelector('#ord-righe [data-campo="unitario"][data-i="' + i + '"]');
            if (u && document.activeElement !== u) u.value = listinoNumeroPerForm(r.unitario);
        }
        ordAggiornaTotale();
    } else if (campo === 'disponibilita') {
        r.disponibilita = el.value;
        r.dispScelta = true;
        ordSistemaScelte(r);
        ordRidisegnaRighe();
    } else {
        r[campo] = el.value;
    }
}

function ordAggiornaPrezzoVisibile(i) {
    const el = document.querySelector('#ord-righe [data-campo="prezzo_totale"][data-i="' + i + '"]');
    if (el && document.activeElement !== el) el.value = listinoNumeroPerForm(ordFormRighe[i].prezzo_totale);
}

// ========================================
// FIRMA (v8.12.0): nel modulo c'e' un PULSANTE; la firma si fa in una finestra a tutto schermo.
// Sul telefono in verticale il riquadro e' disegnato "di traverso" (ruotato di 90 gradi): si gira il telefono
// e si firma in orizzontale. Dove il browser lo permette (Android) lo schermo si gira da solo.
// La firma salvata e' un'immagine PNG (come prima: colonne firma / firma_installazione).
// ========================================
function ordCreaFirma(boxId, titolo) {
    return { boxId: boxId, titolo: titolo, immagine: null };
}
const ordFirme = {
    vendita: ordCreaFirma('ord-firma-box', 'Firma per accettazione delle condizioni di vendita'),
    installazione: ordCreaFirma('ord-firma2-box', 'Firma per accettazione della dichiarazione (senza installazione)')
};

// Riquadro nel modulo: pulsante "Firma" oppure la firma fatta con Rifai / Cancella
function ordFirmaRender(f) {
    const box = document.getElementById(f.boxId);
    if (!box) return;
    const chiave = f === ordFirme.vendita ? 'vendita' : 'installazione';
    box.classList.toggle('firmata', !!f.immagine);
    box.innerHTML = f.immagine
        ? '<img class="ord-firma-img" src="' + f.immagine + '" alt="Firma">' +
          '<div class="ord-firma-azioni">' +
            '<button type="button" class="btn-back mac-btn-piccolo" data-firma-apri="' + chiave + '">&#9997;&#65039; Rifai la firma</button>' +
            '<button type="button" class="btn-back mac-btn-piccolo" data-firma-cancella="' + chiave + '">Cancella firma</button>' +
          '</div>'
        : '<button type="button" class="ord-firma-btn" data-firma-apri="' + chiave + '">&#9997;&#65039; ' + f.titolo +
          '<small>tocca qui: si apre il riquadro grande per firmare</small></button>';
}

function ordFirmaAdattaUna() { /* v8.12.0: niente piu' riquadro da adattare nel modulo */ }
function ordFirmaAdatta() { /* idem */ }

function ordFirmaPulisciUna(f) {
    f.immagine = null;
    ordFirmaRender(f);
}

function ordFirmaPulisci() {
    ordFirmaPulisciUna(ordFirme.vendita);
    ordFirmaPulisciUna(ordFirme.installazione);
}

// Firma gia' salvata (in modifica)
function ordFirmaImposta(f, immagine) {
    f.immagine = immagine || null;
    ordFirmaRender(f);
}

function ordFirmaDatiUna(f) {
    return f.immagine || null;
}

function ordFirmaDati() {
    return ordFirmaDatiUna(ordFirme.vendita);
}

// ---------- Finestra grande per firmare ----------
const ordPad = { firma: null, disegna: false, ultimo: null, vuota: true, ruotato: false, girato: false };

function ordPadVerticale() {
    return window.innerHeight > window.innerWidth;
}

// Dimensioni e rotazione del riquadro (verticale = ruotato di 90 gradi). Conserva quello che e' gia' disegnato.
function ordPadAdatta() {
    const stage = document.getElementById('ord-pad-stage');
    const c = document.getElementById('ord-pad-canvas');
    if (!stage || !c) return;
    const prima = !ordPad.vuota ? c.toDataURL('image/png') : null;
    ordPad.ruotato = ordPadVerticale();
    stage.classList.toggle('ord-pad-ruotato', ordPad.ruotato);
    const rapporto = window.devicePixelRatio || 1;
    c.width = Math.max(1, c.offsetWidth * rapporto);
    c.height = Math.max(1, c.offsetHeight * rapporto);
    const ctx = c.getContext('2d');
    ctx.setTransform(rapporto, 0, 0, rapporto, 0, 0);
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#1e3a8a';
    if (prima) {
        const img = new Image();
        img.onload = () => ctx.drawImage(img, 0, 0, c.offsetWidth, c.offsetHeight);
        img.src = prima;
    }
}

// Punto toccato -> coordinate dentro il riquadro (tenendo conto della rotazione)
function ordPadPunto(e) {
    const c = document.getElementById('ord-pad-canvas');
    if (!ordPad.ruotato) {
        const r = c.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    // stage ruotato di 90 gradi (vedi CSS .ord-pad-ruotato): x locale = Y dello schermo, y locale = larghezza - X dello schermo
    const lx = e.clientY;
    const ly = window.innerWidth - e.clientX;
    return { x: lx - c.offsetLeft, y: ly - c.offsetTop };
}

async function ordFirmaApri(f) {
    ordPad.firma = f;
    ordPad.vuota = true;
    ordPad.girato = false;
    document.getElementById('ord-pad-titolo').textContent = f.titolo;
    const modal = document.getElementById('ord-pad-modal');
    modal.classList.remove('hidden');
    document.body.classList.add('ord-pad-aperto');
    // Android / Chrome: schermo intero + orizzontale (su iPhone non si puo': resta il riquadro ruotato)
    try {
        if (ordPadVerticale() && screen.orientation && screen.orientation.lock && document.documentElement.requestFullscreen) {
            await document.documentElement.requestFullscreen();
            await screen.orientation.lock('landscape');
            ordPad.girato = true;
        }
    } catch (e) {
        if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    }
    setTimeout(() => {
        ordPadAdatta();
        const c = document.getElementById('ord-pad-canvas');
        c.getContext('2d').clearRect(0, 0, c.width, c.height);
        ordPad.vuota = true;
    }, ordPad.girato ? 350 : 30);
}

async function ordFirmaChiudiPad() {
    document.getElementById('ord-pad-modal').classList.add('hidden');
    document.body.classList.remove('ord-pad-aperto');
    ordPad.disegna = false;
    try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) { /* niente */ }
    if (document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen().catch(() => {});
    ordPad.girato = false;
}

function ordFirmaPadCancella() {
    const c = document.getElementById('ord-pad-canvas');
    c.getContext('2d').clearRect(0, 0, c.width, c.height);
    ordPad.vuota = true;
}

// Conferma: salvo l'immagine sempre "dritta" (orizzontale), come la vede chi legge il PDF
async function ordFirmaPadConferma() {
    const f = ordPad.firma;
    if (!f) return ordFirmaChiudiPad();
    if (ordPad.vuota) {
        await showCustomAlert('Il riquadro &egrave; vuoto: firma con il dito o con la penna, poi conferma.', 'Firma', '&#9997;&#65039;');
        return;
    }
    f.immagine = document.getElementById('ord-pad-canvas').toDataURL('image/png');
    await ordFirmaChiudiPad();
    if (typeof f.onFatta === 'function') f.onFatta(f);   // v8.15.0: firme fuori dall'ordine (conto esposizione)
    else ordFirmaRender(f);
}

function ordFirmaPadCollega() {
    const c = document.getElementById('ord-pad-canvas');
    if (!c) return;
    const fine = () => { ordPad.disegna = false; };
    c.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        ordPad.disegna = true;
        ordPad.ultimo = ordPadPunto(e);
        try { c.setPointerCapture(e.pointerId); } catch (err) { /* niente */ }
    });
    c.addEventListener('pointermove', (e) => {
        if (!ordPad.disegna) return;
        e.preventDefault();
        const p = ordPadPunto(e);
        const ctx = c.getContext('2d');
        ctx.beginPath();
        ctx.moveTo(ordPad.ultimo.x, ordPad.ultimo.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ordPad.ultimo = p;
        ordPad.vuota = false;
    });
    c.addEventListener('pointerup', fine);
    c.addEventListener('pointercancel', fine);
    c.addEventListener('pointerleave', fine);
    // telefono girato a firma aperta: rifaccio il riquadro tenendo il disegno
    window.addEventListener('resize', () => {
        if (!document.getElementById('ord-pad-modal').classList.contains('hidden')) setTimeout(ordPadAdatta, 120);
    });
}

// Casellina "senza servizio di installazione": mostra la dichiarazione e la sua firma
function ordSenzaInstallazione() {
    const el = document.getElementById('ord-senza-installazione');
    return !!(el && el.checked);
}

function ordAggiornaSenzaInstallazione() {
    const box = document.getElementById('ord-installazione-box');
    if (!box) return;
    box.classList.toggle('hidden', !ordSenzaInstallazione());
    ordFirmaRender(ordFirme.installazione);
}

// Campi "senza installazione" da salvare. Se l'ordine non li usa non vengono mandati
// (cosi' l'app funziona anche prima di aver aggiunto le colonne su Supabase).
function ordCampiInstallazione(prima) {
    const si = ordSenzaInstallazione();
    if (!si && !(prima && prima.senza_installazione)) return {};
    return { senza_installazione: si, firma_installazione: si ? ordFirmaDatiUna(ordFirme.installazione) : null };
}

// ========================================
// SALVATAGGIO ORDINE
// ========================================
// v8.10.0: cliente da EASY (o richiesta di crearlo, o MACCHINA DA PROVE) e metodo di pagamento obbligatori
function ordControllaClienteMetodo(testa, errori, nuovo) {
    const prove = ordMacchinaDaProve(testa.cliente);
    if (nuovo && testa.cliente && !prove && !ordEasyId && !(ordEasyRichiesta && ordEasyRichiesta.stato !== 'ANNULLATA')) {
        errori.push('Il cliente deve essere di EASY: cercalo nella barra, oppure <strong>&#10133; Nuovo cliente</strong> per crearlo');
    }
    if (!prove && !document.getElementById('ord-metodo').value) errori.push('Scegli il <strong>metodo di pagamento</strong>');
    // v9.6.0: telefono obbligatorio negli ordini nuovi (serve per avvisare il cliente su WhatsApp quando la macchina e' pronta)
    if (nuovo && !prove && !testa.telefono) errori.push('Scrivi il <strong>telefono</strong> del cliente (serve per avvisarlo quando la macchina &egrave; pronta)');
}

// v9.6.0: consenso privacy (facoltativo). Colonne privacy_consenso / privacy_data (supabase/magazziniere-setup.sql):
// si salvano solo se ci sono le colonne o se la casella e' spuntata
function ordColonnaPrivacy() {
    return ordOrdini.some(o => Object.prototype.hasOwnProperty.call(o, 'privacy_consenso'));
}

function ordCampiPrivacy() {
    const el = document.getElementById('ord-privacy');
    if (!el) return {};
    const si = el.checked;
    if (!si && !ordColonnaPrivacy()) return {};
    const prima = ordInModifica && ordInModifica.privacy_consenso ? ordInModifica.privacy_data : null;
    return { privacy_consenso: si, privacy_data: si ? (prima || ordOggiISO()) : null };
}

// ---------- Cliente: ricerca / scheda / modifica dei campi (v8.10.0) ----------
const ORD_CAMPI_CLIENTE = ['cliente', 'indirizzo', 'telefono', 'email', 'cf', 'piva', 'pec'];

function ordCliImpostaModo(modo) {
    ordCliModo = modo;
    // v8.11.0: il nome di un cliente preso da EASY non si cambia a mano (si cambiera' quando EASY permettera' di modificare l'anagrafica)
    const nome = document.getElementById('ord-cliente');
    if (nome) { nome.readOnly = !!ordEasyId; nome.classList.toggle('rr-bloccato', !!ordEasyId); }
    document.getElementById('ord-cli-cerca-box').classList.toggle('hidden', modo !== 'cerca');
    document.getElementById('ord-cli-scheda').classList.toggle('hidden', modo !== 'scheda');
    document.getElementById('ord-cli-campi').classList.toggle('hidden', modo !== 'campi');
    if (modo === 'cerca') document.getElementById('ord-cliente-cerca').value = '';
    ordCliRenderScheda();
    ordMostraEasy();
    ordConsegnaAggiorna();   // v9.8.0: la consegna segue il paese del cliente
}

function ordCliRenderScheda() {
    const box = document.getElementById('ord-cli-scheda');
    if (!box || ordCliModo !== 'scheda') return;
    const v = id => (document.getElementById('ord-' + id) || {}).value || '';
    const nome = v('cliente');
    const prove = ordMacchinaDaProve(nome);
    const e = ordEasyCliente || {};
    const rich = ordEasyRichiesta && ordEasyRichiesta.dati ? ordEasyRichiesta.dati : {};
    const sdi = e.sdi || rich.sdi || '';
    const pagEasy = (e.dati && e.dati.pagamento) || e.pagamento || rich.pagamento || '';
    const tag = prove ? '<span class="ord-cli-tag ord-cli-tag-prove">MACCHINA DA PROVE</span>'
        : ordEasyId ? '<span class="ord-cli-tag">EASY n. ' + ordEasyId + '</span>'
        : (ordEasyRichiesta && ordEasyRichiesta.stato !== 'ANNULLATA') ? '<span class="ord-cli-tag ord-cli-tag-nuovo">NUOVO in EASY</span>'
        : '<span class="ord-cli-tag ord-cli-tag-no">non collegato a EASY</span>';
    const riga = (ico, etich, val) => val ? '<div class="ord-cli-riga"><span>' + ico + ' ' + etich + '</span><strong>' + macEsc(val) + '</strong></div>' : '';
    box.innerHTML = '<div class="ord-cli-card">' +
        '<div class="ord-cli-nome">' + macEsc(nome) + ' ' + tag + '</div>' +
        (prove ? '' :
            '<div class="ord-cli-righe">' +
                riga('&#128205;', 'Indirizzo', v('indirizzo')) +
                riga('&#128222;', 'Telefono', v('telefono')) +
                riga('&#9993;&#65039;', 'E-mail', v('email')) +
                riga('&#128231;', 'PEC', v('pec')) +
                riga('&#129534;', 'C.F.', v('cf')) +
                riga('&#127970;', 'P.IVA', v('piva')) +
                riga('&#128228;', 'Codice SDI', sdi) +
                riga('&#128179;', 'Pagamento EASY', pagEasy) +
                (!v('cf') && !v('piva') ? '<div class="ord-cli-manca">&#9888;&#65039; In EASY manca C.F. / P.IVA</div>' : '') +
            '</div>') +
        '<div class="ord-cli-pulsanti">' +
            (prove ? '' : '<button type="button" class="btn-back mac-btn-piccolo" id="ord-cli-modifica">&#9997;&#65039; Modifica dati</button>') +
            '<button type="button" class="btn-back mac-btn-piccolo" id="ord-cli-cambia">&#128260; Cambia cliente</button>' +
        '</div></div>';
}

function ordCliScegliEasy(c) {
    document.getElementById('ord-cliente').value = anaNome(c);
    ordClienteEasyScelto(c);
    ordEasyCliente = c;
    ordCliImpostaModo('scheda');
}

function ordCliNuovo(testo) {
    ORD_CAMPI_CLIENTE.forEach(c => { document.getElementById('ord-' + c).value = ''; });
    document.getElementById('ord-cliente').value = listinoPulisciTesto(testo) || '';
    ordImpostaEasy(null);
    ordEasyRichiesta = null;
    ordEasyCliente = null;
    ordEasyApri();
}

function ordCliProve() {
    ORD_CAMPI_CLIENTE.forEach(c => { document.getElementById('ord-' + c).value = ''; });
    document.getElementById('ord-cliente').value = 'MACCHINA DA PROVE';
    ordImpostaEasy(null);
    ordEasyRichiesta = null;
    ordEasyCliente = null;
    ordCliImpostaModo('scheda');
}

function ordCliCambia() {
    ORD_CAMPI_CLIENTE.forEach(c => { document.getElementById('ord-' + c).value = ''; });
    ordImpostaEasy(null);
    ordEasyRichiesta = null;
    ordEasyCliente = null;
    ordCliImpostaModo('cerca');
    setTimeout(() => document.getElementById('ord-cliente-cerca').focus(), 50);
}

// v8.7.0: collegamento con il cliente di EASY
function ordColonnaEasy() {
    return ordOrdini.some(o => Object.prototype.hasOwnProperty.call(o, 'easy_anagrafica_id'));
}

function ordColonnaPec() {
    return ordOrdini.some(o => Object.prototype.hasOwnProperty.call(o, 'pec'));
}

const ORD_EASY_STATI = {
    IN_ATTESA: '&#8987; in attesa di essere mandata a EASY (entro un minuto)',
    INVIATA: '&#128228; ricevuta da EASY: il cliente si collega da solo appena &egrave; creato',
    CREATO: '&#10004;&#65039; cliente creato in EASY',
    ERRORE: '&#10060; EASY non l&#39;ha accettata',
    ANNULLATA: 'annullata'
};

function ordMostraEasy() {
    const el = document.getElementById('ord-easy-badge');
    if (!el) return;
    const cliente = listinoPulisciTesto((document.getElementById('ord-cliente') || {}).value);
    const r = ordEasyRichiesta;
    let html = '';
    if (ordCliModo === 'cerca' || ordMacchinaDaProve(cliente)) {
        html = '';   // v8.10.0: nella scheda il collegamento si vede gia'
    } else if (ordEasyId) {
        if (ordCliModo === 'campi') html = '&#10004;&#65039; Cliente EASY n. <strong>' + ordEasyId + '</strong> ' +
            '<button type="button" class="mac-link" id="ord-easy-scollega" title="Il cliente resta scritto, ma non collegato a EASY">scollega</button>';
    } else if (r && r.stato !== 'ANNULLATA') {
        html = '<span class="ana-richiesta ana-rich-' + String(r.stato || '').toLowerCase() + '">Richiesta nuovo cliente EASY n. ' + r.id + ': ' +
            (ORD_EASY_STATI[r.stato] || macEsc(r.stato || '')) + ((r.stato === 'ERRORE' || r.stato === 'INVIATA') && r.errore ? ' <small>(' + macEsc(String(r.errore).slice(0, 120)) + ')</small>' : '') + '</span>' +
            (r.stato === 'IN_ATTESA' || r.stato === 'ERRORE' ? ' <button type="button" class="mac-link" id="ord-easy-annulla">annulla richiesta</button>' : '');
    } else if (cliente && typeof anaCollega === 'function') {
        html = '<button type="button" class="mac-link ana-crea" id="ord-easy-crea" title="Il cliente non c&#39;&egrave; in EASY: manda la richiesta di crearlo">&#10133; Non &egrave; in EASY? Crea il cliente in EASY</button>';
    }
    el.classList.toggle('hidden', !html);
    el.innerHTML = html;
}

// ---------- Nuovo cliente in EASY (v8.8.0) ----------
// "VIA ROMA 15, 36100 VICENZA (VI)" -> { via, cap, citta, provincia }
function ordSpezzaIndirizzo(testo) {
    const t = String(testo || '').trim();
    const m = t.match(/^(.*?),\s*(\d{5})\s+(.+?)\s*(?:\(([A-Za-z]{2})\))?$/);
    if (m) return { via: m[1].trim(), cap: m[2], citta: m[3].trim(), provincia: (m[4] || '').toUpperCase() };
    return { via: t, cap: '', citta: '', provincia: '' };
}

function ordEasyCampo(id) { return document.getElementById('ord-ec-' + id); }

// v8.11.0: la finestra serve anche ad altre sezioni (es. Richieste robot): contesto = { valori, onCreato(riga, dati), onUsa(clienteEasy) }
// Senza contesto lavora sul modulo dell'ordine.
let ordEasyContesto = null;

function anaNuovoClienteEasy(contesto) {
    ordEasyContesto = contesto || null;
    ordEasyApri(contesto ? contesto.valori : null);
}

function ordEasyApri(prefill) {
    if (!prefill) ordEasyContesto = null;
    const v = id => (document.getElementById('ord-' + id) || {}).value || '';
    const ind = ordSpezzaIndirizzo(v('indirizzo'));
    const tel = v('telefono').split(/\s+-\s+|\s*\/\s*/);
    const valori = prefill ? Object.assign({ sdi: '', pagamento: '' }, prefill) : {
        ragione_sociale: v('cliente'), via: ind.via, cap: ind.cap, citta: ind.citta, provincia: ind.provincia,
        codice_fiscale: v('cf'), partita_iva: v('piva'), telefono1: tel[0] || '', telefono2: tel[1] || '',
        email: v('email'), pec: v('pec'), sdi: '', pagamento: ''
    };
    // v9.2.0: Pagamento EASY = elenco a tendina (valore = descrizione)
    const pagSel = ordEasyCampo('pagamento');
    ordPagEasyRiempi(pagSel, valori.pagamento);
    if (ordPagEasy === null) ordPagEasyCarica().then(() => ordPagEasyRiempi(pagSel, pagSel.value || valori.pagamento));
    Object.keys(valori).forEach(k => { if (k === 'pagamento') return; const el = ordEasyCampo(k); if (el) el.value = String(valori[k] || '').trim(); });
    document.getElementById('ord-ec-simili').innerHTML = '';
    const capBox = document.getElementById('ord-ec-cap-sugg');
    if (capBox) { capBox.classList.add('hidden'); capBox.innerHTML = ''; }
    document.getElementById('ord-easy-modal').classList.remove('hidden');
    ordEasyControllaDoppi();
}

function ordEasyChiudi() {
    document.getElementById('ord-easy-modal').classList.add('hidden');
    ordEasyModoModifica(null);   // v9.3.0
}

// ---------- v9.3.0: MODIFICA del cliente in EASY ----------
// "Modifica dati" sulla scheda di un cliente EASY apre la stessa finestra del nuovo cliente con i dati di EASY.
// Salvando: richiesta in easy_coda (tipo MODIFICA, dati = JSON per EASY); il ponte la manda a EASY
// (POST .../erp/clienti con idanagrafiche) e la funzione server-ponte aggiorna subito la copia easy_anagrafiche.
// L'ordine prende i dati nuovi. In EASY ci sono DUE telefoni (tel1, tel2): qui restano separati.
let ordEasyModifica = null;     // cliente EASY in modifica ({ id, ... }) o null = finestra "nuovo cliente"
const ORD_EC_TESTI = {};

function ordEasyModoModifica(c) {
    ordEasyModifica = c || null;
    const modal = document.getElementById('ord-easy-modal');
    if (!modal) return;
    const titolo = modal.querySelector('.modal-header h3');
    const aiuto = modal.querySelector('.mac-aiuto');
    const btn = document.getElementById('ord-ec-manda');
    if (!ORD_EC_TESTI.salvati) {
        ORD_EC_TESTI.titolo = titolo ? titolo.innerHTML : '';
        ORD_EC_TESTI.aiuto = aiuto ? aiuto.innerHTML : '';
        ORD_EC_TESTI.btn = btn ? btn.innerHTML : '';
        ORD_EC_TESTI.salvati = true;
    }
    if (titolo) titolo.innerHTML = c ? '&#9997;&#65039; Modifica cliente in EASY <small>(n. ' + macEsc(String(c.id)) + ')</small>' : ORD_EC_TESTI.titolo;
    if (aiuto) aiuto.innerHTML = c
        ? 'Correggi i dati: il server li manda a EASY, che aggiorna il cliente. Obbligatori: nome e un <strong>telefono</strong>. Anche l&#39;ordine prende i dati nuovi.'
        : ORD_EC_TESTI.aiuto;
    if (btn) btn.innerHTML = c ? '&#128190; Salva in EASY' : ORD_EC_TESTI.btn;
}

async function ordEasyModificaApri() {
    if (!ordEasyId) return;
    let c = ordEasyCliente && Number(ordEasyCliente.id) === Number(ordEasyId) ? ordEasyCliente : null;
    if (!c) {
        const { data, error } = await supabaseClient.from('easy_anagrafiche')
            .select('id,ragsocfiscale,ragsocdoc1,ragsocdoc2,via,cap,citta,provincia,codfisc,piva,tel1,tel2,email,attivo,disabilitato,bloccato,pec:dati->>pec,sdi:dati->>sdi,pagamento:dati->>pagamento')
            .eq('id', ordEasyId).maybeSingle();
        if (error || !data) {
            await showCustomAlert('Non trovo il cliente EASY n. ' + ordEasyId + ' nella copia delle anagrafiche.' + (error ? '<br>' + macEsc(error.message) : ''), 'Modifica cliente', '&#9888;&#65039;');
            return;
        }
        c = data;
        ordEasyCliente = c;
    }
    // modifica gia' in viaggio per questo cliente: avviso (la nuova parte dopo)
    try {
        const { data: attesa } = await supabaseClient.from('easy_coda').select('id').eq('tipo', 'MODIFICA').eq('idanagrafiche', c.id).eq('stato', 'IN_ATTESA').limit(1);
        if (attesa && attesa.length && !window.confirm('C\'e\' gia\' una modifica di questo cliente in attesa di arrivare a EASY (richiesta n. ' + attesa[0].id + ').\n\nFarne un\'altra?')) return;
    } catch (e) { /* non importa */ }
    ordEasyContesto = null;
    ordEasyModoModifica(c);
    ordEasyApri({
        ragione_sociale: c.ragsocfiscale || anaNome(c), via: c.via, cap: c.cap, citta: c.citta, provincia: c.provincia,
        codice_fiscale: c.codfisc, partita_iva: c.piva, telefono1: c.tel1, telefono2: c.tel2,
        email: c.email ? String(c.email).trim().toLowerCase() : '', pec: c.pec ? String(c.pec).trim().toLowerCase() : '',
        sdi: c.sdi, pagamento: c.pagamento
    });
}

async function ordEasyMandaModifica(dati) {
    const c = ordEasyModifica;
    const doppi = await ordEasyControllaDoppi();
    if (doppi.length && !window.confirm('Questo C.F. / P.IVA c\'e\' gia\' in EASY su un altro cliente (' + anaNome(doppi[0]) + ', n. ' + doppi[0].id + ').\n\nSalvare lo stesso la modifica?')) return;
    const n = v => (v === undefined || v === null || String(v).trim() === '') ? null : String(v).trim();
    // JSON come lo vuole EASY (POST .../erp/clienti)
    const corpo = {
        idanagrafiche: Number(c.id), ragsocfiscale: n(dati.ragione_sociale), via: n(dati.indirizzo), cap: n(dati.cap),
        citta: n(dati.citta), provincia: n(dati.provincia), codfisc: n(dati.codice_fiscale), piva: n(dati.partita_iva),
        tel1: n(dati.telefono1), tel2: n(dati.telefono2), email: n(dati.email), pagamento: n(dati.pagamento),
        sdi: n(dati.sdi), pec: n(dati.pec)
    };
    const btn = document.getElementById('ord-ec-manda');
    btn.disabled = true;
    const { data, error } = await supabaseClient.from('easy_coda').insert([{
        tipo: 'MODIFICA', dati: corpo, codfisc: corpo.codfisc, piva: corpo.piva, idanagrafiche: corpo.idanagrafiche,
        ordine_id: ordInModifica ? ordInModifica.id : null, created_by: macUtente()
    }]).select('id').single();
    btn.disabled = false;
    if (error) {
        await showCustomAlert('Modifica non salvata:<br>' + macEsc(error.message), 'Errore', '&#10060;');
        return;
    }
    // l'ordine prende i dati nuovi (si salvano con l'ordine)
    const metti = (id, v) => { const el = document.getElementById('ord-' + id); if (el) el.value = v || ''; };
    metti('cliente', corpo.ragsocfiscale);
    metti('indirizzo', anaIndirizzo({ via: corpo.via, cap: corpo.cap, citta: corpo.citta, provincia: corpo.provincia }));
    metti('telefono', [corpo.tel1, corpo.tel2].filter(Boolean).join(' - '));
    metti('email', corpo.email);
    metti('cf', corpo.codfisc);
    metti('piva', corpo.piva);
    metti('pec', corpo.pec);
    ordEasyCliente = Object.assign({}, c, {
        ragsocfiscale: corpo.ragsocfiscale, via: corpo.via, cap: corpo.cap, citta: corpo.citta, provincia: corpo.provincia,
        codfisc: corpo.codfisc, piva: corpo.piva, tel1: corpo.tel1, tel2: corpo.tel2, email: corpo.email,
        pec: corpo.pec, sdi: corpo.sdi, pagamento: corpo.pagamento
    });
    ordImpostaEasy(c.id, corpo.ragsocfiscale);
    ordEasyChiudi();
    ordCliImpostaModo('scheda');
    await showCustomAlert('Modifica n. ' + data.id + ' salvata: il server la manda a EASY entro un minuto.<br>' +
        'Ricordati di <strong>salvare l&#39;ordine</strong> per tenere i dati nuovi anche nell&#39;ordine.', 'Cliente EASY', '&#10004;');
}
window.anaNuovoClienteEasy = anaNuovoClienteEasy;

function ordEasyNormCodice(v) {
    return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// Cliente gia' in EASY (stesso C.F. o P.IVA) o richiesta gia' fatta: lo propongo invece di crearne un altro
async function ordEasyControllaDoppi() {
    const box = document.getElementById('ord-ec-simili');
    const codici = [ordEasyNormCodice(ordEasyCampo('codice_fiscale').value), ordEasyNormCodice(ordEasyCampo('partita_iva').value)]
        .filter((c, i, l) => c.length >= 8 && l.indexOf(c) === i);
    if (!codici.length) { box.innerHTML = ''; return []; }
    const filtro = codici.map(c => 'codfisc.eq.' + c + ',piva.eq.' + c).join(',');
    const [ana, coda] = await Promise.all([
        supabaseClient.from('easy_anagrafiche').select('id,ragsocfiscale,ragsocdoc1,ragsocdoc2,via,cap,citta,provincia,codfisc,piva,tel1,tel2,email,attivo,disabilitato,bloccato,pec:dati->>pec,sdi:dati->>sdi,pagamento:dati->>pagamento')
            .or(filtro).limit(5),
        supabaseClient.from('easy_coda').select('id,stato,dati,created_at').or(filtro).in('stato', ['IN_ATTESA', 'INVIATA']).limit(5)
    ]);
    const trovati = (ana.data || []).filter(c => !(ordEasyModifica && Number(c.id) === Number(ordEasyModifica.id)));   // v9.3.0: non il cliente che sto modificando
    const richieste = (coda.data || []).filter(r => !ordEasyModifica);
    ordEasyDoppi = trovati;
    if (!trovati.length && !richieste.length) { box.innerHTML = ''; return []; }
    box.innerHTML = '<div class="ord-ec-avviso">&#9888;&#65039; <strong>Questo C.F. / P.IVA c&#39;&egrave; gi&agrave;:</strong></div>' +
        trovati.map((c, i) => '<div class="ord-ec-simile"><div><strong>' + macEsc(anaNome(c)) + '</strong> <small>EASY ' + c.id +
            (c.attivo === false || c.disabilitato ? ' &middot; disattivato' : '') + '</small><br><small>' + macEsc(anaIndirizzo(c)) + '</small></div>' +
            '<button type="button" class="btn-primary mac-btn-piccolo" data-ec-usa="' + i + '">Usa questo</button></div>').join('') +
        richieste.map(r => '<div class="ord-ec-simile"><div><strong>' + macEsc((r.dati || {}).ragione_sociale || '') + '</strong> <small>richiesta n. ' + r.id +
            ' gi&agrave; mandata (' + macEsc(r.stato) + ')</small></div></div>').join('');
    return trovati;
}
let ordEasyDoppi = [];

// v8.11.0: Nuovo cliente - scrivendo il paese propone CAP e provincia.
// Fonte: elenco ufficiale dei comuni italiani (ISTAT, con i CAP) nel file comuni-cap.json
// (dal progetto open source "comuni-json", licenza MIT: [[NOME, SIGLA, [CAP...]], ...], nomi scritti come in EASY: SCORZE').
// Le frazioni (MESTRE, ZELARINO...) non sono comuni: se il paese non e' un comune, i CAP si prendono dai clienti gia' in EASY.
let ordEcCapTimer = null;
let ordEcCapLista = [];
let ordComuni = null;          // elenco dei comuni (caricato la prima volta che serve)
let ordComuniPromessa = null;

function ordEcCittaCambiata() {
    clearTimeout(ordEcCapTimer);
    ordEcCapTimer = setTimeout(ordEcCercaCap, 250);
}

function ordNormPaese(t) {
    return String(t || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9]/g, '');
}

function ordCaricaComuni() {
    if (ordComuni) return Promise.resolve(ordComuni);
    if (!ordComuniPromessa) {
        ordComuniPromessa = fetch('comuni-cap.json?v=1').then(r => r.ok ? r.json() : []).then(lista => {
            ordComuni = (lista || []).map(x => ({ citta: x[0], provincia: x[1], cap: x[2] || [], norm: ordNormPaese(x[0]) }));
            return ordComuni;
        }).catch(() => { ordComuniPromessa = null; return []; });
    }
    return ordComuniPromessa;
}

async function ordEcCercaCap() {
    const box = document.getElementById('ord-ec-cap-sugg');
    const citta = listinoPulisciTesto(ordEasyCampo('citta').value) || '';
    const norm = ordNormPaese(citta);
    if (norm.length < 3) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    const comuni = await ordCaricaComuni();
    if (ordNormPaese(ordEasyCampo('citta').value) !== norm) return;   // nel frattempo ha scritto altro
    // comuni ufficiali che iniziano cosi' (quello scritto per intero per primo)
    let lista = comuni.filter(c => c.norm.indexOf(norm) === 0)
        .sort((a, b) => (a.norm === norm ? -1 : 0) - (b.norm === norm ? -1 : 0) || a.citta.localeCompare(b.citta))
        .slice(0, 6).map(c => ({ citta: c.citta, provincia: c.provincia, cap: c.cap, fonte: 'comune' }));
    // non e' un comune (frazione): CAP dai clienti gia' in EASY con quel paese
    if (!lista.some(c => ordNormPaese(c.citta) === norm)) {
        const { data } = await supabaseClient.from('easy_anagrafiche').select('citta,cap,provincia')
            .ilike('citta', citta.replace(/[%_]/g, '') + '%').not('cap', 'is', null).limit(500);
        if (ordNormPaese(ordEasyCampo('citta').value) !== norm) return;
        const per = {};
        (data || []).forEach(x => {
            const cap = String(x.cap || '').trim();
            const nome = String(x.citta || '').trim().toUpperCase();
            if (!/^\d{5}$/.test(cap) || ordNormPaese(nome) !== norm) return;
            const k = nome + '|' + String(x.provincia || '').trim().toUpperCase();
            if (!per[k]) per[k] = { citta: nome, provincia: String(x.provincia || '').trim().toUpperCase(), cap: [], fonte: 'frazione' };
            if (per[k].cap.indexOf(cap) === -1) per[k].cap.push(cap);
        });
        lista = Object.values(per).concat(lista).slice(0, 6);
    }
    ordEcCapLista = lista;
    if (!lista.length) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    // paese scritto per intero con un solo CAP: lo metto subito
    const esatti = lista.filter(x => ordNormPaese(x.citta) === norm);
    if (esatti.length === 1 && esatti[0].cap.length === 1) {
        if (!ordEasyCampo('cap').value) ordEasyCampo('cap').value = esatti[0].cap[0];
        if (!ordEasyCampo('provincia').value && esatti[0].provincia) ordEasyCampo('provincia').value = esatti[0].provincia;
    }
    box.innerHTML = lista.map((x, i) =>
        '<div class="ord-ec-cap-riga"><strong>' + macEsc(x.citta) + '</strong>' + (x.provincia ? ' (' + macEsc(x.provincia) + ')' : '') +
        (x.fonte === 'frazione' ? ' <small>frazione, CAP dai clienti EASY</small>' : '') + ': ' +
        x.cap.slice().sort().map(c => '<button type="button" class="ord-ec-cap" data-ec-cap="' + i + '|' + c + '">' + c + '</button>').join(' ') + '</div>').join('');
    box.classList.remove('hidden');
}

function ordEcScegliCap(valore) {
    const [i, cap] = String(valore).split('|');
    const x = ordEcCapLista[parseInt(i, 10)];
    if (!x) return;
    ordEasyCampo('citta').value = x.citta;
    ordEasyCampo('cap').value = cap;
    if (x.provincia) ordEasyCampo('provincia').value = x.provincia;
    const box = document.getElementById('ord-ec-cap-sugg');
    box.classList.add('hidden');
    box.innerHTML = '';
}

async function ordEasyManda() {
    const val = k => listinoPulisciTesto(ordEasyCampo(k).value) || '';
    const dati = {
        ragione_sociale: val('ragione_sociale'), codice_fiscale: ordEasyNormCodice(val('codice_fiscale')), partita_iva: ordEasyNormCodice(val('partita_iva')),
        indirizzo: val('via'), cap: val('cap'), citta: val('citta'), provincia: val('provincia'),
        telefono1: val('telefono1').replace(/\s+/g, ''), telefono2: val('telefono2').replace(/\s+/g, ''),
        email: (ordEasyCampo('email').value || '').trim().toLowerCase(), pec: (ordEasyCampo('pec').value || '').trim().toLowerCase(),
        sdi: val('sdi'), pagamento: ''
    };
    // v9.2.0: pagamento scelto dall'elenco di EASY: a EASY va solo la DESCRIZIONE, nel campo "pagamento"
    const pagSel = ordEasyCampo('pagamento');
    if (pagSel.value) dati.pagamento = pagSel.value;
    const errori = [];
    if (!dati.ragione_sociale) errori.push('Scrivi il nome / ragione sociale');
    // 7/12/2026: C.F. / P.IVA non piu' obbligatori (se scritti, il formato viene comunque controllato)
    if (dati.partita_iva && !/^\d{11}$/.test(dati.partita_iva)) errori.push('La partita IVA deve avere 11 cifre');
    if (dati.codice_fiscale && !/^([A-Z0-9]{16}|\d{11})$/.test(dati.codice_fiscale)) errori.push('Il codice fiscale deve avere 16 caratteri (o 11 cifre per le aziende)');
    if (!dati.telefono1 && !dati.telefono2) errori.push('Serve almeno un <strong>telefono</strong>');
    if (dati.cap && !/^\d{5}$/.test(dati.cap)) errori.push('Il CAP deve avere 5 cifre');
    if (errori.length) { await showCustomAlert(errori.join('<br>'), 'Controlla i dati', '&#9888;&#65039;'); return; }
    if (ordEasyModifica) return ordEasyMandaModifica(dati);   // v9.3.0
    const doppi = await ordEasyControllaDoppi();
    if (doppi.length && !window.confirm('Questo C.F. / P.IVA c\'e\' gia\' in EASY (' + anaNome(doppi[0]) + ').\n\nMandare lo stesso la richiesta di un cliente NUOVO?')) return;
    Object.keys(dati).forEach(k => { if (!dati[k]) delete dati[k]; });
    const btn = document.getElementById('ord-ec-manda');
    btn.disabled = true;
    const ctx = ordEasyContesto;
    const { data, error } = await supabaseClient.from('easy_coda').insert([{
        tipo: 'CLIENTE', dati: dati, codfisc: dati.codice_fiscale || null, piva: dati.partita_iva || null,
        ordine_id: !ctx && ordInModifica ? ordInModifica.id : null, created_by: macUtente()
    }]).select('*').single();
    btn.disabled = false;
    if (error) {
        await showCustomAlert('Richiesta non salvata:<br>' + macEsc(error.message) +
            (/easy_coda/.test(error.message || '') ? '<br><br>Esegui prima su Supabase lo script <strong>supabase/easy-coda.sql</strong>.' : ''), 'Errore', '&#10060;');
        return;
    }
    // altra sezione (es. Richieste robot): ci pensa lei
    if (ctx) {
        ordEasyContesto = null;
        ordEasyChiudi();
        if (ctx.onCreato) ctx.onCreato(data, dati);
        await showCustomAlert('Richiesta n. ' + data.id + ' salvata: il server la manda a EASY entro un minuto.<br>' +
            'Quando EASY ha creato il cliente, si collega da solo.', 'Nuovo cliente EASY', '&#10004;');
        return;
    }
    // l'ordine prende i dati scritti qui
    const metti = (id, v) => { const el = document.getElementById('ord-' + id); if (el) el.value = v || ''; };
    metti('cliente', dati.ragione_sociale);
    metti('indirizzo', anaIndirizzo({ via: dati.indirizzo, cap: dati.cap, citta: dati.citta, provincia: dati.provincia }));
    metti('telefono', [dati.telefono1, dati.telefono2].filter(Boolean).join(' - '));
    metti('email', dati.email);
    metti('cf', dati.codice_fiscale);
    metti('piva', dati.partita_iva);
    metti('pec', dati.pec);
    ordEasyRichiesta = data;
    ordEasyCliente = null;
    ordCliImpostaModo('scheda');
    if (ordInModifica) {
        await supabaseClient.from('macchine_ordini').update({ easy_richiesta_id: data.id }).eq('id', ordInModifica.id);
        ordInModifica.easy_richiesta_id = data.id;
    }
    ordEasyChiudi();
    ordMostraEasy();
    await showCustomAlert('Richiesta n. ' + data.id + ' salvata: il server la manda a EASY entro un minuto.<br>' +
        'Quando EASY ha creato il cliente, l&#39;ordine si collega da solo (al giro di copia dei clienti).' +
        (ordInModifica ? '' : '<br><br>Ricordati di <strong>salvare l&#39;ordine</strong>.'), 'Nuovo cliente EASY', '&#10004;');
}

async function ordEasyAnnulla() {
    const r = ordEasyRichiesta;
    if (!r || !window.confirm('Annullare la richiesta n. ' + r.id + ' di creare il cliente in EASY?')) return;
    const { error } = await supabaseClient.from('easy_coda').update({ stato: 'ANNULLATA' }).eq('id', r.id).in('stato', ['IN_ATTESA', 'ERRORE']);
    if (error) { await showCustomAlert('Non annullata:<br>' + macEsc(error.message), 'Errore', '&#10060;'); return; }
    ordEasyRichiesta = null;
    ordMostraEasy();
}

// Ordine aperto in modifica: stato aggiornato della richiesta
async function ordEasyCaricaRichiesta(id) {
    ordEasyRichiesta = id ? { id: id, stato: '' } : null;
    if (!id) return ordMostraEasy();
    const { data } = await supabaseClient.from('easy_coda').select('*').eq('id', id).maybeSingle();
    if (ordEasyRichiesta && ordEasyRichiesta.id === id) ordEasyRichiesta = data || null;
    ordEasyApplicaCreato();
    ordMostraEasy();
    ordCliRenderScheda();
}

// dic 2026: la richiesta "Nuovo cliente" e' gia' diventata un cliente EASY (stato CREATO): l'ordine si collega subito.
// Solo se il cliente scritto nell'ordine e' ancora quello della richiesta.
function ordEasyApplicaCreato() {
    const r = ordEasyRichiesta;
    if (ordEasyId || !r || r.stato !== 'CREATO' || !r.idanagrafiche) return false;
    const norm = v => String(v || '').toUpperCase().replace(/\s+/g, ' ').trim();
    const nome = document.getElementById('ord-cliente').value;
    if (norm(nome) !== norm(r.dati && r.dati.ragione_sociale)) return false;
    ordImpostaEasy(Number(r.idanagrafiche), nome);
    return true;
}

// Prima di salvare l'ordine: il cliente nuovo potrebbe essere stato creato mentre si compilava
async function ordEasyVerificaRichiesta() {
    if (ordEasyId || !ordEasyRichiesta || !ordEasyRichiesta.id) return;
    const btn = document.getElementById('ord-salva');
    btn.disabled = true;   // niente doppio clic mentre si controlla
    try {
        const { data } = await supabaseClient.from('easy_coda').select('*').eq('id', ordEasyRichiesta.id).maybeSingle();
        if (data && ordEasyRichiesta && ordEasyRichiesta.id === data.id) { ordEasyRichiesta = data; ordEasyApplicaCreato(); }
    } catch (e) { /* rete: si collega dal server al giro dopo */
    } finally { btn.disabled = false; }
}

function ordImpostaEasy(id, nome) {
    ordEasyId = id || null;
    ordEasyNome = ordEasyId ? listinoPulisciTesto(nome) || '' : '';
    const campoNome = document.getElementById('ord-cliente');
    if (campoNome) { campoNome.readOnly = !!ordEasyId; campoNome.classList.toggle('rr-bloccato', !!ordEasyId); }
    ordMostraEasy();
}

// Cliente scelto dalla ricerca: compila i dati (quelli che EASY non ha restano vuoti)
function ordClienteEasyScelto(c) {
    const metti = (id, val) => { const el = document.getElementById('ord-' + id); if (el) el.value = val || ''; };
    metti('indirizzo', anaIndirizzo(c));
    metti('telefono', anaTelefono(c));
    metti('email', c.email ? String(c.email).trim().toLowerCase() : '');
    metti('cf', c.codfisc);
    metti('piva', c.piva);
    metti('pec', c.pec ? String(c.pec).trim().toLowerCase() : '');
    // v9.2.1: pagamento del cliente in EASY (campo "pagamento" = descrizione) proposto come Metodo di pagamento,
    // se non e' gia' scelto e se c'e' nell'elenco dei pagamenti di EASY
    const metSel = document.getElementById('ord-metodo');
    if (metSel && !metSel.value && c.pagamento) {
        ordPagEasyCarica().then(() => {
            const norm = v => String(v).replace(/\s+/g, ' ').trim().toUpperCase();
            const m = (ordPagEasy || []).find(d => norm(d) === norm(c.pagamento));
            if (m && !metSel.value) { ordMetodoImposta('ord-metodo', m); ordAggiornaTotale(); }
        });
    }
    ordEasyRichiesta = null;
    ordImpostaEasy(c.id, anaNome(c));
}

function ordLeggiTesta() {
    const v = id => document.getElementById('ord-' + id).value;
    const easy = ordEasyId ? { easy_anagrafica_id: ordEasyId } : (ordColonnaEasy() ? { easy_anagrafica_id: null } : {});
    // v8.8.0: PEC e richiesta "Crea in EASY" (solo se le colonne ci sono o c'e' un valore da salvare)
    const pec = (v('pec') || '').trim().toLowerCase() || null;
    if (pec || ordColonnaPec()) easy.pec = pec;
    if (ordEasyRichiesta && ordEasyRichiesta.id) easy.easy_richiesta_id = ordEasyRichiesta.id;
    return Object.assign({
        data: v('data') || ordOggiISO(),
        operatore: listinoPulisciTesto(v('operatore')),
        cliente: listinoPulisciTesto(v('cliente')),
        indirizzo: listinoPulisciTesto(v('indirizzo')),
        telefono: listinoPulisciTesto(v('telefono')),
        email: (v('email') || '').trim().toLowerCase() || null,
        codice_fiscale: listinoPulisciTesto(v('cf')),
        partita_iva: listinoPulisciTesto(v('piva')),
        note: listinoPulisciTesto(v('note')),
        pagamento: listinoPulisciTesto(v('pagamento')),
        documento: ordLeggiDocumento()
    }, easy, ordCampiPrivacy());
}

// Controllo del documento (scontrino / fattura)
function ordControllaDocumento(testa, errori) {
    const f = ordLeggiFatture();
    if (f.errore) errori.push(f.errore);
    // v8.3.0: "MACCHINA DA PROVE" non ha scontrino ne' fattura
    if (!testa.documento && ordMacchinaDaProve(testa.cliente)) return;
    if (!testa.documento) errori.push('Scegli il documento: <strong>Scontrino</strong> oppure <strong>Fattura</strong>');
    else if (ordOrdini.length && !ordColonnaDocumento()) {
        errori.push('Manca la colonna del documento su Supabase: esegui <strong>supabase/ordini-documento.sql</strong>');
    }
}

async function ordProssimoNumero(anno) {
    const { data, error } = await supabaseClient.from('macchine_ordini').select('numero')
        .eq('anno', anno).order('numero', { ascending: false }).limit(1);
    if (error) throw error;
    return (data && data.length ? data[0].numero : 0) + 1;
}

// Controlli sulle macchine NUOVE delle righe (nuovo ordine o quantita' in piu' in modifica)
function ordControllaMacchine(errori) {
    // Macchine da consegnare: le sceglie sempre l'operatore, tante quante servono
    ordFormRighe.forEach((r, i) => {
        if (r.disponibilita !== 'DISPONIBILE' || !r.articolo_id) return;
        const isSet = macIsSet(r.articolo_id);
        ordFabbisogno(r).forEach(f => {
            const n = ordSceltiDi(r, f.art.id).length;
            if (n !== f.n) {
                errori.push('Riga ' + (i + 1) + (isSet ? ' (' + macEsc(macNome(f.art)) + ')' : '') + ': scegli quale macchina consegni' +
                    ' (matricola): ' + (f.n === 1 ? 'nessuna scelta' : 'scelte ' + n + ' su ' + f.n));
            }
        });
    });
    // Abbastanza macchine in casa per le righe "Disponibile"?
    const richieste = ordRichiesteDisponibili();
    Object.keys(richieste).forEach(id => {
        const disp = ordDisponibiliArticolo(Number(id)).length;
        if (disp < richieste[id]) {
            errori.push('<strong>' + macEsc(macNome(macArticolo(Number(id)))) + '</strong>: ne servono ' + richieste[id] +
                ' disponibili ma in casa ce ne sono ' + disp + '. Metti &quot;Da ordinare&quot; (o dividi la riga).');
        }
    });
    // Abbastanza macchine in arrivo libere per le righe "In arrivo"?
    const richArrivo = ordRichiesteInArrivo();
    Object.keys(richArrivo).forEach(id => {
        const n = ordInArrivoArticolo(Number(id)).length;
        if (n < richArrivo[id]) {
            errori.push('<strong>' + macEsc(macNome(macArticolo(Number(id)))) + '</strong>: ne servono ' + richArrivo[id] +
                ' in arrivo ma libere ce ne sono ' + n + '. Metti &quot;Da ordinare&quot; (o dividi la riga).');
        }
    });
}

async function ordSalva() {
    if (ordInModifica) return ordSalvaModifica();
    await ordEasyVerificaRichiesta();
    const dispPrima = macDisponibiliPrima(ordFormRighe.map(r => r.articolo_id));   // v9.7.2: proposte delle macchine finite
    const testa = ordLeggiTesta();
    const errori = [];
    if (!testa.cliente) errori.push('Scegli il cliente');
    ordControllaClienteMetodo(testa, errori, !ordInModifica);
    await ordConsControlla(errori);   // v8.14.0
    ordControllaDocumento(testa, errori);
    ordConsegnaControlla(errori);   // v9.8.0
    if (!ordFormRighe.some(r => !r.servizio)) errori.push('Aggiungi almeno un articolo');
    if (ordLeggiSconto().errore) errori.push(ordLeggiSconto().errore);
    if (ordErroreAcconto()) errori.push(ordErroreAcconto());
    ordFormRighe.forEach((r, i) => {
        r.descrizione = listinoPulisciTesto(r.descrizione);
        r.codice = listinoPulisciTesto(r.codice);
        if (!r.descrizione) errori.push('Riga ' + (i + 1) + ': manca la descrizione');
    });
    ordControllaMacchine(errori);
    // Consegnato subito: tutte le macchine devono essere in casa (Disponibile)
    const consegnaSubito = document.getElementById('ord-consegnato').checked;
    const dataConsegna = document.getElementById('ord-consegnato-data').value || ordOggiISO();
    if (consegnaSubito) {
        if (ordFormRighe.some(r => r.articolo_id && r.disponibilita !== 'DISPONIBILE')) {
            errori.push('&quot;Consegnato subito&quot;: tutte le macchine devono essere <strong>Disponibili</strong> (in casa). Quelle da ordinare o in arrivo si consegnano dopo, dal dettaglio dell\'ordine');
        }
        if (dataConsegna > ordOggiISO()) errori.push('La data di consegna non pu&ograve; essere nel futuro');
    }
    if (errori.length) {
        await showCustomAlert(errori.join('<br>'), 'Controlla l\'ordine', '&#9888;&#65039;');
        return;
    }

    const btn = document.getElementById('ord-salva');
    btn.disabled = true;
    const utente = macUtente();
    const adesso = new Date().toISOString();
    const anno = parseInt(String(testa.data).slice(0, 4), 10) || new Date().getFullYear();
    let ordine = null;
    try {
        // 1. Testata con numero progressivo dell'anno (se due salvano insieme riprova)
        for (let tentativo = 0; tentativo < 3 && !ordine; tentativo++) {
            const numero = await ordProssimoNumero(anno);
            const riga = Object.assign({}, testa, {
                anno: anno, numero: numero, totale: ordAggiornaTotale(), firma: ordFirmaDati(), ...ordCampiInstallazione(null), ...ordCampiSconto(null), ...ordCampiPagamento(null), ...ordCampiFatture(null), ...ordCampiNoteInterne(null),
                created_by: utente, updated_by: utente, updated_at: adesso
            });
            const { data, error } = await supabaseClient.from('macchine_ordini').insert([riga]).select('*').single();
            if (error) {
                if (error.code === '23505' && tentativo < 2) continue;
                throw error;
            }
            ordine = data;
        }
        // v8.8.0: richiesta "Crea in EASY" fatta prima di salvare -> la lego all'ordine
        if (ordEasyRichiesta && ordEasyRichiesta.id && !ordEasyRichiesta.ordine_id) {
            await supabaseClient.from('easy_coda').update({ ordine_id: ordine.id }).eq('id', ordEasyRichiesta.id);
        }
        const numeroTesto = 'ORDINE ' + ordNumero(ordine);

        // 2. Righe
        const righeDb = ordFormRighe.map((r, i) => ({
            ordine_id: ordine.id, posizione: i + 1, articolo_id: r.articolo_id || null,
            descrizione: r.descrizione, codice: r.codice, quantita: r.quantita,
            prezzo_totale: r.prezzo_totale,
            // "In arrivo" sul documento e' come "da ordinare" (la macchina non e' ancora in casa)
            disponibilita: r.articolo_id ? (r.disponibilita === 'IN_ARRIVO' ? 'DA_ORDINARE' : r.disponibilita) : 'LIBERA',
            ...ordCampoMontaggio(r), ...ordConsCampi(r), ...ordCampoGestione(r), ...ordCampoServizio(r)
        }));
        const { data: righeSalvate, error: errRighe } = await supabaseClient.from('macchine_ordini_righe').insert(righeDb).select('*');
        if (errRighe) throw errRighe;
        const perPosizione = {};
        (righeSalvate || []).forEach(r => { perPosizione[r.posizione] = r; });

        // 2b. v8.14.0: consumabili dalle scorte -> scarico dal magazzino
        for (let i = 0; i < ordFormRighe.length; i++) {
            const r = ordFormRighe[i];
            if (r.consumabile_id && perPosizione[i + 1]) await ordConsAllinea(r, perPosizione[i + 1].id, numeroTesto + ' - ' + testa.cliente);
        }

        // 3. Macchine del quaderno
        const log = [];
        for (let i = 0; i < ordFormRighe.length; i++) {
            const r = ordFormRighe[i];
            if (!r.articolo_id) continue;
            await ordCreaPezziRiga(r, perPosizione[i + 1], ordine, testa.cliente, numeroTesto, adesso, utente, log);
        }
        // 4. Consegnato subito: le macchine assegnate escono dal magazzino, data sull'ordine
        if (consegnaSubito) {
            const quando = ordTimestampConsegna(dataConsegna);
            for (const p of macPezzi.filter(x => x.ordine_id === ordine.id && x.stato === 'IN_CASA')) {
                const { error } = await supabaseClient.from('macchine_pezzi').update({ stato: 'CONSEGNATA', data_consegna: quando, updated_at: adesso, updated_by: utente }).eq('id', p.id);
                if (error) throw error;
                p.stato = 'CONSEGNATA';
                p.data_consegna = quando;
                log.push({ pezzo_id: p.id, articolo_id: p.articolo_id, tipo: 'ORDINE', stato_prima: 'IN_CASA', stato_dopo: 'CONSEGNATA',
                    cliente: p.cliente, matricola: p.matricola, netto: p.netto_carico, dettaglio: numeroTesto + ' - CONSEGNATA (SUBITO, ' + ordDataIt(dataConsegna) + ')' });
            }
            const { error: errCons } = await supabaseClient.from('macchine_ordini').update({ consegnato_at: quando, updated_at: adesso, updated_by: utente }).eq('id', ordine.id);
            if (errCons) throw errCons;
        }
        await macRegistra(log);
    } catch (error) {
        console.error('Errore salvataggio ordine:', error);
        btn.disabled = false;
        await ordRicarica();
        await showCustomAlert('Errore durante il salvataggio dell\'ordine:<br><strong>' + macEsc(error.message) + '</strong>' + ordSuggerisciScript(error) +
            (ordine ? '<br><br>L\'ordine N. ' + ordNumero(ordine) + ' &egrave; stato creato ma potrebbe essere incompleto: controllalo nell\'elenco.' : ''),
            'Errore', '&#10060;');
        return;
    }
    btn.disabled = false;
    // v8.15.0: macchine vendute dal conto esposizione: escono dall'esposizione, righe del documento VENDUTE
    if (typeof macEdDopoOrdine === 'function') {
        try { await macEdDopoOrdine(ordine.id); } catch (err) { console.error('Conto esposizione dopo l\'ordine:', err); }
    }
    ordNuovoModulo();
    await ordRicarica();
    await macProponiFiniti(dispPrima, 'VENDUTA CON L\'ORDINE ' + ordNumero(ordine) + ' (' + (ordine.cliente || '') + ')');   // v9.7.2
    await ordEasyMacchineVendute(ordine.id, []);   // v8.9.1: macchine gia' in casa vendute con l'ordine -> EASY
    ordSwitchTab('elenco');
    ordApriDettaglio(ordine.id);
    ordSalvaSuDriveDopo(ordine.id);   // PDF nell'archivio in automatico (dietro, qualche secondo dopo)
    // Robot / antizanzare con installazione: richiesta di montaggio in Assistenza (non blocca)
    if (typeof rrSincronizzaOrdine === 'function') rrSincronizzaOrdine(ordine.id);
}

// Crea / prende le macchine del quaderno per una riga (solo quelle NUOVE: ordFabbisogno).
// rigaDb = riga salvata di macchine_ordini_righe (serve l'id)
async function ordCreaPezziRiga(r, rigaDb, ordine, cliente, numeroTesto, adesso, utente, log) {
    const a = macArticolo(r.articolo_id);
    const setArt = macIsSet(a.id) ? a : null;
    for (const f of ordFabbisogno(r)) {
        if (r.disponibilita === 'DISPONIBILE') {
            // Solo le macchine scelte dall'operatore (ancora libere in casa)
            const scelti = ordSceltiDi(r, f.art.id).map(id => macPezzi.find(p => p.id === id))
                .filter(ordPezzoLibero);
            if (scelti.length < f.n) throw new Error('Una macchina scelta per ' + macNome(f.art) + ' non &egrave; pi&ugrave; disponibile (qualcuno l&#39;ha appena presa?): riapri l&#39;ordine e scegline un&#39;altra');
            for (const p of scelti) {
                const agg = {
                    cliente: cliente, ordine_id: ordine.id, ordine_riga_id: rigaDb ? rigaDb.id : null,
                    set_id: setArt ? setArt.id : null, updated_at: adesso, updated_by: utente
                };
                const { error } = await supabaseClient.from('macchine_pezzi').update(agg).eq('id', p.id);
                if (error) throw error;
                Object.assign(p, agg);
                log.push({ pezzo_id: p.id, articolo_id: f.art.id, tipo: 'ORDINE', stato_prima: 'IN_CASA', stato_dopo: 'IN_CASA',
                    cliente: cliente, matricola: p.matricola, netto: p.netto_carico,
                    dettaglio: numeroTesto + ' - ASSEGNATA A ' + cliente + (setArt ? ' (' + macNome(setArt) + ')' : '') });
            }
        } else if (r.disponibilita === 'IN_ARRIVO') {
            // Prende le macchine gia' ordinate al fornitore senza cliente (es. prestagionale), le prime che arrivano
            const prese = ordInArrivoArticolo(f.art.id).slice(0, f.n);
            if (prese.length < f.n) throw new Error('Le macchine in arrivo per ' + macNome(f.art) + ' non bastano pi&ugrave; (qualcuno le ha appena prese?): riapri l&#39;ordine e metti Da ordinare');
            for (const p of prese) {
                const agg = {
                    cliente: cliente, ordine_id: ordine.id, ordine_riga_id: rigaDb ? rigaDb.id : null,
                    set_id: setArt ? setArt.id : null, updated_at: adesso, updated_by: utente
                };
                const { error } = await supabaseClient.from('macchine_pezzi').update(agg).eq('id', p.id);
                if (error) throw error;
                Object.assign(p, agg);
                log.push({ pezzo_id: p.id, articolo_id: f.art.id, tipo: 'ORDINE', stato_prima: 'ORDINATA', stato_dopo: 'ORDINATA',
                    cliente: cliente, matricola: null, netto: null,
                    dettaglio: numeroTesto + ' - IN ARRIVO PER ' + cliente + ' (' + (macOfTesto(p) || 'GIA\' ORDINATA') + ')' + (setArt ? ' (' + macNome(setArt) + ')' : '') });
            }
        } else {
            const nuovi = [];
            for (let k = 0; k < f.n; k++) {
                nuovi.push({ articolo_id: f.art.id, stato: 'DA_ORDINARE', cliente: cliente,
                    ordine_id: ordine.id, ordine_riga_id: rigaDb ? rigaDb.id : null, set_id: setArt ? setArt.id : null,
                    updated_at: adesso, updated_by: utente });
            }
            const { data, error } = await supabaseClient.from('macchine_pezzi').insert(nuovi).select('*');
            if (error) throw error;
            (data || []).forEach(p => {
                macPezzi.push(p);
                log.push({ pezzo_id: p.id, articolo_id: f.art.id, tipo: 'ORDINE', stato_prima: null, stato_dopo: 'DA_ORDINARE',
                    cliente: cliente, matricola: null, netto: null,
                    dettaglio: numeroTesto + ' - DA ORDINARE PER ' + cliente + (setArt ? ' (' + macNome(setArt) + ')' : '') });
            });
        }
    }
}

// Modifica: dati del cliente, pagamento, note, firma e righe (articoli e quantita')
function ordApriModifica(id) {
    const o = ordOrdini.find(x => x.id === id);
    if (!o) return;
    ordChiudiDettaglio();
    ordInModifica = o;
    // Righe gia' salvate: si possono togliere, cambiare quantita' (+ / -), prezzo, descrizione e codice.
    // Per cambiare articolo: togli la riga e aggiungi quello giusto.
    ordFormRighe = ordRigheOrdine(o).map(r => ({
        rigaId: r.id, quantitaOrig: r.quantita,
        articolo_id: r.articolo_id, descrizione: r.descrizione, codice: r.codice, quantita: r.quantita,
        prezzo_totale: r.prezzo_totale, disponibilita: r.disponibilita === 'LIBERA' ? 'LIBERA' : (r.disponibilita || 'DA_ORDINARE'),
        disponibilitaDb: r.disponibilita, prezzoManuale: true, prezzoOrig: r.prezzo_totale,
        montaggio: r.montaggio || null,
        gestione: r.gestione || null, consegnataAt: r.consegnata_at || null, consegnataAtOrig: r.consegnata_at || null,   // v9.6.4
        servizio: r.servizio || null, consegnaManuale: !!r.servizio,   // il prezzo della consegna salvato non cambia da solo
        destSi: !!ordConsegnaDestinazione(r), destPrima: !!ordConsegnaDestinazione(r), destVia: r.destinazione_via || '', destPaese: r.destinazione_paese || '',
        // v8.14.0: riga dall'Inventario Consumabili
        consumabile_id: r.consumabile_id || null, provenienza: r.consumabile_provenienza || (r.consumabile_id ? 'SCORTA' : null),
        scaricati: Number(r.consumabile_scaricati) || 0,
        // v8.4.0: riga libera = prezzo a pezzo ricavato dal totale
        unitario: !r.articolo_id && r.prezzo_totale !== null && r.prezzo_totale !== undefined
            ? Math.round(Number(r.prezzo_totale) / (r.quantita > 0 ? r.quantita : 1) * 100) / 100 : null
    }));
    document.getElementById('ord-data').value = o.data || '';
    document.getElementById('ord-operatore').value = o.operatore || '';
    document.getElementById('ord-cliente').value = o.cliente || '';
    ordImpostaEasy(o.easy_anagrafica_id || null, o.cliente);
    ordEasyCaricaRichiesta(!o.easy_anagrafica_id && o.easy_richiesta_id ? o.easy_richiesta_id : null);
    document.getElementById('ord-pec').value = o.pec || '';
    ordEasyCliente = null;
    if (ordFormRighe.some(r => r.consumabile_id)) ordCaricaConsumabili(true).then(() => ordRenderFormRighe());   // v8.14.0
    document.getElementById('ord-indirizzo').value = o.indirizzo || '';
    document.getElementById('ord-telefono').value = o.telefono || '';
    document.getElementById('ord-email').value = o.email || '';
    document.getElementById('ord-cf').value = o.codice_fiscale || '';
    document.getElementById('ord-piva').value = o.partita_iva || '';
    document.getElementById('ord-note').value = o.note || '';
    if (document.getElementById('ord-note-interne')) document.getElementById('ord-note-interne').value = o.note_interne || '';   // v9.6.4
    ordFatture = (Array.isArray(o.fatture) ? o.fatture : []).map(f => ({ tipo: f.tipo || 'DDT', numero: f.numero || '', data: f.data || '' }));
    ordImpostaDocumento(o.documento || null);
    ordCliImpostaModo(o.cliente ? 'scheda' : 'cerca');   // v8.10.0
    document.getElementById('ord-pagamento').value = o.pagamento || '';
    document.getElementById('ord-form-titolo').innerHTML = '&#9997;&#65039; Modifica ordine N. ' + ordNumero(o);
    document.getElementById('ord-salva').innerHTML = '&#128190; Salva modifiche';
    document.getElementById('ord-annulla-form').innerHTML = 'Annulla modifica';
    document.getElementById('ord-aggiungi-box').classList.remove('hidden');
    ordFirmaImposta(ordFirme.vendita, o.firma);
    ordFirmaImposta(ordFirme.installazione, o.firma_installazione);
    document.getElementById('ord-senza-installazione').checked = !!o.senza_installazione;
    if (document.getElementById('ord-privacy')) document.getElementById('ord-privacy').checked = !!o.privacy_consenso;   // v9.6.0
    document.getElementById('ord-sconto').value = Number(o.sconto) > 0 ? String(o.sconto).replace('.', ',') : '';
    // acconti: un vecchio acconto senza data prende la data dell'ordine
    // gia: acconto gia' salvato (21/12/2026): modificando l'ordine tiene la sua ora e il suo operatore (anche se mancano)
    ordAcconti = ordAccontiOrdine(o).map(a => ({ data: a.data || o.data || ordOggiISO(), importo: a.importo, metodo: a.metodo || '', operatore: a.operatore || null, at: a.at || null, gia: true }));
    ordRenderAcconti();
    document.getElementById('ord-pagato').checked = !!o.pagato;
    document.getElementById('ord-saldo-data').value = o.saldo_data || '';
    // in modifica la consegna si fa dal dettaglio ("Consegnato al cliente")
    document.getElementById('ord-consegnato').checked = false;
    document.getElementById('ord-consegnato-box').classList.add('hidden');
    const metodi = {};
    Object.keys(ORD_CAMPI_METODO).forEach(id => { metodi[id] = o[ORD_CAMPI_METODO[id]] || ''; });
    ordMetodiForm(metodi);   // v9.2.1: elenco dei pagamenti EASY
    ordAggiornaSenzaInstallazione();
    ordAggiornaNoInst();   // v8.12.1
    ordAggiornaTotale();
    ordSwitchTab('nuovo');
}

// Macchine da togliere quando la quantita' di una riga salvata scende:
// prima le da ordinare, poi le ordinate, poi quelle in casa (mai le consegnate), dalle ultime
function ordPezziDaTogliere(r) {
    const tolte = r.quantitaOrig - r.quantita;
    if (tolte <= 0 || !r.articolo_id) return [];
    const priorita = { DA_ORDINARE: 0, ORDINATA: 1, IN_CASA: 2, CONSEGNATA: 3 };   // v9.6.0: anche le consegnate, per ultime
    const pz = ordPezziRiga(r.rigaId)
        .sort((x, y) => (priorita[x.stato] - priorita[y.stato]) || (y.id - x.id));
    const lista = [];
    ordFabbisogno(r, tolte).forEach(f => {
        pz.filter(p => p.articolo_id === f.art.id).slice(0, f.n).forEach(p => lista.push(p));
    });
    return lista;
}

// Toglie macchine da un ordine (come l'annullo): da ordinare = tolte, in casa = tornano disponibili,
// ordinate = restano ordinate al fornitore senza cliente (in arrivo libere). Le consegnate non si toccano.
async function ordLiberaPezzi(pezzi, numeroTesto, motivo, adesso, utente, log) {
    for (const p of pezzi) {
        if (p.stato === 'CONSEGNATA' && motivo.indexOf('MODIFICA ORDINE') !== 0) continue;   // annullo ordine: le consegnate restano
        if (p.stato === 'DA_ORDINARE') {
            const { error } = await supabaseClient.from('macchine_pezzi').delete().eq('id', p.id);
            if (error) throw error;
            macPezzi = macPezzi.filter(x => x.id !== p.id);
            log.push({ pezzo_id: p.id, articolo_id: p.articolo_id, tipo: 'ORDINE', stato_prima: 'DA_ORDINARE', stato_dopo: null,
                cliente: p.cliente, matricola: null, netto: null, dettaglio: numeroTesto + ' - ' + motivo + ' - RIGA TOLTA DAL QUADERNO' });
            continue;
        }
        const agg = { cliente: null, ordine_id: null, ordine_riga_id: null, set_id: null, updated_at: adesso, updated_by: utente };
        const eraConsegnata = p.stato === 'CONSEGNATA';
        if (eraConsegnata) { agg.stato = 'IN_CASA'; agg.data_consegna = null; }   // v9.6.0: tolta da un ordine chiuso
        const statoPrima = p.stato;
        const { error } = await supabaseClient.from('macchine_pezzi').update(agg).eq('id', p.id);
        if (error) throw error;
        const era = p.cliente;
        Object.assign(p, agg);
        log.push({ pezzo_id: p.id, articolo_id: p.articolo_id, tipo: 'ORDINE', stato_prima: statoPrima, stato_dopo: p.stato,
            cliente: null, matricola: p.matricola, netto: p.netto_carico,
            dettaglio: numeroTesto + ' - ' + motivo + ' - ' + (eraConsegnata ? 'ERA CONSEGNATA: TORNA IN CASA DISPONIBILE' : p.stato === 'IN_CASA' ? 'TORNA DISPONIBILE' : 'RESTA ORDINATA SENZA CLIENTE') + ' (ERA DI ' + (era || '-') + ')' });
    }
}

async function ordSalvaModifica() {
    const o = ordInModifica;
    const dispPrima = macDisponibiliPrima(ordFormRighe.map(r => r.articolo_id));   // v9.7.2
    const primaIds = ordPezziOrdine(o).map(p => p.id);   // v8.9.1: per mandare a EASY solo le macchine aggiunte ora
    await ordEasyVerificaRichiesta();
    const testa = ordLeggiTesta();
    const errori = [];
    if (!testa.cliente) errori.push('Scegli il cliente');
    ordControllaClienteMetodo(testa, errori, !ordInModifica);
    await ordConsControlla(errori);   // v8.14.0
    ordControllaDocumento(testa, errori);
    if (ordLeggiSconto().errore) errori.push(ordLeggiSconto().errore);
    if (ordErroreAcconto()) errori.push(ordErroreAcconto());
    ordConsegnaControlla(errori);   // v9.8.0
    if (!ordFormRighe.some(r => !r.servizio)) errori.push('Lascia almeno un articolo (per togliere tutto usa &quot;Annulla ordine&quot;)');
    ordFormRighe.forEach((r, i) => {
        r.descrizione = listinoPulisciTesto(r.descrizione);
        r.codice = listinoPulisciTesto(r.codice);
        if (!r.descrizione) errori.push('Riga ' + (i + 1) + ': manca la descrizione');
        if (r.rigaId && r.quantita < ordQtaMinima(r)) {
            errori.push('Riga ' + (i + 1) + ': ci sono gi&agrave; ' + ordQtaMinima(r) + ' macchine consegnate, la quantit&agrave; non pu&ograve; scendere sotto');
        }
    });
    const righeOrig = ordRigheOrdine(o);
    const tolte = righeOrig.filter(x => !ordFormRighe.some(r => r.rigaId === x.id));
    ordControllaMacchine(errori);
    if (errori.length) {
        await showCustomAlert(errori.join('<br>'), 'Controlla l\'ordine', '&#9888;&#65039;');
        return;
    }
    const cambiaRighe = tolte.length || ordFormRighe.some(r => !r.rigaId || r.quantita !== r.quantitaOrig);
    // v9.6.0: macchine CONSEGNATE tolte dall'ordine (es. aggiunta per errore a un ordine chiuso): tornano in casa disponibili
    const consTolte = tolte.reduce((n, x) => n + ordPezziRiga(x.id).filter(p => p.stato === 'CONSEGNATA').length, 0) +
        ordFormRighe.filter(r => r.rigaId && r.quantita < r.quantitaOrig).reduce((n, r) => n + ordPezziDaTogliere(r).filter(p => p.stato === 'CONSEGNATA').length, 0);
    if (consTolte && !window.confirm('Togli ' + consTolte + ' macchin' + (consTolte === 1 ? 'a gia\' CONSEGNATA' : 'e gia\' CONSEGNATE') + ' dall\'ordine N. ' + ordNumero(o) + '.\n\n' +
        'Torna' + (consTolte === 1 ? '' : 'no') + ' IN CASA, disponibil' + (consTolte === 1 ? 'e' : 'i') + ' alla vendita (come se non fosse mai stata consegnata).\n' +
        'Se era gia\' stata registrata in EASY per il cliente, sistemala anche in EASY.\n\nProcedo?')) return;
    if (cambiaRighe && !window.confirm('Salvare le modifiche alle righe dell\'ordine N. ' + ordNumero(o) + '?\n\n' +
        '- Le macchine tolte: le da ordinare spariscono dal quaderno, quelle in casa tornano disponibili, le ordinate restano ordinate senza cliente\n' +
        '- Le macchine aggiunte: prese in casa, in arrivo o da ordinare come hai scelto')) return;

    const btn = document.getElementById('ord-salva');
    btn.disabled = true;
    const adesso = new Date().toISOString();
    const utente = macUtente();
    const numeroTesto = 'ORDINE ' + ordNumero(o);
    const log = [];
    try {
        const agg = Object.assign({}, testa, { firma: ordFirmaDati(), totale: ordAggiornaTotale(), updated_at: adesso, updated_by: utente },
            ordCampiInstallazione(o), ordCampiSconto(o), ordCampiPagamento(o), ordCampiFatture(o), ordCampiNoteInterne(o));
        const { error } = await supabaseClient.from('macchine_ordini').update(agg).eq('id', o.id);
        if (error) throw error;
        // Cliente cambiato: aggiorna anche il nome nel quaderno
        if ((o.cliente || '') !== testa.cliente) {
            const pezzi = ordPezziOrdine(o);
            if (pezzi.length) {
                const { error: e2 } = await supabaseClient.from('macchine_pezzi').update({ cliente: testa.cliente, updated_at: adesso, updated_by: utente }).eq('ordine_id', o.id);
                if (e2) throw e2;
                pezzi.forEach(p => { p.cliente = testa.cliente; });
                pezzi.forEach(p => log.push({ pezzo_id: p.id, articolo_id: p.articolo_id, tipo: 'ORDINE', stato_prima: p.stato, stato_dopo: p.stato,
                    cliente: testa.cliente, matricola: p.matricola, netto: p.netto_carico,
                    dettaglio: numeroTesto + ' - CLIENTE ' + (o.cliente || '-') + ' \u2192 ' + testa.cliente }));
            }
        }
        // Righe tolte
        for (const x of tolte) {
            await ordConsRendi(x, numeroTesto + ' - RIGA TOLTA (RESO)');   // v8.14.0
            await ordLiberaPezzi(ordPezziRiga(x.id), numeroTesto, 'MODIFICA ORDINE', adesso, utente, log);
            const { error: e3 } = await supabaseClient.from('macchine_ordini_righe').delete().eq('id', x.id);
            if (e3) throw e3;
        }
        // Righe rimaste e nuove
        for (let i = 0; i < ordFormRighe.length; i++) {
            const r = ordFormRighe[i];
            const nuove = ordQtaNuove(r);
            const dispDb = r.articolo_id ? (r.disponibilita === 'IN_ARRIVO' ? 'DA_ORDINARE' : r.disponibilita) : 'LIBERA';
            const riga = {
                ordine_id: o.id, posizione: i + 1, articolo_id: r.articolo_id || null,
                descrizione: r.descrizione, codice: r.codice, quantita: r.quantita, prezzo_totale: r.prezzo_totale,
                // riga salvata: "da ordinare" sul documento se c'e' qualcosa da ordinare o in arrivo
                disponibilita: r.rigaId && nuove === 0 ? (r.disponibilitaDb || dispDb)
                    : (r.rigaId && r.disponibilitaDb === 'DA_ORDINARE' ? 'DA_ORDINARE' : dispDb),
                ...ordCampoMontaggio(r), ...ordConsCampi(r), ...ordCampoGestione(r), ...ordCampoServizio(r)
            };
            let rigaDb = null;
            if (r.rigaId) {
                const { error: e4 } = await supabaseClient.from('macchine_ordini_righe').update(riga).eq('id', r.rigaId);
                if (e4) throw e4;
                rigaDb = { id: r.rigaId };
                if (r.quantita < r.quantitaOrig) await ordLiberaPezzi(ordPezziDaTogliere(r), numeroTesto, 'MODIFICA ORDINE (QUANTITA\' ' + r.quantitaOrig + ' \u2192 ' + r.quantita + ')', adesso, utente, log);
            } else {
                const { data, error: e5 } = await supabaseClient.from('macchine_ordini_righe').insert([riga]).select('*').single();
                if (e5) throw e5;
                rigaDb = data;
            }
            if (r.articolo_id && nuove > 0) await ordCreaPezziRiga(r, rigaDb, o, testa.cliente, numeroTesto + ' (MODIFICA)', adesso, utente, log);
            if (r.consumabile_id) await ordConsAllinea(r, rigaDb.id, numeroTesto + ' (MODIFICA) - ' + testa.cliente);   // v8.14.0
        }
    } catch (error) {
        console.error('Errore modifica ordine:', error);
        btn.disabled = false;
        await macRegistra(log);
        await ordRicarica();
        await showCustomAlert('Errore durante il salvataggio:<br>' + macEsc(error.message) + ordSuggerisciScript(error) +
            '<br><br>Controlla l\'ordine nell\'elenco: una parte delle modifiche potrebbe essere stata salvata.', 'Errore', '&#10060;');
        return;
    }
    await macRegistra(log);
    btn.disabled = false;
    const id = o.id;
    ordNuovoModulo();
    await ordRicarica();
    await macProponiFiniti(dispPrima, 'VENDUTA CON L\'ORDINE ' + ordNumero(o) + ' (' + (o.cliente || '') + ')');   // v9.7.2
    await ordEasyMacchineVendute(id, primaIds);   // v8.9.1: macchine in casa aggiunte con la modifica -> EASY
    ordSwitchTab('elenco');
    ordApriDettaglio(id);
    ordSalvaSuDriveDopo(id);   // PDF aggiornato (dati / firma / righe), dietro
    // Dati cliente, righe o "senza installazione" cambiati: aggiorna / togli la richiesta di montaggio
    if (typeof rrSincronizzaOrdine === 'function') rrSincronizzaOrdine(id);
}

async function ordSvuotaModulo() {
    if (ordInModifica) {
        ordNuovoModulo();
        ordSwitchTab('elenco');
        return;
    }
    if (ordFormRighe.length || listinoPulisciTesto(document.getElementById('ord-cliente').value)) {
        if (!window.confirm('Svuotare il modulo? I dati scritti andranno persi.')) return;
    }
    ordNuovoModulo();
}

// ========================================
// DETTAGLIO ORDINE + AZIONI
// ========================================
let ordDettaglioId = null;

function ordApriDettaglio(id, senzaAggiornareEasy) {
    const o = ordOrdini.find(x => x.id === id);
    if (!o) return;
    ordDettaglioId = id;
    const st = ordStato(o);
    const righe = ordRigheOrdine(o);
    const pezzi = ordPezziOrdine(o);

    const dati = [
        ['Data', ordDataIt(o.data)], ['Operatore', o.operatore], ['Indirizzo', o.indirizzo], ['Tel / Cell', o.telefono], ['E-mail', o.email],
        ['C.F.', o.codice_fiscale], ['P.IVA', o.partita_iva], ['Documento', (ORD_DOCUMENTI[o.documento] || '') + (o.documento === 'FATTURA' && ordFattureTesto(o) ? ': ' + ordFattureTesto(o) : '')], ['Pagamento', o.pagamento], ['Note', o.note], ['Note interne (solo Agrimacch)', o.note_interne],
        ['Privacy', o.privacy_consenso ? 'Consenso dato' + (o.privacy_data ? ' il ' + ordDataIt(o.privacy_data) : '') : '']
    ].filter(d => d[1]);

    let html =
        '<div class="ord-det-testa">' +
            '<div class="ord-det-cliente">' + macEsc(o.cliente) + '</div>' + ordBadgeStato(st) +
        '</div>' +
        '<div class="ord-det-dati">' + dati.map(d => '<div><span>' + d[0] + '</span>' + macEsc(d[1]) + '</div>').join('') + '</div>' +
        '<div class="ord-det-righe">' + righe.map(r => {
            const pz = pezzi.filter(p => p.ordine_riga_id === r.id).sort((x, y) => x.id - y.id);
            const quadri = pz.map(p => {
                const s = MAC_STATI[p.stato];
                const of = p.stato === 'ORDINATA' ? macOfTesto(p) : '';
                const es = ordEasyStatoPezzo(p);   // v8.10.7
                return '<span class="ord-det-pezzo" title="' + macEsc(macNome(macArticolo(p.articolo_id)) + ' - ' + s.etichetta + (p.matricola ? ' - MATR. ' + p.matricola : '') + (of ? ' - ' + of : '') + (es ? ' - ' + es.motivo : '')) + '">' +
                    '<span class="mac-quadro mac-quadro-mini ' + s.classe + '">' + (p.stato === 'CONSEGNATA' ? '&#10005;' : '') + '</span>' +
                    macEsc(s.etichetta) + (p.matricola ? ' <small>' + macEsc(p.matricola) + '</small>' : '') +
                    (of ? ' <small class="ord-det-of">' + macEsc(of.replace(/^Ordinata /, '')) + '</small>' : '') +
                    (es ? '<span class="ord-easy-tag ord-easy-' + es.cod.toLowerCase() + '">' + es.breve + '</span>' : '') + '</span>';
            }).join('');
            return '<div class="ord-det-riga">' +
                '<div class="ord-det-riga-testa"><span>' + (r.quantita > 1 ? '<strong>' + r.quantita + ' x</strong> ' : '') + macEsc(r.descrizione) +
                    (r.montaggio && MAC_MONTAGGIO[r.montaggio] ? ' <span class="ord-tag-mont ord-tag-' + r.montaggio.toLowerCase() + '">' + MAC_MONTAGGIO[r.montaggio].testo + '</span>' : '') +
                    (r.gestione && ORD_GESTIONE[r.gestione] ? ' <span class="ord-tag-riserv">&#128274; ' + ORD_GESTIONE[r.gestione] + '</span>' : '') +
                    (!r.articolo_id && r.consegnata_at ? ' <span class="ord-tag-mont ord-tag-scatola">Consegnata il ' + ordDataIt(ordDataLocaleISO(r.consegnata_at)) + '</span>' : '') +
                    (r.codice ? ' <small>' + macEsc(r.codice) + '</small>' : '') +
                    (ordComponentiSetTesto(r, pezzi) ? '<br><small class="ord-det-comp">Comprende: ' + macEsc(ordComponentiSetTesto(r, pezzi)) + '</small>' : '') +
                    '</span><strong>' + macEuro(r.prezzo_totale) + '</strong></div>' +
                (r.servizio ? (ordConsegnaDestinazione(r) ? '<div class="ord-det-dest">Variazione di destinazione: <strong>' + macEsc(ordConsegnaDestinazione(r)) + '</strong></div>' : '') : r.disponibilita === 'LIBERA' ? '<div class="ord-det-libera">Riga libera (non tocca il magazzino)</div>'
                    : '<div class="ord-det-pezzi">' + (quadri || '<em>nessuna macchina collegata</em>') + '</div>') +
                (ordPuoCambiareModello(o, r) ? '<div class="ord-det-cambia"><button type="button" class="btn-back mac-btn-piccolo" data-ord-azione="cambia-modello" data-riga="' + r.id + '">&#128260; Cambia modello (es. nuova versione)</button></div>' : '') +
            '</div>';
        }).join('') + '</div>' +
        ordEasyBoxHtml(o) +
        (Number(o.sconto) > 0 ? '<div class="ord-det-sconto"><span>Totale articoli</span><span>' + macEuro(Number(o.totale) + Number(o.sconto) - ordConsegnaEuro(o)) + '</span></div>' +
            '<div class="ord-det-sconto"><span>Sconto</span><span>&minus; ' + macEuro(o.sconto) + '</span></div>' +
            (ordConsegnaEuro(o) > 0 ? '<div class="ord-det-sconto"><span>Consegna a domicilio</span><span>' + macEuro(ordConsegnaEuro(o)) + '</span></div>' : '') : '') +
        '<div class="ord-det-totale"><span>TOTALE' + (o.pagato ? '<span class="ord-badge-pagato">&#128182; PAGATO' + (o.saldo_data ? ' IL ' + ordDataIt(o.saldo_data) : '') + (o.saldo_operatore ? ' &middot; ' + macEsc(ordChi(o.saldo_operatore)) : '') + '</span>' : '') + '</span><strong>' + macEuro(o.totale) + '</strong></div>' +
        (o.consegnato_at && !o.annullato_at ? '<div class="ord-det-consegnato">&#9989; Consegnato al cliente il <strong>' + ordDataIt(ordDataLocaleISO(o.consegnato_at)) + '</strong></div>' : '') +
        ordAccontiOrdine(o).map(a => '<div class="ord-det-saldo"><span>' + ordEtichettaAcconto(a) + (a.metodo ? ' (' + macEsc(a.metodo) + ')' : '') +
            (a.operatore ? ' <span class="ord-chi" title="Registrato da">' + macEsc(ordChi(a.operatore)) + '</span>' : '') + '</span><span>&minus; ' + macEuro(a.importo) + '</span></div>').join('') +
        (!o.pagato && Number(o.acconto) > 0 ? '<div class="ord-det-saldo ord-da-saldare"><span>DA SALDARE' + (o.metodo_saldo ? ' (' + macEsc(o.metodo_saldo) + ')' : '') + '</span><span>' + macEuro(Math.round((Number(o.totale) - Number(o.acconto)) * 100) / 100) + '</span></div>' : '') +
        (o.metodo_pagamento ? '<div class="ord-det-saldo"><span>Metodo di pagamento</span><span>' + macEsc(o.metodo_pagamento) + '</span></div>' : '') +
        (o.firma ? '<div class="ord-det-firma"><span>Firma per accettazione</span><img src="' + o.firma + '" alt="Firma"></div>' : '<p class="mac-aiuto">Ordine non firmato.</p>') +
        (o.senza_installazione ? '<div class="ord-det-noinst"><strong>&#9888;&#65039; Senza servizio di installazione</strong>' +
            (o.firma_installazione ? '<div class="ord-det-firma"><span>Firma della dichiarazione</span><img src="' + o.firma_installazione + '" alt="Firma"></div>'
                : '<p class="mac-aiuto">Dichiarazione non firmata.</p>') + '</div>' : '') +
        '<div id="ord-drive-stato" class="ord-drive">' + ordStatoDriveHtml(o) + '</div>';

    document.getElementById('ord-dettaglio-titolo').innerHTML = '&#128221; Ordine N. ' + ordNumero(o);
    document.getElementById('ord-dettaglio-corpo').innerHTML = html;

    // Azioni possibili (le macchine da ordinare si segnano ordinate dal libro Ordini > Ordini Macchine;
    // per correggere a mano c'e' "Correggi lo stato")
    const inCasa = pezzi.filter(p => p.stato === 'IN_CASA').length;
    const annullato = !!o.annullato_at;
    let azioni = '<button type="button" class="btn-primary" data-ord-azione="stampa">&#128424; Stampa / PDF</button>';
    if (!annullato) {
        if (inCasa || (pezzi.length === 0 && !o.consegnato_at)) azioni += '<button type="button" class="btn-back" data-ord-azione="consegna">&#9989; Consegnato al cliente' + (inCasa ? ' (' + inCasa + ')' : '') + '</button>';
        azioni += '<button type="button" class="btn-back" data-ord-azione="pagato">' + (o.pagato ? '&#8617;&#65039; Togli &quot;Pagato&quot;' : '&#128182; Segna come pagato') + '</button>';
        azioni += '<button type="button" class="btn-back" data-ord-azione="correggi">&#128260; Correggi lo stato</button>';
        // v8.9.0: macchine gia' arrivate (ordini vecchi) -> richieste di carico verso EASY
        if (pezzi.some(p => p.stato === 'IN_CASA' || p.stato === 'CONSEGNATA')) azioni += '<button type="button" class="btn-back" data-ord-azione="easy">&#128228; Manda il carico a EASY</button>';
        // v9.6.0: ordine arrivato solo in parte -> il magazziniere aspetta il resto, salvo che l'ufficio dica di preparare lo stesso
        const mancano = pezzi.filter(p => p.stato === 'DA_ORDINARE' || p.stato === 'ORDINATA').length;
        if (inCasa && mancano && Object.prototype.hasOwnProperty.call(o, 'prepara_parziale')) {
            azioni += o.prepara_parziale
                ? '<button type="button" class="btn-back" data-ord-azione="parziale-no">&#9208;&#65039; Il magazziniere aspetti il resto dell&#39;ordine</button>'
                : '<button type="button" class="btn-back" data-ord-azione="parziale-si">&#128230; Fai preparare le macchine arrivate (' + inCasa + ' di ' + (inCasa + mancano) + ')</button>';
        }
        // v8.10.7: macchine rifiutate da EASY (10 tentativi) -> si rimettono in coda
        const easyErrori = pezzi.filter(p => { const es = ordEasyStatoPezzo(p); return es && es.cod === 'ERRORE'; }).length;
        if (easyErrori) azioni += '<button type="button" class="btn-back" data-ord-azione="easy-riprova">&#128260; Riprova invio a EASY (' + easyErrori + ')</button>';
        azioni += '<button type="button" class="btn-back" data-ord-azione="modifica">&#9997;&#65039; Modifica dati cliente / firma / pagamento</button>';
        azioni += '<button type="button" class="btn-danger" data-ord-azione="annulla">&#10006; Annulla ordine</button>';
    }
    if (ordPuoEliminare()) azioni += '<button type="button" class="btn-danger" data-ord-azione="elimina">&#128465; Elimina ordine</button>';
    document.getElementById('ord-dettaglio-azioni').innerHTML = azioni;
    document.getElementById('ord-dettaglio-modal').classList.remove('hidden');
    // v8.10.7: rilegge lo stato EASY (potrebbe essere cambiato da quando si e' aperta la sezione)
    if (!senzaAggiornareEasy) ordEasyAggiornaDettaglio(id).catch(e => console.warn('EASY:', e.message || e));
}

// ========================================
// REPORT ORDINI CLIENTI (v8.10.8): stampa di controllo con i filtri dell'elenco
// cliente, data, consegna, collegamento EASY, articoli con matricole e carico verso EASY di ogni macchina
// ========================================
const ORD_REP_COLORI = { ok: '#15803d', attesa: '#b45309', errore: '#b91c1c', grigio: '#64748b' };

function ordRepColore(testo, colore, grassetto) {
    return '<span style="color:' + ORD_REP_COLORI[colore] + (grassetto ? ';font-weight:700' : '') + '">' + testo + '</span>';
}

// Collegamento del cliente con EASY: { ok, testo }
function ordRepClienteEasy(o) {
    if (ordMacchinaDaProve(o.cliente)) return { ok: true, prove: true, testo: ordRepColore('MACCHINA DA PROVE', 'grigio') };
    if (o.easy_anagrafica_id) return { ok: true, testo: ordRepColore('&#10004; EASY n. ' + macEsc(o.easy_anagrafica_id), 'ok') };
    if (o.easy_richiesta_id) return { ok: false, testo: ordRepColore('&#8987; IN CREAZIONE IN EASY (richiesta n. ' + macEsc(o.easy_richiesta_id) + ')', 'attesa', true) };
    return { ok: false, testo: ordRepColore('&#10008; DA COLLEGARE A EASY', 'errore', true) };
}

// Testo breve dello stato EASY di una macchina per la stampa
function ordRepEasyPezzo(p) {
    if (!ordEasyCarichi) return ordRepColore('stato EASY non disponibile', 'grigio');
    const s = ordEasyStatoPezzo(p);
    if (!s) return ordRepColore('parte al carico', 'grigio');
    const testi = {
        INVIATA: ['&#10004; EASY OK' + (s.richiesta && s.richiesta.easy_id ? ' (n. ' + s.richiesta.easy_id + ')' : ''), 'ok'],
        IN_CODA: ['in partenza', 'attesa'],
        RIPROVA: ['EASY: sto riprovando', 'attesa'],
        ATTESA: ['EASY: in attesa (cliente non collegato)', 'attesa'],
        NON_MANDATA: ['&#10008; EASY: NON MANDATA', 'errore'],
        ERRORE: ['&#10008; EASY: ERRORE', 'errore']
    };
    const x = testi[s.cod] || [s.breve, 'grigio'];
    if (s.cod === 'ATTESA' && !/cliente/i.test(s.motivo)) x[0] = 'EASY: in attesa';
    return ordRepColore(x[0], x[1], x[1] !== 'ok');
}

function ordRepArticoli(o) {
    const pezzi = ordPezziOrdine(o);
    return ordRigheOrdine(o).map(r => {
        const pz = pezzi.filter(p => p.ordine_riga_id === r.id).sort((a, b) => a.id - b.id);
        let h = '<strong>' + (r.quantita > 1 ? r.quantita + ' x ' : '') + macEsc(r.descrizione) + '</strong>';
        if (r.disponibilita === 'LIBERA' || r.consumabile_id) return h;
        if (!pz.length) return h + '<br>' + ordRepColore('nessuna macchina collegata', 'grigio');
        return h + pz.map(p => {
            const arrivata = p.stato === 'IN_CASA' || p.stato === 'CONSEGNATA';
            const st = MAC_STATI[p.stato] ? MAC_STATI[p.stato].etichetta : p.stato;
            return '<br>&nbsp;&nbsp;&#8226; ' + (p.matricola ? 'MATR. <strong>' + macEsc(p.matricola) + '</strong>'
                    : ordRepColore(arrivata ? 'SENZA MATRICOLA' : 'matricola al carico', arrivata ? 'errore' : 'grigio', arrivata)) +
                ' &middot; ' + macEsc(st) + (o.annullato_at ? '' : ' &middot; ' + ordRepEasyPezzo(p));
        }).join('');
    }).join('<br>');
}

// Riassunto dei carichi verso EASY dell'ordine: { testo, daSistemare, ok, arrivate }
function ordRepCarichi(o) {
    if (o.annullato_at) return { testo: ordRepColore('annullato', 'grigio'), daSistemare: false };
    if (!ordEasyCarichi) return { testo: ordRepColore('non disponibile', 'grigio'), daSistemare: false };
    const stati = ordPezziOrdine(o).map(p => ordEasyStatoPezzo(p)).filter(Boolean);
    const daArrivare = ordPezziOrdine(o).filter(p => !ordEasyStatoPezzo(p)).length;
    if (!stati.length) return { testo: ordRepColore(daArrivare ? 'macchine non ancora arrivate' : 'nessuna macchina', 'grigio'), daSistemare: false };
    const ok = stati.filter(s => s.cod === 'INVIATA').length;
    const conta = cods => stati.filter(s => cods.indexOf(s.cod) !== -1).length;
    const parti = [];
    if (conta(['NON_MANDATA'])) parti.push(ordRepColore(conta(['NON_MANDATA']) + ' non mandate', 'errore', true));
    if (conta(['ERRORE'])) parti.push(ordRepColore(conta(['ERRORE']) + ' in errore', 'errore', true));
    if (conta(['ATTESA'])) parti.push(ordRepColore(conta(['ATTESA']) + ' in attesa', 'attesa', true));
    if (conta(['IN_CODA', 'RIPROVA'])) parti.push(ordRepColore(conta(['IN_CODA', 'RIPROVA']) + ' in partenza', 'attesa'));
    const testo = (ok === stati.length ? ordRepColore('&#10004; OK ' + ok + '/' + stati.length, 'ok', true)
        : ordRepColore('OK ' + ok + '/' + stati.length, ok ? 'grigio' : 'errore', true)) +
        (parti.length ? '<br>' + parti.join('<br>') : '') +
        (daArrivare ? '<br>' + ordRepColore(daArrivare + ' da arrivare', 'grigio') : '');
    return { testo: testo, daSistemare: conta(['NON_MANDATA', 'ERRORE', 'ATTESA', 'RIPROVA']) > 0, ok: ok === stati.length };
}

async function ordReport() {
    if (!ordCaricati) return;
    await ordEasyCaricaStati();   // stato EASY aggiornato al momento della stampa
    const lista = ordFiltraOrdini().slice().sort((a, b) => (a.anno - b.anno) || (a.numero - b.numero));
    if (!lista.length) {
        await showCustomAlert('Niente da stampare: nessun ordine con questi filtri.', 'Report ordini', '&#9888;&#65039;');
        return;
    }
    const validi = lista.filter(o => !o.annullato_at);
    let consegnati = 0, collegati = 0, daCollegare = 0, carichiOk = 0, daSistemare = 0;
    const righe = lista.map(o => {
        const st = ordStato(o);
        const cli = ordRepClienteEasy(o);
        const car = ordRepCarichi(o);
        if (!o.annullato_at) {
            if (st === 'CONSEGNATO') consegnati++;
            if (cli.ok && !cli.prove) collegati++;
            if (!cli.ok) daCollegare++;
            if (car.ok) carichiOk++;
            if (car.daSistemare) daSistemare++;
        }
        const consegna = o.annullato_at ? ordRepColore('ANNULLATO', 'grigio', true)
            : st === 'CONSEGNATO' ? ordRepColore('&#10004; CONSEGNATO', 'ok', true) + (o.consegnato_at ? '<br>il ' + ordDataIt(ordDataLocaleISO(o.consegnato_at)) : '')
            : ordRepColore('NON CONSEGNATO', 'attesa', true) + '<br>' + macEsc((ORD_STATI[st] || {}).etichetta || st);
        return [
            '<strong>' + ordNumero(o) + '</strong>',
            ordDataIt(o.data),
            '<strong>' + macEsc(o.cliente) + '</strong>' + (o.telefono ? '<br><small>' + macEsc(o.telefono) + '</small>' : '') + '<br>' + cli.testo,
            ordRepArticoli(o),
            consegna,
            car.testo
        ];
    });
    const selAnno = document.getElementById('ord-f-anno');
    const selStato = document.getElementById('ord-f-stato');
    const ricerca = (document.getElementById('ord-search').value || '').trim();
    const filtri = [selAnno && selAnno.value !== 'TUTTI' ? 'anno ' + selAnno.value : 'tutti gli anni'];
    if (selStato && selStato.value) filtri.push('stato: ' + macEsc(selStato.options[selStato.selectedIndex].text));
    if (ricerca) filtri.push('ricerca &quot;' + macEsc(ricerca) + '&quot;');
    const doc = {
        titolo: 'Report ordini clienti',
        sottotitolo: filtri.join(' &middot; ') + ' &middot; stampato il ' + rptOggiTesto(),
        kpi: [
            { e: 'Ordini', v: validi.length + (lista.length > validi.length ? ' <small>(+' + (lista.length - validi.length) + ' annullati)</small>' : '') },
            { e: 'Consegnati', v: consegnati + ' / ' + validi.length },
            { e: 'Clienti collegati a EASY', v: collegati },
            { e: 'Clienti da collegare', v: daCollegare },
            { e: 'Carichi EASY tutti OK', v: carichiOk },
            { e: 'Carichi EASY da sistemare', v: daSistemare }
        ],
        nota: (ordEasyCarichi ? '' : 'Stato dei carichi EASY non disponibile (tabella easy_coda non leggibile). ') +
            'Per ogni macchina: matricola, stato in magazzino e carico verso EASY. "Parte al carico" = macchina non ancora arrivata: la richiesta a EASY nasce quando si carica.',
        sezioni: [{
            titolo: 'Ordini',
            colonne: [{ t: 'N.', w: '7%' }, { t: 'Data', w: '8%' }, { t: 'Cliente', w: '22%' }, { t: 'Acquistato e matricole' }, { t: 'Consegna', w: '12%' }, { t: 'Carico EASY', w: '13%' }],
            righe: righe
        }]
    };
    pdfApriInScheda(() => rptCreaPdfBlob(doc), rptNomeFile(['REPORT ORDINI CLIENTI', selAnno && selAnno.value !== 'TUTTI' ? selAnno.value : '', ordDataLocaleISO(new Date().toISOString())]));
}

// ---------- Stato verso EASY delle macchine vendute (v8.10.7) ----------
// Legge da easy_coda le richieste "per il cliente" (tipo CARICO) e le mostra nel dettaglio dell'ordine.
// Se la tabella non c'e' (script non eseguiti) l'app funziona lo stesso: semplicemente non mostra nulla.
const ORD_EASY_MAX_TENTATIVI = 10;   // come MAX_TENTATIVI_EASY in supabase/server-ponte.ts

async function ordEasyCaricaStati() {
    try {
        const mappa = new Map();
        let da = 0;
        while (true) {
            const { data, error } = await supabaseClient.from('easy_coda')
                .select('id,pezzo_id,stato,errore,tentativi,easy_id,inviata_at')
                .eq('tipo', 'CARICO').eq('per_cliente', true).neq('stato', 'ANNULLATA')
                .order('id', { ascending: true }).range(da, da + 999);
            if (error) throw error;
            (data || []).forEach(r => { if (r.pezzo_id) mappa.set(Number(r.pezzo_id), r); });
            if (!data || data.length < 1000) break;
            da += 1000;
        }
        ordEasyCarichi = mappa;
    } catch (e) {
        ordEasyCarichi = null;
        console.warn('Stato EASY delle macchine non disponibile:', e.message || e);
    }
}

// Stato EASY di una macchina dell'ordine. null = niente da mostrare (macchina non ancora arrivata: parte al carico)
function ordEasyStatoPezzo(p) {
    if (!ordEasyCarichi || !p) return null;
    const r = ordEasyCarichi.get(Number(p.id));
    if (!r) {
        if (p.stato !== 'IN_CASA' && p.stato !== 'CONSEGNATA') return null;
        return { cod: 'NON_MANDATA', breve: 'EASY: non mandata', motivo: 'Non ancora mandata a EASY: usa il pulsante "Manda il carico a EASY".' };
    }
    if (r.stato === 'INVIATA' || r.stato === 'CREATO') {
        return { cod: 'INVIATA', breve: 'EASY &#10003;', richiesta: r,
            motivo: 'Ricevuta da EASY' + (r.easy_id ? ' (coda EASY n. ' + r.easy_id + ')' : '') + (r.inviata_at ? ' il ' + ordDataIt(ordDataLocaleISO(r.inviata_at)) : '') + '.' };
    }
    if (r.stato === 'ERRORE') {
        return { cod: 'ERRORE', breve: 'EASY: errore', richiesta: r,
            motivo: 'Rifiutata da EASY dopo ' + r.tentativi + ' tentativi: ' + (r.errore || 'errore sconosciuto') + '. Usa "Riprova invio a EASY".' };
    }
    // IN_ATTESA
    if (r.errore && /^in attesa/i.test(r.errore)) {
        let m = r.errore.charAt(0).toUpperCase() + r.errore.slice(1) + '.';
        if (/cliente/i.test(r.errore)) m += ' Per sbloccarla: "Modifica dati cliente" e scegli il cliente dalla ricerca EASY (poi parte da sola).';
        return { cod: 'ATTESA', breve: 'EASY: in attesa', motivo: m, richiesta: r };
    }
    if (r.tentativi > 0) {
        return { cod: 'RIPROVA', breve: 'EASY: sto riprovando', richiesta: r,
            motivo: 'Tentativo ' + r.tentativi + ' di ' + ORD_EASY_MAX_TENTATIVI + ' non riuscito' + (r.errore ? ': ' + r.errore : '') + '. Il server riprova ogni minuto.' };
    }
    return { cod: 'IN_CODA', breve: 'EASY: in partenza', motivo: 'Il server la manda a EASY entro un minuto.', richiesta: r };
}

// Ordine con almeno una macchina arrivata non ancora ricevuta da EASY (non mandata, in attesa, errore, riprova)
function ordEasyDaSistemare(o) {
    if (!ordEasyCarichi || o.annullato_at) return false;
    return ordPezziOrdine(o).some(p => {
        const s = ordEasyStatoPezzo(p);
        return s && ['NON_MANDATA', 'ATTESA', 'ERRORE', 'RIPROVA'].indexOf(s.cod) !== -1;
    });
}

// Riquadro nel dettaglio: riepilogo e motivo per ogni macchina non ancora ricevuta
function ordEasyBoxHtml(o) {
    if (!ordEasyCarichi) return '';
    const stati = ordPezziOrdine(o).map(p => ({ p: p, s: ordEasyStatoPezzo(p) })).filter(x => x.s);
    if (!stati.length) return '';
    const conta = c => stati.filter(x => x.s.cod === c).length;
    const ricevute = conta('INVIATA');
    const tutteOk = ricevute === stati.length;
    const righe = stati.filter(x => x.s.cod !== 'INVIATA').map(x =>
        '<li><strong>' + macEsc(macNome(macArticolo(x.p.articolo_id))) + (x.p.matricola ? ' - MATR. ' + macEsc(x.p.matricola) : '') + '</strong>: ' +
        '<span class="ord-easy-tag ord-easy-' + x.s.cod.toLowerCase() + '">' + x.s.breve + '</span> ' + macEsc(x.s.motivo) + '</li>').join('');
    const classe = tutteOk ? 'ok' : (conta('ERRORE') ? 'errore' : 'attesa');
    return '<div class="ord-det-easy ' + classe + '">' +
        '<div class="ord-det-easy-titolo">&#128228; Vendita verso EASY: ' +
            (tutteOk ? (stati.length === 1 ? 'macchina ricevuta da EASY' : 'tutte le ' + stati.length + ' macchine ricevute da EASY')
                : ricevute + ' di ' + stati.length + (stati.length === 1 ? ' ricevuta' : ' ricevute')) + '</div>' +
        (righe ? '<ul>' + righe + '</ul>' : '') + '</div>';
}

// Rilegge gli stati e ridisegna il dettaglio (solo se e' ancora aperto e qualcosa e' cambiato)
async function ordEasyAggiornaDettaglio(id) {
    const o = ordOrdini.find(x => x.id === id);
    const firma = () => !o ? '' : (ordEasyCarichi ? '1' : '0') + ordPezziOrdine(o).map(p => { const s = ordEasyStatoPezzo(p); return s ? s.cod + s.motivo : '-'; }).join('|');
    const prima = firma();
    await ordEasyCaricaStati();
    const modal = document.getElementById('ord-dettaglio-modal');
    if (o && ordDettaglioId === id && modal && !modal.classList.contains('hidden') && firma() !== prima) ordApriDettaglio(id, true);
}

// Pulsante "Riprova invio a EASY": rimette in coda le richieste andate in ERRORE (10 tentativi falliti)
async function ordEasyRiprova(o) {
    const ids = ordPezziOrdine(o).map(p => ordEasyStatoPezzo(p)).filter(s => s && s.cod === 'ERRORE').map(s => s.richiesta.id);
    if (!ids.length) return;
    if (!window.confirm('Rimettere in coda ' + ids.length + (ids.length === 1 ? ' macchina rifiutata' : ' macchine rifiutate') + ' da EASY?' +
        '\n\nIl server riprova entro un minuto (fino a ' + ORD_EASY_MAX_TENTATIVI + ' volte). Se l\'errore dipende dai dati mandati (es. codice articolo) puo\' ripetersi.')) return;
    const { error } = await supabaseClient.from('easy_coda').update({ stato: 'IN_ATTESA', tentativi: 0, errore: null }).in('id', ids).eq('stato', 'ERRORE');
    if (error) {
        await showCustomAlert('Non riesco a rimettere in coda le richieste:<br>' + macEsc(error.message), 'Errore', '&#10060;');
        return;
    }
    await ordEasyAggiornaDettaglio(o.id);
    await showCustomAlert('Rimesse in coda: il server le manda a EASY entro un minuto.', 'Carico EASY', '&#10004;');
}

// v8.9.1: macchine gia' in casa (con matricola) prese da un ordine -> richiesta "per il cliente" a EASY.
// Quelle ancora da ordinare / in arrivo partono al carico. primaIds = macchine che l'ordine aveva gia' (modifica).
async function ordEasyMacchineVendute(ordineId, primaIds) {
    if (typeof macEasyAccoda !== 'function') return;
    const o = ordOrdini.find(x => x.id === ordineId);
    if (!o) return;
    const nuove = ordPezziOrdine(o).filter(p => (p.stato === 'IN_CASA' || p.stato === 'CONSEGNATA') && primaIds.indexOf(p.id) === -1);
    if (nuove.length) {
        await macEasyAccoda(nuove).catch(e => console.warn('EASY:', e.message));
        await ordEasyCaricaStati();   // v8.10.7
    }
}

// v8.9.0: ordini vecchi - manda a EASY il carico delle macchine gia' arrivate (una richiesta per macchina, niente doppioni)
// ---------- v9.6.8: CAMBIA MODELLO di una riga (es. arriva la nuova versione) ----------
// Solo righe con un articolo (non set) le cui macchine sono ancora DA ORDINARE o ORDINATE (non arrivate, nessuna bolla).
// Cambia la riga dell'ordine cliente (articolo, descrizione, codice: il prezzo al cliente resta) e le sue macchine
// (articolo): restano per lo stesso cliente e nello stesso ordine al fornitore, quindi quaderno, ordini al fornitore,
// bolle e magazziniere vedono subito il modello nuovo. Il netto d'acquisto torna quello del listino del modello nuovo
// (le macchine in sconto merce restano a 0). Nei movimenti resta scritto il cambio.
function ordPuoCambiareModello(o, r) {
    if (o.annullato_at || !r || !r.articolo_id || r.disponibilita === 'LIBERA' || macIsSet(r.articolo_id)) return false;
    const pz = ordPezziOrdine(o).filter(p => p.ordine_riga_id === r.id);
    return pz.length > 0 && pz.every(p => (p.stato === 'DA_ORDINARE' || p.stato === 'ORDINATA') && !p.bolla_id && !p.set_id);
}

function ordCambiaModelloApri(o, rigaId) {
    const r = ordRigheOrdine(o).find(x => x.id === rigaId);
    if (!r || !ordPuoCambiareModello(o, r)) {
        showCustomAlert('Questa riga non si pu&ograve; cambiare: le macchine sono gi&agrave; arrivate (o hanno una bolla), oppure &egrave; un set.<br><br>Per un set: Modifica, togli la riga e aggiungi quella giusta.', 'Cambia modello', '&#9888;&#65039;');
        return;
    }
    const vecchio = macArticolo(r.articolo_id);
    const m = bolModal('ord-cambia-modal', '&#128260; Cambia modello',
        '<p>Riga: <strong>' + (r.quantita > 1 ? r.quantita + ' &times; ' : '') + macEsc(r.descrizione || (vecchio ? macNome(vecchio) : '')) + '</strong></p>' +
        '<p class="mac-aiuto">Scegli il modello nuovo (es. la nuova versione). Le macchine restano per questo cliente e nello stesso ordine al fornitore; il prezzo al cliente non cambia.</p>' +
        '<div class="mac-picker"><input type="text" id="ord-cambia-cerca" placeholder="&#128269; Cerca il modello nuovo (marchio o modello)..." autocomplete="off">' +
        '<div id="ord-cambia-lista" class="mac-picker-lista hidden"></div></div>',
        '<button type="button" class="btn-secondary" id="ord-cambia-annulla">Annulla</button>');
    m.querySelector('#ord-cambia-annulla').addEventListener('click', () => m.remove());
    macPickerImposta('ord-cambia-cerca', 'ord-cambia-lista', a => a.attivo && !macIsSet(a.id) && a.id !== r.articolo_id, nuovo => ordCambiaModelloEsegui(o, r, nuovo));
    setTimeout(() => { const x = document.getElementById('ord-cambia-cerca'); if (x) x.focus(); }, 50);
}

async function ordCambiaModelloEsegui(o, r, nuovo) {
    const vecchio = macArticolo(r.articolo_id);
    const pz = ordPezziOrdine(o).filter(p => p.ordine_riga_id === r.id);
    const ord = pz.filter(p => p.stato === 'ORDINATA');
    const of = [...new Set(ord.map(p => p.ordine_fornitore_id).filter(Boolean))];
    const msg = 'Ordine ' + ordNumero(o) + ': cambiare\n\n' + (vecchio ? macNome(vecchio) : r.descrizione) + '\n  ->  ' + macNome(nuovo) + '\n\n' +
        pz.length + (pz.length === 1 ? ' macchina' : ' macchine') + ' (' + (ord.length ? ord.length + ' gia\' ordinate al fornitore' : 'da ordinare') + ').\n' +
        (ord.length ? 'Restano nello stesso ordine al fornitore (' + of.length + '): avvisa il fornitore del modello nuovo. ' : '') +
        'Il netto d\'acquisto diventa quello del listino del modello nuovo' + (nuovo.netto_1 !== null && nuovo.netto_1 !== undefined ? ' (' + String(nuovo.netto_1).replace('.', ',') + ')' : '') +
        ': controllalo nell\'ordine al fornitore.\nIl prezzo al cliente NON cambia (se serve: Modifica).';
    if (!window.confirm(msg)) return;
    const adesso = new Date().toISOString();
    const utente = macUtente();
    try {
        const { error: e1 } = await supabaseClient.from('macchine_ordini_righe')
            .update({ articolo_id: nuovo.id, descrizione: ordDescrizioneArticolo(nuovo), codice: nuovo.modello || null }).eq('id', r.id);
        if (e1) throw e1;
        const normali = pz.filter(p => !p.sconto_merce).map(p => p.id);
        const sconto = pz.filter(p => p.sconto_merce).map(p => p.id);
        if (normali.length) {
            const agg = { articolo_id: nuovo.id, netto_ordine: null, updated_at: adesso, updated_by: utente };
            if (pz.some(p => Object.prototype.hasOwnProperty.call(p, 'netto_nota'))) agg.netto_nota = null;
            const { error } = await supabaseClient.from('macchine_pezzi').update(agg).in('id', normali);
            if (error) throw error;
        }
        if (sconto.length) {
            const { error } = await supabaseClient.from('macchine_pezzi').update({ articolo_id: nuovo.id, updated_at: adesso, updated_by: utente }).in('id', sconto);
            if (error) throw error;
        }
        await macRegistra(pz.map(p => ({ pezzo_id: p.id, articolo_id: nuovo.id, tipo: 'MODIFICA', stato_prima: p.stato, stato_dopo: p.stato,
            cliente: p.cliente, matricola: null, netto: null,
            dettaglio: 'ORDINE ' + ordNumero(o) + ' - MODELLO CAMBIATO: ' + (vecchio ? macNome(vecchio) : '-') + ' -> ' + macNome(nuovo) })));
    } catch (err) {
        await showCustomAlert('Modello non cambiato:<br>' + macEsc(err.message || err), 'Errore', '&#10060;');
        return;
    }
    const m = document.getElementById('ord-cambia-modal');
    if (m) m.remove();
    await ordRicarica();
    ordApriDettaglio(o.id);
    await showCustomAlert('Modello cambiato in <strong>' + macEsc(macNome(nuovo)) + '</strong>.' +
        (of.length ? '<br><br>Le macchine restano nell&#39;ordine al fornitore: <strong>avvisa il fornitore</strong> e controlla il netto (Ordini Fornitore &rarr; modifica).' : ''), 'Cambia modello', '&#10004;');
}

async function ordMandaCaricoEasy(o) {
    const pezzi = ordPezziOrdine(o).filter(p => p.stato === 'IN_CASA' || p.stato === 'CONSEGNATA');
    if (!pezzi.length) return;
    const { data: gia, error: e1 } = await supabaseClient.from('easy_coda').select('pezzo_id,stato')
        .eq('tipo', 'CARICO').eq('per_cliente', true).neq('stato', 'ANNULLATA').in('pezzo_id', pezzi.map(p => p.id));
    if (e1) {
        await showCustomAlert('Non riesco a leggere le richieste EASY:<br>' + macEsc(e1.message) +
            '<br><br>Esegui su Supabase gli script <strong>easy-coda.sql</strong> e <strong>easy-carico.sql</strong>.', 'Errore', '&#10060;');
        return;
    }
    const fatte = new Set((gia || []).map(x => x.pezzo_id));
    const da = pezzi.filter(p => !fatte.has(p.id));
    if (!da.length) {
        // v9.4.1: gia' mandate ma in EASY non arrivate -> si possono RIMANDARE (stessa richiesta rimessa in coda)
        const rimandabili = (gia || []).filter(x => ['INVIATA', 'CREATO', 'ERRORE'].indexOf(x.stato) !== -1).map(x => x.pezzo_id);
        const inCoda = (gia || []).filter(x => x.stato === 'IN_ATTESA').length;
        if (!rimandabili.length) {
            await showCustomAlert('Le macchine di questo ordine sono gi&agrave; in coda verso EASY' + (inCoda ? ' (' + inCoda + ' in attesa)' : '') +
                ': il server le manda appena possibile (le macchine vendute partono quando sono <strong>consegnate</strong>; con <strong>fattura</strong> appena sono in casa).', 'Carico EASY', '&#8505;&#65039;');
            return;
        }
        if (!window.confirm('Le macchine di questo ordine sono gia\' state mandate a EASY.\n\n' +
            'Se in EASY non sono arrivate, RIMANDARE ' + rimandabili.length + (rimandabili.length === 1 ? ' macchina' : ' macchine') + '?\n' +
            '(Attenzione: se EASY le aveva gia\' ricevute, potrebbero risultare doppie.)')) return;
        const { error: e2 } = await supabaseClient.from('easy_coda').update({ stato: 'IN_ATTESA', tentativi: 0, errore: null })
            .eq('tipo', 'CARICO').eq('per_cliente', true).in('pezzo_id', rimandabili).in('stato', ['INVIATA', 'CREATO', 'ERRORE']);
        if (e2) {
            await showCustomAlert('Non riesco a rimettere in coda le richieste:<br>' + macEsc(e2.message), 'Errore', '&#10060;');
            return;
        }
        await ordEasyAggiornaDettaglio(o.id);
        await showCustomAlert('Rimesse in coda: il server le rimanda a EASY entro un minuto' +
            (pezzi.some(p => rimandabili.indexOf(p.id) !== -1 && p.stato !== 'CONSEGNATA') ? (o.documento === 'FATTURA' ? '' : ' (quelle non ancora consegnate partono alla consegna)') : '') + '.', 'Carico EASY', '&#10004;');
        return;
    }
    const senzaMatr = da.filter(p => !p.matricola).length;
    if (!window.confirm('Mandare a EASY il carico di ' + da.length + (da.length === 1 ? ' macchina' : ' macchine') + ' dell\'ordine N. ' + ordNumero(o) + '?' +
        (fatte.size ? '\n\n' + fatte.size + ' gia\' mandate prima: non vengono ripetute.' : '') +
        (senzaMatr ? '\n\nAttenzione: ' + senzaMatr + ' senza matricola.' : '') +
        (o.easy_anagrafica_id ? '' : '\n\nIl cliente dell\'ordine non e\' ancora collegato a EASY: le richieste partono appena lo e\'.'))) return;
    const messe = await macEasyAccoda(da);
    await ordEasyAggiornaDettaglio(o.id);   // v8.10.7: il dettaglio mostra subito le nuove richieste
    await showCustomAlert(messe
        ? messe + (messe === 1 ? ' richiesta salvata' : ' richieste salvate') + ': il server le manda a EASY entro un minuto.'
        : 'Nessuna richiesta salvata: controlla di aver eseguito su Supabase lo script <strong>easy-carico.sql</strong>.', 'Carico EASY', messe ? '&#10004;' : '&#9888;&#65039;');
}

function ordChiudiDettaglio() {
    document.getElementById('ord-dettaglio-modal').classList.add('hidden');
    ordDettaglioId = null;
}

// v9.6.0: "il cliente ritira lo stesso": le macchine gia' arrivate vanno nell'elenco Da preparare del magazziniere
async function ordPreparaParziale(o, si) {
    const msg = si
        ? 'Far preparare al magazziniere le macchine gia\' arrivate dell\'ordine N. ' + ordNumero(o) + '?\n\nIl cliente ritira anche se l\'ordine non e\' completo.'
        : 'Il magazziniere aspetta che arrivi tutto l\'ordine N. ' + ordNumero(o) + ' prima di prepararlo?';
    if (!window.confirm(msg)) return;
    const { error } = await supabaseClient.from('macchine_ordini')
        .update({ prepara_parziale: si, prepara_parziale_by: si ? macUtente() : null, updated_at: new Date().toISOString() })
        .eq('id', o.id);
    if (error) {
        await showCustomAlert('Non salvato:<br>' + macEsc(error.message) + '<br><br>Esegui su Supabase lo script <strong>supabase/magazziniere-setup.sql</strong>.', 'Errore', '&#10060;');
        return;
    }
    o.prepara_parziale = si;
    o.prepara_parziale_by = si ? macUtente() : null;
    ordApriDettaglio(o.id);
    if (typeof magContaAvvisi === 'function') magContaAvvisi();
}

async function ordAzione(azione, el) {
    const o = ordOrdini.find(x => x.id === ordDettaglioId);
    if (!o) return;
    if (azione === 'cambia-modello') return ordCambiaModelloApri(o, Number(el && el.dataset.riga));   // v9.6.8
    if (azione === 'stampa') return ordStampa(o);
    if (azione === 'modifica') return ordApriModifica(o.id);
    if (azione === 'drive') return ordSalvaSuDrive(o.id);
    if (azione === 'elimina') return ordElimina(o);
    if (azione === 'pagato') return ordSegnaPagato(o);
    if (azione === 'correggi') return ordApriCorreggiStato(o);
    if (azione === 'easy') return ordMandaCaricoEasy(o);
    if (azione === 'easy-riprova') return ordEasyRiprova(o);   // v8.10.7
    if (azione === 'parziale-si' || azione === 'parziale-no') return ordPreparaParziale(o, azione === 'parziale-si');   // v9.6.0

    const pezzi = ordPezziOrdine(o);
    const adesso = new Date().toISOString();
    const utente = macUtente();
    const numeroTesto = 'ORDINE ' + ordNumero(o);
    const log = [];
    try {
        if (azione === 'consegna') {
            const inCasa = pezzi.filter(p => p.stato === 'IN_CASA');
            const nonPronte = pezzi.filter(p => p.stato === 'DA_ORDINARE' || p.stato === 'ORDINATA').length;
            let msg = inCasa.length
                ? 'Segnare ' + inCasa.length + ' macchin' + (inCasa.length === 1 ? 'a' : 'e') + ' come CONSEGNATE al cliente?'
                : 'Segnare l\'ordine come CONSEGNATO?';
            if (nonPronte) msg += '\n\nAttenzione: ' + nonPronte + ' macchine non sono ancora arrivate e restano in attesa.';
            let testo = macEsc(msg).replace(/\n/g, '<br>');
            // dic 2026: consegna parziale. Con piu' macchine in casa si sceglie quali consegnare adesso:
            // quelle non spuntate restano in casa per il cliente e si consegnano dopo con lo stesso pulsante.
            if (inCasa.length > 1) {
                testo = (nonPronte ? macEsc('Attenzione: ' + nonPronte + ' macchine non sono ancora arrivate e restano in attesa.') + '<br><br>' : '') +
                    '<strong>Quali consegni adesso?</strong> <small>(quelle non spuntate restano in casa per il cliente)</small>' +
                    '<div class="ord-cons-scelta">' + inCasa.map(p => {
                        const art = macArticolo(p.articolo_id);
                        const riga = ordRigheOrdine(o).find(r => r.id === p.ordine_riga_id);
                        const delSet = riga && riga.articolo_id && riga.articolo_id !== p.articolo_id ? ' <small>(' + macEsc(riga.descrizione) + ')</small>' : '';
                        return '<label class="ord-cons-pezzo"><input type="checkbox" data-cons-pezzo="' + p.id + '" checked> ' +
                            macEsc(art ? macNome(art) : 'Macchina') + delSet + (p.matricola ? ' <small>matr. ' + macEsc(p.matricola) + '</small>' : '') + '</label>';
                    }).join('') + '</div>';
            }
            const dataScelta = await ordChiediDataConsegna(testo);
            if (!dataScelta) return;
            let lista = inCasa;
            if (inCasa.length > 1) {
                const scelti = Array.from(document.querySelectorAll('#ord-consegna-testo input[data-cons-pezzo]:checked')).map(x => Number(x.dataset.consPezzo));
                lista = inCasa.filter(p => scelti.indexOf(p.id) !== -1);
                if (!lista.length) { await showCustomAlert('Non hai spuntato nessuna macchina: non &egrave; stato consegnato niente.', 'Consegna', '&#9888;&#65039;'); return; }
            }
            const tutteLeInCasa = lista.length === inCasa.length;
            const quando = ordTimestampConsegna(dataScelta);
            for (const p of lista) {
                const { error } = await supabaseClient.from('macchine_pezzi').update({ stato: 'CONSEGNATA', data_consegna: quando, updated_at: adesso, updated_by: utente }).eq('id', p.id);
                if (error) throw error;
                log.push({ pezzo_id: p.id, articolo_id: p.articolo_id, tipo: 'ORDINE', stato_prima: 'IN_CASA', stato_dopo: 'CONSEGNATA',
                    cliente: p.cliente, matricola: p.matricola, netto: p.netto_carico, dettaglio: numeroTesto + ' - CONSEGNATA (' + ordDataIt(dataScelta) + ')' });
            }
            if (!nonPronte && tutteLeInCasa) {
                const { error } = await supabaseClient.from('macchine_ordini').update({ consegnato_at: quando, updated_at: adesso, updated_by: utente }).eq('id', o.id);
                if (error) throw error;
            }
        } else if (azione === 'annulla') {
            const consegnate = pezzi.filter(p => p.stato === 'CONSEGNATA').length;
            if (!window.confirm('Annullare l\'ordine N. ' + ordNumero(o) + ' di ' + o.cliente + '?\n\n' +
                '- Le macchine in casa tornano DISPONIBILI\n' +
                '- Le righe DA ORDINARE vengono tolte dal quaderno\n' +
                '- Le macchine gia\' ORDINATE al fornitore restano ordinate, senza cliente (arriveranno come disponibili)' +
                (consegnate ? '\n- ' + consegnate + ' macchine gia\' consegnate restano come sono' : '') +
                '\n\nIl numero d\'ordine resta usato (l\'ordine si vede come annullato).')) return;
            for (const p of pezzi) {
                if (p.stato === 'CONSEGNATA') continue;
                if (p.stato === 'DA_ORDINARE') {
                    const { error } = await supabaseClient.from('macchine_pezzi').delete().eq('id', p.id);
                    if (error) throw error;
                    log.push({ pezzo_id: p.id, articolo_id: p.articolo_id, tipo: 'ORDINE', stato_prima: 'DA_ORDINARE', stato_dopo: null,
                        cliente: p.cliente, matricola: null, netto: null, dettaglio: numeroTesto + ' ANNULLATO - RIGA TOLTA' });
                } else {
                    const { error } = await supabaseClient.from('macchine_pezzi').update({
                        cliente: null, ordine_id: null, ordine_riga_id: null, set_id: null, updated_at: adesso, updated_by: utente
                    }).eq('id', p.id);
                    if (error) throw error;
                    log.push({ pezzo_id: p.id, articolo_id: p.articolo_id, tipo: 'ORDINE', stato_prima: p.stato, stato_dopo: p.stato,
                        cliente: null, matricola: p.matricola, netto: p.netto_carico,
                        dettaglio: numeroTesto + ' ANNULLATO - ' + (p.stato === 'IN_CASA' ? 'TORNA DISPONIBILE' : 'RESTA ORDINATA SENZA CLIENTE') + ' (ERA DI ' + (p.cliente || '-') + ')' });
                }
            }
            // v8.14.0: consumabili scaricati per l'ordine -> tornano in magazzino
            for (const rg of ordRigheOrdine(o)) await ordConsRendi(rg, numeroTesto + ' ANNULLATO (RESO)');
            const { error } = await supabaseClient.from('macchine_ordini').update({ annullato_at: adesso, updated_at: adesso, updated_by: utente }).eq('id', o.id);
            if (error) throw error;
        }
    } catch (error) {
        console.error('Errore azione ordine:', error);
        await macRegistra(log);
        await ordRicarica();
        ordApriDettaglio(o.id);
        await showCustomAlert('Errore:<br>' + macEsc(error.message), 'Errore', '&#10060;');
        return;
    }
    await macRegistra(log);
    await ordRicarica();
    ordApriDettaglio(o.id);
    // Annullato: il PDF su Drive viene rifatto con la scritta ANNULLATO
    if (azione === 'annulla' && o.drive_file_id) ordSalvaSuDrive(o.id);
    if (azione === 'consegna') ordSalvaSuDrive(o.id);   // PDF con la data di consegna
    // Annullato: la richiesta di montaggio non ancora organizzata viene tolta (se gia' organizzata diventa NO)
    if (azione === 'annulla' && typeof rrSincronizzaOrdine === 'function') rrSincronizzaOrdine(o.id);
}

// ========================================
// CORREGGI LO STATO (admin e operatori): es. "consegnato" premuto per sbaglio
// ----------------------------------------
// Per ogni macchina dell'ordine si sceglie lo stato giusto, solo tra i passaggi possibili:
//   Da ordinare <-> Ordinata      (ordinata = ordine al fornitore di oggi con le proprie iniziali)
//   In casa     <-> Consegnata
// Una macchina in casa non puo' tornare "da ordinare" (c'e' fisicamente): per quello c'e'
// Inventario Macchine > Correzioni (solo admin).
// ========================================
const ORD_CORREGGI_SCELTE = {
    DA_ORDINARE: ['DA_ORDINARE', 'ORDINATA'],
    ORDINATA:    ['ORDINATA', 'DA_ORDINARE'],
    IN_CASA:     ['IN_CASA', 'CONSEGNATA'],
    CONSEGNATA:  ['CONSEGNATA', 'IN_CASA']
};
let ordCorreggiId = null;

function ordApriCorreggiStato(o) {
    const pezzi = ordPezziOrdine(o).sort((x, y) => x.id - y.id);
    const righe = ordRigheOrdine(o);
    ordCorreggiId = o.id;
    let html = '';
    if (pezzi.length === 0) {
        html = '<div class="ord-corr-riga"><div class="ord-corr-nome">Ordine con sole righe libere</div>' +
            '<select id="ord-corr-consegnato">' +
                '<option value="NO"' + (o.consegnato_at ? '' : ' selected') + '>Non ancora consegnato</option>' +
                '<option value="SI"' + (o.consegnato_at ? ' selected' : '') + '>Consegnato</option>' +
            '</select></div>';
    } else {
        html = pezzi.map(p => {
            const riga = righe.find(r => r.id === p.ordine_riga_id);
            const scelte = ORD_CORREGGI_SCELTE[p.stato] || [p.stato];
            const of = p.stato === 'ORDINATA' ? macOfTesto(p) : '';
            return '<div class="ord-corr-riga">' +
                '<div class="ord-corr-nome"><span class="mac-quadro mac-quadro-mini ' + MAC_STATI[p.stato].classe + '">' + (p.stato === 'CONSEGNATA' ? '&#10005;' : '') + '</span>' +
                    '<strong>' + macEsc(macNome(macArticolo(p.articolo_id))) + '</strong>' +
                    (p.matricola ? ' <small>matr. ' + macEsc(p.matricola) + '</small>' : '') +
                    (riga && riga.quantita > 1 ? ' <small>(riga ' + riga.posizione + ')</small>' : '') +
                    (of ? '<br><small>' + macEsc(of) + '</small>' : '') +
                '</div>' +
                '<select data-corr-pezzo="' + p.id + '">' + scelte.map(st =>
                    '<option value="' + st + '"' + (st === p.stato ? ' selected' : '') + '>' + MAC_STATI[st].etichetta + (st === p.stato ? ' (adesso)' : '') + '</option>'
                ).join('') + '</select>' +
            '</div>';
        }).join('');
    }
    document.getElementById('ord-corr-titolo').innerHTML = '&#128260; Correggi lo stato - Ordine N. ' + ordNumero(o);
    document.getElementById('ord-corr-corpo').innerHTML = html;
    // Spunta "resta ordinata al fornitore": solo se c'e' una ordinata con l'ordine al fornitore registrato
    document.getElementById('ord-corr-tieni').checked = true;
    document.getElementById('ord-corr-tieni-box').classList.toggle('hidden', !pezzi.some(p => p.stato === 'ORDINATA' && p.ordine_fornitore_id));
    ordChiudiDettaglio();
    document.getElementById('ord-corr-modal').classList.remove('hidden');
}

function ordChiudiCorreggiStato(riapri) {
    document.getElementById('ord-corr-modal').classList.add('hidden');
    const id = ordCorreggiId;
    ordCorreggiId = null;
    if (riapri && id) ordApriDettaglio(id);
}

async function ordSalvaCorreggiStato() {
    const o = ordOrdini.find(x => x.id === ordCorreggiId);
    if (!o) return ordChiudiCorreggiStato(false);
    const pezzi = ordPezziOrdine(o);
    const adesso = new Date().toISOString();
    const utente = macUtente();
    const numeroTesto = 'ORDINE ' + ordNumero(o);
    const btn = document.getElementById('ord-corr-salva');
    btn.disabled = true;
    const log = [];
    try {
        if (pezzi.length === 0) {
            const sel = document.getElementById('ord-corr-consegnato');
            const consegnato = sel && sel.value === 'SI';
            if (consegnato !== !!o.consegnato_at) {
                const { error } = await supabaseClient.from('macchine_ordini')
                    .update({ consegnato_at: consegnato ? adesso : null, updated_at: adesso, updated_by: utente }).eq('id', o.id);
                if (error) throw error;
            }
        } else {
            const cambi = [];
            document.querySelectorAll('#ord-corr-corpo [data-corr-pezzo]').forEach(sel => {
                const p = pezzi.find(x => x.id === parseInt(sel.dataset.corrPezzo, 10));
                if (p && sel.value !== p.stato) cambi.push({ p: p, nuovo: sel.value });
            });
            if (cambi.length === 0) { btn.disabled = false; return ordChiudiCorreggiStato(true); }
            // Da ordinare -> Ordinata: ordine al fornitore di oggi (con le proprie iniziali)
            const daOrdinare = cambi.filter(c => c.nuovo === 'ORDINATA').map(c => c.p);
            if (daOrdinare.length) {
                if (macOfPronto) {
                    await macSegnaOrdinate(daOrdinare, { data: ordOggiISO(), operatore: macIniziali(), dettaglio: numeroTesto + ' - CORREZIONE STATO' });
                } else {
                    for (const p of daOrdinare) {
                        const { error } = await supabaseClient.from('macchine_pezzi').update({ stato: 'ORDINATA', updated_at: adesso, updated_by: utente }).eq('id', p.id);
                        if (error) throw error;
                        log.push({ pezzo_id: p.id, articolo_id: p.articolo_id, tipo: 'ORDINE', stato_prima: 'DA_ORDINARE', stato_dopo: 'ORDINATA',
                            cliente: p.cliente, matricola: p.matricola, netto: p.netto_carico, dettaglio: numeroTesto + ' - CORREZIONE STATO' });
                    }
                }
            }
            // Ordinata -> Da ordinare
            const tornano = cambi.filter(c => c.nuovo === 'DA_ORDINARE').map(c => c.p);
            if (tornano.length) await macRiportaDaOrdinare(tornano, numeroTesto + ' - CORREZIONE STATO', document.getElementById('ord-corr-tieni').checked);
            // In casa <-> Consegnata
            for (const c of cambi.filter(x => x.nuovo === 'CONSEGNATA' || x.nuovo === 'IN_CASA')) {
                const p = c.p;
                const agg = c.nuovo === 'CONSEGNATA'
                    ? { stato: 'CONSEGNATA', data_consegna: adesso, updated_at: adesso, updated_by: utente }
                    : { stato: 'IN_CASA', data_consegna: null, updated_at: adesso, updated_by: utente };
                const { error } = await supabaseClient.from('macchine_pezzi').update(agg).eq('id', p.id);
                if (error) throw error;
                log.push({ pezzo_id: p.id, articolo_id: p.articolo_id, tipo: 'ORDINE', stato_prima: p.stato, stato_dopo: c.nuovo,
                    cliente: p.cliente, matricola: p.matricola, netto: p.netto_carico,
                    dettaglio: numeroTesto + ' - CORREZIONE STATO: ' + macStatoTesto(p.stato) + ' \u2192 ' + macStatoTesto(c.nuovo) });
                Object.assign(p, agg);
            }
            // Ordine "consegnato" solo se tutte le macchine sono consegnate
            const tutteConsegnate = pezzi.every(p => p.stato === 'CONSEGNATA');
            if (tutteConsegnate !== !!o.consegnato_at) {
                const { error } = await supabaseClient.from('macchine_ordini')
                    .update({ consegnato_at: tutteConsegnate ? adesso : null, updated_at: adesso, updated_by: utente }).eq('id', o.id);
                if (error) throw error;
            }
        }
    } catch (error) {
        console.error('Errore correzione stato:', error);
        btn.disabled = false;
        await macRegistra(log);
        await ordRicarica();
        ordChiudiCorreggiStato(true);
        await showCustomAlert('Errore:<br>' + macEsc(error.message), 'Errore', '&#10060;');
        return;
    }
    await macRegistra(log);
    btn.disabled = false;
    await ordRicarica();
    ordChiudiCorreggiStato(true);
}

// Segna / toglie "Pagato" dal dettaglio (il PDF su Drive viene rifatto con il timbro)
async function ordSegnaPagato(o) {
    const nuovo = !o.pagato;
    const campi = { pagato: nuovo, updated_at: new Date().toISOString(), updated_by: macUtente() };
    if (nuovo) {
        // v7.11.4: data del saldo (oggi proposto; se ha fatto un bonifico puo' essere un altro giorno)
        const residuo = Math.round((Number(o.totale) - Number(o.acconto || 0)) * 100) / 100;
        const data = await ordChiediDataConsegna('Ordine N. ' + ordNumero(o) + ' di <strong>' + macEsc(o.cliente || '') + '</strong>: ' +
            (Number(o.acconto) > 0 ? 'saldo di <strong>' + macEuro(residuo) + '</strong>' : 'totale <strong>' + macEuro(o.totale) + '</strong>') +
            '.<br>Sul PDF comparir&agrave; il timbro PAGATO.', {
                titolo: '&#128182; Segna come pagato', etichetta: 'Data del saldo', ok: '&#10004; Segna pagato',
                aiuto: 'Il giorno in cui il cliente ha pagato (o in cui &egrave; arrivato il bonifico).',
                errore: 'La data del saldo non pu&ograve; essere nel futuro'
            });
        if (!data) return;
        campi.saldo_data = data;
        campi.saldo_operatore = macUtente();   // v8.3.0: chi ha ricevuto il saldo
    } else {
        if (!window.confirm('Togliere "Pagato" dall\'ordine N. ' + ordNumero(o) + '?')) return;
        if (o.saldo_data) campi.saldo_data = null;
        if (o.saldo_operatore) campi.saldo_operatore = null;
    }
    const { error } = await supabaseClient.from('macchine_ordini').update(campi).eq('id', o.id);
    if (error) {
        console.error('Errore pagato:', error);
        await showCustomAlert('Non salvato:<br>' + macEsc(error.message) + '<br><br>Hai eseguito gli script <strong>ordini-pagamento.sql</strong>, <strong>ordini-acconti.sql</strong> e <strong>ordini-incasso.sql</strong> su Supabase?', 'Errore', '&#10060;');
        return;
    }
    await ordRicarica();
    ordApriDettaglio(o.id);
    ordSalvaSuDrive(o.id);
}

// Elimina l'ordine (solo admin): libera le macchine (come l'annullo), PDF di Drive nel cestino
// e cancella i movimenti di quell'ordine: non resta traccia
async function ordElimina(o) {
    if (!ordPuoEliminare()) return;
    const pezzi = ordPezziOrdine(o);
    const consegnate = pezzi.filter(p => p.stato === 'CONSEGNATA').length;
    const ultimo = !ordOrdini.some(x => x.anno === o.anno && x.numero > o.numero);
    if (!window.confirm('ELIMINARE definitivamente l\'ordine N. ' + ordNumero(o) + ' di ' + o.cliente + '?\n\n' +
        '- Le macchine in casa tornano DISPONIBILI\n' +
        '- Le righe DA ORDINARE vengono tolte dal quaderno\n' +
        '- Le macchine gia\' ORDINATE al fornitore restano ordinate, senza cliente\n' +
        (consegnate ? '- ' + consegnate + ' macchine gia\' consegnate restano consegnate a ' + o.cliente + '\n' : '') +
        '- Il PDF archiviato va nel cestino\n' +
        '- Nel registro movimenti non resta traccia di questo ordine\n\n' +
        (ultimo ? 'Era l\'ultimo ordine del ' + o.anno + ': il numero ' + o.numero + ' verra\' riusato dal prossimo ordine.'
                : 'Attenzione: nella numerazione del ' + o.anno + ' restera\' un buco (manca il ' + o.numero + ').') +
        '\n\nL\'operazione non si puo\' annullare.')) return;

    const adesso = new Date().toISOString();
    const utente = macUtente();
    const numeroTesto = 'ORDINE ' + ordNumero(o);
    const log = [];
    try {
        for (const p of pezzi) {
            if (p.stato === 'DA_ORDINARE') {
                const { error } = await supabaseClient.from('macchine_pezzi').delete().eq('id', p.id);
                if (error) throw error;
                log.push({ pezzo_id: p.id, articolo_id: p.articolo_id, tipo: 'ORDINE', stato_prima: 'DA_ORDINARE', stato_dopo: null,
                    cliente: p.cliente, matricola: null, netto: null, dettaglio: numeroTesto + ' ELIMINATO - RIGA TOLTA' });
            } else {
                const agg = p.stato === 'CONSEGNATA'
                    ? { ordine_id: null, ordine_riga_id: null, updated_at: adesso, updated_by: utente }
                    : { cliente: null, ordine_id: null, ordine_riga_id: null, set_id: null, updated_at: adesso, updated_by: utente };
                const { error } = await supabaseClient.from('macchine_pezzi').update(agg).eq('id', p.id);
                if (error) throw error;
                log.push({ pezzo_id: p.id, articolo_id: p.articolo_id, tipo: 'ORDINE', stato_prima: p.stato, stato_dopo: p.stato,
                    cliente: agg.cliente === null ? null : p.cliente, matricola: p.matricola, netto: p.netto_carico,
                    dettaglio: numeroTesto + ' ELIMINATO' + (p.stato === 'CONSEGNATA' ? ' - RESTA CONSEGNATA' :
                        p.stato === 'IN_CASA' ? ' - TORNA DISPONIBILE' : ' - RESTA ORDINATA SENZA CLIENTE') + ' (ERA DI ' + (p.cliente || '-') + ')' });
            }
        }
        // v8.14.0: consumabili scaricati per l'ordine -> tornano in magazzino (ordine annullato: gia' fatto)
        if (!o.annullato_at) for (const rg of ordRigheOrdine(o)) await ordConsRendi(rg, numeroTesto + ' ELIMINATO (RESO)');
        const { error } = await supabaseClient.from('macchine_ordini').delete().eq('id', o.id);
        if (error) throw error;
    } catch (error) {
        console.error('Errore eliminazione ordine:', error);
        await macRegistra(log);
        await ordRicarica();
        await showCustomAlert('Errore durante l\'eliminazione:<br>' + macEsc(error.message), 'Errore', '&#10060;');
        return;
    }
    // Ordine eliminato: tolgo dal registro tutti i movimenti con il suo numero (non registro niente di nuovo)
    let notaMovimenti = '<br>Nel registro movimenti non resta traccia.';
    try {
        const { error } = await supabaseClient.rpc('ordine_elimina_tracce', { p_numero: ordNumero(o) });
        if (error) throw error;
        if (typeof macMovimentiCaricati !== 'undefined') macMovimentiCaricati = false;
    } catch (err) {
        console.error('Movimenti dell\'ordine non tolti:', err);
        notaMovimenti = '<br>&#9888;&#65039; I movimenti dell\'ordine sono rimasti nel registro (hai eseguito supabase/ordini-elimina-admin.sql?): ' +
            macEsc(err.message || String(err));
    }
    let notaDrive = '';
    if (o.drive_file_id) {
        try {
            await ordDriveChiama({ azione: 'cestina', fileId: o.drive_file_id });
            notaDrive = '<br>Il PDF archiviato &egrave; nel cestino.';
        } catch (err) {
            notaDrive = '<br>&#9888;&#65039; Il PDF archiviato non &egrave; stato messo nel cestino (' + (err.message || err) + ')';
        }
    }
    ordChiudiDettaglio();
    await ordRicarica();
    await showCustomAlert('Ordine N. ' + ordNumero(o) + ' eliminato.' + notaMovimenti + notaDrive, 'Eliminato', '&#10004;');
}

// ========================================
// STAMPA (come il modulo cartaceo) - dal browser si puo' "Salva come PDF"
// ========================================
// Righe dei totali del PDF: le caselle Disponibile / Da ordinare in UNA cella a sinistra (in basso),
// a destra Totale articoli / Sconto / TOTALE / Acconto / DA SALDARE (niente righe vuote a sinistra)
function ordTotaliPdfHtml(o, caselle) {
    const righe = [];
    if (Number(o.sconto) > 0) {
        righe.push({ cls: 'ordd-sconto', e: 'Totale articoli', v: repEuroPdf(Number(o.totale) + Number(o.sconto) - ordConsegnaEuro(o)) });
        righe.push({ cls: 'ordd-sconto', e: 'Sconto', v: '&minus; ' + repEuroPdf(o.sconto) });
        // v9.8.0: lo sconto e' solo sugli articoli, la consegna si aggiunge dopo
        if (ordConsegnaEuro(o) > 0) righe.push({ cls: 'ordd-sconto', e: 'Consegna a domicilio', v: repEuroPdf(ordConsegnaEuro(o)) });
    }
    righe.push({ cls: '', e: 'TOTALE', v: (o.totale !== null && o.totale !== undefined ? repEuroPdf(o.totale) : ''), tot: true });
    if (!o.pagato && Number(o.acconto) > 0) {
        // (chi ha ricevuto i soldi NON va sul PDF del cliente: si vede solo nell'app)
        ordAccontiOrdine(o).forEach(a => righe.push({ cls: 'ordd-acconto', e: ordEtichettaAcconto(a), m: a.metodo, v: '&minus; ' + repEuroPdf(a.importo) }));
        righe.push({ cls: 'ordd-saldo', e: 'DA SALDARE', m: o.metodo_saldo, v: repEuroPdf(Math.round((Number(o.totale) - Number(o.acconto)) * 100) / 100) });
    }
    return righe.map((r, i) => '<tr' + (r.cls ? ' class="' + r.cls + '"' : '') + '>' +
        (i === 0 ? '<td colspan="3" rowspan="' + righe.length + '" class="ordd-caselle ordd-caselle-blocco">' + caselle + '</td>' : '') +
        '<td class="ordd-tot-etich">' + r.e + (r.m ? '<span class="ordd-tot-metodo">' + macEsc(r.m) + '</span>' : '') + '</td>' +
        '<td class="rpt-n' + (r.tot ? ' ordd-tot' : '') + '">' + r.v + '</td></tr>').join('');
}

// Riquadro Pagamento del PDF (v8.3.0): i pagamenti fatti, ognuno con la data dello scontrino
// (acconti e saldo). Niente "Saldo" da pagare: quello che resta e' nei totali (DA SALDARE).
function ordMetodiPdfHtml(o) {
    const parti = [];
    const acconti = ordAccontiOrdine(o);
    if (!o.pagato && o.metodo_pagamento) parti.push('Metodo di pagamento: <strong>' + macEsc(o.metodo_pagamento) + '</strong>');
    acconti.forEach(a => parti.push(ordEtichettaAcconto(a) + ' <strong>' + repEuroPdf(a.importo) + '</strong>' + (a.metodo ? ' (' + macEsc(a.metodo) + ')' : '')));
    if (o.pagato) {
        const resto = Math.round((Number(o.totale) - Number(o.acconto || 0)) * 100) / 100;
        const metodo = Number(o.acconto) > 0 ? (o.metodo_saldo || o.metodo_pagamento) : o.metodo_pagamento;
        const etich = Number(o.acconto) > 0 ? 'Saldo' : 'Pagato';
        if (resto > 0) parti.push(etich + (o.saldo_data ? (etich === 'Saldo' ? ' del ' : ' il ') + ordDataIt(o.saldo_data) : '') + ' <strong>' + repEuroPdf(resto) + '</strong>' +
            (metodo ? ' (' + macEsc(metodo) + ')' : ''));
    }
    return parti.length ? '<div class="ordd-metodo-riga">' + parti.join(' &middot; ') + '</div>' : '';
}

// v8.3.0: macchine e accessori presi dal listino = si consegnano con il manuale.
// La frase e' UNA riga della tabella articoli, subito sotto l'ultima macchina (prima delle righe libere che seguono)
function ordManualeTesto(righe) {
    const n = righe.filter(r => r.articolo_id).reduce((t, r) => t + (Number(r.quantita) || 1), 0);
    if (!n) return '';
    return n > 1 ? 'Per tutte le macchine si consegna manuale uso e manutenzione.' : 'Si consegna completa di manuale uso e manutenzione.';
}

// dic 2026: per una riga SET, cosa si da' davvero al cliente: i componenti con quantita' e matricole
// "1 x BGA 110 (matr. 123), 1 x AP 300 S, 1 x AL 301". Vuoto se la riga non e' un set.
function ordComponentiSetTesto(r, pezzi) {
    if (!r || !r.articolo_id || typeof macIsSet !== 'function' || !macIsSet(r.articolo_id)) return '';
    const q = Number(r.quantita) || 1;
    return macComponenti(r.articolo_id).map(c => {
        const art = macArticolo(c.componente_id);
        if (!art) return '';
        const n = (Number(c.quantita) || 1) * q;
        const matr = pezzi.filter(p => p.ordine_riga_id === r.id && p.articolo_id === c.componente_id && p.matricola).map(p => p.matricola);
        return n + ' x ' + macNome(art) + (matr.length ? ' (matr. ' + matr.join(', ') + ')' : '');
    }).filter(Boolean).join(', ');
}

function ordHtmlStampa(o, righeTotali) {
    // Stesso stile dei report (rpt-*): intestazione logo + titolo, sezioni con titolo verde, tabelle leggere
    const righe = ordRigheOrdine(o);
    const pezzi = ordPezziOrdine(o);
    // v8.5.2: colonna Magazzino dallo stato ATTUALE delle macchine della riga (non dalla scelta fatta quando
    // e' stato creato l'ordine): dopo un carico la macchina risulta Disponibile anche sul PDF.
    const magRiga = (r) => {
        if (!r.articolo_id) return '';
        const pz = pezzi.filter(p => p.ordine_riga_id === r.id);
        if (pz.length === 0) return r.disponibilita === 'DA_ORDINARE' ? 'Da ordinare' : (r.disponibilita === 'DISPONIBILE' ? 'Disponibile' : '');
        if (pz.every(p => p.stato === 'IN_CASA' || p.stato === 'CONSEGNATA')) return 'Disponibile';
        if (pz.some(p => p.stato === 'DA_ORDINARE')) return 'Da ordinare';
        return 'Ordinata';
    };
    const magazzini = righe.map(magRiga);
    const daOrdinare = magazzini.some(m => m === 'Da ordinare' || m === 'Ordinata');
    const disponibile = righe.some((r, i) => (!r.articolo_id && !r.servizio) || magazzini[i] === 'Disponibile');
    const casella = (spuntata) => '<span class="ordd-casella">' + (spuntata ? '&#10005;' : '') + '</span>';
    const campo = (etichetta, valore, colspan) => '<td class="ordd-etich">' + etichetta + '</td><td class="ordd-val"' + (colspan ? ' colspan="' + colspan + '"' : '') + '>' + macEsc(valore || '') + '</td>';

    const manuale = ordManualeTesto(righe);
    let ultimaMacchina = -1;
    righe.forEach((r, i) => { if (r.articolo_id) ultimaMacchina = i; });
    let tabella = righe.map((r, i) => {
        const matricole = pezzi.filter(p => p.ordine_riga_id === r.id && p.matricola).map(p => p.matricola);
        const magazzino = magazzini[i];
        const comp = ordComponentiSetTesto(r, pezzi);   // dic 2026: componenti del set (con le loro matricole)
        return '<tr><td>' + macEsc(r.descrizione) +
                (r.montaggio && MAC_MONTAGGIO[r.montaggio] ? '<div class="ordd-matr">' + MAC_MONTAGGIO[r.montaggio].testo + '</div>' : '') +
                (ordConsegnaDestinazione(r) ? '<div class="ordd-matr">Variazione di destinazione: ' + macEsc(ordConsegnaDestinazione(r)) + '</div>' : '') +
                (!r.articolo_id && r.consegnata_at ? '<div class="ordd-matr">Consegnato il ' + ordDataIt(ordDataLocaleISO(r.consegnata_at)) + '</div>' : '') +
                (comp ? '<div class="ordd-matr">Comprende: ' + macEsc(comp) + '</div>'
                    : (matricole.length ? '<div class="ordd-matr">Matr. ' + matricole.map(macEsc).join(', ') + '</div>' : '')) + '</td>' +
            '<td>' + macEsc(r.codice || '') + '</td>' +
            '<td class="rpt-n">' + (r.quantita ? r.quantita : '') + '</td>' +
            '<td class="ordd-mag">' + magazzino + '</td>' +
            '<td class="rpt-n">' + (r.prezzo_totale !== null && r.prezzo_totale !== undefined ? repEuroPdf(r.prezzo_totale) : '') + '</td></tr>' +
            (manuale && i === ultimaMacchina ? '<tr class="ordd-manuale-riga"><td colspan="5">' + manuale + '</td></tr>' : '');
    }).join('');
    // righeTotali = 0: solo le righe dell'ordine (PDF su piu' pagine), altrimenti si riempie il foglio
    const totaleRighe = righeTotali === 0 ? righe.length : Math.max(righeTotali || ORD_MIN_RIGHE_STAMPA, righe.length);
    for (let i = righe.length + (manuale ? 1 : 0); i < totaleRighe; i++) tabella += '<tr class="ordd-vuota"><td></td><td></td><td></td><td></td><td></td></tr>';

    // righeTotali = 0: PDF su piu' pagine
    return '<div class="rpt-pagina ordd' + (righeTotali === 0 ? ' ordd-lungo' : '') + '">' +
        '<table class="rpt-testa"><tr>' +
            '<td class="rpt-testa-logo"><img src="' + aziendaLogo() + '" alt="" class="rpt-logo ordd-logo"></td>' +
            '<td class="rpt-titoli">' +
                '<div class="rpt-titolo">' + casella(true) + ' Ordine N. ' + ordNumero(o) + '</div>' +
                '<div class="rpt-sotto ordd-data">Data <strong>' + ordDataIt(o.data) + '</strong>' +
                    (o.operatore ? ' &middot; Operatore <strong>' + macEsc(o.operatore) + '</strong>' : '') + '</div>' +
                (o.consegnato_at && !o.annullato_at ? '<div class="rpt-sotto ordd-consegnato">&#9989; Consegnato il <strong>' + ordDataIt(ordDataLocaleISO(o.consegnato_at)) + '</strong></div>' : '') +
                '<div class="rpt-sotto rpt-azienda">' + aziendaIntestazioneHtml() + '</div>' +
            '</td>' +
        '</tr></table>' +
        '<div class="rpt-sezione">Cliente</div>' +
        // v7.11.7: colonne fisse (prima la 2a coppia era stretta e l'e-mail lunga usciva dal foglio)
        '<table class="ordd-dati"><colgroup><col style="width:13%"><col style="width:39%"><col style="width:10%"><col style="width:38%"></colgroup>' +
            '<tr>' + campo('Sig./Sig.ra', o.cliente, 3) + '</tr>' +
            '<tr>' + campo('Indirizzo', o.indirizzo, 3) + '</tr>' +
            '<tr>' + campo('Tel / Cell', o.telefono) + '<td class="ordd-etich">E-mail</td><td class="ordd-val ordd-email' + (String(o.email || '').length > 26 ? ' ordd-email-lunga' : '') + '">' + macEsc(o.email || '') + '</td></tr>' +
            '<tr>' + campo('C.F.', o.codice_fiscale) + campo('P.IVA', o.partita_iva) + '</tr>' +
            (o.pec ? '<tr>' + campo('PEC', o.pec, 3) + '</tr>' : '') +
            '<tr><td class="ordd-etich">Documento</td><td class="ordd-val" colspan="3">' +
                casella(o.documento === 'SCONTRINO') + ' Scontrino &nbsp;&nbsp;&nbsp; ' + casella(o.documento === 'FATTURA') + ' Fattura' +
                (o.documento === 'FATTURA' && ordFattureTesto(o) ? ' &nbsp;<span class="ordd-fatture">' + macEsc(ordFattureTesto(o)) + '</span>' : '') + '</td></tr>' +
            '<tr>' + campo('Note', o.note, 3) + '</tr>' +
        '</table>' +
        '<div class="rpt-sezione">Pagamento</div>' +
        '<div class="ordd-box">' + macEsc(o.pagamento || '') + ordMetodiPdfHtml(o) + '</div>' +
        '<div class="rpt-sezione">Articoli</div>' +
        '<div class="ordd-righe-wrap">' +
        '<table class="rpt-tab ordd-righe"><thead><tr>' +
            '<th style="width:47%">Articolo</th><th style="width:17%">Codice</th><th class="rpt-n" style="width:7%">Q.t&agrave;</th>' +
            '<th style="width:13%">Magazzino</th><th class="rpt-n" style="width:16%">P. totale</th>' +
        '</tr></thead><tbody>' + tabella + '</tbody>' +
        // Senza installazione: dentro il riquadro dell'ordine, sopra Disponibile / Totale (come la commissione robot)
        (o.senza_installazione ?
            '<tbody class="ordd-noinst-corpo"><tr class="ordd-noinst"><td colspan="5"><table class="ordd-noinst-tab"><tr>' +
                '<td class="ordd-noinst-casella">' + casella(true) + '</td>' +
                '<td class="ordd-noinst-testo"><strong>Senza servizio di installazione</strong><br>' + ORD_CONDIZIONI_NO_INSTALLAZIONE + '</td>' +
                '<td class="ordd-firma ordd-noinst-firma">' +
                    (o.firma_installazione ? '<img src="' + o.firma_installazione + '" alt="Firma">' : '<div class="ordd-firma-vuota"></div>') +
                    '<div class="ordd-firma-linea">Firma per accettazione</div></td>' +
            '</tr></table></td></tr></tbody>' : '') +
        '<tfoot>' + ordTotaliPdfHtml(o, casella(disponibile) + ' Disponibile &nbsp;&nbsp;&nbsp; ' + casella(daOrdinare) + ' Da ordinare') + '</tfoot></table>' +
        '</div>' +
        '<p class="ordd-condizioni">' + ORD_CONDIZIONI + '</p>' +
        '<table class="ordd-firme"><tr>' +
            // v8.9.x: timbro PAGATO dritto in basso a sinistra, accanto alla firma (non piu' sopra le righe)
            '<td class="ordd-firme-sx">' + (o.pagato ? '<div class="ordd-timbro-box">' + (ordTimbroPronto ? '<img src="' + ORD_TIMBRO_PAGATO + '" alt="PAGATO" class="ordd-timbro">'
                : '<span class="ordd-timbro-testo">PAGATO</span>') + '</div>' : '') + '</td>' +
            '<td class="ordd-firma">' + (o.firma ? '<img src="' + o.firma + '" alt="Firma">' : '<div class="ordd-firma-vuota"></div>') +
                '<div class="ordd-firma-linea">Firma per accettazione</div></td>' +
        '</tr></table>' +
        (o.annullato_at ? '<div class="ost-annullato">ANNULLATO</div>' : '') +
    '</div>';
}

// Quante righe deve avere la tabella articoli per riempire il foglio A4:
// prova il modulo fuori dallo schermo e aggiunge righe vuote finche' c'e' spazio
// Altezza del modulo con le sole righe dell'ordine (senza righe vuote): serve a capire se sta in una pagina
function ordAltezzaModulo(o) {
    const prova = document.createElement('div');
    prova.className = 'pdf-foglio pdf-misura';
    document.body.appendChild(prova);
    try {
        prova.innerHTML = ordHtmlStampa(o, 0);
        return prova.firstElementChild.offsetHeight || 0;
    } finally {
        prova.remove();
    }
}

function ordRigheCheRiempiono(o) {
    // Il modulo si prova fuori dallo schermo con la stessa larghezza del PDF (718 px)
    const prova = document.createElement('div');
    prova.className = 'pdf-foglio pdf-misura';
    document.body.appendChild(prova);
    try {
        let n = Math.max(ORD_MIN_RIGHE_STAMPA, ordRigheOrdine(o).length);
        prova.innerHTML = ordHtmlStampa(o, n);
        const altezza = prova.firstElementChild.offsetHeight;
        const riga = prova.querySelector('.ordd-righe tbody:first-of-type tr:last-child');
        const altezzaRiga = riga ? riga.offsetHeight : 22;
        if (altezza && altezzaRiga) {
            const spazio = ORD_ALTEZZA_A4_PX - altezza;
            if (spazio > 0) n += Math.floor(spazio / altezzaRiga);
        }
        return n;
    } finally {
        prova.remove();
    }
}

// Stampa: crea il PDF (lo stesso che va su Drive) e lo apre in una nuova scheda.
// Cosi' non compaiono le scritte del browser in alto e in fondo alla pagina.
function ordStampa(o) {
    pdfApriInScheda(() => ordCreaPdf(o, 'blob'), ordNomeFile(o));
}

// Apre un PDF creato dall'app in una nuova scheda (da li' si stampa o si salva).
// La scheda si apre subito (altrimenti il browser la blocca) e il PDF arriva appena pronto.
// Se la scheda non si puo' aprire, il PDF viene scaricato.
function pdfSuIos() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

// Safari sul Mac: stampando il PDF mostrato dentro la pagina (iframe) esce un foglio BIANCO.
// Li' il pulsante apre il PDF da solo nella scheda e si stampa con Cmd+P (v8.3.0).
function pdfSuSafariMac() {
    const ua = navigator.userAgent || '';
    return !pdfSuIos() && /Safari\//.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|Edg\/|OPR\/|Firefox/.test(ua);
}

function pdfEscNome(v) {
    return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Pagina della nuova scheda: barra con il nome del file, "Scarica PDF" (con il nome giusto) e "Stampa",
// sotto il PDF. Su iPhone/iPad il PDF dentro la pagina mostrerebbe solo la prima pagina: c'e' "Apri il PDF".
function pdfPaginaScheda(url, nomeFile) {
    const nome = pdfEscNome(nomeFile);
    const ios = pdfSuIos();
    const stile = 'body{margin:0;font-family:-apple-system,Segoe UI,Arial,sans-serif;background:#525659;height:100vh;display:flex;flex-direction:column}' +
        '.barra{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 14px;background:#3f5a2c;color:#fff}' +
        '.nome{flex:1 1 220px;font-weight:700;font-size:14px;overflow-wrap:anywhere}' +
        '.btn{display:inline-block;background:#fff;color:#3f5a2c;border:none;border-radius:8px;padding:9px 14px;font-weight:700;font-size:14px;text-decoration:none;cursor:pointer}' +
        'iframe{flex:1;width:100%;border:0;background:#fff}' +
        '.ios{padding:30px 18px;color:#fff;text-align:center;font-size:15px;line-height:1.5}' +
        '.nota{font-size:13px;opacity:.9}';
    return '<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
        '<title>' + nome + '</title><style>' + stile + '</style></head><body>' +
        '<div class="barra"><span class="nome">&#128196; ' + nome + '</span>' +
            '<a class="btn" href="' + url + '" download="' + nome + '">&#11015;&#65039; Scarica PDF</a>' +
            (ios ? '<a class="btn" href="' + url + '">&#128065;&#65039; Apri il PDF</a>'
                 : (pdfSuSafariMac()
                    ? '<a class="btn" href="' + url + '">&#128424;&#65039; Apri per stampare</a><span class="nota">poi premi Cmd+P</span>'
                    : '<button class="btn" type="button" onclick="try{document.getElementById(\'pdf\').contentWindow.print()}catch(e){window.print()}">&#128424;&#65039; Stampa</button>')) +
        '</div>' +
        (ios ? '<div class="ios">Il PDF &egrave; pronto.<br>Tocca <strong>Scarica PDF</strong> per salvarlo con il suo nome, oppure <strong>Apri il PDF</strong> per vederlo e stamparlo.</div>'
             : '<iframe id="pdf" src="' + url + '" title="' + nome + '"></iframe>') +
        '</body></html>';
}

// Apre un PDF creato dall'app in una nuova scheda (da li' si stampa o si scarica con il nome giusto).
// La scheda si apre subito (altrimenti il browser la blocca) e il PDF arriva appena pronto.
// Se la scheda non si puo' aprire, il PDF viene scaricato.
async function pdfApriInScheda(creaBlob, nomeFile) {
    let finestra = null;
    try { finestra = window.open('', '_blank'); } catch (e) { finestra = null; }
    if (finestra) {
        try {
            finestra.document.title = nomeFile;
            finestra.document.body.innerHTML = '<p style="font-family:Arial,sans-serif;padding:24px;color:#555">&#8987; Creazione del PDF in corso...</p>';
        } catch (e) { /* niente */ }
    }
    try {
        const blob = await creaBlob();
        let file = blob;
        try { file = new File([blob], nomeFile, { type: 'application/pdf' }); } catch (e) { /* browser vecchio: va bene il blob */ }
        const url = URL.createObjectURL(file);
        let mostrato = false;
        if (finestra && !finestra.closed) {
            try {
                finestra.document.open();
                finestra.document.write(pdfPaginaScheda(url, nomeFile));
                finestra.document.close();
                mostrato = true;
            } catch (e) {
                try { finestra.location.href = url; mostrato = true; } catch (e2) { /* niente */ }
            }
        }
        if (!mostrato) {
            const a = document.createElement('a');
            a.href = url;
            a.download = nomeFile;
            document.body.appendChild(a);
            a.click();
            a.remove();
        }
        setTimeout(() => URL.revokeObjectURL(url), 1800000);   // 30 minuti per scaricarlo
    } catch (err) {
        console.error('PDF non creato:', err);
        if (finestra && !finestra.closed) finestra.close();
        showCustomAlert('Non riesco a creare il PDF:<br>' + macEsc(err && err.message ? err.message : err), 'Errore', '&#10060;');
    }
}

// ========================================
// PDF SU GOOGLE DRIVE
// ----------------------------------------
// L'app crea il PDF (stesso aspetto della stampa) e lo manda alla Edge Function
// "ordini-drive", che lo passa allo script Google (google/ordini-drive.gs).
// Lo script lo salva in ORDINI CLIENTI / ORDINI CLIENTI <anno> (cartelle create da sole)
// e restituisce il link. Se l'ordine cambia (firma, dati, annullato) il PDF viene sostituito.
// ========================================
// ========================================
// CREAZIONE PDF (ordini, report, valore magazzino)
// ----------------------------------------
// Il foglio viene costruito in alto a sinistra della pagina (coperto da un avviso
// "Creazione del PDF..."), "fotografato" con html2canvas e messo in un A4 con jsPDF.
// Cosi' la posizione non dipende dalla larghezza della finestra o dal browser.
// I report lunghi vengono divisi in pagine tra una riga e l'altra (mai a meta' riga).
// ========================================
const PDF_LIBRERIE = [
    { url: 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js', pronta: () => typeof window.html2canvas === 'function' },
    { url: 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js', pronta: () => !!(window.jspdf && window.jspdf.jsPDF) }
];
let pdfLibreriePromessa = null;

function pdfCaricaLibrerie() {
    if (PDF_LIBRERIE.every(l => l.pronta())) return Promise.resolve();
    if (pdfLibreriePromessa) return pdfLibreriePromessa;
    pdfLibreriePromessa = PDF_LIBRERIE.reduce((catena, lib) => catena.then(() => {
        if (lib.pronta()) return;
        return new Promise((ok, ko) => {
            const s = document.createElement('script');
            s.src = lib.url;
            s.onload = () => ok();
            s.onerror = () => ko(new Error('Libreria PDF non caricata (connessione?)'));
            document.head.appendChild(s);
        });
    }), Promise.resolve()).catch(err => { pdfLibreriePromessa = null; throw err; });
    return pdfLibreriePromessa;
}

// html: il foglio; opz: { margini: {alto, sx, basso, dx} (mm), unaPagina, numeriPagina, tagli (selettore CSS), prepara(el) }
// dic 2026: la copia d'ARCHIVIO (server/Drive) si fa a qualita' piu' bassa: meta' dei pixel, quasi meta' del tempo
// e file piu' leggeri. "Apri PDF" e "Stampa" restano a qualita' piena (il PDF si rifa' ogni volta al momento).
const PDF_ARCHIVIO = { scala: 1.5, qualita: 0.85 };

async function pdfCreaDaHtml(html, opz) {
    await pdfCaricaLibrerie();
    const m = opz.margini || { alto: 10, sx: 10, basso: 10, dx: 10 };
    const velo = document.createElement('div');
    velo.className = 'pdf-velo';
    velo.innerHTML = '<div>&#8987; Creazione del PDF...</div>';
    if (opz.silenzioso) velo.style.display = 'none';   // dic 2026: copia d'archivio fatta dietro, senza coprire lo schermo
    const foglio = document.createElement('div');
    foglio.className = 'pdf-foglio';
    foglio.innerHTML = html;
    document.body.appendChild(foglio);
    document.body.appendChild(velo);
    const scrollPrima = { x: window.scrollX, y: window.scrollY };
    try {
        const el = foglio.firstElementChild;
        if (opz.prepara) opz.prepara(el);
        const immagini = Array.from(el.querySelectorAll('img'));
        await Promise.all(immagini.map(img => img.complete ? Promise.resolve() : new Promise(r => { img.onload = r; img.onerror = r; })));
        window.scrollTo(0, 0);

        const cssW = el.offsetWidth;
        const cssH = el.offsetHeight;
        const scala = opz.archivio ? PDF_ARCHIVIO.scala : 2;
        const qualita = opz.archivio ? PDF_ARCHIVIO.qualita : 0.92;
        const canvas = await window.html2canvas(el, { scale: scala, backgroundColor: '#ffffff', useCORS: true, logging: false, scrollX: 0, scrollY: 0 });
        const k = canvas.width / cssW;                 // pixel della foto per pixel della pagina
        const larghezzaMm = 210 - m.sx - m.dx;
        const altezzaMm = 297 - m.alto - m.basso;
        const pxPerMm = cssW / larghezzaMm;
        const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });

        if (opz.unaPagina) {
            let w = larghezzaMm;
            let h = cssH / pxPerMm;
            if (h > altezzaMm) { w = w * altezzaMm / h; h = altezzaMm; }
            pdf.addImage(canvas.toDataURL('image/jpeg', qualita), 'JPEG', m.sx + (larghezzaMm - w) / 2, m.alto, w, h);
            return pdf;
        }

        // Piu' pagine: si taglia sotto l'ultima riga che ci sta
        const base = el.getBoundingClientRect().top;
        const tagli = Array.from(el.querySelectorAll(opz.tagli || 'tr'))
            .map(x => x.getBoundingClientRect().bottom - base).sort((a, b) => a - b);
        const altezzaPaginaCss = altezzaMm * pxPerMm;
        // ultimoBlocco: non si taglia sotto l'inizio dell'ultimo elemento indicato (resta insieme a quello che segue)
        let limiteTaglio = Infinity;
        if (opz.ultimoBlocco) {
            const ult = Array.from(el.querySelectorAll(opz.ultimoBlocco)).pop();
            if (ult) limiteTaglio = ult.getBoundingClientRect().top - base;
        }
        let inizio = 0;
        let pagina = 0;
        while (inizio < cssH - 1) {
            let fine = Math.min(cssH, inizio + altezzaPaginaCss);
            if (fine < cssH) {
                let buoni = tagli.filter(t => t > inizio + 40 && t <= fine);
                const primaUltimo = buoni.filter(t => t <= limiteTaglio + 1);
                if (primaUltimo.length) buoni = primaUltimo;
                if (buoni.length) fine = buoni[buoni.length - 1];
            }
            const fetta = document.createElement('canvas');
            fetta.width = canvas.width;
            fetta.height = Math.max(1, Math.round((fine - inizio) * k));
            const ctx = fetta.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, fetta.width, fetta.height);
            ctx.drawImage(canvas, 0, Math.round(inizio * k), canvas.width, fetta.height, 0, 0, canvas.width, fetta.height);
            if (pagina > 0) pdf.addPage();
            pdf.addImage(fetta.toDataURL('image/jpeg', qualita), 'JPEG', m.sx, m.alto, larghezzaMm, (fine - inizio) / pxPerMm);
            inizio = fine;
            pagina++;
        }
        if (opz.numeriPagina && pagina > 1) {
            for (let i = 1; i <= pagina; i++) {
                pdf.setPage(i);
                pdf.setFontSize(8);
                pdf.setTextColor(110);
                pdf.text('Pagina ' + i + ' di ' + pagina, 210 - m.dx, 297 - 5, { align: 'right' });
            }
        }
        return pdf;
    } finally {
        foglio.remove();
        velo.remove();
        window.scrollTo(scrollPrima.x, scrollPrima.y);
    }
}

function ordNomeFile(o) {
    const cliente = String(o.cliente || '').replace(/[^A-Z0-9 ]+/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 50);
    return 'ORDINE ' + String(o.numero).padStart(4, '0') + '-' + o.anno + (cliente ? ' ' + cliente : '') + '.pdf';
}

async function ordCreaPdfBase64(o) {
    return ordCreaPdf(o, 'base64');
}

// dic 2026: l'ultimo PDF fatto per ogni ordine (html del foglio + blob). Se l'ordine non e' cambiato,
// la copia d'archivio usa quello invece di rifarlo (prima dopo il salvataggio si aspettava due volte).
const ordPdfFatto = {};   // id ordine -> { html, blob, at }
let ordPdfInCorso = 0;    // PDF in creazione (l'archivio aspetta che finiscano)

function ordPdfFoglio(o) {
    const margini = { alto: 10, sx: 10, basso: 10, dx: 10 };
    if (ordAltezzaModulo(o) > ORD_ALTEZZA_A4_PX) {
        // v8.3.0: tante righe = piu' pagine a grandezza normale (prima si rimpiccioliva tutto in una pagina).
        // Si taglia sotto una riga (mai a meta'), niente righe vuote, numero di pagina in basso.
        return { html: ordHtmlStampa(o, 0), opz: {
            margini: margini,
            tagli: 'tr, .ordd-condizioni',
            numeriPagina: true,
            // v8.9.x: l'ultima pagina parte almeno dall'ultima riga dell'ordine (mai solo totali e firma)
            ultimoBlocco: '.ordd-righe > tbody:first-of-type > tr:not(.ordd-manuale-riga):not(.ordd-vuota)'
        } };
    }
    return { html: ordHtmlStampa(o, ordRigheCheRiempiono(o)), opz: { margini: margini, unaPagina: true } };
}

function ordBlobBase64(blob) {
    return new Promise((ok, ko) => {
        const fr = new FileReader();
        fr.onload = () => ok(String(fr.result).split(',')[1]);
        fr.onerror = () => ko(fr.error);
        fr.readAsDataURL(blob);
    });
}

// formato: 'base64' (per Drive / server, fatto dietro senza coprire lo schermo) oppure 'blob' (per aprirlo / stamparlo)
async function ordCreaPdf(o, formato) {
    const f = ordPdfFoglio(o);
    if (formato !== 'blob') {
        const c = ordPdfFatto[o.id];
        if (c && c.html === f.html && Date.now() - c.at < 10 * 60 * 1000) return ordBlobBase64(c.blob);   // stesso foglio: niente da rifare
    }
    ordPdfInCorso++;
    try {
        const pdf = await pdfCreaDaHtml(f.html, Object.assign({}, f.opz, formato === 'blob' ? {} : { archivio: true, silenzioso: true }));
        if (formato === 'blob') {
            const blob = pdf.output('blob');
            ordPdfFatto[o.id] = { html: f.html, blob: blob, at: Date.now() };
            return blob;
        }
        return String(pdf.output('datauristring')).split(',')[1];
    } finally {
        ordPdfInCorso--;
    }
}

async function ordDriveChiama(corpo) {
    const { data, error } = await supabaseClient.functions.invoke('ordini-drive', { body: corpo });
    if (error) {
        let msg = error.message || String(error);
        try {
            const j = error.context && typeof error.context.json === 'function' ? await error.context.json() : null;
            if (j && j.errore) msg = j.errore;
        } catch (e) { /* niente */ }
        if (/Failed to send|not found|404/i.test(msg)) {
            msg = 'La funzione &quot;ordini-drive&quot; non risponde: va creata su Supabase (vedi GUIDA_ORDINI_DRIVE.md). Dettaglio: ' + msg;
        }
        throw new Error(msg);
    }
    if (!data || !data.ok) throw new Error((data && data.errore) || 'Risposta non valida dalla funzione ordini-drive');
    return data;
}

const ordDriveInCorso = {};   // id ordine -> true mentre salva
const ordDriveErrore = {};    // id ordine -> ultimo errore

// dic 2026: dopo il salvataggio la copia d'archivio parte qualche secondo dopo (intanto si puo' aprire il PDF,
// che poi viene riusato) e mai mentre si sta creando un altro PDF
function ordSalvaSuDriveDopo(id) {
    setTimeout(async () => {
        for (let k = 0; k < 60 && ordPdfInCorso > 0; k++) await new Promise(r => setTimeout(r, 500));
        ordSalvaSuDrive(id);
    }, 4000);
}

async function ordSalvaSuDrive(id) {
    const o = ordOrdini.find(x => x.id === id);
    if (!o || ordDriveInCorso[id]) return;
    ordDriveInCorso[id] = true;
    delete ordDriveErrore[id];
    ordAggiornaStatoDrive(id);
    try {
        const pdf = await ordCreaPdfBase64(o);
        const res = await ordDriveChiama({ azione: 'salva', anno: o.anno, nome: ordNomeFile(o), pdf: pdf, fileId: o.drive_file_id || null });
        const agg = { drive_url: res.url, drive_file_id: res.fileId, drive_salvato_at: new Date().toISOString() };
        const { error } = await supabaseClient.from('macchine_ordini').update(agg).eq('id', o.id);
        if (error) throw error;
        Object.assign(o, agg);
    } catch (err) {
        console.error('PDF ordine non salvato su Drive:', err);
        ordDriveErrore[id] = err && err.message ? err.message : String(err);
    } finally {
        delete ordDriveInCorso[id];
        ordAggiornaStatoDrive(id);
    }
}

// Riga "PDF archiviato" nella finestra del dettaglio (v8.6.0: archivio sul server aziendale)
function ordStatoDriveHtml(o) {
    if (ordDriveInCorso[o.id]) return '&#8987; Salvataggio del PDF nell&#39;archivio...';
    if (ordDriveErrore[o.id]) {
        return '&#10060; PDF non archiviato: ' + ordDriveErrore[o.id] +
            '<br><button type="button" class="btn-back mac-btn-piccolo" data-ord-azione="drive">&#128260; Riprova</button>';
    }
    if (o.drive_url) {
        return '&#128452;&#65039; PDF archiviato <small>(salvato il ' + macDataOra(o.drive_salvato_at) + ')</small> ' +
            (typeof srvBottoneApri === 'function' ? srvBottoneApri(srvPercorso('ORDINI CLIENTI', o.anno, ordNomeFile(o)), 'mac-btn-piccolo') + ' ' : '') +
            '<button type="button" class="btn-back mac-btn-piccolo" data-ord-azione="drive">Salva di nuovo</button>';
    }
    return '&#128452;&#65039; PDF non ancora archiviato ' +
        '<button type="button" class="btn-back mac-btn-piccolo" data-ord-azione="drive">Salva</button>';
}

function ordAggiornaStatoDrive(id) {
    if (ordDettaglioId !== id) return;
    const el = document.getElementById('ord-drive-stato');
    const o = ordOrdini.find(x => x.id === id);
    if (el && o) el.innerHTML = ordStatoDriveHtml(o);
}

// Rifa' il PDF su Drive degli ordini indicati (solo quelli gia' salvati su Drive)
async function ordAggiornaPdfOrdini(ids) {
    try { await ordCaricaDati(); } catch (e) { return; }
    for (const id of ids) {
        const o = ordOrdini.find(x => x.id === id);
        if (o && o.drive_file_id && !o.annullato_at) await ordSalvaSuDrive(id);
    }
}

async function ordProvaDrive() {
    const btn = document.getElementById('ord-prova-drive');
    if (typeof srvProva === 'function') return srvProva(btn);   // v8.6.0: Prova server
    btn.disabled = true;
    try {
        const res = await ordDriveChiama({ azione: 'prova', anno: new Date().getFullYear() });
        await showCustomAlert('Collegamento con Google Drive funzionante.<br><br>Cartella: <strong>' + macEsc(res.cartella || '') + '</strong>' +
            (res.url ? '<br><a href="' + macEsc(res.url) + '" target="_blank" rel="noopener">Apri la cartella su Drive</a>' : ''),
            'Drive OK', '&#10004;');
    } catch (err) {
        await showCustomAlert('Il collegamento con Google Drive non funziona:<br><br><strong>' + (err.message || err) + '</strong>' +
            '<br><br>Segui GUIDA_ORDINI_DRIVE.md (cartella magazzino-app).', 'Drive', '&#10060;');
    }
    btn.disabled = false;
}

// ========================================
// BOZZA ORDINE DAL LISTINO VENDITE
// ----------------------------------------
// Nel listino il carrello su una macchina la mette nella "bozza ordine".
// La bozza e' salvata sull'utente (user_metadata.ordineBozza, quindi si ritrova anche
// da un altro dispositivo) e si usa in Ordini Clienti con "Crea l'ordine".
// Elementi: [{ articolo_id, quantita }]
// ========================================
const ORD_BOZZA_CHIAVE = 'ordineBozza';

function ordBozzaLeggi() {
    try {
        const meta = (typeof currentUser !== 'undefined' && currentUser) ? currentUser.user_metadata : null;
        if (meta && Array.isArray(meta[ORD_BOZZA_CHIAVE])) return meta[ORD_BOZZA_CHIAVE].slice();
    } catch (e) { /* niente */ }
    try {
        const v = localStorage.getItem(ORD_BOZZA_CHIAVE + '_' + macUtente());
        if (v) return JSON.parse(v);
    } catch (e) { /* niente */ }
    return [];
}

function ordBozzaSalva(lista) {
    try { localStorage.setItem(ORD_BOZZA_CHIAVE + '_' + macUtente(), JSON.stringify(lista)); } catch (e) { /* niente */ }
    if (typeof currentUser !== 'undefined' && currentUser) {
        const dati = {};
        dati[ORD_BOZZA_CHIAVE] = lista;
        currentUser.user_metadata = Object.assign({}, currentUser.user_metadata, dati);
        try {
            supabaseClient.auth.updateUser({ data: dati })
                .then(({ error }) => { if (error) console.log('Bozza ordine non salvata sul server:', error.message); })
                .catch(err => console.log('Bozza ordine non salvata sul server:', err));
        } catch (e) { /* niente */ }
    }
    ordBozzaRender();
}

// Rilegge la bozza dal server (se e' stata cambiata da un altro dispositivo)
async function ordBozzaAggiorna() {
    try {
        const { data } = await supabaseClient.auth.getUser();
        if (data && data.user && typeof currentUser !== 'undefined' && currentUser) {
            currentUser.user_metadata = Object.assign({}, currentUser.user_metadata, data.user.user_metadata || {});
        }
    } catch (e) { /* niente: si usa quella che c'e' */ }
    ordBozzaRender();
}

function ordBozzaAggiungi(articoloId) {
    const a = macArticolo(articoloId);
    if (!a) return;
    const lista = ordBozzaLeggi();
    const c = lista.find(x => x.articolo_id === articoloId);
    if (c) c.quantita = (c.quantita || 1) + 1;
    else lista.push({ articolo_id: articoloId, quantita: 1 });
    ordBozzaSalva(lista);
    ordBozzaAvviso('&#128722; ' + macEsc(macNome(a)) + ' aggiunta alla bozza ordine' + (c ? ' (' + c.quantita + ')' : ''));
}

function ordBozzaTogli(articoloId) {
    ordBozzaSalva(ordBozzaLeggi().filter(x => x.articolo_id !== articoloId));
}

function ordBozzaSvuota(chiedi) {
    if (chiedi && !window.confirm('Svuotare la bozza ordine?')) return;
    ordBozzaSalva([]);
}

function ordBozzaTesto(lista) {
    return lista.map(x => {
        const a = macArticolo(x.articolo_id);
        return (x.quantita > 1 ? x.quantita + ' x ' : '') + (a ? macNome(a) : 'articolo non trovato');
    }).join(', ');
}

// Barra nel listino + riquadro negli ordini
function ordBozzaRender() {
    const puo = typeof macPuoGestire === 'function' && macPuoGestire();
    const lista = puo ? ordBozzaLeggi() : [];
    const n = lista.reduce((s, x) => s + (x.quantita || 1), 0);
    const html = n === 0 ? '' :
        '<div class="ord-bozza-testo">&#128722; <strong>Bozza ordine</strong> (' + n + (n === 1 ? ' macchina' : ' macchine') + '): ' + macEsc(ordBozzaTesto(lista)) + '</div>' +
        '<div class="ord-bozza-pulsanti">' +
            '<button type="button" class="btn-primary mac-btn-piccolo" data-bozza="usa">&#128221; Crea l&#39;ordine</button>' +
            '<button type="button" class="btn-back mac-btn-piccolo" data-bozza="svuota">&#10006; Svuota</button>' +
        '</div>';
    ['listino-bozza-bar', 'ord-bozza-banner'].forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.innerHTML = html;
        el.classList.toggle('hidden', n === 0);
    });
}

function ordBozzaAvviso(testo) {
    let t = document.getElementById('ord-bozza-avviso');
    if (!t) {
        t = document.createElement('div');
        t.id = 'ord-bozza-avviso';
        t.className = 'ord-bozza-avviso';
        document.body.appendChild(t);
    }
    t.innerHTML = testo;
    t.classList.add('visibile');
    clearTimeout(ordBozzaAvviso.timer);
    ordBozzaAvviso.timer = setTimeout(() => t.classList.remove('visibile'), 2500);
}

// Dal listino: apre Ordini Clienti e mette la bozza nel nuovo ordine
function ordBozzaApriOrdine() {
    sessionStorage.setItem('ordiniTab', 'nuovo');
    sessionStorage.setItem('ordBozzaDaUsare', '1');
    openSection('ordini-clienti');
}

// Mette le macchine della bozza nel modulo del nuovo ordine e svuota la bozza
async function ordBozzaUsa() {
    const lista = ordBozzaLeggi();
    if (!lista.length) return;
    if (ordInModifica) {
        await showCustomAlert('Stai modificando un ordine gi&agrave; salvato: chiudi la modifica prima di usare la bozza.', 'Bozza ordine', '&#9888;&#65039;');
        return;
    }
    const nonTrovati = [];
    lista.forEach(x => {
        const a = macArticolo(x.articolo_id);
        if (!a || !a.attivo) { nonTrovati.push(x.articolo_id); return; }
        ordAggiungiArticolo(a);
        const r = ordFormRighe[ordFormRighe.length - 1];
        r.quantita = x.quantita || 1;
        const unit = ordPrezzoUnitario(a);
        r.prezzo_totale = unit !== null ? Math.round(unit * r.quantita * 100) / 100 : null;
        // con la quantita' giusta ricontrolla se ce ne sono abbastanza in casa (o in arrivo)
        r.disponibilita = ordDisponibilitaProposta(r);
    });
    ordBozzaSalva([]);
    ordSwitchTab('nuovo');
    ordRenderFormRighe();
    if (nonTrovati.length) {
        await showCustomAlert(nonTrovati.length + ' articoli della bozza non sono pi&ugrave; nel listino e sono stati saltati.', 'Bozza ordine', '&#9888;&#65039;');
    }
    const cliente = document.getElementById('ord-cliente');
    const cerca = document.getElementById('ord-cliente-cerca');
    if (cliente && !cliente.value && cerca) setTimeout(() => cerca.focus(), 100);
}

// ========================================
// EVENT LISTENERS
// ========================================
document.addEventListener('DOMContentLoaded', () => {
    // Documento: Scontrino / Fattura, uno solo
    const docBox = document.getElementById('ord-documento-box');
    if (docBox) docBox.addEventListener('change', (e) => {
        const el = e.target.closest('input[data-documento]');
        if (!el) return;
        ordImpostaDocumento(el.checked ? el.dataset.documento : null);
    });

    const section = document.getElementById('section-ordini-clienti');
    if (!section) return;

    document.querySelectorAll('#tabs-ordini .tab-btn').forEach(btn => {
        btn.addEventListener('click', () => ordSwitchTab(btn.dataset.ordTab));
    });

    // Elenco
    document.getElementById('ord-search').addEventListener('input', () => {
        clearTimeout(ordSearchTimeout);
        ordSearchTimeout = setTimeout(ordRenderElenco, 200);
    });
    document.getElementById('ord-f-anno').addEventListener('change', ordRenderElenco);
    document.getElementById('ord-f-stato').addEventListener('change', ordRenderElenco);
    document.getElementById('ord-container').addEventListener('click', (e) => {
        const el = e.target.closest('[data-ordine]');
        if (el) ordApriDettaglio(parseInt(el.dataset.ordine, 10));
    });

    // Modulo
    macPickerImposta('ord-art-search', 'ord-art-results', null, ordAggiungiArticolo, {
        onPezzo: ordAggiungiPezzo,
        // v7.8: articolo dei listini fornitori non ancora nel Listino Agrimacch -> creato, collegato e aggiunto
        onFornitore: (typeof lfUsaInOrdine === 'function') ? (id) => lfUsaInOrdine(id, ordAggiungiArticolo) : null
    });
    document.getElementById('ord-btn-libera').addEventListener('click', ordAggiungiLibera);
    // v8.14.0: consumabili
    document.getElementById('ord-cons-search').addEventListener('input', () => { clearTimeout(ordConsTimer); ordConsTimer = setTimeout(ordConsCerca, 200); });
    document.getElementById('ord-cons-search').addEventListener('focus', () => ordCaricaConsumabili());
    document.getElementById('ord-cons-search').addEventListener('blur', () => setTimeout(() => document.getElementById('ord-cons-results').classList.add('hidden'), 200));
    document.getElementById('ord-cons-results').addEventListener('mousedown', (e) => {
        const b = e.target.closest('[data-cons]');
        if (!b) return;
        e.preventDefault();
        ordConsAggiungi(ordConsTrova(parseInt(b.dataset.cons, 10)));
    });
    document.getElementById('ord-cons-scan').addEventListener('click', () => macScanApri('ord-cons-search',
        '&#128247; Leggi consumabile', 'Inquadra il <strong>codice a barre</strong> del consumabile.', ordConsScan));
    // v8.10.0: ricerca del cliente tra le anagrafiche di EASY (barra), poi scheda del cliente
    if (typeof anaCollega === 'function') {
        anaCollega({
            input: 'ord-cliente-cerca',
            onScelta: ordCliScegliEasy,
            azioni: (testo) => [
                { html: '&#10133; <strong>Nuovo cliente</strong>' + (testo ? ' &quot;' + macEsc(testo.toUpperCase()) + '&quot;' : '') + ' <small>(lo crea in EASY)</small>', onClick: ordCliNuovo },
                { html: '&#129514; MACCHINA DA PROVE <small>(senza cliente)</small>', onClick: ordCliProve }
            ]
        });
    }
    document.getElementById('ord-cli-scheda').addEventListener('click', (e) => {
        if (e.target.closest('#ord-cli-cambia')) ordCliCambia();
        else if (e.target.closest('#ord-cli-modifica')) { if (ordEasyId) ordEasyModificaApri(); else ordCliImpostaModo('campi'); }   // v9.3.0
    });
    document.getElementById('ord-cli-fatto').addEventListener('click', () => {
        ordCliImpostaModo(listinoPulisciTesto(document.getElementById('ord-cliente').value) ? 'scheda' : 'cerca');
    });
    document.getElementById('ord-easy-badge').addEventListener('click', (e) => {
        if (e.target.closest('#ord-easy-scollega')) ordImpostaEasy(null);
        else if (e.target.closest('#ord-easy-crea')) ordEasyApri();
        else if (e.target.closest('#ord-easy-annulla')) ordEasyAnnulla();
    });
    // v8.13.0: scanner dell'ordine (articolo / matricola) e del codice fiscale
    document.getElementById('ord-art-scan').addEventListener('click', () => macScanApri('ord-art-search',
        '&#128247; Leggi articolo o matricola', 'Inquadra il <strong>codice a barre / QR</strong> dell&#39;articolo o della <strong>matricola</strong>.', ordScanArticolo));
    document.getElementById('ord-ec-cf-scan').addEventListener('click', () => macScanApri('ord-ec-codice_fiscale',
        '&#128247; Leggi codice fiscale', 'Inquadra il <strong>codice a barre sul retro della tessera sanitaria</strong> dentro il riquadro largo (meglio con il telefono in orizzontale).', ordScanCodiceFiscale, true));
    // v8.8.0: finestra "Nuovo cliente in EASY"
    document.getElementById('ord-ec-close').addEventListener('click', ordEasyChiudi);
    document.getElementById('ord-ec-annulla').addEventListener('click', ordEasyChiudi);
    document.getElementById('ord-ec-manda').addEventListener('click', ordEasyManda);
    ['codice_fiscale', 'partita_iva'].forEach(k => ordEasyCampo(k).addEventListener('change', ordEasyControllaDoppi));
    ordEasyCampo('citta').addEventListener('input', ordEcCittaCambiata);
    document.getElementById('ord-ec-cap-sugg').addEventListener('mousedown', (e) => {
        const b = e.target.closest('[data-ec-cap]');
        if (!b) return;
        e.preventDefault();
        ordEcScegliCap(b.dataset.ecCap);
    });
    document.getElementById('ord-ec-simili').addEventListener('click', (e) => {
        const b = e.target.closest('[data-ec-usa]');
        const c = b ? ordEasyDoppi[parseInt(b.dataset.ecUsa, 10)] : null;
        if (!c) return;
        const ctx = ordEasyContesto;
        ordEasyContesto = null;
        ordEasyChiudi();
        if (ctx) { if (ctx.onUsa) ctx.onUsa(c); return; }
        ordCliScegliEasy(c);
    });
    document.getElementById('ord-sconto').addEventListener('input', ordAggiornaTotale);
    // v9.8.0: consegna a domicilio
    document.getElementById('ord-domicilio-si').addEventListener('change', (e) => ordConsegnaSpunta(e.target.checked));
    document.getElementById('ord-domicilio-importo').addEventListener('input', (e) => ordConsegnaPrezzoScritto(e.target.value));
    document.getElementById('ord-domicilio-dest-si').addEventListener('change', (e) => ordConsegnaDestSpunta(e.target.checked));
    document.getElementById('ord-domicilio-via').addEventListener('input', (e) => ordConsegnaDestCampo('destVia', e.target.value));
    document.getElementById('ord-domicilio-paese').addEventListener('input', (e) => ordConsegnaDestCampo('destPaese', e.target.value));
    document.getElementById('ord-domicilio-nota').addEventListener('click', (e) => { if (e.target.closest('#ord-domicilio-usa')) ordConsegnaUsaTariffa(); });
    document.getElementById('ord-indirizzo').addEventListener('input', ordConsegnaAggiorna);
    document.getElementById('ord-domicilio-info').addEventListener('click', (e) => {
        const chiusa = document.getElementById('ord-domicilio-guida').classList.toggle('hidden');
        e.currentTarget.classList.toggle('attivo', !chiusa);
        e.currentTarget.setAttribute('aria-expanded', String(!chiusa));
    });
    document.getElementById('ord-pagato').addEventListener('change', ordAggiornaTotale);
    document.getElementById('ord-saldo-data').addEventListener('change', ordAggiornaTotale);
    document.getElementById('ord-consegnato').addEventListener('change', (e) => {
        document.getElementById('ord-consegnato-data-box').classList.toggle('hidden', !e.target.checked);
        if (e.target.checked && !document.getElementById('ord-consegnato-data').value) document.getElementById('ord-consegnato-data').value = ordOggiISO();
    });
    Object.keys(ORD_CAMPI_METODO).forEach(id => document.getElementById(id).addEventListener('change', ordAggiornaTotale));
    const righe = document.getElementById('ord-righe');
    righe.addEventListener('input', ordCampoRigaCambiato);
    righe.addEventListener('change', ordCampoRigaCambiato);
    righe.addEventListener('click', (e) => {
        // v8.5.2: riga libera, cambia il segno del prezzo (+ / -)
        const sg = e.target.closest('[data-segno]');
        if (sg) {
            const i = parseInt(sg.dataset.segno, 10);
            const r = ordFormRighe[i];
            const inp = document.querySelector('#ord-righe [data-campo="unitario"][data-i="' + i + '"]');
            if (!r || !inp) return;
            const n = listinoParseNumero(inp.value);
            if (typeof n === 'number' && !isNaN(n) && n !== 0) {
                inp.value = listinoNumeroPerForm(-n);
                ordCampoRigaCambiato({ target: inp, type: 'input' });
            } else {
                // campo vuoto: mette il meno davanti, poi si scrivono le cifre
                const v = String(inp.value || '').trim();
                inp.value = v.charAt(0) === '-' ? v.slice(1) : '-' + v;
                inp.focus();
            }
            return;
        }
        const b = e.target.closest('[data-togli]');
        if (!b) return;
        ordFormRighe.splice(parseInt(b.dataset.togli, 10), 1);
        ordRenderFormRighe();
    });
    document.getElementById('ord-salva').addEventListener('click', ordSalva);
    document.getElementById('ord-annulla-form').addEventListener('click', ordSvuotaModulo);
    const btnNuovoListino = document.getElementById('ord-btn-nuovo-listino');   // v8.14.2: tolto dal modulo
    if (btnNuovoListino) btnNuovoListino.addEventListener('click', () => {
        if (typeof openListinoEdit === 'function') openListinoEdit(null);
    });

    // Firma
    // v8.12.0: firme con il pulsante e la finestra grande
    ordFirmaPadCollega();
    ordFirmaRender(ordFirme.vendita);
    ordFirmaRender(ordFirme.installazione);
    ['ord-firma-box', 'ord-firma2-box'].forEach(id => document.getElementById(id).addEventListener('click', (e) => {
        const apri = e.target.closest('[data-firma-apri]');
        const canc = e.target.closest('[data-firma-cancella]');
        if (apri) ordFirmaApri(ordFirme[apri.dataset.firmaApri]);
        else if (canc) ordFirmaPulisciUna(ordFirme[canc.dataset.firmaCancella]);
    }));
    document.getElementById('ord-pad-conferma').addEventListener('click', ordFirmaPadConferma);
    document.getElementById('ord-pad-cancella').addEventListener('click', ordFirmaPadCancella);
    document.getElementById('ord-pad-annulla').addEventListener('click', ordFirmaChiudiPad);
    document.getElementById('ord-senza-installazione').addEventListener('change', ordAggiornaSenzaInstallazione);
    window.addEventListener('resize', () => {
        if (!document.getElementById('section-ordini-clienti').classList.contains('hidden')) ordFirmaAdatta();
    });

    // Prova collegamento Drive
    document.getElementById('ord-prova-drive').addEventListener('click', ordProvaDrive);
    document.getElementById('ord-report').addEventListener('click', () => ordReport().catch(e => showCustomAlert('Errore nel report:<br>' + macEsc(e.message || e), 'Errore', '&#10060;')));   // v8.10.8

    // Bozza ordine (barra nel listino e riquadro negli ordini)
    document.addEventListener('click', (e) => {
        const b = e.target.closest('[data-bozza]');
        if (!b) return;
        const inListino = !!b.closest('#listino-bozza-bar');
        if (b.dataset.bozza === 'svuota') ordBozzaSvuota(true);
        else if (b.dataset.bozza === 'usa') { if (inListino) ordBozzaApriOrdine(); else ordBozzaUsa(); }
    });

    // Correggi lo stato
    document.getElementById('ord-corr-close').addEventListener('click', () => ordChiudiCorreggiStato(true));
    document.getElementById('ord-corr-annulla').addEventListener('click', () => ordChiudiCorreggiStato(true));
    document.getElementById('ord-corr-salva').addEventListener('click', ordSalvaCorreggiStato);

    // Dettaglio
    document.getElementById('ord-dettaglio-close').addEventListener('click', ordChiudiDettaglio);
    document.getElementById('ord-dettaglio-chiudi').addEventListener('click', ordChiudiDettaglio);
    document.getElementById('ord-dettaglio-modal').addEventListener('click', (e) => {
        const b = e.target.closest('[data-ord-azione]');
        if (b) ordAzione(b.dataset.ordAzione, b);
    });
});

window.openOrdiniClienti = openOrdiniClienti;
window.ordAggiungiAcconto = ordAggiungiAcconto;
window.ordTogliAcconto = ordTogliAcconto;
window.ordAccontoCampo = ordAccontoCampo;
window.pdfApriInScheda = pdfApriInScheda;
window.pdfCreaDaHtml = pdfCreaDaHtml;
window.ordAggiornaPdfOrdini = ordAggiornaPdfOrdini;
window.ordBozzaAggiungi = ordBozzaAggiungi;
window.ordBozzaAggiorna = ordBozzaAggiorna;
window.ordBozzaRender = ordBozzaRender;
window.ordNumeroDiPezzo = ordNumeroDiPezzo;
