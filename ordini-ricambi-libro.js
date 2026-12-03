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
    orLibroCaricato = true;
    orLibroRender();
}

// ------------------------------------------------------------
// DATI DI COMODO
// ------------------------------------------------------------
function orDaOrdinare(fornitore, sezioneId) {
    return orRighe.filter(r => !r.ordine_id && r.fornitore === fornitore &&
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
    orRighe.forEach(r => { tutti.add(r.fornitore); if (!r.ordine_id) conta[r.fornitore] = (conta[r.fornitore] || 0) + 1; });
    orOrdini.forEach(o => tutti.add(o.fornitore));
    orSezioni.forEach(s => tutti.add(s.fornitore));
    const aperto = orSessione('orFornitore');
    if (aperto) tutti.add(aperto);
    return { lista: Array.from(tutti).filter(Boolean).sort((a, b) => a.localeCompare(b, 'it')), conta: conta };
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
        fornitore = pag.lista.find(f => pag.conta[f]) || pag.lista[0] || '';
        if (fornitore) orSessione('orFornitore', fornitore);
    }

    const riep = document.getElementById('or-riepilogo');
    if (riep) {
        const daFare = pag.lista.filter(f => pag.conta[f]);
        riep.innerHTML = daFare.length
            ? '&#128276; Da ordinare: ' + daFare.map(f => '<button type="button" class="om-riep-marchio" data-or-fornitore="' + orEsc(f) + '">' + orEsc(f) + ' <span>' + pag.conta[f] + '</span></button>').join(' ')
            : '&#9989; Niente da ordinare.';
    }

    const colori = typeof macColoriDivisori === 'function' ? macColoriDivisori(pag.lista) : {};
    divisori.innerHTML = pag.lista.map(f =>
        '<button type="button" class="mac-divisorio' + (f === fornitore ? ' active' : '') + '" data-or-fornitore="' + orEsc(f) + '"' +
            (colori[f] ? ' style="' + colori[f] + '"' : '') + '>' +
            '<span>' + orEsc(f) + '</span>' + (pag.conta[f] ? '<span class="om-badge">' + pag.conta[f] + '</span>' : '') + '</button>'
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

    let html = '<div class="om-testa"><h3 class="mac-evidenziatore">&#127970; ' + orEsc(fornitore) + '</h3></div>';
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
            '<div class="om-sez-azioni"><button type="button" class="btn-back mac-btn-piccolo" data-or-azione="modifica-programma">&#9997;&#65039; Programma</button></div>' +
        '</div>' +
        '<p class="mac-aiuto">Programma con consegne programmate: aggiungi gli articoli, spunta quelli di una consegna e <strong>Segna come ordinate</strong> ' +
            'scrivendo la consegna (es. CONSEGNA DICEMBRE 2026). Gli ordini sono in ordine di consegna.</p>';
    }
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
    const t = e.target.closest('[data-or-fornitore],[data-or-sezione],[data-or-azione],[data-or-of],[data-or-togli],[data-or-dest],[data-or-tab]');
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
    if (t.dataset.orTogli) { orTogliRiga(Number(t.dataset.orTogli)); return; }
    if (t.dataset.orDest) { orCambiaDestinazione(Number(t.dataset.orDest)); return; }
    const az = t.dataset.orAzione;
    if (az === 'aggiungi') orApriAggiungi();
    else if (az === 'segna') orApriSegna();
    else if (az === 'sposta') orSpostaDaOrdinare();
    else if (az === 'nuovo-programma') orApriProgramma(null);
    else if (az === 'modifica-programma') orApriProgramma(orSezione(orSessione('orSezione')));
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
    document.getElementById('or-of-righe').innerHTML = orRigheOrdine(of).map(r => '<div class="or-of-riga"><strong>' + r.quantita + '</strong> ' + orDescrizioneHtml(r) +
        ' <small>&rarr; ' + (r.destinazione === 'SCORTE' ? 'Scorte' : 'Consumabili e Ricambi') + '</small></div>').join('') || '<p class="mac-aiuto">Nessuna riga.</p>';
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
