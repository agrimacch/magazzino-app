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
        const { data, error } = await supabaseClient.from('impostazioni_azienda').select('sconto_collaboratori,promo_coll_fino').eq('id', 1).maybeSingle();
        if (error) throw error;
        macClScontoBase = data && data.sconto_collaboratori !== null && data.sconto_collaboratori !== undefined ? Number(data.sconto_collaboratori) : null;
        macClPromoFinoBase = data && data.promo_coll_fino ? String(data.promo_coll_fino).slice(0, 10) : null;
        macClPronto = macCollaboratori.length === 0 || Object.prototype.hasOwnProperty.call(macCollaboratori[0], 'promo_fino');
        const puo = await supabaseClient.rpc('collab_puo_sconti');
        macClPuoSconti = !puo.error && !!puo.data;
        await macClCaricaOrdini();   // Fase D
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
    if (!document.getElementById('mac-cl-modal').classList.contains('hidden')) macClRender();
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
        '<button type="button" class="btn-back mac-btn-piccolo" onclick="macClApri()">&#128182; Listino collaboratori</button>' +
        (macClPronto
            ? '<span class="mac-cl-std">Sconto standard: <strong>' + macClPercento(macClScontoBase) + '</strong>' +
                (macClPromoMantenuta(null) ? ' &middot; promo mantenuta fino al <strong>' + macClDataIt(macClPromoFinoBase) + '</strong>' : '') + '</span>' +
              (macClPuoSconti ? '<button type="button" class="mac-link" onclick="macClApriSconti(null)">&#9999;&#65039; cambia</button>' : '')
            : '') +
    '</div>';
}

// ---------- Finestra "Listino collaboratori" ----------
function macClApri() {
    if (!macClPronto) { macClAvvisoSql(); return; }
    const sel = document.getElementById('mac-cl-coll');
    sel.innerHTML = '<option value="">Sconto standard (' + macClPercento(macClScontoBase) + ')</option>' +
        macCollaboratori.map(c => '<option value="' + c.id + '">' + macEsc(c.nome) + ' (' + macClPercento(macClScontoDi(c)) + ')</option>').join('');
    sel.value = macClCollScelto;
    const marchi = Array.from(new Set(listinoArticoli.filter(a => a.attivo && a.marchio).map(a => a.marchio))).sort((x, y) => listinoConfronta(x, y));
    const selM = document.getElementById('mac-cl-marchio');
    const primaM = selM.value;
    selM.innerHTML = '<option value="">Tutti i marchi</option>' + marchi.map(m => '<option value="' + macEsc(m) + '">' + macEsc(m) + '</option>').join('');
    selM.value = marchi.indexOf(primaM) !== -1 ? primaM : '';
    document.getElementById('mac-cl-modal').classList.remove('hidden');
    macClRender();
}

function macClChiudi() {
    document.getElementById('mac-cl-modal').classList.add('hidden');
}

function macClColl() {
    const v = document.getElementById('mac-cl-coll').value;
    macClCollScelto = v;
    return v ? macEspCollaboratore(Number(v)) : null;
}

// Articoli del listino filtrati (attivi, con un prezzo)
function macClArticoli() {
    const ricerca = listinoPulisciTesto(document.getElementById('mac-cl-cerca').value) || '';
    const marchio = document.getElementById('mac-cl-marchio').value;
    const soloPromo = document.getElementById('mac-cl-promo').checked;
    return listinoOrdina(listinoArticoli.filter(a => {
        if (!a.attivo) return false;
        if (marchio && a.marchio !== marchio) return false;
        if (ricerca && !listinoCorrispondeRicerca(a, ricerca)) return false;
        const p = macClPubblico(a);
        if (!p) return false;
        return !soloPromo || p.promo;
    }));
}

function macClRender() {
    const box = document.getElementById('mac-cl-corpo');
    if (!box) return;
    const coll = macClColl();
    const sconto = macClScontoDi(coll);
    const articoli = macClArticoli();
    if (sconto === null) {
        box.innerHTML = '<p class="mac-aiuto">&#9888;&#65039; Manca lo sconto' + (coll ? ' di ' + macEsc(coll.nome) + ' e quello standard' : ' standard') + '. ' +
            (macClAdmin() ? 'Impostalo dalla scheda Conto esposizione (Sconto standard &rarr; cambia).' : 'Lo imposta l&#39;admin.') + '</p>';
        return;
    }
    const righe = articoli.slice(0, MAC_CL_MAX_RIGHE).map(a => {
        const p = macClPubblico(a);
        const b = macClBaseColl(a, coll);
        const prezzo = macClPrezzo(a, coll);
        return '<tr>' +
            '<td><span class="mac-picker-attrezzo">' + listinoVal(a.attrezzo) + '</span>' + macNomeHtml(a) + '</td>' +
            '<td class="mac-cl-n">' + listinoFormatEuro(p.prezzo) +
                (p.promo ? '<br><span class="mac-cl-promo">' + macClTestoPromo(p.scadenza) + '</span>' : '') +
                (p.promoFinita ? '<br><span class="mac-cl-finita">promo finita' + (p.promoFinita !== 'SI' ? ' il ' + macEsc(p.promoFinita) : '') + '</span>' : '') + '</td>' +
            '<td class="mac-cl-n"><strong>' + listinoFormatEuro(prezzo) + '</strong>' +
                (b && b.mantenuta ? '<br><span class="mac-cl-promo">prezzo PROMO mantenuto</span>' : '') + '</td>' +
            '<td class="mac-cl-n">' + listinoFormatEuro(macClTon(prezzo / MAC_CL_IVA)) + '</td>' +
        '</tr>';
    }).join('');
    box.innerHTML =
        '<p class="mac-aiuto">' + articoli.length + ' articoli &middot; sconto <strong>' + macClPercento(sconto) + '</strong>' + (coll ? ' (' + macEsc(coll.nome) + ')' : ' (standard)') +
            ' sul prezzo di vendita: <strong>promo</strong> se attiva, altrimenti vendita no promo.' +
            (macClPromoMantenuta(coll) ? ' <strong>Promo mantenuta fino al ' + macClDataIt(macClPromoFinoDi(coll)) + '</strong>: per le promo finite paga ancora il prezzo promo meno lo sconto.' : '') +
            (articoli.length > MAC_CL_MAX_RIGHE ? ' A video i primi ' + MAC_CL_MAX_RIGHE + ': cerca o scegli il marchio per restringere (l&#39;Excel li ha tutti).' : '') + '</p>' +
        (articoli.length
            ? '<div class="mac-cl-tab-box"><table class="listino-table mac-cl-tab"><colgroup><col class="mac-cl-c-art"><col class="mac-cl-c-pr"><col class="mac-cl-c-pr"><col class="mac-cl-c-pr"></colgroup><thead><tr>' +
                '<th>Articolo</th><th class="mac-cl-n">Prezzo al pubblico</th><th class="mac-cl-n">Collaboratore<br>IVA compresa</th><th class="mac-cl-n">Collaboratore<br>IVA esclusa</th>' +
              '</tr></thead><tbody>' + righe + '</tbody></table></div>'
            : '<p class="mac-aiuto">Nessun articolo.</p>');
}

// Excel da mandare al collaboratore (tutti gli articoli filtrati)
function macClExcel() {
    if (typeof XLSX === 'undefined') { showCustomAlert('Libreria Excel non caricata: ricarica la pagina.', 'Excel', '&#10060;'); return; }
    const coll = macClColl();
    const sconto = macClScontoDi(coll);
    if (sconto === null) { showCustomAlert('Manca lo sconto.', 'Excel', '&#9888;&#65039;'); return; }
    const articoli = macClArticoli();
    const fino = macClPromoMantenuta(coll) ? macClDataIt(macClPromoFinoDi(coll)) : '';
    const righe = [['MARCHIO', 'ATTREZZO', 'MODELLO', 'NOTE', 'CODICE ARTICOLO', 'PREZZO PUBBLICO', 'PROMO', 'SCONTO %',
        'PREZZO COLLABORATORE IVA COMPRESA', 'PREZZO COLLABORATORE IVA ESCLUSA', 'PREZZO COLLABORATORE DA']];
    articoli.forEach(a => {
        const p = macClPubblico(a);
        const b = macClBaseColl(a, coll);
        const prezzo = macClPrezzo(a, coll);
        const promo = p.promo ? 'IN PROMO' + (p.scadenza ? ' FINO AL ' + p.scadenza : '') : p.promoFinita ? 'PROMO FINITA' + (p.promoFinita !== 'SI' ? ' IL ' + p.promoFinita : '') : '';
        const da = b && b.mantenuta ? 'PREZZO PROMO MANTENUTO FINO AL ' + fino : p.promo ? 'PREZZO PROMO' : 'PREZZO DI VENDITA';
        righe.push([a.marchio || '', a.attrezzo || '', a.modello || '', a.note || '', a.codice_articolo || '', p.prezzo,
            promo, sconto, prezzo, macClTon(prezzo / MAC_CL_IVA), da]);
    });
    const ws = XLSX.utils.aoa_to_sheet(righe);
    ws['!cols'] = [{ wch: 14 }, { wch: 22 }, { wch: 18 }, { wch: 30 }, { wch: 16 }, { wch: 12 }, { wch: 26 }, { wch: 9 }, { wch: 16 }, { wch: 16 }, { wch: 34 }];
    for (let r = 1; r < righe.length; r++) {
        [5, 8, 9].forEach(col => {
            const cella = ws[XLSX.utils.encode_cell({ r: r, c: col })];
            if (cella && typeof cella.v === 'number') cella.z = '#,##0.00 [$\u20AC-410]';
        });
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'LISTINO');
    const oggi = new Date();
    const data = oggi.getFullYear() + '-' + String(oggi.getMonth() + 1).padStart(2, '0') + '-' + String(oggi.getDate()).padStart(2, '0');
    const nome = coll ? String(coll.nome).replace(/[^A-Z0-9 ]+/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) : 'STANDARD';
    XLSX.writeFile(wb, 'LISTINO COLLABORATORI ' + nome + ' ' + data + '.xlsx');
}

document.addEventListener('DOMContentLoaded', () => {
    const cerca = document.getElementById('mac-cl-cerca');
    if (!cerca) return;
    let timer = null;
    cerca.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(macClRender, 200); });
    ['mac-cl-coll', 'mac-cl-marchio', 'mac-cl-promo'].forEach(id => document.getElementById(id).addEventListener('change', macClRender));
});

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
    return '<button type="button" class="mac-link" onclick="macClApriLink(' + c.id + ')" title="Pagina personale del collaboratore">&#128279; ' + (c.link_token ? 'link' : 'crea link') + '</button>';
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

window.macClChiudi = macClChiudi;
window.macClChiudiLink = macClChiudiLink;
window.macClChiudiSconti = macClChiudiSconti;
