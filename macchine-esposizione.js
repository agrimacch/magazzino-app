// ========================================
// MACCHINE IN CONTO ESPOSIZIONE (v8.4.0) - Inventario Macchine
// ----------------------------------------
// Macchine nostre (IN CASA, senza cliente) messe in esposizione presso collaboratori / altri negozi.
// - Restano NOSTRE: contano nell'inventario e nel valore di magazzino.
// - NON sono disponibili alla vendita (ordini clienti, set, badge del listino le escludono).
// - Nel quaderno: quadratino GIALLO con "c/o NOME".
// Collaboratori: elenco fisso che si compila man mano (tabella macchine_collaboratori).
// Azioni: Manda in esposizione / Rientrata / Venduta dal collaboratore (la macchina esce dal magazzino
// come CONSEGNATA al collaboratore e si propone di mandargliene un'altra uguale).
// Colonne macchine_pezzi.esposizione_id / esposizione_dal (supabase/macchine-esposizione.sql).
// Il DDT si fa a parte (gestionale).
// ========================================

let macCollaboratori = [];       // { id, nome, note }
let macEspPronto = false;        // false = script supabase/macchine-esposizione.sql non eseguito

async function macEspCarica() {
    const { data, error } = await supabaseClient.from('macchine_collaboratori').select('*').order('nome');
    if (error) {
        macEspPronto = false;
        macCollaboratori = [];
        console.log('Collaboratori non caricati (manca supabase/macchine-esposizione.sql?):', error.message);
        return;
    }
    macCollaboratori = data || [];
    macEspPronto = true;
    macCollabCollegaCreati();   // v8.14.2
    // v8.19.0: sconti / ordini collaboratori e documenti insieme (prima uno dopo l'altro)
    await Promise.all([
        typeof macClCarica === 'function' ? macClCarica() : Promise.resolve(),   // sconti collaboratori (macchine-collab-listino.js)
        typeof macEdCarica === 'function' ? macEdCarica() : Promise.resolve()    // documenti (macchine-esposizione-doc.js)
    ]);
    if (typeof macEdAggiornaBadge === 'function') macEdAggiornaBadge();   // pallino: documenti + ordini collaboratori
}

function macEspCollaboratore(id) { return macCollaboratori.find(c => c.id === id) || null; }
function macEspGiorni(dal) {
    if (!dal) return null;
    const d = new Date(String(dal).slice(0, 10) + 'T00:00:00');
    return Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000));
}
function macEspOggi() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
// v8.15.1: nel quaderno solo il nome del collaboratore (senza " - PAESE"), abbreviato se lungo
function macEspNomeBreve(p) {
    let nome = macEspNome(p);
    const i = nome.lastIndexOf(' - ');
    if (i > 0) nome = nome.slice(0, i);
    return nome.length > 16 ? nome.slice(0, 15).trim() + '.' : nome;
}
function macEspDisponibili(articoloId) {
    return macPezzi.filter(p => p.stato === 'IN_CASA' && !p.cliente && !macInEsposizione(p) && (!articoloId || p.articolo_id === articoloId));
}
function macEspNetto(p) {
    if (p.netto_carico !== null && p.netto_carico !== undefined) return Number(p.netto_carico);
    const a = macArticolo(p.articolo_id);
    return a && a.netto_1 !== null && a.netto_1 !== undefined ? Number(a.netto_1) : 0;
}
function macEspAvvisoSql() {
    showCustomAlert('Per le macchine in conto esposizione esegui su Supabase lo script <strong>supabase/macchine-esposizione.sql</strong>.', 'Esposizione', '&#8505;&#65039;');
}

// ---------- Azioni ----------
async function macEspAggiorna(p, agg, log) {
    const adesso = new Date().toISOString();
    agg.updated_at = adesso;
    agg.updated_by = macUtente();
    const { error } = await supabaseClient.from('macchine_pezzi').update(agg).eq('id', p.id);
    if (error) throw error;
    const prima = p.stato;
    Object.assign(p, agg);
    await macRegistra([Object.assign({
        pezzo_id: p.id, articolo_id: p.articolo_id, stato_prima: prima, stato_dopo: p.stato,
        cliente: p.cliente || null, matricola: p.matricola || null, netto: p.netto_carico
    }, log)]);
}

async function macEspManda(pezzoId, collId, dal) {
    const p = macPezzi.find(x => x.id === pezzoId);
    const c = macEspCollaboratore(collId);
    if (!p || !c) return false;
    if (p.stato !== 'IN_CASA' || p.cliente || macInEsposizione(p)) {
        await showCustomAlert('Questa macchina non &egrave; disponibile: si mandano in esposizione solo le macchine in casa senza cliente.', 'Esposizione', '&#9888;&#65039;');
        return false;
    }
    try {
        await macEspAggiorna(p, { esposizione_id: c.id, esposizione_dal: dal || macEspOggi() },
            { tipo: 'ESPOSIZIONE', dettaglio: 'IN CONTO ESPOSIZIONE PRESSO ' + c.nome + ' DAL ' + macDataCorta(dal || macEspOggi()) });
    } catch (err) {
        console.error('Errore esposizione:', err);
        await showCustomAlert('Errore:<br>' + macEsc(err.message) + (/esposizione/i.test(err.message) ? '<br><br>Esegui su Supabase <strong>supabase/macchine-esposizione.sql</strong>.' : ''), 'Errore', '&#10060;');
        return false;
    }
    return true;
}

async function macEspRientra(pezzoId) {
    const p = macPezzi.find(x => x.id === pezzoId);
    if (!macInEsposizione(p)) return;
    const nome = macEspNome(p);
    if (!window.confirm('La ' + macNome(macArticolo(p.articolo_id)) + (p.matricola ? ' (matr. ' + p.matricola + ')' : '') + ' e\' rientrata da ' + nome + '?\n\nTorna disponibile in negozio.')) return;
    try {
        await macEspAggiorna(p, { esposizione_id: null, esposizione_dal: null }, { tipo: 'ESPOSIZIONE', dettaglio: 'RIENTRATA DA ' + nome + ' - TORNA DISPONIBILE' });
        if (typeof macEdPezzoChiuso === 'function') await macEdPezzoChiuso(p.id, 'RIENTRATA');
    } catch (err) {
        await showCustomAlert('Errore:<br>' + macEsc(err.message), 'Errore', '&#10060;');
        return;
    }
    macEspDopo();
}

// Venduta dal collaboratore: si apre il nuovo ordine cliente intestato a lui (cliente EASY) con la macchina
// gia' dentro e il suo prezzo; esce dal conto esposizione quando si salva l'ordine (macchine-esposizione-doc.js).
// Prima (fino alla v8.14) la macchina veniva segnata CONSEGNATA senza ordine: macEspVendutaSenzaOrdine.
async function macEspVenduta(pezzoId) {
    const p = macPezzi.find(x => x.id === pezzoId);
    if (!macInEsposizione(p)) return;
    if (typeof macEdVendi === 'function') {
        const r = typeof macEdRigaDiPezzo === 'function' ? macEdRigaDiPezzo(p.id) : null;
        macEdVendi([p.id], [], p.esposizione_id, r ? r.doc_id : null);
        return;
    }
    return macEspVendutaSenzaOrdine(pezzoId);
}

async function macEspVendutaSenzaOrdine(pezzoId) {
    const p = macPezzi.find(x => x.id === pezzoId);
    if (!macInEsposizione(p)) return;
    const c = macEspCollaboratore(p.esposizione_id);
    const nome = c ? c.nome : macEspNome(p);
    const a = macArticolo(p.articolo_id);
    if (!window.confirm(nome + ' ha venduto la ' + macNome(a) + (p.matricola ? ' (matr. ' + p.matricola + ')' : '') + '?\n\n' +
        'Esce dal nostro magazzino (consegnata a ' + nome + ').')) return;
    const adesso = new Date().toISOString();
    try {
        await macEspAggiorna(p, { stato: 'CONSEGNATA', cliente: nome, data_consegna: adesso, esposizione_id: null, esposizione_dal: null },
            { tipo: 'ESPOSIZIONE', dettaglio: 'VENDUTA DA ' + nome + ' (CONTO ESPOSIZIONE) - CONSEGNATA' });
    } catch (err) {
        await showCustomAlert('Errore:<br>' + macEsc(err.message), 'Errore', '&#10060;');
        return;
    }
    // Rimpiazzo: un'altra uguale disponibile (la piu' vecchia)
    const libere = macEspDisponibili(p.articolo_id).sort((x, y) => String(x.data_carico || '').localeCompare(String(y.data_carico || '')) || x.id - y.id);
    if (c && libere.length) {
        const r = libere[0];
        if (window.confirm('Mandare a ' + nome + ' un\'altra ' + macNome(a) + ' al suo posto?\n\n' +
            'In casa ne hai ' + libere.length + ' disponibil' + (libere.length === 1 ? 'e' : 'i') + (r.matricola ? ' (proposta: matr. ' + r.matricola + ')' : '') + '.')) {
            await macEspManda(r.id, c.id, macEspOggi());
        }
    } else if (c) {
        await showCustomAlert('Venduta. Non ci sono altre ' + macEsc(macNome(a)) + ' disponibili da mandare a ' + macEsc(nome) + '.', 'Esposizione', '&#8505;&#65039;');
    }
    macEspDopo();
}

// Dopo un'azione: ridisegno quello che e' aperto
function macEspDopo() {
    if (typeof macChiudiPezzo === 'function' && !document.getElementById('mac-pezzo-modal').classList.contains('hidden')) macChiudiPezzo();
    if (typeof macRenderTutto === 'function') macRenderTutto();
    if (typeof listinoRidisegnaSezioniCollegate === 'function') listinoRidisegnaSezioniCollegate();
    if (typeof macEdDopoAzione === 'function') macEdDopoAzione();
}

// ---------- Riquadro nella finestra della macchina ----------
function macEspRenderBox(p) {
    const box = document.getElementById('mac-pezzo-esp');
    if (!box) return;
    if (!p || p.stato !== 'IN_CASA' || p.cliente) { box.innerHTML = ''; box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    if (!macEspPronto) {
        box.innerHTML = '<div class="mac-esp-box"><strong>&#128993; Conto esposizione</strong><p class="mac-aiuto">Esegui su Supabase <strong>supabase/macchine-esposizione.sql</strong> per usarlo.</p></div>';
        return;
    }
    if (macInEsposizione(p)) {
        const g = macEspGiorni(p.esposizione_dal);
        box.innerHTML = '<div class="mac-esp-box mac-esp-attiva"><strong><span class="mac-quadro st-esposizione"></span> In conto esposizione presso ' + macEsc(macEspNome(p)) + '</strong>' +
            '<div class="mac-aiuto">' + (p.esposizione_dal ? 'dal ' + macDataCorta(p.esposizione_dal) + (g !== null ? ' (' + g + (g === 1 ? ' giorno' : ' giorni') + ')' : '') : '') +
                ' &middot; resta nostra, non &egrave; disponibile alla vendita</div>' +
            '<div class="mac-esp-azioni">' +
                '<button type="button" class="btn-back mac-btn-piccolo" onclick="macEspRientra(' + p.id + ')">&#8617;&#65039; Rientrata</button>' +
                '<button type="button" class="btn-primary mac-btn-piccolo" onclick="macEspVenduta(' + p.id + ')">&#129534; Venduta dal collaboratore</button>' +
            '</div></div>';
        return;
    }
    // v8.15.1: si manda SEMPRE con un documento (nuovo, o aggiunta a un documento aperto)
    const aperti = (typeof macEdPronto !== 'undefined' && macEdPronto) ? macEdDocs.filter(macEdApertoDoc) : [];
    box.innerHTML = '<div class="mac-esp-box"><strong>&#128993; Manda in conto esposizione</strong>' +
        (typeof macEdNuovo !== 'function' || !macEdPronto
            ? '<p class="mac-aiuto">Esegui su Supabase <strong>supabase/esposizione-documenti.sql</strong> per i documenti di conto esposizione.</p>'
            : '<div class="mac-esp-azioni">' +
                '<button type="button" class="btn-primary mac-btn-piccolo" onclick="macEspNuovoDocConPezzo(' + p.id + ')">&#128196; Nuovo documento</button>' +
              '</div>' +
              (aperti.length
                ? '<div class="mac-esp-form"><select id="mac-esp-doc">' + aperti.map(d => '<option value="' + d.id + '">N. ' + macEdNumero(d) + ' - ' + macEsc(macEdNomeDest(d)) + '</option>').join('') + '</select>' +
                  '<button type="button" class="btn-back mac-btn-piccolo" onclick="macEspAggiungiADoc(' + p.id + ')">&#10133; Aggiungi al documento</button></div>'
                : '')) +
        '</div>';
}

function macEspNuovoDocConPezzo(pezzoId) {
    const p = macPezzi.find(x => x.id === pezzoId);
    if (!p) return;
    if (typeof macChiudiPezzo === 'function') macChiudiPezzo();
    macEdNuovo();
    if (macEdForm) macEdAggiungiPezzo(p);
}

function macEspAggiungiADoc(pezzoId) {
    const p = macPezzi.find(x => x.id === pezzoId);
    const sel = document.getElementById('mac-esp-doc');
    if (!p || !sel || !sel.value) return;
    if (typeof macChiudiPezzo === 'function') macChiudiPezzo();
    macEdAggiungiRighe(Number(sel.value));
    if (macEdForm) macEdAggiungiPezzo(p);
}

function macEspOpzioniCollaboratori() {
    return '<option value="">- collaboratore -</option>' + macCollaboratori.map(c => '<option value="' + c.id + '">' + macEsc(c.nome) + '</option>').join('');
}

async function macEspMandaDaFinestra(pezzoId) {
    const coll = Number(document.getElementById('mac-esp-coll').value);
    const dal = document.getElementById('mac-esp-dal').value || macEspOggi();
    if (!coll) { await showCustomAlert('Scegli il collaboratore.', 'Esposizione', '&#9888;&#65039;'); return; }
    if (await macEspManda(pezzoId, coll, dal)) macEspDopo();
}

// ---------- Collaboratori (v8.14.2: sono clienti di EASY) ----------
let macCollabSelect = null;   // tendina da aggiornare dopo la scelta

function macEspNuovoCollaboratore(selectId) {
    if (!macEspPronto) { macEspAvvisoSql(); return; }
    macCollabSelect = selectId || null;
    document.getElementById('mac-collab-cerca').value = '';
    document.getElementById('mac-collab-modal').classList.remove('hidden');
    setTimeout(() => document.getElementById('mac-collab-cerca').focus(), 50);
}

function macCollabChiudi() {
    document.getElementById('mac-collab-modal').classList.add('hidden');
}

// Nome del collaboratore = nome EASY + paese (come prima: "ROSSI GARDEN - MIRANO")
function macCollabNome(nome, citta) {
    return listinoPulisciTesto([nome, citta].filter(Boolean).join(' - ')) || '';
}

// Cliente EASY scelto
async function macCollabDaEasy(c) {
    macCollabChiudi();
    const gia = macCollaboratori.find(x => x.easy_anagrafica_id === c.id);
    if (gia) { macCollabScelto(gia); return; }
    await macCollabSalva({ nome: macCollabNome(anaNome(c), c.citta), easy_anagrafica_id: c.id });
}

// Cliente nuovo: richiesta di crearlo in EASY (il collegamento arriva quando EASY l'ha creato)
function macCollabNuovoEasy(testo) {
    macCollabChiudi();
    if (typeof anaNuovoClienteEasy !== 'function') return;
    anaNuovoClienteEasy({
        valori: { ragione_sociale: testo || '', via: '', cap: '', citta: '', provincia: '', codice_fiscale: '', partita_iva: '',
            telefono1: '', telefono2: '', email: '', pec: '' },
        onCreato: (riga, dati) => macCollabSalva({ nome: macCollabNome(dati.ragione_sociale, dati.citta), easy_richiesta_id: riga.id }),
        onUsa: macCollabDaEasy
    });
}

async function macCollabSalva(campi) {
    const doppio = macCollaboratori.find(x => x.nome === campi.nome);
    if (doppio) {
        // stesso nome gia' in elenco (es. inserito a mano prima): lo collego a EASY
        const agg = {};
        if (campi.easy_anagrafica_id && !doppio.easy_anagrafica_id) agg.easy_anagrafica_id = campi.easy_anagrafica_id;
        if (campi.easy_richiesta_id && !doppio.easy_anagrafica_id) agg.easy_richiesta_id = campi.easy_richiesta_id;
        if (Object.keys(agg).length) {
            const { error } = await supabaseClient.from('macchine_collaboratori').update(agg).eq('id', doppio.id);
            if (!error) Object.assign(doppio, agg);
        }
        macCollabScelto(doppio);
        return;
    }
    const { data, error } = await supabaseClient.from('macchine_collaboratori').insert([Object.assign({ created_by: macUtente() }, campi)]).select('*').single();
    if (error) {
        await showCustomAlert('Errore:<br>' + macEsc(error.message) +
            (/easy_/.test(error.message || '') ? '<br><br>Esegui prima su Supabase lo script <strong>supabase/collaboratori-easy.sql</strong>.' : ''), 'Collaboratori', '&#10060;');
        return;
    }
    macCollabAggiungiInElenco(data);
}

function macCollabScelto(c) {
    const sel = macCollabSelect ? document.getElementById(macCollabSelect) : null;
    if (sel) { sel.innerHTML = macEspOpzioniCollaboratori(); sel.value = String(c.id); }
}

// Collaboratori creati in EASY nel frattempo: li collego al cliente EASY (dalla richiesta, stato CREATO)
async function macCollabCollegaCreati() {
    const attesa = macCollaboratori.filter(c => c.easy_richiesta_id && !c.easy_anagrafica_id);
    if (!attesa.length) return;
    const { data } = await supabaseClient.from('easy_coda').select('id,stato,idanagrafiche').in('id', attesa.map(c => c.easy_richiesta_id));
    for (const r of data || []) {
        if (r.stato !== 'CREATO' || !r.idanagrafiche) continue;
        const c = attesa.find(x => x.easy_richiesta_id === r.id);
        const { error } = await supabaseClient.from('macchine_collaboratori').update({ easy_anagrafica_id: r.idanagrafiche }).eq('id', c.id);
        if (!error) c.easy_anagrafica_id = r.idanagrafiche;
    }
}

function macCollabAggiungiInElenco(data) {
    macCollaboratori.push(data);
    macCollaboratori.sort((a, b) => listinoConfronta(a.nome, b.nome));
    macCollabScelto(data);
    if ((macSessione('macchineTab') || '') === 'esposizione') macEspRender();
}

async function macEspRinomina(id) {
    const c = macEspCollaboratore(id);
    if (!c) return;
    const nome = listinoPulisciTesto(window.prompt('Nuovo nome per ' + c.nome + ':', c.nome) || '');
    if (!nome || nome === c.nome) return;
    const { error } = await supabaseClient.from('macchine_collaboratori').update({ nome: nome }).eq('id', id);
    if (error) { await showCustomAlert('Errore:<br>' + macEsc(error.message), 'Collaboratori', '&#10060;'); return; }
    c.nome = nome;
    macRenderTutto();
}

async function macEspElimina(id) {
    const c = macEspCollaboratore(id);
    if (!c) return;
    if (macPezzi.some(p => p.esposizione_id === id)) {
        await showCustomAlert(macEsc(c.nome) + ' ha ancora macchine in esposizione: falle prima rientrare.', 'Collaboratori', '&#9888;&#65039;');
        return;
    }
    if (!window.confirm('Togliere ' + c.nome + ' dall\'elenco dei collaboratori?')) return;
    const { error } = await supabaseClient.from('macchine_collaboratori').delete().eq('id', id);
    if (error) { await showCustomAlert('Errore:<br>' + macEsc(error.message), 'Collaboratori', '&#10060;'); return; }
    macCollaboratori = macCollaboratori.filter(x => x.id !== id);
    macEspRender();
}

// ---------- Scheda "Esposizione" ----------
function macEspRender() {
    const box = document.getElementById('mac-esp-contenuto');
    if (!box) return;
    if (!macEspPronto) {
        box.innerHTML = '<div class="card"><p>&#8505;&#65039; Per le macchine in conto esposizione esegui su Supabase lo script <strong>supabase/macchine-esposizione.sql</strong>, poi ricarica la pagina.</p></div>';
        return;
    }
    const inEsp = macPezzi.filter(macInEsposizione);
    const valore = inEsp.reduce((t, p) => t + macEspNetto(p), 0);
    let html = '<div class="card mac-esp-testa">' +
        '<div class="mac-esp-tot"><span class="mac-quadro st-esposizione"></span><div><strong>' + inEsp.length + '</strong> macchine in conto esposizione' +
            ' &middot; valore <strong>' + macEuro(valore) + '</strong> <small>(gi&agrave; compreso nel valore di magazzino)</small></div></div>' +
        '<p class="mac-aiuto">Restano nostre e contano in magazzino, ma <strong>non sono disponibili</strong> alla vendita. ' +
            'Si mandano con un <strong>documento</strong> (scadenza, DDT, PDF e firma). Quando il collaboratore ne vende una: <strong>Venduta</strong> &rarr; si fa l\'ordine cliente a suo nome, con il suo prezzo.</p>' +
        // v8.15.0: si manda in esposizione con un DOCUMENTO (scadenza, rif. DDT, PDF e firma)
        '<div class="mac-esp-form">' +
            '<button type="button" class="btn-primary mac-btn-piccolo" onclick="macEdNuovo()">&#128196; Nuovo documento di conto esposizione</button>' +
        '</div>' +
        (typeof macClHtmlTesta === 'function' ? macClHtmlTesta() : '') +   // v8.17.0: listino collaboratori e sconto standard
    '</div>' +
    (typeof macEdHtmlElenco === 'function' ? macEdHtmlElenco() : '') +
    (typeof macClHtmlOrdini === 'function' ? macClHtmlOrdini() : '');   // Fase D: ordini dei collaboratori

    if (!macCollaboratori.length) {
        html += '<p class="mac-aiuto">Nessun collaboratore ancora: aggiungilo con <strong>&#10133; Nuovo collaboratore</strong>.</p>' + macEspHtmlNuovoColl();
        box.innerHTML = html;
        return;
    }
    macCollaboratori.forEach(c => {
        const lista = inEsp.filter(p => p.esposizione_id === c.id)
            .sort((x, y) => String(x.esposizione_dal || '').localeCompare(String(y.esposizione_dal || '')));
        html += '<div class="card mac-esp-coll">' +
            '<div class="mac-esp-coll-testa"><strong>&#127978; ' + macEsc(c.nome) + '</strong>' +
                '<span>' + lista.length + (lista.length === 1 ? ' macchina' : ' macchine') + (lista.length ? ' &middot; ' + macEuro(lista.reduce((t, p) => t + macEspNetto(p), 0)) : '') + '</span>' +
                '<span class="mac-esp-coll-az">' +
                    (typeof macClHtmlScontoColl === 'function' ? macClHtmlScontoColl(c) : '') +
                    (typeof macClHtmlLinkColl === 'function' ? macClHtmlLinkColl(c) : '') +
                    (c.easy_anagrafica_id ? '<small class="mac-esp-easy">EASY n. ' + c.easy_anagrafica_id + '</small>'
                        : c.easy_richiesta_id ? '<small class="mac-esp-easy">nuovo in EASY</small>'
                        : '<button type="button" class="mac-link" onclick="macEspRinomina(' + c.id + ')">&#9997;&#65039; nome</button>') +
                    (lista.length ? '' : '<button type="button" class="mac-link" onclick="macEspElimina(' + c.id + ')">&#128465; togli</button>') +
                '</span></div>' +
            (lista.length ? lista.map(p => {
                const a = macArticolo(p.articolo_id);
                const g = macEspGiorni(p.esposizione_dal);
                return '<div class="mac-esp-riga">' +
                    '<button type="button" class="mac-esp-nome" data-pezzo="' + p.id + '"><span class="mac-quadro st-esposizione"></span>' +
                        '<span>' + (a ? macNomeHtml(a) : 'ARTICOLO ' + p.articolo_id) + (p.matricola ? ' <small>matr. ' + macEsc(p.matricola) + '</small>' : '') + '</span></button>' +
                    '<span class="mac-esp-dal">' + (p.esposizione_dal ? 'dal ' + macDataCorta(p.esposizione_dal) : '') + (g !== null ? ' &middot; ' + g + ' gg' : '') +
                        (function () {   // v8.15.0: documento e scadenza
                            const r = typeof macEdRigaDiPezzo === 'function' ? macEdRigaDiPezzo(p.id) : null;
                            const d = r ? macEdDoc(r.doc_id) : null;
                            return d ? ' &middot; <a href="#" class="mac-ed-link" onclick="macEdApriDettaglio(' + d.id + ');return false;">doc. ' + macEdNumero(d) + '</a> ' + macEdScadenzaHtml(d) : '';
                        })() + '</span>' +
                    '<span class="mac-esp-azioni">' +
                        '<button type="button" class="btn-back mac-btn-piccolo" onclick="macEspRientra(' + p.id + ')" title="Rientrata in negozio">&#8617;&#65039; Rientrata</button>' +
                        '<button type="button" class="btn-primary mac-btn-piccolo" onclick="macEspVenduta(' + p.id + ')" title="Venduta dal collaboratore">&#129534; Venduta</button>' +
                    '</span></div>';
            }).join('') : '<p class="mac-aiuto">Nessuna macchina in esposizione.</p>') +
        '</div>';
    });
    box.innerHTML = html + macEspHtmlNuovoColl();
}

// v8.15.1: "Nuovo collaboratore" in fondo all'elenco dei collaboratori
function macEspHtmlNuovoColl() {
    return '<div class="mac-esp-nuovo-coll"><button type="button" class="mac-link" onclick="macEspNuovoCollaboratore(null)">&#10133; Nuovo collaboratore</button></div>';
}

async function macEspMandaDaScheda() {
    const coll = Number(document.getElementById('mac-esp-t-coll').value);
    const pezzo = Number(document.getElementById('mac-esp-t-pezzo').value);
    const dal = document.getElementById('mac-esp-t-dal').value || macEspOggi();
    if (!coll || !pezzo) { await showCustomAlert('Scegli il collaboratore e la macchina.', 'Esposizione', '&#9888;&#65039;'); return; }
    if (await macEspManda(pezzo, coll, dal)) {
        macEspRender();
        const sel = document.getElementById('mac-esp-t-coll');
        if (sel) sel.value = String(coll);   // resta scelto, per mandarne altre allo stesso
    }
}

// Clic su una macchina della scheda: apre la sua finestra
document.addEventListener('DOMContentLoaded', () => {
    const box = document.getElementById('mac-esp-contenuto');
    if (box) box.addEventListener('click', e => {
        const b = e.target.closest('.mac-esp-nome[data-pezzo]');
        if (b && typeof macApriPezzo === 'function') macApriPezzo(Number(b.dataset.pezzo));
    });
});

// v8.14.2: ricerca dei clienti EASY nella finestra "Nuovo collaboratore"
window.macCollabChiudi = macCollabChiudi;
document.addEventListener('DOMContentLoaded', () => {
    if (typeof anaCollega !== 'function' || !document.getElementById('mac-collab-cerca')) return;
    anaCollega({
        input: 'mac-collab-cerca',
        onScelta: macCollabDaEasy,
        azioni: (testo) => [
            { html: '&#10133; <strong>Nuovo cliente</strong>' + (testo ? ' &quot;' + macEsc(testo.toUpperCase()) + '&quot;' : '') + ' <small>(lo crea in EASY)</small>', onClick: macCollabNuovoEasy }
        ]
    });
});
