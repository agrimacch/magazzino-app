// ============================================================
// ORDINI RICAMBI - FASE 2: IL LIBRO DEGLI ORDINI AI FORNITORI (dic 2026)
// ------------------------------------------------------------
// Come il libro degli ordini delle macchine, ma separato e per righe:
// - Divisori = FORNITORI. Dentro ogni fornitore: la pagina ORDINI NORMALE e i PROGRAMMI
//   (come i prestagionali: es. PROGRAMMA 2027, con le consegne di dicembre, gennaio...).
// - "Da ordinare": righe aggiunte a mano (Aggiungi articolo). Si spuntano e
//   "Segna come ordinate": data + iniziali (+ programma, consegna, note) = un ORDINE FATTO.
// - Ogni riga ha una DESTINAZIONE: Consumabili e Ricambi (MAGAZZINO) o SCORTE.
//   All'arrivo (fase 3) si carica li'.
// - "Gia' in ordine": se lo stesso codice e' in un ordine non ancora arrivato si vede subito.
// Tabelle: ricambi_of_sezioni, ricambi_of_ordini, ricambi_of_righe
// (script supabase/ordini-ricambi-2-ordini.sql). Usa ordini-ricambi-functions.js.
// Fase 5 (in fondo): PROGRAMMA ANNUALE DA EXCEL (un ordine per mese di consegna).
// Fase 3 (in fondo): ARRIVO MERCE con carico automatico in Consumabili e Ricambi o Scorte.
// Fase 4 (in fondo): proposte sotto soglia da confermare (ricambi_of_righe.proposta).
// Fase 2b (in fondo): PDF ed Excel dell'ordine con le colonne del fornitore (ricambi_of_fornitori,
// script supabase/ordini-ricambi-3-fornitori.sql).
// ============================================================

const OR_NORMALE = 'NORMALE';
let orLibroPronto = false;      // tabelle presenti su Supabase
let orLibroCaricato = false;
let orSezioni = [];
let orOrdini = [];
let orRighe = [];
let orSel = {};                 // id riga da ordinare spuntata -> true
let orOfInModifica = null;      // ordine aperto nella finestra (null = segna come ordinate)
let orSezInModifica = null;     // programma aperto nella finestra (null = nuovo)
let orAddScelta = null;         // articolo scelto nella finestra Aggiungi articolo
let orFornitoreScelto = null;   // scelto da "Vai al fornitore..." (vuoto: si vede finche' non si ricarica)

function orSessione(nome, valore) {
    if (valore === undefined) return sessionStorage.getItem(nome);
    if (valore === null) sessionStorage.removeItem(nome);
    else sessionStorage.setItem(nome, valore);
}

function orUtente() { return (typeof currentUser !== 'undefined' && currentUser) ? currentUser.email : null; }

function orInizialiUtente() {
    if (typeof macIniziali === 'function') { try { return macIniziali() || ''; } catch (e) { /* niente */ } }
    const e = orUtente();
    return e ? String(e).split('@')[0].slice(0, 3).toUpperCase() : '';
}

function orOggiISO() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function orDataCorta(iso) {
    if (!iso) return '';
    const p = String(iso).slice(0, 10).split('-');
    return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0].slice(2) : String(iso);
}

function orEuro(n) {
    if (n === null || n === undefined || n === '' || isNaN(Number(n))) return '';
    return Number(n).toFixed(2).replace('.', ',') + ' &euro;';
}

// ------------------------------------------------------------
// TABS della sezione (Libro ordini / Excel per fornitore)
// ------------------------------------------------------------
function orTab(nome) {
    if (nome !== 'excel') nome = 'libro';
    orSessione('orTab', nome);
    document.querySelectorAll('#section-ordini-ricambi [data-or-tab]').forEach(b => b.classList.toggle('active', b.dataset.orTab === nome));
    const libro = document.getElementById('or-tab-libro');
    const excel = document.getElementById('or-tab-excel');
    if (libro) libro.classList.toggle('active', nome === 'libro');
    if (excel) excel.classList.toggle('active', nome === 'excel');
    if (nome === 'libro') orLibroCarica();
}

// ------------------------------------------------------------
// CARICAMENTO
// ------------------------------------------------------------
async function orLibroCarica() {
    if (typeof supabaseClient === 'undefined') return;
    try {
        const [s, o, r] = await Promise.all([
            supabaseClient.from('ricambi_of_sezioni').select('*').order('nome'),
            supabaseClient.from('ricambi_of_ordini').select('*').order('data'),
            supabaseClient.from('ricambi_of_righe').select('*').order('id')
        ]);
        const errore = s.error || o.error || r.error;
        if (errore) throw errore;
        orSezioni = s.data || [];
        orOrdini = o.data || [];
        orRighe = r.data || [];
        orLibroPronto = true;
    } catch (e) {
        console.warn('Libro ordini ricambi non disponibile:', e && e.message);
        orLibroPronto = false;
        orSezioni = []; orOrdini = []; orRighe = [];
    }
    if (orLibroPronto) await orCaricaFornConf();
    orLibroCaricato = true;
    orLibroRender();
}

// ------------------------------------------------------------
// DATI DI COMODO
// ------------------------------------------------------------
function orDaOrdinare(fornitore, sezioneId) {
    return orRighe.filter(r => !r.ordine_id && !r.proposta && r.fornitore === fornitore &&
        (sezioneId === undefined || (r.sezione_id || null) === (sezioneId || null)));
}

function orRigheOrdine(of) { return orRighe.filter(r => r.ordine_id === of.id); }
function orRigaArrivata(r) { return (r.arrivati || 0) >= (r.quantita || 0); }
function orOrdineArrivato(of) { const rr = orRigheOrdine(of); return rr.length > 0 && rr.every(orRigaArrivata); }
function orSezione(id) { return orSezioni.find(s => String(s.id) === String(id)) || null; }
function orSezioniFornitore(f) {
    return orSezioni.filter(s => s.fornitore === f).sort((a, b) => (a.chiusa - b.chiusa) || a.nome.localeCompare(b.nome, 'it'));
}

// Articolo in Consumabili e Ricambi / nelle Scorte di una riga (per id, se no per codice)
function orArticoloDi(r) {
    const lista = orArticoli();
    return (r.articolo_id && lista.find(a => a.id === r.articolo_id)) || lista.find(a => orCodice(a.codice_articolo) === orCodice(r.codice)) || null;
}
function orScortaDi(r) {
    const lista = orScorte();
    return (r.scorta_id && lista.find(a => a.id === r.scorta_id)) || lista.find(a => orCodice(a.codice_articolo) === orCodice(r.codice)) || null;
}

// Gia' in ordine: stesso codice in ordini non ancora arrivati
function orGiaInOrdine(codice) {
    const c = orCodice(codice);
    if (!c) return [];
    return orRighe.filter(r => r.ordine_id && orCodice(r.codice) === c && !orRigaArrivata(r)).map(r => {
        const of = orOrdini.find(o => o.id === r.ordine_id);
        return { riga: r, of: of, mancano: (r.quantita || 0) - (r.arrivati || 0) };
    });
}

// Pagine (fornitori) del libro: quelli con righe, ordini o programmi + quello aperto
function orPagine() {
    const conta = {};
    const tutti = new Set();
    const proposte = {};
    orRighe.forEach(r => {
        tutti.add(r.fornitore);
        if (r.ordine_id) return;
        if (r.proposta) proposte[r.fornitore] = (proposte[r.fornitore] || 0) + 1;
        else conta[r.fornitore] = (conta[r.fornitore] || 0) + 1;
    });
    orOrdini.forEach(o => tutti.add(o.fornitore));
    orSezioni.forEach(s => tutti.add(s.fornitore));
    // il fornitore scelto da "Vai al fornitore..." si vede anche se e' ancora vuoto,
    // ma solo finche' non si ricarica: un fornitore senza righe, ordini e programmi sparisce
    if (orFornitoreScelto) tutti.add(orFornitoreScelto);
    return { lista: Array.from(tutti).filter(Boolean).sort((a, b) => a.localeCompare(b, 'it')), conta: conta, proposte: proposte };
}

// Quantita' proposta: il riordino, arrotondato alla confezione
function orQuantitaProposta(art, dest) {
    if (!art) return 1;
    const riordino = Number(art.riordino) || 0;
    const conf = Number(art.confezione) || 0;
    let q = riordino || conf || 1;
    if (conf > 1) q = Math.ceil(q / conf) * conf;
    return q;
}

function orArrotondaConfezione(q, conf) {
    conf = Number(conf) || 0;
    if (conf > 1 && q % conf) return Math.ceil(q / conf) * conf;
    return q;
}

// Chiave di ordinamento della consegna (riusa quella degli ordini macchine se c'e')
function orConsegnaChiave(t) {
    if (typeof omConsegnaChiave === 'function') { try { return omConsegnaChiave(t); } catch (e) { /* niente */ } }
    return null;
}

// ------------------------------------------------------------
// DISEGNO DEL LIBRO
// ------------------------------------------------------------
function orLibroRender() {
    const pagina = document.getElementById('or-pagina');
    const divisori = document.getElementById('or-divisori');
    if (!pagina || !divisori || !orLibroCaricato) return;
    const avviso = document.getElementById('or-avviso-sql');
    if (avviso) avviso.classList.toggle('hidden', orLibroPronto);

    // Vai a fornitore: tutti i fornitori degli articoli + quelli del libro
    const pag = orPagine();
    const vai = document.getElementById('or-vai-fornitore');
    if (vai) {
        const tutti = Array.from(new Set(orFornitori().concat(pag.lista))).sort((a, b) => a.localeCompare(b, 'it'));
        vai.innerHTML = '<option value="">Vai al fornitore...</option>' + tutti.map(f => '<option value="' + orEsc(f) + '">' + orEsc(f) + '</option>').join('');
    }

    let fornitore = orSessione('orFornitore');
    if (!fornitore || pag.lista.indexOf(fornitore) === -1) {
        fornitore = pag.lista.find(f => pag.proposte[f]) || pag.lista.find(f => pag.conta[f]) || pag.lista[0] || '';
        if (fornitore) orSessione('orFornitore', fornitore);
    }

    const riep = document.getElementById('or-riepilogo');
    if (riep) {
        const daFare = pag.lista.filter(f => pag.conta[f]);
        const daConf = pag.lista.filter(f => pag.proposte[f]);
        const bottone = (f, n) => '<button type="button" class="om-riep-marchio" data-or-fornitore="' + orEsc(f) + '">' + orEsc(f) + ' <span>' + n + '</span></button>';
        riep.innerHTML = (daConf.length ? '<div class="or-riep-proposte">&#9888;&#65039; Proposte sotto soglia da confermare: ' + daConf.map(f => bottone(f, pag.proposte[f])).join(' ') + '</div>' : '') +
            (daFare.length ? '&#128276; Da ordinare: ' + daFare.map(f => bottone(f, pag.conta[f])).join(' ') : (daConf.length ? '' : '&#9989; Niente da ordinare.')) +
            (typeof currentUserRole !== 'undefined' && currentUserRole === 'admin' && orLibroPronto
                ? ' <button type="button" class="mac-link or-prova-tg" data-or-azione="prova-telegram" title="Manda un messaggio di prova al gruppo Telegram dei ricambi">&#128172; Prova Telegram ricambi</button>' : '');
    }

    const colori = typeof macColoriDivisori === 'function' ? macColoriDivisori(pag.lista) : {};
    divisori.innerHTML = pag.lista.map(f =>
        '<button type="button" class="mac-divisorio' + (f === fornitore ? ' active' : '') + '" data-or-fornitore="' + orEsc(f) + '"' +
            (colori[f] ? ' style="' + colori[f] + '"' : '') + '>' +
            '<span>' + orEsc(f) + '</span>' + ((pag.conta[f] || 0) + (pag.proposte[f] || 0) ? '<span class="om-badge">' + ((pag.conta[f] || 0) + (pag.proposte[f] || 0)) + '</span>' : '') + '</button>'
    ).join('');

    if (!fornitore) {
        pagina.innerHTML = '<p class="mac-q-vuoto">Il libro &egrave; vuoto.<br>Scegli un fornitore da <strong>Vai al fornitore...</strong> qui sopra e aggiungi gli articoli da ordinare.' +
            '<br><small>Nell\'elenco ci sono i fornitori scritti negli articoli (campo Fornitore o Excel per fornitore).</small></p>';
        return;
    }
    pagina.innerHTML = orHtmlFornitore(fornitore);
}

function orHtmlFornitore(fornitore) {
    const sezioni = orSezioniFornitore(fornitore);
    let sezione = orSessione('orSezione') || OR_NORMALE;
    const sezScelta = sezione !== OR_NORMALE ? sezioni.find(s => String(s.id) === String(sezione)) : null;
    if (sezione !== OR_NORMALE && !sezScelta) { sezione = OR_NORMALE; orSessione('orSezione', OR_NORMALE); }
    const sezId = sezScelta ? sezScelta.id : null;

    let html = '<div class="om-testa"><h3 class="mac-evidenziatore">&#127970; ' + orEsc(fornitore) + '</h3>' +
        (orLibroPronto ? '<div class="om-forn-marchi">' +
            (orOrdini.some(o => o.fornitore === fornitore && !orOrdineArrivato(o) && orRigheOrdine(o).length)
                ? '<button type="button" class="btn-primary mac-btn-piccolo" data-or-azione="arrivo">&#128230; Arrivo merce</button> ' : '') +
            '<button type="button" class="mac-link" data-or-azione="colonne" title="Colonne dell\'Excel dell\'ordine come le vuole questo fornitore">&#9881;&#65039; Colonne Excel</button></div>' : '') +
        '</div>';
    html += '<div class="om-pagine">' +
        '<button type="button" class="om-pagina-btn' + (sezione === OR_NORMALE ? ' active' : '') + '" data-or-sezione="' + OR_NORMALE + '">ORDINI NORMALE' +
            (orDaOrdinare(fornitore, null).length ? ' <span class="om-badge">' + orDaOrdinare(fornitore, null).length + '</span>' : '') + '</button>' +
        sezioni.map(s => {
            const n = orDaOrdinare(fornitore, s.id).length;
            return '<button type="button" class="om-pagina-btn' + (String(s.id) === String(sezione) ? ' active' : '') + (s.chiusa ? ' om-chiusa' : '') +
                '" data-or-sezione="' + s.id + '">' + orEsc(s.nome) + (n ? ' <span class="om-badge">' + n + '</span>' : '') + '</button>';
        }).join('') +
        (orLibroPronto ? '<button type="button" class="om-pagina-btn om-pagina-nuova" data-or-azione="nuovo-programma">&#10133; Programma</button>' : '') +
    '</div>';

    if (!sezScelta) {
        html += '<p class="mac-aiuto">Ordini senza consegna programmata. Aggiungi gli articoli in <strong>Da ordinare</strong>, spunta le righe e ' +
            '<strong>Segna come ordinate</strong>. Per un programma annuale (consegne a dicembre, gennaio...) crea un <strong>Programma</strong>.</p>';
    } else {
        html += '<div class="om-sez-testa">' +
            '<div><strong>' + orEsc(sezScelta.nome) + '</strong>' + (sezScelta.chiusa ? ' <span class="om-tag-chiusa">chiuso</span>' : '') +
                (sezScelta.note ? '<div class="om-sez-note">' + orEsc(sezScelta.note) + '</div>' : '') + '</div>' +
            '<div class="om-sez-azioni">' +
                (!sezScelta.chiusa ? '<button type="button" class="btn-back mac-btn-piccolo" data-or-azione="prg-modello" title="Excel con gli articoli del fornitore e una colonna per mese">&#128228; Modello Excel</button>' +
                    '<button type="button" class="btn-back mac-btn-piccolo" data-or-azione="prg-carica" title="Un ordine per ogni mese di consegna">&#128229; Carica Excel programma</button>' : '') +
                '<button type="button" class="btn-back mac-btn-piccolo" data-or-azione="modifica-programma">&#9997;&#65039; Programma</button></div>' +
        '</div>' +
        '<p class="mac-aiuto">Programma con consegne programmate: aggiungi gli articoli, spunta quelli di una consegna e <strong>Segna come ordinate</strong> ' +
            'scrivendo la consegna (es. CONSEGNA DICEMBRE 2026). Gli ordini sono in ordine di consegna.</p>';
    }
    html += orHtmlProposte(fornitore);
    html += orHtmlOrdiniFatti(fornitore, sezId);
    html += orHtmlDaOrdinare(fornitore, sezScelta);
    return html;
}

function orDestTag(r) {
    const scorte = r.destinazione === 'SCORTE';
    return '<button type="button" class="or-dest' + (scorte ? ' or-dest-scorte' : '') + '"' +
        (r.ordine_id ? ' disabled' : ' data-or-dest="' + r.id + '" title="Tocca per cambiare dove si carica all\'arrivo"') + '>' +
        (scorte ? 'Scorte' : 'Consumabili e Ricambi') + '</button>';
}

function orDescrizioneHtml(r) {
    return '<span class="or-cod">' + orEsc(r.codice || '') + '</span> ' +
        '<span class="or-descr">' + orEsc(r.descrizione || '') + '</span>' +
        (r.marca ? ' <span class="mac-marchio">' + orEsc(r.marca) + '</span>' : '');
}

// ---------- Ordini fatti ----------
function orHtmlOrdiniFatti(fornitore, sezioneId) {
    const mostra = document.getElementById('or-mostra-arrivati') && document.getElementById('or-mostra-arrivati').checked;
    let ordini = orOrdini.filter(o => o.fornitore === fornitore && (o.sezione_id || null) === (sezioneId || null));
    ordini.sort((a, b) => String(a.data).localeCompare(String(b.data)) || a.id - b.id);
    if (sezioneId) {
        ordini.sort((a, b) => {
            const ka = orConsegnaChiave(a.consegna), kb = orConsegnaChiave(b.consegna);
            if (ka !== kb) return ka === null ? 1 : kb === null ? -1 : ka - kb;
            return String(a.data).localeCompare(String(b.data)) || a.id - b.id;
        });
    }
    const visibili = ordini.filter(o => mostra || !orOrdineArrivato(o));
    const nascosti = ordini.length - visibili.length;
    let html = '<div class="om-fatti-titolo">Ordini fatti' + (nascosti ? ' <small>(' + nascosti + ' gi&agrave; arrivati nascosti)</small>' : '') + '</div>';
    if (!visibili.length) return html + '<p class="mac-aiuto">Nessun ordine in corso.</p>';
    visibili.forEach(of => {
        const righe = orRigheOrdine(of);
        const arrivato = orOrdineArrivato(of);
        html += '<div class="om-blocco' + (arrivato ? ' om-blocco-arrivato' : '') + '">';
        righe.forEach(r => {
            const tutto = orRigaArrivata(r);
            html += '<div class="om-riga om-riga-of">' +
                '<span class="om-riga-check">' + (tutto ? '<span class="mac-quadro om-quadro-ok">&#10003;</span>' : '<span class="mac-quadro st-ordinata"></span>') + '</span>' +
                '<span class="om-riga-testo"><strong class="om-qta">' + r.quantita + '</strong> ' + orDescrizioneHtml(r) +
                    (r.arrivati && !tutto ? ' <span class="om-arrivate">(arrivati ' + r.arrivati + ' su ' + r.quantita + ')</span>' : '') +
                    (r.prezzo !== null && r.prezzo !== undefined ? ' <span class="om-prezzo-riga">' + orEuro(r.prezzo) + ' cad.</span>' : '') +
                    ' ' + orDestTag(r) +
                    (r.note ? '<span class="om-clienti">' + orEsc(r.note) + '</span>' : '') +
                '</span></div>';
        });
        if (!righe.length) html += '<p class="mac-aiuto">Nessuna riga.</p>';
        html += '<div class="om-firma"><span class="om-firma-data">' + orDataCorta(of.data) + ' ' + orEsc(of.operatore || '') + '</span>' +
            (of.consegna ? ' <span class="om-consegna">&#128666; ' + orEsc(of.consegna) + '</span>' : '') +
            (of.note ? ' <span class="om-of-note">' + orEsc(of.note) + '</span>' : '') +
            '<span class="or-of-doc">' + (!arrivato ? '<button type="button" class="mac-link" data-or-arrivo="' + of.id + '">&#128230; Arrivo</button>' : '') +
            '<button type="button" class="mac-link" data-or-pdf="' + of.id + '">&#128196; PDF</button>' +
            '<button type="button" class="mac-link" data-or-xls="' + of.id + '">&#128202; Excel</button></span>' +
            '<button type="button" class="mac-link om-of-modifica" data-or-of="' + of.id + '">&#9997;&#65039; modifica</button></div>';
        html += '</div>';
    });
    return html;
}

// ---------- Da ordinare ----------
function orHtmlDaOrdinare(fornitore, sezione) {
    const righe = orDaOrdinare(fornitore, sezione ? sezione.id : null);
    Object.keys(orSel).forEach(id => { if (!righe.some(r => String(r.id) === id)) delete orSel[id]; });
    const nSel = Object.keys(orSel).length;
    const btnAggiungi = orLibroPronto && !(sezione && sezione.chiusa)
        ? '<button type="button" class="btn-back mac-btn-piccolo om-dao-btn" data-or-azione="aggiungi">&#10133; Aggiungi articolo</button>' : '';
    if (!righe.length) {
        return '<div class="om-blocco om-blocco-daord"><div class="om-blocco-titolo">&#9989; Niente da ordinare ' +
            (sezione ? 'in questo programma' : 'per questo fornitore') + btnAggiungi + '</div></div>';
    }
    let html = '<div class="om-blocco om-blocco-daord">' +
        '<div class="om-blocco-titolo">&#128203; Da ordinare' + btnAggiungi +
            '<label class="mac-check om-tutte"><input type="checkbox" data-or-tutte="1"' + (righe.every(r => orSel[r.id]) ? ' checked' : '') + '> tutte</label></div>';
    righe.forEach(r => {
        const sel = !!orSel[r.id];
        const a = r.destinazione === 'SCORTE' ? orScortaDi(r) : orArticoloDi(r);
        const gia = orGiaInOrdine(r.codice);
        let info = '';
        if (a) {
            info += 'giacenza ' + (a.quantita ?? 0) + (a.soglia_minima !== null && a.soglia_minima !== undefined ? ', soglia ' + a.soglia_minima : '') +
                (a.confezione > 1 ? ', confezione da ' + a.confezione : '');
        } else if (r.destinazione === 'SCORTE' && orArticoloDi(r)) {
            info += 'non ancora nelle Scorte: si crea all\'arrivo';
        } else {
            info += 'articolo non in magazzino';
        }
        html += '<div class="om-riga' + (sel ? ' om-riga-sel' : '') + '">' +
            '<label class="om-riga-check"><input type="checkbox" data-or-sel="' + r.id + '"' + (sel ? ' checked' : '') + '>' +
                '<span class="mac-quadro st-daordinare"></span></label>' +
            '<div class="om-riga-testo">' +
                '<input type="number" class="or-qta" min="1" max="99999" inputmode="numeric" value="' + r.quantita + '" data-or-qta="' + r.id + '" aria-label="Quantit&agrave;"> ' +
                orDescrizioneHtml(r) + ' ' + orDestTag(r) +
                (r.origine === 'SOTTOSOGLIA' ? ' <span class="or-tag-soglia">sotto soglia</span>' : '') +
                '<div class="om-clienti">' + info +
                    (r.note ? ' &middot; ' + orEsc(r.note) : '') +
                    ' <button type="button" class="mac-link" data-or-togli="' + r.id + '">togli</button></div>' +
                (gia.length ? '<div class="or-gia">&#9888;&#65039; Gi&agrave; in ordine: ' + gia.map(g =>
                    '<strong>' + g.mancano + '</strong>' + (g.of ? ' (ordine del ' + orDataCorta(g.of.data) + (g.of.consegna ? ', ' + orEsc(g.of.consegna) : '') + ')' : '')).join('; ') + '</div>' : '') +
            '</div>' +
        '</div>';
    });
    // sposta in un'altra pagina del fornitore
    const qui = sezione ? sezione.id : null;
    const pagine = [{ id: null, nome: 'ORDINI NORMALE' }].concat(orSezioniFornitore(fornitore).filter(s => !s.chiusa).map(s => ({ id: s.id, nome: s.nome })))
        .filter(p => p.id !== qui);
    html += '<div class="om-blocco-piede">' +
        '<button type="button" class="btn-primary" data-or-azione="segna"' + (nSel && orLibroPronto ? '' : ' disabled') + '>&#9745;&#65039; Segna come ordinate' +
            (nSel ? ' (' + nSel + ')' : '') + '</button>' +
        '<small>Spunta le righe che ordini adesso. Le quantit&agrave; si possono correggere qui sopra.</small>' +
    '</div>';
    if (pagine.length) {
        html += '<div class="om-dao-sposta">' +
            '<label for="or-dao-sposta-dove">&#10145;&#65039; Sposta le spuntate' + (nSel ? ' (' + nSel + ')' : '') + ' in</label>' +
            '<select id="or-dao-sposta-dove">' + pagine.map(p => '<option value="' + (p.id || OR_NORMALE) + '">' + orEsc(p.nome) + '</option>').join('') + '</select>' +
            '<button type="button" class="btn-back mac-btn-piccolo" data-or-azione="sposta"' + (nSel ? '' : ' disabled') + '>Sposta</button>' +
        '</div>';
    }
    html += '</div>';
    return html;
}

// ------------------------------------------------------------
// CLIC E MODIFICHE NEL LIBRO
// ------------------------------------------------------------
document.addEventListener('click', function (e) {
    const sez = document.getElementById('section-ordini-ricambi');
    if (!sez || !sez.contains(e.target)) return;
    const t = e.target.closest('[data-or-fornitore],[data-or-sezione],[data-or-azione],[data-or-of],[data-or-togli],[data-or-dest],[data-or-tab],[data-or-pdf],[data-or-xls]');
    if (!t) return;
    if (t.dataset.orTab) { orTab(t.dataset.orTab); return; }
    if (t.dataset.orFornitore !== undefined) {
        orSessione('orFornitore', t.dataset.orFornitore);
        orSessione('orSezione', OR_NORMALE);
        orSel = {};
        orLibroRender();
        return;
    }
    if (t.dataset.orSezione !== undefined) { orSessione('orSezione', t.dataset.orSezione); orSel = {}; orLibroRender(); return; }
    if (t.dataset.orOf) { orApriOrdine(Number(t.dataset.orOf)); return; }
    if (t.dataset.orPdf) { orOrdinePdf(Number(t.dataset.orPdf)); return; }
    if (t.dataset.orXls) { orOrdineExcel(Number(t.dataset.orXls)); return; }
    if (t.dataset.orTogli) { orTogliRiga(Number(t.dataset.orTogli)); return; }
    if (t.dataset.orDest) { orCambiaDestinazione(Number(t.dataset.orDest)); return; }
    const az = t.dataset.orAzione;
    if (az === 'aggiungi') orApriAggiungi();
    else if (az === 'segna') orApriSegna();
    else if (az === 'sposta') orSpostaDaOrdinare();
    else if (az === 'nuovo-programma') orApriProgramma(null);
    else if (az === 'modifica-programma') orApriProgramma(orSezione(orSessione('orSezione')));
    else if (az === 'colonne') orApriColonne();
});

document.addEventListener('change', function (e) {
    const t = e.target;
    if (!t || !t.closest || !t.closest('#section-ordini-ricambi')) return;
    if (t.dataset.orSel) {
        if (t.checked) orSel[t.dataset.orSel] = true; else delete orSel[t.dataset.orSel];
        orLibroRender();
    } else if (t.dataset.orTutte) {
        const f = orSessione('orFornitore');
        const sezId = orSessione('orSezione') && orSessione('orSezione') !== OR_NORMALE ? Number(orSessione('orSezione')) : null;
        orSel = {};
        if (t.checked) orDaOrdinare(f, sezId).forEach(r => { orSel[r.id] = true; });
        orLibroRender();
    } else if (t.dataset.orQta) {
        orCambiaQuantita(Number(t.dataset.orQta), t.value);
    } else if (t.id === 'or-vai-fornitore' && t.value) {
        orFornitoreScelto = t.value;
        orSessione('orFornitore', t.value);
        orSessione('orSezione', OR_NORMALE);
        orSel = {};
        orLibroRender();
    } else if (t.id === 'or-mostra-arrivati') {
        orLibroRender();
    }
});

async function orAggiornaRiga(id, campi) {
    campi.updated_at = new Date().toISOString();
    campi.updated_by = orUtente();
    const { error } = await supabaseClient.from('ricambi_of_righe').update(campi).eq('id', id);
    if (error) { await showCustomAlert('Errore:<br>' + orEsc(error.message), 'Errore', '&#10060;'); return false; }
    const r = orRighe.find(x => x.id === id);
    if (r) Object.assign(r, campi);
    return true;
}

async function orCambiaQuantita(id, valore) {
    const r = orRighe.find(x => x.id === id);
    if (!r) return;
    let q = parseInt(valore, 10);
    if (!q || q < 1) { orLibroRender(); return; }
    const a = r.destinazione === 'SCORTE' ? orScortaDi(r) : orArticoloDi(r);
    const conf = a ? a.confezione : null;
    const arr = orArrotondaConfezione(q, conf);
    if (arr !== q) {
        if (window.confirm('Il fornitore vende a confezioni da ' + conf + '.\n\nOrdinare ' + arr + ' invece di ' + q + '?')) q = arr;
    }
    await orAggiornaRiga(id, { quantita: q });
    orLibroRender();
}

async function orCambiaDestinazione(id) {
    const r = orRighe.find(x => x.id === id);
    if (!r || r.ordine_id) return;
    const nuova = r.destinazione === 'SCORTE' ? 'MAGAZZINO' : 'SCORTE';
    const campi = { destinazione: nuova };
    const s = orScortaDi(r);
    const a = orArticoloDi(r);
    if (nuova === 'SCORTE' && s) campi.scorta_id = s.id;
    if (nuova === 'MAGAZZINO' && a) campi.articolo_id = a.id;
    await orAggiornaRiga(id, campi);
    orLibroRender();
}

async function orTogliRiga(id) {
    const r = orRighe.find(x => x.id === id);
    if (!r) return;
    if (!window.confirm('Togliere ' + (r.codice || '') + ' ' + (r.descrizione || '') + ' da Da ordinare?')) return;
    const { error } = await supabaseClient.from('ricambi_of_righe').delete().eq('id', id);
    if (error) { await showCustomAlert('Errore:<br>' + orEsc(error.message), 'Errore', '&#10060;'); return; }
    orRighe = orRighe.filter(x => x.id !== id);
    delete orSel[id];
    orLibroRender();
}

async function orSpostaDaOrdinare() {
    const ids = Object.keys(orSel).map(Number);
    if (!ids.length) return;
    const v = document.getElementById('or-dao-sposta-dove').value;
    const dest = v && v !== OR_NORMALE ? Number(v) : null;
    const { error } = await supabaseClient.from('ricambi_of_righe')
        .update({ sezione_id: dest, updated_at: new Date().toISOString(), updated_by: orUtente() }).in('id', ids);
    if (error) { await showCustomAlert('Errore:<br>' + orEsc(error.message), 'Errore', '&#10060;'); return; }
    orRighe.forEach(r => { if (ids.indexOf(r.id) >= 0) r.sezione_id = dest; });
    orSel = {};
    orSessione('orSezione', dest ? String(dest) : OR_NORMALE);
    orLibroRender();
}

// ------------------------------------------------------------
// FINESTRA: AGGIUNGI ARTICOLO DA ORDINARE
// ------------------------------------------------------------
function orApriAggiungi() {
    orAddScelta = null;
    const f = orSessione('orFornitore');
    document.getElementById('or-add-fornitore').textContent = f || '';
    document.getElementById('or-add-cerca').value = '';
    document.getElementById('or-add-risultati').innerHTML = '';
    document.getElementById('or-add-risultati').classList.add('hidden');
    document.getElementById('or-add-scelto').innerHTML = '';
    document.getElementById('or-add-libero').classList.add('hidden');
    document.getElementById('or-add-codice').value = '';
    document.getElementById('or-add-descrizione').value = '';
    document.getElementById('or-add-qta').value = '';
    document.getElementById('or-add-dest').value = 'MAGAZZINO';
    document.getElementById('or-add-note').value = '';
    document.getElementById('or-add-esito').innerHTML = '';
    document.getElementById('or-add-modal').classList.remove('hidden');
    setTimeout(() => document.getElementById('or-add-cerca').focus(), 50);
}

function orChiudiAggiungi() {
    document.getElementById('or-add-modal').classList.add('hidden');
}

// Articoli dei due magazzini raggruppati per codice, per la ricerca
function orCandidati(testo) {
    const q = orCodice(testo);
    if (q.length < 2) return [];
    const f = orSessione('orFornitore');
    const out = [];
    orRaggruppa().forEach(g => {
        const b = g.a[0] || g.s[0];
        const dove = [b.nome, g.cod, b.codice_barre, b.marca_fornitore].map(orCodice).join(' ');
        if (dove.indexOf(q) === -1) return;
        out.push({ cod: g.cod, a: g.a[0] || null, s: g.s[0] || null, b: b, esatto: g.cod === q || orCodice(b.codice_barre) === q, suo: (b.fornitore || '') === f });
    });
    out.sort((x, y) => (y.esatto - x.esatto) || (y.suo - x.suo) || String(x.b.nome).localeCompare(String(y.b.nome), 'it'));
    return out.slice(0, 30);
}

function orAddCerca() {
    const box = document.getElementById('or-add-risultati');
    const lista = orCandidati(document.getElementById('or-add-cerca').value);
    window.orAddLista = lista;
    if (!lista.length) {
        box.innerHTML = '<div class="or-add-vuoto">Nessun articolo trovato. <button type="button" class="mac-link" onclick="orAddLibero()">Scrivilo a mano</button></div>';
        box.classList.remove('hidden');
        return;
    }
    box.innerHTML = lista.map((c, i) =>
        '<button type="button" class="or-add-voce" onclick="orAddScegli(' + i + ')">' +
            '<strong>' + orEsc(c.cod) + '</strong> ' + orEsc(c.b.nome || '') +
            '<small>' + orEsc(c.b.marca_fornitore || '') + (c.b.fornitore ? ' &middot; ' + orEsc(c.b.fornitore) : ' &middot; senza fornitore') +
                (c.a ? ' &middot; C&amp;R: ' + (c.a.quantita ?? 0) : '') + (c.s ? ' &middot; Scorte: ' + (c.s.quantita ?? 0) : '') + '</small>' +
        '</button>').join('');
    box.classList.remove('hidden');
    // lettore di codici a barre: un solo risultato esatto = scelto subito
    if (lista.length === 1 && lista[0].esatto) orAddScegli(0);
}

function orAddScegli(i) {
    const c = (window.orAddLista || [])[i];
    if (!c) return;
    orAddScelta = c;
    document.getElementById('or-add-risultati').classList.add('hidden');
    document.getElementById('or-add-libero').classList.add('hidden');
    const f = orSessione('orFornitore');
    const altro = c.b.fornitore && c.b.fornitore !== f;
    document.getElementById('or-add-scelto').innerHTML = '<div class="mac-info"><strong>' + orEsc(c.cod) + '</strong> ' + orEsc(c.b.nome || '') +
        (c.b.marca_fornitore ? ' <span class="mac-marchio">' + orEsc(c.b.marca_fornitore) + '</span>' : '') +
        (altro ? '<br>&#9888;&#65039; Nell\'articolo il fornitore &egrave; <strong>' + orEsc(c.b.fornitore) + '</strong>.' : '') + '</div>';
    const dest = c.a ? 'MAGAZZINO' : 'SCORTE';
    document.getElementById('or-add-dest').value = dest;
    document.getElementById('or-add-qta').value = orQuantitaProposta(dest === 'SCORTE' ? c.s : c.a, dest);
    const gia = orGiaInOrdine(c.cod);
    const esito = document.getElementById('or-add-esito');
    esito.innerHTML = gia.length ? '<div class="or-gia">&#9888;&#65039; Gi&agrave; in ordine: ' + gia.map(g => '<strong>' + g.mancano + '</strong>' +
        (g.of ? ' (' + orEsc(g.of.fornitore) + ', ordine del ' + orDataCorta(g.of.data) + (g.of.consegna ? ', ' + orEsc(g.of.consegna) : '') + ')' : '')).join('; ') + '</div>' : '';
    document.getElementById('or-add-qta').focus();
}

function orAddLibero() {
    orAddScelta = null;
    document.getElementById('or-add-risultati').classList.add('hidden');
    document.getElementById('or-add-scelto').innerHTML = '';
    document.getElementById('or-add-libero').classList.remove('hidden');
    document.getElementById('or-add-codice').value = orCodice(document.getElementById('or-add-cerca').value);
    document.getElementById('or-add-qta').value = 1;
    document.getElementById('or-add-descrizione').focus();
}

async function orAddSalva() {
    const f = orSessione('orFornitore');
    if (!f) return;
    const esito = document.getElementById('or-add-esito');
    const q = parseInt(document.getElementById('or-add-qta').value, 10);
    if (!q || q < 1) { esito.innerHTML = '<div class="or-xls-errore">Scrivi quanti pezzi ordinare.</div>'; return; }
    const dest = document.getElementById('or-add-dest').value === 'SCORTE' ? 'SCORTE' : 'MAGAZZINO';
    let qta = q;
    if (orAddScelta) {
        const art = dest === 'SCORTE' ? (orAddScelta.s || orAddScelta.a) : (orAddScelta.a || orAddScelta.s);
        const conf = art ? art.confezione : null;
        const arr = orArrotondaConfezione(q, conf);
        if (arr !== q && window.confirm('Il fornitore vende a confezioni da ' + conf + '.\n\nOrdinare ' + arr + ' invece di ' + q + '?')) qta = arr;
    }
    let riga;
    if (orAddScelta) {
        const c = orAddScelta;
        riga = { codice: c.cod, descrizione: c.b.nome || null, marca: c.b.marca_fornitore || null,
            articolo_id: c.a ? c.a.id : null, scorta_id: c.s ? c.s.id : null };
    } else {
        const cod = orCodice(document.getElementById('or-add-codice').value);
        const descr = orCodice(document.getElementById('or-add-descrizione').value);
        if (!cod && !descr) { esito.innerHTML = '<div class="or-xls-errore">Cerca un articolo oppure scrivi codice e descrizione.</div>'; return; }
        riga = { codice: cod || null, descrizione: descr || null, marca: null, articolo_id: null, scorta_id: null };
    }
    const sezione = orSessione('orSezione');
    Object.assign(riga, {
        fornitore: f,
        sezione_id: sezione && sezione !== OR_NORMALE ? Number(sezione) : null,
        destinazione: dest,
        quantita: qta,
        note: orCodice(document.getElementById('or-add-note').value) || null,
        origine: 'MANUALE',
        created_by: orUtente(),
        updated_by: orUtente()
    });
    // stesso codice gia' da ordinare in questa pagina e destinazione: si somma
    const doppia = riga.codice && orRighe.find(r => !r.ordine_id && r.fornitore === f && (r.sezione_id || null) === riga.sezione_id &&
        orCodice(r.codice) === riga.codice && r.destinazione === dest);
    if (doppia) {
        const ok = await orAggiornaRiga(doppia.id, { quantita: (doppia.quantita || 0) + qta });
        if (!ok) return;
        esito.innerHTML = '<div class="or-ok">&#10004; ' + orEsc(riga.codice) + ' era gi&agrave; da ordinare: ora sono ' + doppia.quantita + '.</div>';
    } else {
        const { data, error } = await supabaseClient.from('ricambi_of_righe').insert([riga]).select('*').single();
        if (error) { esito.innerHTML = '<div class="or-xls-errore">Errore: ' + orEsc(error.message) + '</div>'; return; }
        orRighe.push(data || Object.assign({ id: Date.now() }, riga));
        esito.innerHTML = '<div class="or-ok">&#10004; Aggiunto: ' + qta + ' ' + orEsc(riga.codice || '') + ' ' + orEsc(riga.descrizione || '') + '. Puoi aggiungerne un altro.</div>';
    }
    // articolo senza fornitore nella scheda: gli scrivo questo fornitore (nei due posti)
    if (orAddScelta && f !== OR_SENZA_FORNITORE) {
        const c = orAddScelta;
        const senza = [];
        if (c.a && !c.a.fornitore) senza.push(['articoli', c.a]);
        if (c.s && !c.s.fornitore) senza.push(['ricambi_stock', c.s]);
        for (const x of senza) {
            const up = await supabaseClient.from(x[0]).update({ fornitore: f }).eq('id', x[1].id);
            if (!up.error) x[1].fornitore = f;
        }
        if (senza.length) esito.innerHTML += '<div class="or-ok">Nella scheda dell\'articolo ora il fornitore &egrave; <strong>' + orEsc(f) + '</strong>.</div>';
    }
    orAddScelta = null;
    document.getElementById('or-add-cerca').value = '';
    document.getElementById('or-add-scelto').innerHTML = '';
    document.getElementById('or-add-libero').classList.add('hidden');
    document.getElementById('or-add-qta').value = '';
    document.getElementById('or-add-note').value = '';
    document.getElementById('or-add-cerca').focus();
    orLibroRender();
}

// ------------------------------------------------------------
// FINESTRA: SEGNA COME ORDINATE / MODIFICA ORDINE
// ------------------------------------------------------------
function orRiempiSezioniFinestra(fornitore, scelta) {
    const sel = document.getElementById('or-of-sezione');
    sel.innerHTML = '<option value="">ORDINI NORMALE</option>' +
        orSezioniFornitore(fornitore).filter(s => !s.chiusa || String(s.id) === String(scelta)).map(s => '<option value="' + s.id + '">' + orEsc(s.nome) + '</option>').join('');
    sel.value = scelta ? String(scelta) : '';
}

function orApriSegna() {
    const f = orSessione('orFornitore');
    const righe = orRighe.filter(r => orSel[r.id]);
    if (!righe.length) return;
    orOfInModifica = null;
    document.getElementById('or-of-titolo').textContent = 'Segna come ordinate - ' + f;
    document.getElementById('or-of-data').value = orOggiISO();
    document.getElementById('or-of-operatore').value = orInizialiUtente();
    const sez = orSessione('orSezione');
    orRiempiSezioniFinestra(f, sez && sez !== OR_NORMALE ? sez : null);
    document.getElementById('or-of-consegna').value = '';
    document.getElementById('or-of-note').value = '';
    document.getElementById('or-of-righe').innerHTML = righe.map(r => '<div class="or-of-riga"><strong>' + r.quantita + '</strong> ' + orDescrizioneHtml(r) +
        ' <small>&rarr; ' + (r.destinazione === 'SCORTE' ? 'Scorte' : 'Consumabili e Ricambi') + '</small></div>').join('');
    document.getElementById('or-of-elimina').classList.add('hidden');
    document.getElementById('or-of-modal').classList.remove('hidden');
}

function orApriOrdine(id) {
    const of = orOrdini.find(o => o.id === id);
    if (!of) return;
    orOfInModifica = of;
    document.getElementById('or-of-titolo').textContent = 'Ordine del ' + orDataCorta(of.data) + ' - ' + of.fornitore;
    document.getElementById('or-of-data').value = String(of.data).slice(0, 10);
    document.getElementById('or-of-operatore').value = of.operatore || '';
    orRiempiSezioniFinestra(of.fornitore, of.sezione_id);
    document.getElementById('or-of-consegna').value = of.consegna || '';
    document.getElementById('or-of-note').value = of.note || '';
    // dic 2026: quantita' modificabili qui (non sotto gli arrivati); "togli" rimette la riga in Da ordinare
    document.getElementById('or-of-righe').innerHTML = orRigheOrdine(of).map(r => {
        const tutto = orRigaArrivata(r);
        return '<div class="or-of-riga or-of-riga-mod">' +
            (tutto ? '<strong class="or-of-qta-fissa">' + r.quantita + '</strong>'
                : '<input type="number" class="or-qta" min="' + Math.max(1, r.arrivati || 0) + '" max="99999" inputmode="numeric" value="' + r.quantita +
                  '" data-of-qta="' + r.id + '" aria-label="Quantit&agrave;">') +
            '<span class="or-of-riga-testo">' + orDescrizioneHtml(r) +
                ' <small>&rarr; ' + (r.destinazione === 'SCORTE' ? 'Scorte' : 'Consumabili e Ricambi') +
                (r.arrivati ? ' &middot; arrivati ' + r.arrivati : '') + '</small></span>' +
            (!r.arrivati ? '<label class="or-of-togli" title="Toglie la riga dall\'ordine e la rimette in Da ordinare"><input type="checkbox" data-of-togli="' + r.id + '"> togli</label>' : '') +
        '</div>';
    }).join('') || '<p class="mac-aiuto">Nessuna riga.</p>';
    document.getElementById('or-of-elimina').classList.toggle('hidden', orRigheOrdine(of).some(r => r.arrivati > 0));
    document.getElementById('or-of-modal').classList.remove('hidden');
}

function orChiudiOrdine() {
    document.getElementById('or-of-modal').classList.add('hidden');
    orOfInModifica = null;
}

async function orSalvaOrdine() {
    const data = document.getElementById('or-of-data').value;
    const operatore = orCodice(document.getElementById('or-of-operatore').value);
    if (!data || !operatore) { await showCustomAlert('Scrivi la data e le iniziali di chi ha fatto l\'ordine.', 'Ordine', '&#9888;&#65039;'); return; }
    const sezVal = document.getElementById('or-of-sezione').value;
    const campi = {
        data: data,
        operatore: operatore,
        sezione_id: sezVal ? Number(sezVal) : null,
        consegna: orCodice(document.getElementById('or-of-consegna').value) || null,
        note: orCodice(document.getElementById('or-of-note').value) || null,
        updated_at: new Date().toISOString(),
        updated_by: orUtente()
    };
    const btn = document.getElementById('or-of-salva');
    btn.disabled = true;
    try {
        if (orOfInModifica) {
            const of = orOfInModifica;
            // quantita' e righe tolte (controllo tutto prima di salvare)
            const cambi = [];
            const errori = [];
            document.querySelectorAll('#or-of-righe [data-of-qta]').forEach(inp => {
                const r = orRighe.find(x => x.id === Number(inp.dataset.ofQta));
                if (!r) return;
                let q = parseInt(inp.value, 10);
                if (!q || q < 1) { errori.push((r.codice || r.descrizione || 'Riga') + ': quantit&agrave; non valida'); return; }
                if (q < (r.arrivati || 0)) { errori.push((r.codice || r.descrizione || 'Riga') + ': ne sono gi&agrave; arrivati ' + r.arrivati); return; }
                if (q === r.quantita) return;
                const a = r.destinazione === 'SCORTE' ? orScortaDi(r) : orArticoloDi(r);
                const conf = a ? a.confezione : null;
                const arr = orArrotondaConfezione(q, conf);
                if (arr !== q && window.confirm((r.codice || '') + ': il fornitore vende a confezioni da ' + conf + '.\n\nOrdinare ' + arr + ' invece di ' + q + '?')) q = arr;
                cambi.push({ id: r.id, campi: { quantita: q } });
            });
            document.querySelectorAll('#or-of-righe [data-of-togli]:checked').forEach(inp => {
                const id = Number(inp.dataset.ofTogli);
                const c = cambi.find(x => x.id === id);
                if (c) c.campi = { ordine_id: null, prezzo: null };
                else cambi.push({ id: id, campi: { ordine_id: null, prezzo: null } });
            });
            if (errori.length) {
                await showCustomAlert(errori.join('<br>'), 'Quantit&agrave;', '&#9888;&#65039;');
                btn.disabled = false;
                return;
            }
            for (const c of cambi) {
                c.campi.updated_at = campi.updated_at;
                c.campi.updated_by = campi.updated_by;
                const rc = await supabaseClient.from('ricambi_of_righe').update(c.campi).eq('id', c.id);
                if (rc.error) throw rc.error;
            }
            const { error } = await supabaseClient.from('ricambi_of_ordini').update(campi).eq('id', of.id);
            if (error) throw error;
            if ((of.sezione_id || null) !== campi.sezione_id) {
                const r2 = await supabaseClient.from('ricambi_of_righe').update({ sezione_id: campi.sezione_id }).eq('ordine_id', of.id);
                if (r2.error) throw r2.error;
            }
        } else {
            const f = orSessione('orFornitore');
            const ids = Object.keys(orSel).map(Number);
            const nuovo = Object.assign({ fornitore: f, created_by: orUtente() }, campi);
            const { data: of, error } = await supabaseClient.from('ricambi_of_ordini').insert([nuovo]).select('*').single();
            if (error) throw error;
            // prezzo netto d'acquisto del momento (IVA esclusa), dall'articolo
            for (const id of ids) {
                const r = orRighe.find(x => x.id === id);
                if (!r) continue;
                const a = r.destinazione === 'SCORTE' ? (orScortaDi(r) || orArticoloDi(r)) : (orArticoloDi(r) || orScortaDi(r));
                const prezzo = a && a.prezzo_acquisto !== null && a.prezzo_acquisto !== undefined ? a.prezzo_acquisto : null;
                const r2 = await supabaseClient.from('ricambi_of_righe').update({
                    ordine_id: of.id, sezione_id: campi.sezione_id, prezzo: prezzo, updated_at: campi.updated_at, updated_by: campi.updated_by
                }).eq('id', id);
                if (r2.error) throw r2.error;
            }
            orSel = {};
            orSessione('orSezione', campi.sezione_id ? String(campi.sezione_id) : OR_NORMALE);
        }
    } catch (e) {
        console.error(e);
        await showCustomAlert('Errore:<br>' + orEsc(e.message || e), 'Errore', '&#10060;');
        btn.disabled = false;
        await orLibroCarica();
        return;
    }
    btn.disabled = false;
    orChiudiOrdine();
    await orLibroCarica();
}

async function orEliminaOrdine() {
    const of = orOfInModifica;
    if (!of) return;
    if (!window.confirm('Eliminare l\'ordine del ' + orDataCorta(of.data) + '?\n\nLe righe tornano in Da ordinare (non si perdono).')) return;
    try {
        const r1 = await supabaseClient.from('ricambi_of_righe').update({ ordine_id: null, prezzo: null, updated_at: new Date().toISOString(), updated_by: orUtente() }).eq('ordine_id', of.id);
        if (r1.error) throw r1.error;
        const r2 = await supabaseClient.from('ricambi_of_ordini').delete().eq('id', of.id);
        if (r2.error) throw r2.error;
    } catch (e) {
        await showCustomAlert('Errore:<br>' + orEsc(e.message || e), 'Errore', '&#10060;');
    }
    orChiudiOrdine();
    await orLibroCarica();
}

// ------------------------------------------------------------
// FINESTRA: PROGRAMMA (sezione con consegne programmate)
// ------------------------------------------------------------
function orApriProgramma(s) {
    orSezInModifica = s || null;
    document.getElementById('or-sez-titolo').textContent = s ? 'Programma ' + s.nome : 'Nuovo programma - ' + (orSessione('orFornitore') || '');
    document.getElementById('or-sez-nome').value = s ? s.nome : 'PROGRAMMA ' + (new Date().getFullYear() + 1);
    document.getElementById('or-sez-note').value = s ? (s.note || '') : '';
    document.getElementById('or-sez-chiusa').checked = !!(s && s.chiusa);
    document.getElementById('or-sez-chiusa-box').classList.toggle('hidden', !s);
    const vuota = s && !orOrdini.some(o => o.sezione_id === s.id) && !orRighe.some(r => r.sezione_id === s.id);
    document.getElementById('or-sez-elimina').classList.toggle('hidden', !vuota);
    document.getElementById('or-sez-modal').classList.remove('hidden');
}

function orChiudiProgramma() {
    document.getElementById('or-sez-modal').classList.add('hidden');
    orSezInModifica = null;
}

async function orSalvaProgramma() {
    const nome = orCodice(document.getElementById('or-sez-nome').value);
    if (!nome) { await showCustomAlert('Scrivi il nome del programma.', 'Programma', '&#9888;&#65039;'); return; }
    const campi = { nome: nome, note: orCodice(document.getElementById('or-sez-note').value) || null };
    try {
        if (orSezInModifica) {
            campi.chiusa = document.getElementById('or-sez-chiusa').checked;
            const { error } = await supabaseClient.from('ricambi_of_sezioni').update(campi).eq('id', orSezInModifica.id);
            if (error) throw error;
        } else {
            campi.fornitore = orSessione('orFornitore');
            campi.created_by = orUtente();
            const { data, error } = await supabaseClient.from('ricambi_of_sezioni').insert([campi]).select('*').single();
            if (error) throw error;
            if (data) orSessione('orSezione', String(data.id));
        }
    } catch (e) {
        const doppio = /duplicate|unique/i.test(String(e.message || ''));
        await showCustomAlert(doppio ? 'Esiste gi&agrave; un programma con questo nome per questo fornitore.' : 'Errore:<br>' + orEsc(e.message || e), 'Programma', '&#10060;');
        return;
    }
    orChiudiProgramma();
    await orLibroCarica();
}

async function orEliminaProgramma() {
    const s = orSezInModifica;
    if (!s || !window.confirm('Eliminare il programma ' + s.nome + '?')) return;
    const { error } = await supabaseClient.from('ricambi_of_sezioni').delete().eq('id', s.id);
    if (error) { await showCustomAlert('Errore:<br>' + orEsc(error.message), 'Errore', '&#10060;'); return; }
    orSessione('orSezione', OR_NORMALE);
    orChiudiProgramma();
    await orLibroCarica();
}

// Nuovo fornitore: si apre la sua pagina (vuota). Diventa "vero" appena ha un articolo
// (Aggiungi articolo scrive il fornitore nella scheda degli articoli che non ne hanno).
function orNuovoFornitore() {
    const box = document.getElementById('or-nuovo-forn-box');
    if (box) { box.classList.toggle('hidden'); if (!box.classList.contains('hidden')) document.getElementById('or-nuovo-forn').focus(); }
}

function orCreaFornitore() {
    const campo = document.getElementById('or-nuovo-forn');
    const f = orCodice(campo.value);
    if (!f) { campo.focus(); return; }
    campo.value = '';
    document.getElementById('or-nuovo-forn-box').classList.add('hidden');
    orFornitoreScelto = f;
    orSessione('orFornitore', f);
    orSessione('orSezione', OR_NORMALE);
    orSel = {};
    orLibroRender();
}

window.orNuovoFornitore = orNuovoFornitore;
window.orCreaFornitore = orCreaFornitore;
window.orTab = orTab;
window.orLibroCarica = orLibroCarica;
window.orAddCerca = orAddCerca;
window.orAddScegli = orAddScegli;
window.orAddLibero = orAddLibero;
window.orAddSalva = orAddSalva;
window.orChiudiAggiungi = orChiudiAggiungi;
window.orSalvaOrdine = orSalvaOrdine;
window.orChiudiOrdine = orChiudiOrdine;
window.orEliminaOrdine = orEliminaOrdine;
window.orSalvaProgramma = orSalvaProgramma;
window.orChiudiProgramma = orChiudiProgramma;
window.orEliminaProgramma = orEliminaProgramma;

// ============================================================
// FASE 2b: PDF ED EXCEL DELL'ORDINE, COLONNE PER FORNITORE
// Ogni fornitore puo' volere l'Excel con le sue colonne (quali, in che ordine,
// con che titolo): si impostano con "Colonne Excel" nella pagina del fornitore
// e si salvano in ricambi_of_fornitori (script supabase/ordini-ricambi-3-fornitori.sql).
// Il PDF usa le stesse colonne, con l'intestazione dell'azienda.
// ============================================================
let orFornConf = {};            // fornitore -> riga di ricambi_of_fornitori
let orFornPronto = false;
let orColBozza = [];            // colonne nella finestra di impostazione

const OR_COLONNE_ORDINE = [
    { k: 'codice',       t: 'CODICE' },
    { k: 'codice_fornitore', t: 'CODICE FORNITORE' },   // precodice del fornitore + codice
    { k: 'codice_barre', t: 'CODICE A BARRE' },
    { k: 'descrizione',  t: 'DESCRIZIONE' },
    { k: 'marca',        t: 'MARCA' },
    { k: 'quantita',     t: 'QUANTIT\u00C0', num: true },
    { k: 'prezzo',       t: 'PREZZO NETTO \u20AC', num: true, euro: true },
    { k: 'totale',       t: 'TOTALE \u20AC', num: true, euro: true },
    { k: 'consegna',     t: 'CONSEGNA' },
    { k: 'note',         t: 'NOTE' }
];
const OR_COLONNE_PREDEFINITE = ['codice', 'descrizione', 'quantita', 'note'];

async function orCaricaFornConf() {
    try {
        const { data, error } = await supabaseClient.from('ricambi_of_fornitori').select('*');
        if (error) throw error;
        orFornConf = {};
        (data || []).forEach(x => { orFornConf[x.fornitore] = x; });
        orFornPronto = true;
    } catch (e) {
        orFornPronto = false;
        orFornConf = {};
    }
}

function orColonneDi(fornitore) {
    const c = orFornConf[fornitore];
    const salvate = c && Array.isArray(c.excel_colonne) ? c.excel_colonne : null;
    if (salvate && salvate.length) {
        return salvate.map(x => {
            const base = OR_COLONNE_ORDINE.find(o => o.k === x.k);
            return base ? Object.assign({}, base, { t: x.t || base.t }) : null;
        }).filter(Boolean);
    }
    return OR_COLONNE_PREDEFINITE.map(k => Object.assign({}, OR_COLONNE_ORDINE.find(o => o.k === k)));
}

// Valore di una colonna per una riga dell'ordine (numeri come numeri)
function orValore(r, k, of) {
    if (k === 'codice') return r.codice || '';
    if (k === 'codice_fornitore') {
        const pre = (orFornConf[of.fornitore] && orFornConf[of.fornitore].precodice) || '';
        return r.codice ? pre + r.codice : '';
    }
    if (k === 'descrizione') return r.descrizione || '';
    if (k === 'marca') return r.marca || '';
    if (k === 'quantita') return r.quantita;
    if (k === 'prezzo') return (r.prezzo === null || r.prezzo === undefined) ? null : Number(r.prezzo);
    if (k === 'totale') return (r.prezzo === null || r.prezzo === undefined) ? null : Math.round(Number(r.prezzo) * r.quantita * 100) / 100;
    if (k === 'consegna') return of.consegna || '';
    if (k === 'note') return r.note || '';
    if (k === 'codice_barre') {
        const a = orArticoloDi(r) || orScortaDi(r);
        return a && a.codice_barre ? String(a.codice_barre) : '';
    }
    return '';
}

function orNomeFileOrdine(of, est) {
    const pulito = t => String(t || '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    return 'ORDINE_' + pulito(of.fornitore) + '_' + String(of.data).slice(0, 10) + (of.consegna ? '_' + pulito(of.consegna) : '') + '.' + est;
}

// ---------- Excel dell'ordine ----------
async function orOrdineExcel(id) {
    const of = orOrdini.find(o => o.id === id);
    if (!of) return;
    const righe = orRigheOrdine(of);
    const col = orColonneDi(of.fornitore);
    const conf = orFornConf[of.fornitore] || {};
    const testa = [];
    if (conf.excel_intestazione) {
        const az = (typeof aziendaDati !== 'undefined' && aziendaDati && aziendaDati.ragione_sociale) ? String(aziendaDati.ragione_sociale).toUpperCase() : 'AGRIMACCH';
        testa.push(['ORDINE ' + az + ' A ' + of.fornitore]);
        testa.push(['DATA: ' + orDataCorta(of.data) + (of.operatore ? '   RIF.: ' + of.operatore : '') + (of.consegna ? '   ' + of.consegna : '')]);
        if (of.note) testa.push(['NOTE: ' + of.note]);
        testa.push([]);
    }
    const nome = orNomeFileOrdine(of, 'xlsx');
    try {
        const ExcelJS = await orCaricaExcelJS();
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet('ORDINE');
        testa.forEach((r, i) => { const x = ws.addRow(r); if (i === 0) x.getCell(1).font = { bold: true, size: 13 }; });
        const rigaTitoli = ws.addRow(col.map(c => c.t));
        rigaTitoli.eachCell(c => {
            c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
            c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2F5D2B' } };
            c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        });
        righe.forEach(r => ws.addRow(col.map(c => { const v = orValore(r, c.k, of); return v === null ? '' : v; })));
        col.forEach((c, i) => {
            const k = ws.getColumn(i + 1);
            k.width = c.k === 'descrizione' ? 44 : c.k === 'note' ? 28 : c.k === 'quantita' ? 11 : 18;
            if (c.euro) k.numFmt = '#,##0.00';
            if (c.k === 'codice' || c.k === 'codice_barre' || c.k === 'codice_fornitore') k.numFmt = '@';
        });
        if (col.some(c => c.k === 'totale')) {
            const tot = righe.reduce((t, r) => t + (orValore(r, 'totale', of) || 0), 0);
            const fine = col.map(c => c.k === 'totale' ? Math.round(tot * 100) / 100 : '');
            const iTot = col.findIndex(c => c.k === 'totale');
            if (iTot > 0) fine[iTot - 1] = 'TOTALE';
            const x = ws.addRow(fine);
            x.font = { bold: true };
        }
        const buffer = await wb.xlsx.writeBuffer();
        const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = nome;
        document.body.appendChild(link);
        link.click();
        setTimeout(() => { URL.revokeObjectURL(link.href); link.remove(); }, 1500);
    } catch (e) {
        console.warn('Excel con colori non disponibile, scarico semplice:', e);
        const aoa = testa.concat([col.map(c => c.t)]).concat(righe.map(r => col.map(c => { const v = orValore(r, c.k, of); return v === null ? '' : v; })));
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'ORDINE');
        XLSX.writeFile(wb, nome);
    }
}

// ---------- PDF dell'ordine (stesse colonne, intestazione dell'azienda) ----------
function orOrdinePdf(id) {
    const of = orOrdini.find(o => o.id === id);
    if (!of) return;
    if (typeof rptCreaPdfBlob !== 'function' || typeof pdfApriInScheda !== 'function') {
        showCustomAlert('Il PDF non &egrave; disponibile in questa pagina.', 'PDF', '&#9888;&#65039;');
        return;
    }
    const righe = orRigheOrdine(of);
    const col = orColonneDi(of.fornitore);
    const fmt = (c, v) => {
        if (v === null || v === undefined || v === '') return '';
        if (c.euro) return Number(v).toFixed(2).replace('.', ',');
        return orEsc(v);
    };
    const pezzi = righe.reduce((t, r) => t + (r.quantita || 0), 0);
    const kpi = [{ e: 'Righe', v: righe.length }, { e: 'Pezzi', v: pezzi }];
    let totale = null;
    if (col.some(c => c.k === 'totale' || c.k === 'prezzo')) {
        totale = righe.reduce((t, r) => t + (orValore(r, 'totale', of) || 0), 0);
        kpi.push({ e: 'Totale netto', v: totale.toFixed(2).replace('.', ',') + ' &euro;' });
    }
    const sezione = {
        titolo: 'Articoli ordinati',
        colonne: col.map(c => ({ t: orEsc(c.t), num: !!c.num, w: c.k === 'descrizione' ? '40%' : undefined })),
        righe: righe.map(r => col.map(c => fmt(c, orValore(r, c.k, of))))
    };
    if (col.some(c => c.k === 'totale')) {
        sezione.totale = col.map(c => c.k === 'totale' ? fmt(c, totale) : c.k === 'descrizione' ? '<strong>TOTALE</strong>' : '');
    }
    const sez = of.sezione_id ? orSezione(of.sezione_id) : null;
    const doc = {
        titolo: 'Ordine a ' + orEsc(of.fornitore),
        sottotitolo: 'del ' + orDataCorta(of.data) + (of.operatore ? ' &middot; rif. ' + orEsc(of.operatore) : '') +
            (sez ? ' &middot; ' + orEsc(sez.nome) : '') + (of.consegna ? ' &middot; ' + orEsc(of.consegna) : ''),
        kpi: kpi,
        nota: of.note ? orEsc(of.note) : '',
        sezioni: [sezione]
    };
    pdfApriInScheda(() => rptCreaPdfBlob(doc), orNomeFileOrdine(of, 'pdf'));
}

// ---------- Finestra: colonne dell'Excel del fornitore ----------
function orApriColonne() {
    const f = orSessione('orFornitore');
    if (!f) return;
    const attive = orColonneDi(f);
    orColBozza = attive.map(c => ({ k: c.k, t: c.t, on: true }))
        .concat(OR_COLONNE_ORDINE.filter(o => !attive.some(c => c.k === o.k)).map(o => ({ k: o.k, t: o.t, on: false })));
    document.getElementById('or-col-fornitore').textContent = f;
    document.getElementById('or-col-intestazione').checked = !!(orFornConf[f] && orFornConf[f].excel_intestazione);
    document.getElementById('or-col-precodice').value = (orFornConf[f] && orFornConf[f].precodice) || '';
    document.getElementById('or-col-avviso').classList.toggle('hidden', orFornPronto);
    orRenderColonne();
    document.getElementById('or-col-modal').classList.remove('hidden');
}

function orChiudiColonne() {
    document.getElementById('or-col-modal').classList.add('hidden');
}

function orRenderColonne() {
    const box = document.getElementById('or-col-lista');
    box.innerHTML = orColBozza.map((c, i) => {
        const base = OR_COLONNE_ORDINE.find(o => o.k === c.k);
        return '<div class="or-col-riga' + (c.on ? '' : ' or-col-spenta') + '">' +
            '<input type="checkbox" ' + (c.on ? 'checked ' : '') + 'onchange="orColCambia(' + i + ', \'on\', this.checked)" aria-label="Usa la colonna">' +
            '<input type="text" value="' + orEsc(c.t) + '" onchange="orColCambia(' + i + ', \'t\', this.value)" aria-label="Titolo della colonna">' +
            '<small>' + orEsc(base ? base.t : c.k) + '</small>' +
            '<button type="button" class="or-col-sposta" onclick="orColSposta(' + i + ', -1)"' + (i === 0 ? ' disabled' : '') + ' title="Su">&#9650;</button>' +
            '<button type="button" class="or-col-sposta" onclick="orColSposta(' + i + ', 1)"' + (i === orColBozza.length - 1 ? ' disabled' : '') + ' title="Gi&ugrave;">&#9660;</button>' +
        '</div>';
    }).join('');
}

function orColCambia(i, campo, valore) {
    if (!orColBozza[i]) return;
    orColBozza[i][campo] = campo === 't' ? String(valore || '').trim().toUpperCase() : !!valore;
    if (campo === 'on') orRenderColonne();
}

function orColSposta(i, d) {
    const j = i + d;
    if (j < 0 || j >= orColBozza.length) return;
    const x = orColBozza[i]; orColBozza[i] = orColBozza[j]; orColBozza[j] = x;
    orRenderColonne();
}

function orColPredefinite() {
    orColBozza = OR_COLONNE_PREDEFINITE.map(k => { const o = OR_COLONNE_ORDINE.find(x => x.k === k); return { k: o.k, t: o.t, on: true }; })
        .concat(OR_COLONNE_ORDINE.filter(o => OR_COLONNE_PREDEFINITE.indexOf(o.k) === -1).map(o => ({ k: o.k, t: o.t, on: false })));
    orRenderColonne();
}

async function orSalvaColonne() {
    const f = orSessione('orFornitore');
    const scelte = orColBozza.filter(c => c.on).map(c => {
        const base = OR_COLONNE_ORDINE.find(o => o.k === c.k);
        return { k: c.k, t: c.t || (base ? base.t : c.k) };
    });
    if (!scelte.length) { await showCustomAlert('Scegli almeno una colonna.', 'Colonne Excel', '&#9888;&#65039;'); return; }
    const riga = {
        fornitore: f,
        excel_colonne: scelte,
        excel_intestazione: document.getElementById('or-col-intestazione').checked,
        precodice: String(document.getElementById('or-col-precodice').value || '').trim().toUpperCase() || null,
        updated_at: new Date().toISOString(),
        updated_by: orUtente()
    };
    const { error } = await supabaseClient.from('ricambi_of_fornitori').upsert([riga], { onConflict: 'fornitore' });
    if (error) {
        const manca = /ricambi_of_fornitori|precodice|does not exist|schema cache/i.test(String(error.message || ''));
        await showCustomAlert(manca ? 'Per salvare le colonne va eseguito su Supabase lo script <strong>supabase/ordini-ricambi-3-fornitori.sql</strong>.'
            : 'Errore:<br>' + orEsc(error.message), 'Colonne Excel', '&#10060;');
        return;
    }
    orFornConf[f] = Object.assign({}, orFornConf[f] || {}, riga);
    orFornPronto = true;
    orChiudiColonne();
}

window.orOrdineExcel = orOrdineExcel;
window.orOrdinePdf = orOrdinePdf;
window.orApriColonne = orApriColonne;
window.orChiudiColonne = orChiudiColonne;
window.orColCambia = orColCambia;
window.orColSposta = orColSposta;
window.orColPredefinite = orColPredefinite;
window.orSalvaColonne = orSalvaColonne;

// ============================================================
// FASE 4: PROPOSTE SOTTO SOGLIA (da confermare)
// Quando uno scarico porta un articolo sotto la soglia (o a zero), in
// Consumabili e Ricambi o nelle Scorte, nasce una PROPOSTA d'ordine nel libro
// del suo fornitore (righe con proposta = true, script ordini-ricambi-4-proposte.sql)
// e parte il messaggio Telegram sul gruppo dei ricambi, con quanto e' gia' in
// ordine o gia' da ordinare. La proposta si CONFERMA (diventa "da ordinare")
// o si SCARTA (per esempio perche' c'e' gia' una consegna programmata).
// Si vede anche nella Scrivania (Da fare).
// ============================================================
const OR_SENZA_FORNITORE = 'SENZA FORNITORE';
let orProposteConteggio = { tot: 0, perFornitore: {} };

function orProposte(fornitore) {
    return orRighe.filter(r => r.proposta && !r.ordine_id && (fornitore === undefined || r.fornitore === fornitore));
}

// Gia' da ordinare (non proposte) per lo stesso codice
function orGiaDaOrdinare(codice) {
    const c = orCodice(codice);
    return orRighe.filter(r => !r.ordine_id && !r.proposta && orCodice(r.codice) === c);
}

// Quantita' proposta per un articolo sotto soglia: il riordino; se manca,
// quanto serve per tornare sopra la soglia. Sempre a multipli della confezione.
function orQuantitaSottoSoglia(art) {
    const riordino = Number(art.riordino) || 0;
    let q = riordino;
    if (!q) q = Math.max(1, (Number(art.soglia_minima) || 0) - (Number(art.quantita) || 0) + 1);
    return orArrotondaConfezione(q, art.confezione);
}

// Chiamata da magazzinoNotificaScorta (listino-functions.js) quando un articolo
// scende sotto la soglia o finisce. Crea la proposta (una sola per codice e
// destinazione) e ritorna le righe in piu' per la notifica / Telegram.
async function orProponiSottoSoglia(sezione, art) {
    const extra = [];
    try {
        if (!art || typeof supabaseClient === 'undefined' || !orPuoVedere()) return extra;
        const cod = orCodice(art.codice_articolo);
        if (!cod) return extra;
        const dest = sezione === 'ricambi' ? 'SCORTE' : 'MAGAZZINO';
        const fornitore = orCodice(art.fornitore) || OR_SENZA_FORNITORE;
        const { data, error } = await supabaseClient.from('ricambi_of_righe').select('*').eq('codice', cod);
        if (error) return extra;      // tabelle non ancora create: solo la notifica di sempre
        const righe = data || [];
        const inOrdine = righe.filter(r => r.ordine_id && (r.arrivati || 0) < (r.quantita || 0));
        const daOrdinare = righe.filter(r => !r.ordine_id && !r.proposta);
        const gia = righe.find(r => !r.ordine_id && r.proposta && r.destinazione === dest);

        if (inOrdine.length) {
            const ids = Array.from(new Set(inOrdine.map(r => r.ordine_id)));
            let ordini = [];
            try {
                const o = await supabaseClient.from('ricambi_of_ordini').select('*').in('id', ids);
                ordini = o.data || [];
            } catch (e) { /* niente */ }
            const pezzi = inOrdine.reduce((t, r) => t + (r.quantita || 0) - (r.arrivati || 0), 0);
            const quando = ordini.map(o => o.fornitore + ' del ' + orDataCorta(o.data) + (o.consegna ? ' (' + o.consegna + ')' : '')).join('; ');
            extra.push({ e: 'GI\u00C0 IN ORDINE', v: pezzi + ' pz' + (quando ? ' - ' + quando : '') });
        }
        if (daOrdinare.length) {
            extra.push({ e: 'Gi\u00E0 da ordinare', v: daOrdinare.reduce((t, r) => t + (r.quantita || 0), 0) + ' pz (non ancora ordinati)' });
        }
        if (gia) {
            extra.push({ e: 'Proposta d\'ordine', v: 'gi\u00E0 presente (' + gia.quantita + ' pz a ' + gia.fornitore + '), da confermare in AGRIDESK' });
            return extra;
        }
        const q = orQuantitaSottoSoglia(art);
        const riga = {
            fornitore: fornitore,
            codice: cod,
            descrizione: art.nome || null,
            marca: art.marca_fornitore || null,
            articolo_id: dest === 'MAGAZZINO' ? (art.id || null) : null,
            scorta_id: dest === 'SCORTE' ? (art.id || null) : null,
            destinazione: dest,
            quantita: q,
            origine: 'SOTTOSOGLIA',
            proposta: true,
            created_by: orUtente(),
            updated_by: orUtente()
        };
        const ins = await supabaseClient.from('ricambi_of_righe').insert([riga]).select('*').single();
        if (ins.error) return extra;
        if (ins.data && orLibroCaricato) { orRighe.push(ins.data); orLibroRender(); }
        extra.push({ e: 'Proposta d\'ordine', v: q + ' pz a ' + fornitore + ' - da confermare in AGRIDESK (Ordini > Ordini Ricambi)' });
        orContaProposte();
    } catch (e) {
        console.log('Proposta sotto soglia non creata:', e && e.message ? e.message : e);
    }
    return extra;
}

// Quante proposte ci sono (per la Scrivania e il riepilogo), anche senza aprire il libro
async function orContaProposte() {
    try {
        if (typeof supabaseClient === 'undefined' || !orPuoVedere()) return;
        const { data, error } = await supabaseClient.from('ricambi_of_righe').select('id, fornitore, ordine_id, proposta').eq('proposta', true);
        if (error) return;
        const c = { tot: 0, perFornitore: {} };
        (data || []).filter(r => !r.ordine_id).forEach(r => { c.tot++; c.perFornitore[r.fornitore] = (c.perFornitore[r.fornitore] || 0) + 1; });
        orProposteConteggio = c;
        window.orProposteConteggio = c;
        if (window.agdScrivaniaAggiorna) window.agdScrivaniaAggiorna();
    } catch (e) { /* niente */ }
}

function orApriProposte() {
    const c = orProposteConteggio;
    const primo = Object.keys(c.perFornitore).sort((a, b) => a.localeCompare(b, 'it'))[0];
    if (primo) orSessione('orFornitore', primo);
    orSessione('orSezione', OR_NORMALE);
    orSessione('orTab', 'libro');
    if (typeof openSection === 'function') openSection('ordini-ricambi');
}

function orHtmlProposte(fornitore) {
    const lista = orProposte(fornitore);
    if (!lista.length) return '';
    let html = '<div class="om-blocco or-blocco-proposte">' +
        '<div class="om-blocco-titolo">&#9888;&#65039; Proposte sotto soglia <small>(da confermare: arrivano dagli scarichi)</small>' +
            '<button type="button" class="btn-back mac-btn-piccolo om-dao-btn" data-or-azione="conferma-tutte">&#10004; Conferma tutte</button></div>';
    lista.forEach(r => {
        const a = r.destinazione === 'SCORTE' ? orScortaDi(r) : orArticoloDi(r);
        const gia = orGiaInOrdine(r.codice);
        const daOrd = orGiaDaOrdinare(r.codice);
        html += '<div class="om-riga or-riga-proposta">' +
            '<div class="om-riga-testo">' +
                '<input type="number" class="or-qta" min="1" max="99999" inputmode="numeric" value="' + r.quantita + '" data-or-qta="' + r.id + '" aria-label="Quantit&agrave;"> ' +
                orDescrizioneHtml(r) + ' ' + orDestTag(r) +
                '<div class="om-clienti">' + (a ? 'giacenza ' + (a.quantita ?? 0) + ', soglia ' + (a.soglia_minima ?? 0) : '') +
                    (r.created_at ? ' &middot; proposta del ' + orDataCorta(String(r.created_at).slice(0, 10)) : '') + '</div>' +
                (gia.length ? '<div class="or-gia">&#9888;&#65039; Gi&agrave; in ordine: ' + gia.map(g => '<strong>' + g.mancano + '</strong>' +
                    (g.of ? ' (' + orEsc(g.of.fornitore) + ', ordine del ' + orDataCorta(g.of.data) + (g.of.consegna ? ', ' + orEsc(g.of.consegna) : '') + ')' : '')).join('; ') + '</div>' : '') +
                (daOrd.length ? '<div class="or-gia">Gi&agrave; in Da ordinare: <strong>' + daOrd.reduce((t, x) => t + x.quantita, 0) + '</strong></div>' : '') +
            '</div>' +
            '<div class="or-prop-azioni">' +
                '<button type="button" class="btn-primary mac-btn-piccolo" data-or-conferma="' + r.id + '">&#10004; Conferma</button>' +
                '<button type="button" class="btn-back mac-btn-piccolo" data-or-scarta="' + r.id + '">Scarta</button>' +
            '</div>' +
        '</div>';
    });
    if (fornitore === OR_SENZA_FORNITORE) {
        html += '<p class="mac-aiuto">Questi articoli non hanno il fornitore: scrivilo nella scheda dell\'articolo (o con l\'Excel per fornitore) e la prossima volta la proposta va nel libro giusto.</p>';
    }
    html += '</div>';
    return html;
}

// Conferma: la proposta diventa una riga Da ordinare della pagina aperta
// (se lo stesso codice e' gia' da ordinare li', si somma)
async function orConfermaProposte(ids) {
    const sez = orSessione('orSezione');
    const sezId = sez && sez !== OR_NORMALE ? Number(sez) : null;
    for (const id of ids) {
        const r = orRighe.find(x => x.id === id);
        if (!r) continue;
        const doppia = orRighe.find(x => x.id !== id && !x.ordine_id && !x.proposta && x.fornitore === r.fornitore &&
            (x.sezione_id || null) === sezId && orCodice(x.codice) === orCodice(r.codice) && x.destinazione === r.destinazione);
        if (doppia) {
            if (!(await orAggiornaRiga(doppia.id, { quantita: (doppia.quantita || 0) + (r.quantita || 0) }))) return;
            const { error } = await supabaseClient.from('ricambi_of_righe').delete().eq('id', id);
            if (!error) orRighe = orRighe.filter(x => x.id !== id);
        } else {
            if (!(await orAggiornaRiga(id, { proposta: false, sezione_id: sezId }))) return;
        }
    }
    orLibroRender();
    orContaProposte();
}

async function orScartaProposta(id) {
    const r = orRighe.find(x => x.id === id);
    if (!r) return;
    if (!window.confirm('Scartare la proposta di ' + r.quantita + ' ' + (r.codice || '') + '?\n\n(es. c\'\u00E8 gi\u00E0 una consegna programmata)')) return;
    const { error } = await supabaseClient.from('ricambi_of_righe').delete().eq('id', id);
    if (error) { await showCustomAlert('Errore:<br>' + orEsc(error.message), 'Errore', '&#10060;'); return; }
    orRighe = orRighe.filter(x => x.id !== id);
    orLibroRender();
    orContaProposte();
}

document.addEventListener('click', function (e) {
    const sez = document.getElementById('section-ordini-ricambi');
    if (!sez || !sez.contains(e.target)) return;
    const t = e.target.closest('[data-or-conferma],[data-or-scarta],[data-or-azione="conferma-tutte"],[data-or-azione="prova-telegram"]');
    if (!t) return;
    if (t.dataset.orConferma) orConfermaProposte([Number(t.dataset.orConferma)]);
    else if (t.dataset.orScarta) orScartaProposta(Number(t.dataset.orScarta));
    else if (t.dataset.orAzione === 'conferma-tutte') orConfermaProposte(orProposte(orSessione('orFornitore')).map(r => r.id));
    else if (t.dataset.orAzione === 'prova-telegram') orProvaTelegram();
});

// Messaggio di prova sul gruppo Telegram dei ricambi (solo admin)
async function orProvaTelegram() {
    try {
        const { data, error } = await supabaseClient.functions.invoke('notifica-telegram', { body: { prova: true, ricambi: true } });
        if (error || !data || !data.ok) throw new Error((data && data.errore) || (error && error.message) || 'errore');
        await showCustomAlert('Messaggio di prova inviato: controlla il gruppo Telegram dei ricambi.', 'Telegram ricambi', '&#10004;');
    } catch (e) {
        await showCustomAlert('Messaggio non inviato:<br>' + orEsc(e.message || e) +
            '<br><br>Controlla su Supabase il secret <strong>TELEGRAM_CHAT_ID_RICAMBI</strong> e che la funzione notifica-telegram sia aggiornata.', 'Telegram ricambi', '&#10060;');
    }
}

window.orProponiSottoSoglia = orProponiSottoSoglia;
window.orContaProposte = orContaProposte;
window.orApriProposte = orApriProposte;

// ============================================================
// FASE 3: ARRIVO MERCE (carico automatico)
// "Arrivo merce" nella pagina del fornitore (tutti i suoi ordini aperti) o
// sotto un ordine (solo quello). Per ogni riga si scrive quanti ne sono
// arrivati (anche in parte), oppure si leggono i codici a barre: ogni lettura
// = +1 sulla prima riga che lo aspetta (dall'ordine piu' vecchio).
// "Carica in magazzino": i pezzi vanno in Consumabili e Ricambi o nelle Scorte
// (destinazione della riga), con il movimento di carico
// "CARICO - ORDINE RICAMBI DEL gg/mm/aa (FORNITORE) DDT ...". Se l'articolo nel
// magazzino di destinazione non c'e' ancora, viene creato con i dati dell'altro
// posto (o della riga). La riga tiene il conto degli arrivati: quando e' tutta
// arrivata ha la spunta verde, quando lo e' tutto l'ordine si nasconde.
// ============================================================
let orArrRighe = [];            // [{ r, of, ora }]

function orApriArrivo(ordineId) {
    const f = orSessione('orFornitore');
    const ordini = orOrdini.filter(o => ordineId ? o.id === ordineId : o.fornitore === f)
        .sort((a, b) => String(a.data).localeCompare(String(b.data)) || a.id - b.id);
    orArrRighe = [];
    ordini.forEach(of => orRigheOrdine(of).filter(r => !orRigaArrivata(r)).forEach(r => orArrRighe.push({ r: r, of: of, ora: 0 })));
    if (!orArrRighe.length) {
        showCustomAlert('Non c\'&egrave; niente in arrivo ' + (ordineId ? 'in questo ordine' : 'da questo fornitore') + '.', 'Arrivo merce', '&#8505;&#65039;');
        return;
    }
    document.getElementById('or-arr-titolo').textContent = 'Arrivo merce - ' + (ordini[0] ? ordini[0].fornitore : f) +
        (ordineId && ordini[0] ? ' (ordine del ' + orDataCorta(ordini[0].data) + ')' : '');
    document.getElementById('or-arr-ddt').value = '';
    document.getElementById('or-arr-leggi').value = '';
    document.getElementById('or-arr-esito').innerHTML = '';
    orRenderArrivo();
    document.getElementById('or-arr-modal').classList.remove('hidden');
    setTimeout(() => document.getElementById('or-arr-leggi').focus(), 50);
}

function orChiudiArrivo() {
    document.getElementById('or-arr-modal').classList.add('hidden');
    orArrRighe = [];
}

function orRenderArrivo() {
    const box = document.getElementById('or-arr-righe');
    let html = '';
    let ultimo = null;
    orArrRighe.forEach((x, i) => {
        if (!ultimo || ultimo !== x.of.id) {
            ultimo = x.of.id;
            html += '<div class="or-arr-ordine">Ordine del ' + orDataCorta(x.of.data) + ' ' + orEsc(x.of.operatore || '') +
                (x.of.consegna ? ' &middot; ' + orEsc(x.of.consegna) : '') + '</div>';
        }
        const manca = (x.r.quantita || 0) - (x.r.arrivati || 0);
        html += '<div class="or-arr-riga' + (x.ora ? ' or-arr-si' : '') + (x.ora > manca ? ' or-arr-troppi' : '') + '">' +
            '<div class="or-arr-testo">' + orDescrizioneHtml(x.r) + ' ' + orDestTag(x.r) +
                '<small>ordinati ' + x.r.quantita + (x.r.arrivati ? ', gi&agrave; arrivati ' + x.r.arrivati : '') + ' &middot; mancano <strong>' + manca + '</strong>' +
                (x.ora > manca ? ' &middot; <span class="or-xls-errore">pi&ugrave; di quelli ordinati</span>' : '') + '</small></div>' +
            '<div class="or-arr-qta">' +
                '<input type="number" min="0" max="99999" inputmode="numeric" value="' + x.ora + '" onchange="orArrCambia(' + i + ', this.value)" aria-label="Arrivati ora">' +
                '<button type="button" class="btn-back mac-btn-piccolo" onclick="orArrCambia(' + i + ', ' + manca + ')" title="Arrivati tutti">tutti ' + manca + '</button>' +
            '</div>' +
        '</div>';
    });
    box.innerHTML = html;
    const pezzi = orArrRighe.reduce((t, x) => t + (x.ora || 0), 0);
    const btn = document.getElementById('or-arr-salva');
    btn.disabled = !pezzi;
    btn.textContent = pezzi ? 'Carica in magazzino (' + pezzi + (pezzi === 1 ? ' pezzo)' : ' pezzi)') : 'Carica in magazzino';
}

function orArrCambia(i, valore) {
    const x = orArrRighe[i];
    if (!x) return;
    const n = parseInt(valore, 10);
    x.ora = n > 0 ? n : 0;
    orRenderArrivo();
}

function orArrTutto(si) {
    orArrRighe.forEach(x => { x.ora = si ? Math.max(0, (x.r.quantita || 0) - (x.r.arrivati || 0)) : 0; });
    orRenderArrivo();
}

// Lettore di codici a barre (o codice scritto + Invio): +1 sulla prima riga che lo aspetta
function orArrLeggi() {
    const campo = document.getElementById('or-arr-leggi');
    const letto = orCodice(campo.value);
    campo.value = '';
    const esito = document.getElementById('or-arr-esito');
    if (!letto) return;
    const corrisponde = x => {
        if (orCodice(x.r.codice) === letto) return true;
        const a = orArticoloDi(x.r), s = orScortaDi(x.r);
        return (a && orCodice(a.codice_barre) === letto) || (s && orCodice(s.codice_barre) === letto);
    };
    const tutte = orArrRighe.filter(corrisponde);
    if (!tutte.length) {
        esito.innerHTML = '<div class="or-xls-errore">&#10060; ' + orEsc(letto) + ' non &egrave; in questo arrivo.</div>';
        return;
    }
    const x = tutte.find(y => y.ora < (y.r.quantita || 0) - (y.r.arrivati || 0)) || tutte[tutte.length - 1];
    x.ora = (x.ora || 0) + 1;
    esito.innerHTML = '<div class="or-ok">&#10004; ' + orEsc(x.r.codice || '') + ' ' + orEsc(x.r.descrizione || '') + ': ' + x.ora + ' arrivati ora</div>';
    orRenderArrivo();
}

// Carica n pezzi di una riga nel magazzino di destinazione. Ritorna un testo (ok) o lancia un errore.
async function orCaricaRiga(r, n, nota) {
    const scorte = r.destinazione === 'SCORTE';
    const tab = scorte ? 'ricambi_stock' : 'articoli';
    const altra = scorte ? 'articoli' : 'ricambi_stock';
    const cod = orCodice(r.codice);
    const idNoto = scorte ? r.scorta_id : r.articolo_id;
    // l'articolo nel magazzino di destinazione (dal database, non dalla copia in memoria)
    let art = null;
    if (idNoto) {
        const q = await supabaseClient.from(tab).select('*').eq('id', idNoto);
        if (q.error) throw q.error;
        art = (q.data || [])[0] || null;
    }
    if (!art && cod) {
        const q = await supabaseClient.from(tab).select('*').eq('codice_articolo', cod);
        if (q.error) throw q.error;
        art = (q.data || [])[0] || null;
    }
    let creato = false;
    if (!art) {
        // non c'e': si crea con i dati dell'altro posto (o della riga)
        let base = null;
        if (cod) {
            const q = await supabaseClient.from(altra).select('*').eq('codice_articolo', cod);
            if (!q.error) base = (q.data || [])[0] || null;
        }
        base = base || {};
        const nuovo = {
            codice_articolo: cod || null,
            nome: base.nome || r.descrizione || cod || 'ARTICOLO',
            codice_barre: base.codice_barre || null,
            marca_fornitore: base.marca_fornitore || r.marca || null,
            fornitore: base.fornitore || r.fornitore || null,
            quantita: 0,
            soglia_minima: 1,
            riordino: null,
            confezione: base.confezione ?? null,
            prezzo_acquisto: base.prezzo_acquisto ?? r.prezzo ?? null,
            iva_percentuale: base.iva_percentuale ?? 22,
            prezzo_vendita: base.prezzo_vendita ?? null
        };
        if (nuovo.fornitore === OR_SENZA_FORNITORE) nuovo.fornitore = null;
        const ins = await supabaseClient.from(tab).insert([nuovo]).select('*').single();
        if (ins.error) throw ins.error;
        art = ins.data;
        creato = true;
    }
    const nuovaQ = (Number(art.quantita) || 0) + n;
    const up = await supabaseClient.from(tab).update({ quantita: nuovaQ }).eq('id', art.id);
    if (up.error) throw up.error;
    const mov = scorte
        ? { ricambio_id: art.id, tipo: 'carico', quantita: n, utente: orUtente(), note: nota }
        : { articolo_id: art.id, tipo: 'carico', quantita: n, utente: orUtente(), note: nota };
    const m = await supabaseClient.from(scorte ? 'movimenti_ricambi' : 'movimenti').insert([mov]);
    if (m.error) console.error('Movimento non registrato:', m.error);
    const campiRiga = { arrivati: (r.arrivati || 0) + n };
    if (scorte) campiRiga.scorta_id = art.id; else campiRiga.articolo_id = art.id;
    if (!(await orAggiornaRiga(r.id, campiRiga))) throw new Error('riga dell\'ordine non aggiornata');
    return { creato: creato, dove: scorte ? 'Scorte' : 'Consumabili e Ricambi', q: nuovaQ };
}

async function orSalvaArrivo() {
    const daFare = orArrRighe.filter(x => x.ora > 0);
    if (!daFare.length) return;
    const troppi = daFare.filter(x => x.ora > (x.r.quantita || 0) - (x.r.arrivati || 0));
    if (troppi.length && !window.confirm('Per ' + troppi.length + (troppi.length === 1 ? ' riga' : ' righe') +
        ' sono arrivati pi\u00F9 pezzi di quelli ordinati.\n\nCaricare lo stesso?')) return;
    const ddt = orCodice(document.getElementById('or-arr-ddt').value);
    const btn = document.getElementById('or-arr-salva');
    btn.disabled = true;
    const fatti = [], errori = [], creati = [];
    for (const x of daFare) {
        const nota = 'CARICO - ORDINE RICAMBI DEL ' + orDataCorta(x.of.data) + ' (' + x.of.fornitore + ')' + (ddt ? (/^DDT/.test(ddt) ? ' ' : ' DDT ') + ddt : '');
        try {
            const esito = await orCaricaRiga(x.r, x.ora, nota);
            fatti.push(x.ora + ' ' + orEsc(x.r.codice || x.r.descrizione || '') + ' &rarr; ' + esito.dove + ' (ora ' + esito.q + ')');
            if (esito.creato) creati.push(orEsc(x.r.codice || x.r.descrizione || '') + ' in ' + esito.dove);
        } catch (e) {
            errori.push(orEsc(x.r.codice || x.r.descrizione || '') + ': ' + orEsc(e.message || e));
        }
    }
    btn.disabled = false;
    orChiudiArrivo();
    if (typeof loadInventory === 'function') await loadInventory();
    if (typeof loadRicambi === 'function') await loadRicambi();
    await orLibroCarica();
    let msg = '<strong>Caricati:</strong><br><small>' + (fatti.join('<br>') || 'niente') + '</small>';
    if (creati.length) msg += '<br><br><strong>Articoli creati</strong> (controlla soglia e prezzi):<br><small>' + creati.join('<br>') + '</small>';
    if (errori.length) msg += '<br><br><strong>Non caricati:</strong><br><small>' + errori.join('<br>') + '</small>';
    await showCustomAlert(msg, errori.length ? 'Arrivo caricato in parte' : 'Arrivo caricato', errori.length ? '&#9888;&#65039;' : '&#10004;');
}

document.addEventListener('click', function (e) {
    const sez = document.getElementById('section-ordini-ricambi');
    if (!sez || !sez.contains(e.target)) return;
    const t = e.target.closest('[data-or-arrivo],[data-or-azione="arrivo"]');
    if (!t) return;
    if (t.dataset.orArrivo) orApriArrivo(Number(t.dataset.orArrivo));
    else orApriArrivo(null);
});

window.orApriArrivo = orApriArrivo;
window.orChiudiArrivo = orChiudiArrivo;
window.orArrCambia = orArrCambia;
window.orArrTutto = orArrTutto;
window.orArrLeggi = orArrLeggi;
window.orSalvaArrivo = orSalvaArrivo;

// ============================================================
// FASE 5: PROGRAMMA ANNUALE DA EXCEL
// Nella pagina di un PROGRAMMA: "Scarica modello" (gli articoli del fornitore con
// una colonna per ogni mese dei prossimi 12) e "Carica Excel programma".
// Nel file: CODICE ARTICOLO, DESCRIZIONE, DOVE (MAGAZZINO o SCORTE) e le quantita'
// sotto i mesi (titoli come "DICEMBRE 2026"; vanno bene anche le date tipo dic-26).
// Per ogni mese con almeno una quantita' nasce un ORDINE nel programma: data = oggi,
// iniziali di chi carica, consegna = "CONSEGNA DICEMBRE 2026". Anteprima prima di salvare.
// ============================================================
const OR_MESI = ['GENNAIO', 'FEBBRAIO', 'MARZO', 'APRILE', 'MAGGIO', 'GIUGNO', 'LUGLIO', 'AGOSTO', 'SETTEMBRE', 'OTTOBRE', 'NOVEMBRE', 'DICEMBRE'];
const OR_MESI_BREVI = { GEN: 0, JAN: 0, FEB: 1, MAR: 2, APR: 3, MAG: 4, MAY: 4, GIU: 5, JUN: 5, LUG: 6, JUL: 6, AGO: 7, AUG: 7,
    SET: 8, SEP: 8, OTT: 9, OCT: 9, NOV: 10, DIC: 11, DEC: 11 };
let orPrgPiano = null;          // { mesi: [{ m, anno, righe: [...] }], errori: [], nomeFile }

// Mese di un titolo di colonna: Date, "DICEMBRE 2026", "DIC-26", "dic 2026" -> { m, anno } o null
function orPrgMese(v) {
    if (v === null || v === undefined || v === '') return null;
    if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime())) {
        const d = new Date(v.getTime() + 12 * 3600 * 1000);
        return { m: d.getUTCMonth(), anno: d.getUTCFullYear() };
    }
    if (typeof v !== 'string') return null;
    const t = v.toUpperCase().replace(/[.()]/g, ' ').replace(/\s+/g, ' ').trim();
    const annoM = t.match(/(20\d\d)|[-\/ ]'?(\d\d)$/);
    const anno = annoM ? (annoM[1] ? Number(annoM[1]) : 2000 + Number(annoM[2])) : null;
    for (let i = 0; i < 12; i++) if (t.indexOf(OR_MESI[i]) === 0) return { m: i, anno: anno };
    const b = t.match(/^([A-Z]{3})[A-Z]*[\s\-\/']*\d{0,4}$/);
    if (b && b[1] in OR_MESI_BREVI) return { m: OR_MESI_BREVI[b[1]], anno: anno };
    return null;
}

function orPrgMeseTesto(x) {
    // senza anno: il prossimo mese con quel nome
    let anno = x.anno;
    if (!anno) {
        const oggi = new Date();
        anno = oggi.getFullYear() + (x.m < oggi.getMonth() ? 1 : 0);
    }
    return OR_MESI[x.m] + ' ' + anno;
}

async function orPrgScaricaModello() {
    const f = orSessione('orFornitore');
    const sez = orSezione(orSessione('orSezione'));
    if (!f || !sez) return;
    const oggi = new Date();
    const mesi = [];
    for (let i = 0; i < 12; i++) {
        const d = new Date(oggi.getFullYear(), oggi.getMonth() + i, 1);
        mesi.push(OR_MESI[d.getMonth()] + ' ' + d.getFullYear());
    }
    const titoli = ['CODICE ARTICOLO', 'DESCRIZIONE', 'DOVE (MAGAZZINO o SCORTE)'].concat(mesi);
    const righe = [];
    orRaggruppa().forEach(g => {
        const b = g.a[0] || g.s[0];
        if (!g.a.concat(g.s).some(x => x.fornitore === f)) return;
        righe.push([g.cod, b.nome || '', g.a.length ? 'MAGAZZINO' : 'SCORTE'].concat(mesi.map(() => '')));
    });
    righe.sort((x, y) => String(x[1]).localeCompare(String(y[1]), 'it'));
    const nome = 'PROGRAMMA_' + String(f).replace(/[^A-Z0-9]+/gi, '_') + '_' + String(sez.nome).replace(/[^A-Z0-9]+/gi, '_') + '.xlsx';
    try {
        const ExcelJS = await orCaricaExcelJS();
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet('PROGRAMMA', { views: [{ state: 'frozen', ySplit: 1, xSplit: 3 }] });
        ws.addRow(titoli);
        righe.forEach(r => ws.addRow(r));
        ws.getRow(1).eachCell(c => {
            c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
            c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2F5D2B' } };
            c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        });
        ws.getRow(1).height = 32;
        ws.getColumn(1).width = 18; ws.getColumn(1).numFmt = '@';
        ws.getColumn(2).width = 40;
        ws.getColumn(3).width = 14;
        for (let i = 4; i <= titoli.length; i++) ws.getColumn(i).width = 11;
        const buffer = await wb.xlsx.writeBuffer();
        const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = nome;
        document.body.appendChild(link);
        link.click();
        setTimeout(() => { URL.revokeObjectURL(link.href); link.remove(); }, 1500);
    } catch (e) {
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([titoli].concat(righe)), 'PROGRAMMA');
        XLSX.writeFile(wb, nome);
    }
}

function orPrgScegliFile() {
    const f = document.getElementById('or-prg-file');
    if (f) { f.value = ''; f.click(); }
}

function orPrgLeggiFile(input) {
    const file = input && input.files && input.files[0];
    if (!file) return;
    const lettore = new FileReader();
    lettore.onload = async function (ev) {
        try {
            const wb = XLSX.read(new Uint8Array(ev.target.result), { type: 'array', cellDates: true });
            const ws = wb.Sheets[wb.SheetNames.find(n => n.toUpperCase() === 'PROGRAMMA') || wb.SheetNames[0]];
            const righe = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
            let iTesta = -1, cCod = -1, cDes = -1, cDove = -1;
            for (let i = 0; i < Math.min(15, righe.length) && iTesta < 0; i++) {
                (righe[i] || []).forEach((t, j) => {
                    const n = String(t || '').toUpperCase().replace(/[^A-Z]/g, '');
                    if (cCod < 0 && (n.indexOf('CODICEARTICOLO') === 0 || n === 'CODICE')) { cCod = j; iTesta = i; }
                });
            }
            if (iTesta < 0) { await showCustomAlert('Nel file non trovo la colonna <strong>CODICE ARTICOLO</strong>.', 'Programma', '&#9888;&#65039;'); return; }
            const mesi = [];
            (righe[iTesta] || []).forEach((t, j) => {
                const n = String(t || '').toUpperCase().replace(/[^A-Z]/g, '');
                if (n.indexOf('DESCRIZIONE') === 0) cDes = j;
                else if (n.indexOf('DOVE') === 0 || n.indexOf('DESTINAZIONE') === 0) cDove = j;
                else { const m = orPrgMese(t); if (m) mesi.push({ col: j, m: m.m, anno: m.anno }); }
            });
            if (!mesi.length) { await showCustomAlert('Nel file non trovo le colonne dei <strong>mesi</strong> (es. DICEMBRE 2026).', 'Programma', '&#9888;&#65039;'); return; }
            const gruppi = orRaggruppa();
            const perMese = {};
            const errori = [];
            for (let i = iTesta + 1; i < righe.length; i++) {
                const r = righe[i] || [];
                const cod = orCellaTesto(r[cCod]) || '';
                const descr = cDes >= 0 ? (orCellaTesto(r[cDes]) || '') : '';
                const quante = mesi.map(x => ({ x: x, n: r[x.col] }));
                if (quante.every(q => orVuoto(q.n))) continue;
                if (!cod && !descr) { errori.push('Riga ' + (i + 1) + ': manca il codice'); continue; }
                const g = cod ? gruppi.get(cod) : null;
                if (!g && !descr) { errori.push('Riga ' + (i + 1) + ' (' + orEsc(cod) + '): articolo non trovato e senza descrizione'); continue; }
                const doveTesto = cDove >= 0 ? orCodice(r[cDove]) : '';
                const dest = doveTesto.indexOf('SCORT') === 0 ? 'SCORTE' : doveTesto.indexOf('MAGAZ') === 0 ? 'MAGAZZINO' : (g && !g.a.length && g.s.length ? 'SCORTE' : 'MAGAZZINO');
                const b = g ? (g.a[0] || g.s[0]) : null;
                quante.forEach(q => {
                    if (orVuoto(q.n)) return;
                    const n = orCellaNumero(q.n, 'intero');
                    if (n.errore || !n.v) { if (n.errore) errori.push('Riga ' + (i + 1) + ' (' + orEsc(cod) + '), ' + orPrgMeseTesto(q.x) + ': ' + n.errore); return; }
                    const k = q.x.m + '-' + (q.x.anno || '');
                    if (!perMese[k]) perMese[k] = { m: q.x.m, anno: q.x.anno, righe: [] };
                    perMese[k].righe.push({
                        codice: cod || null, descrizione: (b && b.nome) || descr || null, marca: (b && b.marca_fornitore) || null,
                        articolo_id: g && g.a[0] ? g.a[0].id : null, scorta_id: g && g.s[0] ? g.s[0].id : null,
                        destinazione: dest, quantita: n.v,
                        prezzo: b && b.prezzo_acquisto !== null && b.prezzo_acquisto !== undefined ? b.prezzo_acquisto : null,
                        trovato: !!g
                    });
                });
            }
            const lista = Object.keys(perMese).map(k => perMese[k]).sort((a, b) => ((a.anno || 0) * 12 + a.m) - ((b.anno || 0) * 12 + b.m));
            orPrgPiano = { mesi: lista, errori: errori, nomeFile: file.name };
            orPrgAnteprima();
        } catch (e) {
            await showCustomAlert('Non riesco a leggere il file:<br>' + orEsc(e.message || e), 'Errore', '&#10060;');
        }
    };
    lettore.readAsArrayBuffer(file);
}

function orPrgAnteprima() {
    const p = orPrgPiano;
    if (!p) return;
    const sez = orSezione(orSessione('orSezione'));
    let html = '<p><strong>' + orEsc(p.nomeFile) + '</strong> &rarr; programma <strong>' + orEsc(sez ? sez.nome : '') + '</strong></p>';
    if (!p.mesi.length) html += '<p class="or-xls-errore">Nel file non ci sono quantit&agrave;.</p>';
    else {
        html += '<p class="mac-aiuto">Nasce un ordine per ogni mese, con la data di oggi e le tue iniziali. Gli articoli non trovati entrano con codice e descrizione del file.</p>';
        p.mesi.forEach(x => {
            const pezzi = x.righe.reduce((t, r) => t + r.quantita, 0);
            const nuovi = x.righe.filter(r => !r.trovato).length;
            html += '<details class="or-prg-mese"><summary><strong>CONSEGNA ' + orPrgMeseTesto(x) + '</strong> &middot; ' + x.righe.length + ' righe, ' + pezzi + ' pezzi' +
                (nuovi ? ' &middot; <span class="or-xls-errore">' + nuovi + ' non in magazzino</span>' : '') + '</summary>' +
                x.righe.map(r => '<div class="or-of-riga"><strong>' + r.quantita + '</strong> ' + orEsc(r.codice || '') + ' ' + orEsc(r.descrizione || '') +
                    ' <small>&rarr; ' + (r.destinazione === 'SCORTE' ? 'Scorte' : 'Consumabili e Ricambi') + '</small></div>').join('') + '</details>';
        });
    }
    if (p.errori.length) html += '<div class="or-xls-avviso"><strong>Righe saltate:</strong><br>' + p.errori.join('<br>') + '</div>';
    document.getElementById('or-prg-anteprima').innerHTML = html;
    document.getElementById('or-prg-salva').disabled = !p.mesi.length;
    document.getElementById('or-prg-modal').classList.remove('hidden');
}

function orPrgChiudi() {
    document.getElementById('or-prg-modal').classList.add('hidden');
    orPrgPiano = null;
}

async function orPrgSalva() {
    const p = orPrgPiano;
    const f = orSessione('orFornitore');
    const sez = orSezione(orSessione('orSezione'));
    if (!p || !f || !sez) return;
    const btn = document.getElementById('or-prg-salva');
    btn.disabled = true;
    let ordini = 0, righe = 0;
    try {
        for (const x of p.mesi) {
            const nuovo = { fornitore: f, sezione_id: sez.id, data: orOggiISO(), operatore: orInizialiUtente() || '-',
                consegna: 'CONSEGNA ' + orPrgMeseTesto(x), note: 'DA EXCEL PROGRAMMA', created_by: orUtente(), updated_by: orUtente() };
            const o = await supabaseClient.from('ricambi_of_ordini').insert([nuovo]).select('*').single();
            if (o.error) throw o.error;
            const lista = x.righe.map(r => ({
                fornitore: f, ordine_id: o.data.id, sezione_id: sez.id, articolo_id: r.articolo_id, scorta_id: r.scorta_id,
                codice: r.codice, descrizione: r.descrizione, marca: r.marca, destinazione: r.destinazione, quantita: r.quantita,
                prezzo: r.prezzo, origine: 'EXCEL', created_by: orUtente(), updated_by: orUtente()
            }));
            const ins = await supabaseClient.from('ricambi_of_righe').insert(lista);
            if (ins.error) throw ins.error;
            ordini++; righe += lista.length;
        }
    } catch (e) {
        await showCustomAlert('Errore dopo ' + ordini + ' ordini:<br>' + orEsc(e.message || e), 'Programma', '&#10060;');
    }
    btn.disabled = false;
    orPrgChiudi();
    await orLibroCarica();
    if (ordini) await showCustomAlert('Creati <strong>' + ordini + '</strong> ordini (' + righe + ' righe) nel programma ' + orEsc(sez.nome) + '.', 'Programma', '&#10004;');
}

document.addEventListener('click', function (e) {
    const sez = document.getElementById('section-ordini-ricambi');
    if (!sez || !sez.contains(e.target)) return;
    const t = e.target.closest('[data-or-azione="prg-modello"],[data-or-azione="prg-carica"]');
    if (!t) return;
    if (t.dataset.orAzione === 'prg-modello') orPrgScaricaModello();
    else orPrgScegliFile();
});

window.orPrgLeggiFile = orPrgLeggiFile;
window.orPrgChiudi = orPrgChiudi;
window.orPrgSalva = orPrgSalva;
