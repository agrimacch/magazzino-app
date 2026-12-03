// ========================================
// CONTO ESPOSIZIONE: DOCUMENTI (Fase A) - Inventario Macchine
// ----------------------------------------
// Un documento = cosa diamo a un collaboratore (o a un cliente, es. una cooperativa) in conto esposizione:
// numero/anno, destinatario (da EASY), data, SCADENZA, rif. DDT, note, firma, PDF.
// Righe:
//   MACCHINA = articolo del listino (anche accessori come lo zaino). Con la macchina in casa scelta
//              (matricola) va in esposizione come prima; senza = DA ORDINARE, si manda quando arriva.
//   LIBERA   = testo + quantita' (es. un cavo), non tocca il magazzino.
// Le macchine restano NOSTRE: non sono vendute, non contano nei report delle vendite ne' nei conteggi
// degli operatori, non vanno a EASY. Diventano vendute SOLO con "Venduta": si apre il nuovo ordine cliente
// intestato al collaboratore (cliente EASY) con le macchine gia' dentro; si mette il prezzo del collaboratore
// e quando si salva l'ordine le macchine escono dal conto esposizione (e il carico a EASY parte come sempre).
// Tabelle: macchine_esposizione_doc / macchine_esposizione_righe (supabase/esposizione-documenti.sql).
// ========================================

let macEdDocs = [];
let macEdRighe = [];
let macEdPronto = false;
let macEdForm = null;          // modulo nuovo documento / aggiungi righe
let macEdAperto = null;        // id del documento aperto nel dettaglio
let macEdVenditaInCorso = null; // { doc_id, libere: [id riga] } mentre si compila l'ordine cliente
let macEdCambioAperto = null;   // dic 2026: riga su cui si sta cambiando la matricola

const MAC_ED_STATI = {
    ESPOSTA: { testo: 'In esposizione', cls: 'mac-ed-st-esposta' },
    DA_ORDINARE: { testo: 'Da ordinare', cls: 'mac-ed-st-ordinare' },
    RIENTRATA: { testo: 'Rientrata', cls: 'mac-ed-st-rientrata' },
    VENDUTA: { testo: 'Venduta', cls: 'mac-ed-st-venduta' },
    TOLTA: { testo: 'Tolta', cls: 'mac-ed-st-tolta' }
};

// Condizioni stampate nel PDF (da rivedere / cambiare qui)
const MAC_ED_CONDIZIONI =
    'Il materiale sopra elencato viene consegnato in CONTO ESPOSIZIONE / VISIONE a titolo gratuito e resta di propriet&agrave; ' +
    'del mittente fino all&#39;eventuale acquisto. Il destinatario si impegna a custodirlo con cura, a non cederlo a terzi senza ' +
    'averlo prima acquistato e a restituirlo integro e completo di accessori entro la data di scadenza indicata, salvo proroga concordata. ' +
    'Il destinatario risponde di furti, smarrimenti e danni avvenuti mentre il materiale &egrave; presso di lui. ' +
    'Il materiale non restituito entro la scadenza potr&agrave; essere fatturato al destinatario.';

// ---------- Caricamento ----------
async function macEdCarica() {
    try {
        const [d, r] = await Promise.all([
            supabaseClient.from('macchine_esposizione_doc').select('*').order('anno', { ascending: false }).order('numero', { ascending: false }).limit(1000),
            supabaseClient.from('macchine_esposizione_righe').select('*').order('doc_id').order('posizione').limit(5000)
        ]);
        if (d.error) throw d.error;
        if (r.error) throw r.error;
        macEdDocs = d.data || [];
        macEdRighe = r.data || [];
        macEdPronto = true;
        macEdAggiornaBadge();
    } catch (err) {
        macEdPronto = false;
        macEdDocs = [];
        macEdRighe = [];
        console.log('Documenti conto esposizione non caricati (manca supabase/esposizione-documenti.sql?):', err.message || err);
    }
}

// ---------- Aiuti ----------
function macEdDoc(id) { return macEdDocs.find(d => d.id === id) || null; }
function macEdNumero(d) { return d ? d.numero + '/' + d.anno : ''; }
function macEdRigheDi(docId) { return macEdRighe.filter(r => r.doc_id === docId).sort((a, b) => a.posizione - b.posizione || a.id - b.id); }
function macEdApertoDoc(d) {
    return d && !d.annullato_at && macEdRigheDi(d.id).some(r => r.stato === 'ESPOSTA' || r.stato === 'DA_ORDINARE');
}
function macEdRigaDiPezzo(pezzoId) {
    return macEdRighe.find(r => r.pezzo_id === pezzoId && r.stato === 'ESPOSTA') || null;
}
function macEdGiorniAllaScadenza(d) {
    if (!d || !d.scadenza) return null;
    const s = new Date(String(d.scadenza).slice(0, 10) + 'T00:00:00');
    const oggi = new Date(macEspOggi() + 'T00:00:00');
    return Math.round((s.getTime() - oggi.getTime()) / 86400000);
}
function macEdScadenzaHtml(d) {
    if (!d || !d.scadenza) return '<span class="mac-ed-scad">senza scadenza</span>';
    const g = macEdGiorniAllaScadenza(d);
    const data = macDataCorta(d.scadenza);
    if (!macEdApertoDoc(d)) return '<span class="mac-ed-scad">scadenza ' + data + '</span>';
    if (g < 0) return '<span class="mac-ed-scad mac-ed-scaduto">&#9888;&#65039; scaduto il ' + data + ' (' + (-g) + ' gg fa)</span>';
    if (g === 0) return '<span class="mac-ed-scad mac-ed-scaduto">&#9888;&#65039; scade OGGI</span>';
    if (g <= 7) return '<span class="mac-ed-scad mac-ed-scade-presto">scade il ' + data + ' (tra ' + g + (g === 1 ? ' giorno' : ' giorni') + ')</span>';
    return '<span class="mac-ed-scad">scade il ' + data + '</span>';
}
function macEdDescrArticolo(a) {
    return a ? [a.attrezzo, a.marchio, a.modello, a.note].filter(Boolean).join(' ') : 'ARTICOLO';
}
function macEdNomeDest(d) {
    if (d.destinatario) return d.destinatario;
    const c = macEspCollaboratore(d.collaboratore_id);
    return c ? c.nome : '-';
}
function macEdAvvisoSql() {
    showCustomAlert('Per i documenti di conto esposizione esegui su Supabase lo script <strong>supabase/esposizione-documenti.sql</strong>, poi ricarica la pagina.', 'Conto esposizione', '&#8505;&#65039;');
}
async function macEdAnagrafica(id) {
    if (!id) return null;
    const { data, error } = await supabaseClient.from('easy_anagrafiche')
        .select('id,ragsocfiscale,ragsocdoc1,ragsocdoc2,via,cap,citta,provincia,codfisc,piva,tel1,tel2,email,attivo,disabilitato,bloccato,pec:dati->>pec,sdi:dati->>sdi,pagamento:dati->>pagamento')
        .eq('id', id).maybeSingle();
    if (error) { console.warn('Anagrafica EASY non letta:', error.message); return null; }
    return data || null;
}

// ---------- Fase B: scadenze in app (pallino sulla scheda + avviso in cima all'elenco) ----------
// (su Telegram: funzione supabase/promemoria-esposizione.ts, chiamata ogni mattina da google/ordini-macchine.gs)
function macEdInScadenza() {
    return macEdDocs.filter(d => !d.annullato_at && d.scadenza && macEdApertoDoc(d) && macEdGiorniAllaScadenza(d) <= 7);
}
function macEdAggiornaBadge() {
    const tab = document.querySelector('[data-mac-tab="esposizione"]');
    if (!tab) return;
    let b = tab.querySelector('.mac-ed-badge');
    const lista = macEdPronto ? macEdInScadenza() : [];
    const scaduti = lista.filter(d => macEdGiorniAllaScadenza(d) < 0).length;
    // Fase D: anche gli ordini dei collaboratori da gestire (da confermare o senza ordine cliente)
    const ordini = typeof macClOrdini !== 'undefined' ? macClOrdini.filter(o => o.stato === 'NUOVO' || (o.stato === 'CONFERMATO' && !o.ordine_id)).length : 0;
    const tot = lista.length + ordini;
    if (!tot) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement('span'); tab.appendChild(b); }
    b.className = 'mac-ed-badge' + (scaduti || ordini ? ' mac-ed-badge-rosso' : '');
    b.textContent = String(tot);
    b.title = [scaduti ? scaduti + (scaduti === 1 ? ' documento scaduto' : ' documenti scaduti') : '',
        lista.length - scaduti ? (lista.length - scaduti) + ' in scadenza entro 7 giorni' : '',
        ordini ? ordini + (ordini === 1 ? ' ordine collaboratore da gestire' : ' ordini collaboratori da gestire') : ''].filter(Boolean).join(', ');
}
function macEdHtmlAvvisoScadenze() {
    const lista = macEdInScadenza();
    if (!lista.length) return '';
    const scaduti = lista.filter(d => macEdGiorniAllaScadenza(d) < 0).length;
    const presto = lista.length - scaduti;
    return '<div class="mac-ed-avviso' + (scaduti ? ' mac-ed-avviso-rosso' : '') + '">&#9888;&#65039; ' +
        [scaduti ? '<strong>' + scaduti + (scaduti === 1 ? ' documento scaduto' : ' documenti scaduti') + '</strong>' : '',
         presto ? presto + (presto === 1 ? ' documento scade' : ' documenti scadono') + ' entro 7 giorni' : ''].filter(Boolean).join(' &middot; ') +
        ': rientrata, venduta o proroga della scadenza.</div>';
}

// ---------- Elenco nella scheda "Conto esposizione" ----------
function macEdHtmlElenco() {
    if (!macEdPronto) {
        return '<div class="card"><p class="mac-aiuto">&#128196; Per i <strong>documenti</strong> di conto esposizione (con scadenza e PDF) esegui su Supabase ' +
            '<strong>supabase/esposizione-documenti.sql</strong>, poi ricarica la pagina.</p></div>';
    }
    const attivi = macEdDocs.filter(d => !d.annullato_at);
    const aperti = attivi.filter(macEdApertoDoc).sort((a, b) => {
        const ga = macEdGiorniAllaScadenza(a), gb = macEdGiorniAllaScadenza(b);
        return (ga === null ? 99999 : ga) - (gb === null ? 99999 : gb);
    });
    const chiusi = attivi.filter(d => !macEdApertoDoc(d));
    const voce = d => {
        const righe = macEdRigheDi(d.id);
        const esposte = righe.filter(r => r.stato === 'ESPOSTA').length;
        const daOrd = righe.filter(r => r.stato === 'DA_ORDINARE').length;
        const vendute = righe.filter(r => r.stato === 'VENDUTA').length;
        const dett = [esposte ? esposte + ' in esposizione' : '', daOrd ? daOrd + ' da ordinare' : '', vendute ? vendute + (vendute === 1 ? ' venduta' : ' vendute') : '']
            .filter(Boolean).join(' &middot; ');
        return '<button type="button" class="mac-ed-voce" onclick="macEdApriDettaglio(' + d.id + ')">' +
            '<span class="mac-ed-voce-num">N. ' + macEdNumero(d) + '</span>' +
            '<span class="mac-ed-voce-dest"><strong>' + macEsc(macEdNomeDest(d)) + '</strong><small>del ' + macDataCorta(d.data) +
                (d.ddt_numero ? ' &middot; DDT ' + macEsc(d.ddt_numero) : '') + (dett ? ' &middot; ' + dett : '') + '</small></span>' +
            macEdScadenzaHtml(d) + '</button>';
    };
    return '<div class="card mac-ed-elenco"><h4 class="mac-ed-titolo">&#128196; Documenti di conto esposizione</h4>' + macEdHtmlAvvisoScadenze() +
        (aperti.length ? aperti.map(voce).join('') : '<p class="mac-aiuto">Nessun documento aperto.</p>') +
        (chiusi.length ? '<details class="mac-ed-chiusi"><summary>Chiusi (' + chiusi.length + ')</summary>' + chiusi.map(voce).join('') + '</details>' : '') +
    '</div>';
}

// ---------- Modulo: nuovo documento / aggiungi righe ----------
function macEdNuovo() {
    if (!macEspPronto) { macEspAvvisoSql(); return; }
    if (!macEdPronto) { macEdAvvisoSql(); return; }
    macEdForm = { docId: null, righe: [], firma: { titolo: 'Firma del destinatario per ricevuta', immagine: null, onFatta: () => macEdFirmaFormRender() } };
    const oggi = macEspOggi();
    document.getElementById('mac-ed-titolo').innerHTML = '&#128196; Nuovo documento di conto esposizione';
    document.getElementById('mac-ed-corpo').innerHTML =
        '<div class="mac-ed-campi">' +
            '<label>Destinatario * <small>(collaboratore o cliente, da EASY)</small></label>' +
            '<select id="mac-ed-coll">' + macEspOpzioniCollaboratori() + '</select>' +
            '<button type="button" class="mac-link" onclick="macEspNuovoCollaboratore(\'mac-ed-coll\')">&#10133; Nuovo collaboratore / cliente da EASY</button>' +
            '<div class="mac-ed-griglia">' +
                '<div><label>Data</label><input type="date" id="mac-ed-data" value="' + oggi + '" max="' + oggi + '"></div>' +
                '<div><label>Scadenza *</label><input type="date" id="mac-ed-scad" min="' + oggi + '"></div>' +
                '<div><label>Rif. DDT n.</label><input type="text" id="mac-ed-ddt-n" autocomplete="off" placeholder="es. 1234"></div>' +
                '<div><label>Data DDT</label><input type="date" id="mac-ed-ddt-d"></div>' +
            '</div>' +
            '<label>Note</label><textarea id="mac-ed-note" rows="2"></textarea>' +
        '</div>' +
        macEdHtmlArticoli() +
        '<div class="mac-ed-firma" id="mac-ed-firma-box"></div>' +
        '<div class="modal-buttons">' +
            '<button type="button" class="btn-secondary" onclick="macEdChiudi()">Annulla</button>' +
            '<button type="button" class="btn-primary" id="mac-ed-salva" onclick="macEdSalvaNuovo()">&#128190; Crea documento</button>' +
        '</div>';
    macEdCollegaPicker();
    macEdRenderRigheForm();
    macEdFirmaFormRender();
    document.getElementById('mac-ed-modal').classList.remove('hidden');
}

function macEdAggiungiRighe(docId) {
    const d = macEdDoc(docId);
    if (!d) return;
    macEdForm = { docId: docId, righe: [] };
    document.getElementById('mac-ed-titolo').innerHTML = '&#10133; Aggiungi al documento N. ' + macEdNumero(d);
    document.getElementById('mac-ed-corpo').innerHTML =
        '<p class="mac-aiuto">Destinatario: <strong>' + macEsc(macEdNomeDest(d)) + '</strong>. Le macchine aggiunte vanno in esposizione da oggi.</p>' +
        macEdHtmlArticoli() +
        '<div class="modal-buttons">' +
            '<button type="button" class="btn-secondary" onclick="macEdApriDettaglio(' + docId + ')">Indietro</button>' +
            '<button type="button" class="btn-primary" id="mac-ed-salva" onclick="macEdSalvaAggiunte()">&#128190; Aggiungi</button>' +
        '</div>';
    macEdCollegaPicker();
    macEdRenderRigheForm();
    document.getElementById('mac-ed-modal').classList.remove('hidden');
}

function macEdHtmlArticoli() {
    return '<div class="mac-ed-art">' +
        '<label>Articoli</label>' +
        '<div class="mac-picker">' +
            '<input type="text" id="mac-ed-art-search" autocomplete="off" placeholder="&#128269; Cerca nel listino (anche accessori) o scrivi la matricola...">' +
            '<div id="mac-ed-art-results" class="mac-picker-lista hidden"></div>' +
        '</div>' +
        '<button type="button" class="btn-back mac-btn-piccolo" onclick="macEdAggiungiLibera()">&#10133; Riga libera</button>' +
        '<div id="mac-ed-righe"></div>' +
    '</div>';
}

function macEdCollegaPicker() {
    macPickerImposta('mac-ed-art-search', 'mac-ed-art-results', a => a.attivo, macEdAggiungiArticolo, { onPezzo: macEdAggiungiPezzo });
}

function macEdSceltiAltrove(i) {
    const s = {};
    macEdForm.righe.forEach((r, j) => { if (j !== i && r.pezzo_id) s[r.pezzo_id] = true; });
    return s;
}

function macEdLiberiPer(articoloId, i) {
    const altrove = macEdSceltiAltrove(i);
    return macEspDisponibili(articoloId).filter(p => !altrove[p.id])
        .sort((x, y) => String(x.data_carico || '').localeCompare(String(y.data_carico || '')) || x.id - y.id);
}

async function macEdAggiungiArticolo(a) {
    document.getElementById('mac-ed-art-search').value = '';
    if (macIsSet(a.id)) {
        await showCustomAlert('Questo &egrave; un SET: aggiungi i singoli componenti (macchina, batteria, caricabatterie...).', 'Conto esposizione', '&#8505;&#65039;');
        return;
    }
    const r = { tipo: 'MACCHINA', articolo_id: a.id, pezzo_id: null };
    macEdForm.righe.push(r);
    const liberi = macEdLiberiPer(a.id, macEdForm.righe.length - 1);
    r.pezzo_id = liberi.length ? liberi[0].id : null;
    macEdRenderRigheForm();
}

function macEdAggiungiPezzo(p) {
    document.getElementById('mac-ed-art-search').value = '';
    if (macEdForm.righe.some(r => r.pezzo_id === p.id)) return;
    macEdForm.righe.push({ tipo: 'MACCHINA', articolo_id: p.articolo_id, pezzo_id: p.id });
    macEdRenderRigheForm();
}

function macEdAggiungiLibera() {
    macEdForm.righe.push({ tipo: 'LIBERA', descrizione: '', quantita: 1 });
    macEdRenderRigheForm();
    const campi = document.querySelectorAll('#mac-ed-righe [data-ed-descr]');
    if (campi.length) campi[campi.length - 1].focus();
}

function macEdUnoInPiu(i) {
    const r = macEdForm.righe[i];
    if (!r || r.tipo !== 'MACCHINA') return;
    const nuova = { tipo: 'MACCHINA', articolo_id: r.articolo_id, pezzo_id: null };
    macEdForm.righe.splice(i + 1, 0, nuova);
    const liberi = macEdLiberiPer(r.articolo_id, i + 1);
    nuova.pezzo_id = liberi.length ? liberi[0].id : null;
    macEdRenderRigheForm();
}

function macEdTogliRigaForm(i) {
    macEdForm.righe.splice(i, 1);
    macEdRenderRigheForm();
}

function macEdPezzoTesto(p) {
    return p.matricola ? 'matr. ' + p.matricola : 'in casa senza matricola (n. ' + p.id + ')';
}

function macEdRenderRigheForm() {
    const box = document.getElementById('mac-ed-righe');
    if (!box || !macEdForm) return;
    if (!macEdForm.righe.length) {
        box.innerHTML = '<p class="mac-aiuto">Nessun articolo. Cercalo nel listino qui sopra, oppure aggiungi una riga libera (es. un cavo).</p>';
        return;
    }
    box.innerHTML = macEdForm.righe.map((r, i) => {
        if (r.tipo === 'LIBERA') {
            return '<div class="mac-ed-riga mac-ed-riga-libera">' +
                '<input type="text" data-ed-descr="' + i + '" value="' + macEsc(r.descrizione || '') + '" placeholder="Descrizione (es. CAVO DI RICARICA)">' +
                '<input type="number" data-ed-qta="' + i + '" value="' + (r.quantita || 1) + '" min="1" step="1" inputmode="numeric" title="Quantit&agrave;">' +
                '<button type="button" class="mac-link" onclick="macEdTogliRigaForm(' + i + ')" title="Togli">&#10005;</button>' +
            '</div>';
        }
        const a = macArticolo(r.articolo_id);
        const liberi = macEdLiberiPer(r.articolo_id, i);
        const scelto = r.pezzo_id ? macPezzi.find(p => p.id === r.pezzo_id) : null;
        const opzioni = (scelto && !liberi.some(p => p.id === scelto.id) ? [scelto] : []).concat(liberi);
        return '<div class="mac-ed-riga">' +
            '<div class="mac-ed-riga-nome">' + (a ? macNomeHtml(a) : 'ARTICOLO ' + r.articolo_id) + '</div>' +
            '<select data-ed-pezzo="' + i + '">' +
                opzioni.map(p => '<option value="' + p.id + '"' + (p.id === r.pezzo_id ? ' selected' : '') + '>' + macEsc(macEdPezzoTesto(p)) + '</option>').join('') +
                '<option value=""' + (!r.pezzo_id ? ' selected' : '') + '>DA ORDINARE (non c\'&egrave; in casa)</option>' +
            '</select>' +
            '<button type="button" class="mac-link" onclick="macEdUnoInPiu(' + i + ')" title="Un altro uguale">+1</button>' +
            '<button type="button" class="mac-link" onclick="macEdTogliRigaForm(' + i + ')" title="Togli">&#10005;</button>' +
        '</div>';
    }).join('');
}

// dic 2026: matricola scelta, descrizione e quantita' delle righe libere vengono ricordate
// subito (prima si perdevano quando si aggiungeva un'altra riga e le righe libere non si salvavano)
document.addEventListener('input', function (e) {
    const t = e.target;
    if (!macEdForm || !t || !t.closest || !t.closest('#mac-ed-righe')) return;
    if (t.dataset.edDescr !== undefined) {
        const r = macEdForm.righe[Number(t.dataset.edDescr)];
        if (r) r.descrizione = t.value;
    } else if (t.dataset.edQta !== undefined) {
        const r = macEdForm.righe[Number(t.dataset.edQta)];
        if (r) r.quantita = Math.max(1, parseInt(t.value, 10) || 1);
    }
});
document.addEventListener('change', function (e) {
    const t = e.target;
    if (!macEdForm || !t || !t.closest || !t.closest('#mac-ed-righe')) return;
    if (t.dataset.edPezzo !== undefined) {
        const r = macEdForm.righe[Number(t.dataset.edPezzo)];
        if (r) r.pezzo_id = t.value ? Number(t.value) : null;
        macEdRenderRigheForm();   // le altre righe non possono avere la stessa matricola
    }
});

function macEdFirmaFormRender() {
    const box = document.getElementById('mac-ed-firma-box');
    if (!box || !macEdForm || !macEdForm.firma) return;
    const f = macEdForm.firma;
    box.innerHTML = f.immagine
        ? '<img class="ord-firma-img" src="' + f.immagine + '" alt="Firma">' +
          '<div class="ord-firma-azioni">' +
            '<button type="button" class="btn-back mac-btn-piccolo" onclick="macEdFirmaForm()">&#9997;&#65039; Rifai la firma</button>' +
            '<button type="button" class="btn-back mac-btn-piccolo" onclick="macEdForm.firma.immagine=null;macEdFirmaFormRender()">Cancella firma</button>' +
          '</div>'
        : '<button type="button" class="ord-firma-btn" onclick="macEdFirmaForm()">&#9997;&#65039; ' + f.titolo +
          '<small>facoltativa: si pu&ograve; fare anche dopo, dal documento</small></button>';
}

function macEdFirmaForm() {
    if (typeof ordFirmaApri === 'function' && macEdForm && macEdForm.firma) ordFirmaApri(macEdForm.firma);
}

function macEdRigheValide() {
    const errori = [];
    const righe = macEdForm.righe.filter(r => r.tipo !== 'LIBERA' || String(r.descrizione || '').trim());
    if (!righe.length) errori.push('Aggiungi almeno un articolo o una riga libera');
    righe.forEach(r => {
        if (r.tipo === 'MACCHINA' && r.pezzo_id) {
            const p = macPezzi.find(x => x.id === r.pezzo_id);
            if (!p || p.stato !== 'IN_CASA' || p.cliente || macInEsposizione(p)) {
                errori.push('La macchina ' + (p && p.matricola ? 'matr. ' + p.matricola : 'scelta') + ' non &egrave; pi&ugrave; disponibile: scegline un&#39;altra');
            }
        }
    });
    return { righe: righe, errori: errori };
}

// Inserisce le righe e manda in esposizione le macchine scelte
async function macEdScriviRighe(d, righe, dal) {
    const c = macEspCollaboratore(d.collaboratore_id);
    const nomeColl = c ? c.nome : macEdNomeDest(d);
    const giaDentro = macEdRigheDi(d.id).length;
    const nuove = righe.map((r, k) => {
        if (r.tipo === 'LIBERA') {
            return { doc_id: d.id, posizione: giaDentro + k + 1, tipo: 'LIBERA', descrizione: listinoPulisciTesto(r.descrizione) || String(r.descrizione).toUpperCase(),
                quantita: Math.max(1, Number(r.quantita) || 1), stato: 'ESPOSTA' };
        }
        const a = macArticolo(r.articolo_id);
        const p = r.pezzo_id ? macPezzi.find(x => x.id === r.pezzo_id) : null;
        return { doc_id: d.id, posizione: giaDentro + k + 1, tipo: 'MACCHINA', articolo_id: r.articolo_id, pezzo_id: p ? p.id : null,
            descrizione: macEdDescrArticolo(a), codice: a ? (a.modello || null) : null, matricola: p ? (p.matricola || null) : null,
            quantita: 1, stato: p ? 'ESPOSTA' : 'DA_ORDINARE' };
    });
    const { data, error } = await supabaseClient.from('macchine_esposizione_righe').insert(nuove).select('*');
    if (error) throw error;
    (data || []).forEach(x => macEdRighe.push(x));
    for (const r of (data || []).filter(x => x.pezzo_id)) {
        const p = macPezzi.find(x => x.id === r.pezzo_id);
        if (!p) continue;
        await macEspAggiorna(p, { esposizione_id: d.collaboratore_id, esposizione_dal: dal },
            { tipo: 'ESPOSIZIONE', dettaglio: 'IN CONTO ESPOSIZIONE PRESSO ' + nomeColl + ' DAL ' + macDataCorta(dal) + ' - DOC. N. ' + macEdNumero(d) });
    }
}

async function macEdSalvaNuovo() {
    const btn = document.getElementById('mac-ed-salva');
    const collId = Number(document.getElementById('mac-ed-coll').value);
    const data = document.getElementById('mac-ed-data').value || macEspOggi();
    const scadenza = document.getElementById('mac-ed-scad').value;
    const ddtN = listinoPulisciTesto(document.getElementById('mac-ed-ddt-n').value) || null;
    const ddtD = document.getElementById('mac-ed-ddt-d').value || null;
    const note = listinoPulisciTesto(document.getElementById('mac-ed-note').value) || null;
    const v = macEdRigheValide();
    const errori = [];
    if (!collId) errori.push('Scegli il destinatario');
    if (!scadenza) errori.push('Metti la scadenza');
    else if (scadenza < data) errori.push('La scadenza &egrave; prima della data del documento');
    const tutti = errori.concat(v.errori);
    if (tutti.length) { await showCustomAlert(tutti.join('<br>'), 'Conto esposizione', '&#9888;&#65039;'); return; }
    const c = macEspCollaboratore(collId);
    btn.disabled = true;
    try {
        const ana = c && c.easy_anagrafica_id ? await macEdAnagrafica(c.easy_anagrafica_id) : null;
        const anno = Number(String(data).slice(0, 4));
        const { data: ult, error: e1 } = await supabaseClient.from('macchine_esposizione_doc').select('numero').eq('anno', anno)
            .order('numero', { ascending: false }).limit(1);
        if (e1) throw e1;
        let numero = (ult && ult.length ? ult[0].numero : 0) + 1;
        const riga = {
            numero: numero, anno: anno, collaboratore_id: collId,
            destinatario: ana ? anaNome(ana) : (c ? c.nome : null),
            indirizzo: ana ? (anaIndirizzo(ana) || null) : null,
            codice_fiscale: ana ? (ana.codfisc || null) : null,
            partita_iva: ana ? (ana.piva || null) : null,
            easy_anagrafica_id: c ? (c.easy_anagrafica_id || null) : null,
            data: data, scadenza: scadenza, ddt_numero: ddtN, ddt_data: ddtD, note: note,
            firma: macEdForm.firma && macEdForm.firma.immagine ? macEdForm.firma.immagine : null,
            created_by: macUtente()
        };
        let ris = await supabaseClient.from('macchine_esposizione_doc').insert([riga]).select('*').single();
        if (ris.error && ris.error.code === '23505') {   // stesso numero appena preso da un altro: prendo il successivo
            riga.numero = numero + 1;
            ris = await supabaseClient.from('macchine_esposizione_doc').insert([riga]).select('*').single();
        }
        if (ris.error) throw ris.error;
        const d = ris.data;
        macEdDocs.unshift(d);
        await macEdScriviRighe(d, v.righe, data);
        btn.disabled = false;
        macEdDopoAzione();
        macEdApriDettaglio(d.id);
    } catch (err) {
        console.error('Errore documento conto esposizione:', err);
        btn.disabled = false;
        await showCustomAlert('Errore:<br>' + macEsc(err.message || String(err)) +
            (/macchine_esposizione/i.test(err.message || '') ? '<br><br>Esegui su Supabase <strong>supabase/esposizione-documenti.sql</strong>.' : ''), 'Errore', '&#10060;');
        await macEdCarica();
        macEdDopoAzione();
    }
}

async function macEdSalvaAggiunte() {
    const d = macEdDoc(macEdForm && macEdForm.docId);
    if (!d) return;
    const v = macEdRigheValide();
    if (v.errori.length) { await showCustomAlert(v.errori.join('<br>'), 'Conto esposizione', '&#9888;&#65039;'); return; }
    const btn = document.getElementById('mac-ed-salva');
    btn.disabled = true;
    try {
        await macEdScriviRighe(d, v.righe, macEspOggi());
    } catch (err) {
        btn.disabled = false;
        await showCustomAlert('Errore:<br>' + macEsc(err.message || String(err)), 'Errore', '&#10060;');
        await macEdCarica();
        return;
    }
    btn.disabled = false;
    macEdDopoAzione();
    macEdApriDettaglio(d.id);
}

// ---------- Dettaglio ----------
function macEdApriDettaglio(docId) {
    const d = macEdDoc(docId);
    if (!d) return;
    macEdAperto = docId;
    macEdCambioAperto = null;
    macEdForm = null;
    document.getElementById('mac-ed-titolo').innerHTML = '&#128196; Conto esposizione N. ' + macEdNumero(d);
    macEdRenderDettaglio();
    document.getElementById('mac-ed-modal').classList.remove('hidden');
}

function macEdRenderDettaglio() {
    const d = macEdDoc(macEdAperto);
    const box = document.getElementById('mac-ed-corpo');
    if (!d || !box) return;
    const righe = macEdRigheDi(d.id).filter(r => r.stato !== 'TOLTA');
    const annullato = !!d.annullato_at;
    const riga = r => {
        const st = MAC_ED_STATI[r.stato] || { testo: r.stato, cls: '' };
        const selezionabile = !annullato && r.stato === 'ESPOSTA';
        let azioni = '';
        if (!annullato && r.stato === 'ESPOSTA') {
            azioni = '<button type="button" class="btn-back mac-btn-piccolo" onclick="macEdRientra(' + r.id + ')">&#8617;&#65039; Rientrata</button>' +
                (r.tipo === 'MACCHINA' && r.pezzo_id ? '<button type="button" class="mac-link" onclick="macEdApriCambio(' + r.id + ')" title="La matricola data &egrave; un&#39;altra">cambia matricola</button>' : '');
            if (r.tipo === 'MACCHINA' && r.pezzo_id && macEdCambioAperto === r.id) {
                const liberi = macEspDisponibili(r.articolo_id);
                azioni += '<div class="mac-ed-cambio">' + (liberi.length
                    ? '<label>Matricola giusta</label><select id="mac-ed-cambio-' + r.id + '">' +
                        liberi.map(p => '<option value="' + p.id + '">' + macEsc(macEdPezzoTesto(p)) + '</option>').join('') + '</select>' +
                      '<button type="button" class="btn-primary mac-btn-piccolo" onclick="macEdCambiaPezzo(' + r.id + ')">&#128260; Cambia</button>'
                    : '<small class="mac-aiuto">Nessun&#39;altra macchina uguale in casa. Se &egrave; sbagliata solo la matricola scritta, correggila dalla scheda della macchina nell&#39;inventario.</small>') +
                    '<button type="button" class="mac-link" onclick="macEdApriCambio(null)">annulla</button></div>';
            }
        } else if (!annullato && r.stato === 'DA_ORDINARE') {
            const liberi = macEspDisponibili(r.articolo_id);
            azioni = (liberi.length
                ? '<select id="mac-ed-assegna-' + r.id + '">' + liberi.map(p => '<option value="' + p.id + '">' + macEsc(macEdPezzoTesto(p)) + '</option>').join('') + '</select>' +
                  '<button type="button" class="btn-primary mac-btn-piccolo" onclick="macEdAssegna(' + r.id + ')">&#128993; Manda</button>'
                : '<small class="mac-aiuto">non ancora in casa</small>') +
                '<button type="button" class="mac-link" onclick="macEdTogliRiga(' + r.id + ')">togli</button>';
        }
        return '<div class="mac-ed-dett-riga">' +
            (selezionabile ? '<input type="checkbox" class="mac-ed-sel" value="' + r.id + '" title="Seleziona per Venduta">' : '<span class="mac-ed-sel-vuoto"></span>') +
            '<div class="mac-ed-dett-testo"><strong>' + macEsc(r.descrizione || '') + '</strong>' +
                '<small>' + [r.matricola ? 'matr. ' + macEsc(r.matricola) : '', r.tipo === 'LIBERA' ? 'q.t&agrave; ' + Number(r.quantita) : '']
                    .filter(Boolean).join(' &middot; ') + '</small></div>' +
            '<span class="mac-ed-st ' + st.cls + '">' + st.testo + '</span>' +
            '<span class="mac-ed-dett-az">' + azioni + '</span>' +
        '</div>';
    };
    const haEsposte = righe.some(r => r.stato === 'ESPOSTA');
    box.innerHTML =
        (annullato ? '<p class="mac-ed-annullato">ANNULLATO il ' + macDataCorta(d.annullato_at) + '</p>' : '') +
        '<div class="mac-ed-testa">' +
            '<div><strong>' + macEsc(macEdNomeDest(d)) + '</strong>' +
                (d.indirizzo ? '<small>' + macEsc(d.indirizzo) + '</small>' : '') +
                ((d.codice_fiscale || d.partita_iva) ? '<small>' + [d.codice_fiscale ? 'C.F. ' + macEsc(d.codice_fiscale) : '', d.partita_iva ? 'P.IVA ' + macEsc(d.partita_iva) : ''].filter(Boolean).join(' &middot; ') + '</small>' : '') +
            '</div>' +
            '<div class="mac-ed-testa-dx">del ' + macDataCorta(d.data) + '<br>' + macEdScadenzaHtml(d) + '</div>' +
        '</div>' +
        (annullato ? '' :
        '<details class="mac-ed-modifica"><summary>&#9999;&#65039; Scadenza, DDT e note</summary>' +
            '<div class="mac-ed-griglia">' +
                '<div><label>Scadenza (proroga)</label><input type="date" id="mac-ed-m-scad" value="' + (d.scadenza || '') + '"></div>' +
                '<div><label>Rif. DDT n.</label><input type="text" id="mac-ed-m-ddt-n" value="' + macEsc(d.ddt_numero || '') + '" autocomplete="off"></div>' +
                '<div><label>Data DDT</label><input type="date" id="mac-ed-m-ddt-d" value="' + (d.ddt_data || '') + '"></div>' +
            '</div>' +
            '<label>Note</label><textarea id="mac-ed-m-note" rows="2">' + macEsc(d.note || '') + '</textarea>' +
            '<button type="button" class="btn-primary mac-btn-piccolo" onclick="macEdSalvaModifica()">&#128190; Salva</button>' +
        '</details>') +
        (!annullato && (d.ddt_numero || d.note) ? '<p class="mac-aiuto">' + [d.ddt_numero ? 'Rif. DDT n. ' + macEsc(d.ddt_numero) + (d.ddt_data ? ' del ' + macDataCorta(d.ddt_data) : '') : '', d.note ? macEsc(d.note) : ''].filter(Boolean).join(' &middot; ') + '</p>' : '') +
        '<div class="mac-ed-dett-righe">' + (righe.length ? righe.map(riga).join('') : '<p class="mac-aiuto">Nessuna riga.</p>') + '</div>' +
        (haEsposte ? '<p class="mac-aiuto">&#129534; <strong>Venduta</strong>: spunta le righe vendute al collaboratore e premi il pulsante: si apre il nuovo ordine cliente intestato a lui, con il suo prezzo.</p>' : '') +
        '<div class="mac-ed-dett-pulsanti">' +
            (haEsposte ? '<button type="button" class="btn-primary" onclick="macEdVendiSelezionate()">&#129534; Venduta &rarr; ordine cliente</button>' : '') +
            (annullato ? '' : '<button type="button" class="btn-back" onclick="macEdAggiungiRighe(' + d.id + ')">&#10133; Aggiungi</button>') +
            '<button type="button" class="btn-back" onclick="macEdVedi(' + d.id + ')">&#128065;&#65039; Vedi documento</button>' +
            (annullato ? '' : '<button type="button" class="btn-back" onclick="macEdFirma(' + d.id + ')">&#9997;&#65039; ' + (d.firma ? 'Rifai la firma' : 'Firma') + '</button>') +
            (annullato ? '' : '<button type="button" class="mac-link mac-ed-annulla" onclick="macEdAnnulla(' + d.id + ')">Annulla documento</button>') +
        '</div>';
}

function macEdChiudi() {
    document.getElementById('mac-ed-modal').classList.add('hidden');
    if (macEdForm) { macPickerChiudi('mac-ed-art-search'); }
    macEdForm = null;
    macEdAperto = null;
}

// Dopo ogni azione: ridisegno la scheda e il dettaglio aperto
function macEdDopoAzione() {
    macEdAggiornaBadge();
    if ((macSessione('macchineTab') || '') === 'esposizione' && typeof macEspRender === 'function') macEspRender();
    if (macEdAperto && !document.getElementById('mac-ed-modal').classList.contains('hidden') && !macEdForm) macEdRenderDettaglio();
}

async function macEdAggiornaRiga(id, agg) {
    const { error } = await supabaseClient.from('macchine_esposizione_righe').update(agg).eq('id', id);
    if (error) throw error;
    const r = macEdRighe.find(x => x.id === id);
    if (r) Object.assign(r, agg);
}

async function macEdSalvaModifica() {
    const d = macEdDoc(macEdAperto);
    if (!d) return;
    const agg = {
        scadenza: document.getElementById('mac-ed-m-scad').value || null,
        ddt_numero: listinoPulisciTesto(document.getElementById('mac-ed-m-ddt-n').value) || null,
        ddt_data: document.getElementById('mac-ed-m-ddt-d').value || null,
        note: listinoPulisciTesto(document.getElementById('mac-ed-m-note').value) || null,
        updated_at: new Date().toISOString(), updated_by: macUtente()
    };
    if (!agg.scadenza) { await showCustomAlert('La scadenza serve.', 'Conto esposizione', '&#9888;&#65039;'); return; }
    const { error } = await supabaseClient.from('macchine_esposizione_doc').update(agg).eq('id', d.id);
    if (error) { await showCustomAlert('Errore:<br>' + macEsc(error.message), 'Errore', '&#10060;'); return; }
    Object.assign(d, agg);
    macEdDopoAzione();
}

function macEdFirma(docId) {
    const d = macEdDoc(docId);
    if (!d || typeof ordFirmaApri !== 'function') return;
    ordFirmaApri({
        titolo: 'Firma del destinatario per ricevuta', immagine: null,
        onFatta: async (f) => {
            const { error } = await supabaseClient.from('macchine_esposizione_doc').update({ firma: f.immagine, updated_at: new Date().toISOString(), updated_by: macUtente() }).eq('id', d.id);
            if (error) { await showCustomAlert('Errore:<br>' + macEsc(error.message), 'Errore', '&#10060;'); return; }
            d.firma = f.immagine;
            macEdDopoAzione();
        }
    });
}

// ---------- Azioni sulle righe ----------
async function macEdRientra(rigaId) {
    const r = macEdRighe.find(x => x.id === rigaId);
    if (!r) return;
    if (r.tipo === 'MACCHINA' && r.pezzo_id && macInEsposizione(macPezzi.find(p => p.id === r.pezzo_id))) {
        await macEspRientra(r.pezzo_id);   // chiede conferma, rimette la macchina disponibile e chiude la riga
        return;
    }
    if (!window.confirm((r.descrizione || 'Riga') + (r.tipo === 'LIBERA' ? ' (q.ta\' ' + Number(r.quantita) + ')' : '') + ' e\' rientrata?')) return;
    try {
        await macEdAggiornaRiga(r.id, { stato: 'RIENTRATA', chiusa_at: new Date().toISOString(), chiusa_da: macUtente() });
    } catch (err) {
        await showCustomAlert('Errore:<br>' + macEsc(err.message), 'Errore', '&#10060;');
        return;
    }
    macEdDopoAzione();
}

// dic 2026: CAMBIA MATRICOLA di una macchina gia' data (era stata scelta quella sbagliata).
// La macchina giusta va in esposizione (stessa data), quella sbagliata torna in casa disponibile;
// la riga del documento prende la matricola giusta. Tutto resta nello storico della macchina.
function macEdApriCambio(rigaId) {
    macEdCambioAperto = rigaId;
    macEdRenderDettaglio();
}

async function macEdCambiaPezzo(rigaId) {
    const r = macEdRighe.find(x => x.id === rigaId);
    const d = r ? macEdDoc(r.doc_id) : null;
    const sel = document.getElementById('mac-ed-cambio-' + rigaId);
    const nuovo = sel ? macPezzi.find(x => x.id === Number(sel.value)) : null;
    const vecchio = r ? macPezzi.find(x => x.id === r.pezzo_id) : null;
    if (!r || !d || !nuovo) return;
    if (nuovo.stato !== 'IN_CASA' || nuovo.cliente || macInEsposizione(nuovo)) {
        await showCustomAlert('Questa macchina non &egrave; pi&ugrave; disponibile.', 'Conto esposizione', '&#9888;&#65039;');
        return;
    }
    const prima = vecchio && vecchio.matricola ? 'matr. ' + vecchio.matricola : 'la macchina scelta';
    const dopo = nuovo.matricola ? 'matr. ' + nuovo.matricola : 'la macchina n. ' + nuovo.id;
    if (!window.confirm('Nel documento N. ' + macEdNumero(d) + ' al posto di ' + prima + ' va ' + dopo + '?\n\n' +
        prima + ' torna in casa, disponibile.')) return;
    const c = macEspCollaboratore(d.collaboratore_id);
    const nomeColl = c ? c.nome : macEdNomeDest(d);
    const dal = (vecchio && vecchio.esposizione_dal) || d.data || macEspOggi();
    try {
        await macEspAggiorna(nuovo, { esposizione_id: d.collaboratore_id, esposizione_dal: dal },
            { tipo: 'ESPOSIZIONE', dettaglio: 'IN CONTO ESPOSIZIONE PRESSO ' + nomeColl + ' DAL ' + macDataCorta(dal) + ' - DOC. N. ' + macEdNumero(d) + ' (CORREZIONE MATRICOLA)' });
        if (vecchio && macInEsposizione(vecchio)) {
            await macEspAggiorna(vecchio, { esposizione_id: null, esposizione_dal: null },
                { tipo: 'ESPOSIZIONE', dettaglio: 'CORREZIONE MATRICOLA DOC. N. ' + macEdNumero(d) + ': NON ERA PRESSO ' + nomeColl + ' - TORNA DISPONIBILE' });
        }
        await macEdAggiornaRiga(r.id, { pezzo_id: nuovo.id, matricola: nuovo.matricola || null });
    } catch (err) {
        await showCustomAlert('Errore:<br>' + macEsc(err.message || String(err)), 'Errore', '&#10060;');
        await macEdCarica();
    }
    macEdCambioAperto = null;
    macEspDopo();
}

// Chiamata da macEspRientra (anche dal quaderno / finestra della macchina): chiude la riga del documento
async function macEdPezzoChiuso(pezzoId, stato) {
    const r = macEdRigaDiPezzo(pezzoId);
    if (!r) return;
    try {
        await macEdAggiornaRiga(r.id, { stato: stato, chiusa_at: new Date().toISOString(), chiusa_da: macUtente() });
    } catch (err) {
        console.error('Riga del documento non aggiornata:', err);
    }
}

async function macEdAssegna(rigaId) {
    const r = macEdRighe.find(x => x.id === rigaId);
    const d = r ? macEdDoc(r.doc_id) : null;
    const sel = document.getElementById('mac-ed-assegna-' + rigaId);
    const p = sel ? macPezzi.find(x => x.id === Number(sel.value)) : null;
    if (!r || !d || !p) return;
    if (p.stato !== 'IN_CASA' || p.cliente || macInEsposizione(p)) {
        await showCustomAlert('Questa macchina non &egrave; pi&ugrave; disponibile.', 'Conto esposizione', '&#9888;&#65039;');
        return;
    }
    const c = macEspCollaboratore(d.collaboratore_id);
    try {
        await macEspAggiorna(p, { esposizione_id: d.collaboratore_id, esposizione_dal: macEspOggi() },
            { tipo: 'ESPOSIZIONE', dettaglio: 'IN CONTO ESPOSIZIONE PRESSO ' + (c ? c.nome : macEdNomeDest(d)) + ' DAL ' + macDataCorta(macEspOggi()) + ' - DOC. N. ' + macEdNumero(d) });
        await macEdAggiornaRiga(r.id, { pezzo_id: p.id, matricola: p.matricola || null, stato: 'ESPOSTA' });
    } catch (err) {
        await showCustomAlert('Errore:<br>' + macEsc(err.message), 'Errore', '&#10060;');
        return;
    }
    macEspDopo();
}

async function macEdTogliRiga(rigaId) {
    const r = macEdRighe.find(x => x.id === rigaId);
    if (!r || !window.confirm('Togliere dal documento ' + (r.descrizione || 'la riga') + ' (da ordinare)?')) return;
    try {
        await macEdAggiornaRiga(r.id, { stato: 'TOLTA', chiusa_at: new Date().toISOString(), chiusa_da: macUtente() });
    } catch (err) {
        await showCustomAlert('Errore:<br>' + macEsc(err.message), 'Errore', '&#10060;');
        return;
    }
    macEdDopoAzione();
}

async function macEdAnnulla(docId) {
    const d = macEdDoc(docId);
    if (!d) return;
    const righe = macEdRigheDi(d.id);
    const esposte = righe.filter(r => r.stato === 'ESPOSTA' && r.tipo === 'MACCHINA' && r.pezzo_id);
    if (!window.confirm('Annullare il documento N. ' + macEdNumero(d) + '?\n\n' +
        (esposte.length ? 'Le ' + esposte.length + ' macchine ancora in esposizione tornano DISPONIBILI in negozio.\n' : '') +
        'Le righe gia\' vendute restano negli ordini clienti.')) return;
    try {
        for (const r of esposte) {
            const p = macPezzi.find(x => x.id === r.pezzo_id);
            if (p && macInEsposizione(p)) {
                await macEspAggiorna(p, { esposizione_id: null, esposizione_dal: null },
                    { tipo: 'ESPOSIZIONE', dettaglio: 'DOC. CONTO ESPOSIZIONE N. ' + macEdNumero(d) + ' ANNULLATO - TORNA DISPONIBILE' });
            }
        }
        const adesso = new Date().toISOString();
        for (const r of righe.filter(x => x.stato === 'ESPOSTA' || x.stato === 'DA_ORDINARE')) {
            await macEdAggiornaRiga(r.id, { stato: 'TOLTA', chiusa_at: adesso, chiusa_da: macUtente() });
        }
        const { error } = await supabaseClient.from('macchine_esposizione_doc').update({ annullato_at: adesso, updated_at: adesso, updated_by: macUtente() }).eq('id', d.id);
        if (error) throw error;
        d.annullato_at = adesso;
    } catch (err) {
        await showCustomAlert('Errore:<br>' + macEsc(err.message), 'Errore', '&#10060;');
        await macEdCarica();
    }
    macEspDopo();
}

// ---------- Venduta: nuovo ordine cliente intestato al collaboratore ----------
function macEdVendiSelezionate() {
    const ids = Array.from(document.querySelectorAll('#mac-ed-corpo .mac-ed-sel:checked')).map(x => Number(x.value));
    if (!ids.length) { showCustomAlert('Spunta le righe vendute.', 'Conto esposizione', '&#8505;&#65039;'); return; }
    const righe = ids.map(id => macEdRighe.find(r => r.id === id)).filter(Boolean);
    const d = macEdDoc(righe[0].doc_id);
    macEdVendi(righe.filter(r => r.tipo === 'MACCHINA' && r.pezzo_id).map(r => r.pezzo_id),
        righe.filter(r => r.tipo === 'LIBERA'), d ? d.collaboratore_id : null, d ? d.id : null);
}

// pezzi: id delle macchine in esposizione; libere: righe LIBERA del documento
function macEdVendi(pezzi, libere, collId, docId) {
    if (!collId && pezzi.length) {
        const p = macPezzi.find(x => x.id === pezzi[0]);
        collId = p ? p.esposizione_id : null;
    }
    sessionStorage.setItem('ordEspVendita', JSON.stringify({
        coll_id: collId || null, doc_id: docId || null, pezzi: pezzi,
        libere: (libere || []).map(r => ({ id: r.id, descrizione: r.descrizione, quantita: Number(r.quantita) || 1 }))
    }));
    sessionStorage.setItem('ordiniTab', 'nuovo');
    if (!document.getElementById('mac-ed-modal').classList.contains('hidden')) macEdChiudi();
    if (typeof macChiudiPezzo === 'function' && !document.getElementById('mac-pezzo-modal').classList.contains('hidden')) macChiudiPezzo();
    openSection('ordini-clienti');
}

// Chiamata da openOrdiniClienti: riempie il nuovo ordine
async function macEdVenditaUsa() {
    const testo = sessionStorage.getItem('ordEspVendita');
    if (!testo) return;
    sessionStorage.removeItem('ordEspVendita');
    let v;
    try { v = JSON.parse(testo); } catch (e) { return; }
    if (ordInModifica) {
        await showCustomAlert('Stai modificando un ordine gi&agrave; salvato: chiudi la modifica, poi rifai "Venduta" dal conto esposizione.', 'Conto esposizione', '&#9888;&#65039;');
        return;
    }
    ordNuovoModulo();
    ordEspPermessi = new Set(v.pezzi || []);
    macEdVenditaInCorso = { doc_id: v.doc_id, libere: (v.libere || []).map(x => x.id), co_id: v.co_id || null };
    for (const id of v.pezzi || []) {
        const p = macPezzi.find(x => x.id === id);
        if (p && macInEsposizione(p)) await ordAggiungiPezzo(p);
    }
    (v.libere || []).forEach(x => {
        ordFormRighe.push({ articolo_id: null, descrizione: x.descrizione || '', codice: '', quantita: x.quantita || 1, prezzo_totale: null,
            disponibilita: 'LIBERA', prezzoManuale: true, unitario: null });
    });
    // Fase D: ordine mandato dal collaboratore dalla sua pagina (articoli con il prezzo gia' confermato)
    const nonTrovati = [];
    (v.articoli || []).forEach(x => {
        const a = macArticolo(x.articolo_id);
        if (!a) { nonTrovati.push(x.descrizione || ('articolo ' + x.articolo_id)); return; }
        ordAggiungiArticolo(a);
        const r = ordFormRighe[ordFormRighe.length - 1];
        r.quantita = x.quantita || 1;
        r.prezzo_totale = Math.round((Number(x.prezzo) || 0) * r.quantita * 100) / 100;
        r.prezzoManuale = true;
        r.prezzoFissoCollab = true;
        if (typeof ordDisponibilitaProposta === 'function') r.disponibilita = ordDisponibilitaProposta(r);
    });
    const c = v.coll_id ? macEspCollaboratore(v.coll_id) : null;
    // Fase C: prezzo del collaboratore (listino meno il suo sconto)
    let conPrezzo = (v.articoli || []).length;
    if (typeof macClPrezzo === 'function') {
        ordFormRighe.forEach(r => {
            if (!r.articolo_id || r.prezzoFissoCollab) return;
            const unit = macClPrezzo(macArticolo(r.articolo_id), c);
            if (unit === null) return;
            r.prezzo_totale = Math.round(unit * (r.quantita || 1) * 100) / 100;
            r.prezzoManuale = true;
            conPrezzo++;
        });
    }
    const ana = c && c.easy_anagrafica_id ? await macEdAnagrafica(c.easy_anagrafica_id) : null;
    if (ana) ordCliScegliEasy(ana);
    else if (c) {
        const cerca = document.getElementById('ord-cliente-cerca');
        if (cerca) cerca.value = c.nome;
    }
    const d = v.doc_id ? macEdDoc(v.doc_id) : null;
    const note = document.getElementById('ord-note');
    if (note && !note.value) note.value = v.co_id ? 'ORDINE COLLABORATORE N. ' + v.co_id + (v.note ? ' - ' + v.note : '')
        : 'DA CONTO ESPOSIZIONE' + (d ? ' N. ' + macEdNumero(d) : '');
    ordSwitchTab('nuovo');
    ordRenderFormRighe();
    if (v.co_id) {
        await showCustomAlert('Ordine del collaboratore <strong>' + macEsc(c ? c.nome : '') + '</strong> (N. ' + v.co_id + ') nel nuovo ordine cliente, con i prezzi che ha visto lui.<br><br>' +
            'Controlla per ogni riga <strong>disponibile / da ordinare</strong> (e la matricola), metti il metodo di pagamento e salva.' +
            (nonTrovati.length ? '<br><br>&#9888;&#65039; Non pi&ugrave; nel listino: ' + nonTrovati.map(macEsc).join(', ') : '') +
            (!ana ? '<br><br>&#9888;&#65039; Il collaboratore non &egrave; collegato a EASY: cercalo come cliente.' : ''), 'Ordine collaboratore', '&#128722;');
        return;
    }
    await showCustomAlert('Nuovo ordine per <strong>' + macEsc(c ? c.nome : 'il collaboratore') + '</strong> con le righe vendute dal conto esposizione.<br><br>' +
        (conPrezzo
            ? '&#128176; Il prezzo &egrave; gi&agrave; quello del <strong>collaboratore</strong> (sconto ' + macClPercento(macClScontoDi(c)) + '): controllalo, metti il metodo di pagamento e salva.<br>'
            : '&#128176; Metti il <strong>prezzo del collaboratore</strong> (manca lo sconto: &egrave; proposto quello di listino), il metodo di pagamento e salva.<br>') +
        'Le macchine escono dal conto esposizione quando salvi l&#39;ordine.' +
        (!ana ? '<br><br>&#9888;&#65039; Il collaboratore non &egrave; collegato a EASY: cercalo come cliente.' : ''), 'Venduta', '&#129534;');
}

// Chiamata da ordSalva dopo il salvataggio: le macchine vendute escono dal conto esposizione
async function macEdDopoOrdine(ordineId) {
    const inCorso = macEdVenditaInCorso;
    macEdVenditaInCorso = null;
    const adesso = new Date().toISOString();
    const utente = macUtente();
    const vendute = macPezzi.filter(p => p.ordine_id === ordineId && p.esposizione_id);
    const log = [];
    const rimpiazzi = [];
    for (const p of vendute) {
        const collId = p.esposizione_id;
        const c = macEspCollaboratore(collId);
        const r = macEdRigaDiPezzo(p.id);
        const { error } = await supabaseClient.from('macchine_pezzi').update({ esposizione_id: null, esposizione_dal: null, updated_at: adesso, updated_by: utente }).eq('id', p.id);
        if (error) { console.error('Esposizione non tolta:', error); continue; }
        p.esposizione_id = null;
        p.esposizione_dal = null;
        log.push({ pezzo_id: p.id, articolo_id: p.articolo_id, tipo: 'ESPOSIZIONE', stato_prima: p.stato, stato_dopo: p.stato,
            cliente: p.cliente || null, matricola: p.matricola || null, netto: p.netto_carico,
            dettaglio: 'VENDUTA DAL CONTO ESPOSIZIONE' + (c ? ' DI ' + c.nome : '') });
        if (r) {
            try { await macEdAggiornaRiga(r.id, { stato: 'VENDUTA', ordine_id: ordineId, chiusa_at: adesso, chiusa_da: utente }); }
            catch (err) { console.error('Riga del documento non aggiornata:', err); }
            rimpiazzi.push({ doc: macEdDoc(r.doc_id), articolo_id: p.articolo_id });
        } else if (c) {
            rimpiazzi.push({ doc: null, coll: c, articolo_id: p.articolo_id });
        }
    }
    // Fase D: ordine del collaboratore evaso con questo ordine cliente
    if (inCorso && inCorso.co_id) {
        const { error } = await supabaseClient.from('collab_ordini').update({ ordine_id: ordineId }).eq('id', inCorso.co_id);
        if (error) console.error('Ordine collaboratore non collegato:', error);
        else if (typeof macClOrdini !== 'undefined') { const o = macClOrdini.find(x => x.id === inCorso.co_id); if (o) o.ordine_id = ordineId; }
    }
    if (inCorso && inCorso.libere && inCorso.libere.length) {
        for (const id of inCorso.libere) {
            try { await macEdAggiornaRiga(id, { stato: 'VENDUTA', ordine_id: ordineId, chiusa_at: adesso, chiusa_da: utente }); }
            catch (err) { console.error('Riga libera non aggiornata:', err); }
        }
    }
    if (log.length) await macRegistra(log);
    // Rimpiazzo: un'altra uguale disponibile da mandare al posto di quella venduta
    for (const x of rimpiazzi) {
        const libere = macEspDisponibili(x.articolo_id).sort((a, b) => String(a.data_carico || '').localeCompare(String(b.data_carico || '')) || a.id - b.id);
        if (!libere.length) continue;
        const a = macArticolo(x.articolo_id);
        const nome = x.doc ? macEdNomeDest(x.doc) : x.coll.nome;
        if (!window.confirm('Mandare a ' + nome + ' un\'altra ' + macNome(a) + ' al posto di quella venduta?\n\n' +
            'In casa ne hai ' + libere.length + (libere[0].matricola ? ' (proposta: matr. ' + libere[0].matricola + ')' : '') + '.' +
            (x.doc ? '\nVa nel documento N. ' + macEdNumero(x.doc) + '.' : ''))) continue;
        try {
            if (x.doc && !x.doc.annullato_at) await macEdScriviRighe(x.doc, [{ tipo: 'MACCHINA', articolo_id: x.articolo_id, pezzo_id: libere[0].id }], macEspOggi());
            else await macEspManda(libere[0].id, x.coll.id, macEspOggi());
        } catch (err) {
            await showCustomAlert('Errore:<br>' + macEsc(err.message), 'Errore', '&#10060;');
        }
    }
}

// ---------- PDF ----------
function macEdPdfHtml(d) {
    const casella = (si) => '<span class="ordd-casella">' + (si ? '&#10005;' : '') + '</span>';
    const campo = (etichetta, valore, colspan) => '<td class="ordd-etich">' + etichetta + '</td><td class="ordd-val"' + (colspan ? ' colspan="' + colspan + '"' : '') + '>' + macEsc(valore || '') + '</td>';
    const righe = macEdRigheDi(d.id).filter(r => r.stato !== 'TOLTA');
    // stessi articoli senza matricola nello stesso stato = una riga con la quantita'
    const gruppi = [];
    righe.forEach(r => {
        const g = (r.tipo === 'MACCHINA' && !r.matricola) ? gruppi.find(x => x.tipo === 'MACCHINA' && !x.matricola && x.articolo_id === r.articolo_id && x.stato === r.stato) : null;
        if (g) g.quantita += 1;
        else gruppi.push(Object.assign({}, r, { quantita: Number(r.quantita) || 1 }));
    });
    const conStato = righe.some(r => r.stato !== 'ESPOSTA');
    const tabella = gruppi.map(r =>
        '<tr><td>' + macEsc(r.descrizione || '') + (r.matricola ? '<div class="ordd-matr">Matr. ' + macEsc(r.matricola) + '</div>' : '') + '</td>' +
        '<td>' + macEsc(r.codice || '') + '</td>' +
        '<td class="rpt-n">' + r.quantita + '</td>' +
        (conStato ? '<td>' + ((MAC_ED_STATI[r.stato] || {}).testo || r.stato) + '</td>' : '') + '</tr>').join('');
    return '<div class="rpt-pagina ordd ordd-lungo">' +
        '<table class="rpt-testa"><tr>' +
            '<td class="rpt-testa-logo"><img src="' + aziendaLogo() + '" alt="" class="rpt-logo ordd-logo"></td>' +
            '<td class="rpt-titoli">' +
                '<div class="rpt-titolo">Conto esposizione N. ' + macEdNumero(d) + '</div>' +
                '<div class="rpt-sotto ordd-data">Data <strong>' + macDataCorta(d.data) + '</strong> &middot; Scadenza <strong>' + (d.scadenza ? macDataCorta(d.scadenza) : '-') + '</strong></div>' +
                (d.annullato_at ? '<div class="rpt-sotto"><strong>ANNULLATO</strong></div>' : '') +
                '<div class="rpt-sotto rpt-azienda">' + aziendaIntestazioneHtml() + '</div>' +
            '</td>' +
        '</tr></table>' +
        '<div class="rpt-sezione">Destinatario</div>' +
        '<table class="ordd-dati"><colgroup><col style="width:13%"><col style="width:39%"><col style="width:10%"><col style="width:38%"></colgroup>' +
            '<tr>' + campo('Destinatario', macEdNomeDest(d), 3) + '</tr>' +
            '<tr>' + campo('Indirizzo', d.indirizzo, 3) + '</tr>' +
            '<tr>' + campo('C.F.', d.codice_fiscale) + campo('P.IVA', d.partita_iva) + '</tr>' +
            '<tr>' + campo('Rif. DDT', d.ddt_numero ? d.ddt_numero + (d.ddt_data ? ' del ' + macDataCorta(d.ddt_data) : '') : '', 3) + '</tr>' +
            '<tr>' + campo('Note', d.note, 3) + '</tr>' +
        '</table>' +
        '<div class="rpt-sezione">Materiale in conto esposizione a titolo gratuito</div>' +
        '<table class="rpt-tab ordd-righe"><thead><tr>' +
            '<th style="width:' + (conStato ? '52' : '64') + '%">Articolo</th><th style="width:20%">Codice</th><th class="rpt-n" style="width:10%">Q.t&agrave;</th>' +
            (conStato ? '<th style="width:18%">Stato</th>' : '') +
        '</tr></thead><tbody>' + tabella + '</tbody></table>' +
        '<p class="ordd-condizioni">' + MAC_ED_CONDIZIONI + '</p>' +
        '<table class="ordd-firme"><tr>' +
            '<td class="ordd-firme-sx"></td>' +
            '<td class="ordd-firma">' + (d.firma ? '<img src="' + d.firma + '" alt="Firma">' : '<div class="ordd-firma-vuota"></div>') +
                '<div class="ordd-firma-linea">Firma del destinatario per ricevuta</div></td>' +
        '</tr></table>' +
    '</div>';
}

function macEdPdf(docId) {
    const d = macEdDoc(docId);
    if (!d || typeof pdfCreaDaHtml !== 'function') return;
    const nome = String(macEdNomeDest(d)).replace(/[^A-Z0-9 ]+/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
    pdfApriInScheda(async () => {
        const pdf = await pdfCreaDaHtml(macEdPdfHtml(d), {
            margini: { alto: 10, sx: 10, basso: 10, dx: 10 }, tagli: 'tr, .ordd-condizioni', numeriPagina: true
        });
        return pdf.output('blob');
    }, 'CONTO ESPOSIZIONE ' + String(d.numero).padStart(4, '0') + '-' + d.anno + (nome ? ' ' + nome : '') + '.pdf');
}

// dic 2026: VEDI DOCUMENTO dentro l'app (sopra la finestra del documento), senza scaricare niente.
// Da li' c'e' comunque PDF / Stampa se serve.
function macEdVedi(docId) {
    const d = macEdDoc(docId);
    if (!d) return;
    let ov = document.getElementById('mac-ed-vedi');
    if (!ov) {
        ov = document.createElement('div');
        ov.id = 'mac-ed-vedi';
        ov.className = 'mac-ed-vedi';
        ov.addEventListener('click', function (e) { if (e.target === ov) macEdVediChiudi(); });
        document.body.appendChild(ov);
    }
    ov.innerHTML =
        '<div class="mac-ed-vedi-barra">' +
            '<strong>Conto esposizione N. ' + macEdNumero(d) + '</strong>' +
            '<button type="button" class="btn-back mac-btn-piccolo" onclick="macEdPdf(' + d.id + ')">&#128196; PDF / Stampa</button>' +
            '<button type="button" class="btn-primary mac-btn-piccolo" onclick="macEdVediChiudi()">Chiudi</button>' +
        '</div>' +
        '<div class="mac-ed-vedi-scorri"><div class="mac-ed-vedi-foglio">' + macEdPdfHtml(d) + '</div></div>';
    ov.classList.remove('hidden');
    // da telefono il foglio A4 si rimpicciolisce per stare nello schermo
    const foglio = ov.querySelector('.mac-ed-vedi-foglio');
    const scala = Math.min(1, (window.innerWidth - 24) / 794);
    foglio.style.zoom = scala < 1 ? String(scala) : '';
}

function macEdVediChiudi() {
    const ov = document.getElementById('mac-ed-vedi');
    if (ov) { ov.classList.add('hidden'); ov.innerHTML = ''; }
}

// Esc chiude la finestra
window.macEdChiudi = macEdChiudi;
window.macEdVedi = macEdVedi;
window.macEdVediChiudi = macEdVediChiudi;
window.macEdApriCambio = macEdApriCambio;
window.macEdCambiaPezzo = macEdCambiaPezzo;
