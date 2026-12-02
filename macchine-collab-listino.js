// ========================================
// LISTINO COLLABORATORI (Fase C conto esposizione) - Inventario Macchine
// ----------------------------------------
// Prezzo collaboratore = prezzo di vendita del Listino Agrimacch meno lo sconto del collaboratore:
//   - PROMO se c'e' e non e' scaduta, altrimenti VENDITA NO PROMO, altrimenti LISTINO (come negli ordini clienti)
//   - PROMO MANTENUTA: fino a una data scelta il collaboratore paga il prezzo PROMO (meno lo sconto) anche se
//     la promo al pubblico e' finita (il prezzo al pubblico torna quello no promo e lui lo vede).
//   - sconto e "promo mantenuta fino al": quelli del collaboratore (macchine_collaboratori.sconto / promo_fino)
//     oppure gli STANDARD per tutti (impostazioni_azienda.sconto_collaboratori / promo_coll_fino).
//     Li cambiano admin e operatori FB e DZ (funzione collab_puo_sconti su Supabase).
// Prezzi IVA compresa (come il listino); nel listino e nell'Excel c'e' anche IVA esclusa (/1.22).
// Usato da: "Venduta" del conto esposizione (il prezzo dell'ordine e' gia' quello del collaboratore),
// finestra "Listino collaboratori" con download Excel da mandare al collaboratore.
// SQL: supabase/collaboratori-listino.sql
// ========================================

let macClScontoBase = null;     // sconto standard (%), null = non impostato
let macClPromoFinoBase = null;  // promo mantenuta per tutti fino al (YYYY-MM-DD), null = no
let macClPronto = false;        // false = script SQL non eseguito
let macClPuoSconti = false;     // admin, FB, DZ
let macClScontiPer = null;      // finestra sconti: null = standard, oppure id del collaboratore
let macClCollScelto = '';       // collaboratore scelto nella finestra ('' = sconto standard)

const MAC_CL_IVA = 1.22;
const MAC_CL_MAX_RIGHE = 400;

async function macClCarica() {
    try {
        // v8.19.0: le quattro letture insieme (prima una dopo l'altra); ordini e articoli gestiscono da soli i loro errori
        const [imp, puo] = await Promise.all([
            supabaseClient.from('impostazioni_azienda').select('sconto_collaboratori,promo_coll_fino').eq('id', 1).maybeSingle(),
            supabaseClient.rpc('collab_puo_sconti'),
            macClCaricaOrdini(),     // Fase D
            macClCaricaVisibili()    // articoli visibili a un collaboratore
        ]);
        const { data, error } = imp;
        if (error) throw error;
        macClScontoBase = data && data.sconto_collaboratori !== null && data.sconto_collaboratori !== undefined ? Number(data.sconto_collaboratori) : null;
        macClPromoFinoBase = data && data.promo_coll_fino ? String(data.promo_coll_fino).slice(0, 10) : null;
        macClPronto = macCollaboratori.length === 0 || Object.prototype.hasOwnProperty.call(macCollaboratori[0], 'promo_fino');
        macClPuoSconti = !puo.error && !!puo.data;
    } catch (err) {
        macClPronto = false;
        macClScontoBase = null;
        console.log('Listino collaboratori non disponibile (manca supabase/collaboratori-listino.sql?):', err.message || err);
    }
}

function macClAdmin() { return macClPuoSconti; }   // nome vecchio: ora = admin, FB, DZ

function macClScontoDi(coll) {
    if (coll && coll.sconto !== null && coll.sconto !== undefined && coll.sconto !== '') return Number(coll.sconto);
    return macClScontoBase;
}

function macClTon(n) { return Math.round(n * 100) / 100; }

// "Promo mantenuta fino al" del collaboratore (o lo standard); null = nessuna
function macClPromoFinoDi(coll) {
    if (coll && coll.promo_fino) return String(coll.promo_fino).slice(0, 10);
    return macClPromoFinoBase;
}
function macClPromoMantenuta(coll) {
    const fino = macClPromoFinoDi(coll);
    return !!fino && fino >= macEspOggi();
}
function macClDataIt(iso) {
    const p = String(iso || '').slice(0, 10).split('-');
    return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : String(iso || '');
}
function macClNum(v) {
    if (v === null || v === undefined || v === '') return null;
    const s = String(v).trim();
    return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

// { prezzo, promo, scadenza } del prezzo di vendita al pubblico (IVA compresa)
function macClPubblico(a) {
    if (!a) return null;
    const num = v => {
        if (v === null || v === undefined || v === '') return null;
        const s = String(v).trim();
        return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
    };
    const promo = num(a.vendita_promo);
    const finita = promo !== null && listinoPromoScaduta(a.scadenza_promo);
    if (promo !== null && !finita) return { prezzo: promo, promo: true, scadenza: a.scadenza_promo || '' };
    const noPromo = num(a.vendita_no_promo);
    const listino = num(a.listino);
    const prezzo = noPromo !== null ? noPromo : listino;
    if (prezzo === null) return null;
    // promoFinita: la promo c'era ma e' scaduta (il collaboratore deve saperlo)
    return { prezzo: prezzo, promo: false, scadenza: '', promoFinita: finita ? (a.scadenza_promo || 'SI') : '' };
}

// Prezzo di partenza del collaboratore: { prezzo, mantenuta } (mantenuta = promo scaduta ma tenuta per lui)
function macClBaseColl(a, coll) {
    const p = macClPubblico(a);
    if (p && p.promoFinita && macClPromoMantenuta(coll)) {
        const promo = macClNum(a.vendita_promo);
        if (promo !== null) return { prezzo: promo, mantenuta: true };
    }
    return p ? { prezzo: p.prezzo, mantenuta: false } : null;
}

// Prezzo del collaboratore IVA compresa (null = manca il prezzo o lo sconto)
function macClPrezzo(a, coll) {
    const b = macClBaseColl(a, coll);
    const sconto = macClScontoDi(coll);
    if (!b || sconto === null || isNaN(sconto)) return null;
    return macClTon(b.prezzo * (1 - sconto / 100));
}

// "PROMO fino al 30/11/2026" se la scadenza e' una data, altrimenti "PROMO - ULTIMO PZ"
function macClTestoPromo(scadenza) {
    if (!scadenza) return 'PROMO';
    return listinoDataScadenza(scadenza) ? 'PROMO fino al ' + macEsc(scadenza) : 'PROMO &middot; ' + macEsc(scadenza);
}

function macClPercento(n) {
    return n === null || n === undefined || isNaN(n) ? '-' : String(Math.round(n * 100) / 100).replace('.', ',') + '%';
}

// ---------- Sconti e promo mantenuta (admin, FB, DZ) ----------
// Finestra: collId = null per lo STANDARD, altrimenti il collaboratore
function macClApriSconti(collId) {
    if (!macClPuoSconti) return;
    if (!macClPronto) { macClAvvisoSql(); return; }
    const c = collId ? macEspCollaboratore(collId) : null;
    if (collId && !c) return;
    macClScontiPer = c ? c.id : null;
    document.getElementById('mac-cls-titolo').innerHTML = c ? '&#9999;&#65039; Sconto di ' + macEsc(c.nome) : '&#9999;&#65039; Sconto standard collaboratori';
    document.getElementById('mac-cls-aiuto').innerHTML = c
        ? 'Lascia <strong>vuoto</strong> per usare lo standard (sconto ' + macClPercento(macClScontoBase) +
          (macClPromoFinoBase ? ', promo mantenuta fino al ' + macClDataIt(macClPromoFinoBase) : '') + ').'
        : 'Vale per tutti i collaboratori che non hanno uno sconto loro.';
    const sc = c ? c.sconto : macClScontoBase;
    document.getElementById('mac-cls-sconto').value = sc === null || sc === undefined ? '' : String(sc).replace('.', ',');
    document.getElementById('mac-cls-promo').value = (c ? (c.promo_fino ? String(c.promo_fino).slice(0, 10) : '') : (macClPromoFinoBase || ''));
    document.getElementById('mac-cls-modal').classList.remove('hidden');
}

function macClChiudiSconti() {
    document.getElementById('mac-cls-modal').classList.add('hidden');
}

async function macClSalvaSconti() {
    const testo = String(document.getElementById('mac-cls-sconto').value || '').trim();
    const sconto = testo === '' ? null : Number(testo.replace(',', '.').replace('%', '').trim());
    if (sconto !== null && (isNaN(sconto) || sconto < 0 || sconto >= 100)) {
        await showCustomAlert('Lo sconto deve essere un numero tra 0 e 99' + (macClScontiPer ? ', oppure vuoto' : '') + '.', 'Sconto', '&#9888;&#65039;');
        return;
    }
    const promo = document.getElementById('mac-cls-promo').value || null;
    const c = macClScontiPer ? macEspCollaboratore(macClScontiPer) : null;
    const { error } = c
        ? await supabaseClient.rpc('collab_imposta_collaboratore', { p_id: c.id, p_sconto: sconto, p_promo_fino: promo })
        : await supabaseClient.rpc('collab_imposta_standard', { p_sconto: sconto, p_promo_fino: promo });
    if (error) { await showCustomAlert('Errore:<br>' + macEsc(error.message), 'Errore', '&#10060;'); return; }
    if (c) { c.sconto = sconto; c.promo_fino = promo; }
    else { macClScontoBase = sconto; macClPromoFinoBase = promo; }
    macClChiudiSconti();
    macClDopo();
}

// vecchi nomi (pulsanti gia' scritti)
function macClCambiaScontoBase() { macClApriSconti(null); }
function macClCambiaSconto(collId) { macClApriSconti(collId); }

function macClAvvisoSql() {
    showCustomAlert('Per il listino collaboratori esegui su Supabase lo script <strong>supabase/collaboratori-listino.sql</strong>, poi ricarica la pagina.', 'Listino collaboratori', '&#8505;&#65039;');
}

function macClDopo() {
    if (typeof macEdAggiornaBadge === 'function') macEdAggiornaBadge();
    if ((macSessione('macchineTab') || '') === 'esposizione' && typeof macEspRender === 'function') macEspRender();
}

// Pezzetto per la scheda del collaboratore: "sconto 20%" (+ matita per admin, FB, DZ)
function macClHtmlScontoColl(c) {
    if (!macClPronto) return '';
    const proprio = c.sconto !== null && c.sconto !== undefined;
    const promo = macClPromoMantenuta(c) ? ' &middot; promo mantenuta fino al ' + macClDataIt(macClPromoFinoDi(c)) : '';
    return '<small class="mac-cl-sconto">sconto ' + macClPercento(macClScontoDi(c)) + (proprio ? '' : ' (standard)') + promo + '</small>' +
        (macClPuoSconti ? '<button type="button" class="mac-link" onclick="macClApriSconti(' + c.id + ')" title="Cambia sconto / promo mantenuta">&#9999;&#65039;</button>' : '');
}

// Riga in cima alla scheda Conto esposizione
function macClHtmlTesta() {
    return '<div class="mac-cl-testa">' +
        (macClPronto
            ? '<span class="mac-cl-std">Sconto standard: <strong>' + macClPercento(macClScontoBase) + '</strong>' +
                (macClPromoMantenuta(null) ? ' &middot; promo mantenuta fino al <strong>' + macClDataIt(macClPromoFinoBase) + '</strong>' : '') + '</span>' +
              (macClPuoSconti ? '<button type="button" class="mac-link" onclick="macClApriSconti(null)">&#9999;&#65039; cambia</button>' : '')
            : '') +
    '</div>';
}

// (v8.18.1: tolta la finestra "Listino collaboratori" con l'Excel: i collaboratori vedono i loro prezzi nella loro pagina)

// ========================================
// FASE D: LINK PERSONALE DEL COLLABORATORE + ORDINI DEI COLLABORATORI
// ----------------------------------------
// Pagina del collaboratore: collaboratore.html?c=CODICE (codice segreto, si crea / cambia / disattiva qui;
// admin, FB e DZ). La pagina passa dalla funzione Supabase "collaboratori-portale" (supabase/collaboratori-portale.ts).
// Ordini dei collaboratori: tabella collab_ordini (supabase/collaboratori-portale.sql). Arrivano su Telegram con
// Conferma / Rifiuta (si puo' fare anche qui); confermato -> "Crea ordine cliente" (si apre il nuovo ordine gia' pieno).
// ========================================
let macClOrdini = [];
let macClOrdiniPronto = false;
let macClLinkPer = null;   // collaboratore della finestra del link

async function macClCaricaOrdini() {
    try {
        const { data, error } = await supabaseClient.from('collab_ordini').select('*').order('created_at', { ascending: false }).limit(200);
        if (error) throw error;
        macClOrdini = data || [];
        macClOrdiniPronto = true;
    } catch (err) {
        macClOrdini = [];
        macClOrdiniPronto = false;
        console.log('Ordini collaboratori non caricati (manca supabase/collaboratori-portale.sql?):', err.message || err);
    }
}

function macClNuoviCodice() {
    const a = new Uint8Array(24);
    crypto.getRandomValues(a);
    return Array.from(a, b => 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'[b % 57]).join('') +
        Date.now().toString(36);
}
function macClUrlLink(token) {
    return location.origin + '/collaboratore.html?c=' + encodeURIComponent(token);
}

// Pulsantino "link" nella scheda del collaboratore
function macClHtmlLinkColl(c) {
    if (!macClOrdiniPronto || !macClPuoSconti) return '';
    const n = macClVisibili.filter(v => v.collaboratore_id === c.id).length;
    return '<button type="button" class="mac-link" onclick="macClApriLink(' + c.id + ')" title="Pagina personale del collaboratore">&#128279; ' + (c.link_token ? 'link' : 'crea link') + '</button>' +
        (macClVisibiliPronto ? '<button type="button" class="mac-link" onclick="macClApriVisibili(' + c.id + ')" title="Articoli che vede nella sua pagina anche senza averli in conto esposizione">&#128203; articoli' + (n ? ' (' + n + ')' : '') + '</button>' : '');
}

// ---------- Articoli visibili a un collaboratore (anche senza conto esposizione) ----------
// Tabella collab_articoli_visibili (supabase/collaboratori-articoli.sql). Nella sua pagina vede i modelli che ha
// in conto esposizione PIU' questi. Li scelgono admin, FB e DZ.
let macClVisibili = [];          // [{ collaboratore_id, articolo_id }]
let macClVisibiliPronto = false;
let macClVisibiliPer = null;

async function macClCaricaVisibili() {
    try {
        const { data, error } = await supabaseClient.from('collab_articoli_visibili').select('collaboratore_id,articolo_id').limit(5000);
        if (error) throw error;
        macClVisibili = data || [];
        macClVisibiliPronto = true;
    } catch (err) {
        macClVisibili = [];
        macClVisibiliPronto = false;
        console.log('Articoli visibili ai collaboratori non caricati (manca supabase/collaboratori-articoli.sql?):', err.message || err);
    }
}

function macClApriVisibili(collId) {
    const c = macEspCollaboratore(collId);
    if (!c) return;
    macClVisibiliPer = c.id;
    document.getElementById('mac-cla-titolo').innerHTML = '&#128203; Articoli visibili a ' + macEsc(c.nome);
    document.getElementById('mac-cla-search').value = '';
    macPickerImposta('mac-cla-search', 'mac-cla-results', a => a.attivo, macClAggiungiVisibile);
    macClRenderVisibili();
    document.getElementById('mac-cla-modal').classList.remove('hidden');
}

function macClChiudiVisibili() {
    document.getElementById('mac-cla-modal').classList.add('hidden');
    macPickerChiudi('mac-cla-search');
    macClDopo();
}

function macClRenderVisibili() {
    const box = document.getElementById('mac-cla-lista');
    if (!box) return;
    const c = macEspCollaboratore(macClVisibiliPer);
    const voci = macClVisibili.filter(v => v.collaboratore_id === macClVisibiliPer)
        .map(v => macArticolo(v.articolo_id)).filter(Boolean);
    const ordinati = listinoOrdina(voci);
    box.innerHTML = ordinati.length
        ? ordinati.map(a => {
            const prezzo = macClPrezzo(a, c);
            return '<div class="mac-cla-voce"><span><span class="mac-picker-attrezzo">' + listinoVal(a.attrezzo) + '</span>' + macNomeHtml(a) +
                (a.attivo ? '' : ' <small class="mac-cl-finita">non piu&#39; nel listino</small>') + '</span>' +
                '<span class="mac-cla-prezzo">' + (prezzo !== null ? listinoFormatEuro(prezzo) : '-') + '</span>' +
                '<button type="button" class="mac-link" onclick="macClTogliVisibile(' + a.id + ')" title="Togli">&#10005;</button></div>';
        }).join('')
        : '<p class="mac-aiuto">Nessun articolo in pi&ugrave;: vede solo i modelli che ha in conto esposizione.</p>';
}

async function macClAggiungiVisibile(a) {
    document.getElementById('mac-cla-search').value = '';
    if (macClVisibili.some(v => v.collaboratore_id === macClVisibiliPer && v.articolo_id === a.id)) return;
    const riga = { collaboratore_id: macClVisibiliPer, articolo_id: a.id, created_by: macUtente() };
    const { error } = await supabaseClient.from('collab_articoli_visibili').insert([riga]);
    if (error) { await showCustomAlert('Errore:<br>' + macEsc(error.message), 'Errore', '&#10060;'); return; }
    macClVisibili.push({ collaboratore_id: riga.collaboratore_id, articolo_id: riga.articolo_id });
    macClRenderVisibili();
}

async function macClTogliVisibile(articoloId) {
    const { error } = await supabaseClient.from('collab_articoli_visibili').delete()
        .eq('collaboratore_id', macClVisibiliPer).eq('articolo_id', articoloId);
    if (error) { await showCustomAlert('Errore:<br>' + macEsc(error.message), 'Errore', '&#10060;'); return; }
    macClVisibili = macClVisibili.filter(v => !(v.collaboratore_id === macClVisibiliPer && v.articolo_id === articoloId));
    macClRenderVisibili();
}

function macClApriLink(collId) {
    const c = macEspCollaboratore(collId);
    if (!c) return;
    macClLinkPer = c.id;
    document.getElementById('mac-clk-titolo').innerHTML = '&#128279; Pagina di ' + macEsc(c.nome);
    macClRenderLink();
    document.getElementById('mac-clk-modal').classList.remove('hidden');
}
function macClChiudiLink() {
    document.getElementById('mac-clk-modal').classList.add('hidden');
}

function macClRenderLink() {
    const c = macEspCollaboratore(macClLinkPer);
    const box = document.getElementById('mac-clk-corpo');
    if (!c || !box) return;
    if (!c.link_token) {
        box.innerHTML = '<p class="mac-aiuto">Con il link personale il collaboratore vede il <strong>suo listino</strong> (prezzi al pubblico, i suoi prezzi e la disponibilit&agrave;), ' +
            'le sue macchine in conto esposizione e i suoi ordini, e pu&ograve; <strong>mandarti un ordine</strong> (arriva su Telegram con Conferma / Rifiuta). ' +
            'Non vede netti, altri clienti o altri collaboratori.</p>' +
            '<div class="modal-buttons"><button type="button" class="btn-secondary" onclick="macClChiudiLink()">Chiudi</button>' +
            '<button type="button" class="btn-primary" onclick="macClSalvaLink(true)">&#10133; Crea il link</button></div>';
        return;
    }
    const url = macClUrlLink(c.link_token);
    const wa = 'https://wa.me/?text=' + encodeURIComponent('Ciao, questo e\' il tuo link personale Agrimacch (listino e ordini): ' + url);
    box.innerHTML = '<p class="mac-aiuto">Mandalo <strong>solo</strong> a ' + macEsc(c.nome) + ': chi ha il link vede i suoi prezzi e pu&ograve; ordinare a suo nome. ' +
            'Sul telefono si pu&ograve; aggiungere alla schermata Home come un&#39;app.</p>' +
        '<input type="text" id="mac-clk-url" readonly value="' + macEsc(url) + '" onclick="this.select()">' +
        '<div class="mac-clk-az">' +
            '<button type="button" class="btn-primary mac-btn-piccolo" onclick="macClCopiaLink()">&#128203; Copia</button>' +
            '<a class="btn-back mac-btn-piccolo" href="' + macEsc(wa) + '" target="_blank" rel="noopener">&#128172; WhatsApp</a>' +
            '<a class="btn-back mac-btn-piccolo" href="' + macEsc(url) + '" target="_blank" rel="noopener">&#128065;&#65039; Apri</a>' +
        '</div>' +
        '<p class="mac-aiuto">Link finito in mani sbagliate o collaboratore che non lavora pi&ugrave; con voi: <strong>Nuovo link</strong> (il vecchio smette subito di funzionare) o <strong>Disattiva</strong>.</p>' +
        '<div class="modal-buttons">' +
            '<button type="button" class="btn-secondary" onclick="macClSalvaLink(false)">&#128683; Disattiva</button>' +
            '<button type="button" class="btn-back" onclick="macClSalvaLink(true, true)">&#128260; Nuovo link</button>' +
        '</div>';
}

async function macClSalvaLink(crea, rifai) {
    const c = macEspCollaboratore(macClLinkPer);
    if (!c) return;
    if (!crea && !window.confirm('Disattivare il link di ' + c.nome + '?\n\nLa sua pagina smette subito di funzionare.')) return;
    if (rifai && !window.confirm('Fare un link NUOVO per ' + c.nome + '?\n\nIl vecchio smette subito di funzionare: dovrai mandargli quello nuovo.')) return;
    const token = crea ? macClNuoviCodice() : null;
    const { error } = await supabaseClient.rpc('collab_imposta_link', { p_id: c.id, p_token: token });
    if (error) { await showCustomAlert('Errore:<br>' + macEsc(error.message), 'Errore', '&#10060;'); return; }
    c.link_token = token;
    macClRenderLink();
    macClDopo();
}

async function macClCopiaLink() {
    const campo = document.getElementById('mac-clk-url');
    if (!campo) return;
    try {
        await navigator.clipboard.writeText(campo.value);
    } catch (e) {
        campo.select();
        try { document.execCommand('copy'); } catch (e2) { /* niente */ }
    }
    if (typeof cartToast === 'function') cartToast('&#128203; Link copiato');
}

// ---------- Ordini dei collaboratori (scheda Conto esposizione) ----------
function macClHtmlOrdini() {
    if (!macClOrdiniPronto) return '';
    const daFare = macClOrdini.filter(o => o.stato === 'NUOVO' || (o.stato === 'CONFERMATO' && !o.ordine_id));
    const altri = macClOrdini.filter(o => daFare.indexOf(o) === -1).slice(0, 30);
    const voce = o => {
        const c = macEspCollaboratore(o.collaboratore_id);
        const st = o.stato === 'NUOVO' ? '<span class="mac-ed-st mac-ed-st-ordinare">DA CONFERMARE</span>'
            : o.stato === 'CONFERMATO' ? (o.ordine_id ? '<span class="mac-ed-st mac-ed-st-venduta">ORDINE CLIENTE FATTO</span>' : '<span class="mac-ed-st mac-ed-st-esposta">CONFERMATO</span>')
            : '<span class="mac-ed-st mac-ed-st-rientrata">RIFIUTATO</span>';
        const righe = (o.righe || []).map(r => r.quantita + ' x ' + macEsc(r.descrizione) + ' <small>(' + listinoFormatEuro(r.prezzo) + ' cad., ' +
            (r.disponibile ? 'disponibile' : 'da ordinare') + ')</small>').join('<br>');
        const d = new Date(o.created_at);
        return '<div class="mac-co-voce">' +
            '<div class="mac-co-testa"><strong>N. ' + o.id + ' &middot; ' + macEsc(c ? c.nome : '-') + '</strong>' +
                '<small>' + d.toLocaleDateString('it-IT') + ' ' + d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) +
                (o.gestito_da ? ' &middot; ' + (o.stato === 'RIFIUTATO' ? 'rifiutato' : 'confermato') + ' da ' + macEsc(o.gestito_da) : '') + '</small>' + st + '</div>' +
            '<div class="mac-co-righe">' + righe + '</div>' +
            '<div class="mac-co-tot">Totale <strong>' + listinoFormatEuro(o.totale) + '</strong> IVA compresa' + (o.note ? ' &middot; Note: ' + macEsc(o.note) : '') + '</div>' +
            '<div class="mac-co-az">' +
                (o.stato === 'NUOVO'
                    ? '<button type="button" class="btn-primary mac-btn-piccolo" onclick="macClGestisciOrdine(' + o.id + ', true)">&#9989; Conferma</button>' +
                      '<button type="button" class="btn-back mac-btn-piccolo" onclick="macClGestisciOrdine(' + o.id + ', false)">&#10060; Rifiuta</button>' : '') +
                (o.stato === 'CONFERMATO' && !o.ordine_id
                    ? '<button type="button" class="btn-primary mac-btn-piccolo" onclick="macClCreaOrdine(' + o.id + ')">&#129534; Crea ordine cliente</button>' : '') +
            '</div></div>';
    };
    return '<div class="card mac-co-elenco"><h4 class="mac-ed-titolo">&#128722; Ordini dei collaboratori</h4>' +
        (daFare.length ? daFare.map(voce).join('') : '<p class="mac-aiuto">Nessun ordine da gestire. I collaboratori ordinano dalla loro pagina (&#128279; link nella loro scheda).</p>') +
        (altri.length ? '<details class="mac-ed-chiusi"><summary>Gestiti (' + altri.length + ')</summary>' + altri.map(voce).join('') + '</details>' : '') +
    '</div>';
}

async function macClGestisciOrdine(id, conferma) {
    const o = macClOrdini.find(x => x.id === id);
    if (!o) return;
    let motivo = null;
    if (!conferma) {
        motivo = window.prompt('Rifiutare l\'ordine N. ' + id + '?\nMotivo (lo vede il collaboratore, facoltativo):', '');
        if (motivo === null) return;
    } else if (!window.confirm('Confermare l\'ordine N. ' + id + '?')) return;
    const agg = { stato: conferma ? 'CONFERMATO' : 'RIFIUTATO', gestito_at: new Date().toISOString(), gestito_da: macChi(macUtente()),
        motivo: motivo ? (listinoPulisciTesto(motivo) || null) : null };
    const { data, error } = await supabaseClient.from('collab_ordini').update(agg).eq('id', id).eq('stato', 'NUOVO').select('*');
    if (error) { await showCustomAlert('Errore:<br>' + macEsc(error.message), 'Errore', '&#10060;'); return; }
    if (!data || !data.length) {
        await macClCaricaOrdini();
        macClDopo();
        await showCustomAlert('Questo ordine era gi&agrave; stato gestito (forse da Telegram).', 'Ordini collaboratori', '&#8505;&#65039;');
        return;
    }
    Object.assign(o, data[0]);
    macClDopo();
    if (conferma && window.confirm('Ordine confermato. Creare subito l\'ordine cliente?')) macClCreaOrdine(id);
}

function macClCreaOrdine(id) {
    const o = macClOrdini.find(x => x.id === id);
    if (!o) return;
    sessionStorage.setItem('ordEspVendita', JSON.stringify({
        coll_id: o.collaboratore_id, co_id: o.id, note: o.note || '', pezzi: [], libere: [],
        articoli: (o.righe || []).map(r => ({ articolo_id: r.articolo_id, quantita: r.quantita, prezzo: r.prezzo, descrizione: r.descrizione }))
    }));
    sessionStorage.setItem('ordiniTab', 'nuovo');
    openSection('ordini-clienti');
}

window.macClChiudiLink = macClChiudiLink;
window.macClChiudiVisibili = macClChiudiVisibili;
window.macClChiudiSconti = macClChiudiSconti;
