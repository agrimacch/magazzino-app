// ============================================================
// APP MAGAZZINIERE (v9.6.0, ramo magazziniere)
// ------------------------------------------------------------
// Una sezione pensata per il lavoro del magazziniere, da PC, iPad e telefono:
//  - Da preparare: macchine IN CASA per un ordine cliente arrivato TUTTO (o che l'ufficio ha detto
//    di preparare lo stesso), non ancora pronte
//  - Pronte: segnate PRONTA, con lo stato dell'avviso al cliente
//  - Arrivate, aspettano il resto dell'ordine (solo da vedere)
//  - In arrivo: macchine ordinate al fornitore per un cliente (solo da vedere)
// Le macchine per il magazzino (senza ordine) non ci sono: si sa che restano in casa o in esposizione.
// Robot e antizanzare CON installazione: niente WhatsApp, il cliente lo avvisa l'Assistenza
// quando fissa il montaggio (stessa regola di ordCeInstallabile in ordini-functions.js).
// Scheda della macchina: matricola (scrivendola, col lettore o con la fotocamera), posto,
// "manca un pezzo / c'e' un problema", PRONTA, WhatsApp al cliente (testo gia' pronto).
// NIENTE PREZZI. I dati arrivano SOLO dalle funzioni Supabase mag_elenco() e mag_azione()
// (supabase/magazziniere-setup.sql): il magazziniere non legge le altre tabelle.
// La usano anche admin e operatori (Magazzino > App magazziniere) e la Scrivania (avvisi).
// ============================================================

const MAG_RUOLI = ['admin', 'operatore', 'magazziniere'];
const MAG_GIORNI_RICHIAMO = 5;                 // dopo quanti giorni dall'avviso si richiama il cliente
const MAG_AGGIORNA_SECONDI = 60;               // ricarica automatica mentre la sezione e' aperta
const MAG_WHATSAPP_ORARI = 'dal lunedì al venerdì dalle 8:30 alle 12:30 e dalle 15:00 alle 18:30, il sabato dalle 8:30 alle 12:00';
const MAG_FIRMA = 'Agrimacch srl';

let magDati = [];              // righe di mag_elenco()
let magCaricato = false;
let magNonPronto = false;      // script SQL non ancora eseguito
let magSelId = null;           // macchina aperta nella scheda
let magFiltro = '';            // testo della barra di ricerca
let magTimer = null;
let magScanner = null;         // Html5Qrcode della fotocamera
let magScanPer = null;         // 'MATRICOLA' (scheda aperta) | 'CERCA'
let magOccupato = false;
// v9.6.0 (bolle): "Da caricare" = bolle controllate dall'ufficio (supabase/magazziniere-bolle.sql)
let magVista = 'macchine';     // 'macchine' | 'bolle'
let magBolle = [];             // righe di mag_bolle_da_caricare()
let magBolleOk = false;        // false se lo script non e' ancora stato eseguito
let magBollaSel = null;        // bolla aperta
let magBollaVal = {};          // valori scritti: 'bolla:riga:k' -> { m: matricola, c: true/false (c'e') }
let magScanCampo = null;       // campo matricola della bolla da riempire con la fotocamera

function magPuoVedere() {
    return typeof currentUserRole !== 'undefined' && MAG_RUOLI.indexOf(currentUserRole) !== -1;
}

function magEsc(v) {
    return String(v === null || v === undefined ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function magData(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    if (isNaN(d)) return '';
    return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
}

function magDataOra(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    if (isNaN(d)) return '';
    return magData(ts) + ' alle ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function magGiorniDa(ts) {
    if (!ts) return 0;
    return Math.floor((Date.now() - new Date(ts).getTime()) / 86400000);
}

function magNome(x) {
    return [x.marchio, x.attrezzo, x.modello].filter(Boolean).join(' ') || x.riga_descrizione || 'MACCHINA';
}

function magOrdine(x) {
    return x.ordine_numero ? x.ordine_numero + '/' + x.ordine_anno : '';
}

function magMontaggio(x) {
    if (x.montaggio === 'MONTATA') return { cod: 'MONTARE', testo: 'Da montare' };
    if (x.montaggio === 'SCATOLA') return { cod: 'SCATOLA', testo: 'In scatola' };
    return null;
}

// Robot / antizanzare con il servizio di installazione: lo avvisa l'Assistenza
function magInstallazione(x) {
    if (x.senza_installazione) return false;
    return /ROBOT|ZANZAR/i.test((x.attrezzo || '') + ' ' + (x.riga_descrizione || ''));
}

// L'ordine e' arrivato tutto (o l'ufficio ha detto di preparare lo stesso)?
function magOrdinePronto(x) {
    return !(Number(x.ordine_mancanti) > 0) || !!x.prepara_parziale;
}

// ---------- Gruppi ----------
function magGruppi(lista) {
    const g = { preparare: [], pronte: [], attesa: [], arrivo: [] };
    (lista || magDati).forEach(x => {
        if (!x.ordine_id) return;
        const inCasa = x.stato === 'IN_CASA';
        if (inCasa && x.pronta_at) g.pronte.push(x);
        else if (inCasa && magOrdinePronto(x)) g.preparare.push(x);
        else if (inCasa) g.attesa.push(x);
        else if (x.stato === 'ORDINATA') g.arrivo.push(x);
    });
    // prima i problemi, poi chi aspetta da piu' tempo
    g.preparare.sort((a, b) => (b.problema ? 1 : 0) - (a.problema ? 1 : 0) || String(a.data_carico || '').localeCompare(String(b.data_carico || '')));
    g.pronte.sort((a, b) => (a.avvisato_at ? 1 : 0) - (b.avvisato_at ? 1 : 0) || String(a.pronta_at || '').localeCompare(String(b.pronta_at || '')));
    return g;
}

// Stato dell'avviso al cliente di una macchina pronta
function magAvviso(x) {
    if (!x.pronta_at) return null;
    if (magInstallazione(x)) return x.avvisato_at
        ? { cod: 'ASSISTENZA_OK', testo: 'Installazione fissata' }
        : { cod: 'ASSISTENZA', testo: 'Installazione: la fissa l\u0027Assistenza' };
    if (!x.avvisato_at) return { cod: 'DA_AVVISARE', testo: 'Da avvisare' };
    const gg = magGiorniDa(x.avvisato_at);
    if (gg >= MAG_GIORNI_RICHIAMO) return { cod: 'RICHIAMARE', testo: 'Da richiamare (' + gg + ' giorni)' };
    return { cod: 'AVVISATO', testo: 'Avvisato il ' + magData(x.avvisato_at) };
}

function magFiltra(lista) {
    const f = String(magFiltro || '').trim().toUpperCase();
    if (!f) return lista;
    const parti = f.split(/\s+/);
    return lista.filter(x => {
        const t = [magNome(x), x.cliente, x.matricola, x.posto, magOrdine(x), x.riga_descrizione, x.dotazione].filter(Boolean).join(' ').toUpperCase();
        return parti.every(p => t.indexOf(p) !== -1);
    });
}

// ---------- Caricamento ----------
async function magCarica() {
    if (typeof supabaseClient === 'undefined') return;
    const { data, error } = await supabaseClient.rpc('mag_elenco');
    if (error) {
        console.warn('App magazziniere:', error.message);
        magNonPronto = /mag_elenco|function|PGRST20/i.test((error.code || '') + ' ' + (error.message || ''));
        magDati = [];
        magCaricato = false;
        return false;
    }
    magNonPronto = false;
    magDati = Array.isArray(data) ? data : [];
    magCaricato = true;
    const b = await supabaseClient.rpc('mag_bolle_da_caricare');
    magBolleOk = !b.error;
    magBolle = !b.error && Array.isArray(b.data) ? b.data : [];
    if (magBollaSel && !magBolle.some(x => x.id === magBollaSel)) magBollaSel = null;
    return true;
}

async function openMagazziniere() {
    if (!magPuoVedere()) return;
    const box = document.getElementById('mag-app');
    if (box && !magCaricato) box.innerHTML = '<div class="mag-vuoto">&#8987; Caricamento...</div>';
    await magCarica();
    magDisegna();
    magAvviaTimer();
}

function magAvviaTimer() {
    if (magTimer) clearInterval(magTimer);
    magTimer = setInterval(async () => {
        if (typeof currentSection !== 'undefined' && currentSection !== 'magazziniere') { clearInterval(magTimer); magTimer = null; return; }
        if (document.visibilityState !== 'visible' || magOccupato) return;
        if (document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;   // non disturbo chi scrive
        await magCarica();
        magDisegna();
    }, MAG_AGGIORNA_SECONDI * 1000);
}

// ---------- Disegno ----------
function magVoceHtml(x, inComanda) {
    const m = magMontaggio(x);
    const av = magAvviso(x);
    const etich = [];
    if (x.problema) etich.push('<span class="mag-tag mag-tag-rosso">Problema</span>');
    if (x.gestione === 'DA_PROVARE' && !x.pronta_at) etich.push('<span class="mag-tag mag-tag-arancio">DA PROVARE</span>');   // v9.6.4
    if (x.stato === 'IN_CASA' && !x.matricola) etich.push('<span class="mag-tag mag-tag-blu">Manca la matricola</span>');
    if (m && !x.pronta_at && x.stato === 'IN_CASA') etich.push('<span class="mag-tag ' + (m.cod === 'MONTARE' ? 'mag-tag-arancio' : 'mag-tag-grigio') + '">' + m.testo + '</span>');
    if (av) etich.push('<span class="mag-tag ' + (av.cod === 'AVVISATO' ? 'mag-tag-verde' : (av.cod === 'RICHIAMARE' ? 'mag-tag-rosso' : (/^ASSISTENZA/.test(av.cod) ? 'mag-tag-blu' : 'mag-tag-arancio'))) + '">' + magEsc(av.testo) + '</span>');
    if (!av && magInstallazione(x)) etich.push('<span class="mag-tag mag-tag-blu">Con installazione</span>');
    if (x.stato === 'IN_CASA' && !x.pronta_at && Number(x.ordine_mancanti) > 0) {
        etich.push('<span class="mag-tag ' + (x.prepara_parziale ? 'mag-tag-arancio' : 'mag-tag-grigio') + '">' +
            (x.prepara_parziale ? 'Ordine parziale: preparala lo stesso' : 'Mancano ' + x.ordine_mancanti + ' macchine dell&#39;ordine') + '</span>');
    }
    if (x.posto) etich.push('<span class="mag-tag mag-tag-grigio">Posto ' + magEsc(x.posto) + '</span>');
    // v9.6.3: dentro la comanda cliente e ordine sono gia' scritti in testa
    const per = inComanda ? '' : 'per <strong>' + magEsc(x.cliente || '') + '</strong>' + (magOrdine(x) ? ' &middot; ordine ' + magEsc(magOrdine(x)) : '');
    const perRiga = [per, x.matricola ? 'MATR. ' + magEsc(x.matricola) : ''].filter(Boolean).join(' &middot; ');
    return '<button type="button" class="mag-voce' + (inComanda ? ' mag-voce-comanda'  : '') + (x.id === magSelId ? ' mag-voce-sel' : '') + (x.problema ? ' mag-voce-problema' : '') + '" data-mag-id="' + x.id + '"' + (x.id === magSelId ? ' aria-current="true"' : '') + '>' +
        '<span class="mag-voce-nome">' + magEsc(magNome(x)) + '</span>' +
        (perRiga ? '<span class="mag-voce-per">' + perRiga + '</span>' : '') +
        (etich.length ? '<span class="mag-voce-tag">' + etich.join('') + '</span>' : '') +
        '</button>';
}

// v9.6.3: COMANDA = le macchine dello stesso ordine insieme (Da preparare e Pronte). Una macchina sola resta com'e'.
// Ogni macchina si apre ancora con la sua scheda (matricola, posto, PRONTA...). L'ordine delle comande segue
// la prima macchina (problemi prima, poi chi aspetta da piu' tempo).
function magComandeHtml(lista) {
    const gruppi = [];
    const per = {};
    lista.forEach(x => {
        const k = x.ordine_id || ('m' + x.id);
        if (!per[k]) { per[k] = []; gruppi.push(per[k]); }
        per[k].push(x);
    });
    return gruppi.map(g => {
        if (g.length === 1) return magVoceHtml(g[0]);
        const x = g[0];
        const prob = g.filter(y => y.problema).length;
        const pronte = g.filter(y => y.pronta_at).length;
        return '<div class="mag-comanda' + (prob ? ' mag-comanda-problema' : '') + (g.some(y => y.id === magSelId) ? ' mag-comanda-sel' : '') + '">' +
            '<div class="mag-comanda-testa"><span class="mag-comanda-cli">' + magEsc(x.cliente || '') + '</span>' +
                '<span class="mag-comanda-ord">ordine ' + magEsc(magOrdine(x)) + ' &middot; <strong>' + g.length + ' macchine</strong>' +
                (pronte && pronte < g.length ? ' &middot; ' + pronte + ' pronte' : '') +
                (prob ? ' &middot; <span class="mag-rosso">' + prob + ' con problema</span>' : '') + '</span></div>' +
            g.map(y => magVoceHtml(y, true)).join('') + '</div>';
    }).join('');
}

function magGruppoHtml(id, titolo, classe, lista, vuoto, chiuso) {
    const comanda = id === 'preparare' || id === 'pronte';
    const corpo = lista.length ? (comanda ? magComandeHtml(lista) : lista.map(x => magVoceHtml(x)).join('')) : '<p class="mag-gruppo-vuoto">' + vuoto + '</p>';
    return '<section class="mag-gruppo ' + classe + '" aria-labelledby="mag-g-' + id + '">' +
        '<h3 id="mag-g-' + id + '" class="mag-gruppo-titolo">' + titolo + ' <span class="mag-conta">' + lista.length + '</span></h3>' +
        (chiuso ? '<details class="mag-arrivo"><summary>Mostra</summary>' + corpo + '</details>' : corpo) +
        '</section>';
}

let magVistaDisegnata = null;
// v9.6.3: ridisegnando, l'elenco resta dove era (prima tornava in cima ogni volta che si apriva una macchina)
function magDisegna() {
    const box = document.getElementById('mag-app');
    const el0 = box ? box.querySelector('.mag-elenco') : null;
    const vista0 = magVistaDisegnata;
    const scElenco = el0 ? el0.scrollTop : 0;
    const scPagina = window.scrollY || 0;
    magDisegnaTutto();
    magVistaDisegnata = magVista;
    if (vista0 !== magVista) return;
    const el1 = box ? box.querySelector('.mag-elenco') : null;
    if (el1 && scElenco) el1.scrollTop = scElenco;
    // sul telefono la scheda si apre sopra l'elenco: la pagina sotto non si sposta
    if (Math.abs((window.scrollY || 0) - scPagina) > 2) window.scrollTo(0, scPagina);
}

function magDisegnaTutto() {
    const box = document.getElementById('mag-app');
    if (!box) return;
    if (magNonPronto) {
        box.innerHTML = '<div class="mag-vuoto">L&#39;app magazziniere non &egrave; ancora attiva: esegui su Supabase lo script <strong>supabase/magazziniere-setup.sql</strong>.</div>';
        return;
    }
    if (!magCaricato) {
        box.innerHTML = '<div class="mag-vuoto">Non riesco a leggere le macchine. Controlla la connessione e riprova.<br><br><button type="button" class="mag-btn mag-btn-secondario" data-mag-azione="ricarica">Riprova</button></div>';
        return;
    }
    if (magSelId && !magDati.some(x => x.id === magSelId)) magSelId = null;   // consegnata o tolta nel frattempo
    const g = magGruppi(magFiltra(magDati));
    const tot = magGruppi(magDati);
    const oggi = new Date();
    const giorni = ['domenica', 'luned&igrave;', 'marted&igrave;', 'mercoled&igrave;', 'gioved&igrave;', 'venerd&igrave;', 'sabato'];
    const mesi = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
    const sel = magDati.find(x => x.id === magSelId) || null;

    const schede = magBolleOk ? '<div class="mag-viste" role="tablist">' +
            '<button type="button" role="tab" class="mag-vista' + (magVista === 'macchine' ? ' mag-vista-on' : '') + '" data-mag-vista="macchine">Macchine</button>' +
            '<button type="button" role="tab" class="mag-vista' + (magVista === 'bolle' ? ' mag-vista-on' : '') + '" data-mag-vista="bolle">Da caricare' +
                (magBolle.length ? ' <span class="mag-conta mag-conta-on">' + magBolle.length + '</span>' : '') + '</button></div>' : '';
    if (magVista === 'bolle' && magBolleOk) { box.innerHTML = magTestaHtml(oggi, giorni, mesi, tot, schede) + magBolleHtml(); return; }
    box.innerHTML =
        '<div class="mag-testa">' +
            '<div class="mag-testa-titolo">' +
                '<h2>Magazzino</h2>' +
                '<p>' + giorni[oggi.getDay()].charAt(0).toUpperCase() + giorni[oggi.getDay()].slice(1) + ' ' + oggi.getDate() + ' ' + mesi[oggi.getMonth()] +
                    ' &middot; ' + tot.preparare.length + ' da preparare &middot; ' + tot.pronte.length + ' pronte</p>' +
            '</div>' + schede +
            '<button type="button" class="mag-btn mag-btn-scan" data-mag-azione="scan-cerca">' +
                '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M7 12h10"/></svg>' +
                ' Scansiona</button>' +
            '<button type="button" class="mag-btn mag-btn-icona" data-mag-azione="ricarica" aria-label="Aggiorna" title="Aggiorna">' +
                '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4"/></svg></button>' +
        '</div>' +
        '<div class="mag-corpo' + (sel ? ' mag-con-scheda' : '') + '">' +
            '<nav class="mag-elenco" aria-label="Macchine da gestire">' +
                '<label class="mag-cerca"><span class="mag-sr">Cerca</span>' +
                    '<input type="search" id="mag-cerca" autocomplete="off" placeholder="Cerca o leggi: matricola, cliente, modello, posto" value="' + magEsc(magFiltro) + '"></label>' +
                magGruppoHtml('preparare', 'Da preparare', 'mag-g-preparare', g.preparare, 'Niente da preparare.', false) +
                magGruppoHtml('pronte', 'Pronte, aspettano il cliente', 'mag-g-pronte', g.pronte, 'Nessuna macchina pronta.', false) +
                magGruppoHtml('attesa', 'Arrivate, aspettano il resto dell&#39;ordine', 'mag-g-arrivo', g.attesa, 'Nessuna.', true) +
                magGruppoHtml('arrivo', 'In arrivo per i clienti', 'mag-g-arrivo', g.arrivo, 'Nessuna macchina in arrivo.', true) +
            '</nav>' +
            '<main class="mag-scheda" id="mag-scheda">' + (sel ? magSchedaHtml(sel) : '<div class="mag-scheda-vuota">Tocca una macchina per aprirla.</div>') + '</main>' +
        '</div>';
}

function magSchedaHtml(x) {
    const m = magMontaggio(x);
    const av = magAvviso(x);
    const inCasa = x.stato === 'IN_CASA';
    const inst = magInstallazione(x);
    const righe = [];
    righe.push(['Per', '<strong>' + magEsc(x.cliente || '') + '</strong>']);
    righe.push(['Ordine', 'N. ' + magEsc(magOrdine(x)) + (x.ordine_data ? ' del ' + magEsc(magData(x.ordine_data)) : '')]);
    if (Number(x.ordine_mancanti) > 0) righe.push(['Resto dell&#39;ordine', x.prepara_parziale ? '<strong class="mag-arancio">Ne mancano ' + x.ordine_mancanti + ': l&#39;ufficio dice di prepararla lo stesso</strong>' : 'Ne mancano ' + x.ordine_mancanti + ': aspetta il resto']);
    if (inst) righe.push(['Installazione', 'S&igrave;: il cliente lo avvisa l&#39;Assistenza']);
    righe.push(['Stato', x.stato === 'ORDINATA' ? 'In arrivo dal fornitore' : (x.pronta_at ? 'PRONTA dal ' + magEsc(magDataOra(x.pronta_at)) + (x.pronta_by ? ' (' + magEsc(x.pronta_by) + ')' : '') : 'In casa')]);
    if (m) righe.push(['Come va consegnata', m.cod === 'MONTARE' ? '<strong class="mag-arancio">Montata, pronta all&#39;uso</strong>' : 'In scatola']);
    if (x.gestione === 'DA_PROVARE') righe.push(['Prova', '<strong class="mag-arancio">Da provare prima di segnarla PRONTA</strong>']);   // v9.6.4
    if (x.dotazione) righe.push(['Dotazione', '<strong>' + magEsc(x.dotazione) + '</strong>']);   // v9.6.4: dalla bolla (barra, catena...)
    if (x.data_carico) righe.push(['Arrivata il', magEsc(magData(x.data_carico))]);

    let h = '<div class="mag-scheda-testa">' +
            '<button type="button" class="mag-indietro" data-mag-azione="chiudi">' +
                '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg> Elenco</button>' +
            (x.problema ? '<span class="mag-tag mag-tag-rosso">Problema aperto</span>' : (m && inCasa && !x.pronta_at ? '<span class="mag-tag mag-tag-arancio">' + m.testo + '</span>' : '')) +
            '<h3>' + magEsc(magNome(x)) + '</h3>' +
            (x.riga_descrizione && x.riga_descrizione.toUpperCase() !== magNome(x).toUpperCase() ? '<p class="mag-scheda-riga">' + magEsc(x.riga_descrizione) + '</p>' : '') +
        '</div>' +
        '<div class="mag-scheda-griglia">' +
            '<section class="mag-box"><dl class="mag-dati">' + righe.map(r => '<div><dt>' + r[0] + '</dt><dd>' + r[1] + '</dd></div>').join('') + '</dl></section>' +
            '<section class="mag-box">' +
                '<h4>Matricola</h4>' +
                (inCasa
                    ? '<div class="mag-riga-campo"><label class="mag-sr" for="mag-matricola">Matricola</label>' +
                        '<input type="text" id="mag-matricola" autocomplete="off" autocapitalize="characters" value="' + magEsc(x.matricola || '') + '" placeholder="Scrivi o leggi col lettore">' +
                        '<button type="button" class="mag-btn mag-btn-icona" data-mag-azione="scan-matricola" aria-label="Leggi con la fotocamera" title="Leggi con la fotocamera"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h4l2-3h6l2 3h4v12H3z"/><circle cx="12" cy="13" r="3.5"/></svg></button>' +
                        '<button type="button" class="mag-btn mag-btn-secondario" data-mag-azione="salva-matricola">Salva</button></div>'
                    : '<p class="mag-nota">Si registra quando la macchina arriva.</p>') +
                '<h4>Dove la metti</h4>' +
                '<div class="mag-riga-campo"><label class="mag-sr" for="mag-posto">Scaffale o zona</label>' +
                    '<input type="text" id="mag-posto" autocomplete="off" autocapitalize="characters" value="' + magEsc(x.posto || '') + '" placeholder="Scaffale o zona (facoltativo)">' +
                    '<button type="button" class="mag-btn mag-btn-secondario" data-mag-azione="salva-posto">Salva</button></div>' +
            '</section>' +
        '</div>';

    if (x.ordine_note) {
        h += '<section class="mag-box"><h4>Note dell&#39;ordine</h4><p class="mag-note">' + magEsc(x.ordine_note) + '</p></section>';
    }

    // Problema
    if (x.problema) {
        h += '<section class="mag-box mag-box-problema"><h4>Problema segnalato</h4><p class="mag-note">' + magEsc(x.problema) + '</p>' +
            '<p class="mag-nota">' + magEsc(magDataOra(x.problema_at)) + (x.problema_by ? ' &middot; ' + magEsc(x.problema_by) : '') + '</p>' +
            '<button type="button" class="mag-btn mag-btn-secondario" data-mag-azione="risolto">Risolto</button></section>';
    }

    // Azioni
    // v9.6.0: dopo PRONTA resta scritto in modo fisso
    if (inCasa && x.pronta_at) {
        h += '<div class="mag-box mag-box-pronta"><strong>&#10004; PRONTA</strong> il ' + magEsc(magDataOra(x.pronta_at)) + (x.pronta_by ? ' da ' + magEsc(x.pronta_by) : '') +
            ' &middot; ' + (inst ? 'l&#39;ufficio e l&#39;Assistenza sono avvisati: fissano loro l&#39;installazione' : 'l&#39;ufficio &egrave; avvisato') + '</div>';
    }
    h += '<div class="mag-azioni">';
    if (inCasa && x.ordine_id && !x.pronta_at && !magOrdinePronto(x)) {
        h += '<p class="mag-nota">L&#39;ordine non &egrave; ancora arrivato tutto: si prepara quando arriva il resto, oppure se l&#39;ufficio dice di prepararla lo stesso.</p>';
    } else if (inCasa && x.ordine_id && !x.pronta_at) {
        if (!x.problema) h += '<button type="button" class="mag-btn mag-btn-problema" data-mag-azione="apri-problema">Manca un pezzo / c&#39;&egrave; un problema</button>';
        h += '<button type="button" class="mag-btn mag-btn-pronta" data-mag-azione="pronta">' +
            '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/></svg> PRONTA</button>';
    } else if (inCasa && x.ordine_id && x.pronta_at) {
        h += '<button type="button" class="mag-btn mag-btn-secondario" data-mag-azione="non-pronta">Non &egrave; pronta (annulla)</button>';
        if (!inst) h += '<button type="button" class="mag-btn mag-btn-whatsapp" data-mag-azione="whatsapp">' +
            '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1.3-3.9A8 8 0 1 1 8 19.3z"/><path d="M9 9.5c.3 2 2.5 4.3 4.6 4.8l1.2-1.1 1.7.8-.4 1.6c-3.7.4-8-3.9-7.6-7.6l1.6-.4.8 1.7z"/></svg>' +
            (av && av.cod !== 'DA_AVVISARE' ? ' Avvisa di nuovo su WhatsApp' : ' Avvisa il cliente su WhatsApp') + '</button>';
    }
    h += '</div>';
    if (inCasa && x.ordine_id && !x.pronta_at && magOrdinePronto(x)) {
        h += '<p class="mag-nota mag-nota-dx">Con PRONTA l&#39;ufficio riceve subito l&#39;avviso.</p>';
    }
    if (av && /^ASSISTENZA/.test(av.cod)) {
        h += '<p class="mag-nota mag-nota-dx">' + (x.avvisato_at ? 'Installazione fissata: segnato il ' + magEsc(magDataOra(x.avvisato_at)) + (x.avvisato_by ? ' da ' + magEsc(x.avvisato_by) : '') + '.' : 'Il cliente lo avvisa l&#39;Assistenza quando fissa l&#39;installazione.') + '</p>';
    } else if (av) {
        h += '<p class="mag-nota mag-nota-dx">' + (av.cod === 'DA_AVVISARE' ? 'Il cliente non &egrave; ancora stato avvisato.' :
            'Avvisato il ' + magEsc(magDataOra(x.avvisato_at)) + (x.avvisato_by ? ' da ' + magEsc(x.avvisato_by) : '') + '.' + (av.cod === 'RICHIAMARE' ? ' <strong class="mag-rosso">Non &egrave; ancora passato: da richiamare.</strong>' : '')) + '</p>';
    }
    // Finestrella del problema (nascosta)
    h += '<div class="mag-problema-form hidden" id="mag-problema-form">' +
        '<label for="mag-problema-testo">Cosa manca o qual &egrave; il problema?</label>' +
        '<textarea id="mag-problema-testo" rows="3" autocomplete="off"></textarea>' +
        '<div class="mag-riga-btn"><button type="button" class="mag-btn mag-btn-secondario" data-mag-azione="annulla-problema">Annulla</button>' +
        '<button type="button" class="mag-btn mag-btn-rosso" data-mag-azione="salva-problema">Segnala all&#39;ufficio</button></div></div>';
    return h;
}

// ---------- v9.6.0: DA CARICARE (bolle controllate) ----------
function magTestaHtml(oggi, giorni, mesi, tot, schede) {
    return '<div class="mag-testa"><div class="mag-testa-titolo"><h2>Magazzino</h2>' +
        '<p>' + giorni[oggi.getDay()].charAt(0).toUpperCase() + giorni[oggi.getDay()].slice(1) + ' ' + oggi.getDate() + ' ' + mesi[oggi.getMonth()] +
        ' &middot; ' + magBolle.length + ' bolle da caricare</p></div>' + schede +
        '<button type="button" class="mag-btn mag-btn-icona" data-mag-azione="ricarica" aria-label="Aggiorna" title="Aggiorna">' +
        '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4"/></svg></button></div>';
}

function magBollaTitolo(b) {
    return (b.fornitore ? b.fornitore + ' - ' : '') + 'Bolla ' + b.numero + (b.data ? ' del ' + magData(b.data) : '');
}
function magRigaNome(r) {
    return [r.marchio, r.attrezzo, r.modello].filter(Boolean).join(' ') || 'Macchina';
}
function magBollaN(b) { return (b.righe || []).reduce((s, r) => s + Number(r.qta || 0), 0); }

// Posti da caricare di una riga: le macchine scelte dall'ufficio + quelle in piu' (disponibili)
function magPostiRiga(r) {
    const posti = (r.macchine || []).map(m => ({ pezzo_id: m.pezzo_id, nome: m.cliente ? m.cliente : 'Senza cliente (magazzino)', cliente: !!m.cliente,
        ordine: m.ordine_numero ? m.ordine_numero + '/' + m.ordine_anno : '' }));
    for (let i = posti.length; i < Number(r.qta || 0); i++) posti.push({ pezzo_id: null, nome: 'In pi&ugrave;: disponibile', cliente: false, ordine: '' });
    return posti;
}

function magBolleHtml() {
    const sel = magBolle.find(b => b.id === magBollaSel) || null;
    const elenco = magBolle.length ? magBolle.map(b =>
        '<button type="button" class="mag-voce' + (b.id === magBollaSel ? ' mag-voce-sel' : '') + '" data-mag-bolla="' + b.id + '">' +
            '<span class="mag-voce-nome">' + magEsc(magBollaTitolo(b)) + '</span>' +
            '<span class="mag-voce-per">' + magBollaN(b) + ' macchine &middot; controllata da ' + magEsc(b.controllata_by || '') + '</span>' +
            '<span class="mag-voce-tag">' + (b.righe || []).slice(0, 3).map(r => '<span class="mag-tag mag-tag-grigio">' + r.qta + ' &times; ' + magEsc(r.modello || '') + '</span>').join('') + '</span>' +
        '</button>').join('') : '<p class="mag-gruppo-vuoto">Nessuna bolla da caricare.</p>';
    return '<div class="mag-corpo' + (sel ? ' mag-con-scheda' : '') + '">' +
        '<nav class="mag-elenco" aria-label="Bolle da caricare"><section class="mag-gruppo mag-g-preparare">' +
            '<h3 class="mag-gruppo-titolo">Bolle controllate dall&#39;ufficio <span class="mag-conta">' + magBolle.length + '</span></h3>' + elenco + '</section></nav>' +
        '<main class="mag-scheda" id="mag-scheda">' + (sel ? magBollaSchedaHtml(sel) : '<div class="mag-scheda-vuota">Tocca una bolla per caricarla.</div>') + '</main></div>';
}

function magBollaSchedaHtml(b) {
    let h = '<div class="mag-scheda-testa"><button type="button" class="mag-indietro" data-mag-azione="chiudi-bolla">' +
            '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg> Bolle</button>' +
        '<h3>' + magEsc(magBollaTitolo(b)) + '</h3>' +
        '<p class="mag-scheda-riga">Controllata da ' + magEsc(b.controllata_by || '') + (b.controllata_at ? ' il ' + magEsc(magDataOra(b.controllata_at)) : '') + '</p></div>' +
        '<p class="mag-nota">Per ogni macchina leggi la <strong>matricola</strong> (lettore o fotocamera). Se una macchina <strong>non c&#39;&egrave;</strong>, togli la spunta: l&#39;ufficio viene avvisato.</p>';
    (b.righe || []).forEach((r, ri) => {
        h += '<section class="mag-box"><h4>' + r.qta + ' &times; ' + magEsc(magRigaNome(r)) + '</h4>' +
            (r.dotazione ? '<p class="mag-nota">&#128295; Dotazione: <strong>' + magEsc(r.dotazione) + '</strong></p>' : '');   // v9.6.4
        magPostiRiga(r).forEach((p, k) => {
            const key = b.id + ':' + ri + ':' + k;
            // matricola letta sulla bolla (es. Stihl): proposta, si controlla sulla macchina
            if (!magBollaVal[key] && Array.isArray(r.matricole_lette) && r.matricole_lette[k]) magBollaVal[key] = { m: String(r.matricole_lette[k]), c: true };
            const v = magBollaVal[key] || { m: '', c: true };
            h += '<div class="mag-bm' + (v.c ? '' : ' mag-bm-manca') + '">' +
                '<label class="mag-bm-ce"><input type="checkbox" data-mag-bm-ce="' + key + '"' + (v.c ? ' checked' : '') + '> C&#39;&egrave;</label>' +
                '<span class="mag-bm-nome">' + (p.cliente ? 'per <strong>' + magEsc(p.nome) + '</strong>' + (p.ordine ? ' <small>ordine ' + magEsc(p.ordine) + '</small>' : '') : p.nome) + '</span>' +
                '<span class="mag-riga-campo"><input type="text" class="mag-bm-matr" data-mag-bm="' + key + '" autocomplete="off" autocapitalize="characters" placeholder="Matricola" value="' + magEsc(v.m) + '"' + (v.c ? '' : ' disabled') + '>' +
                '<button type="button" class="mag-btn mag-btn-icona" data-mag-bm-scan="' + key + '" aria-label="Leggi con la fotocamera" title="Leggi con la fotocamera"' + (v.c ? '' : ' disabled') + '>' +
                '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h4l2-3h6l2 3h4v12H3z"/><circle cx="12" cy="13" r="3.5"/></svg></button></span>' +
                '</div>';
        });
        h += '</section>';
    });
    h += '<div class="mag-azioni"><button type="button" class="mag-btn mag-btn-pronta" data-mag-azione="carica-bolla">' +
        '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/></svg> Caricata</button></div>' +
        '<p class="mag-nota mag-nota-dx">Le macchine entrano in magazzino; quelle per i clienti compaiono in &quot;Da preparare&quot;.</p>';
    return h;
}

async function magCaricaBolla() {
    const b = magBolle.find(x => x.id === magBollaSel);
    if (!b || magOccupato) return;
    const righe = [];
    const lette = [];
    let manca = 0, senza = 0;
    (b.righe || []).forEach((r, ri) => {
        righe.push({ riga_id: r.riga_id, macchine: magPostiRiga(r).map((p, k) => {
            const v = magBollaVal[b.id + ':' + ri + ':' + k] || { m: '', c: true };
            const m = String(v.m || '').trim().toUpperCase();
            if (!v.c) manca++;
            else if (!m) senza++;
            else lette.push(m);
            return { pezzo_id: p.pezzo_id, matricola: v.c ? m : '', presente: !!v.c };
        }) });
    });
    const doppia = lette.find((m, i) => lette.indexOf(m) !== i);
    if (doppia) { await showCustomAlert('Hai letto due volte la matricola <strong>' + magEsc(doppia) + '</strong>.', 'Matricola doppia', '&#9888;&#65039;'); return; }
    const msg = 'Confermi il carico della ' + magBollaTitolo(b) + '?' +
        (senza ? '\n\n' + senza + ' macchine senza matricola (si possono aggiungere dopo).' : '') +
        (manca ? '\n\n' + manca + ' macchine NON ci sono: l\'ufficio viene avvisato.' : '');
    if (!window.confirm(msg)) return;
    magOccupato = true;
    const { data, error } = await supabaseClient.rpc('mag_carica_bolla', { p_bolla: b.id, p_righe: righe });
    magOccupato = false;
    if (error) {
        await showCustomAlert('Bolla non caricata:<br>' + magEsc(error.message), 'Errore', '&#10060;');
        return;
    }
    Object.keys(magBollaVal).forEach(k => { if (k.indexOf(b.id + ':') === 0) delete magBollaVal[k]; });
    magBollaSel = null;
    await magCarica();
    magDisegna();
    magToast('Caricate ' + (data && data.caricate || 0) + ' macchine' + (data && data.mancanti ? ' - ' + data.mancanti + ' non arrivate: ufficio avvisato' : ''));
}

// ---------- Azioni ----------
async function magAzione(id, azione, valore) {
    if (magOccupato) return false;
    magOccupato = true;
    try {
        const { error } = await supabaseClient.rpc('mag_azione', { p_pezzo: id, p_azione: azione, p_valore: valore === undefined ? null : valore });
        if (error) {
            await showCustomAlert(magEsc(error.message || 'Errore'), 'Non salvato', '&#10060;');
            return false;
        }
        await magCarica();
        return true;
    } finally {
        magOccupato = false;
    }
}

// Numero WhatsApp: solo cifre, prefisso 39 per i numeri italiani; con piu' numeri prende il primo cellulare
function magNumeroWhatsapp(tel) {
    const numeri = String(tel || '').split(/\s+-\s+|\s*\/\s*|\s*;\s*|\s*,\s*/).map(t => t.replace(/[^\d+]/g, '')).filter(Boolean);
    const pulito = n => {
        let c = n.replace(/^\+/, '').replace(/^00/, '');
        if (/^3\d{8,9}$/.test(c) || /^0\d{5,10}$/.test(c)) c = '39' + c;
        return c.length >= 10 ? c : '';
    };
    const tutti = numeri.map(pulito).filter(Boolean);
    return tutti.find(n => /^393/.test(n)) || tutti[0] || '';
}

function magTitolo(nome) {
    return String(nome || '').toLowerCase().replace(/(^|[\s'-])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase());
}

// Testo del messaggio (deciso il 7/12/2026), con tutte le macchine PRONTE dello stesso ordine
function magTestoWhatsapp(x) {
    const stesse = magDati.filter(y => y.ordine_id === x.ordine_id && y.stato === 'IN_CASA' && y.pronta_at && !magInstallazione(y));
    const macchine = (stesse.length ? stesse : [x]).map(magNome).filter((v, i, a) => a.indexOf(v) === i).join(', ');
    return 'Buongiorno ' + magTitolo(x.cliente) + ',\n' +
        'la informiamo che il suo ordine N. ' + magOrdine(x) + ' (' + macchine + ') è pronto per il ritiro.\n' +
        'Può passare in negozio ' + MAG_WHATSAPP_ORARI + '.\n' +
        'Grazie, ' + MAG_FIRMA;
}

// Apre WhatsApp col testo pronto e segna "avvisato" su tutte le macchine pronte dell'ordine
async function magAvvisaWhatsapp(id) {
    if (!magCaricato) await magCarica();
    const x = magDati.find(y => y.id === id);
    if (!x) return;
    const numero = magNumeroWhatsapp(x.ordine_telefono);
    if (!numero) {
        await showCustomAlert('Nell&#39;ordine non c&#39;&egrave; un numero di telefono valido per WhatsApp.<br>Chiedi all&#39;ufficio di correggerlo.', 'WhatsApp', '&#9888;&#65039;');
        return;
    }
    const url = 'https://wa.me/' + numero + '?text=' + encodeURIComponent(magTestoWhatsapp(x));
    window.open(url, '_blank');
    if (!window.confirm('Hai mandato il messaggio su WhatsApp?\n\nPremi OK per segnare il cliente come avvisato.')) return;
    const stesse = magDati.filter(y => y.ordine_id === x.ordine_id && y.stato === 'IN_CASA' && y.pronta_at && !magInstallazione(y));
    for (const y of (stesse.length ? stesse : [x])) {
        await magAzione(y.id, 'AVVISATO');
    }
    magDisegna();
    if (currentUserRole !== 'magazziniere') magContaAvvisi();
}

async function magGestisciAzione(azione) {
    const x = magDati.find(y => y.id === magSelId);
    if (azione === 'ricarica') { await magCarica(); magDisegna(); return; }
    if (azione === 'scan-cerca') { magApriScanner('CERCA'); return; }
    if (azione === 'chiudi') { magSelId = null; magDisegna(); return; }
    if (azione === 'chiudi-bolla') { magBollaSel = null; magDisegna(); return; }
    if (azione === 'carica-bolla') { await magCaricaBolla(); return; }
    if (!x) return;
    if (azione === 'scan-matricola') { magApriScanner('MATRICOLA'); return; }
    if (azione === 'salva-matricola') {
        const v = (document.getElementById('mag-matricola').value || '').trim();
        if (!v) { await showCustomAlert('Scrivi la matricola.', 'Matricola', '&#9888;&#65039;'); return; }
        if (await magAzione(x.id, 'MATRICOLA', v)) { magDisegna(); magToast('Matricola salvata'); }
        return;
    }
    if (azione === 'salva-posto') {
        const v = (document.getElementById('mag-posto').value || '').trim();
        if (await magAzione(x.id, 'POSTO', v)) { magDisegna(); magToast(v ? 'Posto salvato' : 'Posto tolto'); }
        return;
    }
    if (azione === 'pronta') {
        if (!x.matricola && !window.confirm('Questa macchina non ha ancora la matricola.\n\nSegnarla PRONTA lo stesso?')) return;
        if (await magAzione(x.id, 'PRONTA')) { magDisegna(); magToast('PRONTA: l\'ufficio e\' avvisato'); }
        return;
    }
    if (azione === 'non-pronta') {
        if (!window.confirm('Togliere PRONTA da questa macchina?')) return;
        if (await magAzione(x.id, 'NON_PRONTA')) magDisegna();
        return;
    }
    if (azione === 'whatsapp') { await magAvvisaWhatsapp(x.id); return; }
    if (azione === 'apri-problema') {
        document.getElementById('mag-problema-form').classList.remove('hidden');
        document.getElementById('mag-problema-testo').focus();
        return;
    }
    if (azione === 'annulla-problema') { document.getElementById('mag-problema-form').classList.add('hidden'); return; }
    if (azione === 'salva-problema') {
        const v = (document.getElementById('mag-problema-testo').value || '').trim();
        if (!v) { await showCustomAlert('Scrivi cosa manca o qual &egrave; il problema.', 'Problema', '&#9888;&#65039;'); return; }
        if (await magAzione(x.id, 'PROBLEMA', v)) { magDisegna(); magToast('Segnalato all\'ufficio'); }
        return;
    }
    if (azione === 'risolto') {
        if (!window.confirm('Il problema e\' risolto?')) return;
        if (await magAzione(x.id, 'RISOLTO')) magDisegna();
    }
}

function magToast(testo) {
    let t = document.getElementById('mag-toast');
    if (!t) {
        t = document.createElement('div');
        t.id = 'mag-toast';
        t.className = 'mag-toast';
        t.setAttribute('role', 'status');
        document.body.appendChild(t);
    }
    t.textContent = testo;
    t.hidden = false;
    t.classList.add('mag-toast-on');
    clearTimeout(t._timer);
    clearTimeout(t._via);
    // v9.6.3: dopo la dissolvenza la scritta si TOGLIE del tutto (su iPad a volte restava sopra la pagina)
    t._timer = setTimeout(() => {
        t.classList.remove('mag-toast-on');
        t._via = setTimeout(() => { if (!t.classList.contains('mag-toast-on')) t.remove(); }, 400);
    }, 2500);
}

// ---------- Fotocamera (codici a barre delle matricole) ----------
function magApriScanner(per) {
    if (typeof Html5Qrcode === 'undefined') {
        showCustomAlert('La fotocamera non &egrave; disponibile su questo dispositivo. Usa il lettore o scrivi a mano.', 'Scanner', '&#9888;&#65039;');
        return;
    }
    magScanPer = per;
    document.getElementById('mag-scan-titolo').textContent = (per === 'MATRICOLA' || per === 'BOLLA') ? 'Leggi la matricola' : 'Cerca con il codice a barre';
    document.getElementById('mag-scan-modal').classList.remove('hidden');
    magScanner = new Html5Qrcode('mag-reader');
    magScanner.start({ facingMode: 'environment' }, { fps: 15, qrbox: { width: 280, height: 140 } }, magScanTrovato, () => {})
        .catch(err => {
            console.error('Scanner magazziniere:', err);
            magChiudiScanner();
            showCustomAlert('Impossibile avviare la fotocamera.<br>Controlla i permessi.', 'Errore', '&#10060;');
        });
}

function magChiudiScanner() {
    const m = document.getElementById('mag-scan-modal');
    if (m) m.classList.add('hidden');
    if (magScanner) {
        const s = magScanner;
        magScanner = null;
        s.stop().catch(() => {}).then(() => { try { s.clear(); } catch (e) { /* niente */ } });
    }
}

function magScanTrovato(testo) {
    const v = String(testo || '').trim().toUpperCase();
    const per = magScanPer;
    magChiudiScanner();
    if (typeof playSuccessSound === 'function') { try { playSuccessSound(); } catch (e) { /* niente */ } }
    if (per === 'BOLLA' && magScanCampo) {
        const v0 = magBollaVal[magScanCampo] || { m: '', c: true };
        magBollaVal[magScanCampo] = { m: v, c: v0.c };
        const campo = document.querySelector('[data-mag-bm="' + magScanCampo + '"]');
        if (campo) campo.value = v;
        magToast('Letta: ' + v);
        return;
    }
    if (per === 'MATRICOLA') {
        const campo = document.getElementById('mag-matricola');
        if (campo) { campo.value = v; campo.focus(); }
        magToast('Letta: premi Salva');
        return;
    }
    magCercaCodice(v);
}

// Codice letto (fotocamera o lettore + Invio nella ricerca): apre la macchina con quella matricola
function magCercaCodice(v) {
    const trovata = magDati.find(x => String(x.matricola || '').toUpperCase() === v);
    if (trovata) {
        magFiltro = '';
        magSelId = trovata.id;
        magDisegna();
        return;
    }
    magFiltro = v;
    magDisegna();
    magToast('Matricola non trovata tra le macchine da lavorare');
}

// ---------- Eventi ----------
document.addEventListener('DOMContentLoaded', () => {
    const app = document.getElementById('mag-app');
    if (!app) return;
    app.addEventListener('click', e => {
        const vista = e.target.closest('[data-mag-vista]');
        if (vista) { magVista = vista.dataset.magVista; magDisegna(); return; }
        const bolla = e.target.closest('[data-mag-bolla]');
        if (bolla) { magBollaSel = Number(bolla.dataset.magBolla); magDisegna(); const s0 = document.getElementById('mag-scheda'); if (s0 && window.innerWidth >= 900) s0.scrollTop = 0; return; }
        const bs = e.target.closest('[data-mag-bm-scan]');
        if (bs) { magScanCampo = bs.dataset.magBmScan; magApriScanner('BOLLA'); return; }
        const voce = e.target.closest('[data-mag-id]');
        if (voce) {
            magSelId = Number(voce.dataset.magId);
            magDisegna();
            const s = document.getElementById('mag-scheda');
            if (s && window.innerWidth >= 900) s.scrollTop = 0;
            return;
        }
        const b = e.target.closest('[data-mag-azione]');
        if (b) magGestisciAzione(b.dataset.magAzione);
    });
    app.addEventListener('change', e => {
        const ce = e.target.closest('[data-mag-bm-ce]');
        if (!ce) return;
        const k = ce.dataset.magBmCe;
        const v0 = magBollaVal[k] || { m: '', c: true };
        magBollaVal[k] = { m: v0.m, c: ce.checked };
        magDisegna();
    });
    app.addEventListener('input', e => {
        if (e.target.matches('[data-mag-bm]')) {
            const k = e.target.dataset.magBm;
            const v0 = magBollaVal[k] || { m: '', c: true };
            magBollaVal[k] = { m: e.target.value, c: v0.c };
            return;
        }
        if (e.target.id !== 'mag-cerca') return;
        magFiltro = e.target.value;
        clearTimeout(app._cerca);
        app._cerca = setTimeout(() => {
            const pos = e.target.selectionStart;
            magDisegna();
            const c = document.getElementById('mag-cerca');
            if (c) { c.focus(); try { c.setSelectionRange(pos, pos); } catch (err) { /* niente */ } }
        }, 250);
    });
    app.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        if (e.target.matches('[data-mag-bm]')) {   // lettore: Invio passa alla matricola successiva
            e.preventDefault();
            const tutti = Array.from(app.querySelectorAll('[data-mag-bm]:not([disabled])'));
            const i = tutti.indexOf(e.target);
            if (tutti[i + 1]) tutti[i + 1].focus(); else e.target.blur();
            return;
        }
        if (e.target.id === 'mag-cerca') { e.preventDefault(); clearTimeout(app._cerca); magCercaCodice(String(e.target.value || '').trim().toUpperCase()); }
        else if (e.target.id === 'mag-matricola') { e.preventDefault(); magGestisciAzione('salva-matricola'); }
        else if (e.target.id === 'mag-posto') { e.preventDefault(); magGestisciAzione('salva-posto'); }
    });
    const chiudi = document.getElementById('mag-scan-chiudi');
    if (chiudi) chiudi.addEventListener('click', magChiudiScanner);
    document.addEventListener('visibilitychange', async () => {
        if (document.visibilityState === 'visible' && typeof currentSection !== 'undefined' && currentSection === 'magazziniere' && !magOccupato) {
            await magCarica();
            magDisegna();
        }
    });
});

// ---------- Avvisi per l'ufficio (Scrivania > Da fare) ----------
// Restituisce i conteggi senza disegnare nulla: pronte da avvisare, da richiamare, problemi aperti.
async function magAvvisiUfficio() {
    if (!magPuoVedere() || currentUserRole === 'magazziniere') return null;
    const ok = await magCarica();
    if (!ok) return null;
    const g = magGruppi(magDati);
    return {
        daAvvisare: g.pronte.filter(x => !x.avvisato_at && !magInstallazione(x)),
        daRichiamare: g.pronte.filter(x => x.avvisato_at && !magInstallazione(x) && magGiorniDa(x.avvisato_at) >= MAG_GIORNI_RICHIAMO),
        installazione: g.pronte.filter(x => magInstallazione(x) && !x.avvisato_at),
        problemi: magDati.filter(x => x.problema && x.stato === 'IN_CASA')
    };
}

// Conta gli avvisi e ridisegna la Scrivania (la Scrivania legge window.magAvvisiConteggio)
async function magContaAvvisi() {
    try {
        window.magAvvisiConteggio = await magAvvisiUfficio();
    } catch (e) {
        window.magAvvisiConteggio = null;
    }
    // v9.5.0: bolle da controllare (macchine-bolle.js)
    if (typeof window.bolContaScrivania === 'function') { await window.bolContaScrivania(); return; }
    if (typeof window.agdScrivaniaAggiorna === 'function') window.agdScrivaniaAggiorna();
}

// Dall'ufficio (Assistenza): installazione fissata col cliente -> la voce esce dalla Scrivania
async function magSegnaInstallazione(id) {
    if (!window.confirm('Installazione fissata con il cliente?\n\nLa voce esce dalla Scrivania.')) return;
    if (await magAzione(id, 'AVVISATO')) magContaAvvisi();
}

// Dall'ufficio: apre l'app magazziniere sulla macchina indicata
function magApriMacchina(id) {
    magSelId = id;
    if (typeof openSection === 'function') openSection('magazziniere');
}

window.openMagazziniere = openMagazziniere;
window.magPuoVedere = magPuoVedere;
window.magAvvisiUfficio = magAvvisiUfficio;
window.magAvvisaWhatsapp = magAvvisaWhatsapp;
window.magApriMacchina = magApriMacchina;
window.magContaAvvisi = magContaAvvisi;
window.magSegnaInstallazione = magSegnaInstallazione;
window.magChiudiScanner = magChiudiScanner;
