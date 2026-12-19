// ========================================
// INVENTARIO MACCHINE - FUNZIONI DEDICATE (fase 1)
// ----------------------------------------
// Sezione dentro MAGAZZINO. Collegato al Listino Agrimacch: ogni macchina fisica e' una riga di
// macchine_pezzi legata a un articolo di listino_articoli.
// - Inventario: stesse colonne/suddivisione del listino (senza prezzi e note prezzi)
// - Quaderno: riproduce il quadernone cartaceo (divisori per marchio,
//   quadratini colorati + nome cliente)
// - Carico macchine: con assegnazione automatica ai clienti in attesa
// - Set: composizione dei set (macchina + batteria + caricatore...)
// - Movimenti: registro di tutte le operazioni
// - Nel Listino Agrimacch compare in piccolo "in casa N" (solo per chi
//   puo' gestire l'inventario macchine)
// Tabelle Supabase: macchine_pezzi, macchine_composizione, macchine_movimenti
// Usa le funzioni di utilita' di listino-functions.js (listinoEsc, ...)
// ========================================

// Inventario Macchine e Ordini Clienti.
// false = SOLO ADMIN (per ora, finche' le sezioni sono in prova): agli operatori spariscono le card,
//         le sezioni, il carrello "bozza ordine" e il conteggio macchine nel listino.
// true  = admin E operatori (stessi permessi), mai i tecnici.
// Su Supabase la funzione puo_gestire_macchine() accetta gia' admin e operatori (supabase/macchine-operatori.sql).
const MACCHINE_PER_OPERATORI = true;   // dal 2/11/2026 (con supabase/macchine-operatori.sql eseguito)

let macPezzi = [];              // tutti i pezzi
// Ordini al fornitore (libro Ordini Macchine): tabelle macchine_of_ordini / macchine_of_sezioni
let macOrdiniFornitore = [];    // { id, marchio, sezione_id, data, operatore, consegna, note }
let macOfSezioni = [];          // { id, marchio, nome, note, chiusa }
let macOfPronto = false;        // false = script ordini-macchine-setup.sql non ancora eseguito
let macOrdiniDate = {};         // id ordine cliente -> data (per dare le macchine in arrivo al primo che le ha ordinate)
let macOrdiniInfo = {};         // id ordine cliente -> { id, data, numero, anno, annullato_at }
let macRigheMontaggio = {};     // id riga ordine cliente -> 'MONTATA' / 'SCATOLA' (vuoto = non indicato)
let macArrivi = null;           // macchine arrivate nel carico in corso (per il report: da montare / in scatola / in casa)

// Montata / in scatola nelle righe degli ordini e report del carico: admin e operatori (dal 9/11/2026).
// Serve supabase/ordini-montaggio.sql
const MAC_MONTAGGIO_RUOLI = ['admin', 'operatore'];
// "Arrivata al posto di..." nel Carico macchine (modello diverso da quello ordinato): admin e operatori (dal 9/11/2026)
const MAC_SOSTITUZIONE_RUOLI = ['admin', 'operatore'];
let macComposizione = [];       // righe { set_id, componente_id, quantita }
let macCaricato = false;
let macMovimenti = [];
let macMovimentiCaricati = false;
let macSearchTimeout = null;
// Ordini clienti il cui PDF va rifatto (es. e' arrivata la matricola di una macchina ordinata)
const macOrdiniDaAggiornare = new Set();

// Stati (i colori del quadernone)
const MAC_STATI = {
    DA_ORDINARE: { etichetta: 'Da ordinare', classe: 'st-daordinare', aiuto: 'quadrato bianco + nome' },
    ORDINATA:    { etichetta: 'Ordinata',    classe: 'st-ordinata',   aiuto: 'bianco con l\'angolino <span class="cw-n">verde</span><span class="cw-d">blu</span> + nome (senza nome = in arrivo libera, es. prestagionale)' },
    IN_CASA:     { etichetta: 'In casa',     classe: 'st-incasa',     aiuto: '<span class="cw-n">verde</span><span class="cw-d">blu</span>: con nome assegnata, senza nome disponibile' },
    CONSEGNATA:  { etichetta: 'Consegnata',  classe: 'st-consegnata', aiuto: '<span class="cw-n">verde</span><span class="cw-d">blu</span> con la croce' }
};
const MAC_ORDINE_STATI = ['DA_ORDINARE', 'ORDINATA', 'IN_CASA', 'CONSEGNATA'];
const MAC_MAX_QTA = 50;

// dic 2026: macchina in SCONTO MERCE (data gratis dal fornitore): netto 0, quadratino con il buco bianco.
// Colonna macchine_pezzi.sconto_merce (supabase/macchine-sconto-merce.sql): se manca, la funzione resta spenta.
function macScontoPronto() {
    return macPezzi.some(p => Object.prototype.hasOwnProperty.call(p, 'sconto_merce'));
}

// v8.4.0: macchina in conto esposizione presso un collaboratore (resta nostra, non vendibile)
function macInEsposizione(p) {
    return !!(p && p.stato === 'IN_CASA' && !p.cliente && p.esposizione_id);
}
function macEspNome(p) {
    const c = p && typeof macCollaboratori !== 'undefined' ? macCollaboratori.find(x => x.id === p.esposizione_id) : null;
    return c ? c.nome : 'COLLABORATORE';
}

// Parole che fanno pensare a un set nel listino
const MAC_REGEX_SET = /\b(SET|KIT|CPL|COMPLET[AOE])\b/;
// v9.6.8: anche "+AS2+AL1", "+2xAK20", "+AP300" (batterie/caricatori nel nome, es. Stihl) e K2 / K4 in fondo al modello (altri fornitori)
const MAC_REGEX_SET_ALTRO = /\+\s*\d*\s*X?\s*A[KLSPR]\s*\d|(^|[\s\d])K[2-9]\b/i;
function macSembraSet(testo) {
    const t = String(testo || '').toUpperCase();
    return MAC_REGEX_SET.test(t) || MAC_REGEX_SET_ALTRO.test(t);
}

// ========================================
// PERMESSI E UTILITA'
// ========================================
function macPuoGestire() {
    return currentUserRole === 'admin' || (MACCHINE_PER_OPERATORI && currentUserRole === 'operatore');
}

// Linguette del quaderno di colori diversi (v8.3.0). Ogni marchio prende il colore dal suo nome
// (cosi' non cambia quando arrivano marchi nuovi); se la linguetta prima ha lo stesso colore
// passa al successivo, cosi' due linguette vicine non sono mai uguali. [sfondo chiaro, colore forte]
const MAC_COLORI_DIVISORI = [
    ['#fef08a', '#ca8a04'], ['#fed7aa', '#ea580c'], ['#fecaca', '#dc2626'], ['#fbcfe8', '#db2777'],
    ['#e9d5ff', '#9333ea'], ['#bfdbfe', '#2563eb'], ['#a5f3fc', '#0e7490'], ['#bbf7d0', '#15803d'],
    ['#e7d3c1', '#92400e'], ['#e2e8f0', '#475569']
];
function macColoreIndice(marchio) {
    const t = String(marchio || '').trim().toUpperCase();
    let h = 0;
    for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0;
    return h % MAC_COLORI_DIVISORI.length;
}
// marchi: tutti i marchi delle linguette, nell'ordine in cui si vedono -> { marchio: 'style' }
function macColoriDivisori(marchi) {
    const out = {};
    let prima = -1;
    marchi.forEach(m => {
        let k = macColoreIndice(m);
        if (k === prima) k = (k + 1) % MAC_COLORI_DIVISORI.length;
        prima = k;
        const c = MAC_COLORI_DIVISORI[k];
        out[m] = '--div-sfondo:' + c[0] + ';--div-forte:' + c[1];
    });
    return out;
}

function macEsc(v) { return listinoEsc(v); }

function macArticolo(id) {
    return listinoArticoli.find(a => a.id === id) || null;
}

function macNome(a) {
    if (!a) return 'ARTICOLO NON TROVATO';
    return [a.marchio, a.modello, a.note].filter(Boolean).join(' ') || 'ARTICOLO';
}

function macNomeHtml(a) {
    if (!a) return '<em>Articolo non trovato</em>';
    return '<span class="mac-marchio">' + listinoVal(a.marchio) + '</span> <strong>' + listinoVal(a.modello || a.note) + '</strong>' +
        (a.modello && a.note ? ' <span class="mac-art-note">' + macEsc(a.note) + '</span>' : '');
}

function macData(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getFullYear()).slice(-2);
}

function macDataOra(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    return macData(iso) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function macUtente() {
    return currentUser ? currentUser.email : null;
}

function macChi(email) {
    if (!email) return '-';
    if (typeof userInitials === 'object' && userInitials[email]) return userInitials[email];
    return String(email).split('@')[0].toUpperCase();
}

function macEuro(n) {
    return listinoFormatEuro(n);
}

function macSessione(nome, valore) {
    if (valore === undefined) return sessionStorage.getItem(nome);
    if (valore === null) sessionStorage.removeItem(nome);
    else sessionStorage.setItem(nome, valore);
}

// ========================================
// CARICAMENTO DATI
// ========================================
async function macFetchAll(tabella, colonnaOrdine) {
    let tutti = [];
    let da = 0;
    const blocco = 1000;
    while (true) {
        const { data, error } = await supabaseClient
            .from(tabella)
            .select('*')
            .order(colonnaOrdine, { ascending: true })
            .range(da, da + blocco - 1);
        if (error) throw error;
        tutti = tutti.concat(data || []);
        if (!data || data.length < blocco) break;
        da += blocco;
    }
    return tutti;
}

// v8.19.0: i caricamenti partono INSIEME (prima uno dopo l'altro): stessi dati, meno attesa.
// macEspCarica e macCaricaOrdiniFornitore gestiscono da sole i loro errori (come prima);
// un errore su macchine / composizione blocca il caricamento come prima.
// Se un caricamento e' gia' in corso (es. listino e sezione aperti insieme), si aspetta quello invece di rifarlo.
let macCaricaInCorso = null;
function macCaricaDati() {
    if (macCaricaInCorso) return macCaricaInCorso;
    macCaricaInCorso = macCaricaDatiAdesso().finally(() => { macCaricaInCorso = null; });
    return macCaricaInCorso;
}
async function macCaricaDatiAdesso() {
    const [pezzi, comp] = await Promise.all([
        macFetchAll('macchine_pezzi', 'id'),
        macFetchAll('macchine_composizione', 'set_id'),
        (typeof macEspCarica === 'function') ? macEspCarica() : Promise.resolve(),
        macCaricaOrdiniFornitore()
    ]);
    macPezzi = pezzi;
    macComposizione = comp;
    macCaricato = true;
}

// Ordini al fornitore + date degli ordini clienti (leggero: solo id e data, niente firme).
// Se le tabelle non ci sono ancora (script non eseguito) l'app funziona come prima.
async function macCaricaOrdiniFornitore() {
    try {
        let date = [];
        let da = 0;
        while (true) {
            const { data, error } = await supabaseClient.from('macchine_ordini').select('id, data, numero, anno, annullato_at')
                .order('id', { ascending: true }).range(da, da + 999);
            if (error) throw error;
            date = date.concat(data || []);
            if (!data || data.length < 1000) break;
            da += 1000;
        }
        const mappa = {};
        const info = {};
        date.forEach(o => { mappa[o.id] = o.data; info[o.id] = o; });
        macOrdiniDate = mappa;
        macOrdiniInfo = info;
    } catch (e) {
        console.warn('Date ordini clienti non lette:', e.message || e);
    }
    // Montata / in scatola delle righe degli ordini (se la colonna non c'e' ancora: niente)
    try {
        let righe = [];
        let da = 0;
        while (true) {
            const { data, error } = await supabaseClient.from('macchine_ordini_righe').select('id, montaggio')
                .not('montaggio', 'is', null).order('id', { ascending: true }).range(da, da + 999);
            if (error) throw error;
            righe = righe.concat(data || []);
            if (!data || data.length < 1000) break;
            da += 1000;
        }
        const m = {};
        righe.forEach(r => { m[r.id] = r.montaggio; });
        macRigheMontaggio = m;
    } catch (e) {
        macRigheMontaggio = {};
    }
    try {
        macOrdiniFornitore = await macFetchAll('macchine_of_ordini', 'id');
        macOfSezioni = await macFetchAll('macchine_of_sezioni', 'id');
        macOfPronto = true;
    } catch (e) {
        macOrdiniFornitore = [];
        macOfSezioni = [];
        macOfPronto = false;
    }
}

// ========================================
// ORDINI AL FORNITORE (condivisi da quaderno, ordini clienti e libro Ordini Macchine)
// ========================================
function macOf(id) {
    return id ? macOrdiniFornitore.find(o => o.id === id) || null : null;
}

function macOfSezione(id) {
    return id ? macOfSezioni.find(s => s.id === id) || null : null;
}

function macOfNomeSezione(o) {
    const s = o ? macOfSezione(o.sezione_id) : null;
    return s ? s.nome : 'ORDINI NORMALE';
}

function macDataCorta(iso) {
    if (!iso) return '';
    const p = String(iso).slice(0, 10).split('-');
    return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0].slice(2) : iso;
}

// "Ordinata il 07/11/26 DZ - OPG - CONSEGNA GENNAIO 2027" (vuoto se non c'e' l'ordine al fornitore)
function macOfTesto(p, conSezione) {
    const o = p ? macOf(p.ordine_fornitore_id) : null;
    if (!o) return '';
    const sez = macOfSezione(o.sezione_id);
    return 'Ordinata il ' + macDataCorta(o.data) + ' ' + (o.operatore || '') +
        (conSezione !== false && sez ? ' - ' + sez.nome : '') +
        (o.consegna ? ' - ' + o.consegna : '');
}

// Data dell'ordine cliente di una macchina (per l'ordine di arrivo: chi ha ordinato prima)
function macDataAttesa(p) {
    const d = p.ordine_id ? macOrdiniDate[p.ordine_id] : null;
    return String(d || p.created_at || '9999').slice(0, 10);
}

function macConfrontaAttesa(x, y) {
    const a = macDataAttesa(x), b = macDataAttesa(y);
    if (a !== b) return a < b ? -1 : 1;
    return x.id - y.id;
}

// Data dell'ordine al fornitore (le macchine ordinate prima arrivano prima)
function macDataOf(p) {
    const o = macOf(p.ordine_fornitore_id);
    return o ? String(o.data) : '0000';
}

function macConfrontaOf(x, y) {
    const a = macDataOf(x), b = macDataOf(y);
    if (a !== b) return a < b ? -1 : 1;
    return x.id - y.id;
}

// Iniziali dell'utente collegato (per firmare gli ordini al fornitore)
function macIniziali() {
    return macChi(macUtente());
}

// Segna come ORDINATE al fornitore delle macchine (DA ORDINARE con cliente, o nuove senza cliente).
// Crea un ordine al fornitore per ogni marchio. dati: { data, operatore, sezione_id, consegna, note, dettaglio }
// Ritorna gli ordini al fornitore creati.
async function macSegnaOrdinate(pezzi, dati) {
    if (!macOfPronto) throw new Error('Manca lo script supabase/ordini-macchine-setup.sql su Supabase');
    const adesso = new Date().toISOString();
    const utente = macUtente();
    const perMarchio = {};
    pezzi.forEach(p => {
        const a = macArticolo(p.articolo_id);
        const m = (a && a.marchio) || 'SENZA MARCHIO';
        (perMarchio[m] = perMarchio[m] || []).push(p);
    });
    const creati = [];
    const log = [];
    for (const marchio of Object.keys(perMarchio)) {
        const riga = {
            marchio: marchio, sezione_id: dati.sezione_id || null, data: dati.data, operatore: dati.operatore,
            consegna: dati.consegna || null, note: dati.note || null, created_by: utente, updated_by: utente
        };
        if (dati.gruppo) riga.gruppo = dati.gruppo;   // v8.3.0: ordini fatti insieme allo stesso fornitore (uno per marchio)
        const { data: of, error } = await supabaseClient.from('macchine_of_ordini').insert([riga]).select('*').single();
        if (error) throw error;
        macOrdiniFornitore.push(of);
        creati.push(of);
        const etichetta = 'ORDINE FORNITORE ' + macDataCorta(of.data) + ' ' + of.operatore + (dati.sezione_id ? ' - ' + macOfNomeSezione(of) : '') +
            (of.consegna ? ' - ' + of.consegna : '');
        for (const p of perMarchio[marchio]) {
            const agg = { stato: 'ORDINATA', ordine_fornitore_id: of.id, updated_at: adesso, updated_by: utente };
            const { error: e2 } = await supabaseClient.from('macchine_pezzi').update(agg).eq('id', p.id);
            if (e2) throw e2;
            const prima = p.stato;
            Object.assign(p, agg);
            log.push({ pezzo_id: p.id, articolo_id: p.articolo_id, tipo: 'ORDINE', stato_prima: prima, stato_dopo: 'ORDINATA',
                cliente: p.cliente, matricola: p.matricola, netto: p.netto_carico,
                dettaglio: (dati.dettaglio ? dati.dettaglio + ' - ' : '') + etichetta });
        }
    }
    await macRegistra(log);
    return creati;
}

// ========================================
// MONTATA / IN SCATOLA E REPORT DEL CARICO
// ========================================
function macPuoMontaggio() {
    return MAC_MONTAGGIO_RUOLI.includes(currentUserRole);
}

const MAC_MONTAGGIO = {
    MONTATA: { breve: 'montata', testo: 'Montata pronta all\'uso' },
    SCATOLA: { breve: 'in scatola', testo: 'In scatola' }
};

function macMontaggioDi(p) {
    return p && p.ordine_riga_id ? (macRigheMontaggio[p.ordine_riga_id] || null) : null;
}

// ---------- DDT del fornitore (v8.6.0) ----------
// Sulle macchine caricate: ddt_numero e ddt_data (supabase/macchine-ddt.sql). Facoltativo.
function macDdtTesto(numero, data) {
    if (!numero) return '';
    return 'DDT ' + numero + (data ? ' del ' + macDataCorta(data) : '');
}

function macDdtDiPezzo(p) {
    return p ? macDdtTesto(p.ddt_numero, p.ddt_data) : '';
}

// ---------- Carico verso EASY (v8.9.0) ----------
// Ogni macchina caricata PER UN CLIENTE diventa una richiesta in easy_coda (tipo CARICO); il ponte la manda a EASY (POST /erp/coda).
// Anche quando un ordine prende una macchina gia' in casa (richiesta "per il cliente", vedi ordini-functions.js).
// v8.10.9: le macchine caricate per il magazzino (senza cliente) NON vanno piu' a EASY: la matricola parte solo
// quando la macchina e' venduta con un ordine.
// id_cliente lo mette la funzione server-ponte al momento dell'invio (cliente EASY dell'ordine).
let macEasyNonDisponibile = false;

function macEasyDatiPezzo(p) {
    const a = macArticolo(p.articolo_id);
    const dati = {
        codice_articolo: a ? String(a.codice_articolo || a.modello || '').trim() : '',
        descrizione_articolo: a ? macNome(a) : '',
        serial_number: p.matricola || null,
        // prezzo di vendita IVA esclusa (listino vendite / 1,22). Per il cliente lo sostituisce la funzione
        // server-ponte con quello della riga dell'ordine.
        prezzo: null
    };
    const vendita = (a && typeof ordPrezzoUnitario === 'function') ? ordPrezzoUnitario(a) : null;
    if (vendita !== null && vendita !== undefined && !isNaN(Number(vendita))) dati.prezzo = Math.round(Number(vendita) / 1.22 * 100) / 100;
    Object.keys(dati).forEach(k => { if (dati[k] === null || dati[k] === '') delete dati[k]; });
    return dati;
}

// Mette in coda le macchine (una richiesta per macchina; se c'e' gia' non la rifa'). Restituisce quante ne ha messe.
async function macEasyAccoda(pezzi) {
    if (macEasyNonDisponibile || typeof supabaseClient === 'undefined') return 0;
    let messe = 0;
    for (const p of pezzi || []) {
        if (!p || !p.id) continue;
        if (!p.cliente) continue;   // v8.10.9: solo macchine vendute a un cliente (niente carichi a magazzino)
        const { error } = await supabaseClient.from('easy_coda').insert([{
            tipo: 'CARICO', dati: macEasyDatiPezzo(p), pezzo_id: p.id, ordine_id: p.ordine_id || null,
            per_cliente: true, created_by: macUtente()
        }]);
        if (!error) { messe++; continue; }
        if (error.code === '23505') continue;   // richiesta gia' fatta per questa macchina
        if (/easy_coda|pezzo_id|per_cliente|42P01|PGRST20/i.test((error.code || '') + ' ' + (error.message || ''))) {
            macEasyNonDisponibile = true;   // script non ancora eseguito: il carico funziona lo stesso
            console.warn('Carico verso EASY non attivo:', error.message);
            return messe;
        }
        console.warn('Richiesta EASY non salvata per la macchina ' + p.id + ':', error.message);
    }
    return messe;
}

// v8.9.x: report del carico con marca e descrizione completa (attrezzo + modello + note)
function macArrDescr(a) {
    if (!a) return 'ARTICOLO NON TROVATO';
    return [a.attrezzo, a.modello, a.note].filter(Boolean).join(' ') || 'ARTICOLO';
}
function macArrMarca(a) {
    return a && a.marchio ? a.marchio : '';
}
function macArrNomeHtml(a) {
    if (!a) return '<em>Articolo non trovato</em>';
    return (a.marchio ? '<span class="mac-marchio">' + macEsc(a.marchio) + '</span> ' : '') + '<strong>' + macEsc(macArrDescr(a)) + '</strong>';
}

// Inizio di un carico: da qui macCaricaPezzi annota cosa arriva e a chi
function macArriviInizia() {
    macArrivi = { clienti: [], liberi: [] };
}

// Fine del carico: apre il report (solo per chi vede montata / in scatola)
// v8.6.0: con il DDT del fornitore: colonna DDT e "Riepilogo per DDT" (macchine accorpate per bolla)
function macArriviMostra() {
    const a = macArrivi;
    macArrivi = null;
    if (!a || !macPuoMontaggio() || (a.clienti.length === 0 && a.liberi.length === 0)) return;
    macArriviUltimo = a;
    const gruppi = macArriviGruppi(a);
    const conDdt = gruppi.perDdt.some(d => d.ddt);
    const riga = x => '<tr><td>' + macEsc(x.pezzo.cliente || '') + (x.ordine ? ' <small>(' + x.ordine + ')</small>' : '') + '</td>' +
        '<td>' + macArrNomeHtml(x.art) + (x.setArt ? ' <small>(' + macEsc(macNome(x.setArt)) + ')</small>' : '') + '</td>' +
        '<td>' + macEsc(x.pezzo.matricola || '') + '</td>' + (conDdt ? '<td>' + macEsc(x.ddt || '') + '</td>' : '') + '</tr>';
    const tabella = (lista) => '<div class="table-container"><table class="listino-table mac-arr-tab"><thead><tr><th>Cliente</th><th>Macchina</th><th>Matricola</th>' +
        (conDdt ? '<th>DDT</th>' : '') + '</tr></thead><tbody>' + lista.map(riga).join('') + '</tbody></table></div>';
    let html = '';
    html += '<h4 class="mac-arr-titolo mac-arr-montare">&#128295; Da montare (' + gruppi.montare.length + ')</h4>' +
        (gruppi.montare.length ? tabella(gruppi.montare) : '<p class="mac-aiuto">Nessuna.</p>');
    html += '<h4 class="mac-arr-titolo mac-arr-scatola">&#128230; Da tenere in scatola (' + gruppi.scatola.length + ')</h4>' +
        (gruppi.scatola.length ? tabella(gruppi.scatola) : '<p class="mac-aiuto">Nessuna.</p>');
    if (gruppi.nonIndicato.length) {
        html += '<h4 class="mac-arr-titolo">&#10067; Per un cliente, montaggio non indicato nell\'ordine (' + gruppi.nonIndicato.length + ')</h4>' + tabella(gruppi.nonIndicato);
    }
    html += '<h4 class="mac-arr-titolo mac-arr-casa">&#127968; In casa, disponibili (' + gruppi.totLiberi + ')</h4>' +
        (gruppi.liberi.length ? '<ul class="mac-arr-liberi">' + gruppi.liberi.map(x => '<li><strong>' + x.n + '</strong> ' + macArrNomeHtml(x.art) +
            (x.matricole.length ? ' <small>matr. ' + x.matricole.map(macEsc).join(', ') + '</small>' : '') +
            (conDdt && x.ddt ? ' <small class="mac-arr-ddt">' + macEsc(x.ddt) + '</small>' : '') + '</li>').join('') + '</ul>'
            : '<p class="mac-aiuto">Nessuna: sono andate tutte ai clienti.</p>');
    if (conDdt) {
        html += '<h4 class="mac-arr-titolo mac-arr-ddt-titolo">&#128196; Riepilogo per DDT</h4>' + gruppi.perDdt.map(d =>
            '<div class="mac-arr-ddt-blocco"><div class="mac-arr-ddt-testa"><strong>' + macEsc(d.ddt || 'Senza DDT') + '</strong> &middot; ' +
                d.tot + (d.tot === 1 ? ' pezzo' : ' pezzi') + '</div>' +
            '<ul class="mac-arr-liberi">' + d.voci.map(v => '<li><strong>' + v.n + '</strong> ' + macArrNomeHtml(v.art) +
                (v.setArt ? ' <small>(' + macEsc(macNome(v.setArt)) + ')</small>' : '') +
                (v.matricole.length ? ' <small>matr. ' + v.matricole.map(macEsc).join(', ') + '</small>' : '') +
                (v.cliente ? ' <small>&#128100; ' + macEsc(v.cliente) + '</small>' : '') + '</li>').join('') + '</ul></div>'
        ).join('');
    }
    document.getElementById('mac-arr-corpo').innerHTML = html;
    document.getElementById('mac-arr-modal').classList.remove('hidden');
}
let macArriviUltimo = null;

function macArriviGruppi(a) {
    const montare = [], scatola = [], nonIndicato = [];
    a.clienti.forEach(x => {
        const m = macMontaggioDi(x.pezzo);
        const o = x.pezzo.ordine_id ? macOrdiniInfo[x.pezzo.ordine_id] : null;
        x.ordine = o ? o.numero + '/' + o.anno : '';
        if (m === 'MONTATA') montare.push(x);
        else if (m === 'SCATOLA') scatola.push(x);
        else nonIndicato.push(x);
    });
    // Disponibili: stesso modello e stesso DDT = una riga
    const per = {};
    const chiavi = [];
    a.liberi.forEach(x => {
        const k = x.art.id + '|' + (x.ddt || '');
        if (!per[k]) { per[k] = { art: x.art, n: 0, matricole: [], ddt: x.ddt || '' }; chiavi.push(k); }
        per[k].n += x.n;
        x.matricole.forEach(m => { if (m) per[k].matricole.push(m); });
    });
    const ordineArt = listinoOrdina(chiavi.map(k => per[k].art).filter((art, i, l) => l.indexOf(art) === i));
    const liberi = [];
    ordineArt.forEach(art => chiavi.filter(k => per[k].art === art).forEach(k => liberi.push(per[k])));
    // Riepilogo per DDT (nell'ordine in cui sono stati caricati; "senza DDT" in fondo)
    const ddtMappa = {};
    const ddtOrdine = [];
    const voceDdt = (ddt) => {
        if (!ddtMappa[ddt]) { ddtMappa[ddt] = { ddt: ddt, tot: 0, voci: [] }; ddtOrdine.push(ddt); }
        return ddtMappa[ddt];
    };
    a.clienti.concat(a.liberi).forEach(x => voceDdt(x.ddt || ''));
    a.clienti.forEach(x => {
        const d = voceDdt(x.ddt || '');
        d.voci.push({ n: 1, art: x.art, setArt: x.setArt, matricole: x.pezzo.matricola ? [x.pezzo.matricola] : [], cliente: x.pezzo.cliente || '' });
        d.tot += 1;
    });
    liberi.forEach(x => {
        const d = voceDdt(x.ddt || '');
        d.voci.push({ n: x.n, art: x.art, setArt: null, matricole: x.matricole, cliente: '' });
        d.tot += x.n;
    });
    const perDdt = ddtOrdine.filter(k => k).concat(ddtOrdine.filter(k => !k)).map(k => ddtMappa[k]);
    return { montare, scatola, nonIndicato, liberi, totLiberi: liberi.reduce((t, x) => t + x.n, 0), perDdt };
}

function macArriviStampa() {
    const a = macArriviUltimo;
    if (!a || typeof rptCreaPdfBlob !== 'function') return;
    const g = macArriviGruppi(a);
    const conDdt = g.perDdt.some(d => d.ddt);
    const righe = lista => lista.map(x => {
        const r = [macEsc(x.pezzo.cliente || ''), x.ordine, macEsc(macArrMarca(x.art)), macEsc(macArrDescr(x.art)) + (x.setArt ? ' (' + macEsc(macNome(x.setArt)) + ')' : ''), macEsc(x.pezzo.matricola || '')];
        if (conDdt) r.push(macEsc(x.ddt || ''));
        return r;
    });
    const col = conDdt
        ? [{ t: 'Cliente', w: '20%' }, { t: 'Ordine' }, { t: 'Marca', w: '11%' }, { t: 'Macchina', w: '32%' }, { t: 'Matricola' }, { t: 'DDT' }]
        : [{ t: 'Cliente', w: '24%' }, { t: 'Ordine' }, { t: 'Marca', w: '12%' }, { t: 'Macchina', w: '38%' }, { t: 'Matricola' }];
    const sezioni = [
        { titolo: 'Da montare (' + g.montare.length + ')', colonne: col, righe: righe(g.montare) },
        { titolo: 'Da tenere in scatola (' + g.scatola.length + ')', colonne: col, righe: righe(g.scatola) }
    ];
    if (g.nonIndicato.length) sezioni.push({ titolo: 'Per un cliente, montaggio non indicato (' + g.nonIndicato.length + ')', colonne: col, righe: righe(g.nonIndicato) });
    sezioni.push({ titolo: 'In casa, disponibili (' + g.totLiberi + ')',
        colonne: conDdt ? [{ t: 'Pezzi', num: true }, { t: 'Marca', w: '12%' }, { t: 'Macchina', w: '42%' }, { t: 'Matricole' }, { t: 'DDT' }]
                        : [{ t: 'Pezzi', num: true }, { t: 'Marca', w: '12%' }, { t: 'Macchina', w: '50%' }, { t: 'Matricole' }],
        righe: g.liberi.map(x => {
            const r = [x.n, macEsc(macArrMarca(x.art)), macEsc(macArrDescr(x.art)), x.matricole.map(macEsc).join(', ')];
            if (conDdt) r.push(macEsc(x.ddt || ''));
            return r;
        }) });
    // v8.6.0: una sezione per ogni DDT, con le macchine accorpate (per spuntare la bolla)
    if (conDdt) {
        g.perDdt.forEach(d => sezioni.push({
            titolo: macEsc(d.ddt || 'Senza DDT') + ' (' + d.tot + (d.tot === 1 ? ' pezzo)' : ' pezzi)'),
            colonne: [{ t: 'Pezzi', num: true }, { t: 'Marca', w: '11%' }, { t: 'Macchina', w: '38%' }, { t: 'Matricole' }, { t: 'Cliente' }],
            righe: d.voci.map(v => [v.n, macEsc(macArrMarca(v.art)), macEsc(macArrDescr(v.art)) + (v.setArt ? ' (' + macEsc(macNome(v.setArt)) + ')' : ''),
                v.matricole.map(macEsc).join(', '), macEsc(v.cliente || '')])
        }));
    }
    const oggi = new Date();
    const kpi = [{ e: 'Da montare', v: g.montare.length }, { e: 'In scatola', v: g.scatola.length }, { e: 'In casa', v: g.totLiberi }];
    if (conDdt) kpi.push({ e: 'DDT', v: g.perDdt.filter(d => d.ddt).length });
    const doc = {
        titolo: 'Arrivo merce: cosa fare',
        sottotitolo: 'Carico del ' + String(oggi.getDate()).padStart(2, '0') + '/' + String(oggi.getMonth() + 1).padStart(2, '0') + '/' + oggi.getFullYear(),
        kpi: kpi,
        sezioni: sezioni
    };
    pdfApriInScheda(() => rptCreaPdfBlob(doc), 'ARRIVO MERCE ' + oggi.toISOString().slice(0, 10) + '.pdf');
}

// Riporta macchine ORDINATE a DA ORDINARE (es. il cliente ha fretta e il prestagionale arriva tardi).
// Con cliente: la macchina torna tra quelle da ordinare. Senza cliente (prestagionale libero): la riga si toglie.
// tieniPosto = true: la macchina resta ordinata al fornitore senza cliente (arrivera' libera,
// la prende il prossimo cliente); false = l'ordine non c'era davvero (es. segnato per sbaglio).
async function macRiportaDaOrdinare(pezzi, motivo, tieniPosto) {
    const adesso = new Date().toISOString();
    const utente = macUtente();
    const log = [];
    for (const p of pezzi) {
        const prima = macOfTesto(p) || 'ORDINATA';
        if (!p.cliente) {
            const { error } = await supabaseClient.from('macchine_pezzi').delete().eq('id', p.id);
            if (error) throw error;
            macPezzi = macPezzi.filter(x => x.id !== p.id);
            log.push({ pezzo_id: p.id, articolo_id: p.articolo_id, tipo: 'ORDINE', stato_prima: 'ORDINATA', stato_dopo: null,
                cliente: null, matricola: null, netto: null, dettaglio: (motivo ? motivo + ' - ' : '') + 'ORDINE FORNITORE - RIGA TOLTA (' + prima + ')' });
            continue;
        }
        const of = p.ordine_fornitore_id;
        const agg = { stato: 'DA_ORDINARE', ordine_fornitore_id: null, updated_at: adesso, updated_by: utente };
        const { error } = await supabaseClient.from('macchine_pezzi').update(agg).eq('id', p.id);
        if (error) throw error;
        Object.assign(p, agg);
        log.push({ pezzo_id: p.id, articolo_id: p.articolo_id, tipo: 'ORDINE', stato_prima: 'ORDINATA', stato_dopo: 'DA_ORDINARE',
            cliente: p.cliente, matricola: p.matricola, netto: p.netto_carico,
            dettaglio: (motivo ? motivo + ' - ' : '') + 'RIPORTATA DA ORDINARE (era: ' + prima + ')' });
        if (tieniPosto && of) {
            const { data, error: e2 } = await supabaseClient.from('macchine_pezzi').insert([{
                articolo_id: p.articolo_id, stato: 'ORDINATA', cliente: null, ordine_fornitore_id: of, updated_at: adesso, updated_by: utente
            }]).select('*').single();
            if (e2) throw e2;
            macPezzi.push(data);
            log.push({ pezzo_id: data.id, articolo_id: p.articolo_id, tipo: 'ORDINE', stato_prima: null, stato_dopo: 'ORDINATA',
                cliente: null, matricola: null, netto: null,
                dettaglio: (motivo ? motivo + ' - ' : '') + 'RESTA ORDINATA AL FORNITORE SENZA CLIENTE (ERA DI ' + p.cliente + ') - ' + prima });
        }
    }
    await macRegistra(log);
}

// Chiamata da loadListino(): carica i conteggi per i badge "in casa"
// Se le tabelle non esistono ancora o l'utente non e' autorizzato, nessun badge.
async function macCaricaPerListino() {
    if (!macPuoGestire()) return;
    try {
        await macCaricaDati();
    } catch (error) {
        console.warn('Inventario macchine non disponibile per il listino:', error.message);
        macCaricato = false;
    }
}

// ========================================
// CONTEGGI E SET
// ========================================
// venduti = vendute nell'anno solare in corso: consegnate con data di consegna da 1/1 a oggi
//           + in casa gia' assegnate a un cliente (non ancora consegnate, quindi senza data).
//           Le macchine ordinate o da ordinare per un cliente NON contano (non sono ancora arrivate).
function macAnnoCorrente() {
    return String(new Date().getFullYear());
}

function macConteggi(articoloId) {
    const c = { disponibili: 0, assegnate: 0, ordinate: 0, daOrdinare: 0, consegnate: 0, inCasa: 0, venduti: 0, esposizione: 0 };
    const anno = macAnnoCorrente();
    macPezzi.forEach(p => {
        if (p.articolo_id !== articoloId) return;
        if (p.stato === 'IN_CASA') {
            c.inCasa++;
            if (p.cliente) { c.assegnate++; c.venduti++; }
            else if (macInEsposizione(p)) c.esposizione++;   // v8.4.0: nostra ma presso un collaboratore (non vendibile)
            else c.disponibili++;
        } else if (p.stato === 'ORDINATA') c.ordinate++;
        else if (p.stato === 'DA_ORDINARE') c.daOrdinare++;
        else if (p.stato === 'CONSEGNATA') {
            c.consegnate++;
            if (p.data_consegna && String(new Date(p.data_consegna).getFullYear()) === anno) c.venduti++;
        }
    });
    return c;
}

// ---------- v9.7.2: PROPOSTE D'ORDINE delle macchine FINITE (supabase/macchine-proposte.sql) ----------
// Come per i consumabili: quando un modello passa da 1 o piu' disponibili a 0 perche' venduto (ordine cliente, assegnazione
// nel quaderno) nasce una proposta. Niente proposta se ce n'e' gia' una aperta o se il modello e' gia' "da ordinare" /
// ordinato per il magazzino. I modelli gia' a zero prima non contano (si guarda il PRIMA e il DOPO).
let macProposte = [];          // proposte aperte (stato PROPOSTA)
let macProposteOk = false;     // false = tabella non ancora creata

async function macProposteCarica() {
    if (typeof supabaseClient === 'undefined') return;
    try {
        const { data, error } = await supabaseClient.from('macchine_proposte').select('*').eq('stato', 'PROPOSTA').order('created_at', { ascending: true });
        if (error) { macProposteOk = false; macProposte = []; }
        else { macProposteOk = true; macProposte = data || []; }
    } catch (e) { macProposteOk = false; macProposte = []; }
    window.macProposteConteggio = macProposte.length;
    if (window.agdScrivaniaAggiorna) window.agdScrivaniaAggiorna();
}

// Disponibili PRIMA di una vendita: { articolo_id: quante } (i set: i loro componenti)
function macDisponibiliPrima(artIds) {
    const out = {};
    (artIds || []).forEach(id => {
        if (!id) return;
        const ids = macIsSet(id) ? macComponenti(id).map(c => c.componente_id) : [id];
        ids.forEach(x => { if (out[x] === undefined) out[x] = macConteggi(x).disponibili; });
    });
    return out;
}

// DOPO la vendita (dati gia' ricaricati): per i modelli passati da >0 a 0 crea la proposta
async function macProponiFiniti(prima, motivo) {
    try {
        if (!prima || typeof supabaseClient === 'undefined' || (typeof currentUserRole !== 'undefined' && currentUserRole === 'magazziniere')) return;
        if (!macProposteOk) await macProposteCarica();
        if (!macProposteOk) return;
        const nuove = [];
        Object.keys(prima).forEach(k => {
            const id = Number(k);
            if (!(prima[k] > 0)) return;                      // era gia' a zero: non conta
            const a = macArticolo(id);
            if (!a || a.attivo === false || macIsSet(id)) return;
            if (macConteggi(id).disponibili > 0) return;
            const perMagazzino = macPezzi.some(p => p.articolo_id === id && !p.cliente && (p.stato === 'ORDINATA' || p.stato === 'DA_ORDINARE'));
            if (perMagazzino) return;                         // gia' ordinata / da ordinare per il magazzino
            if (macProposte.some(x => x.articolo_id === id)) return;
            nuove.push({ articolo_id: id, quantita: 1, motivo: motivo || null, created_by: macUtente() });
        });
        if (!nuove.length) return;
        for (const n of nuove) {
            const { error } = await supabaseClient.from('macchine_proposte').insert([n]);
            if (error && error.code !== '23505') console.log('Proposta macchina non creata:', error.message);
        }
        await macProposteCarica();
    } catch (e) { console.log('Proposte macchine:', e && e.message ? e.message : e); }
}

// Conferma = una riga "da ordinare per il magazzino" (quantita' scelta); scarta = chiusa
async function macPropostaChiudi(id, conferma, quantita) {
    const pr = macProposte.find(x => x.id === id);
    if (!pr) return false;
    const adesso = new Date().toISOString();
    const utente = macUtente();
    if (conferma) {
        const n = Math.max(1, Math.min(MAC_MAX_QTA, parseInt(quantita, 10) || 1));
        const righe = Array.from({ length: n }, () => ({ articolo_id: pr.articolo_id, stato: 'DA_ORDINARE', cliente: null, updated_at: adesso, updated_by: utente }));
        const { data, error } = await supabaseClient.from('macchine_pezzi').insert(righe).select('*');
        if (error) throw error;
        await macRegistra((data || []).map(p => ({ pezzo_id: p.id, articolo_id: p.articolo_id, tipo: 'ORDINE', stato_prima: null, stato_dopo: 'DA_ORDINARE',
            cliente: null, matricola: null, netto: null, dettaglio: 'DA ORDINARE PER IL MAGAZZINO (PROPOSTA: MODELLO FINITO)' })));
    }
    const { error: e2 } = await supabaseClient.from('macchine_proposte').update({ stato: conferma ? 'CONFERMATA' : 'SCARTATA', quantita: conferma ? Math.max(1, parseInt(quantita, 10) || 1) : pr.quantita,
        chiusa_at: adesso, chiusa_by: utente }).eq('id', id);
    if (e2) throw e2;
    await macProposteCarica();
    return true;
}

function macComponenti(setId) {
    return macComposizione.filter(r => r.set_id === setId);
}

function macIsSet(articoloId) {
    return macComposizione.some(r => r.set_id === articoloId);
}

// Il componente "macchina" di un set, quello a cui va la matricola della scatola (v7.10.1, scelta nel set v7.10.2):
// 1. quello segnato nella composizione (macchine_composizione.principale, si sceglie nella scheda Set);
// 2. altrimenti una proposta: esclusi batterie/caricatori/accessori, prima il modello che sta nel nome del set
//    (SETASA20 -> ASA20), poi le lettere del modello nel nome (SETGTA26 -> GTA), poi il piu' caro, poi il primo.
function macComponentePrincipale(setId) {
    const righe = macComponenti(setId);
    const segnata = righe.find(r => r.principale);
    if (segnata && macArticolo(segnata.componente_id)) return macArticolo(segnata.componente_id);
    return macComponentePrincipaleProposto(righe.map(r => r.componente_id), macArticolo(setId));
}

function macComponentePrincipaleProposto(ids, set) {
    const comp = ids.map(id => macArticolo(id)).filter(Boolean);
    if (!comp.length) return null;
    const pulisci = t => String(t || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const accessorio = a => /BATTER|CARICA|ACCESSOR|ZAINO|CINTUR|ALIMENTATOR/.test(String([a.attrezzo, a.tipologia, a.modello, a.note].join(' ')).toUpperCase());
    const nomeSet = pulisci(set ? [set.modello, set.note].join(' ') : '');
    const punti = a => {
        const m = pulisci(a.modello);
        const lettere = (String(a.modello || '').toUpperCase().match(/^[A-Z]+/) || [''])[0];
        let p = 0;
        if (!accessorio(a)) p += 1000;
        if (m && nomeSet.indexOf(m) !== -1) p += 500 + m.length;
        else if (lettere.length >= 2 && nomeSet.indexOf(lettere) !== -1) p += 200 + lettere.length;
        return p;
    };
    const netto = a => Number(a.netto_1) || 0;
    return comp.slice().sort((x, y) => (punti(y) - punti(x)) || (netto(y) - netto(x)))[0];
}

function macIsComponente(articoloId) {
    return macComposizione.some(r => r.componente_id === articoloId);
}

// Quanti set completi si possono comporre con i componenti disponibili
function macSetComponibili(setId) {
    const comp = macComponenti(setId);
    if (comp.length === 0) return 0;
    let minimo = Infinity;
    comp.forEach(r => {
        const disp = macConteggi(r.componente_id).disponibili;
        minimo = Math.min(minimo, Math.floor(disp / (r.quantita || 1)));
    });
    return isFinite(minimo) ? minimo : 0;
}

function macDescrizioneComponenti(setId) {
    return macComponenti(setId).map(r =>
        (r.quantita > 1 ? r.quantita + ' x ' : '') + macNome(macArticolo(r.componente_id))
    ).join(' + ');
}

// Badge in piccolo nel Listino Agrimacch
function macBadgeListino(a) {
    if (!macCaricato || !a || !macPuoGestire()) return '';
    if (macIsSet(a.id)) {
        const n = macSetComponibili(a.id);
        return '<span class="mac-badge ' + (n > 0 ? 'mac-badge-ok' : 'mac-badge-zero') + '" title="Set componibili con i pezzi disponibili: ' +
            macEsc(macDescrizioneComponenti(a.id)) + '">&#129513; ' + n + ' set</span>';
    }
    const c = macConteggi(a.id);
    if (c.inCasa === 0 && c.ordinate === 0) return '';
    const titolo = 'In casa disponibili: ' + c.disponibili + ' - In casa assegnate a clienti: ' + c.assegnate + ' - Ordinate: ' + c.ordinate;
    return '<span class="mac-badge ' + (c.disponibili > 0 ? 'mac-badge-ok' : 'mac-badge-zero') + '" title="' + titolo + '">' +
        '&#127968; ' + c.disponibili + (c.assegnate > 0 ? ' <small>&middot; ' + c.assegnate + ' ass.</small>' : '') + '</span>';
}

// ========================================
// APERTURA SEZIONE E SCHEDE
// ========================================
async function openInventarioMacchine() {
    if (!macPuoGestire()) return;
    // Scheda Correzioni: solo admin
    const tabCorr = document.querySelector('#tabs-macchine [data-mac-tab="correzioni"]');
    if (tabCorr) tabCorr.classList.toggle('hidden', !macCorrPuo());
    macSwitchTab(macSessione('macchineTab') || 'inventario', true);
    const container = document.getElementById('mac-inv-container');
    if (container && !macCaricato) {
        container.innerHTML = '<div class="card"><p style="text-align:center">&#8987; Caricamento inventario...</p></div>';
    }
    const inizio = Date.now();
    try {
        // v8.19.0: listino e macchine insieme (prima uno dopo l'altro)
        await Promise.all([listinoArticoliAggiorna(), macCaricaDati()]);   // v8.8.2: sempre gli articoli aggiornati
        console.log('Inventario macchine caricato in ' + (Date.now() - inizio) + ' ms');
    } catch (error) {
        console.error('Errore caricamento inventario macchine:', error);
        if (container) {
            container.innerHTML = '<div class="card"><p style="text-align:center">&#10060; Errore caricamento inventario macchine: ' +
                macEsc(error.message) + '</p><p style="text-align:center">Hai eseguito lo script <strong>inventario-macchine-setup.sql</strong> su Supabase?</p></div>';
        }
        return;
    }
    macRenderTutto();
}

function macSwitchTab(tab, senzaRender) {
    if (['inventario', 'situazione', 'quaderno', 'esposizione', 'excel', 'set', 'movimenti', 'carichi', 'report', 'valore', 'correzioni'].indexOf(tab) === -1) tab = 'inventario';
    if (tab === 'correzioni' && !macCorrPuo()) tab = 'inventario';
    macSessione('macchineTab', tab);
    document.querySelectorAll('#tabs-macchine .tab-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.macTab === tab);
    });
    document.querySelectorAll('#section-inventario-macchine .tab-content').forEach(c => {
        c.classList.toggle('active', c.id === 'tab-mac-' + tab);
    });
    if (senzaRender) return;
    if (tab === 'movimenti') macCaricaMovimenti();
    else macRenderTutto();
}

function macRenderTutto() {
    macAggiornaPulsantiCarico();
    if (!macCaricato) return;
    const tab = macSessione('macchineTab') || 'inventario';
    if (tab === 'inventario') macRenderInventario();
    else if (tab === 'quaderno') macRenderQuaderno();
    else if (tab === 'set') macRenderSet();
    else if (tab === 'excel') macExcelPopolaMarchi();
    else if (tab === 'carichi' && typeof carApri === 'function') carApri();
    else if (tab === 'report' && typeof repApri === 'function') repApri();
    else if (tab === 'valore' && typeof valApri === 'function') valApri();
    else if (tab === 'situazione' && typeof sitApri === 'function') sitApri();
    else if (tab === 'movimenti') macCaricaMovimenti();
    else if (tab === 'correzioni') macCorrApri();
    else if (tab === 'esposizione' && typeof macEspRender === 'function') macEspRender();
}

async function macRicarica() {
    try {
        await macCaricaDati();
    } catch (error) {
        console.error('Errore ricarica inventario macchine:', error);
    }
    macMovimentiCaricati = false;
    macRenderTutto();
    // PDF degli ordini da rifare (matricola arrivata o cambiata)
    if (macOrdiniDaAggiornare.size && typeof ordAggiornaPdfOrdini === 'function') {
        const ids = Array.from(macOrdiniDaAggiornare);
        macOrdiniDaAggiornare.clear();
        ordAggiornaPdfOrdini(ids);
    }
}

// ========================================
// SCHEDA INVENTARIO (stesse colonne del listino, senza prezzi)
// ========================================
const MAC_FILTRI = [
    { id: 'mac-inv-f-attrezzo', campo: 'attrezzo', etichetta: 'Tutti gli attrezzi' },
    { id: 'mac-inv-f-marchio', campo: 'marchio', etichetta: 'Tutti i marchi' },
    { id: 'mac-inv-f-alimentazione', campo: 'alimentazione', etichetta: 'Tutte le alimentazioni' },
    { id: 'mac-inv-f-tipologia', campo: 'tipologia_alimentazione', etichetta: 'Tutte le tipologie' }
];

function macValoriFiltri() {
    const v = {};
    MAC_FILTRI.forEach(f => {
        const el = document.getElementById(f.id);
        v[f.campo] = el ? el.value : '';
    });
    return v;
}

function macCorrispondeFiltri(a, valori, escludi) {
    return MAC_FILTRI.every(f => {
        if (f.campo === escludi) return true;
        const v = valori[f.campo];
        return !v || (a[f.campo] || '') === v;
    });
}

// Un articolo "conta" nell'inventario se ha pezzi non ancora consegnati
// (oppure e' un set componibile)
// Articolo tolto dal listino (cancellato) che ha ancora macchine non consegnate
function macArticoloOrfano(a) {
    if (!a || a.attivo) return false;
    const c = macConteggi(a.id);
    return (c.inCasa + c.ordinate + c.daOrdinare) > 0;
}

// Etichetta + pulsante "Sposta su..." per gli articoli cancellati con macchine
function macHtmlOrfano(a) {
    if (!macArticoloOrfano(a)) return '';
    return ' <span class="mac-orfano" title="Questo articolo &egrave; tra gli Articoli cancellati del listino">&#128465;&#65039; cancellato nel listino</span>' +
        (macPuoSpostare() ? ' <button type="button" class="mac-link mac-sposta-link" data-sposta="' + a.id + '">&#128256; Sposta su...</button>' : '');
}

function macArticoloHaPezzi(a) {
    if (macIsSet(a.id)) return macSetComponibili(a.id) > 0;
    const c = macConteggi(a.id);
    // anche gli articoli esauriti ma venduti quest'anno (si vede quanti ne hai venduti)
    return (c.inCasa + c.ordinate + c.daOrdinare + c.venduti) > 0;
}

function macPopolaFiltri(base, ricerca, valori) {
    MAC_FILTRI.forEach(f => {
        const select = document.getElementById(f.id);
        if (!select) return;
        const disponibili = base.filter(a => listinoCorrispondeRicerca(a, ricerca) && macCorrispondeFiltri(a, valori, f.campo));
        const opzioni = [...new Set(disponibili.map(a => a[f.campo]).filter(Boolean))].sort(listinoConfronta);
        const corrente = valori[f.campo];
        let html = '<option value="">' + f.etichetta + '</option>';
        opzioni.forEach(o => { html += '<option value="' + macEsc(o) + '">' + macEsc(o) + '</option>'; });
        if (corrente && opzioni.indexOf(corrente) === -1) {
            html += '<option value="' + macEsc(corrente) + '">' + macEsc(corrente) + '</option>';
        }
        select.innerHTML = html;
        select.value = corrente || '';
    });
}

// v8.6.0: Carico macchine (singolo) e Carico a raffica solo per l'admin; gli operatori usano Carico (ex Carico piu' modelli)
function macPuoCaricoSingolo() {
    return typeof currentUserRole !== 'undefined' && currentUserRole === 'admin';
}

function macAggiornaPulsantiCarico() {
    const admin = macPuoCaricoSingolo();
    // v9.6.0: la merce si carica dalla BOLLA; il carico libero (Carico, a raffica) resta all'admin per le eccezioni
    ['mac-btn-carico', 'mac-btn-raffica', 'mac-btn-multi'].forEach(id => {
        const b = document.getElementById(id);
        if (b) b.classList.toggle('hidden', !admin);
    });
}

function macRenderInventario() {
    const container = document.getElementById('mac-inv-container');
    macAggiornaPulsantiCarico();
    if (!container || !macCaricato) return;

    const searchEl = document.getElementById('mac-inv-search');
    const ricerca = listinoPulisciTesto(searchEl ? searchEl.value : '') || '';
    const soloPezziEl = document.getElementById('mac-inv-solo-pezzi');
    const soloPezzi = soloPezziEl ? soloPezziEl.checked : true;
    const valori = macValoriFiltri();

    // v8.9.1: anche gli articoli CANCELLATI nel listino che hanno ancora macchine (es. rinominati nell'Excel):
    // prima sparivano dall'inventario e si vedevano solo nel quaderno
    const attivi = listinoArticoli.filter(a => a.attivo || macArticoloOrfano(a));
    const base = soloPezzi ? attivi.filter(a => macArticoloHaPezzi(a) || macArticoloOrfano(a)) : attivi;
    macPopolaFiltri(base, ricerca, valori);

    const filtrati = base.filter(a => listinoCorrispondeRicerca(a, ricerca) && macCorrispondeFiltri(a, valori, null));

    // Riepilogo generale (tutto l'inventario, non solo il filtro)
    let tot = { disponibili: 0, assegnate: 0, ordinate: 0, daOrdinare: 0, valore: 0, senzaNetto: 0, esposizione: 0 };
    macPezzi.forEach(p => {
        if (p.stato === 'IN_CASA') {
            if (p.cliente) tot.assegnate++; else if (macInEsposizione(p)) tot.esposizione++; else tot.disponibili++;
            let netto = p.netto_carico;
            if (netto === null || netto === undefined) {
                const a = macArticolo(p.articolo_id);
                netto = a ? a.netto_1 : null;
            }
            if (netto === null || netto === undefined) tot.senzaNetto++;
            else tot.valore += Number(netto);
        } else if (p.stato === 'ORDINATA') tot.ordinate++;
        else if (p.stato === 'DA_ORDINARE') tot.daOrdinare++;
    });
    const riepilogo = document.getElementById('mac-inv-riepilogo');
    if (riepilogo) {
        riepilogo.innerHTML =
            '<div class="mac-riep-box"><span class="mac-quadro st-incasa"></span><div><strong>' + tot.disponibili + '</strong><span>Disponibili</span></div></div>' +
            '<div class="mac-riep-box"><span class="mac-quadro st-incasa"></span><div><strong>' + tot.assegnate + '</strong><span>In casa assegnate</span></div></div>' +
            (tot.esposizione ? '<div class="mac-riep-box"><span class="mac-quadro st-esposizione"></span><div><strong>' + tot.esposizione + '</strong><span>In esposizione</span></div></div>' : '') +
            '<div class="mac-riep-box"><span class="mac-quadro st-ordinata"></span><div><strong>' + tot.ordinate + '</strong><span>Ordinate</span></div></div>' +
            '<div class="mac-riep-box"><span class="mac-quadro st-daordinare"></span><div><strong>' + tot.daOrdinare + '</strong><span>Da ordinare</span></div></div>' +
            '<div class="mac-riep-box mac-riep-valore"><div><strong>' + macEuro(tot.valore) + '</strong><span>Valore in casa (netti)' +
                (tot.esposizione ? ', esposizione compresa' : '') +
                (tot.senzaNetto > 0 ? ' &#9888;&#65039; ' + tot.senzaNetto + ' senza netto' : '') + '</span></div></div>';
    }

    const conteggio = document.getElementById('mac-inv-count');
    if (conteggio) conteggio.textContent = filtrati.length + (filtrati.length === 1 ? ' articolo' : ' articoli');

    if (filtrati.length === 0) {
        container.innerHTML = '<div class="card"><p style="text-align:center">' +
            (macPezzi.length === 0 && soloPezzi
                ? '&#128230; L\'inventario &egrave; vuoto. Usa <strong>Carico</strong> per caricare le prime macchine.'
                : 'Nessun articolo trovato con questi filtri') +
            '</p></div>';
        return;
    }

    // Raggruppa per attrezzo come il listino
    const gruppi = {};
    listinoOrdina(filtrati).forEach(a => {
        const g = a.attrezzo || 'SENZA ATTREZZO';
        if (!gruppi[g]) gruppi[g] = [];
        gruppi[g].push(a);
    });
    const nomi = Object.keys(gruppi).sort((a, b) => {
        if (a === 'SENZA ATTREZZO') return 1;
        if (b === 'SENZA ATTREZZO') return -1;
        return listinoConfronta(a, b);
    });

    const num = (n, classe) => n > 0 ? '<span class="mac-num ' + classe + '">' + n + '</span>' : '<span class="mac-num-zero">-</span>';

    let html = '';
    nomi.forEach(nome => {
        const lista = gruppi[nome];
        let righe = '';
        let schede = '';
        lista.forEach(a => {
            const isSet = macIsSet(a.id);
            const c = macConteggi(a.id);
            const btnCarico = macPuoCaricoSingolo()
                ? '<button type="button" class="mac-azione" data-carico="' + a.id + '" title="Carica' + (isSet ? ' set' : '') + '">&#10133;</button>' : '';
            const azioni = btnCarico +
                '<button type="button" class="mac-azione" data-quaderno="' + a.id + '" title="Vedi nel quaderno">&#128210;</button>';
            let numeri;
            if (isSet) {
                const n = macSetComponibili(a.id);
                numeri = '<td colspan="5" class="mac-set-cella">&#129513; <strong>' + n + '</strong> set componibili <small>(' +
                    macEsc(macDescrizioneComponenti(a.id)) + ')</small></td>';
            } else {
                numeri =
                    '<td class="mac-col-num">' + num(c.venduti, 'mac-num-vend') + '</td>' +
                    '<td class="mac-col-num">' + num(c.disponibili, 'mac-num-disp') + '</td>' +
                    '<td class="mac-col-num">' + num(c.assegnate, 'mac-num-ass') + '</td>' +
                    '<td class="mac-col-num">' + num(c.ordinate, 'mac-num-ord') + '</td>' +
                    '<td class="mac-col-num">' + num(c.daOrdinare, 'mac-num-daord') + '</td>';
            }
            righe +=
                '<tr>' +
                '<td>' + listinoVal(a.marchio) + '</td>' +
                '<td>' + listinoVal(a.alimentazione) + '</td>' +
                '<td>' + listinoVal(a.tipologia_alimentazione) + '</td>' +
                '<td><strong>' + listinoVal(a.modello) + '</strong>' + macHtmlOrfano(a) + '</td>' +
                '<td class="listino-col-note">' + listinoVal(a.note) + '</td>' +
                numeri +
                '<td class="mac-col-azioni">' + (isSet ? btnCarico : azioni) + '</td>' +
                '</tr>';

            const sotto = [a.alimentazione, a.tipologia_alimentazione].filter(Boolean).map(macEsc).join(' &middot; ');
            schede +=
                '<div class="mac-inv-card">' +
                    '<div class="mac-inv-card-top">' +
                        '<div>' + macNomeHtml(a) + macHtmlOrfano(a) + (sotto ? '<div class="mac-inv-card-sub">' + sotto + '</div>' : '') + '</div>' +
                        '<div class="mac-inv-card-btns">' + (isSet ? btnCarico : azioni) + '</div>' +
                    '</div>' +
                    (isSet
                        ? '<div class="mac-inv-card-set">&#129513; <strong>' + macSetComponibili(a.id) + '</strong> set componibili<br><small>' + macEsc(macDescrizioneComponenti(a.id)) + '</small></div>'
                        : '<div class="mac-inv-card-num">' +
                            '<div><span>Venduti ' + macAnnoCorrente() + '</span>' + num(c.venduti, 'mac-num-vend') + '</div>' +
                            '<div><span>Disponibili</span>' + num(c.disponibili, 'mac-num-disp') + '</div>' +
                            '<div><span>Assegnate</span>' + num(c.assegnate, 'mac-num-ass') + '</div>' +
                            '<div><span>Ordinate</span>' + num(c.ordinate, 'mac-num-ord') + '</div>' +
                            '<div><span>Da ordinare</span>' + num(c.daOrdinare, 'mac-num-daord') + '</div>' +
                          '</div>') +
                '</div>';
        });

        html +=
            '<div class="listino-gruppo">' +
                '<div class="listino-gruppo-header">' +
                    '<h3>' + macEsc(nome) + '</h3>' +
                    '<span class="listino-gruppo-count">' + lista.length + (lista.length === 1 ? ' articolo' : ' articoli') + '</span>' +
                '</div>' +
                '<div class="listino-desktop"><div class="table-container">' +
                    '<table class="listino-table mac-inv-table">' +
                        '<thead><tr><th>Marchio</th><th>Alim.</th><th>Tipologia</th><th>Modello</th><th>Note</th>' +
                        '<th class="mac-col-num" title="Vendute dal 1 gennaio: consegnate quest\'anno + in casa gi&agrave; assegnate a un cliente">Venduti<br><small>' + macAnnoCorrente() + '</small></th>' +
                        '<th class="mac-col-num">Disponibili</th><th class="mac-col-num">Assegnate</th><th class="mac-col-num">Ordinate</th><th class="mac-col-num">Da ordinare</th><th></th></tr></thead>' +
                        '<tbody>' + righe + '</tbody>' +
                    '</table>' +
                '</div></div>' +
                '<div class="listino-mobile">' + schede + '</div>' +
            '</div>';
    });
    container.innerHTML = html;
}

function macResetFiltriInventario() {
    const s = document.getElementById('mac-inv-search');
    if (s) s.value = '';
    MAC_FILTRI.forEach(f => {
        const el = document.getElementById(f.id);
        if (el) el.value = '';
    });
    macRenderInventario();
}

// ========================================
// SCHEDA QUADERNO (il quadernone cartaceo)
// ========================================
const MAC_SLOT_PER_RIGA = 4;

function macQuadernoMostraConsegnate() {
    const el = document.getElementById('mac-q-consegnate');
    return el ? el.checked : true;
}

function macPezzoCorrispondeRicerca(p, a, ricerca) {
    if (!ricerca) return true;
    const testo = [
        a ? a.attrezzo : '', a ? a.marchio : '', a ? a.modello : '', a ? a.note : '',
        a ? a.alimentazione : '', a ? a.tipologia_alimentazione : '', a ? listinoCodiceBarrePerRicerca(a.codice_barre) : '',
        p.cliente, p.matricola, p.note, p.ddt_numero ? 'DDT ' + p.ddt_numero : ''
    ].filter(Boolean).join(' ').toUpperCase();
    return ricerca.split(' ').every(parola => testo.indexOf(parola) !== -1);
}

function macRenderQuaderno() {
    const pagina = document.getElementById('mac-q-pagina');
    const divisori = document.getElementById('mac-q-divisori');
    if (!pagina || !divisori || !macCaricato) return;

    const searchEl = document.getElementById('mac-q-search');
    const ricerca = listinoPulisciTesto(searchEl ? searchEl.value : '') || '';
    const conConsegnate = macQuadernoMostraConsegnate();

    // Pezzi visibili
    const visibili = macPezzi.filter(p => conConsegnate || p.stato !== 'CONSEGNATA');

    // Marchi (divisori): solo quelli che hanno pezzi
    const perMarchio = {};
    visibili.forEach(p => {
        const a = macArticolo(p.articolo_id);
        const m = (a && a.marchio) || 'SENZA MARCHIO';
        perMarchio[m] = (perMarchio[m] || 0) + 1;
    });
    const marchi = Object.keys(perMarchio).sort(listinoConfronta);

    let marchioScelto = macSessione('macchineMarchio');
    if (!marchioScelto || marchi.indexOf(marchioScelto) === -1) marchioScelto = marchi[0] || '';

    const colori = macColoriDivisori(marchi);
    divisori.innerHTML = marchi.map(m =>
        '<button type="button" class="mac-divisorio' + (!ricerca && m === marchioScelto ? ' active' : '') + '" data-marchio="' + macEsc(m) + '" style="' + colori[m] + '">' +
            '<span>' + macEsc(m) + '</span></button>'
    ).join('');

    if (visibili.length === 0) {
        pagina.innerHTML = '<p class="mac-q-vuoto">Il quaderno &egrave; ancora vuoto.<br>Usa <strong>Carico</strong> quando arriva la merce.</p>';
        return;
    }

    // Con la ricerca si cerca in tutti i marchi (anche per nome cliente o matricola)
    const pezziPagina = visibili.filter(p => {
        const a = macArticolo(p.articolo_id);
        if (ricerca) return macPezzoCorrispondeRicerca(p, a, ricerca);
        return ((a && a.marchio) || 'SENZA MARCHIO') === marchioScelto;
    });

    if (pezziPagina.length === 0) {
        pagina.innerHTML = '<p class="mac-q-vuoto">Nessuna riga trovata per &quot;' + macEsc(ricerca) + '&quot;</p>';
        return;
    }

    // attrezzo -> articolo -> pezzi
    const perArticolo = {};
    pezziPagina.forEach(p => {
        if (!perArticolo[p.articolo_id]) perArticolo[p.articolo_id] = [];
        perArticolo[p.articolo_id].push(p);
    });
    const articoli = listinoOrdina(Object.keys(perArticolo).map(id => macArticolo(Number(id))).filter(Boolean));
    const perAttrezzo = {};
    articoli.forEach(a => {
        const g = (a.attrezzo || 'SENZA ATTREZZO') + (ricerca ? '|' + (a.marchio || '') : '');
        if (!perAttrezzo[g]) perAttrezzo[g] = [];
        perAttrezzo[g].push(a);
    });

    let html = '';
    Object.keys(perAttrezzo).forEach(chiave => {
        const lista = perAttrezzo[chiave];
        const primo = lista[0];
        const titolo = [(primo.attrezzo || 'SENZA ATTREZZO'), primo.marchio].filter(Boolean).join(' ');
        html += '<div class="mac-q-attrezzo"><h3 class="mac-evidenziatore">' + macEsc(titolo) + '</h3>';
        lista.forEach(a => {
            // v9.6.8: ordine dei quadratini: consegnate, assegnate, disponibili, poi quelle in arrivo (dentro ogni gruppo: come prima)
            const pezzi = perArticolo[a.id].slice().sort((x, y) => macOrdineQuaderno(x) - macOrdineQuaderno(y) || x.id - y.id);
            const c = macConteggi(a.id);
            const chips = [];
            if (c.disponibili) chips.push('<span class="mac-chip mac-chip-disp">' + c.disponibili + ' disp.</span>');
            if (c.assegnate) chips.push('<span class="mac-chip mac-chip-ass">' + c.assegnate + ' assegn.</span>');
            if (c.ordinate) chips.push('<span class="mac-chip mac-chip-ord">' + c.ordinate + ' ordin.</span>');
            if (c.daOrdinare) chips.push('<span class="mac-chip mac-chip-daord">' + c.daOrdinare + ' da ord.</span>');

            let slot = pezzi.map(macSlotHtml).join('');
            const totale = Math.ceil((pezzi.length + 1) / MAC_SLOT_PER_RIGA) * MAC_SLOT_PER_RIGA;
            for (let i = pezzi.length; i < totale; i++) {
                slot += '<button type="button" class="mac-slot mac-slot-vuoto" data-nuovo="' + a.id + '" title="Aggiungi una riga">' +
                    '<span class="mac-quadro"></span><span class="mac-nome">' + (i === pezzi.length ? '<span class="mac-plus">+</span>' : '') + '</span></button>';
            }

            html +=
                '<div class="mac-q-modello">' +
                    '<div class="mac-q-modello-titolo">' +
                        '<span class="mac-q-pallino"></span>' +
                        '<strong>' + listinoVal(a.modello || a.note) + '</strong>' +
                        (a.modello && a.note ? '<span class="mac-art-note">' + macEsc(a.note) + '</span>' : '') +
                        '<span class="mac-q-chips">' + chips.join('') + '</span>' +
                    '</div>' +
                    '<div class="mac-q-griglia">' + slot + '</div>' +
                '</div>';
        });
        html += '</div>';
    });
    pagina.innerHTML = html;
}

function macOrdineQuaderno(p) {
    if (p.stato === 'CONSEGNATA') return 0;
    if (p.stato === 'IN_CASA') return p.cliente ? 1 : 2;
    if (p.stato === 'ORDINATA') return p.cliente ? 3 : 4;
    if (p.stato === 'DA_ORDINARE') return 5;
    return 6;
}

function macSlotHtml(p) {
    const st = MAC_STATI[p.stato] || MAC_STATI.IN_CASA;
    const espo = macInEsposizione(p);   // v8.4.0: quadratino giallo, "c/o" collaboratore
    const disponibile = p.stato === 'IN_CASA' && !p.cliente && !espo;
    const inArrivoLibera = p.stato === 'ORDINATA' && !p.cliente;
    const daOrdinareMagazzino = p.stato === 'DA_ORDINARE' && !p.cliente;   // riga "per il magazzino" del libro ordini
    const titolo = [
        st.etichetta + (disponibile ? ' - disponibile' : '') + (inArrivoLibera ? ' - in arrivo, libera' : '') +
            (espo ? ' - in conto esposizione presso ' + macEspNome(p) + (p.esposizione_dal ? ' dal ' + macDataCorta(p.esposizione_dal) : '') : ''),
        (p.stato === 'ORDINATA' && macOfTesto(p)) ? macOfTesto(p) : '',
        p.cliente ? 'Cliente: ' + p.cliente : '',
        p.matricola ? 'Matricola: ' + p.matricola : '',
        p.ddt_numero ? 'Arrivata con ' + macDdtDiPezzo(p) : '',
        p.set_id ? 'Venduta nel ' + macNome(macArticolo(p.set_id)) : '',
        (p.ordine_id && typeof ordNumeroDiPezzo === 'function' && ordNumeroDiPezzo(p)) ? 'Ordine N. ' + ordNumeroDiPezzo(p) : '',
        p.note ? 'Note: ' + p.note : '',
        p.sconto_merce ? 'IN SCONTO MERCE (arrivata gratis, netto 0)' : '',
        (p.bolla_id && (p.stato === 'ORDINATA' || p.stato === 'DA_ORDINARE')) ? 'BOLLA RICEVUTA (controllata): da caricare' : ''
    ].filter(Boolean).join('\n');
    const bollaRic = p.bolla_id && (p.stato === 'ORDINATA' || p.stato === 'DA_ORDINARE');   // v9.5.0: angolino dal lato opposto
    return '<button type="button" class="mac-slot" data-pezzo="' + p.id + '" title="' + macEsc(titolo) + '">' +
        '<span class="mac-quadro ' + (espo ? 'st-esposizione' : st.classe) + (bollaRic ? ' mac-q-bolla' : '') + '">' + (p.stato === 'CONSEGNATA' ? '&#10005;' : '') + '</span>' +
        '<span class="mac-nome' + (disponibile || inArrivoLibera || daOrdinareMagazzino ? ' mac-nome-libera' : '') + (espo ? ' mac-nome-espo' : '') + '">' +
            (espo ? macEsc(macEspNomeBreve(p)) : disponibile ? 'disponibile' : inArrivoLibera ? 'in arrivo' : daOrdinareMagazzino ? 'da ordinare' : macEsc(p.cliente || '')) +
            (p.set_id ? '<span class="mac-tag-set">SET</span>' : '') +
            (p.matricola ? '<span class="mac-tag-matr" title="Matricola ' + macEsc(p.matricola) + '">&#35;</span>' : '') +
        '</span></button>';
}

function macApriQuadernoArticolo(articoloId) {
    const a = macArticolo(articoloId);
    if (!a) return;
    macSessione('macchineMarchio', a.marchio || 'SENZA MARCHIO');
    const s = document.getElementById('mac-q-search');
    if (s) s.value = '';
    macSwitchTab('quaderno');
    setTimeout(() => {
        const el = document.querySelector('#mac-q-pagina [data-nuovo="' + a.id + '"], #mac-q-pagina [data-pezzo]');
        const blocco = el ? el.closest('.mac-q-modello') : null;
        const tutti = Array.from(document.querySelectorAll('#mac-q-pagina .mac-q-modello'));
        const giusto = tutti.find(b => b.querySelector('[data-nuovo="' + a.id + '"]')) || blocco;
        if (giusto) {
            giusto.scrollIntoView({ behavior: 'smooth', block: 'center' });
            giusto.classList.add('mac-lampeggia');
            setTimeout(() => giusto.classList.remove('mac-lampeggia'), 1800);
        }
    }, 80);
}

// ========================================
// SCELTA ARTICOLO DAL LISTINO (campo di ricerca riutilizzabile)
// ========================================
const macPicker = {}; // id input -> { lista, filtro, onSelect }

// opzioni.onPezzo: se c'e', la ricerca trova anche le macchine in casa per MATRICOLA (es. Ordini Clienti)
function macPickerImposta(inputId, listaId, filtro, onSelect, opzioni) {
    macPicker[inputId] = { listaId: listaId, filtro: filtro, onSelect: onSelect, onPezzo: opzioni && opzioni.onPezzo, onFornitore: opzioni && opzioni.onFornitore };
    const input = document.getElementById(inputId);
    const lista = document.getElementById(listaId);
    if (!input || !lista || input.dataset.macPicker) return;
    input.dataset.macPicker = '1';
    input.addEventListener('input', () => macPickerMostra(inputId));
    input.addEventListener('focus', () => macPickerMostra(inputId));
    lista.addEventListener('click', (e) => {
        const cfg = macPicker[inputId];
        const bp = e.target.closest('[data-pezzo]');
        if (bp) {
            const p = macPezzi.find(x => x.id === parseInt(bp.dataset.pezzo, 10));
            lista.classList.add('hidden');
            lista.innerHTML = '';
            if (p && cfg && cfg.onPezzo) cfg.onPezzo(p);
            return;
        }
        const bf = e.target.closest('[data-lf-art]');
        if (bf) {
            lista.classList.add('hidden');
            lista.innerHTML = '';
            if (cfg && cfg.onFornitore) cfg.onFornitore(parseInt(bf.dataset.lfArt, 10));
            return;
        }
        const btn = e.target.closest('[data-art]');
        if (!btn) return;
        const a = macArticolo(parseInt(btn.dataset.art, 10));
        lista.classList.add('hidden');
        lista.innerHTML = '';
        if (a && cfg && cfg.onSelect) cfg.onSelect(a);
    });
}

function macPickerMostra(inputId) {
    const cfg = macPicker[inputId];
    const input = document.getElementById(inputId);
    const lista = document.getElementById(cfg ? cfg.listaId : '');
    if (!cfg || !input || !lista) return;
    const ricerca = listinoPulisciTesto(input.value) || '';
    // Elenco solo dopo almeno 2 lettere (cosi' non copre i pulsanti sotto)
    if (ricerca.length < 2) {
        lista.innerHTML = '';
        lista.classList.add('hidden');
        return;
    }
    const trovati = listinoOrdina(listinoArticoli.filter(a =>
        a.attivo && listinoCorrispondeRicerca(a, ricerca) && (!cfg.filtro || cfg.filtro(a))
    ));
    const max = 40;
    let html = trovati.slice(0, max).map(a => {
        const c = macConteggi(a.id);
        const extra = macIsSet(a.id) ? '<span class="mac-picker-set">SET</span>' :
            (c.disponibili > 0 ? '<span class="mac-picker-disp">' + c.disponibili + ' disp.</span>' : '');
        return '<button type="button" class="mac-picker-voce" data-art="' + a.id + '">' +
            '<span class="mac-picker-attrezzo">' + listinoVal(a.attrezzo) + '</span>' +
            '<span>' + macNomeHtml(a) + '</span>' + extra + '</button>';
    }).join('');
    if (trovati.length > max) html += '<div class="mac-picker-vuoto">... altri ' + (trovati.length - max) + ': scrivi di pi&ugrave; per restringere</div>';
    // Ricerca per matricola (macchine del quaderno)
    let htmlPezzi = '';
    if (cfg.onPezzo) {
        const norm = v => String(v || '').toUpperCase().replace(/[\s\-\/.]/g, '');
        const cerca = norm(ricerca);
        const pezzi = cerca.length >= 2 ? macPezzi.filter(p => p.matricola && norm(p.matricola).indexOf(cerca) !== -1)
            .sort((x, y) => (norm(x.matricola) === cerca ? 0 : 1) - (norm(y.matricola) === cerca ? 0 : 1)).slice(0, 10) : [];
        htmlPezzi = pezzi.map(p => {
            const a = macArticolo(p.articolo_id);
            const nome = a ? macNomeHtml(a) : 'articolo non trovato';
            const libera = p.stato === 'IN_CASA' && !p.cliente && !macInEsposizione(p);
            if (libera) {
                return '<button type="button" class="mac-picker-voce mac-picker-matr" data-pezzo="' + p.id + '">' +
                    '<span class="mac-picker-attrezzo">MATR. ' + macEsc(p.matricola) + '</span><span>' + nome + '</span>' +
                    '<span class="mac-picker-disp">in casa</span></button>';
            }
            const dove = p.stato === 'CONSEGNATA' ? 'consegnata' : macInEsposizione(p) ? 'in esposizione presso ' + macEsc(macEspNome(p))
                : (p.stato === 'IN_CASA' ? 'gi&agrave; assegnata' : 'ordinata');
            return '<div class="mac-picker-vuoto">Matr. ' + macEsc(p.matricola) + ' &middot; ' + nome + ' &middot; ' + dove +
                (p.cliente ? ' a ' + macEsc(p.cliente) : '') + '</div>';
        }).join('');
    }
    // Articoli dei listini fornitori non ancora nel Listino Agrimacch (es. Ordini Clienti), in una sezione a parte sotto
    const htmlForn = (cfg.onFornitore && typeof lfPickerFornitoriHtml === 'function') ? lfPickerFornitoriHtml(ricerca) : '';
    if (trovati.length === 0) html = (htmlPezzi || htmlForn) ? '' : '<div class="mac-picker-vuoto">Nessun articolo trovato nel listino</div>';
    html = htmlPezzi + html + htmlForn;
    lista.innerHTML = html;
    lista.classList.remove('hidden');
}

function macPickerChiudi(inputId) {
    const cfg = macPicker[inputId];
    const lista = cfg ? document.getElementById(cfg.listaId) : null;
    if (lista) { lista.classList.add('hidden'); lista.innerHTML = ''; }
}

// Box "articolo scelto" con pulsante Cambia
function macArticoloSceltoHtml(a, cambiaAttr) {
    return '<div class="mac-art-scelto">' +
        '<div><span class="mac-picker-attrezzo">' + listinoVal(a.attrezzo) + '</span>' + macNomeHtml(a) + '</div>' +
        (cambiaAttr ? '<button type="button" class="btn-back mac-btn-piccolo" ' + cambiaAttr + '>Cambia</button>' : '') +
        '</div>';
}

// ========================================
// SCANNER MATRICOLA (QR code / codice a barre)
// ========================================
let macScanner = null;
let macScanTarget = null;
let macScanDopo = null;   // v8.13.0: funzione da chiamare con il codice letto (al posto di scriverlo nel campo)

// targetId = campo dove scrivere il codice; titolo/aiuto = testi della finestra; dopo(testo) = cosa fare con il codice
// largo = riquadro di lettura largo e basso (codici a barre lunghi, es. tessera sanitaria)
function macScanApri(targetId, titolo, aiuto, dopo, largo) {
    macScanTarget = targetId;
    macScanDopo = typeof dopo === 'function' ? dopo : null;
    const t = document.getElementById('mac-scan-titolo');
    const h = document.getElementById('mac-scan-aiuto');
    if (t) t.innerHTML = titolo || '&#128247; Leggi matricola';
    if (h) h.innerHTML = aiuto || 'Inquadra il QR code o il codice a barre della matricola.';
    document.getElementById('mac-scan-modal').classList.remove('hidden');
    if (typeof Html5Qrcode === 'undefined') {
        showCustomAlert('Lettore non disponibile su questo dispositivo.', 'Errore', '&#10060;');
        return;
    }
    // Ferma lo scanner principale se fosse acceso
    if (typeof stopScanner === 'function') stopScanner();
    macScanner = new Html5Qrcode('mac-scan-reader');
    macScanner.start(
        { facingMode: 'environment' },
        { fps: 15, qrbox: largo
            ? (w, h) => ({ width: Math.max(200, Math.floor(w * 0.94)), height: Math.max(70, Math.floor(Math.min(h * 0.3, 120))) })
            : { width: 260, height: 160 } },
        (testo) => {
            const letto = String(testo).trim().toUpperCase();
            const dopo = macScanDopo;
            if (navigator.vibrate) navigator.vibrate(80);
            macScanChiudi();
            if (dopo) { dopo(letto); return; }
            const el = document.getElementById(macScanTarget);
            if (el) {
                el.value = letto;
                el.dispatchEvent(new Event('input'));
            }
        },
        () => {}
    ).catch(err => {
        console.error('Errore avvio lettore matricola:', err);
        macScanChiudi();
        showCustomAlert('Impossibile avviare la fotocamera.<br>Controlla i permessi, oppure scrivi la matricola a mano.', 'Errore', '&#10060;');
    });
}

function macScanChiudi() {
    document.getElementById('mac-scan-modal').classList.add('hidden');
    macScanDopo = null;
    if (macScanner) {
        const s = macScanner;
        macScanner = null;
        if (s.isScanning) {
            s.stop().then(() => s.clear()).catch(err => console.error('Errore stop lettore matricola:', err));
        } else {
            try { s.clear(); } catch (e) { /* niente */ }
        }
    }
}

// ========================================
// REGISTRO MOVIMENTI
// ========================================
async function macRegistra(righe) {
    if (!righe || righe.length === 0) return;
    const utente = macUtente();
    righe.forEach(r => { r.utente = utente; });
    const { error } = await supabaseClient.from('macchine_movimenti').insert(righe);
    if (error) console.error('Errore registro movimenti macchine:', error);
    macMovimentiCaricati = false;
}

// ========================================
// FINESTRA PEZZO (nuova voce / modifica riga del quaderno)
// ========================================
let macPezzoInModifica = null;   // pezzo esistente (null = nuova voce)
let macPezzoArticolo = null;     // articolo scelto
let macPezzoStato = 'IN_CASA';

function macApriNuovaVoce(articoloId) {
    macPezzoInModifica = null;
    macPezzoArticolo = articoloId ? macArticolo(articoloId) : null;
    macPezzoStato = 'DA_ORDINARE';
    document.getElementById('mac-pezzo-titolo').innerHTML = '&#10133; Nuova voce';
    ['cliente', 'matricola', 'netto', 'note'].forEach(c => { document.getElementById('mac-pezzo-' + c).value = ''; });
    document.getElementById('mac-pezzo-qta').value = '1';
    document.getElementById('mac-pezzo-qta-box').classList.remove('hidden');
    const ddtBoxNuova = document.getElementById('mac-pezzo-ddt');
    if (ddtBoxNuova) { ddtBoxNuova.innerHTML = ''; ddtBoxNuova.classList.add('hidden'); }
    document.getElementById('mac-pezzo-elimina').classList.add('hidden');
    document.getElementById('mac-pezzo-storico').innerHTML = '';
    if (typeof macEspRenderBox === 'function') macEspRenderBox(null);
    document.getElementById('mac-pezzo-art-search').value = '';
    macPezzoAggiornaArticolo();
    macPezzoAggiornaStato();
    document.getElementById('mac-pezzo-modal').classList.remove('hidden');
    if (!macPezzoArticolo) setTimeout(() => document.getElementById('mac-pezzo-art-search').focus(), 50);
}

function macApriPezzo(id) {
    const p = macPezzi.find(x => x.id === id);
    if (!p) return;
    macPezzoInModifica = p;
    macPezzoArticolo = macArticolo(p.articolo_id);
    macPezzoStato = p.stato;
    document.getElementById('mac-pezzo-titolo').innerHTML = '&#9997;&#65039; Riga del quaderno';
    document.getElementById('mac-pezzo-cliente').value = p.cliente || '';
    document.getElementById('mac-pezzo-matricola').value = p.matricola || '';
    const ddtBox = document.getElementById('mac-pezzo-ddt');
    if (ddtBox) {
        ddtBox.innerHTML = p.ddt_numero ? '&#128196; Arrivata con <strong>' + macEsc(macDdtDiPezzo(p)) + '</strong>' : '';
        ddtBox.classList.toggle('hidden', !p.ddt_numero);
    }
    document.getElementById('mac-pezzo-netto').value = listinoNumeroPerForm(p.netto_carico);
    if (document.getElementById('mac-pezzo-netto-nota')) document.getElementById('mac-pezzo-netto-nota').value = p.netto_nota || '';   // v9.6.7
    document.getElementById('mac-pezzo-note').value = p.note || '';
    const sc = document.getElementById('mac-pezzo-sconto');
    if (sc) { sc.checked = !!p.sconto_merce; document.getElementById('mac-pezzo-sconto-box').classList.toggle('hidden', !macScontoPronto()); }
    document.getElementById('mac-pezzo-qta-box').classList.add('hidden');
    document.getElementById('mac-pezzo-elimina').classList.remove('hidden');
    macPezzoAggiornaArticolo();
    macPezzoAggiornaStato();
    macPezzoCaricaStorico(p.id);
    if (typeof macEspRenderBox === 'function') macEspRenderBox(p);
    document.getElementById('mac-pezzo-modal').classList.remove('hidden');
}

function macChiudiPezzo() {
    document.getElementById('mac-pezzo-modal').classList.add('hidden');
    macPickerChiudi('mac-pezzo-art-search');
    macPezzoInModifica = null;
    macPezzoArticolo = null;
}

function macPezzoAggiornaArticolo() {
    const box = document.getElementById('mac-pezzo-art-scelto');
    const ricerca = document.getElementById('mac-pezzo-art-ricerca');
    const setInfo = document.getElementById('mac-pezzo-set-info');
    const a = macPezzoArticolo;
    if (a) {
        box.innerHTML = macArticoloSceltoHtml(a, macPezzoInModifica ? '' : 'data-mac-cambia="pezzo"');
        box.classList.remove('hidden');
        ricerca.classList.add('hidden');
    } else {
        box.innerHTML = '';
        box.classList.add('hidden');
        ricerca.classList.remove('hidden');
    }
    // Set: si creano i componenti
    if (a && !macPezzoInModifica && macIsSet(a.id)) {
        setInfo.innerHTML = '&#129513; &Egrave; un <strong>set</strong>: verr&agrave; creata una riga per ogni componente (' +
            macEsc(macDescrizioneComponenti(a.id)) + '), tutte con lo stesso cliente.';
        setInfo.classList.remove('hidden');
    } else if (macPezzoInModifica && macPezzoInModifica.set_id) {
        setInfo.innerHTML = '&#129513; Venduta nel <strong>' + macEsc(macNome(macArticolo(macPezzoInModifica.set_id))) + '</strong>';
        setInfo.classList.remove('hidden');
    } else {
        setInfo.innerHTML = '';
        setInfo.classList.add('hidden');
    }
    // Netto proposto = netto 1 del listino
    const netto = document.getElementById('mac-pezzo-netto');
    if (a && !macPezzoInModifica && !netto.value) netto.value = listinoNumeroPerForm(a.netto_1);
    document.getElementById('mac-pezzo-netto-box').classList.toggle('hidden', !!(a && !macPezzoInModifica && macIsSet(a.id)));
}

function macPezzoAggiornaStato() {
    document.querySelectorAll('#mac-pezzo-stati [data-stato]').forEach(b => {
        b.classList.toggle('active', b.dataset.stato === macPezzoStato);
    });
    const aiuto = document.getElementById('mac-pezzo-stato-aiuto');
    const st = MAC_STATI[macPezzoStato];
    if (aiuto && st) aiuto.innerHTML = st.aiuto;   // contiene le parole dei colori (normale / daltonici)
    const serveNome = macPezzoStato !== 'IN_CASA';
    document.getElementById('mac-pezzo-cliente-label').innerHTML = 'Cliente' + (serveNome ? ' *' : ' <small>(vuoto = disponibile alla vendita)</small>');
}

async function macPezzoCaricaStorico(pezzoId) {
    const box = document.getElementById('mac-pezzo-storico');
    box.innerHTML = '';
    const { data, error } = await supabaseClient.from('macchine_movimenti').select('*')
        .eq('pezzo_id', pezzoId).order('created_at', { ascending: false }).limit(20);
    if (error || !data || data.length === 0) return;
    box.innerHTML = '<details><summary>&#128203; Storico di questa riga (' + data.length + ')</summary><ul>' +
        data.map(m => '<li><strong>' + macDataOra(m.created_at) + '</strong> ' + macEsc(m.tipo) +
            (m.dettaglio ? ' - ' + macEsc(m.dettaglio) : '') + ' <small>(' + macEsc(macChi(m.utente)) + ')</small></li>').join('') +
        '</ul></details>';
}

function macStatoTesto(s) {
    return s && MAC_STATI[s] ? MAC_STATI[s].etichetta.toUpperCase() : '-';
}

async function macSalvaPezzo(e) {
    if (e) e.preventDefault();
    const a = macPezzoArticolo;
    const p = macPezzoInModifica;
    const dispPrima = p ? macDisponibiliPrima([p.articolo_id]) : null;   // v9.7.2: proposte delle macchine finite
    const errori = [];
    if (!a) errori.push('Scegli l\'articolo dal listino');

    const cliente = listinoPulisciTesto(document.getElementById('mac-pezzo-cliente').value);
    const matricola = listinoPulisciTesto(document.getElementById('mac-pezzo-matricola').value);
    const note = listinoPulisciTesto(document.getElementById('mac-pezzo-note').value);
    let netto = listinoParseNumero(document.getElementById('mac-pezzo-netto').value);
    if (typeof netto === 'number' && isNaN(netto)) { errori.push('Il netto non &egrave; un numero valido'); netto = null; }
    const stato = macPezzoStato;
    const liberaOrdinata = stato === 'ORDINATA' && p && p.ordine_fornitore_id && !p.cliente;
    if (stato !== 'IN_CASA' && !cliente && !liberaOrdinata) errori.push('Per lo stato &quot;' + MAC_STATI[stato].etichetta + '&quot; serve il nome del cliente');

    let qta = 1;
    if (!p) {
        qta = parseInt(document.getElementById('mac-pezzo-qta').value, 10);
        if (!qta || qta < 1 || qta > MAC_MAX_QTA) errori.push('Quantit&agrave; non valida (da 1 a ' + MAC_MAX_QTA + ')');
        if (matricola && qta > 1) errori.push('Con la matricola la quantit&agrave; deve essere 1');
    }
    if (errori.length) {
        await showCustomAlert(errori.join('<br>'), 'Controlla i dati', '&#9888;&#65039;');
        return;
    }

    const adesso = new Date().toISOString();
    const utente = macUtente();
    const btn = document.getElementById('mac-pezzo-salva');
    btn.disabled = true;
    try {
        if (!p) {
            // NUOVA VOCE (se e' un set: una riga per ogni componente)
            const isSet = macIsSet(a.id);
            const elenco = isSet
                ? macComponenti(a.id).map(r => ({ art: macArticolo(r.componente_id), n: r.quantita * qta }))
                : [{ art: a, n: qta }];
            const nuovi = [];
            elenco.forEach(x => {
                if (!x.art) return;
                for (let i = 0; i < x.n; i++) {
                    const inCasa = stato === 'IN_CASA' || stato === 'CONSEGNATA';
                    nuovi.push({
                        articolo_id: x.art.id,
                        stato: stato,
                        cliente: cliente,
                        matricola: isSet ? null : matricola,
                        netto_carico: inCasa ? (isSet ? (x.art.netto_1 !== undefined ? x.art.netto_1 : null) : netto) : null,
                        set_id: isSet ? a.id : null,
                        note: note,
                        data_carico: inCasa ? adesso : null,
                        data_consegna: stato === 'CONSEGNATA' ? adesso : null,
                        updated_at: adesso,
                        updated_by: utente
                    });
                }
            });
            const { data, error } = await supabaseClient.from('macchine_pezzi').insert(nuovi).select('*');
            if (error) throw error;
            await macRegistra((data || []).map(r => ({
                pezzo_id: r.id, articolo_id: r.articolo_id, tipo: 'NUOVA VOCE', stato_prima: null, stato_dopo: r.stato,
                cliente: r.cliente, matricola: r.matricola, netto: r.netto_carico,
                dettaglio: macStatoTesto(r.stato) + (r.cliente ? ' - ' + r.cliente : ' - DISPONIBILE') + (isSet ? ' (' + macNome(a) + ')' : '')
            })));
        } else {
            // MODIFICA
            const agg = { stato: stato, cliente: cliente, matricola: matricola, netto_carico: netto, note: note, updated_at: adesso, updated_by: utente };
            // v9.6.7: nota del netto (solo se la colonna c'e' o se e' stata scritta)
            const notaEl = document.getElementById('mac-pezzo-netto-nota');
            if (notaEl) { const nv = listinoPulisciTesto(notaEl.value || '') || null; if (nv || Object.prototype.hasOwnProperty.call(p, 'netto_nota')) agg.netto_nota = nv; }
            // dic 2026: sconto merce = arrivata gratis, netto 0
            const scEl = document.getElementById('mac-pezzo-sconto');
            if (scEl && macScontoPronto()) {
                agg.sconto_merce = scEl.checked;
                if (scEl.checked) { agg.netto_carico = 0; agg.netto_ordine = 0; }
            }
            const eraInCasa = p.stato === 'IN_CASA' || p.stato === 'CONSEGNATA';
            const oraInCasa = stato === 'IN_CASA' || stato === 'CONSEGNATA';
            if (oraInCasa && !eraInCasa) agg.data_carico = adesso;
            if (!oraInCasa) agg.data_carico = null;
            if (stato === 'CONSEGNATA' && p.stato !== 'CONSEGNATA') agg.data_consegna = adesso;
            if (stato !== 'CONSEGNATA') agg.data_consegna = null;
            if (oraInCasa && agg.netto_carico === null && a && !agg.sconto_merce) agg.netto_carico = a.netto_1;
            // Tornata da ordinare: non e' piu' legata all'ordine al fornitore
            if (stato === 'DA_ORDINARE' && p.ordine_fornitore_id) agg.ordine_fornitore_id = null;
            // v8.4.0: assegnata a un cliente o non piu' in casa = non e' piu' in esposizione
            if (p.esposizione_id && (stato !== 'IN_CASA' || cliente)) { agg.esposizione_id = null; agg.esposizione_dal = null; }

            const { error } = await supabaseClient.from('macchine_pezzi').update(agg).eq('id', p.id);
            if (error) throw error;
            if (p.ordine_id && (p.matricola || '') !== (matricola || '')) macOrdiniDaAggiornare.add(p.ordine_id);

            const cambi = [];
            if (p.stato !== stato) cambi.push(macStatoTesto(p.stato) + ' \u2192 ' + macStatoTesto(stato));
            if ((p.cliente || '') !== (cliente || '')) cambi.push('CLIENTE ' + (p.cliente || 'NESSUNO') + ' \u2192 ' + (cliente || 'NESSUNO'));
            if ((p.matricola || '') !== (matricola || '')) cambi.push('MATRICOLA ' + (matricola || 'TOLTA'));
            if (!listinoStessoNumero(p.netto_carico, agg.netto_carico)) cambi.push('NETTO ' + (agg.netto_carico === null ? '-' : agg.netto_carico));
            if ((p.note || '') !== (note || '')) cambi.push('NOTE');
            if (agg.sconto_merce !== undefined && !!p.sconto_merce !== agg.sconto_merce) cambi.push(agg.sconto_merce ? 'IN SCONTO MERCE' : 'NON PIU\' IN SCONTO MERCE');
            if (cambi.length) {
                await macRegistra([{
                    pezzo_id: p.id, articolo_id: p.articolo_id, tipo: 'MODIFICA', stato_prima: p.stato, stato_dopo: stato,
                    cliente: cliente, matricola: matricola, netto: agg.netto_carico, dettaglio: cambi.join(' - ')
                }]);
            }
        }
    } catch (error) {
        console.error('Errore salvataggio riga quaderno:', error);
        btn.disabled = false;
        await showCustomAlert('Errore durante il salvataggio:<br>' + macEsc(error.message), 'Errore', '&#10060;');
        return;
    }
    btn.disabled = false;
    macChiudiPezzo();
    await macRicarica();
    const pDopo = p ? macPezzi.find(x => x.id === p.id) : null;
    if (dispPrima && pDopo && pDopo.cliente) await macProponiFiniti(dispPrima, 'ASSEGNATA A ' + pDopo.cliente + ' (QUADERNO)');   // v9.7.2
}

async function macEliminaPezzo() {
    const p = macPezzoInModifica;
    if (!p) return;
    const a = macArticolo(p.articolo_id);
    if (!window.confirm('Eliminare questa riga del quaderno?\n\n' + macNome(a) + (p.cliente ? ' - ' + p.cliente : '') +
        '\n\nUsalo solo per correggere un errore (resta comunque nel registro movimenti).')) return;
    const { error } = await supabaseClient.from('macchine_pezzi').delete().eq('id', p.id);
    if (error) {
        await showCustomAlert('Errore durante la cancellazione:<br>' + macEsc(error.message), 'Errore', '&#10060;');
        return;
    }
    await macRegistra([{
        pezzo_id: p.id, articolo_id: p.articolo_id, tipo: 'CANCELLATA', stato_prima: p.stato, stato_dopo: null,
        cliente: p.cliente, matricola: p.matricola, netto: p.netto_carico,
        dettaglio: 'RIGA ELIMINATA (' + macStatoTesto(p.stato) + (p.cliente ? ' - ' + p.cliente : '') + ')'
    }]);
    macChiudiPezzo();
    await macRicarica();
}

// ========================================
// CARICO MACCHINE
// ========================================
let macCaricoArticolo = null;

function macApriCarico(articoloId) {
    if (!macPuoCaricoSingolo()) return;   // v8.6.0: solo admin
    macCaricoArticolo = articoloId ? macArticolo(articoloId) : null;
    document.getElementById('mac-carico-qta').value = '1';
    document.getElementById('mac-carico-netto').value = '';
    document.getElementById('mac-carico-assegna').checked = true;
    document.getElementById('mac-carico-art-search').value = '';
    macSostScelti = [];
    document.getElementById('mac-carico-sost').checked = false;
    document.getElementById('mac-carico-sost-cerca').value = '';
    document.getElementById('mac-carico-sost-tutti').checked = false;
    macCaricoCodiceInSospeso = null;
    macCaricoLetture = 0;
    macCaricoMostraSospeso();
    macLettoreMessaggio('');
    macCaricoAggiorna();
    document.getElementById('mac-carico-modal').classList.remove('hidden');
    if (!macCaricoArticolo) setTimeout(() => document.getElementById('mac-carico-art-search').focus(), 50);
}

function macChiudiCarico() {
    document.getElementById('mac-carico-modal').classList.add('hidden');
    macPickerChiudi('mac-carico-art-search');
    macCaricoArticolo = null;
    macCaricoCodiceInSospeso = null;
    macLettoreReset();
}

// Pezzi in attesa di un articolo: prima i clienti (ordinate o da ordinare) in ordine di data
// dell'ordine cliente (chi ha ordinato prima riceve prima), poi le ordinate senza cliente
// (prestagionali liberi), dalla piu' vecchia come ordine al fornitore.
function macInAttesa(articoloId) {
    const clienti = macPezzi.filter(p => p.articolo_id === articoloId && p.cliente &&
        (p.stato === 'ORDINATA' || p.stato === 'DA_ORDINARE')).sort(macConfrontaAttesa);
    const libere = macPezzi.filter(p => p.articolo_id === articoloId && !p.cliente && p.stato === 'ORDINATA').sort(macConfrontaOf);
    return clienti.concat(libere);
}

// v8.4.0: netto d'acquisto scritto nell'ordine al fornitore (macchine_pezzi.netto_ordine) della prima macchina
// ordinata che arriva per questo articolo: { netto, of } oppure null. Al carico si propone al posto del netto 1.
function macNettoOrdine(articoloId) {
    // dic 2026: le macchine in sconto merce (netto 0) non danno il prezzo da proporre
    const p = macInAttesa(articoloId).find(x => x.stato === 'ORDINATA' && !x.sconto_merce && x.netto_ordine !== null && x.netto_ordine !== undefined);
    return p ? { netto: Number(p.netto_ordine), of: typeof macOf === 'function' ? macOf(p.ordine_fornitore_id) : null } : null;
}
function macNettoProposto(a) {
    const o = a ? macNettoOrdine(a.id) : null;
    return o ? o.netto : (a ? a.netto_1 : null);
}

// Nome da mostrare per un pezzo in attesa
function macNomeAttesa(p) {
    return p.cliente || 'ordinata senza cliente';
}

// Cosa succede caricando N pezzi di un articolo (assegnando ai clienti in attesa).
// Le macchine ordinate al fornitore sono "posti": se la macchina arrivata va a un cliente
// che era ancora DA ORDINARE, un posto ordinato in piu' non serve piu':
//  - prima si toglie una ordinata senza cliente (prestagionale libero, la piu' vecchia)
//  - poi la ordinata del cliente arrivato per ultimo torna DA ORDINARE
// L'ordine al fornitore del posto tolto passa alla macchina arrivata (nel libro risulta arrivata).
// v9.4.0 (dic 2026): il carico NON decide piu' da solo. Chi carica sceglie quali macchine in attesa sono
// arrivate (finestra macScegliArrivi); AGRIDESK propone soltanto (prima i clienti con la macchina gia' ordinata
// al fornitore, da chi aspetta da piu' tempo; poi le ordinate senza cliente, dall'ordine piu' vecchio).
// Niente piu' righe tolte o clienti rimessi "da ordinare" in automatico: le macchine non scelte restano come sono.
function macCandidatiCarico(articoloId) {
    const ordCli = macPezzi.filter(p => p.articolo_id === articoloId && p.stato === 'ORDINATA' && p.cliente).sort(macConfrontaAttesa);
    const ordLib = macPezzi.filter(p => p.articolo_id === articoloId && p.stato === 'ORDINATA' && !p.cliente).sort(macConfrontaOf);
    const daOrd = macPezzi.filter(p => p.articolo_id === articoloId && p.stato === 'DA_ORDINARE' && p.cliente).sort(macConfrontaAttesa);
    return ordCli.concat(ordLib, daOrd);
}

// Proposta: le prime N macchine ORDINATE al fornitore (le "da ordinare" non si propongono mai)
function macPropostaCarico(articoloId, n) {
    return macCandidatiCarico(articoloId).filter(p => p.stato === 'ORDINATA').slice(0, n);
}

// scelti = macchine scelte da chi carica (se mancano: la proposta, solo per l'anteprima)
function macPianoCarico(articoloId, n, scelti) {
    const arrivati = (scelti || macPropostaCarico(articoloId, n)).slice(0, n);
    return {
        arrivati: arrivati,
        clienti: arrivati.filter(p => p.cliente),
        libereArrivate: arrivati.filter(p => !p.cliente),
        nuovi: Math.max(0, n - arrivati.length),
        togliLibere: [],
        declassa: [],
        passaggi: []
    };
}

// Finestra "Per chi sono le macchine arrivate?": restituisce le macchine scelte (in ordine) oppure null se annullato.
// Se non c'e' nessuna macchina in attesa di quel modello non chiede niente.
// z-index 10040: sopra la finestra del carico (10000) e alle altre finestre delle macchine (max 10035)
function macScegliArrivi(art, n) {
    const cand = macCandidatiCarico(art.id);
    if (!cand.length) return Promise.resolve([]);
    // v9.6.0: metodo unico: senza un ordine chiaro (qui non c'e' la bolla) NESSUNA spunta proposta, sceglie chi carica
    const proposti = new Set();
    return new Promise(resolve => {
        const vecchio = document.getElementById('mac-arrivi-modal');
        if (vecchio) vecchio.remove();
        const m = document.createElement('div');
        m.id = 'mac-arrivi-modal';
        m.className = 'modal';
        m.style.zIndex = '10040';
        // v9.4.0: righe raggruppate per ordine al fornitore (dal piu' vecchio), poi le "non ancora ordinate"
        const riga = p => {
            const num = typeof omOrdineClienteTesto === 'function' ? omOrdineClienteTesto(p) : '';
            const chi = p.cliente ? '<strong>' + macEsc(p.cliente) + '</strong>' + (num ? ' <small>(ordine cliente ' + macEsc(num) + ')</small>' : '') : '<strong>Senza cliente</strong> <small>(magazzino / esposizione)</small>';
            return '<label class="mac-arrivi-riga"><input type="checkbox" data-pezzo="' + p.id + '"' + (proposti.has(p.id) ? ' checked' : '') + '>' +
                '<span class="mac-quadro mac-quadro-mini ' + MAC_STATI[p.stato].classe + '"></span>' +
                '<span class="mac-arrivi-testo">' + chi + '</span>' +
                (proposti.has(p.id) ? '<span class="mac-arrivi-prop">proposta</span>' : '') + '</label>';
        };
        const gruppi = [];
        cand.forEach(p => {
            const k = p.stato === 'ORDINATA' ? 'of' + (p.ordine_fornitore_id || 0) : 'da';
            let g = gruppi.find(x => x.k === k);
            if (!g) { g = { k: k, of: p.stato === 'ORDINATA' ? macOf(p.ordine_fornitore_id) : null, pezzi: [] }; gruppi.push(g); }
            g.pezzi.push(p);
        });
        gruppi.sort((x, y) => (x.k === 'da') - (y.k === 'da') ||
            String(x.of ? x.of.data : '0000').localeCompare(String(y.of ? y.of.data : '0000')));
        const titolo = g => {
            if (g.k === 'da') return '<span class="mac-arrivi-daord">Clienti con macchina NON ancora ordinata al fornitore</span>';
            const o = g.of;
            if (!o) return 'Ordinate al fornitore (ordine non trovato)';
            const sez = macOfSezione(o.sezione_id);
            return 'Ordine al fornitore del <strong>' + macDataCorta(o.data) + '</strong>' + (o.marchio ? ' &middot; ' + macEsc(o.marchio) : '') +
                (sez ? ' &middot; ' + macEsc(sez.nome) : '') + (o.operatore ? ' &middot; ' + macEsc(o.operatore) : '') +
                (o.consegna ? ' &middot; ' + macEsc(o.consegna) : '');
        };
        const gruppoHtml = (g, i) => '<div class="mac-arrivi-gruppo">' +
            '<div class="mac-arrivi-gtesta"><span>' + titolo(g) + ' <small>(' + g.pezzi.length + ')</small></span>' +
            '<button type="button" class="btn-secondary mac-btn-piccolo" data-gruppo="' + i + '">Spunta tutto questo ordine</button></div>' +
            g.pezzi.map(riga).join('') + '</div>';
        m.innerHTML = '<div class="modal-content mac-modal-content">' +
            '<div class="modal-header"><h3>Per chi sono le macchine arrivate?</h3></div>' +
            '<div class="mac-arrivi-corpo">' +
                '<p>Arrivano <strong>' + n + ' &times; ' + macEsc(macNome(art)) + '</strong>. <strong>Scegli tu</strong> da quale ordine al fornitore arrivano e per chi sono ' +
                '(spunta le macchine o &quot;Spunta tutto questo ordine&quot;). Se non arrivano da un ordine (es. rientro dal conto visione) non spuntare niente.</p>' +
                '<div class="mac-arrivi-lista">' + gruppi.map(gruppoHtml).join('') + '</div>' +
                '<p class="mac-arrivi-conta" id="mac-arrivi-conta"></p>' +
                '<p class="mac-aiuto">Le macchine che non scegli restano come sono (ordinate o da ordinare). Se ne scegli meno di ' + n +
                ', le altre entrano come disponibili alla vendita.</p>' +
            '</div>' +
            '<div class="modal-buttons">' +
                '<button type="button" class="btn-secondary" id="mac-arrivi-annulla">Annulla il carico</button>' +
                '<button type="button" class="btn-primary" id="mac-arrivi-ok">Conferma</button>' +
            '</div></div>';
        document.body.appendChild(m);
        const scelte = () => Array.from(m.querySelectorAll('input[data-pezzo]:checked')).map(c => Number(c.dataset.pezzo));
        const conta = () => {
            const k = scelte().length;
            const liberi = n - k;
            document.getElementById('mac-arrivi-conta').innerHTML = 'Scelte <strong>' + k + ' di ' + n + '</strong>' +
                (liberi > 0 ? ' &middot; ' + liberi + ' entr' + (liberi === 1 ? 'a' : 'ano') + ' come disponibil' + (liberi === 1 ? 'e' : 'i') : '');
        };
        m.addEventListener('change', e => {
            if (!e.target.matches('input[data-pezzo]')) return;
            if (e.target.checked && scelte().length > n) {
                e.target.checked = false;
                showCustomAlert('Arrivano solo ' + n + ' macchine: togli prima una spunta.', 'Troppe scelte', '&#9888;&#65039;');
            }
            conta();
        });
        // "Spunta tutto questo ordine": toglie le altre spunte e spunta le righe di quell'ordine (al massimo n)
        m.addEventListener('click', e => {
            const bt = e.target.closest('button[data-gruppo]');
            if (!bt) return;
            const g = gruppi[Number(bt.dataset.gruppo)];
            m.querySelectorAll('input[data-pezzo]').forEach(c => { c.checked = false; });
            g.pezzi.slice(0, n).forEach(p => { const c = m.querySelector('input[data-pezzo="' + p.id + '"]'); if (c) c.checked = true; });
            conta();
            if (g.pezzi.length > n) showCustomAlert('In questo ordine ci sono ' + g.pezzi.length + ' macchine ma ne arrivano ' + n +
                ': ho spuntato le prime ' + n + '. Controlla che siano quelle giuste.', 'Controlla', '&#9888;&#65039;');
        });
        const fine = v => { m.remove(); resolve(v); };
        m.querySelector('#mac-arrivi-annulla').addEventListener('click', () => fine(null));
        m.querySelector('#mac-arrivi-ok').addEventListener('click', () => {
            const ids = scelte();
            fine(cand.filter(p => ids.indexOf(p.id) !== -1));
        });
        conta();
    });
}

// Elenco di cosa caricare: [{ art, n, netto }]
function macCaricoElenco() {
    const a = macCaricoArticolo;
    if (!a) return [];
    const qta = parseInt(document.getElementById('mac-carico-qta').value, 10) || 0;
    if (macIsSet(a.id)) {
        return macComponenti(a.id).map(r => {
            const art = macArticolo(r.componente_id);
            return { art: art, n: r.quantita * qta, netto: art ? art.netto_1 : null };
        }).filter(x => x.art);
    }
    const netto = listinoParseNumero(document.getElementById('mac-carico-netto').value);
    return [{ art: a, n: qta, netto: (typeof netto === 'number' && !isNaN(netto)) ? netto : null }];
}

function macCaricoAggiorna() {
    const a = macCaricoArticolo;
    const box = document.getElementById('mac-carico-art-scelto');
    const ricerca = document.getElementById('mac-carico-art-ricerca');
    const dettagli = document.getElementById('mac-carico-dettagli');
    if (!a) {
        box.innerHTML = '';
        box.classList.add('hidden');
        ricerca.classList.remove('hidden');
        dettagli.classList.add('hidden');
        return;
    }
    box.innerHTML = macArticoloSceltoHtml(a, 'data-mac-cambia="carico"');
    box.classList.remove('hidden');
    ricerca.classList.add('hidden');
    dettagli.classList.remove('hidden');

    const isSet = macIsSet(a.id);
    const nettoEl = document.getElementById('mac-carico-netto');
    // v8.4.0: se c'e' una macchina ordinata con il prezzo dell'ordine, si propone quello (si puo' cambiare)
    const nOrd = isSet ? null : macNettoOrdine(a.id);
    if (!isSet && !nettoEl.value) nettoEl.value = listinoNumeroPerForm(nOrd ? nOrd.netto : a.netto_1);
    const nettoDa = document.getElementById('mac-carico-netto-da');
    if (nettoDa) nettoDa.innerHTML = nOrd ? '(proposto il prezzo dell\'ordine' + (nOrd.of ? ' del ' + macDataCorta(nOrd.of.data) : '') +
        (a.netto_1 !== null && a.netto_1 !== undefined && !listinoStessoNumero(a.netto_1, nOrd.netto) ? '; netto 1 del listino ' + macEuro(a.netto_1) : '') + ')' : '(proposto il netto 1)';
    document.getElementById('mac-carico-netto-box').classList.toggle('hidden', isSet);
    document.getElementById('mac-carico-qta-label').innerHTML = isSet ? 'Quanti set *' : 'Quantit&agrave; *';

    const setInfo = document.getElementById('mac-carico-set-info');
    if (isSet) {
        setInfo.innerHTML = '&#129513; &Egrave; un <strong>set</strong>: in magazzino vengono caricati i singoli componenti, ognuno con il suo netto 1.';
        setInfo.classList.remove('hidden');
    } else {
        setInfo.classList.add('hidden');
    }
    macCaricoMatricole();
    macSostRender();
    macCaricoAnteprima();
}

// ---------- "Arrivata al posto di..." (modello diverso da quello ordinato) ----------
// Es. ordinata una HLA 135 per ROSSI, arriva una HLA 140: si carica la 140 e si sceglie la riga
// HLA 135 di ROSSI. ROSSI prende la 140 (in casa), la 135 si toglie dal quaderno, la riga dell'ordine
// cliente diventa HLA 140 (se la riga aveva piu' pezzi si divide) e il PDF viene rifatto.
// L'ordine al fornitore passa alla macchina arrivata (nel libro risulta arrivata).
let macSostScelti = [];   // id dei pezzi sostituiti (al massimo la quantita' caricata)

function macSostPuo() {
    return MAC_SOSTITUZIONE_RUOLI.includes(currentUserRole);
}

// Macchine che aspettano un altro modello (ordinate o da ordinare), non dentro un set
function macSostCandidate() {
    const a = macCaricoArticolo;
    if (!a) return [];
    const tutti = document.getElementById('mac-carico-sost-tutti').checked;
    const cerca = listinoPulisciTesto(document.getElementById('mac-carico-sost-cerca').value) || '';
    return macPezzi.filter(p => {
        if (p.articolo_id === a.id || p.set_id) return false;
        if (p.stato !== 'ORDINATA' && p.stato !== 'DA_ORDINARE') return false;
        const art = macArticolo(p.articolo_id);
        if (!tutti && (!art || art.marchio !== a.marchio)) return false;
        if (cerca) {
            const testo = [art ? macNome(art) : '', p.cliente || '', omOrdineClienteTesto(p)].join(' ').toUpperCase();
            if (!cerca.split(' ').every(w => testo.indexOf(w) !== -1)) return false;
        }
        return true;
    }).sort((x, y) => {
        const ax = macArticolo(x.articolo_id), ay = macArticolo(y.articolo_id);
        return listinoConfronta(ax ? macNome(ax) : '', ay ? macNome(ay) : '') || macConfrontaAttesa(x, y);
    });
}

function omOrdineClienteTesto(p) {
    const o = p.ordine_id ? macOrdiniInfo[p.ordine_id] : null;
    return o ? o.numero + '/' + o.anno : '';
}

function macSostRender() {
    const box = document.getElementById('mac-carico-sost-box');
    const lista = document.getElementById('mac-carico-sost-lista');
    const a = macCaricoArticolo;
    const ok = a && macSostPuo() && !macIsSet(a.id);
    box.classList.toggle('hidden', !ok);
    if (!ok) { macSostScelti = []; return; }
    const attivo = document.getElementById('mac-carico-sost').checked;
    document.getElementById('mac-carico-sost-pannello').classList.toggle('hidden', !attivo);
    if (!attivo) { macSostScelti = []; return; }
    const qta = parseInt(document.getElementById('mac-carico-qta').value, 10) || 0;
    if (macSostScelti.length > qta) macSostScelti = macSostScelti.slice(0, qta);
    const cand = macSostCandidate();
    // le scelte restano anche se la ricerca le nasconde
    const scelti = macSostScelti.map(id => macPezzi.find(p => p.id === id)).filter(Boolean);
    const visibili = scelti.concat(cand.filter(p => macSostScelti.indexOf(p.id) === -1));
    lista.innerHTML = '<div class="mac-sost-conta">Scelte <strong>' + macSostScelti.length + '</strong> su ' + qta +
        ' (le altre ' + Math.max(0, qta - macSostScelti.length) + ' si caricano normalmente)</div>' +
        (visibili.length === 0 ? '<p class="mac-aiuto">Nessuna macchina ordinata o da ordinare ' +
            (document.getElementById('mac-carico-sost-tutti').checked ? '' : 'di ' + macEsc(a.marchio || '') + ' ') + 'da sostituire.</p>' :
        visibili.slice(0, 60).map(p => {
            const art = macArticolo(p.articolo_id);
            const on = macSostScelti.indexOf(p.id) !== -1;
            const num = omOrdineClienteTesto(p);
            const of = p.stato === 'ORDINATA' ? macOfTesto(p) : '';
            return '<label class="mac-sost-voce' + (on ? ' scelta' : '') + '">' +
                '<input type="checkbox" data-sost="' + p.id + '"' + (on ? ' checked' : '') + '>' +
                '<span class="mac-quadro mac-quadro-mini ' + MAC_STATI[p.stato].classe + '"></span>' +
                '<span><strong>' + macEsc(art ? macNome(art) : '-') + '</strong> &mdash; ' +
                    (p.cliente ? macEsc(p.cliente) + (num ? ' <small>(' + num + ')</small>' : '') : '<em>ordinata senza cliente</em>') +
                    (of ? '<br><small>' + macEsc(of) + '</small>' : (p.stato === 'DA_ORDINARE' ? '<br><small>da ordinare</small>' : '')) + '</span>' +
            '</label>';
        }).join(''));
}

// Riga dell'ordine cliente: diventa il nuovo modello (o si divide se aveva piu' pezzi). Ritorna l'id della riga per il pezzo nuovo.
async function macSostAggiornaRiga(p, nuovoArt, adesso, utente) {
    if (!p.ordine_riga_id) return null;
    const { data: riga, error } = await supabaseClient.from('macchine_ordini_righe').select('*').eq('id', p.ordine_riga_id).single();
    if (error) throw error;
    const descr = (typeof ordDescrizioneArticolo === 'function') ? ordDescrizioneArticolo(nuovoArt)
        : [nuovoArt.attrezzo, nuovoArt.marchio, nuovoArt.modello, nuovoArt.note].filter(Boolean).join(' ');
    if (!riga || riga.quantita <= 1) {
        const { error: e2 } = await supabaseClient.from('macchine_ordini_righe')
            .update({ articolo_id: nuovoArt.id, descrizione: descr, codice: nuovoArt.modello || null }).eq('id', p.ordine_riga_id);
        if (e2) throw e2;
        return p.ordine_riga_id;
    }
    // La riga aveva piu' pezzi: un pezzo in meno sulla vecchia, una riga nuova con il modello arrivato
    const prezzoUno = (riga.prezzo_totale !== null && riga.prezzo_totale !== undefined)
        ? Math.round(Number(riga.prezzo_totale) / riga.quantita * 100) / 100 : null;
    const { error: e3 } = await supabaseClient.from('macchine_ordini_righe').update({
        quantita: riga.quantita - 1,
        prezzo_totale: prezzoUno === null ? riga.prezzo_totale : Math.round((Number(riga.prezzo_totale) - prezzoUno) * 100) / 100
    }).eq('id', riga.id);
    if (e3) throw e3;
    const { data: altre } = await supabaseClient.from('macchine_ordini_righe').select('*').eq('ordine_id', riga.ordine_id);
    // v9.8.0: la consegna a domicilio resta l'ultima riga (la posizione delle macchine va a EASY)
    const posizione = Math.max(0, ...(altre || []).filter(r => !r.servizio).map(r => r.posizione || 0)) + 1;
    for (const s of (altre || []).filter(r => r.servizio)) {
        const { error: eS } = await supabaseClient.from('macchine_ordini_righe').update({ posizione: posizione + 1 }).eq('id', s.id);
        if (eS) throw eS;
    }
    const nuova = {
        ordine_id: riga.ordine_id, posizione: posizione, articolo_id: nuovoArt.id, descrizione: descr, codice: nuovoArt.modello || null,
        quantita: 1, prezzo_totale: prezzoUno, disponibilita: riga.disponibilita
    };
    if (Object.prototype.hasOwnProperty.call(riga, 'montaggio')) nuova.montaggio = riga.montaggio;
    const { data: ins, error: e4 } = await supabaseClient.from('macchine_ordini_righe').insert([nuova]).select('id').single();
    if (e4) throw e4;
    return ins.id;
}

// Una macchina arrivata al posto di un'altra: p = pezzo che aspettava il modello vecchio
async function macSostituisci(p, nuovoArt, netto, matricola) {
    const adesso = new Date().toISOString();
    const utente = macUtente();
    const vecchioArt = macArticolo(p.articolo_id);
    const num = omOrdineClienteTesto(p);
    const pre = num ? 'ORDINE ' + num + ' - ' : '';
    const rigaId = await macSostAggiornaRiga(p, nuovoArt, adesso, utente);
    const nuovo = {
        articolo_id: nuovoArt.id, stato: 'IN_CASA', cliente: p.cliente || null, ordine_id: p.ordine_id || null,
        ordine_riga_id: rigaId, matricola: matricola || null, netto_carico: netto, data_carico: adesso,
        ordine_fornitore_id: p.ordine_fornitore_id || null, updated_at: adesso, updated_by: utente
    };
    const { data, error } = await supabaseClient.from('macchine_pezzi').insert([nuovo]).select('*').single();
    if (error) throw error;
    const { error: e2 } = await supabaseClient.from('macchine_pezzi').delete().eq('id', p.id);
    if (e2) throw e2;
    macPezzi = macPezzi.filter(x => x.id !== p.id);
    macPezzi.push(data);
    if (data.ordine_riga_id && macRigheMontaggio[p.ordine_riga_id]) macRigheMontaggio[data.ordine_riga_id] = macRigheMontaggio[p.ordine_riga_id];
    if (p.ordine_id) macOrdiniDaAggiornare.add(p.ordine_id);
    await macRegistra([
        { pezzo_id: p.id, articolo_id: p.articolo_id, tipo: 'CARICO', stato_prima: p.stato, stato_dopo: null,
            cliente: p.cliente, matricola: null, netto: null,
            dettaglio: pre + 'SOSTITUITA: AL SUO POSTO E\' ARRIVATA ' + macNome(nuovoArt) },
        { pezzo_id: data.id, articolo_id: nuovoArt.id, tipo: 'CARICO', stato_prima: null, stato_dopo: 'IN_CASA',
            cliente: data.cliente, matricola: data.matricola, netto: netto,
            dettaglio: pre + 'ARRIVATA AL POSTO DI ' + (vecchioArt ? macNome(vecchioArt) : '-') + (p.cliente ? ' PER ' + p.cliente : ' (SENZA CLIENTE)') }
    ]);
    if (macArrivi) {
        if (data.cliente) macArrivi.clienti.push({ pezzo: data, art: nuovoArt, setArt: null });
        else macArrivi.liberi.push({ art: nuovoArt, n: 1, matricole: data.matricola ? [data.matricola] : [] });
    }
    return data;
}

// Campi matricola facoltativi (uno per macchina), non per i set
function macCaricoMatricole() {
    const box = document.getElementById('mac-carico-matricole');
    const a = macCaricoArticolo;
    const qta = parseInt(document.getElementById('mac-carico-qta').value, 10) || 0;
    if (!a || qta < 1 || qta > MAC_MAX_QTA) {
        box.innerHTML = '';
        return;
    }
    // set: le matricole sono della macchina del set (es. ASA 20 nel SET ASA 20); gli altri pezzi si fanno dal quaderno
    const princ = macIsSet(a.id) ? macComponentePrincipale(a.id) : null;
    if (macIsSet(a.id) && !princ) { box.innerHTML = ''; return; }
    const quante = princ ? qta * ((macComponenti(a.id).find(r => r.componente_id === princ.id) || {}).quantita || 1) : qta;
    const vecchi = Array.from(box.querySelectorAll('input')).map(i => i.value);
    let html = '<label>Matricole' + (princ ? ' di <strong>' + macEsc(macNome(princ)) + '</strong>' : '') +
        ' <small>(facoltative: scrivi, leggi il QR o il codice a barre' + (princ ? '; quelle degli altri pezzi dal quaderno' : '') + ')</small></label>';
    for (let i = 0; i < Math.min(quante, MAC_MAX_QTA); i++) {
        html += '<div class="mac-matr-riga">' +
            '<span class="mac-matr-num">' + (i + 1) + '</span>' +
            '<input type="text" id="mac-carico-matr-' + i + '" value="' + macEsc(vecchi[i] || '') + '" placeholder="Matricola" autocomplete="off">' +
            '<button type="button" class="mac-btn-scan" data-scan="mac-carico-matr-' + i + '" title="Leggi con la fotocamera">&#128247;</button>' +
            '</div>';
    }
    box.innerHTML = html;
}

function macCaricoAnteprima() {
    const box = document.getElementById('mac-carico-anteprima');
    const assegna = document.getElementById('mac-carico-assegna').checked;
    const elenco = macCaricoElenco();
    if (elenco.length === 0 || elenco.every(x => x.n < 1)) { box.innerHTML = ''; return; }
    let html = '<strong>Cosa succede:</strong><ul>';
    const sost = macSostScelti.map(id => macPezzi.find(p => p.id === id)).filter(Boolean);
    sost.forEach(p => {
        const art = macArticolo(p.articolo_id);
        const num = omOrdineClienteTesto(p);
        html += '<li>&#128260; al posto di <strong>' + macEsc(art ? macNome(art) : '-') + '</strong> ' +
            (p.cliente ? 'di <strong>' + macEsc(p.cliente) + '</strong>' + (num ? ' (l\'ordine ' + num + ' passa al modello arrivato)' : '') : '(ordinata senza cliente)') + '</li>';
    });
    elenco.forEach(x => {
        x = Object.assign({}, x, { n: x.n - (elenco.length === 1 ? sost.length : 0) });
        if (x.n < 1) return;
        const piano = assegna ? macPianoCarico(x.art.id, x.n) : null;
        const usati = piano ? piano.clienti : [];
        const liberi = x.n - usati.length;
        html += '<li><strong>' + macEsc(macNome(x.art)) + '</strong>: ' + x.n + ' pezz' + (x.n === 1 ? 'o' : 'i');
        if (usati.length) {
            html += '<br>&#128100; in attesa di questo modello (al salvataggio scegli tu per chi sono): ' + usati.map(p =>
                '<span class="mac-anteprima-cliente"><span class="mac-quadro mac-quadro-mini ' + MAC_STATI[p.stato].classe + '"></span>' + macEsc(p.cliente || '-') + '</span>'
            ).join(' ');
        }
        if (liberi > 0) html += '<br>&#9989; ' + liberi + ' disponibil' + (liberi === 1 ? 'e' : 'i') + ' alla vendita';
        if (piano && piano.declassa.length) {
            html += '<br><small>&#8617;&#65039; tornano DA ORDINARE (la loro macchina &egrave; andata a chi aveva ordinato prima): ' +
                piano.declassa.map(p => macEsc(p.cliente)).join(', ') + '</small>';
        }
        if (!assegna && macInAttesa(x.art.id).length) {
            html += '<br><small>&#9888;&#65039; ' + macInAttesa(x.art.id).length + ' clienti in attesa NON verranno assegnati</small>';
        }
        html += '</li>';
    });
    html += '</ul>';
    box.innerHTML = html;
}

// Carica N pezzi di UN articolo: prima ai clienti in attesa (se richiesto, chi ha ordinato prima),
// poi alle ordinate senza cliente (prestagionali liberi), il resto disponibili. Vedi macPianoCarico.
// Aggiorna anche macPezzi in memoria, cosi' piu' carichi di fila non assegnano due volte lo stesso cliente.
// opz: { art, n, netto, matricole: [], assegna, setArt, dettaglio, ddt: { numero, data } }
async function macCaricaPezzi(opz) {
    const adesso = new Date().toISOString();
    const utente = macUtente();
    const matricole = opz.matricole || [];
    // v8.6.0: DDT del fornitore (solo se scritto: senza DDT il carico funziona come prima)
    const ddt = opz.ddt && opz.ddt.numero ? { ddt_numero: opz.ddt.numero, ddt_data: opz.ddt.data || null } : null;
    const ddtTesto = ddt ? macDdtTesto(ddt.ddt_numero, ddt.ddt_data).toUpperCase() : '';
    const extra = (opz.setArt ? ' (' + macNome(opz.setArt) + ')' : '') + (opz.dettaglio ? ' - ' + opz.dettaglio : '') + (ddtTesto ? ' - ' + ddtTesto : '');
    // v9.4.0: le macchine arrivate le sceglie chi carica (mai in automatico)
    // Si chiede SEMPRE se ci sono macchine in attesa (anche senza "assegna automaticamente"), tranne il carico iniziale
    let scelti = [];
    const chiedi = opz.dettaglio !== 'CARICO INIZIALE' && (opz.assegna || macCandidatiCarico(opz.art.id).length > 0);
    if (chiedi) {
        scelti = opz.scelti || await macScegliArrivi(opz.art, opz.n);
        if (scelti === null) throw new Error('Carico annullato: ' + macNome(opz.art) + ' non caricato');
    }
    const piano = chiedi ? macPianoCarico(opz.art.id, opz.n, scelti) : { arrivati: [], clienti: [], libereArrivate: [], nuovi: opz.n, togliLibere: [], declassa: [], passaggi: [] };
    const attesa = piano.arrivati;
    const log = [];
    const caricati = [];   // v8.9.0: macchine entrate in casa con questo carico (per EASY)
    // dic 2026: SCONTO MERCE. Le macchine in sconto merce di questo carico (anche quelle "libere" tolte
    // perche' la macchina va a un cliente in attesa) passano alle macchine che arrivano: netto 0.
    const nSconto = piano.arrivati.concat(piano.togliLibere).filter(p => p.sconto_merce).length;
    const scontoSu = new Set(piano.arrivati.slice()
        .sort((x, y) => (y.sconto_merce ? 1 : 0) - (x.sconto_merce ? 1 : 0) || (x.cliente ? 1 : 0) - (y.cliente ? 1 : 0))
        .slice(0, nSconto));

    // 1. In attesa: diventano IN CASA (con cliente = assegnate, senza cliente = disponibili)
    for (let i = 0; i < attesa.length; i++) {
        const p = attesa[i];
        const statoPrima = p.stato;
        // v8.4.0: opz.nettoOrdine = ogni macchina ordinata prende il netto del suo ordine (se c'e')
        const sconto = scontoSu.has(p);
        const nettoP = sconto ? 0 : (opz.nettoOrdine && p.netto_ordine !== null && p.netto_ordine !== undefined ? Number(p.netto_ordine) : opz.netto);
        const agg = { stato: 'IN_CASA', data_carico: adesso, netto_carico: nettoP, updated_at: adesso, updated_by: utente };
        if (sconto || p.sconto_merce) agg.sconto_merce = sconto;
        if (ddt) Object.assign(agg, ddt);
        if (matricole[i]) agg.matricola = matricole[i];
        const passa = piano.passaggi.find(x => x.pezzo === p);
        if (passa) agg.ordine_fornitore_id = passa.of;
        if (p.ordine_id && agg.matricola) macOrdiniDaAggiornare.add(p.ordine_id);
        const { error } = await supabaseClient.from('macchine_pezzi').update(agg).eq('id', p.id);
        if (error) throw error;
        Object.assign(p, agg);
        caricati.push(p);
        log.push({
            pezzo_id: p.id, articolo_id: opz.art.id, tipo: 'CARICO', stato_prima: statoPrima, stato_dopo: 'IN_CASA',
            cliente: p.cliente, matricola: p.matricola, netto: nettoP,
            dettaglio: (p.cliente ? 'ARRIVATA PER ' + p.cliente : 'ARRIVATA (ORDINATA AL FORNITORE) - DISPONIBILE') + (sconto ? ' - IN SCONTO MERCE' : '') + extra
        });
    }

    // 2. Posti ordinati che non servono piu' (la macchina e' andata a chi aveva ordinato prima)
    for (const p of piano.togliLibere) {
        const { error } = await supabaseClient.from('macchine_pezzi').delete().eq('id', p.id);
        if (error) throw error;
        macPezzi = macPezzi.filter(x => x.id !== p.id);
        log.push({ pezzo_id: p.id, articolo_id: opz.art.id, tipo: 'CARICO', stato_prima: 'ORDINATA', stato_dopo: null,
            cliente: null, matricola: null, netto: null,
            dettaglio: 'ORDINATA SENZA CLIENTE - ARRIVATA E DATA A UN CLIENTE IN ATTESA (RIGA TOLTA)' + extra });
    }
    for (const p of piano.declassa) {
        const agg = { stato: 'DA_ORDINARE', ordine_fornitore_id: null, updated_at: adesso, updated_by: utente };
        const { error } = await supabaseClient.from('macchine_pezzi').update(agg).eq('id', p.id);
        if (error) throw error;
        Object.assign(p, agg);
        log.push({ pezzo_id: p.id, articolo_id: opz.art.id, tipo: 'CARICO', stato_prima: 'ORDINATA', stato_dopo: 'DA_ORDINARE',
            cliente: p.cliente, matricola: null, netto: null,
            dettaglio: 'TORNA DA ORDINARE: LA MACCHINA ARRIVATA E\' ANDATA A CHI AVEVA ORDINATO PRIMA' + extra });
    }

    // 3. Il resto: disponibili alla vendita
    const nuovi = [];
    for (let i = attesa.length; i < opz.n; i++) {
        nuovi.push(Object.assign({
            articolo_id: opz.art.id, stato: 'IN_CASA', cliente: null,
            matricola: matricole[i] || null,
            netto_carico: opz.netto, data_carico: adesso, updated_at: adesso, updated_by: utente
        }, ddt || {}));
    }
    if (nuovi.length) {
        const { data, error } = await supabaseClient.from('macchine_pezzi').insert(nuovi).select('*');
        if (error) throw error;
        (data || []).forEach(r => {
            macPezzi.push(r);
            caricati.push(r);
            log.push({
                pezzo_id: r.id, articolo_id: opz.art.id, tipo: 'CARICO', stato_prima: null, stato_dopo: 'IN_CASA',
                cliente: null, matricola: r.matricola, netto: opz.netto, dettaglio: 'DISPONIBILE' + extra
            });
        });
    }
    await macRegistra(log);
    // v8.9.0: a EASY (non il carico iniziale: quelle macchine c'erano gia'). v8.10.9: solo quelle per un cliente
    if (opz.dettaglio !== 'CARICO INIZIALE') await macEasyAccoda(caricati).catch(e => console.warn('EASY:', e.message));
    // Report del carico (montata / in scatola / in casa)
    if (macArrivi) {
        const ddtRep = ddt ? macDdtTesto(ddt.ddt_numero, ddt.ddt_data) : '';
        piano.clienti.forEach(p => macArrivi.clienti.push({ pezzo: p, art: opz.art, setArt: opz.setArt || null, ddt: ddtRep }));
        const liberi = piano.libereArrivate.length + nuovi.length;
        if (liberi) {
            macArrivi.liberi.push({ art: opz.art, n: liberi, ddt: ddtRep, setArt: opz.setArt || null,
                matricole: piano.libereArrivate.map(p => p.matricola).concat(nuovi.map(r => r.matricola)).filter(Boolean) });
        }
    }
    return {
        clienti: piano.clienti.map(p => p.cliente),
        disponibili: piano.libereArrivate.length + nuovi.length,
        declassati: piano.declassa.map(p => p.cliente)
    };
}

async function macSalvaCarico(e) {
    if (e) e.preventDefault();
    const a = macCaricoArticolo;
    const errori = [];
    if (!a) errori.push('Scegli l\'articolo dal listino');
    const qta = parseInt(document.getElementById('mac-carico-qta').value, 10);
    if (!qta || qta < 1 || qta > MAC_MAX_QTA) errori.push('Quantit&agrave; non valida (da 1 a ' + MAC_MAX_QTA + ')');
    if (a && !macIsSet(a.id)) {
        const n = listinoParseNumero(document.getElementById('mac-carico-netto').value);
        if (typeof n === 'number' && isNaN(n)) errori.push('Il netto non &egrave; un numero valido');
    }
    if (errori.length) {
        await showCustomAlert(errori.join('<br>'), 'Controlla i dati', '&#9888;&#65039;');
        return;
    }

    const assegna = document.getElementById('mac-carico-assegna').checked;
    const isSet = macIsSet(a.id);
    const matricole = [];
    const princ = isSet ? macComponentePrincipale(a.id) : null;
    {
        const campi = document.querySelectorAll('#mac-carico-matricole input[id^="mac-carico-matr-"]').length;
        for (let i = 0; i < (isSet ? campi : qta); i++) {
            const el = document.getElementById('mac-carico-matr-' + i);
            matricole.push(el ? listinoPulisciTesto(el.value) : null);
        }
        const doppie = matricole.filter(Boolean).filter((m, i, arr) => arr.indexOf(m) !== i);
        if (doppie.length) {
            await showCustomAlert('Matricola ripetuta: ' + macEsc(doppie[0]), 'Controlla i dati', '&#9888;&#65039;');
            return;
        }
    }

    const elenco = macCaricoElenco();
    const notaNetto = macNotaCarico(a);   // v8.4.0: per l'eventuale aggiornamento del netto 1
    // Arrivate al posto di altre macchine (solo modello singolo): vanno per prime, con le prime matricole
    const sost = isSet ? [] : macSostScelti.map(id => macPezzi.find(p => p.id === id))
        .filter(p => p && (p.stato === 'ORDINATA' || p.stato === 'DA_ORDINARE')).slice(0, qta);
    const btn = document.getElementById('mac-carico-salva');
    btn.disabled = true;
    const riepilogo = [];
    macArriviInizia();
    try {
        for (let j = 0; j < sost.length; j++) {
            const p = sost[j];
            const vecchio = macArticolo(p.articolo_id);
            await macSostituisci(p, a, elenco[0].netto, matricole[j]);
            riepilogo.push('&#128260; <strong>' + macEsc(macNome(a)) + '</strong> al posto di ' + macEsc(vecchio ? macNome(vecchio) : '-') +
                (p.cliente ? ' per <strong>' + macEsc(p.cliente) + '</strong>' : ''));
        }
        for (const x of elenco) {
            const n = x.n - (isSet ? 0 : sost.length);
            if (n < 1) continue;
            const res = await macCaricaPezzi({
                art: x.art, n: n, netto: x.netto,
                matricole: isSet ? (princ && x.art.id === princ.id ? matricole : []) : matricole.slice(sost.length),
                assegna: assegna, setArt: isSet ? a : null
            });
            riepilogo.push('<strong>' + macEsc(macNome(x.art)) + '</strong>: ' + n + ' caricat' + (n === 1 ? 'o' : 'i') +
                (res.clienti.length ? ' (' + res.clienti.length + ' ai clienti in attesa)' : '') +
                (res.declassati.length ? '<br><small>&#8617;&#65039; tornano da ordinare: ' + res.declassati.map(macEsc).join(', ') + '</small>' : ''));
        }
    } catch (error) {
        console.error('Errore carico macchine:', error);
        btn.disabled = false;
        await macRicarica();
        await showCustomAlert('Errore durante il carico:<br>' + macEsc(error.message) +
            '<br><br>Controlla nel quaderno cosa &egrave; stato salvato prima di riprovare.', 'Errore', '&#10060;');
        macArriviMostra();
        return;
    }
    btn.disabled = false;
    macChiudiCarico();
    if (!isSet) await macProponiNetto1([{ art: a, netto: elenco[0] ? listinoParseNumero(elenco[0].netto) : null }], notaNetto);
    await macRicarica();
    await showCustomAlert(riepilogo.join('<br>'), 'Carico registrato', '&#10004;');
    macArriviMostra();
}

// v8.4.0: dopo un carico, se il netto confermato e' diverso dal netto 1 del listino, si chiede se aggiornarlo.
// Si' = netto 1 -> netto 2 -> netto 3 (come l'import del listino) e riga nello storico dei netti (origine CARICO).
// Poi si chiede la nota 1 del nuovo netto, proposta = nota 1 di adesso (la vecchia resta anche in nota 2).
// No = il netto resta solo sulle macchine caricate. voci: [{ art, netto }] (i set no: i componenti hanno il loro netto 1)
async function macProponiNetto1(voci, dettaglio) {
    const viste = {};
    for (const v of voci) {
        const a = v.art;
        if (!a || macIsSet(a.id) || viste[a.id]) continue;
        viste[a.id] = true;
        const n = v.netto;
        // dic 2026: netto 0 (sconto merce) non si propone mai per il listino
        if (n === null || n === undefined || isNaN(n) || !Number(n) || listinoStessoNumero(a.netto_1, n)) continue;
        if (!window.confirm(macNome(a) + ': hai caricato a EUR ' + String(n).replace('.', ',') +
            (a.netto_1 !== null && a.netto_1 !== undefined ? ', nel listino il netto 1 e\' EUR ' + String(a.netto_1).replace('.', ',') : ', nel listino il netto 1 e\' vuoto') + '.\n\n' +
            'Aggiorno il NETTO 1 del listino a EUR ' + String(n).replace('.', ',') + '?\n' +
            '(il netto 1 di adesso passa a netto 2, e resta nello storico)\n\nAnnulla = resta solo sulle macchine caricate.')) continue;
        // Nota 1 del nuovo netto: proposta la nota 1 di adesso (es. condizioni di pagamento), si corregge o si aggiunge.
        // Vuota = si propone l'ordine / consegna. Annulla = nota 1 di adesso cosi' com'e'.
        const proposta = a.note_1 || listinoPulisciTesto(dettaglio || '') || '';
        const scritta = window.prompt('Nota 1 per il nuovo netto 1 di ' + macNome(a) + ' (EUR ' + String(n).replace('.', ',') + '):\n' +
            'proposta la nota 1 di adesso; correggila o aggiungi (es. ordine / consegna: ' + (dettaglio || '-') + ')', proposta);
        const nota = listinoPulisciTesto(scritta === null ? proposta : scritta) || null;
        const agg = { netto_1: n, note_1: nota };
        if (a.netto_1 !== null && a.netto_1 !== undefined) {
            agg.netto_2 = a.netto_1; agg.note_2 = a.note_1;
            agg.netto_3 = a.netto_2; agg.note_3 = a.note_2;
        }
        try {
            const { error } = await supabaseClient.from('listino_articoli').update(agg).eq('id', a.id);
            if (error) throw error;
            Object.assign(a, agg);
            const st = await supabaseClient.from('listino_storico_netti').insert([{
                articolo_id: a.id, modello: a.modello, netto: n, note: agg.note_1, origine: 'CARICO MACCHINE', utente: macUtente()
            }]);
            if (st.error) console.warn('Storico netti non scritto:', st.error.message);
        } catch (err) {
            await showCustomAlert('Netto 1 di ' + macEsc(macNome(a)) + ' non aggiornato:<br>' + macEsc(err.message), 'Listino', '&#10060;');
        }
    }
}

// Testo per la nota del netto 1: ordine e consegna della prima macchina ordinata di quell'articolo
function macNotaCarico(art) {
    const o = art ? macNettoOrdine(art.id) : null;
    if (!o || !o.of) return 'CARICO ' + macDataCorta(new Date().toISOString());
    return 'ORDINE ' + macDataCorta(o.of.data) + (o.of.consegna ? ' ' + o.of.consegna : '');
}

// Articolo non presente nel listino: si crea dal Listino Agrimacch (stessa finestra)
function macCreaArticoloListino() {
    if (typeof openListinoEdit !== 'function') return;
    macAttesaNuovoArticolo = true;
    openListinoEdit(null);
    // Codice letto col lettore e non ancora associato: lo propongo nel nuovo articolo
    const campo = document.getElementById('listino-edit-codice-barre');
    if (campo && macCaricoCodiceInSospeso && macCaricoAperto()) campo.value = macCaricoCodiceInSospeso;
}

let macAttesaNuovoArticolo = false;

// Chiamata da saveListinoEdit() dopo il salvataggio di un articolo
function macDopoSalvataggioListino(articoloId, nuovo) {
    if (!macAttesaNuovoArticolo) return;
    macAttesaNuovoArticolo = false;
    if (!nuovo || !articoloId) return;
    const modalCarico = document.getElementById('mac-carico-modal');
    const modalPezzo = document.getElementById('mac-pezzo-modal');
    if (modalCarico && !modalCarico.classList.contains('hidden')) {
        macCaricoArticolo = macArticolo(articoloId);
        document.getElementById('mac-carico-netto').value = '';
        macCaricoLetture = 0;
        macCaricoCodiceInSospeso = null;
        macCaricoMostraSospeso();
        macCaricoAggiorna();
    } else if (modalPezzo && !modalPezzo.classList.contains('hidden') && !macPezzoInModifica) {
        macPezzoArticolo = macArticolo(articoloId);
        document.getElementById('mac-pezzo-netto').value = '';
        macPezzoAggiornaArticolo();
    }
}

// ========================================
// CARICO CON IL LETTORE DI CODICI A BARRE (collegato al PC)
// ----------------------------------------
// Il lettore per il browser e' una tastiera: scrive il codice molto velocemente e preme Invio.
// Con la finestra Carico aperta:
// - prima scatola: l'articolo viene scelto da solo (quantita' 1)
// - altre scatole dello stesso modello: quantita' +1
// - scatola di un altro modello: avviso (prima si salva il carico in corso)
// - codice sconosciuto: si sceglie l'articolo e il codice resta salvato su quell'articolo
// - nel campo matricola un codice che non e' di un modello viene scritto come matricola
// Invio nella finestra Carico non salva mai: si salva solo col pulsante Carica.
// ========================================
const MAC_LETTORE_MIN_CARATTERI = 4;
const MAC_LETTORE_MAX_MS_TASTO = 50;   // il lettore scrive un carattere ogni pochi ms, una persona molto piu' lentamente
const macLettore = { buffer: '', inizio: 0, ultimo: 0, campo: null, valorePrima: '' };
let macCaricoCodiceInSospeso = null;   // codice letto ma non ancora associato a un articolo
let macCaricoLetture = 0;              // scatole lette col lettore per l'articolo scelto

function macCaricoAperto() {
    const m = document.getElementById('mac-carico-modal');
    return !!(m && !m.classList.contains('hidden'));
}

function macModaleSopraAperta() {
    return ['custom-alert-modal', 'listino-edit-modal', 'mac-scan-modal'].some(id => {
        const m = document.getElementById(id);
        return m && !m.classList.contains('hidden');
    });
}

function macLettoreReset() {
    macLettore.buffer = '';
    macLettore.inizio = 0;
    macLettore.ultimo = 0;
    macLettore.campo = null;
    macLettore.valorePrima = '';
}

function macCampoTesto(el) {
    return !!(el && el.tagName === 'INPUT' && ['text', 'number', 'search', ''].indexOf(el.type) !== -1);
}

function macLettoreTasto(e) {
    if (!macCaricoAperto() || macModaleSopraAperta()) { macLettoreReset(); return; }
    const L = macLettore;
    const ora = Date.now();

    if (e.key === 'Enter') {
        const campo = e.target;
        const n = L.buffer.length;
        const veloce = n >= MAC_LETTORE_MIN_CARATTERI && (ora - L.inizio) <= n * MAC_LETTORE_MAX_MS_TASTO;
        if (veloce) {
            e.preventDefault();
            e.stopPropagation();
            const codice = L.buffer;
            // Il lettore ha scritto il codice nel campo: lo tolgo e rimetto quello che c'era
            if (L.campo === campo && macCampoTesto(campo)) campo.value = L.valorePrima;
            macLettoreReset();
            macCaricoCodiceLetto(codice, campo);
            return;
        }
        macLettoreReset();
        if (campo && campo.closest && campo.closest('#mac-carico-form') && campo.tagName === 'INPUT') {
            e.preventDefault(); // Invio scritto a mano: non salva il carico
            macCaricoInvioManuale(campo);
        }
        return;
    }

    if (e.key === 'Shift') return; // il lettore usa Maiusc per le lettere maiuscole
    if (!e.key || e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) { macLettoreReset(); return; }
    if (!L.buffer || ora - L.ultimo > MAC_LETTORE_MAX_MS_TASTO) {
        L.buffer = '';
        L.inizio = ora;
        L.campo = e.target;
        L.valorePrima = macCampoTesto(e.target) ? e.target.value : '';
    }
    L.buffer += e.key;
    L.ultimo = ora;
}

// Invio premuto a mano (codice scritto con la tastiera o lettore lento)
function macCaricoInvioManuale(campo) {
    if (campo.id === 'mac-carico-art-search') {
        const valore = campo.value;
        if (listinoArticoloDaCodiceBarre(valore)) {
            campo.value = '';
            macCaricoCodiceLetto(valore, campo);
        }
        return;
    }
    if (campo.id && campo.id.indexOf('mac-carico-matr-') === 0) macCaricoProssimaMatricola(campo);
}

function macCaricoProssimaMatricola(campo) {
    const tutti = Array.from(document.querySelectorAll('#mac-carico-matricole input'));
    const i = tutti.indexOf(campo);
    const prossimo = tutti.slice(i + 1).find(x => !x.value) || tutti.find(x => !x.value);
    if (prossimo) prossimo.focus();
    else if (campo) campo.blur();
}

function macLettoreSuono(ok) {
    try {
        if (ok && typeof playSuccessSound === 'function') playSuccessSound();
        if (!ok && typeof playErrorSound === 'function') playErrorSound();
    } catch (e) { /* niente audio */ }
}

// Messaggio sotto l'articolo scelto (tipo: ok | err | info)
function macLettoreMessaggio(html, tipo) {
    const box = document.getElementById('mac-carico-lettore-msg');
    if (!box) return;
    box.className = 'mac-lettore-msg' + (html ? ' mac-lettore-' + (tipo || 'info') : '');
    box.innerHTML = html || '';
}

function macCaricoMostraSospeso() {
    const box = document.getElementById('mac-carico-codice-info');
    if (!box) return;
    if (!macCaricoCodiceInSospeso) {
        box.innerHTML = '';
        box.classList.add('hidden');
        return;
    }
    box.innerHTML = '&#127991;&#65039; Il codice <strong>' + macEsc(macCaricoCodiceInSospeso) + '</strong> non &egrave; ancora associato a nessun articolo.<br>' +
        'Cerca qui sopra l\'articolo giusto e sceglilo: il codice verr&agrave; salvato su quell\'articolo. ' +
        'Se non c\'&egrave; nel listino, crealo con il link qui sotto.<br>' +
        '<button type="button" class="mac-link" id="mac-carico-codice-annulla">Non associarlo</button>';
    box.classList.remove('hidden');
    const annulla = document.getElementById('mac-carico-codice-annulla');
    if (annulla) annulla.addEventListener('click', () => {
        macCaricoCodiceInSospeso = null;
        macCaricoMostraSospeso();
        document.getElementById('mac-carico-art-search').focus();
    });
}

// Salva il codice a barre su un articolo del listino
async function macAssociaCodice(art, codice) {
    const { error } = await supabaseClient.from('listino_articoli').update({ codice_barre: codice }).eq('id', art.id);
    if (error) {
        console.error('Errore salvataggio codice a barre:', error);
        const doppio = error.code === '23505';
        await showCustomAlert(doppio
            ? 'Il codice ' + macEsc(codice) + ' &egrave; gi&agrave; di un altro articolo (forse appena salvato da un collega). Ricarica la pagina.'
            : 'Codice a barre non salvato:<br>' + macEsc(error.message), 'Errore', '&#10060;');
        return false;
    }
    art.codice_barre = codice;
    return true;
}

// Articolo scelto dall'elenco nella finestra Carico
async function macCaricoSceltoDaElenco(a) {
    const codice = macCaricoCodiceInSospeso;
    if (codice) {
        const proprietario = listinoArticoloDaCodiceBarre(codice);
        if (proprietario && proprietario.id !== a.id) {
            await showCustomAlert('Il codice ' + macEsc(codice) + ' &egrave; gi&agrave; di &quot;' + macEsc(macNome(proprietario)) + '&quot;.', 'Codice gi&agrave; usato', '&#9888;&#65039;');
            return;
        }
        if (!proprietario) {
            if (a.codice_barre && !window.confirm('"' + macNome(a) + '" ha gi\u00e0 il codice a barre ' + a.codice_barre +
                '.\n\nSostituirlo con ' + codice + '?')) {
                macCaricoCodiceInSospeso = null;
                macCaricoMostraSospeso();
            } else if (!(await macAssociaCodice(a, codice))) {
                return;
            }
        }
    }
    const salvato = !!codice && listinoStessoCodiceBarre(a.codice_barre, codice);
    macCaricoCodiceInSospeso = null;
    macCaricoMostraSospeso();
    macCaricoArticolo = a;
    macCaricoLetture = 0;
    document.getElementById('mac-carico-qta').value = '1';
    document.getElementById('mac-carico-netto').value = '';
    macCaricoAggiorna();
    macLettoreMessaggio(salvato
        ? '&#10004; Codice ' + macEsc(codice) + ' salvato su questo articolo. Le prossime scatole le riconosce da solo.'
        : '', 'ok');
}

// Codice letto dal lettore con la finestra Carico aperta
async function macCaricoCodiceLetto(codiceGrezzo, campo) {
    const codice = listinoPulisciCodiceBarre(codiceGrezzo);
    if (!codice) return;
    macPickerChiudi('mac-carico-art-search');
    const art = listinoArticoloDaCodiceBarre(codice);
    const scelto = macCaricoArticolo;
    const qtaEl = document.getElementById('mac-carico-qta');

    if (art) {
        if (!art.attivo) {
            macLettoreSuono(false);
            macLettoreMessaggio('&#10060; Il codice ' + macEsc(codice) + ' &egrave; di <strong>' + macEsc(macNome(art)) +
                '</strong>, che &egrave; tra gli articoli cancellati del listino. Ripristinalo dal Listino Agrimacch e rileggi la scatola.', 'err');
            return;
        }
        if (!scelto) {
            // Prima scatola: scelgo l'articolo
            macCaricoCodiceInSospeso = null;
            macCaricoMostraSospeso();
            macCaricoArticolo = art;
            qtaEl.value = '1';
            document.getElementById('mac-carico-netto').value = '';
            macCaricoAggiorna();
            macCaricoLetture = 1;
            macLettoreSuono(true);
            macLettoreMessaggio('&#128230; Letta 1 scatola. Leggi le altre scatole dello stesso modello: la quantit&agrave; sale da sola.', 'ok');
            return;
        }
        if (scelto.id === art.id) {
            // Articolo scelto a mano con quantita' 1: la prima scatola letta e' quella
            const attuale = parseInt(qtaEl.value, 10) || 0;
            const qta = (macCaricoLetture === 0 && attuale <= 1) ? 1 : attuale + 1;
            macCaricoLetture++;
            if (qta > MAC_MAX_QTA) {
                macLettoreSuono(false);
                macLettoreMessaggio('&#9888;&#65039; Massimo ' + MAC_MAX_QTA + ' pezzi per carico: salva questo carico e continua con un altro.', 'err');
                return;
            }
            qtaEl.value = String(qta);
            macCaricoMatricole();
            macCaricoAnteprima();
            macLettoreSuono(true);
            macLettoreMessaggio('&#128230; ' + (qta === 1 ? 'Letta <strong>1</strong> scatola' : 'Lette <strong>' + qta + '</strong> scatole') + ' di questo modello.', 'ok');
            return;
        }
        macLettoreSuono(false);
        macLettoreMessaggio('&#9888;&#65039; Hai letto <strong>' + macEsc(macNome(art)) + '</strong>, ma stai caricando <strong>' +
            macEsc(macNome(scelto)) + '</strong>.<br>Salva prima questo carico (pulsante Carica), poi rileggi l\'altra scatola.', 'err');
        return;
    }

    // Codice che non e' di nessun modello
    if (campo && campo.id && campo.id.indexOf('mac-carico-matr-') === 0) {
        // Nel campo matricola: e' la matricola
        campo.value = listinoPulisciTesto(codiceGrezzo) || '';
        macLettoreSuono(true);
        macCaricoProssimaMatricola(campo);
        return;
    }
    if (!scelto) {
        macCaricoCodiceInSospeso = codice;
        macCaricoMostraSospeso();
        macLettoreSuono(false);
        const cerca = document.getElementById('mac-carico-art-search');
        if (cerca) cerca.focus();
        return;
    }
    if (!scelto.codice_barre) {
        if (window.confirm('Il codice ' + codice + ' non \u00e8 associato a nessun articolo.\n\nAssociarlo a "' + macNome(scelto) + '"?\n\n' +
            '(Se invece \u00e8 una matricola, tocca prima il campo matricola e rileggila.)')) {
            if (await macAssociaCodice(scelto, codice)) {
                macLettoreSuono(true);
                macLettoreMessaggio('&#10004; Codice ' + macEsc(codice) + ' salvato su questo articolo. Le prossime scatole le riconosce da solo.', 'ok');
            }
        }
        return;
    }
    macLettoreSuono(false);
    macLettoreMessaggio('&#10060; Il codice ' + macEsc(codice) + ' non &egrave; di nessun articolo del listino (questo articolo ha il codice ' +
        macEsc(scelto.codice_barre) + ').<br>Se &egrave; una matricola, tocca prima il campo matricola e rileggila.', 'err');
}

// ========================================
// SCHEDA CARICO EXCEL (file unico per tutti i marchi)
// ----------------------------------------
// Colonne: quelle del listino + QUANTITA + MATRICOLE.
// Abbinamento con il listino: MARCHIO + MODELLO + NOTE (come l'import del listino).
// - Articolo non in listino -> viene creato (serve l'ATTREZZO)
// - Netto 1 diverso -> il listino scala netto 1 -> 2 -> 3 e scrive lo storico
// - Prezzi di vendita compilati -> aggiornano il listino (le celle vuote non cancellano niente)
// - QUANTITA vuota o 0 -> la riga aggiorna solo il listino
// ========================================
const MAC_EXCEL_COLONNE = Object.assign({}, LISTINO_COLONNE_EXCEL, {
    'QUANTITA': 'quantita', 'QTA': 'quantita', 'Q TA': 'quantita', 'PEZZI': 'quantita',
    'MATRICOLE': 'matricole', 'MATRICOLA': 'matricole'
});

const MAC_EXCEL_INTESTAZIONI = [
    'ATTREZZO', 'MARCHIO', 'ALIMENTAZIONE', 'TIPOLOGIA ALIM.', 'MODELLO', 'NOTE', 'QUANTITA',
    'NETTO 1', 'NOTE 1', 'VENDITA PROMO', 'SCADENZA PROMO', 'VENDITA IN SCATOLA', 'VENDITA NO PROMO', 'LISTINO', 'MATRICOLE',
    'CODICE A BARRE'
];
const MAC_EXCEL_CAMPI = ['attrezzo', 'marchio', 'alimentazione', 'tipologia_alimentazione', 'modello', 'note', 'quantita',
    'netto_1', 'note_1', 'vendita_promo', 'scadenza_promo', 'vendita_scatola', 'vendita_no_promo', 'listino', 'matricole',
    'codice_barre'];
const MAC_EXCEL_PREZZI = ['vendita_promo', 'scadenza_promo', 'vendita_scatola', 'vendita_no_promo', 'listino'];
const MAC_EXCEL_MAX_QTA = 200;

let macExcelRighe = null;     // righe lette dal file
let macExcelNomeFile = '';
let macExcelPiano = null;     // piano calcolato (si ricalcola se cambiano le caselline)

function macExcelIntestazione(h) {
    return listinoNormalizzaIntestazione(h)
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/'/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

// ---------- Modello da scaricare ----------
function macExcelPopolaMarchi() {
    const sel = document.getElementById('mac-excel-marchio');
    if (!sel) return;
    const corrente = sel.value;
    const marchi = [...new Set(listinoArticoli.filter(a => a.attivo).map(a => a.marchio).filter(Boolean))].sort(listinoConfronta);
    sel.innerHTML = '<option value="">Modello vuoto</option>' +
        marchi.map(m => '<option value="' + macEsc(m) + '">Con gli articoli ' + macEsc(m) + '</option>').join('');
    sel.value = marchi.indexOf(corrente) !== -1 ? corrente : '';
}

function macExcelScaricaModello() {
    if (typeof XLSX === 'undefined') {
        showCustomAlert('Libreria Excel non caricata: aggiorna la pagina e riprova.', 'Errore', '&#10060;');
        return;
    }
    const marchio = document.getElementById('mac-excel-marchio').value;
    const righe = [MAC_EXCEL_INTESTAZIONI];
    if (marchio) {
        listinoOrdina(listinoArticoli.filter(a => a.attivo && a.marchio === marchio)).forEach(a => {
            const num = v => (v === null || v === undefined || v === '') ? null : (isNaN(Number(v)) ? v : Number(v));
            righe.push([
                a.attrezzo, a.marchio, a.alimentazione, a.tipologia_alimentazione, a.modello, a.note, null,
                num(a.netto_1), a.note_1, num(a.vendita_promo), a.scadenza_promo, num(a.vendita_scatola),
                num(a.vendita_no_promo), num(a.listino), null,
                a.codice_barre ? String(a.codice_barre) : null
            ]);
        });
    }
    const ws = XLSX.utils.aoa_to_sheet(righe);
    ws['!cols'] = [18, 14, 14, 14, 22, 30, 11, 11, 22, 13, 24, 13, 13, 11, 30, 18].map(w => ({ wch: w }));
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(righe.length - 1, 1), c: MAC_EXCEL_INTESTAZIONI.length - 1 } }) };

    const istruzioni = [
        ['CARICO MACCHINE DA EXCEL - ISTRUZIONI'],
        [''],
        ['Si compila il foglio CARICO: una riga per articolo (stesse colonne del Listino Agrimacch + QUANTITA + MATRICOLE + CODICE A BARRE).'],
        ['L\'articolo viene riconosciuto dal CODICE A BARRE (se c\'e\' ed e\' gia\' nel listino), altrimenti da MARCHIO + MODELLO + NOTE.'],
        ['CODICE A BARRE: facoltativo. Se lo scrivi viene salvato sull\'articolo. La cella vuota non cancella quello gia\' salvato.'],
        ['                Due articoli non possono avere lo stesso codice.'],
        ['Se la NOTE e\' vuota e nel listino c\'e\' un solo articolo con quel marchio e modello, viene abbinato a quello.'],
        [''],
        ['QUANTITA: quante macchine sono arrivate. Vuota o 0 = la riga aggiorna solo il listino (netti e prezzi).'],
        ['NETTO 1: il netto della conferma d\'ordine. Se e\' diverso da quello del listino, il listino si aggiorna'],
        ['          (netto 1 -> netto 2 -> netto 3 e storico). Vuoto = si usa il netto 1 del listino.'],
        ['PREZZI DI VENDITA / LISTINO: se compilati aggiornano il listino. Le celle vuote non cancellano niente.'],
        ['MATRICOLE: facoltative. Tre modi (vanno bene tutti):'],
        ['   a) una riga con QUANTITA 10 e nella cella MATRICOLE le 10 matricole separate da virgola, punto e virgola o a capo (Alt+Invio);'],
        ['   b) 10 righe uguali, una matricola per riga e QUANTITA 1 (le righe uguali vengono unite);'],
        ['   c) QUANTITA vuota e solo le matricole: tante macchine quante matricole.'],
        ['   Le matricole possono essere meno della QUANTITA (le altre si aggiungono dopo dal quaderno), mai di piu\'.'],
        [''],
        ['ARTICOLO NUOVO (non presente nel listino): viene creato. Servono ATTREZZO e MODELLO (o NOTE).'],
        ['SET: si carica il set e l\'app carica i singoli componenti (se il set e\' configurato nella scheda Set).'],
        [''],
        ['Le macchine arrivate vanno prima ai clienti che le aspettano (ordinate, poi da ordinare).'],
        ['Prima di salvare l\'app mostra un\'anteprima di tutto: niente viene modificato finche\' non confermi.']
    ];
    const wsIstr = XLSX.utils.aoa_to_sheet(istruzioni);
    wsIstr['!cols'] = [{ wch: 110 }];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'CARICO');
    XLSX.utils.book_append_sheet(wb, wsIstr, 'ISTRUZIONI');
    const oggi = new Date();
    const data = oggi.getFullYear() + String(oggi.getMonth() + 1).padStart(2, '0') + String(oggi.getDate()).padStart(2, '0');
    XLSX.writeFile(wb, 'CARICO_MACCHINE_' + (marchio ? marchio.replace(/[^A-Z0-9]+/g, '_') + '_' : '') + data + '.xlsx');
}

// ---------- Lettura del file ----------
function macExcelSelezionaFile() {
    macExcelAnnulla();
    document.getElementById('mac-excel-file').click();
}

function macExcelFileScelto(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    macExcelNomeFile = file.name;
    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const wb = XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
            const letto = macExcelLeggi(wb);
            if (letto.errori.length) {
                showCustomAlert(letto.errori.join('<br>'), 'File non valido', '&#10060;');
                return;
            }
            macExcelRighe = letto.righe;
            macExcelAggiornaAnteprima();
        } catch (err) {
            console.error('Errore lettura Excel carico macchine:', err);
            showCustomAlert('Non riesco a leggere il file:<br>' + macEsc(err.message), 'Errore', '&#10060;');
        }
    };
    reader.readAsArrayBuffer(file);
}

function macExcelLeggi(workbook) {
    const ris = { righe: [], errori: [] };
    let nome = workbook.SheetNames.find(n => macExcelIntestazione(n) === 'CARICO') || workbook.SheetNames[0];
    const ws = workbook.Sheets[nome];
    if (!ws || !ws['!ref']) {
        ris.errori.push('Il foglio &quot;' + macEsc(nome) + '&quot; &egrave; vuoto.');
        return ris;
    }
    const range = XLSX.utils.decode_range(ws['!ref']);
    let rigaInt = -1;
    let mappa = {};
    for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + 15); r++) {
        const m = {};
        for (let c = range.s.c; c <= range.e.c; c++) {
            const cell = listinoLeggiCella(ws, r, c);
            if (!cell) continue;
            const campo = MAC_EXCEL_COLONNE[macExcelIntestazione(cell.v)];
            if (campo && m[campo] === undefined) m[campo] = c;
        }
        if (m.modello !== undefined && m.quantita !== undefined) {
            rigaInt = r;
            mappa = m;
            break;
        }
    }
    if (rigaInt === -1) {
        ris.errori.push('Non trovo la riga delle intestazioni: servono almeno le colonne <strong>MODELLO</strong> e <strong>QUANTITA</strong>.<br>Scarica il modello dalla scheda Carico Excel.');
        return ris;
    }
    for (let r = rigaInt + 1; r <= range.e.r; r++) {
        const riga = { numero: r + 1, valori: {} };
        let piena = false;
        Object.keys(mappa).forEach(campo => {
            const cell = listinoLeggiCella(ws, r, mappa[campo]);
            if (!cell) return;
            riga.valori[campo] = campo === 'codice_barre' ? listinoCodiceBarreDaCella(cell) : cell.v;
            if (String(cell.v).trim() !== '') piena = true;
        });
        if (piena) ris.righe.push(riga);
    }
    if (ris.righe.length === 0) ris.errori.push('Il file non contiene righe sotto le intestazioni.');
    return ris;
}

// ---------- Piano (cosa succedera') ----------
function macExcelTestoVendita(v) {
    const n = listinoParseNumero(v);
    return (typeof n === 'number' && !isNaN(n)) ? String(n) : listinoPulisciTesto(v);
}

function macExcelCostruisciPiano(righeFile, aggiornaListino, assegna) {
    const piano = { righe: [], invariate: 0, errori: 0 };
    const perChiave = {}; // per unire le righe ripetute

    righeFile.forEach(rf => {
        const v = rf.valori;
        const r = {
            numeri: [rf.numero], errori: [], avvisi: [], art: null, nuovo: false, ripristina: false,
            dati: {}, qta: 0, matricole: [], netto: null, aggListino: null, differenze: [], nettoCambiato: false,
            codiceBarre: listinoPulisciCodiceBarre(v.codice_barre), infoCodice: null
        };
        ['attrezzo', 'marchio', 'alimentazione', 'tipologia_alimentazione', 'modello', 'note', 'note_1'].forEach(c => {
            r.dati[c] = listinoPulisciTesto(v[c]);
        });
        MAC_EXCEL_PREZZI.forEach(c => {
            if (c === 'listino') {
                const n = listinoParseNumero(v[c]);
                if (typeof n === 'number' && isNaN(n)) r.errori.push('LISTINO non &egrave; un numero');
                else r.dati[c] = n;
            } else if (c === 'scadenza_promo') {
                r.dati[c] = listinoPulisciTesto(v[c]);
            } else {
                r.dati[c] = macExcelTestoVendita(v[c]);
            }
        });
        const netto = listinoParseNumero(v.netto_1);
        if (typeof netto === 'number' && isNaN(netto)) r.errori.push('NETTO 1 non &egrave; un numero');
        else r.dati.netto_1 = netto;

        // Quantita'
        const qGrezza = v.quantita;
        if (qGrezza === null || qGrezza === undefined || String(qGrezza).trim() === '') {
            r.qta = 0;
        } else {
            const q = Number(String(qGrezza).replace(',', '.'));
            if (!isFinite(q) || q < 0 || Math.floor(q) !== q) r.errori.push('QUANTITA non valida (' + macEsc(qGrezza) + ')');
            else if (q > MAC_EXCEL_MAX_QTA) r.errori.push('QUANTITA troppo alta (massimo ' + MAC_EXCEL_MAX_QTA + ' per riga)');
            else r.qta = q;
        }

        // Matricole
        if (v.matricole !== null && v.matricole !== undefined && String(v.matricole).trim() !== '') {
            r.matricole = String(v.matricole).split(/[,;\n\r]+/).map(m => listinoPulisciTesto(m)).filter(Boolean);
        }
        // QUANTITA vuota ma matricole scritte: tante macchine quante matricole
        const qVuota = qGrezza === null || qGrezza === undefined || String(qGrezza).trim() === '';
        if (qVuota && r.matricole.length > 0) {
            r.qta = r.matricole.length;
            r.avvisi.push('QUANTITA vuota: ' + r.qta + (r.qta === 1 ? ' macchina' : ' macchine') + ', una per matricola');
        }

        // Codice a barre gia' presente nel listino: riconosce l'articolo anche senza MODELLO
        const artDaCodice = r.codiceBarre ? listinoArticoloDaCodiceBarre(r.codiceBarre) : null;
        if (!r.dati.modello && !r.dati.note && !artDaCodice) {
            r.errori.push(r.codiceBarre ? 'Codice a barre ' + macEsc(r.codiceBarre) + ' non presente nel listino e MODELLO vuoto' : 'Manca il MODELLO');
        }

        // Abbinamento con il listino
        if (r.errori.length === 0) {
            const chiave = listinoChiave(r.dati.marchio, r.dati.modello, r.dati.note);
            let art = (r.dati.modello || r.dati.note) ? (listinoArticoli.find(a => a.chiave === chiave) || null) : null;
            if (artDaCodice) {
                if (art && art.id !== artDaCodice.id) {
                    r.errori.push('Il codice a barre ' + macEsc(r.codiceBarre) + ' &egrave; di &quot;' + macEsc(macNome(artDaCodice)) +
                        '&quot;, ma marchio/modello/note della riga sono di &quot;' + macEsc(macNome(art)) + '&quot;');
                } else {
                    if (!art && (r.dati.modello || r.dati.note)) {
                        r.avvisi.push('Riconosciuto dal codice a barre: &quot;' + macEsc(macNome(artDaCodice)) + '&quot; (marchio/modello/note del file diversi dal listino)');
                    }
                    art = artDaCodice;
                }
            } else if (!art && !r.dati.note && r.dati.modello) {
                const simili = listinoArticoli.filter(a => a.attivo && (a.marchio || null) === r.dati.marchio && a.modello === r.dati.modello);
                if (simili.length === 1) {
                    art = simili[0];
                    r.avvisi.push('Abbinato a &quot;' + macEsc(macNome(art)) + '&quot; (nel file manca la NOTE)');
                } else if (simili.length > 1) {
                    r.errori.push('Nel listino ci sono ' + simili.length + ' articoli ' + macEsc(r.dati.modello) +
                        ': scrivi la NOTE giusta (' + simili.map(a => macEsc(a.note || 'senza note')).join(' / ') + ')');
                }
            }
            if (art) {
                r.art = art;
                if (!art.attivo) {
                    r.ripristina = true;
                    r.avvisi.push('Era negli articoli cancellati del listino: verr&agrave; ripristinato');
                }
            } else if (r.errori.length === 0) {
                r.nuovo = true;
                if (!r.dati.attrezzo) r.errori.push('Articolo non presente nel listino: per crearlo serve l\'ATTREZZO');
            }
            r.chiaveUnione = art ? 'ID' + art.id : 'NUOVO|' + chiave;
        }

        // Riga ripetuta con un codice a barre diverso dalla prima
        if (r.errori.length === 0 && r.codiceBarre && perChiave[r.chiaveUnione] && perChiave[r.chiaveUnione].codiceBarre &&
            perChiave[r.chiaveUnione].codiceBarre !== r.codiceBarre) {
            r.errori.push('Stesso articolo della riga ' + perChiave[r.chiaveUnione].numeri[0] + ' ma con un altro codice a barre');
        }

        // Riga ripetuta: si unisce alla precedente
        if (r.errori.length === 0 && perChiave[r.chiaveUnione]) {
            const prima = perChiave[r.chiaveUnione];
            prima.numeri.push(rf.numero);
            prima.qta += r.qta;
            prima.matricole = prima.matricole.concat(r.matricole);
            if (r.codiceBarre) prima.codiceBarre = r.codiceBarre;
            Object.keys(r.dati).forEach(c => {
                if (r.dati[c] !== null && r.dati[c] !== undefined) prima.dati[c] = r.dati[c];
            });
            prima.avvisi.push('Riga ' + rf.numero + ' uguale: unita a questa');
            return;
        }
        if (r.errori.length === 0) perChiave[r.chiaveUnione] = r;
        piano.righe.push(r);
    });

    // Controlli finali e calcolo di cosa succede
    const matricoleViste = {};
    const matricoleEsistenti = {};
    macPezzi.forEach(p => { if (p.matricola) matricoleEsistenti[p.matricola] = p; });
    const codiciVisti = {}; // codice a barre -> riga che lo usa per prima


    piano.righe.forEach(r => {
        if (r.errori.length) return;
        const art = r.art;
        const isSet = !!(art && macIsSet(art.id));
        r.isSet = isSet;

        if (r.matricole.length) {
            if (isSet) {
                const princ = macComponentePrincipale(art.id);
                if (princ) r.avvisi.push('Set: le matricole vanno a ' + macEsc(macNome(princ)) + ' (quelle degli altri pezzi dal quaderno)');
                else r.matricole = [];
                if (r.matricole.length > r.qta) r.errori.push('Ci sono ' + r.matricole.length + ' matricole ma la QUANTITA &egrave; ' + r.qta);
            } else if (r.matricole.length > r.qta) {
                r.errori.push('Ci sono ' + r.matricole.length + ' matricole ma la QUANTITA &egrave; ' + r.qta);
            }
            r.matricole.forEach(m => {
                if (matricoleViste[m]) r.errori.push('Matricola ' + macEsc(m) + ' ripetuta nel file');
                if (matricoleEsistenti[m]) r.errori.push('Matricola ' + macEsc(m) + ' gi&agrave; presente in magazzino');
                matricoleViste[m] = true;
            });
        }
        // Codice a barre: uno solo per articolo, in tutto il file e nel listino
        let salvaCodice = false;
        if (r.codiceBarre) {
            const prima = codiciVisti[r.codiceBarre];
            const proprietario = listinoArticoloDaCodiceBarre(r.codiceBarre);
            if (prima && prima !== r) {
                r.errori.push('Codice a barre ' + macEsc(r.codiceBarre) + ' gi&agrave; usato alla riga ' + prima.numeri[0] + ' per un altro articolo');
            } else if (proprietario && (!art || proprietario.id !== art.id)) {
                r.errori.push('Il codice a barre ' + macEsc(r.codiceBarre) + ' &egrave; gi&agrave; di &quot;' + macEsc(macNome(proprietario)) + '&quot;' +
                    (proprietario.attivo ? '' : ' (tra gli articoli cancellati del listino)'));
            } else {
                codiciVisti[r.codiceBarre] = r;
                if (r.nuovo || !art.codice_barre) {
                    salvaCodice = true;
                    r.infoCodice = 'Codice a barre ' + macEsc(r.codiceBarre) + ' salvato sull\'articolo';
                } else if (!listinoStessoCodiceBarre(art.codice_barre, r.codiceBarre)) {
                    salvaCodice = true;
                    r.infoCodice = 'Codice a barre cambiato: ' + macEsc(art.codice_barre) + ' &rarr; ' + macEsc(r.codiceBarre);
                }
            }
        }
        if (r.errori.length) return;

        // Aggiornamento del listino
        if (r.nuovo) {
            r.aggListino = {};
        } else if (aggiornaListino || r.ripristina || salvaCodice) {
            const agg = {};
            if (salvaCodice) agg.codice_barre = r.codiceBarre;
            if (aggiornaListino) {
                if (r.dati.netto_1 !== null && r.dati.netto_1 !== undefined && !listinoStessoNumero(art.netto_1, r.dati.netto_1)) {
                    agg.netto_1 = r.dati.netto_1;
                    agg.note_1 = r.dati.note_1;
                    if (art.netto_1 !== null && art.netto_1 !== undefined) {
                        agg.netto_2 = art.netto_1; agg.note_2 = art.note_1;
                        agg.netto_3 = art.netto_2; agg.note_3 = art.note_2;
                    }
                    r.nettoCambiato = true;
                } else if (r.dati.note_1 && !listinoStessoTesto(art.note_1, r.dati.note_1)) {
                    agg.note_1 = r.dati.note_1;
                }
                MAC_EXCEL_PREZZI.forEach(c => {
                    const nuovo = r.dati[c];
                    if (nuovo === null || nuovo === undefined || nuovo === '') return;
                    const uguale = c === 'listino' ? listinoStessoNumero(art[c], nuovo) : listinoStessoTesto(art[c], nuovo);
                    if (!uguale) agg[c] = nuovo;
                });
            }
            if (r.ripristina) { agg.attivo = true; agg.data_cancellazione = null; }
            if (Object.keys(agg).length) {
                r.aggListino = agg;
                r.differenze = listinoNotDifferenze(art, Object.assign({}, art, agg));
                r.soloCodice = Object.keys(agg).length === 1 && salvaCodice;
            }
        }

        // Netto con cui si caricano i pezzi
        r.netto = (r.dati.netto_1 !== null && r.dati.netto_1 !== undefined) ? r.dati.netto_1 : (art ? art.netto_1 : null);

        // Cosa succede ai pezzi
        r.destinazioni = [];
        if (r.qta > 0) {
            const elenco = isSet
                ? macComponenti(art.id).map(c => ({ art: macArticolo(c.componente_id), n: c.quantita * r.qta })).filter(x => x.art)
                : [{ art: art, n: r.qta }];
            elenco.forEach(x => {
                const attesa = (assegna && x.art) ? macPianoCarico(x.art.id, x.n).clienti : [];
                r.destinazioni.push({ art: x.art, n: x.n, clienti: attesa, liberi: x.n - attesa.length });
            });
        }
        if (r.qta === 0 && !r.aggListino) r.invariata = true;
        if (r.qta === 0 && r.nuovo) r.avvisi.push('QUANTITA vuota: l\'articolo viene solo creato nel listino');
    });

    piano.righe.forEach(r => { if (r.errori.length) piano.errori++; else if (r.invariata) piano.invariate++; });
    return piano;
}

// ---------- Anteprima ----------
function macExcelAggiornaAnteprima() {
    if (!macExcelRighe) return;
    const aggiorna = document.getElementById('mac-excel-aggiorna-listino').checked;
    const assegna = document.getElementById('mac-excel-assegna').checked;
    macExcelPiano = macExcelCostruisciPiano(macExcelRighe, aggiorna, assegna);
    macExcelRenderAnteprima(macExcelPiano);
}

function macExcelRenderAnteprima(piano) {
    const box = document.getElementById('mac-excel-anteprima');
    const valide = piano.righe.filter(r => !r.errori.length && !r.invariata);
    const pezzi = valide.reduce((s, r) => s + r.destinazioni.reduce((t, d) => t + d.n, 0), 0);
    const nuovi = valide.filter(r => r.nuovo).length;
    const netti = valide.filter(r => r.nettoCambiato).length;
    const listino = valide.filter(r => r.aggListino && !r.nuovo).length;

    let html =
        '<div class="mac-excel-testa">' +
            '<div><strong>&#128196; ' + macEsc(macExcelNomeFile) + '</strong></div>' +
            '<div class="mac-excel-contatori">' +
                '<span class="mac-num mac-num-disp">' + pezzi + ' pezzi da caricare</span>' +
                (nuovi ? '<span class="mac-num mac-num-ord">' + nuovi + ' nuovi nel listino</span>' : '') +
                (netti ? '<span class="mac-num mac-num-ass">' + netti + ' netti cambiati</span>' : '') +
                (listino - netti > 0 ? '<span class="mac-num mac-num-ass">' + (listino - netti) + ' altri aggiornamenti listino</span>' : '') +
                (piano.invariate ? '<span class="mac-num mac-num-daord">' + piano.invariate + ' righe senza modifiche</span>' : '') +
                (piano.errori ? '<span class="mac-num mac-num-err">' + piano.errori + ' righe con errori</span>' : '') +
            '</div>' +
        '</div>';

    if (piano.errori) {
        html += '<div class="mac-excel-avviso-err">&#9888;&#65039; Le righe con errori <strong>NON</strong> verranno caricate. Puoi correggere il file e ricaricarlo, oppure confermare solo le righe giuste.</div>';
    }

    html += '<div class="mac-excel-righe">';
    piano.righe.forEach(r => {
        if (r.invariata) return;
        let etichetta, classe;
        if (r.errori.length) { etichetta = 'ERRORE'; classe = 'err'; }
        else if (r.nuovo) { etichetta = 'NUOVO'; classe = 'nuovo'; }
        else if (r.qta === 0 && r.soloCodice) { etichetta = 'CODICE A BARRE'; classe = 'listino'; }
        else if (r.qta === 0) { etichetta = 'SOLO LISTINO'; classe = 'listino'; }
        else { etichetta = 'CARICO'; classe = 'ok'; }

        const nome = r.art ? macNomeHtml(r.art)
            : '<span class="mac-marchio">' + listinoVal(r.dati.marchio) + '</span> <strong>' + listinoVal(r.dati.modello || r.dati.note) + '</strong>' +
              (r.dati.modello && r.dati.note ? ' <span class="mac-art-note">' + macEsc(r.dati.note) + '</span>' : '');

        let corpo = '';
        if (r.errori.length) {
            corpo += '<div class="mac-excel-errori">' + r.errori.map(e => '&#10060; ' + e).join('<br>') + '</div>';
        } else {
            if (r.qta > 0) {
                corpo += '<div><strong>' + r.qta + (r.isSet ? ' set' : ' pz') + '</strong> &middot; ' +
                    (r.isSet ? 'in magazzino entrano i componenti, ognuno con il suo netto 1' : 'netto ' + macEuro(r.netto)) + '</div>';
                r.destinazioni.forEach(d => {
                    corpo += '<div class="mac-excel-dest">' +
                        (r.isSet ? '<span class="mac-excel-comp">' + d.n + ' x ' + macEsc(macNome(d.art)) + ':</span> ' : '') +
                        (d.clienti.length ? '&#128100; ' + d.clienti.map(p =>
                            '<span class="mac-anteprima-cliente"><span class="mac-quadro mac-quadro-mini ' + MAC_STATI[p.stato].classe + '"></span>' + macEsc(p.cliente || '-') + '</span>'
                        ).join(' ') + ' ' : '') +
                        (d.liberi > 0 ? '&#9989; ' + d.liberi + ' disponibil' + (d.liberi === 1 ? 'e' : 'i') : '') +
                        '</div>';
                });
                if (r.matricole.length) corpo += '<div class="mac-excel-matr">Matricole: ' + r.matricole.map(macEsc).join(', ') + '</div>';
            }
            if (r.nuovo) {
                corpo += '<div class="mac-excel-list">&#10133; Nuovo nel listino: ' + macEsc(r.dati.attrezzo) +
                    (r.dati.netto_1 !== null && r.dati.netto_1 !== undefined ? ' &middot; netto 1 ' + macEuro(r.dati.netto_1) : '') + '</div>';
            } else if (r.differenze.length) {
                corpo += '<div class="mac-excel-list">' + r.differenze.map(d =>
                    '&#127991; <strong>' + macEsc(d.e) + '</strong> ' + macEsc(d.v)).join('<br>') + '</div>';
            }
            if (r.infoCodice) corpo += '<div class="mac-excel-list">&#127991;&#65039; ' + r.infoCodice + '</div>';
            if (r.avvisi.length) corpo += '<div class="mac-excel-avvisi">' + r.avvisi.map(a => '&#9888;&#65039; ' + a).join('<br>') + '</div>';
        }

        html += '<div class="mac-excel-riga mac-excel-' + classe + '">' +
            '<div class="mac-excel-riga-testa">' +
                '<span class="mac-excel-num">riga ' + r.numeri.join(', ') + '</span>' +
                '<span class="mac-excel-tag">' + etichetta + '</span>' +
                '<span class="mac-excel-nome">' + nome + '</span>' +
            '</div>' +
            corpo +
        '</div>';
    });
    html += '</div>';

    if (valide.length === 0) {
        html += '<p class="mac-aiuto" style="text-align:center">Niente da caricare o aggiornare.</p>';
        html += '<div class="mac-excel-pulsanti"><button type="button" class="btn-secondary" id="mac-excel-annulla">Chiudi</button></div>';
    } else {
        html += '<div class="mac-excel-pulsanti">' +
            '<button type="button" class="btn-primary" id="mac-excel-conferma">&#10004; Conferma (' + valide.length + (valide.length === 1 ? ' riga' : ' righe') + ')</button>' +
            '<button type="button" class="btn-secondary" id="mac-excel-annulla">Annulla</button>' +
        '</div>';
    }
    box.innerHTML = html;
    box.classList.remove('hidden');
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function macExcelAnnulla() {
    macExcelRighe = null;
    macExcelPiano = null;
    const box = document.getElementById('mac-excel-anteprima');
    if (box) { box.innerHTML = ''; box.classList.add('hidden'); }
}

// ---------- Conferma ----------
async function macExcelConferma() {
    const piano = macExcelPiano;
    if (!piano) return;
    const valide = piano.righe.filter(r => !r.errori.length && !r.invariata);
    if (!valide.length) return;
    const assegna = document.getElementById('mac-excel-assegna').checked;
    const btn = document.getElementById('mac-excel-conferma');
    if (btn) { btn.disabled = true; btn.innerHTML = '&#8987; Salvataggio in corso...'; }
    const annulla = document.getElementById('mac-excel-annulla');
    if (annulla) annulla.disabled = true;

    const utente = macUtente();
    const dettaglio = 'EXCEL ' + listinoPulisciTesto(macExcelNomeFile);
    const notifiche = [];
    const riepilogo = { pezzi: 0, clienti: 0, nuovi: 0, listino: 0, righe: 0 };
    let fatte = 0;
    macArriviInizia();

    try {
        for (const r of valide) {
            let art = r.art;
            // 1. Listino: nuovo articolo
            if (r.nuovo) {
                const nuovo = {
                    attrezzo: r.dati.attrezzo, marchio: r.dati.marchio, alimentazione: r.dati.alimentazione,
                    tipologia_alimentazione: r.dati.tipologia_alimentazione, modello: r.dati.modello, note: r.dati.note,
                    netto_1: r.dati.netto_1 === undefined ? null : r.dati.netto_1, note_1: r.dati.note_1,
                    netto_2: null, note_2: null, netto_3: null, note_3: null,
                    vendita_promo: r.dati.vendita_promo, scadenza_promo: r.dati.scadenza_promo,
                    vendita_scatola: r.dati.vendita_scatola, vendita_no_promo: r.dati.vendita_no_promo,
                    listino: r.dati.listino === undefined ? null : r.dati.listino,
                    codice_barre: r.codiceBarre || null,
                    chiave: listinoChiave(r.dati.marchio, r.dati.modello, r.dati.note),
                    attivo: true, data_cancellazione: null
                };
                const { data, error } = await supabaseClient.from('listino_articoli').insert([nuovo]).select('*').single();
                if (error) throw error;
                art = data;
                listinoArticoli.push(art);
                if (nuovo.netto_1 !== null) {
                    await supabaseClient.from('listino_storico_netti').insert([{
                        articolo_id: art.id, modello: art.modello, netto: art.netto_1, note: art.note_1, origine: 'NUOVO ARTICOLO', utente: utente
                    }]);
                }
                notifiche.push({ e: 'NUOVO', v: listinoNotNome(art) });
                riepilogo.nuovi++;
            } else if (r.aggListino) {
                // 2. Listino: aggiornamento netti/prezzi (e ripristino)
                const { error } = await supabaseClient.from('listino_articoli').update(r.aggListino).eq('id', art.id);
                if (error) throw error;
                Object.assign(art, r.aggListino);
                if (r.nettoCambiato) {
                    await supabaseClient.from('listino_storico_netti').insert([{
                        articolo_id: art.id, modello: art.modello, netto: art.netto_1, note: art.note_1, origine: 'CARICO MACCHINE', utente: utente
                    }]);
                }
                if (r.ripristina) notifiche.push({ e: 'RIPRISTINATO', v: listinoNotNome(art) });
                r.differenze.forEach(d => notifiche.push({ e: listinoNotNome(art) + ' - ' + d.e, v: d.v, n: !!d.n }));
                riepilogo.listino++;
            }

            // 3. Carico dei pezzi
            if (r.qta > 0) {
                if (r.isSet) {
                    for (const c of macComponenti(art.id)) {
                        const comp = macArticolo(c.componente_id);
                        if (!comp) continue;
                        const princ = macComponentePrincipale(art.id);
                        const res = await macCaricaPezzi({ art: comp, n: c.quantita * r.qta, netto: comp.netto_1,
                            matricole: princ && comp.id === princ.id ? r.matricole : [], assegna: assegna, setArt: art, dettaglio: dettaglio });
                        riepilogo.pezzi += c.quantita * r.qta;
                        riepilogo.clienti += res.clienti.length;
                    }
                } else {
                    const res = await macCaricaPezzi({ art: art, n: r.qta, netto: r.netto, matricole: r.matricole, assegna: assegna, dettaglio: dettaglio });
                    riepilogo.pezzi += r.qta;
                    riepilogo.clienti += res.clienti.length;
                }
            }
            fatte++;
        }
    } catch (error) {
        console.error('Errore carico Excel:', error);
        await macExcelChiudiDopo(notifiche);
        await showCustomAlert('Il carico si &egrave; interrotto per un errore:<br><strong>' + macEsc(error.message) + '</strong><br><br>' +
            'Righe completate: ' + fatte + ' di ' + valide.length + '.<br>Controlla nel quaderno e nei movimenti cosa &egrave; stato salvato prima di ricaricare il file.',
            'Errore', '&#10060;');
        macArriviMostra();
        return;
    }

    await macExcelChiudiDopo(notifiche);
    await showCustomAlert(
        'Pezzi caricati: <strong>' + riepilogo.pezzi + '</strong>' + (riepilogo.clienti ? ' (' + riepilogo.clienti + ' ai clienti in attesa)' : '') + '<br>' +
        'Nuovi articoli nel listino: <strong>' + riepilogo.nuovi + '</strong><br>' +
        'Articoli del listino aggiornati: <strong>' + riepilogo.listino + '</strong>',
        'Carico completato', '&#10004;'
    );
    macArriviMostra();
}

// Dopo la conferma (anche se interrotta): notifica unica, ricarica listino e inventario
async function macExcelChiudiDopo(notifiche) {
    if (notifiche.length && typeof listinoRegistraNotifica === 'function') {
        listinoRegistraNotifica('IMPORT', 'Carico macchine da Excel: ' + (macExcelNomeFile || 'file'), notifiche, null);
    }
    macExcelAnnulla();
    if (typeof listinoStoricoCaricato !== 'undefined') listinoStoricoCaricato = false;
    try { await loadListino(); } catch (e) { console.error(e); }
    await macRicarica();
}

// ========================================
// SCHEDA SET (composizione)
// ========================================
function macRenderSet() {
    const container = document.getElementById('mac-set-container');
    if (!container || !macCaricato) return;

    const idSet = [...new Set(macComposizione.map(r => r.set_id))];
    const configurati = listinoOrdina(idSet.map(macArticolo).filter(Boolean));
    const daConfigurare = listinoOrdina(listinoArticoli.filter(a =>
        a.attivo && idSet.indexOf(a.id) === -1 &&
        macSembraSet([a.modello, a.note].filter(Boolean).join(' '))
    ));

    let html = '<div class="card"><h2>&#129513; Set configurati (' + configurati.length + ')</h2>';
    if (configurati.length === 0) {
        html += '<p class="mac-aiuto">Nessun set configurato. Scegli qui sotto un set del listino e indica di cosa &egrave; composto.</p>';
    } else {
        html += '<div class="mac-set-lista">' + configurati.map(a => {
            const n = macSetComponibili(a.id);
            // v9.6.8: controlli: senza codice articolo la bolla non lo riconosce; con un solo componente non e' un set
            const avvisi = [];
            if (!String(a.codice_articolo || '').trim()) avvisi.push('senza <strong>codice articolo</strong>: sulla bolla non viene riconosciuto (entrerebbe solo la macchina)');
            if (macComponenti(a.id).length < 2) avvisi.push('ha un solo componente');
            return '<div class="mac-set-voce' + (avvisi.length ? ' mac-set-avviso' : '') + '">' +
                (avvisi.length ? '<div class="mac-set-avviso-testo">&#9888;&#65039; ' + avvisi.join(' &middot; ') + '</div>' : '') +
                '<div class="mac-set-voce-testa">' +
                    '<div><span class="mac-picker-attrezzo">' + listinoVal(a.attrezzo) + '</span>' + macNomeHtml(a) + '</div>' +
                    '<button type="button" class="btn-back mac-btn-piccolo" data-set-modifica="' + a.id + '">&#9997;&#65039; Modifica</button>' +
                '</div>' +
                '<div class="mac-set-comp">' + macComponenti(a.id).map(r => {
                    const comp = macArticolo(r.componente_id);
                    const disp = macConteggi(r.componente_id).disponibili;
                    return '<span class="mac-set-pezzo">' + (r.quantita > 1 ? r.quantita + ' x ' : '') + macEsc(macNome(comp)) +
                        ' <small>(' + disp + ' disp.)</small></span>';
                }).join('<span class="mac-set-piu">+</span>') + '</div>' +
                '<div class="mac-set-componibili ' + (n > 0 ? 'ok' : 'zero') + '">&#129513; ' + n + ' set componibili adesso</div>' +
            '</div>';
        }).join('') + '</div>';
    }
    html += '</div>';

    html += '<div class="card"><h2>&#128269; Set del listino da configurare (' + daConfigurare.length + ')</h2>' +
        '<p class="mac-aiuto">Articoli con SET, KIT, CPL o COMPLETA, batterie/caricatori nel nome (es. +AS2+AL1) o K2 / K4 in fondo al modello. Nelle note del listino trovi di cosa sono composti. Se uno non &egrave; un set, ignoralo.</p>';
    if (daConfigurare.length === 0) {
        html += '<p class="mac-aiuto">Nessuno: tutti i set riconosciuti sono gi&agrave; configurati.</p>';
    } else {
        html += '<div class="mac-set-lista">' + daConfigurare.map(a =>
            '<div class="mac-set-voce mac-set-da-fare">' +
                '<div class="mac-set-voce-testa">' +
                    '<div><span class="mac-picker-attrezzo">' + listinoVal(a.attrezzo) + '</span>' + macNomeHtml(a) + '</div>' +
                    '<button type="button" class="btn-primary mac-btn-piccolo" data-set-modifica="' + a.id + '">&#10133; Componi</button>' +
                '</div>' +
            '</div>'
        ).join('') + '</div>';
    }
    html += '</div>';
    container.innerHTML = html;
}

let macSetInModifica = null;   // articolo set
let macSetRighe = [];          // [{ componente_id, quantita }]

function macApriSet(setId) {
    const a = macArticolo(setId);
    if (!a) return;
    if (macIsComponente(a.id)) {
        showCustomAlert('Questo articolo &egrave; gi&agrave; un componente di un altro set, quindi non pu&ograve; essere a sua volta un set.', 'Attenzione', '&#9888;&#65039;');
        return;
    }
    macSetInModifica = a;
    macSetRighe = macComponenti(a.id).map(r => ({ componente_id: r.componente_id, quantita: r.quantita, principale: !!r.principale }));
    document.getElementById('mac-set-titolo').innerHTML = '&#129513; ' + macEsc(macNome(a));
    document.getElementById('mac-set-note-listino').innerHTML = a.note
        ? '<strong>Note del listino:</strong> ' + macEsc(a.note)
        : '';
    document.getElementById('mac-set-art-search').value = '';
    macSetRenderRighe();
    document.getElementById('mac-set-modal').classList.remove('hidden');
}

function macChiudiSet() {
    document.getElementById('mac-set-modal').classList.add('hidden');
    macPickerChiudi('mac-set-art-search');
    macSetInModifica = null;
    macSetRighe = [];
}

// Legge le quantita' scritte nei campi (prima di ridisegnare l'elenco, altrimenti si perdono)
function macSetLeggiQuantita() {
    document.querySelectorAll('#mac-set-righe [data-set-qta]').forEach(inp => {
        const i = parseInt(inp.dataset.setQta, 10);
        const q = parseInt(inp.value, 10);
        if (macSetRighe[i]) macSetRighe[i].quantita = (q >= 1 && q <= 99) ? q : 1;
    });
}

function macSetRenderRighe() {
    const box = document.getElementById('mac-set-righe');
    if (macSetRighe.length === 0) {
        box.innerHTML = '<p class="mac-aiuto">Nessun componente. Cerca qui sotto la macchina, la batteria, il caricatore... e aggiungili.</p>';
        return;
    }
    // la macchina del set (riceve la matricola della scatola): quella segnata, altrimenti la proposta
    let princ = macSetRighe.findIndex(r => r.principale);
    if (princ === -1) {
        const prop = macComponentePrincipaleProposto(macSetRighe.map(r => r.componente_id), macSetInModifica);
        princ = prop ? macSetRighe.findIndex(r => r.componente_id === prop.id) : -1;
    }
    box.innerHTML = '<p class="mac-aiuto">&#127991;&#65039; Segna con il pallino la <strong>macchina</strong> del set: riceve la matricola letta sulla scatola.</p>' +
        macSetRighe.map((r, i) =>
        '<div class="mac-set-riga">' +
            '<label class="mac-set-princ" title="La matricola della scatola va a questo pezzo"><input type="radio" name="mac-set-princ" data-set-princ="' + i + '"' + (i === princ ? ' checked' : '') + '> matricola</label>' +
            '<input type="number" min="1" max="99" class="mac-set-qta" data-set-qta="' + i + '" value="' + r.quantita + '">' +
            '<span class="mac-set-riga-nome">' + macNomeHtml(macArticolo(r.componente_id)) + '</span>' +
            '<button type="button" class="mac-set-togli" data-set-togli="' + i + '" title="Togli">&times;</button>' +
        '</div>'
    ).join('');
}

function macSetAggiungi(a) {
    if (!macSetInModifica) return;
    document.getElementById('mac-set-art-search').value = '';
    if (a.id === macSetInModifica.id) {
        showCustomAlert('Un set non pu&ograve; contenere s&eacute; stesso.', 'Attenzione', '&#9888;&#65039;');
        return;
    }
    if (macIsSet(a.id)) {
        showCustomAlert('Questo articolo &egrave; a sua volta un set: aggiungi i suoi componenti singoli.', 'Attenzione', '&#9888;&#65039;');
        return;
    }
    macSetLeggiQuantita();
    const esiste = macSetRighe.find(r => r.componente_id === a.id);
    if (esiste) esiste.quantita = Math.min(99, esiste.quantita + 1);
    else macSetRighe.push({ componente_id: a.id, quantita: 1 });
    macSetRenderRighe();
}

async function macSalvaSet() {
    const a = macSetInModifica;
    if (!a) return;
    macSetLeggiQuantita();
    if (macSetRighe.length === 1 && macSetRighe[0].quantita === 1) {
        if (!window.confirm('Il set ha un solo componente. Salvare comunque?')) return;
    }
    // v7.8: se l'articolo ha gia' macchine "intere" nel quaderno (non consegnate), dopo resterebbero set non scomposti
    const interi = macPezzi.filter(p => p.articolo_id === a.id && p.stato !== 'CONSEGNATA').length;
    if (macSetRighe.length && interi && !window.confirm('Attenzione: ' + macNome(a) + ' ha gi\u00e0 ' + interi + (interi === 1 ? ' macchina' : ' macchine') +
        ' nel quaderno (non consegnate).\n\nUn set in magazzino si tiene come pezzi singoli: prima togli quelle righe dal quaderno e ricaricale come componenti.\n\nSalvare lo stesso la composizione?')) return;
    const btn = document.getElementById('mac-set-salva');
    btn.disabled = true;
    try {
        const { error: errDel } = await supabaseClient.from('macchine_composizione').delete().eq('set_id', a.id);
        if (errDel) throw errDel;
        if (macSetRighe.length) {
            // la macchina del set: il pallino scelto (quello mostrato, anche se proposto)
            const sel = document.querySelector('#mac-set-righe input[name="mac-set-princ"]:checked');
            const iPrinc = sel ? parseInt(sel.dataset.setPrinc, 10) : -1;
            const righe = macSetRighe.map((r, i) => ({ set_id: a.id, componente_id: r.componente_id, quantita: r.quantita, principale: i === iPrinc }));
            let { error } = await supabaseClient.from('macchine_composizione').insert(righe);
            if (error && /principale/i.test(error.message || '')) {
                // colonna non ancora creata (supabase/set-matricola-principale.sql): salvo senza la scelta
                ({ error } = await supabaseClient.from('macchine_composizione').insert(righe.map(r => ({ set_id: r.set_id, componente_id: r.componente_id, quantita: r.quantita }))));
                if (!error) await showCustomAlert('Set salvato, ma la scelta della macchina (pallino) non &egrave; stata salvata: esegui su Supabase <strong>supabase/set-matricola-principale.sql</strong> e salva di nuovo il set.', 'Set', '&#9888;&#65039;');
            }
            if (error) throw error;
        }
    } catch (error) {
        console.error('Errore salvataggio set:', error);
        btn.disabled = false;
        await showCustomAlert('Errore durante il salvataggio del set:<br>' + macEsc(error.message), 'Errore', '&#10060;');
        return;
    }
    btn.disabled = false;
    macChiudiSet();
    await macRicarica();
}

// ========================================
// SCHEDA MOVIMENTI
// ========================================
async function macCaricaMovimenti() {
    const container = document.getElementById('mac-mov-container');
    if (!container) return;
    if (!macMovimentiCaricati) {
        container.innerHTML = '<div class="card"><p style="text-align:center">&#8987; Caricamento movimenti...</p></div>';
        const { data, error } = await supabaseClient.from('macchine_movimenti').select('*')
            .order('created_at', { ascending: false }).limit(500);
        if (error) {
            container.innerHTML = '<div class="card"><p style="text-align:center">&#10060; Errore: ' + macEsc(error.message) + '</p></div>';
            return;
        }
        macMovimenti = data || [];
        macMovimentiCaricati = true;
    }
    macRenderMovimenti();
}

function macRenderMovimenti() {
    const container = document.getElementById('mac-mov-container');
    if (!container) return;
    const s = document.getElementById('mac-mov-search');
    const ricerca = listinoPulisciTesto(s ? s.value : '') || '';
    const lista = macMovimenti.filter(m => {
        if (!ricerca) return true;
        const a = macArticolo(m.articolo_id);
        const testo = [m.tipo, m.dettaglio, m.cliente, m.matricola, a ? macNome(a) : '', a ? a.attrezzo : '', macChi(m.utente)]
            .filter(Boolean).join(' ').toUpperCase();
        return ricerca.split(' ').every(p => testo.indexOf(p) !== -1);
    });
    const conteggio = document.getElementById('mac-mov-count');
    if (conteggio) conteggio.textContent = lista.length + ' movimenti' + (macMovimenti.length >= 500 ? ' (ultimi 500)' : '');
    if (lista.length === 0) {
        container.innerHTML = '<div class="card"><p style="text-align:center">Nessun movimento</p></div>';
        return;
    }
    const classeTipo = t => t === 'CARICO' ? 'mac-mov-carico' : t === 'CANCELLATA' ? 'mac-mov-cancellata' : t === 'NUOVA VOCE' ? 'mac-mov-nuova' : t === 'ORDINE' ? 'mac-mov-ordine' : 'mac-mov-modifica';
    container.innerHTML = '<div class="card mac-mov-card">' + lista.map(m => {
        const a = macArticolo(m.articolo_id);
        return '<div class="mac-mov-riga">' +
            '<div class="mac-mov-data">' + macDataOra(m.created_at) + '<small>' + macEsc(macChi(m.utente)) + '</small></div>' +
            '<div class="mac-mov-corpo">' +
                '<span class="mac-mov-tipo ' + classeTipo(m.tipo) + '">' + macEsc(m.tipo) + '</span> ' +
                (a ? macNomeHtml(a) : '<em>articolo ' + macEsc(m.articolo_id) + '</em>') +
                '<div class="mac-mov-dett">' + macEsc(m.dettaglio || '') + (m.matricola ? ' &middot; MATR. ' + macEsc(m.matricola) : '') + '</div>' +
            '</div>' +
        '</div>';
    }).join('') + '</div>';
}

// ========================================
// EVENT LISTENERS
// ========================================
document.addEventListener('DOMContentLoaded', () => {
    const section = document.getElementById('section-inventario-macchine');
    if (!section) return;

    // Schede
    document.querySelectorAll('#tabs-macchine .tab-btn').forEach(btn => {
        btn.addEventListener('click', () => macSwitchTab(btn.dataset.macTab));
    });

    // Pulsanti in alto
    document.getElementById('mac-btn-carico').addEventListener('click', () => macApriCarico(null));
    // dic 2026: pulsante "Nuova voce" in alto tolto per tutti (le righe vuote del quaderno restano)

    // Inventario: ricerca e filtri
    const invSearch = document.getElementById('mac-inv-search');
    invSearch.addEventListener('input', () => {
        clearTimeout(macSearchTimeout);
        macSearchTimeout = setTimeout(macRenderInventario, 200);
    });
    MAC_FILTRI.forEach(f => {
        const el = document.getElementById(f.id);
        if (el) el.addEventListener('change', macRenderInventario);
    });
    document.getElementById('mac-inv-solo-pezzi').addEventListener('change', macRenderInventario);
    document.getElementById('mac-inv-reset').addEventListener('click', macResetFiltriInventario);

    // Quaderno
    const qSearch = document.getElementById('mac-q-search');
    qSearch.addEventListener('input', () => {
        clearTimeout(macSearchTimeout);
        macSearchTimeout = setTimeout(macRenderQuaderno, 200);
    });
    document.getElementById('mac-q-consegnate').addEventListener('change', macRenderQuaderno);
    document.getElementById('mac-q-divisori').addEventListener('click', (e) => {
        const b = e.target.closest('[data-marchio]');
        if (!b) return;
        macSessione('macchineMarchio', b.dataset.marchio);
        qSearch.value = '';
        macRenderQuaderno();
        const pagina = document.getElementById('mac-q-pagina');
        if (pagina && window.innerWidth <= 768) pagina.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    // Movimenti
    document.getElementById('mac-mov-search').addEventListener('input', () => {
        clearTimeout(macSearchTimeout);
        macSearchTimeout = setTimeout(macRenderMovimenti, 200);
    });
    // Carico Excel
    document.getElementById('mac-excel-modello').addEventListener('click', macExcelScaricaModello);
    document.getElementById('mac-excel-seleziona').addEventListener('click', macExcelSelezionaFile);
    document.getElementById('mac-excel-file').addEventListener('change', macExcelFileScelto);
    document.getElementById('mac-excel-aggiorna-listino').addEventListener('change', macExcelAggiornaAnteprima);
    document.getElementById('mac-excel-assegna').addEventListener('change', macExcelAggiornaAnteprima);
    document.getElementById('mac-excel-anteprima').addEventListener('click', (e) => {
        if (e.target.closest('#mac-excel-conferma')) macExcelConferma();
        else if (e.target.closest('#mac-excel-annulla')) macExcelAnnulla();
    });
    const vaiExcel = document.getElementById('mac-carico-vai-excel');
    if (vaiExcel) vaiExcel.addEventListener('click', () => { macChiudiCarico(); macSwitchTab('excel'); });

    document.getElementById('mac-mov-aggiorna').addEventListener('click', () => {
        macMovimentiCaricati = false;
        macCaricaMovimenti();
    });

    // Click delegati nella sezione (tabelle e quaderno vengono ridisegnati)
    section.addEventListener('click', (e) => {
        const t = e.target;
        let el;
        if ((el = t.closest('[data-pezzo]'))) { macApriPezzo(parseInt(el.dataset.pezzo, 10)); return; }
        if ((el = t.closest('[data-nuovo]'))) { macApriNuovaVoce(parseInt(el.dataset.nuovo, 10)); return; }
        if ((el = t.closest('[data-carico]'))) { macApriCarico(parseInt(el.dataset.carico, 10)); return; }
        if ((el = t.closest('[data-quaderno]'))) { macApriQuadernoArticolo(parseInt(el.dataset.quaderno, 10)); return; }
        if ((el = t.closest('[data-set-modifica]'))) { macApriSet(parseInt(el.dataset.setModifica, 10)); return; }
        if ((el = t.closest('[data-sposta]'))) { macSpostaApri(parseInt(el.dataset.sposta, 10)); return; }
    });

    // Sposta le macchine da un articolo cancellato a un altro (v8.9.1)
    macPickerImposta('mac-sposta-search', 'mac-sposta-results', a => a.attivo, macSpostaScelto);
    document.getElementById('mac-sposta-close').addEventListener('click', macSpostaChiudi);
    document.getElementById('mac-sposta-annulla').addEventListener('click', macSpostaChiudi);

    // Set: scegli un altro articolo da configurare come set
    macPickerImposta('mac-set-nuovo-search', 'mac-set-nuovo-results', null, (a) => {
        document.getElementById('mac-set-nuovo-search').value = '';
        macApriSet(a.id);
    });

    // ----- Finestra pezzo -----
    macPickerImposta('mac-pezzo-art-search', 'mac-pezzo-art-results', null, (a) => {
        macPezzoArticolo = a;
        document.getElementById('mac-pezzo-netto').value = '';
        macPezzoAggiornaArticolo();
    });
    document.getElementById('mac-pezzo-stati').addEventListener('click', (e) => {
        const b = e.target.closest('[data-stato]');
        if (!b) return;
        macPezzoStato = b.dataset.stato;
        macPezzoAggiornaStato();
    });
    document.getElementById('mac-pezzo-form').addEventListener('submit', macSalvaPezzo);
    document.getElementById('mac-pezzo-annulla').addEventListener('click', macChiudiPezzo);
    document.getElementById('mac-pezzo-close').addEventListener('click', macChiudiPezzo);
    document.getElementById('mac-pezzo-elimina').addEventListener('click', macEliminaPezzo);

    // ----- Carico di piu' modelli (v8.8.0) -----
    macPickerImposta('mac-multi-search', 'mac-multi-results', null, macMultiAggiungi);
    document.getElementById('mac-btn-multi').addEventListener('click', macMultiApri);
    const btnBolla = document.getElementById('mac-btn-bolla');   // v9.6.0: carico da bolla (scheda Bolle)
    if (btnBolla) btnBolla.addEventListener('click', () => openSection('bolle'));
    document.getElementById('mac-multi-close').addEventListener('click', macMultiChiudi);
    document.getElementById('mac-multi-annulla').addEventListener('click', macMultiChiudi);
    document.getElementById('mac-multi-salva').addEventListener('click', macMultiSalva);
    document.getElementById('mac-multi-assegna').addEventListener('change', macMultiAnteprima);
    document.getElementById('mac-multi-info').addEventListener('click', () => macMultiGuida());
    document.getElementById('mac-multi-anteprima-btn').addEventListener('click', macMultiAnteprimaToggle);
    document.getElementById('mac-multi-search').addEventListener('keydown', macMultiCercaTasto);

    // ----- Finestra carico -----
    macPickerImposta('mac-carico-art-search', 'mac-carico-art-results', null, (a) => {
        document.getElementById('mac-carico-art-search').value = '';
        macCaricoSceltoDaElenco(a);
    });
    // Lettore di codici a barre collegato al PC (si comporta come una tastiera)
    document.addEventListener('keydown', macLettoreTasto, true);
    document.getElementById('mac-carico-qta').addEventListener('input', () => { macCaricoMatricole(); macCaricoAnteprima(); });
    document.getElementById('mac-carico-netto').addEventListener('input', macCaricoAnteprima);
    document.getElementById('mac-carico-assegna').addEventListener('change', macCaricoAnteprima);
    // Arrivata al posto di...
    document.getElementById('mac-carico-qta').addEventListener('input', macSostRender);
    document.getElementById('mac-carico-sost').addEventListener('change', () => { macSostScelti = []; macSostRender(); macCaricoAnteprima(); });
    document.getElementById('mac-carico-sost-tutti').addEventListener('change', macSostRender);
    document.getElementById('mac-carico-sost-cerca').addEventListener('input', macSostRender);
    document.getElementById('mac-carico-sost-lista').addEventListener('change', (e) => {
        const el = e.target;
        if (el.dataset.sost === undefined) return;
        const id = parseInt(el.dataset.sost, 10);
        const qta = parseInt(document.getElementById('mac-carico-qta').value, 10) || 0;
        macSostScelti = macSostScelti.filter(x => x !== id);
        if (el.checked) {
            if (macSostScelti.length >= qta) macSostScelti.shift();   // la nuova scelta sostituisce la piu' vecchia
            macSostScelti.push(id);
        }
        macSostRender();
        macCaricoAnteprima();
    });
    document.getElementById('mac-carico-form').addEventListener('submit', macSalvaCarico);
    document.getElementById('mac-carico-annulla').addEventListener('click', macChiudiCarico);
    document.getElementById('mac-carico-close').addEventListener('click', macChiudiCarico);
    document.querySelectorAll('.mac-btn-nuovo-listino').forEach(b => b.addEventListener('click', macCreaArticoloListino));

    // ----- Finestra set -----
    macPickerImposta('mac-set-art-search', 'mac-set-art-results', null, macSetAggiungi);
    document.getElementById('mac-set-righe').addEventListener('change', (e) => {
        const r = e.target.closest('[data-set-princ]');
        if (!r) return;
        const i = parseInt(r.dataset.setPrinc, 10);
        macSetRighe.forEach((x, j) => { x.principale = j === i; });
    });
    document.getElementById('mac-set-righe').addEventListener('click', (e) => {
        const b = e.target.closest('[data-set-togli]');
        if (!b) return;
        macSetLeggiQuantita(); // conserva le quantita' scritte prima di ridisegnare
        macSetRighe.splice(parseInt(b.dataset.setTogli, 10), 1);
        macSetRenderRighe();
    });
    document.getElementById('mac-set-salva').addEventListener('click', macSalvaSet);
    document.getElementById('mac-set-annulla').addEventListener('click', macChiudiSet);
    document.getElementById('mac-set-close').addEventListener('click', macChiudiSet);

    // ----- Pulsanti "Cambia" articolo e lettore matricola (nelle finestre) -----
    document.addEventListener('click', (e) => {
        const cambia = e.target.closest('[data-mac-cambia]');
        if (cambia) {
            if (cambia.dataset.macCambia === 'carico') {
                macCaricoArticolo = null;
                document.getElementById('mac-carico-netto').value = '';
                document.getElementById('mac-carico-qta').value = '1';
                macCaricoLetture = 0;
                macLettoreMessaggio('');
                macCaricoAggiorna();
                document.getElementById('mac-carico-art-search').focus();
            } else {
                macPezzoArticolo = null;
                document.getElementById('mac-pezzo-netto').value = '';
                macPezzoAggiornaArticolo();
                document.getElementById('mac-pezzo-art-search').focus();
            }
            return;
        }
        const scan = e.target.closest('[data-scan]');
        if (scan) {
            // v8.13.0: lettori con un compito proprio (es. ordine, codice fiscale) li gestisce chi li ha messi
            if (scan.dataset.scanProprio) return;
            macScanApri(scan.dataset.scan);
            return;
        }
        // Click fuori dall'elenco articoli: lo chiude
        Object.keys(macPicker).forEach(id => {
            const cfg = macPicker[id];
            const lista = document.getElementById(cfg.listaId);
            const input = document.getElementById(id);
            if (lista && !lista.classList.contains('hidden') && !lista.contains(e.target) && e.target !== input) {
                lista.classList.add('hidden');
            }
        });
    });
    document.getElementById('mac-scan-close').addEventListener('click', macScanChiudi);
    document.getElementById('mac-scan-annulla').addEventListener('click', macScanChiudi);
});

// ========================================
// CORREZIONE INVENTARIO (solo admin)
// ----------------------------------------
// Toglie una macchina caricata per errore come se non fosse mai entrata: spariscono la riga del
// quaderno e i suoi movimenti; tutto resta copiato nel registro Correzioni (solo admin).
// Si legge la MATRICOLA (QR) o il CODICE A BARRE del modello col lettore, oppure si cerca il modello.
// Si tolgono solo macchine IN CASA, senza cliente e senza ordine. Prima di togliere: conferma.
// Database: supabase/macchine-correzioni.sql (funzione macchine_correzione_togli).
// ========================================
let macCorrPezzo = null;        // macchina scelta, in attesa di conferma
let macCorrCodice = '';         // codice letto/scritto
let macCorrRegistro = [];

function macCorrPuo() {
    return currentUserRole === 'admin';
}

function macCorrNorm(v) {
    return String(v || '').toUpperCase().replace(/[\s\-\/.]/g, '');
}

// Macchine che si possono togliere
function macCorrTogliibile(p) {
    return p.stato === 'IN_CASA' && !String(p.cliente || '').trim() && !p.ordine_id && !macInEsposizione(p);
}

function macCorrPerche(p) {
    if (p.stato !== 'IN_CASA') return macStatoTesto(p.stato).toLowerCase();
    if (String(p.cliente || '').trim()) return 'assegnata a ' + p.cliente;
    if (p.ordine_id) return 'legata a un ordine';
    if (macInEsposizione(p)) return 'in esposizione presso ' + macEspNome(p);
    return '';
}

// Ultime caricate in cima
function macCorrOrdina(lista) {
    return lista.slice().sort((x, y) => String(y.data_carico || y.created_at || '').localeCompare(String(x.data_carico || x.created_at || '')) || y.id - x.id);
}

function macCorrApri() {
    if (!macCorrPuo()) return;
    macCorrAnnullaConferma();
    const campo = document.getElementById('mac-corr-codice');
    if (campo) setTimeout(() => campo.focus(), 50);
    macCorrCaricaRegistro();
}

// Codice letto (Invio del lettore) o scritto a mano
function macCorrCerca() {
    const campo = document.getElementById('mac-corr-codice');
    const box = document.getElementById('mac-corr-risultati');
    const grezzo = campo ? campo.value.trim() : '';
    macCorrAnnullaConferma();
    if (!grezzo) { box.innerHTML = ''; return; }
    macCorrCodice = grezzo;
    let html = '';

    // 1. Matricola (QR sulla macchina)
    const cerca = macCorrNorm(grezzo);
    const perMatricola = cerca.length >= 2 ? macPezzi.filter(p => p.matricola && macCorrNorm(p.matricola) === cerca) : [];
    if (perMatricola.length) {
        html += '<div class="mac-corr-titolo">Matricola ' + macEsc(grezzo) + '</div>' + macCorrListaHtml(perMatricola, true);
        box.innerHTML = html;
        return;
    }

    // 2. Codice a barre del modello (scatola)
    const art = listinoArticoloDaCodiceBarre(grezzo);
    if (art) {
        box.innerHTML = macCorrArticoloHtml(art, 'Codice a barre ' + macEsc(grezzo));
        return;
    }

    // 3. Ricerca per modello / marchio (anche matricola scritta a meta')
    const ricerca = listinoPulisciTesto(grezzo) || '';
    const articoli = listinoOrdina(listinoArticoli.filter(a => listinoCorrispondeRicerca(a, ricerca) &&
        macPezzi.some(p => p.articolo_id === a.id && p.stato === 'IN_CASA')));
    const parziali = cerca.length >= 3 ? macPezzi.filter(p => p.matricola && macCorrNorm(p.matricola).indexOf(cerca) !== -1) : [];
    if (parziali.length) html += '<div class="mac-corr-titolo">Matricole che contengono ' + macEsc(grezzo) + '</div>' + macCorrListaHtml(parziali.slice(0, 20), true);
    if (articoli.length) {
        html += '<div class="mac-corr-titolo">Modelli con macchine in casa</div>' + articoli.slice(0, 30).map(a => {
            const liberi = macPezzi.filter(p => p.articolo_id === a.id && macCorrTogliibile(p)).length;
            return '<button type="button" class="mac-picker-voce" data-corr-art="' + a.id + '">' +
                '<span class="mac-picker-attrezzo">' + listinoVal(a.attrezzo) + '</span><span>' + macNomeHtml(a) + '</span>' +
                '<span class="mac-picker-disp">' + liberi + ' da poter togliere</span></button>';
        }).join('');
    }
    if (!html) html = '<p class="mac-aiuto">Nessuna macchina trovata con &quot;' + macEsc(grezzo) + '&quot;. Leggi la matricola (QR) o il codice a barre della scatola, oppure scrivi il modello.</p>';
    box.innerHTML = html;
}

function macCorrArticoloHtml(a, titolo) {
    const pezzi = macCorrOrdina(macPezzi.filter(p => p.articolo_id === a.id && p.stato === 'IN_CASA'));
    let html = '<div class="mac-corr-titolo">' + (titolo ? titolo + ' &middot; ' : '') + macNomeHtml(a) + '</div>';
    if (!pezzi.length) return html + '<p class="mac-aiuto">Nessuna macchina di questo modello in casa.</p>';
    if (!pezzi.some(macCorrTogliibile)) html += '<p class="mac-aiuto">Le macchine in casa di questo modello sono tutte assegnate: non si possono togliere da qui.</p>';
    else html += '<p class="mac-aiuto">Scegli quale togliere (in cima l\'ultima caricata).</p>';
    return html + macCorrListaHtml(pezzi, false);
}

function macCorrListaHtml(pezzi, conNome) {
    return '<div class="mac-corr-lista">' + pezzi.map(p => {
        const a = macArticolo(p.articolo_id);
        const ok = macCorrTogliibile(p);
        const info = [
            p.matricola ? 'Matr. <strong>' + macEsc(p.matricola) + '</strong>' : 'senza matricola',
            'caricata il ' + macData(p.data_carico || p.created_at),
            p.ddt_numero ? macEsc(macDdtDiPezzo(p)) : '',
            'netto ' + macEuro(p.netto_carico)
        ].filter(Boolean).join(' &middot; ');
        return '<div class="mac-corr-riga' + (ok ? '' : ' mac-corr-no') + '">' +
            '<div class="mac-corr-testo">' + (conNome ? '<div>' + macNomeHtml(a) + '</div>' : '') +
                '<div class="mac-corr-info">' + info + (ok ? '' : ' &middot; <em>' + macEsc(macCorrPerche(p)) + '</em>') + '</div></div>' +
            (ok ? '<button type="button" class="btn-danger mac-btn-piccolo" data-corr-pezzo="' + p.id + '">&#128465; Togli</button>' : '') +
        '</div>';
    }).join('') + '</div>';
}

// Riepilogo e conferma
function macCorrChiediConferma(id) {
    const p = macPezzi.find(x => x.id === id);
    if (!p || !macCorrTogliibile(p)) return;
    macCorrPezzo = p;
    const a = macArticolo(p.articolo_id);
    const box = document.getElementById('mac-corr-conferma');
    box.innerHTML =
        '<div class="mac-corr-conf-titolo">&#9888;&#65039; Stai per togliere dal magazzino:</div>' +
        '<div class="mac-corr-conf-nome">' + macNomeHtml(a) + '</div>' +
        '<div class="mac-corr-info">' + (p.matricola ? 'Matricola <strong>' + macEsc(p.matricola) + '</strong> &middot; ' : 'Senza matricola &middot; ') +
            'caricata il ' + macData(p.data_carico || p.created_at) + ' &middot; netto ' + macEuro(p.netto_carico) + '</div>' +
        (p.ordine_fornitore_id
            ? '<p class="mac-aiuto"><strong>Arrivata da un ordine al fornitore:</strong> si annulla solo il carico. La macchina torna ORDINATA nello stesso ordine (l&#39;ordine al fornitore NON si tocca); spariscono matricola, data e netto di carico e il movimento di carico. Resta traccia nel registro Correzioni.</p>'
            : '<p class="mac-aiuto">La macchina sparisce dal quaderno, dai movimenti e dal valore del magazzino. Resta solo nel registro Correzioni qui sotto.</p>') +
        '<label for="mac-corr-motivo">Motivo <small>(facoltativo)</small></label>' +
        '<input type="text" id="mac-corr-motivo" maxlength="120" placeholder="es. caricata due volte" autocomplete="off">' +
        '<div class="mac-corr-conf-pulsanti">' +
            '<button type="button" class="btn-danger" id="mac-corr-si">&#128465; S&igrave;, togli questa macchina</button>' +
            '<button type="button" class="btn-secondary" id="mac-corr-annulla">Annulla</button>' +
        '</div>';
    box.classList.remove('hidden');
    document.getElementById('mac-corr-si').addEventListener('click', macCorrConferma);
    document.getElementById('mac-corr-annulla').addEventListener('click', () => {
        macCorrAnnullaConferma();
        const campo = document.getElementById('mac-corr-codice');
        if (campo) campo.focus();
    });
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function macCorrAnnullaConferma() {
    macCorrPezzo = null;
    const box = document.getElementById('mac-corr-conferma');
    if (box) { box.innerHTML = ''; box.classList.add('hidden'); }
}

async function macCorrConferma() {
    const p = macCorrPezzo;
    if (!p) return;
    const btn = document.getElementById('mac-corr-si');
    if (btn) { btn.disabled = true; btn.innerHTML = '&#8987; Tolgo...'; }
    const motivo = listinoPulisciTesto((document.getElementById('mac-corr-motivo') || {}).value || '');
    const { data, error } = await supabaseClient.rpc('macchine_correzione_togli', {
        p_pezzo_id: p.id, p_codice: macCorrCodice || null, p_motivo: motivo
    });
    if (error) {
        console.error('Errore correzione inventario:', error);
        if (btn) { btn.disabled = false; btn.innerHTML = '&#128465; S&igrave;, togli questa macchina'; }
        const manca = /function|could not find|does not exist/i.test(error.message || '');
        await showCustomAlert(manca
            ? 'La funzione non &egrave; ancora attiva: esegui una volta lo script <strong>supabase/macchine-correzioni.sql</strong> e poi <strong>supabase/correzione-tieni-ordine.sql</strong> su Supabase.'
            : 'Macchina non tolta:<br>' + macEsc(error.message), 'Errore', '&#10060;');
        return;
    }
    macCorrAnnullaConferma();
    const campo = document.getElementById('mac-corr-codice');
    if (campo) campo.value = '';
    document.getElementById('mac-corr-risultati').innerHTML =
        '<div class="mac-corr-fatto">&#9989; Tolta dal magazzino: <strong>' + macEsc(data || macNome(macArticolo(p.articolo_id))) + '</strong>' +
        (p.matricola ? ' (matr. ' + macEsc(p.matricola) + ')' : '') + '</div>';
    await macRicarica();
    macCorrCaricaRegistro();
    if (campo) campo.focus();
}

// Registro delle correzioni (ultime 100)
async function macCorrCaricaRegistro() {
    const box = document.getElementById('mac-corr-registro');
    if (!box || !macCorrPuo()) return;
    const { data, error } = await supabaseClient.from('macchine_correzioni').select('*').order('created_at', { ascending: false }).limit(100);
    if (error) {
        box.innerHTML = '<p class="mac-aiuto">Registro non disponibile. Hai eseguito lo script <strong>supabase/macchine-correzioni.sql</strong> su Supabase?</p>';
        return;
    }
    macCorrRegistro = data || [];
    if (!macCorrRegistro.length) { box.innerHTML = '<p class="mac-aiuto">Nessuna correzione fatta finora.</p>'; return; }
    box.innerHTML = '<div class="table-container"><table class="listino-table mac-corr-tabella"><thead><tr>' +
        '<th>Quando</th><th>Chi</th><th>Macchina tolta</th><th>Matricola</th><th>Caricata il</th><th>Netto</th><th>Motivo</th></tr></thead><tbody>' +
        macCorrRegistro.map(c => '<tr><td>' + macDataOra(c.created_at) + '</td><td>' + macEsc(macChi(c.utente)) + '</td>' +
            '<td>' + macEsc(c.descrizione || '-') + '</td><td>' + macEsc(c.matricola || '-') + '</td>' +
            '<td>' + macData(c.data_carico) + '</td><td>' + macEuro(c.netto) + '</td><td>' + macEsc(c.motivo || '') + '</td></tr>').join('') +
        '</tbody></table></div>';
}

document.addEventListener('DOMContentLoaded', () => {
    const campo = document.getElementById('mac-corr-codice');
    if (!campo) return;
    // Il lettore scrive il codice e preme Invio
    campo.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); macCorrCerca(); }
    });
    const btn = document.getElementById('mac-corr-cerca');
    if (btn) btn.addEventListener('click', macCorrCerca);
    const sezione = document.getElementById('tab-mac-correzioni');
    if (sezione) sezione.addEventListener('click', (e) => {
        const b = e.target.closest('[data-corr-pezzo]');
        if (b) { macCorrChiediConferma(parseInt(b.dataset.corrPezzo, 10)); return; }
        const art = e.target.closest('[data-corr-art]');
        if (art) {
            const a = macArticolo(parseInt(art.dataset.corrArt, 10));
            if (a) document.getElementById('mac-corr-risultati').innerHTML = macCorrArticoloHtml(a, '');
        }
    });
    const agg = document.getElementById('mac-corr-aggiorna');
    if (agg) agg.addEventListener('click', macCorrCaricaRegistro);
});

// ========================================
// ESPOSIZIONE GLOBALE
// ========================================
window.openInventarioMacchine = openInventarioMacchine;
window.macPuoGestire = macPuoGestire;
window.macBadgeListino = macBadgeListino;
window.macComponentePrincipale = macComponentePrincipale;
window.macCaricaPerListino = macCaricaPerListino;
window.macDopoSalvataggioListino = macDopoSalvataggioListino;
window.macSwitchTab = macSwitchTab;

// ========================================
// CARICO DI PIU' MODELLI INSIEME (v8.8.0)
// ----------------------------------------
// Senza lettore: si cercano i modelli per descrizione (o marchio, codice) e si aggiungono a un elenco,
// ognuno con quantita', netto e (se si vuole) le matricole. "Carica tutto" li carica uno dopo l'altro
// con lo stesso salvataggio del Carico macchine (macCaricaPezzi): prima ai clienti in attesa (se spuntato),
// il resto disponibili; i set caricano i componenti (matricole al componente principale).
// ========================================
let macMultiRighe = [];   // [{ art, n, netto: testo, matricole: [una per pezzo], ddtNum, ddtData }] - l'ultima aggiunta e' la prima
let macMultiAnteprimaAperta = false;   // v8.6.1: "Cosa succede" chiuso di default
let macMultiCodiceSospeso = null;   // codice a barre letto nella ricerca e non ancora di nessun articolo (v8.8.1)

function macMultiApri() {
    macMultiRighe = [];
    macMultiCodiceSospeso = null;
    macMultiMessaggio('');
    document.getElementById('mac-multi-search').value = '';
    document.getElementById('mac-multi-assegna').checked = true;
    // v8.6.0: DDT del fornitore (facoltativo): vuoto, data di oggi
    document.getElementById('mac-multi-ddt-num').value = '';
    document.getElementById('mac-multi-ddt-data').value = macMultiOggi();
    macMultiAnteprimaAperta = false;
    macMultiGuida(false);
    macMultiRender();
    document.getElementById('mac-multi-modal').classList.remove('hidden');
    setTimeout(() => document.getElementById('mac-multi-search').focus(), 50);
}

function macMultiChiudi() {
    document.getElementById('mac-multi-modal').classList.add('hidden');
    macPickerChiudi('mac-multi-search');
    macMultiRighe = [];
}

// v8.6.1: istruzioni a comparsa (pulsante "i") e "Cosa succede" apribile
function macMultiGuida(apri) {
    const box = document.getElementById('mac-multi-guida');
    const btn = document.getElementById('mac-multi-info');
    if (!box) return;
    const aperta = apri === undefined ? box.classList.contains('hidden') : apri;
    box.classList.toggle('hidden', !aperta);
    if (btn) { btn.classList.toggle('attivo', aperta); btn.setAttribute('aria-expanded', aperta ? 'true' : 'false'); }
}

function macMultiAnteprimaToggle() {
    macMultiAnteprimaAperta = !macMultiAnteprimaAperta;
    macMultiAnteprima();
}

function macMultiOggi() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// DDT scritto in alto: lo prendono i modelli che si aggiungono da qui in poi
function macMultiDdtCorrente() {
    const num = listinoPulisciTesto(document.getElementById('mac-multi-ddt-num').value) || '';
    const data = num ? (document.getElementById('mac-multi-ddt-data').value || '') : '';
    return { num: num, data: data };
}

async function macMultiAggiungi(a) {
    if (!a) return;
    document.getElementById('mac-multi-search').value = '';
    macMultiLeggi();
    // codice a barre letto prima e non riconosciuto: lo salvo su questo articolo
    if (macMultiCodiceSospeso) {
        const codice = macMultiCodiceSospeso;
        macMultiCodiceSospeso = null;
        if (await macMultiSalvaCodiceSu(a, codice)) {
            macMultiMessaggio('&#10004; Codice ' + macEsc(codice) + ' salvato su <strong>' + macEsc(macNome(a)) + '</strong>: le prossime volte lo riconosce da solo.', 'ok');
        } else {
            macMultiMessaggio('');
        }
    }
    // stesso modello ma DDT diverso = riga a parte
    const ddt = macMultiDdtCorrente();
    const gia = macMultiRighe.find(r => r.art.id === a.id && (r.ddtNum || '') === ddt.num && (r.ddtNum ? (r.ddtData || '') === ddt.data : true));
    if (gia) {
        gia.n = Math.min(MAC_MAX_QTA, gia.n + 1);
        // la riga toccata di nuovo torna in cima
        macMultiRighe = [gia].concat(macMultiRighe.filter(r => r !== gia));
    } else {
        const np = macIsSet(a.id) ? null : macNettoProposto(a);   // v8.4.0: prezzo dell'ordine se c'e'
        macMultiRighe.unshift({ art: a, n: 1, netto: np === null || np === undefined ? '' : String(np).replace('.', ','), matricole: [],
            ddtNum: ddt.num, ddtData: ddt.data });
    }
    macMultiRender();
    setTimeout(() => document.getElementById('mac-multi-search').focus(), 30);
}

// Legge quantita', netti e matricole scritti nell'elenco (prima di ridisegnarlo)
function macMultiLeggi() {
    macMultiRighe.forEach((r, i) => {
        const q = document.getElementById('mac-multi-q-' + i);
        const n = document.getElementById('mac-multi-n-' + i);
        const m = document.getElementById('mac-multi-m-' + i);
        if (q) r.n = parseInt(q.value, 10) || 0;
        if (n) r.netto = n.value;
        const dn = document.getElementById('mac-multi-dn-' + i);
        const dd = document.getElementById('mac-multi-dd-' + i);
        if (dn) r.ddtNum = dn.value;
        if (dd) r.ddtData = dd.value;
        r.matricole = (r.matricole || []).slice();
        for (let k = 0; k < Math.min(r.n, MAC_MAX_QTA); k++) {
            const m = document.getElementById('mac-multi-m-' + i + '-' + k);
            if (m) r.matricole[k] = m.value;
        }
    });
}

// Matricole di una riga: una per pezzo (vuote = null), solo le prime n
function macMultiMatricole(r) {
    const n = Math.max(0, Math.min(r.n || 0, MAC_MAX_QTA));
    const out = [];
    for (let k = 0; k < n; k++) out.push(listinoPulisciTesto((r.matricole || [])[k] || '') || null);
    return out;
}

// Campi matricola: tanti quanti i pezzi
function macMultiHtmlMatricole(r, i) {
    const n = Math.max(0, Math.min(r.n || 0, MAC_MAX_QTA));
    let html = '';
    for (let k = 0; k < n; k++) {
        html += '<input type="text" id="mac-multi-m-' + i + '-' + k + '" value="' + macEsc((r.matricole || [])[k] || '') + '"' +
            ' placeholder="Matricola ' + (k + 1) + '" oninput="macMultiLeggi()" onkeydown="macMultiMatrTasto(event, ' + i + ', ' + k + ')">';
    }
    return html;
}

// Quantita' cambiata: rifaccio solo i campi matricola di quella riga
function macMultiQta(i) {
    macMultiLeggi();
    const box = document.getElementById('mac-multi-mbox-' + i);
    if (box && macMultiRighe[i]) box.innerHTML = macMultiHtmlMatricole(macMultiRighe[i], i);
    macMultiAnteprima();
}

// Invio (anche dal lettore) passa alla matricola dopo
function macMultiMatrTasto(e, i, k) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const dopo = document.getElementById('mac-multi-m-' + i + '-' + (k + 1));
    if (dopo) dopo.focus();
}

function macMultiRender() {
    const box = document.getElementById('mac-multi-righe');
    if (!macMultiRighe.length) {
        box.innerHTML = '<p class="mac-multi-vuoto">&#128269; Cerca il modello qui sopra e toccalo: si aggiunge all&#39;elenco.<br>Puoi aggiungerne quanti vuoi, poi <strong>Carica tutto</strong>.</p>';
        macMultiAnteprima();
        return;
    }
    box.innerHTML = macMultiRighe.map((r, i) => {
        const set = macIsSet(r.art.id);
        return '<div class="mac-multi-riga">' +
            '<div class="mac-multi-testa">' +
                '<span class="mac-multi-num">' + (macMultiRighe.length - i) + '</span>' +
                '<div class="mac-multi-nome"><span class="mac-picker-attrezzo">' + listinoVal(r.art.attrezzo) + '</span>' + macNomeHtml(r.art) +
                    (set ? ' <small class="mac-multi-set">set: carica i componenti</small>' : '') + '</div>' +
                '<label class="mac-multi-campo mac-multi-campo-q">Q.t&agrave;<input type="number" id="mac-multi-q-' + i + '" min="1" max="' + MAC_MAX_QTA + '" value="' + r.n + '" inputmode="numeric" oninput="macMultiQta(' + i + ')"></label>' +
                (set ? '<span class="mac-multi-campo mac-multi-campo-n"></span>' :
                    '<label class="mac-multi-campo mac-multi-campo-n">Netto &euro;<input type="text" id="mac-multi-n-' + i + '" inputmode="decimal" value="' + macEsc(r.netto) + '" placeholder="netto 1" oninput="macMultiLeggi()"></label>') +
                '<label class="mac-multi-campo mac-multi-campo-cb">Codice a barre <span class="mac-multi-cb-stato" id="mac-multi-cbs-' + i + '"></span>' +
                    '<input type="text" id="mac-multi-cb-' + i + '" value="' + macEsc(r.art.codice_barre || '') + '" placeholder="leggi o scrivi" autocomplete="off"' +
                    ' onkeydown="macMultiCbTasto(event, ' + i + ')" onchange="macMultiCbSalva(' + i + ')"></label>' +
                '<button type="button" class="mac-multi-togli" onclick="macMultiTogli(' + i + ')" title="Togli dall&#39;elenco" aria-label="Togli">&#10006;</button>' +
            '</div>' +
            '<div class="mac-multi-sotto">' +
            '<div class="mac-multi-ddt-riga"><span>DDT</span>' +
                '<input type="text" id="mac-multi-dn-' + i + '" value="' + macEsc(r.ddtNum || '') + '" placeholder="n. (facoltativo)" autocomplete="off" oninput="macMultiLeggi()">' +
                '<span>del</span><input type="date" id="mac-multi-dd-' + i + '" value="' + macEsc(r.ddtData || '') + '" onchange="macMultiLeggi()">' +
            '</div>' +
            '<div class="mac-multi-matr"><span>Matricole' + (set ? ' <small>(componente principale)</small>' : '') + '</span>' +
                '<div class="mac-multi-mbox" id="mac-multi-mbox-' + i + '">' + macMultiHtmlMatricole(r, i) + '</div></div>' +
            '</div>' +
        '</div>';
    }).join('');
    macMultiAnteprima();
}

// ---------- Codice a barre dell'articolo (v8.8.1) ----------
function macMultiMessaggio(html, tipo) {
    const el = document.getElementById('mac-multi-msg');
    if (!el) return;
    el.innerHTML = html || '';
    el.className = 'mac-multi-msg' + (html ? ' mac-multi-msg-' + (tipo || 'info') : '');
}

// Salva il codice a barre sull'articolo del listino (controlla che non sia gia' di un altro)
async function macMultiSalvaCodiceSu(a, codiceGrezzo) {
    const codice = listinoPulisciCodiceBarre(codiceGrezzo);
    if (!codice) return false;
    if (listinoStessoCodiceBarre(a.codice_barre, codice)) return true;
    const proprietario = listinoArticoloDaCodiceBarre(codice);
    if (proprietario && proprietario.id !== a.id) {
        await showCustomAlert('Il codice ' + macEsc(codice) + ' &egrave; gi&agrave; di &quot;' + macEsc(macNome(proprietario)) + '&quot;.', 'Codice gi&agrave; usato', '&#9888;&#65039;');
        return false;
    }
    if (a.codice_barre && !window.confirm('"' + macNome(a) + '" ha gi\u00e0 il codice a barre ' + a.codice_barre + '.\n\nSostituirlo con ' + codice + '?')) return false;
    return await macAssociaCodice(a, codice);
}

// Invio nel campo (anche dal lettore): salva
function macMultiCbTasto(e, i) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    e.target.blur();   // fa partire onchange una volta sola
}

async function macMultiCbSalva(i) {
    const r = macMultiRighe[i];
    const campo = document.getElementById('mac-multi-cb-' + i);
    const stato = document.getElementById('mac-multi-cbs-' + i);
    if (!r || !campo) return;
    const codice = listinoPulisciCodiceBarre(campo.value);
    if (!codice) {
        campo.value = r.art.codice_barre || '';   // per togliere un codice si usa la scheda del listino
        return;
    }
    if (stato) stato.innerHTML = '&#8987;';
    const ok = await macMultiSalvaCodiceSu(r.art, codice);
    campo.value = r.art.codice_barre || '';
    if (stato) {
        stato.innerHTML = ok ? '&#10004;&#65039; salvato' : '';
        if (ok) setTimeout(() => { if (stato) stato.innerHTML = ''; }, 3000);
    }
}

// Invio nella ricerca (es. codice letto dal lettore): se e' il codice di un articolo lo aggiungo,
// altrimenti resta "in sospeso" e va sull'articolo che si tocca dopo
async function macMultiCercaTasto(e) {
    if (e.key !== 'Enter') return;
    const campo = e.target;
    const codice = listinoPulisciCodiceBarre(campo.value);
    if (!codice || codice.length < 4) return;
    e.preventDefault();
    const a = listinoArticoloDaCodiceBarre(codice);
    if (a) {
        macPickerChiudi('mac-multi-search');
        macMultiMessaggio('');
        await macMultiAggiungi(a);
        return;
    }
    macMultiCodiceSospeso = codice;
    macMultiMessaggio('&#127991;&#65039; Codice <strong>' + macEsc(codice) + '</strong> non &egrave; di nessun articolo: cerca il modello e toccalo, il codice viene salvato su quell&#39;articolo. ' +
        '<button type="button" class="mac-link" onclick="macMultiCodiceSospeso = null; macMultiMessaggio(\'\')">Non salvarlo</button>', 'avviso');
    campo.value = '';
    campo.focus();
}

function macMultiTogli(i) {
    macMultiLeggi();
    macMultiRighe.splice(i, 1);
    macMultiRender();
}

// Cosa caricare: [{ art, n, netto, matricole, setArt }] (i set diventano i loro componenti)
function macMultiElenco() {
    const elenco = [];
    macMultiRighe.forEach(r => {
        if (!(r.n >= 1)) return;
        const matr = macMultiMatricole(r);
        const numDdt = listinoPulisciTesto(r.ddtNum);
        const ddt = numDdt ? { numero: numDdt, data: r.ddtData || null } : null;
        if (macIsSet(r.art.id)) {
            const princ = macComponentePrincipale(r.art.id);
            macComponenti(r.art.id).forEach(c => {
                const art = macArticolo(c.componente_id);
                if (!art) return;
                elenco.push({ art: art, n: c.quantita * r.n, netto: art.netto_1, matricole: princ && art.id === princ.id ? matr : [], setArt: r.art, ddt: ddt });
            });
        } else {
            const netto = listinoParseNumero(r.netto);
            elenco.push({ art: r.art, n: r.n, netto: (typeof netto === 'number' && !isNaN(netto)) ? netto : null, matricole: matr, setArt: null, ddt: ddt });
        }
    });
    return elenco;
}

function macMultiAnteprima() {
    const box = document.getElementById('mac-multi-anteprima');
    const btn = document.getElementById('mac-multi-salva');
    const elenco = macMultiElenco();
    const tot = elenco.reduce((t, x) => t + x.n, 0);
    btn.textContent = tot ? 'Carica tutto (' + tot + (tot === 1 ? ' macchina)' : ' macchine)') : 'Carica tutto';
    const tasto = document.getElementById('mac-multi-anteprima-btn');
    if (!elenco.length) {
        box.innerHTML = '';
        box.classList.add('hidden');
        if (tasto) tasto.classList.add('hidden');
        return;
    }
    const assegna = document.getElementById('mac-multi-assegna').checked;
    // simulo in ordine (stesso modello su piu' righe: i clienti non si contano due volte)
    const usati = {};
    let html = '<strong>Cosa succede:</strong><ul>';
    elenco.forEach(x => {
        let clienti = [];
        if (assegna) {
            const gia = usati[x.art.id] || 0;
            clienti = macPianoCarico(x.art.id, gia + x.n).clienti.slice(gia);
            usati[x.art.id] = gia + x.n;
        }
        const liberi = x.n - clienti.length;
        html += '<li><strong>' + macEsc(macNome(x.art)) + '</strong>' + (x.setArt ? ' <small>(' + macEsc(macNome(x.setArt)) + ')</small>' : '') +
            (x.ddt ? ' <small>[' + macEsc(macDdtTesto(x.ddt.numero, x.ddt.data)) + ']</small>' : '') + ': ' + x.n +
            (clienti.length ? ' &middot; &#128100; ' + clienti.map(p => macEsc(p.cliente)).join(', ') : '') +
            (liberi > 0 ? ' &middot; &#9989; ' + liberi + ' disponibil' + (liberi === 1 ? 'e' : 'i') : '') + '</li>';
    });
    box.innerHTML = html + '</ul>';
    // v8.6.1: chiuso di default; sul pulsante il riassunto (quante ai clienti, quante disponibili)
    let aClienti = 0;
    const usati2 = {};
    if (assegna) elenco.forEach(x => {
        const gia = usati2[x.art.id] || 0;
        aClienti += macPianoCarico(x.art.id, gia + x.n).clienti.slice(gia).length;
        usati2[x.art.id] = gia + x.n;
    });
    box.classList.toggle('hidden', !macMultiAnteprimaAperta);
    if (tasto) {
        tasto.classList.remove('hidden');
        tasto.setAttribute('aria-expanded', macMultiAnteprimaAperta ? 'true' : 'false');
        tasto.innerHTML = (macMultiAnteprimaAperta ? '&#9650;' : '&#9660;') + ' Cosa succede <small>(' +
            (aClienti ? '&#128100; ' + aClienti + ' ai clienti &middot; ' : '') + '&#9989; ' + (tot - aClienti) + ' disponibil' + (tot - aClienti === 1 ? 'e' : 'i') + ')</small>';
    }
}

async function macMultiSalva() {
    macMultiLeggi();
    const errori = [];
    macMultiRighe.forEach(r => {
        const nome = macNome(r.art);
        if (!(r.n >= 1 && r.n <= MAC_MAX_QTA)) errori.push(macEsc(nome) + ': quantit&agrave; da 1 a ' + MAC_MAX_QTA);
        const netto = listinoParseNumero(r.netto);
        if (!macIsSet(r.art.id) && typeof netto === 'number' && isNaN(netto)) errori.push(macEsc(nome) + ': il netto non &egrave; un numero');
    });
    const tutte = [].concat(...macMultiRighe.map(macMultiMatricole)).filter(Boolean);
    const doppie = tutte.filter((m, i) => tutte.indexOf(m) !== i);
    if (doppie.length) errori.push('Matricola ripetuta: ' + macEsc(doppie[0]));
    if (!macMultiRighe.length) errori.push('Aggiungi almeno un modello');
    if (errori.length) { await showCustomAlert(errori.join('<br>'), 'Controlla i dati', '&#9888;&#65039;'); return; }
    const elenco = macMultiElenco();
    const tot = elenco.reduce((t, x) => t + x.n, 0);
    if (!window.confirm('Caricare ' + tot + (tot === 1 ? ' macchina' : ' macchine') + ' di ' + macMultiRighe.length + (macMultiRighe.length === 1 ? ' modello' : ' modelli') + '?')) return;
    const assegna = document.getElementById('mac-multi-assegna').checked;
    const noteNetto = {};   // v8.4.0: nota per l'eventuale aggiornamento del netto 1
    elenco.forEach(x => { if (!x.setArt && !noteNetto[x.art.id]) noteNetto[x.art.id] = macNotaCarico(x.art); });
    const btn = document.getElementById('mac-multi-salva');
    btn.disabled = true;
    const riepilogo = [];
    macArriviInizia();
    try {
        for (const x of elenco) {
            const res = await macCaricaPezzi({ art: x.art, n: x.n, netto: x.netto, matricole: x.matricole, assegna: assegna, setArt: x.setArt,
                dettaglio: 'CARICO DI PIU\' MODELLI', ddt: x.ddt });
            riepilogo.push('<strong>' + macEsc(macNome(x.art)) + '</strong>: ' + x.n + ' caricat' + (x.n === 1 ? 'o' : 'i') +
                (res.clienti.length ? ' (' + res.clienti.length + ' ai clienti in attesa)' : '') +
                (res.declassati.length ? '<br><small>&#8617;&#65039; tornano da ordinare: ' + res.declassati.map(macEsc).join(', ') + '</small>' : ''));
        }
    } catch (error) {
        console.error('Errore carico di piu\' modelli:', error);
        btn.disabled = false;
        await macRicarica();
        const mancaDdt = /ddt_numero|ddt_data/i.test(error.message || '');
        await showCustomAlert('Errore durante il carico:<br>' + macEsc(error.message) +
            (mancaDdt ? '<br><br><strong>Manca lo script del DDT su Supabase:</strong> esegui supabase/macchine-ddt.sql nel SQL Editor.' : '') +
            (riepilogo.length ? '<br><br>Gi&agrave; caricati:<br>' + riepilogo.join('<br>') : '') +
            '<br><br>Controlla nel quaderno cosa &egrave; stato salvato prima di riprovare.', 'Errore', '&#10060;');
        macArriviMostra();
        return;
    }
    btn.disabled = false;
    macMultiChiudi();
    for (const x of elenco.filter(y => !y.setArt)) {
        await macProponiNetto1([{ art: x.art, netto: typeof x.netto === 'number' ? x.netto : listinoParseNumero(x.netto) }], noteNetto[x.art.id]);
    }
    await macRicarica();
    await showCustomAlert(riepilogo.join('<br>'), 'Carico registrato', '&#10004;');
    macArriviMostra();
}

// ========================================
// SPOSTA SU UN ALTRO ARTICOLO (v8.9.1, solo admin)
// ----------------------------------------
// Articolo rinominato nell'Excel (prima della v8.8.3) o cancellato: le macchine restano sul vecchio articolo,
// che e' tra gli Articoli cancellati. "Sposta su..." porta macchine, ordini clienti, storico netti,
// codice a barre ecc. sull'articolo giusto e poi elimina il vecchio (script supabase/listino-sposta-articolo.sql).
// ========================================
let macSpostaDa = null;

function macPuoSpostare() {
    return typeof currentUserRole !== 'undefined' && currentUserRole === 'admin';
}

function macSpostaApri(id) {
    const a = macArticolo(id);
    if (!a || a.attivo || !macPuoSpostare()) return;
    macSpostaDa = a;
    const c = macConteggi(a.id);
    document.getElementById('mac-sposta-da').innerHTML = '<strong>' + macEsc(macNome(a)) + '</strong> &middot; ' +
        (c.inCasa + c.ordinate + c.daOrdinare + c.consegnate) + ' macchine';
    // suggerimenti: articoli attivi dello stesso marchio con il modello simile
    const parola = String(a.modello || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
    const simili = parola.length >= 3 ? listinoArticoli.filter(x => x.attivo && x.marchio === a.marchio &&
        String(x.modello || '').toUpperCase().replace(/[^A-Z0-9]/g, '').indexOf(parola) === 0).slice(0, 6) : [];
    document.getElementById('mac-sposta-simili').innerHTML = simili.length
        ? '<p class="mac-aiuto">Forse &egrave; uno di questi:</p>' + simili.map(x =>
            '<button type="button" class="mac-sposta-simile" onclick="macSpostaScelto(macArticolo(' + x.id + '))">' + macNomeHtml(x) + '</button>').join('')
        : '';
    document.getElementById('mac-sposta-search').value = '';
    document.getElementById('mac-sposta-modal').classList.remove('hidden');
    setTimeout(() => document.getElementById('mac-sposta-search').focus(), 50);
}

function macSpostaChiudi() {
    document.getElementById('mac-sposta-modal').classList.add('hidden');
    macPickerChiudi('mac-sposta-search');
    macSpostaDa = null;
}

async function macSpostaScelto(a) {
    const da = macSpostaDa;
    if (!da || !a) return;
    if (a.id === da.id) return;
    if (!window.confirm('Spostare tutto da\n"' + macNome(da) + '"\nsu\n"' + macNome(a) + '"?\n\n' +
        'Passano macchine, ordini dei clienti, storico dei netti e codice a barre; poi il vecchio articolo viene eliminato.')) return;
    const { data, error } = await supabaseClient.rpc('listino_sposta_articolo', { p_da: da.id, p_a: a.id });
    if (error) {
        const manca = /listino_sposta_articolo|schema cache|does not exist/i.test(error.message || '');
        await showCustomAlert(manca
            ? 'Per usare questa funzione esegui una volta su Supabase lo script <strong>supabase/listino-sposta-articolo.sql</strong>.'
            : 'Non spostato:<br>' + macEsc(error.message), 'Sposta su altro articolo', '&#10060;');
        return;
    }
    macSpostaChiudi();
    await loadListino();
    await macRicarica();
    await showCustomAlert('Fatto: <strong>' + ((data && data.macchine) || 0) + '</strong> macchine ora sono su <strong>' + macEsc(macNome(a)) + '</strong>' +
        (data && data.righe_ordini ? ' (e ' + data.righe_ordini + ' righe di ordini clienti)' : '') + '.', 'Sposta su altro articolo', '&#10004;');
}

window.macScanApri = macScanApri;
