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
                (p.promo ? '<br><span class="mac-cl-promo">PROMO' + (p.scadenza ? ' fino al ' + macEsc(p.scadenza) : '') + '</span>' : '') +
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
            ? '<div class="table-container"><table class="listino-table mac-cl-tab"><thead><tr>' +
                '<th>Articolo</th><th class="mac-cl-n">Prezzo pubblico</th><th class="mac-cl-n">Collaboratore IVA compr.</th><th class="mac-cl-n">IVA escl.</th>' +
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
            if (cella && typeof cella.v === 'number') cella.z = '#,##0.00 [$€-410]';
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

window.macClChiudi = macClChiudi;
window.macClChiudiSconti = macClChiudiSconti;
