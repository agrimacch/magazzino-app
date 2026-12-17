// ========================================
// AGRIDESK v9.5.0 - FASE 2: BOLLE (DDT) DELLE MACCHINE  (scheda "Bolle" dell'Inventario Macchine)
// ----------------------------------------
// 1. REGISTRA: fornitore, numero, data, foto/PDF; per ogni modello si scelgono le macchine in attesa arrivate
//    (AGRIDESK propone, decide chi registra: mai in automatico)                       -> DA_CONTROLLARE
// 2. CONTROLLA: "Confermo: controllata" -> nel quaderno l'angolino "bolla ricevuta", resta "Controllata da ...",
//    si stampa per l'archivio                                                          -> CONTROLLATA
// 3. CARICA: si leggono le matricole e le macchine entrano in casa (macCaricaPezzi con le macchine scelte)
//    e AGRIDESK dice se gli ordini al fornitore sono arrivati tutti                   -> CARICATA
// Le bolle da controllare compaiono nella Scrivania di tutti (bolContaScrivania).
// Database: supabase/bolle-setup.sql (macchine_bolle, macchine_bolle_righe, macchine_pezzi.bolla_id, cartella "bolle").
// Livelli (z-index): finestre bolle 10025 (sopra le finestre macchine 10000-10020, sotto la scelta arrivi 10040).
// ========================================
const BOL_STATI = {
    DA_CONTROLLARE: { t: 'Da controllare', c: 'bol-st-dacontr' },
    CONTROLLATA:    { t: 'Controllata, da caricare', c: 'bol-st-contr' },
    CARICATA:       { t: 'Caricata', c: 'bol-st-caricata' },
    ANNULLATA:      { t: 'Annullata', c: 'bol-st-annullata' }
};
let bolElenco = [];
let bolRighe = {};          // bolla_id -> [righe]
let bolFiltro = 'DA_FARE';
let bolOk = true;           // false se lo script bolle-setup.sql non e' ancora stato eseguito
let bolForm = null;         // bolla in registrazione/modifica: { id, fornitore, numero, data, note, foto_path, file, righe: [{ art, qta, pezzi: [ids], proposti }] }

function bolEsc(v) { return macEsc(v); }
function bolChiSono() {
    let n = '';
    try { if (typeof currentUserNome !== 'undefined' && currentUserNome) n = currentUserNome; } catch (e) { /* niente */ }
    return n || macUtente() || '';
}
function bolDataIt(d) { return d ? macDataCorta(d) : ''; }
function bolDataOra(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    return macData(ts) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}
function bolTitolo(b) {
    return (b.fornitore ? b.fornitore + ' - ' : '') + 'DDT ' + b.numero + (b.data ? ' del ' + bolDataIt(b.data) : '');
}

// ---------- lettura ----------
async function bolCarica() {
    const { data, error } = await supabaseClient.from('macchine_bolle').select('*').order('created_at', { ascending: false }).limit(400);
    if (error) { bolOk = false; bolElenco = []; bolRighe = {}; return error; }
    bolOk = true;
    bolElenco = data || [];
    bolRighe = {};
    const ids = bolElenco.map(b => b.id);
    for (let i = 0; i < ids.length; i += 200) {
        const r = await supabaseClient.from('macchine_bolle_righe').select('*').in('bolla_id', ids.slice(i, i + 200)).order('id');
        if (r.error) return r.error;
        (r.data || []).forEach(x => { (bolRighe[x.bolla_id] = bolRighe[x.bolla_id] || []).push(x); });
    }
    return null;
}

async function bolApri() {
    const box = document.getElementById('bol-lista');
    if (!box) return;
    box.innerHTML = '<div class="card"><p style="text-align:center">&#8987; Carico le bolle...</p></div>';
    const err = await bolCarica();
    if (err) {
        box.innerHTML = '<div class="card"><p style="text-align:center">&#9888;&#65039; Le bolle non sono ancora attive: esegui una volta lo script <strong>supabase/bolle-setup.sql</strong> su Supabase.</p>' +
            '<p class="mac-aiuto" style="text-align:center">' + bolEsc(err.message || '') + '</p></div>';
        return;
    }
    const tgb = document.getElementById('bol-telegram');
    if (tgb) tgb.classList.toggle('hidden', currentUserRole !== 'admin');
    bolRender();
    if (window.bolDaAprire) { const id = window.bolDaAprire; window.bolDaAprire = null; bolDettaglio(id); }
    bolPuliziaAnnuale().catch(e => console.warn('Pulizia bolle:', e));
}

// v9.6.0: Bolle e' una sezione del menu laterale. Servono quaderno, ordini al fornitore e listino.
async function openBolle() {
    if (typeof macPuoGestire === 'function' && !macPuoGestire()) return;
    const box = document.getElementById('bol-lista');
    try {
        if (!macCaricato) {
            if (box) box.innerHTML = '<div class="card"><p style="text-align:center">&#8987; Caricamento...</p></div>';
            await Promise.all([typeof listinoArticoliAggiorna === 'function' ? listinoArticoliAggiorna() : Promise.resolve(), macCaricaDati()]);
        }
    } catch (e) {
        if (box) box.innerHTML = '<div class="card"><p style="text-align:center">&#10060; Errore: ' + bolEsc(e.message || e) + '</p></div>';
        return;
    }
    await bolApri();
}

// ---------- elenco ----------
function bolNMacchine(b) { return (bolRighe[b.id] || []).reduce((s, r) => s + r.qta, 0); }

function bolRender() {
    const box = document.getElementById('bol-lista');
    if (!box) return;
    document.querySelectorAll('#bol-filtri [data-bol-filtro]').forEach(x => x.classList.toggle('active', x.dataset.bolFiltro === bolFiltro));
    const ric = listinoPulisciTesto((document.getElementById('bol-search') || {}).value || '') || '';
    const conta = { DA_CONTROLLARE: 0, CONTROLLATA: 0, BOZZA: 0 };
    bolElenco.forEach(b => { if (b.bozza && b.stato !== 'ANNULLATA') conta.BOZZA++; else if (conta[b.stato] !== undefined) conta[b.stato]++; });
    const lbl = document.getElementById('bol-conta');
    if (lbl) lbl.innerHTML = (conta.BOZZA ? '<strong>' + conta.BOZZA + ' da registrare</strong> &middot; ' : '') + conta.DA_CONTROLLARE + ' da controllare &middot; ' + conta.CONTROLLATA + ' da caricare';
    const lista = bolElenco.filter(b => {
        const bozza = b.bozza && b.stato !== 'ANNULLATA';
        if (bolFiltro === 'DA_FARE' && b.stato !== 'DA_CONTROLLARE' && b.stato !== 'CONTROLLATA') return false;
        if (bolFiltro === 'DA_REGISTRARE' && !bozza) return false;
        if (bolFiltro === 'DA_CONTROLLARE' && (b.stato !== 'DA_CONTROLLARE' || bozza)) return false;
        if (['DA_FARE', 'TUTTE', 'DA_REGISTRARE', 'DA_CONTROLLARE'].indexOf(bolFiltro) === -1 && b.stato !== bolFiltro) return false;
        if (ric) {
            const t = [b.fornitore, b.numero, b.note, b.created_by, b.controllata_by].concat((bolRighe[b.id] || []).map(r => {
                const a = macArticolo(r.articolo_id); return a ? macNome(a) : '';
            })).join(' ').toUpperCase();
            if (!ric.split(' ').every(x => t.indexOf(x) !== -1)) return false;
        }
        return true;
    });
    if (!lista.length) { box.innerHTML = '<div class="card"><p class="mac-aiuto" style="text-align:center">Nessuna bolla.</p></div>'; return; }
    box.innerHTML = '<div class="bol-griglia">' + lista.map(b => {
        const st = b.bozza && b.stato !== 'ANNULLATA' ? { t: 'Da registrare' + (b.origine === 'TELEGRAM' ? ' (Telegram)' : ''), c: 'bol-st-bozza' } : (BOL_STATI[b.stato] || BOL_STATI.DA_CONTROLLARE);
        const modelli = (bolRighe[b.id] || []).map(r => { const a = macArticolo(r.articolo_id); return r.qta + ' &times; ' + bolEsc(a ? macNome(a) : '?'); });
        return '<button type="button" class="card bol-card' + (b.stato === 'ANNULLATA' ? ' bol-card-annullata' : '') + '" data-bol="' + b.id + '">' +
            '<div class="bol-card-testa"><strong>' + bolEsc(bolTitolo(b)) + '</strong><span class="bol-stato ' + st.c + '">' + st.t + '</span></div>' +
            '<div class="bol-card-modelli">' + (modelli.slice(0, 4).join('<br>') || (b.bozza ? '<em>' + bolBozzaRighe(b) + '</em>' : '<em>nessun modello</em>')) + (modelli.length > 4 ? '<br>... altri ' + (modelli.length - 4) : '') + '</div>' +
            '<div class="bol-card-piede">' + (b.bozza ? 'mandata da ' + bolEsc(b.inviata_da || macChi(b.created_by)) + ' il ' + bolDataOra(b.created_at)
                : bolNMacchine(b) + ' macchine &middot; registrata da ' + bolEsc(macChi(b.created_by)) + ' il ' + macData(b.created_at)) +
            (b.controllata_by ? '<br>&#10004; Controllata da <strong>' + bolEsc(b.controllata_by) + '</strong> il ' + bolDataOra(b.controllata_at) : '') +
            (b.foto_path ? ' &middot; &#128206; foto' : '') + '</div></button>';
    }).join('') + '</div>';
}

// ---------- macchine in attesa (candidati) ----------
// Macchine gia' prese da un'altra bolla non ancora caricata o annullata
function bolPezziOccupati(tranneBolla) {
    const occ = {};
    bolElenco.forEach(b => {
        if (b.id === tranneBolla || b.stato === 'CARICATA' || b.stato === 'ANNULLATA') return;
        (bolRighe[b.id] || []).forEach(r => (r.pezzi || []).forEach(id => { occ[id] = b; }));
    });
    return occ;
}

function bolCandidati(artId) {
    return typeof macCandidatiCarico === 'function' ? macCandidatiCarico(artId) : [];
}

// Proposta: le prime N ordinate al fornitore libere da altre bolle (prima i clienti che aspettano da piu' tempo)
function bolProposta(artId, n, occ, giaScelte) {
    return bolCandidati(artId).filter(p => p.stato === 'ORDINATA' && !occ[p.id] && giaScelte.indexOf(p.id) === -1).slice(0, n).map(p => p.id);
}

function bolCandidatiHtml(i, riga, occ) {
    const cand = bolCandidati(riga.art.id);
    if (!cand.length) return '<p class="mac-aiuto">Nessuna macchina in attesa di questo modello: entrano tutte come disponibili.</p>';
    const gruppi = [];
    cand.forEach(p => {
        const k = p.stato === 'ORDINATA' ? 'of' + (p.ordine_fornitore_id || 0) : 'da';
        let g = gruppi.find(x => x.k === k);
        if (!g) { g = { k: k, of: p.stato === 'ORDINATA' ? macOf(p.ordine_fornitore_id) : null, pezzi: [] }; gruppi.push(g); }
        g.pezzi.push(p);
    });
    gruppi.sort((x, y) => (x.k === 'da') - (y.k === 'da') || String(x.of ? x.of.data : '0000').localeCompare(String(y.of ? y.of.data : '0000')));
    return gruppi.map(g => {
        const o = g.of;
        const tit = g.k === 'da' ? '<span class="mac-arrivi-daord">Clienti con macchina NON ancora ordinata al fornitore</span>'
            : o ? 'Ordine al fornitore del <strong>' + macDataCorta(o.data) + '</strong>' + (o.operatore ? ' &middot; ' + bolEsc(o.operatore) : '') + (o.consegna ? ' &middot; ' + bolEsc(o.consegna) : '')
            : 'Ordinate al fornitore';
        return '<div class="mac-arrivi-gruppo"><div class="mac-arrivi-gtesta"><span>' + tit + ' <small>(' + g.pezzi.length + ')</small></span>' +
            '<button type="button" class="btn-secondary mac-btn-piccolo" data-bol-gruppo="' + i + '">Spunta tutto questo ordine</button></div>' +
            g.pezzi.map(p => {
                const altra = occ[p.id];
                const num = typeof omOrdineClienteTesto === 'function' ? omOrdineClienteTesto(p) : '';
                const scelta = riga.pezzi.indexOf(p.id) !== -1;
                return '<label class="mac-arrivi-riga' + (altra ? ' bol-occupata' : '') + '">' +
                    '<input type="checkbox" data-bol-riga="' + i + '" data-bol-pezzo="' + p.id + '"' + (scelta ? ' checked' : '') + (altra ? ' disabled' : '') + '>' +
                    '<span class="mac-quadro mac-quadro-mini ' + MAC_STATI[p.stato].classe + '"></span>' +
                    '<span class="mac-arrivi-testo">' + (p.cliente ? '<strong>' + bolEsc(p.cliente) + '</strong>' + (num ? ' <small>(ordine cliente ' + bolEsc(num) + ')</small>' : '') : '<strong>Senza cliente</strong>') +
                    (altra ? '<br><small>gi&agrave; nella bolla ' + bolEsc(bolTitolo(altra)) + '</small>' : '') + '</span>' +
                    (riga.proposti && riga.proposti.indexOf(p.id) !== -1 ? '<span class="mac-arrivi-prop">proposta</span>' : '') + '</label>';
            }).join('') + '</div>';
    }).join('');
}

// ---------- bozze (bolle arrivate dal gruppo Telegram, gia' lette da Claude) ----------
function bolBozzaRighe(b) {
    const r = b.letta && Array.isArray(b.letta.righe) ? b.letta.righe : [];
    return r.length ? r.slice(0, 4).map(x => bolEsc((x.quantita || 1) + ' x ' + (x.codice || x.descrizione || '?'))).join('<br>') : 'da compilare';
}

function bolApriBozza(b) {
    bolForm = {
        id: b.id, fornitore: b.fornitore || '', numero: /^DA VERIFICARE/.test(b.numero || '') ? '' : (b.numero || ''), data: b.data || '',
        note: b.note || '', foto_path: b.foto_path, file: null, righe: [], bozza: true, inviata_da: b.inviata_da || '', acc: {}
    };
    bolChiudi('bol-det-modal');
    bolFormApri();
    // la lettura di Claude fatta all'arrivo: righe riconosciute e proposta (solo con un ordine chiaro)
    if (b.letta && Array.isArray(b.letta.righe)) bolApplicaLettura(b.letta);
}

// ---------- registrazione / modifica ----------
function bolNuova() {
    if (!bolOk) { showCustomAlert('Esegui prima lo script <strong>supabase/bolle-setup.sql</strong> su Supabase.', 'Bolle', '&#9888;&#65039;'); return; }
    bolForm = { id: null, fornitore: '', numero: '', data: '', note: '', foto_path: null, file: null, righe: [], acc: {} };
    bolFormApri();
}

function bolModifica(id) {
    const b = bolElenco.find(x => x.id === id);
    if (!b) return;
    bolForm = {
        id: b.id, fornitore: b.fornitore || '', numero: b.numero || '', data: b.data || '', note: b.note || '', foto_path: b.foto_path, file: null,
        righe: (bolRighe[b.id] || []).map(r => ({ art: macArticolo(r.articolo_id), qta: r.qta, pezzi: (r.pezzi || []).slice(), proposti: [], matricole: (r.matricole || []).slice(), dotazione: r.dotazione || '' })).filter(r => r.art),
        acc: bolAccMappa(b)
    };
    bolChiudi('bol-det-modal');
    bolFormApri();
}

function bolChiudi(id) { const m = document.getElementById(id); if (m) m.remove(); }

function bolModal(id, titolo, corpo, piede) {
    bolChiudi(id);
    const m = document.createElement('div');
    m.id = id;
    m.className = 'modal bol-modal';
    m.innerHTML = '<div class="modal-content mac-modal-content bol-modal-content"><div class="modal-header"><h3>' + titolo + '</h3>' +
        '<button type="button" class="modal-close" data-bol-chiudi="1">&times;</button></div>' +
        '<div class="bol-corpo">' + corpo + '</div>' + (piede ? '<div class="modal-buttons bol-piede">' + piede + '</div>' : '') + '</div>';
    document.body.appendChild(m);
    m.querySelector('[data-bol-chiudi]').addEventListener('click', () => m.remove());
    return m;
}

function bolFormApri() {
    const f = bolForm;
    const marchi = Array.from(new Set(listinoArticoli.map(a => a.marchio).filter(Boolean))).sort();
    const corpo =
        '<div class="bol-form-testa">' +
            '<div class="form-group"><label for="bol-f-forn">Fornitore / marchio</label><input type="text" id="bol-f-forn" list="bol-f-marchi" value="' + bolEsc(f.fornitore) + '" autocomplete="off">' +
                '<datalist id="bol-f-marchi">' + marchi.map(x => '<option value="' + bolEsc(x) + '">').join('') + '</datalist></div>' +
            '<div class="form-group"><label for="bol-f-num">Numero bolla (DDT) *</label><input type="text" id="bol-f-num" value="' + bolEsc(f.numero) + '" autocomplete="off"></div>' +
            '<div class="form-group"><label for="bol-f-data">Data bolla</label><input type="date" id="bol-f-data" value="' + bolEsc(f.data || '') + '"></div>' +
        '</div>' +
        '<div class="form-group"><label for="bol-f-foto">Foto o PDF della bolla</label>' +
            (f.foto_path ? '<div class="mac-aiuto">&#128206; gi&agrave; allegata (sceglierne un&#39;altra la sostituisce)</div>' : '') +
            '<input type="file" id="bol-f-foto" accept="image/*,application/pdf"><div id="bol-f-foto-info" class="mac-aiuto"></div>' +
            '<button type="button" class="btn-secondary bol-leggi" id="bol-f-leggi">&#10024; Leggi la bolla con Claude</button>' +
            '<div id="bol-f-letto"></div></div>' +
        '<div class="form-group"><label for="bol-f-note">Note</label><input type="text" id="bol-f-note" value="' + bolEsc(f.note) + '" autocomplete="off"></div>' +
        '<h4 class="bol-sotto">Cosa c&#39;&egrave; nella bolla</h4>' +
        '<div class="bol-da-ordine"><div class="bol-da-ordine-testa"><strong>Da quali ordini al fornitore arriva?</strong> ' +
            '<span class="mac-aiuto">Spunta uno o pi&ugrave; ordini (o tutta la sezione): le loro macchine entrano nella bolla, poi togli quelle non arrivate.</span></div>' +
            '<input type="text" id="bol-f-of-cerca" placeholder="&#128269; Cerca ordine (marchio, sezione, data, modello...)" autocomplete="off">' +
            '<div id="bol-f-of"></div></div>' +
        '<div class="mac-aiuto bol-oppure">oppure aggiungi un modello a mano:</div>' +
        '<div class="mac-picker bol-picker"><input type="text" id="bol-f-art" placeholder="&#128269; Aggiungi un modello (scrivi marchio o modello)..." autocomplete="off">' +
            '<div id="bol-f-art-res" class="mac-picker-lista hidden"></div></div>' +
        '<div id="bol-f-righe"></div>' +
        '<div id="bol-f-acc"></div>';   // v9.7.1: accessori ordinati al fornitore
    const m = bolModal('bol-form-modal', f.bozza ? 'Registra la bolla arrivata' + (f.inviata_da ? ' da ' + bolEsc(f.inviata_da) : '') + ' (Telegram)' : (f.id ? 'Modifica bolla' : 'Registra una bolla'), corpo,
        (f.bozza ? '<button type="button" class="btn-danger" id="bol-f-scarta">Scarta</button>' : '') +
        '<button type="button" class="btn-secondary" data-bol-chiudi2="1">Chiudi</button><button type="button" class="btn-primary" id="bol-f-salva">Salva bolla</button>');
    const sc = m.querySelector('#bol-f-scarta');
    if (sc) sc.addEventListener('click', async () => { bolChiudi('bol-form-modal'); await bolAnnulla(f.id); });
    m.querySelector('[data-bol-chiudi2]').addEventListener('click', () => m.remove());
    m.querySelector('#bol-f-salva').addEventListener('click', bolSalva);
    macPickerImposta('bol-f-art', 'bol-f-art-res', a => a.attivo && !macIsSet(a.id), bolAggiungiModello);
    bolOfTendina();
    m.querySelector('#bol-f-of').addEventListener('change', e => {
        const c = e.target;
        e.stopPropagation();
        if (c.matches('[data-bol-of]')) { bolOrdineScelto(Number(c.dataset.bolOf), c.checked); return; }
        if (c.matches('[data-bol-sez]')) {
            const ids = String(c.dataset.bolSez).split(',').map(Number);
            ids.forEach(id => bolOrdineScelto(id, c.checked, true));
            bolOfTendina(); bolRenderRighe();
        }
    });
    m.querySelector('#bol-f-of-cerca').addEventListener('input', bolOfTendina);
    m.querySelector('#bol-f-forn').addEventListener('change', bolOfTendina);
    m.querySelector('#bol-f-foto').addEventListener('change', async e => {
        e.stopPropagation();
        const info = document.getElementById('bol-f-foto-info');
        bolForm.file = null;
        try {
            bolForm.file = await bolLeggiFileScelto(e.target.files && e.target.files[0]);
            if (info) info.innerHTML = bolForm.file ? '&#9989; ' + bolEsc(bolForm.file.name) + ' (' + Math.max(1, Math.round(bolForm.file.size / 1024)) + ' KB)' : '';
        } catch (err) {
            e.target.value = '';
            if (info) info.innerHTML = '';
            showCustomAlert(bolEsc(err.message || err), 'File della bolla', '&#9888;&#65039;');
        }
    });
    m.querySelector('#bol-f-leggi').addEventListener('click', bolLeggiConClaude);
    m.addEventListener('change', bolFormCambio);
    m.addEventListener('input', e => { if (e.target.matches('[data-bol-dot]')) bolFormCambio(e); });
    m.addEventListener('click', bolFormClick);
    bolRenderRighe();
    if (!f.acc) f.acc = {};
    bolAccRender();
    setTimeout(() => { const x = document.getElementById(f.id ? 'bol-f-art' : 'bol-f-num'); if (x) x.focus(); }, 50);
}

function bolLeggiTesta() {
    const v = id => (document.getElementById(id) || {}).value || '';
    bolForm.fornitore = listinoPulisciTesto(v('bol-f-forn')) || '';
    bolForm.numero = String(v('bol-f-num')).trim().toUpperCase();
    bolForm.data = v('bol-f-data');
    bolForm.note = listinoPulisciTesto(v('bol-f-note')) || '';
}

// ---------- lettura della bolla con Claude Sonnet (Edge Function leggi-bolla) ----------
// Claude legge numero, data, fornitore e righe; AGRIDESK riconosce i modelli del listino e PROPONE le macchine
// (prima dell'ordine al fornitore che ha il riferimento scritto sulla bolla, es. "rif coupon n ...").
// Le spunte sono solo una proposta: decide chi registra.
function bolNorm(v) { return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }

function bolBase64(blob) {
    return new Promise((ok, ko) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result).split(',')[1] || '');
        r.onerror = () => ko(new Error('File non leggibile'));
        r.readAsDataURL(blob);
    });
}

// Modello del listino per una riga letta: codice articolo uguale, poi modello uguale, poi modello contenuto nel codice/descrizione
function bolTrovaArticolo(riga) {
    if (riga && riga._art) return riga._art;   // v9.6.7: componente di un set gia' spacchettato
    const cod = bolNorm(riga.codice);
    const descr = bolNorm(riga.descrizione);
    const attivi = listinoArticoli.filter(a => a.attivo && !macIsSet(a.id));
    let a = cod && attivi.find(x => bolNorm(x.codice_articolo) === cod);
    if (!a && cod) a = attivi.find(x => bolNorm(x.modello) === cod);
    if (!a) {
        const cand = attivi.filter(x => { const mo = bolNorm(x.modello); return mo.length >= 4 && (cod.indexOf(mo) !== -1 || descr.indexOf(mo) !== -1); });
        cand.sort((x, y) => bolNorm(y.modello).length - bolNorm(x.modello).length);   // il modello piu' lungo (piu' preciso)
        a = cand[0];
    }
    return a || null;
}

// v9.6.7: SET sulla bolla. Regola: in AGRIDESK si ragiona sempre per VOCI SINGOLE (ordini al fornitore, quaderno,
// valore del magazzino). Se il CODICE della riga e' quello di un set del listino (es. Stihl FA10-011-5710 = FSA 30 +AS2+AL1),
// la riga diventa le righe dei suoi componenti (quantita' x quantita' nel set). Matricole e dotazione vanno al
// componente principale (la macchina). Il codice deve essere uguale: niente somiglianze col nome.
function bolTrovaSet(riga) {
    const cod = bolNorm(riga && riga.codice);
    if (!cod) return null;
    return listinoArticoli.find(a => a.attivo && macIsSet(a.id) && bolNorm(a.codice_articolo) === cod) || null;
}
function bolSpacchettaSet(righe) {
    const out = [], set = [];
    righe.forEach(r => {
        const s = bolTrovaSet(r);
        if (!s) { out.push(r); return; }
        const q = Math.max(1, parseInt(r.quantita, 10) || 1);
        const princ = macComponentePrincipale(s.id);
        const comp = macComponenti(s.id).map(c => ({ c: c, art: macArticolo(c.componente_id) })).filter(x => x.art);
        if (!comp.length) { out.push(r); return; }
        set.push(q + ' &times; ' + bolEsc(macNome(s)) + ' &rarr; ' + comp.map(x => (x.c.quantita * q) + ' ' + bolEsc(macNome(x.art))).join(', '));
        comp.forEach(x => {
            const p = princ && x.art.id === princ.id;
            out.push({ _art: x.art, _daSet: s, codice: x.art.codice_articolo || '', descrizione: macNome(x.art), quantita: x.c.quantita * q,
                riferimento: r.riferimento, matricole: p ? (r.matricole || []) : [], dotazione: p ? (r.dotazione || []) : [] });
        });
    });
    return { righe: out, set: set };
}

// Segna (segno = +1) o toglie (segno = -1) gli accessori della bolla come arrivati negli ordini al fornitore
async function bolAccApplica(b, segno) {
    const lista = Array.isArray(b && b.accessori) ? b.accessori : [];
    if (!lista.length) return;
    const adesso = new Date().toISOString();
    const perOf = {};
    lista.forEach(x => { (perOf[x.of_id] = perOf[x.of_id] || []).push(x); });
    for (const ofId of Object.keys(perOf)) {
        const o = macOrdiniFornitore.find(x => x.id === Number(ofId));
        if (!o || !Array.isArray(o.accessori)) continue;
        const nuovi = o.accessori.map(a => {
            const m = perOf[ofId].find(x => x.codice === a.codice);
            if (!m) return a;
            const arr = Math.max(0, Math.min(Number(a.qta || 0), Number(a.arrivati || 0) + segno * Number(m.qta || 0)));
            return Object.assign({}, a, { arrivati: arr, arrivati_at: segno > 0 ? adesso : (arr ? a.arrivati_at : null),
                arrivati_by: segno > 0 ? bolChiSono() : (arr ? a.arrivati_by : null), bolla: segno > 0 ? bolTitolo(b) : (arr ? a.bolla : null) });
        });
        const { error } = await supabaseClient.from('macchine_of_ordini').update({ accessori: nuovi }).eq('id', o.id);
        if (error) throw error;
        o.accessori = nuovi;
    }
}

// ---------- v9.7.1: ACCESSORI nelle bolle ----------
// Gli accessori ordinati al fornitore (righe "accessorio" di macchine_of_ordini.accessori, NON nel magazzino) arrivano
// con le bolle delle macchine. Nella registrazione si spuntano quelli arrivati (proposti se il codice e' sulla bolla);
// con "Confermo: controllata" risultano ARRIVATI nell'ordine al fornitore (annullando la bolla tornano in arrivo).
// bolla.accessori = [{ of_id, codice, descrizione, qta }]   bolForm.acc = { 'of_id|codice': qta }
function bolAccAperti() {
    const out = [];
    (typeof macOrdiniFornitore !== 'undefined' ? macOrdiniFornitore : []).forEach(o => (Array.isArray(o.accessori) ? o.accessori : []).forEach(x => {
        const resto = Number(x.qta || 0) - Number(x.arrivati || 0);
        if (resto > 0) out.push({ of: o, codice: x.codice, descrizione: x.descrizione, nota: x.nota || '', resto: resto, chiave: o.id + '|' + x.codice });
    }));
    return out;
}
function bolAccMappa(b) {
    const m = {};
    (Array.isArray(b && b.accessori) ? b.accessori : []).forEach(x => { m[x.of_id + '|' + x.codice] = Number(x.qta || 0); });
    return m;
}
function bolAccScelti(f) {
    const out = [];
    Object.keys((f && f.acc) || {}).forEach(k => {
        const q = Number(f.acc[k] || 0);
        if (!(q > 0)) return;
        const i = k.indexOf('|');
        const ofId = Number(k.slice(0, i)), codice = k.slice(i + 1);
        const o = macOrdiniFornitore.find(x => x.id === ofId);
        const x = o && Array.isArray(o.accessori) ? o.accessori.find(a => a.codice === codice) : null;
        out.push({ of_id: ofId, codice: codice, descrizione: x ? x.descrizione : codice, qta: q });
    });
    return out;
}
// Righe lette sulla bolla che sono accessori ordinati: le spunto (stesso codice), non vanno tra le "non riconosciute"
function bolAccDaLettura(righe) {
    const usate = new Set();
    const aperti = bolAccAperti();
    righe.forEach((r, n) => {
        const cod = bolNorm(r.codice);
        if (!cod) return;
        let q = Math.max(1, parseInt(r.quantita, 10) || 1);
        aperti.filter(a => bolNorm(a.codice) === cod).forEach(a => {
            if (q <= 0) return;
            const gia = Number(bolForm.acc[a.chiave] || 0);
            const metti = Math.min(q, a.resto - gia);
            if (metti > 0) { bolForm.acc[a.chiave] = gia + metti; q -= metti; usate.add(n); }
        });
    });
    return usate;
}
function bolAccHtml() {
    const aperti = bolAccAperti();
    // anche quelli gia' scelti in questa bolla (in modifica)
    Object.keys(bolForm.acc || {}).forEach(k => { if (!aperti.some(a => a.chiave === k)) {
        const s = bolAccScelti({ acc: { [k]: bolForm.acc[k] } })[0];
        if (s) aperti.push({ of: macOrdiniFornitore.find(o => o.id === s.of_id) || { id: s.of_id }, codice: s.codice, descrizione: s.descrizione, nota: '', resto: s.qta, chiave: k });
    } });
    if (!aperti.length) return '';
    aperti.sort((x, y) => (bolForm.acc[y.chiave] ? 1 : 0) - (bolForm.acc[x.chiave] ? 1 : 0) || String(x.of.marchio || '').localeCompare(String(y.of.marchio || '')));
    return '<h4 class="bol-sotto">&#128295; Accessori ordinati al fornitore <small>(non entrano in magazzino: spunta quelli arrivati con questa bolla)</small></h4>' +
        '<div class="bol-acc">' + aperti.map(a => {
            const q = Number(bolForm.acc[a.chiave] || 0);
            return '<label class="bol-acc-riga' + (q ? ' bol-acc-si' : '') + '"><input type="checkbox" data-bol-acc="' + bolEsc(a.chiave) + '"' + (q ? ' checked' : '') + '>' +
                '<span><strong>' + bolEsc(a.descrizione) + '</strong> <small>' + bolEsc(a.codice) + ' &middot; ordine ' + bolEsc(a.of.marchio || '') + ' del ' + (a.of.data ? macDataCorta(a.of.data) : '?') +
                ' &middot; in arrivo ' + a.resto + (a.nota ? ' &middot; ' + bolEsc(a.nota) : '') + '</small></span>' +
                '<input type="number" min="0" max="' + a.resto + '" value="' + (q || a.resto) + '" data-bol-acc-qta="' + bolEsc(a.chiave) + '" title="Quanti ne sono arrivati"' + (q ? '' : ' disabled') + '></label>';
        }).join('') + '</div>';
}
function bolAccRender() {
    const box = document.getElementById('bol-f-acc');
    if (box) box.innerHTML = bolAccHtml();
}

// Ordini al fornitore il cui riferimento (nota) compare sulla bolla: es. "RIF COUPON N 45012963705"
function bolOrdiniDaRiferimenti(testi) {
    const numeri = [];
    testi.forEach(t => (String(t || '').match(/\d{5,}/g) || []).forEach(n => numeri.push(n)));
    if (!numeri.length) return [];
    return macOrdiniFornitore.filter(o => o.note && numeri.some(n => String(o.note).indexOf(n) !== -1)).map(o => o.id);
}

async function bolLeggiConClaude() {
    bolLeggiTesta();
    const box = document.getElementById('bol-f-letto');
    const btn = document.getElementById('bol-f-leggi');
    let file = bolForm.file;
    try {
        if (!file && bolForm.foto_path) file = await bolScaricaFile({ foto_path: bolForm.foto_path });
        if (!file) { showCustomAlert('Scegli prima la foto o il PDF della bolla.', 'Leggi la bolla', '&#9888;&#65039;'); return; }
        btn.disabled = true;
        btn.innerHTML = '&#8987; Claude sta leggendo la bolla...';
        const pdf = /pdf/i.test(file.type || '') || /\.pdf$/i.test(file.name || bolForm.foto_path || '');
        if (!pdf) file = await bolComprimiFoto(file);
        const marchi = Array.from(new Set(listinoArticoli.map(a => a.marchio).filter(Boolean)));
        const { data, error } = await supabaseClient.functions.invoke('leggi-bolla', {
            body: { file: await bolBase64(file), media_type: pdf ? 'application/pdf' : (file.type || 'image/jpeg'), marchi: marchi }
        });
        if (error || !data || !data.ok) {
            let msg = (data && data.errore) || (error && error.message) || 'errore sconosciuto';
            try { if (error && error.context && error.context.json) { const j = await error.context.json(); if (j && j.errore) msg = j.errore; } } catch (e) { /* niente */ }
            throw new Error(msg);
        }
        bolApplicaLettura(data.bolla || {});
    } catch (e) {
        const manca = /leggi-bolla|not found|404|Failed to send/i.test(String(e.message || e));
        showCustomAlert(manca ? 'La lettura con Claude non &egrave; ancora attiva: va pubblicata la funzione <strong>leggi-bolla</strong> su Supabase (con la chiave di Anthropic).'
            : 'Claude non &egrave; riuscito a leggere la bolla:<br>' + bolEsc(e.message || e), 'Leggi la bolla', '&#9888;&#65039;');
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '&#10024; Leggi la bolla con Claude'; }
    }
    void box;
}

function bolApplicaLettura(l) {
    const set = (id, v) => { const el = document.getElementById(id); if (el && v && !el.value) el.value = v; };
    set('bol-f-num', String(l.numero || '').trim().toUpperCase());
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(l.data || ''))) set('bol-f-data', l.data);
    set('bol-f-forn', listinoPulisciTesto(l.fornitore || '') || '');
    bolLeggiTesta();
    const spac = bolSpacchettaSet(Array.isArray(l.righe) ? l.righe : []);   // v9.6.7: set -> voci singole
    // v9.7.1: righe che sono ACCESSORI ordinati al fornitore (stesso codice): spuntati tra gli accessori, non tra i modelli
    if (!bolForm.acc) bolForm.acc = {};
    const accUsate = bolAccDaLettura(spac.righe);
    const nAcc = accUsate.size;
    const righe = spac.righe.filter((r, n) => !accUsate.has(n));
    const ofRif = bolOrdiniDaRiferimenti([].concat(l.riferimenti || [], righe.map(r => r.riferimento)));
    const occ = bolPezziOccupati(bolForm.id);
    // Senza riferimenti: l'ordine (o gli ordini) che contiene PIU' merce di questa bolla (stessi modelli, quantita')
    // e' quello giusto con piu' probabilita'. Punteggio per ordine = macchine della bolla che puo' coprire.
    const richiesta = {};
    righe.forEach(r => { const a = bolTrovaArticolo(r); if (a) richiesta[a.id] = (richiesta[a.id] || 0) + Math.max(1, parseInt(r.quantita, 10) || 1); });
    const punti = {};
    macPezzi.filter(p => p.stato === 'ORDINATA' && p.ordine_fornitore_id && !occ[p.id] && richiesta[p.articolo_id]).forEach(p => {
        const k = p.ordine_fornitore_id + ':' + p.articolo_id;
        punti[k] = (punti[k] || 0) + 1;
    });
    const copertura = {};
    Object.keys(punti).forEach(k => { const [of, art] = k.split(':').map(Number); copertura[of] = (copertura[of] || 0) + Math.min(punti[k], richiesta[art]); });
    const ofMigliori = Object.keys(copertura).map(Number).sort((x, y) => copertura[y] - copertura[x]);
    const nonTrovate = [];
    let aggiunte = 0;
    righe.forEach(r => {
        const q = Math.max(1, parseInt(r.quantita, 10) || 1);
        const a = bolTrovaArticolo(r);
        if (!a) { nonTrovate.push(r); return; }
        let riga = bolForm.righe.find(x => x.art.id === a.id);
        if (!riga) { riga = { art: a, qta: 0, pezzi: [], proposti: [] }; bolForm.righe.push(riga); }
        riga.qta += q;
        riga.matricole = (riga.matricole || []).concat((Array.isArray(r.matricole) ? r.matricole : []).map(x => String(x || '').trim().toUpperCase()).filter(Boolean));
        // v9.6.4: dotazione del kit (es. Stihl: guida, catena, copribarra) -> la vede il magazziniere
        const dot = (Array.isArray(r.dotazione) ? r.dotazione : [r.dotazione]).map(x => String(x || '').trim()).filter(Boolean);
        if (dot.length) riga.dotazione = Array.from(new Set(String(riga.dotazione || '').split(' · ').filter(Boolean).concat(dot))).join(' · ');
        // proposta: prima le macchine dell'ordine col riferimento della riga (o della bolla), poi le altre in attesa
        const ofRiga = bolOrdiniDaRiferimenti([r.riferimento]);
        const prefer = ofRiga.length ? ofRiga : (ofRif.length ? ofRif : ofMigliori);
        const gia = [];
        bolForm.righe.forEach(x => gia.push.apply(gia, x.pezzi));
        const liberi = bolCandidati(a.id).filter(p => p.stato === 'ORDINATA' && !occ[p.id] && gia.indexOf(p.id) === -1);
        // SOLO le macchine degli ordini indicati dal riferimento o di quello che contiene la merce della bolla.
        // Nessuna regola "a caso": se non c'e' un ordine chiaro, niente spunte e sceglie chi registra.
        const pos = p => prefer.indexOf(p.ordine_fornitore_id);
        liberi.filter(p => pos(p) !== -1).sort((x, y) => pos(x) - pos(y))
            .slice(0, riga.qta - riga.pezzi.length).forEach(p => { riga.pezzi.push(p.id); riga.proposti.push(p.id); });
        if (!riga.pezzi.length && bolCandidati(a.id).some(p => p.stato === 'ORDINATA')) riga.scegliTu = true;
        aggiunte++;
    });
    bolOfTendina();
    bolRenderRighe();
    bolAccRender();
    const box = document.getElementById('bol-f-letto');
    if (box) {
        box.innerHTML = '<div class="bol-letto ' + (nonTrovate.length ? 'bol-letto-avviso' : 'bol-letto-ok') + '">' +
            '&#10024; Claude ha letto: <strong>' + bolEsc(l.numero || '?') + '</strong>' + (l.data ? ' del ' + bolEsc(macDataCorta(l.data)) : '') +
            ' &middot; ' + righe.length + ' righe, ' + aggiunte + ' riconosciute nel listino' +
            (spac.set.length ? '<br>&#129513; <strong>Set divisi nelle voci singole:</strong> ' + spac.set.join('; ') : '') +
            (nAcc ? '<br>&#128295; <strong>' + nAcc + ' accessori</strong> ordinati al fornitore riconosciuti: spuntati in fondo (controlla le quantit&agrave;).' : '') +
            (ofRif.length ? ' &middot; riferimento trovato in ' + ofRif.length + ' ordin' + (ofRif.length === 1 ? 'e' : 'i')
                : (ofMigliori.length ? ' &middot; nessun riferimento: proposto l&#39;ordine con pi&ugrave; merce uguale' : '')) +
            (nonTrovate.length ? '<br><strong>Non riconosciute (aggiungile a mano se servono):</strong><ul>' +
                nonTrovate.map(r => '<li>' + bolEsc((r.codice ? r.codice + ' - ' : '') + (r.descrizione || '')) + ' (q.t&agrave; ' + bolEsc(r.quantita || 1) + ')</li>').join('') + '</ul>' : '') +
            '<br><em>Controlla numero, data e spunte: &egrave; una proposta.</em></div>';
    }
}

// Copia in memoria il file scelto, subito: su iPad un file preso da "File"/iCloud letto piu' tardi puo' risultare vuoto (0 byte)
async function bolLeggiFileScelto(f) {
    if (!f) return null;
    const buf = await f.arrayBuffer();
    if (!buf || !buf.byteLength) throw new Error('Il file scelto risulta vuoto (0 byte). Se &egrave; su iCloud/File, aprilo o scaricalo prima sull&#39;iPad, oppure scegli un&#39;altra copia.');
    return new File([buf], f.name || 'bolla', { type: f.type || (/\.pdf$/i.test(f.name || '') ? 'application/pdf' : 'image/jpeg') });
}

function bolAggiungiModello(a) {
    document.getElementById('bol-f-art').value = '';
    bolLeggiTesta();
    const esiste = bolForm.righe.find(r => r.art.id === a.id);
    if (esiste) { esiste.qta++; bolRiproponi(esiste); }
    else {
        const r = { art: a, qta: 1, pezzi: [], proposti: [] };
        bolForm.righe.push(r);
        bolRiproponi(r);
        if (!bolForm.fornitore && a.marchio) { bolForm.fornitore = a.marchio; const fe = document.getElementById('bol-f-forn'); if (fe && !fe.value) fe.value = a.marchio; }
    }
    bolRenderRighe();
}

// Ordini al fornitore con macchine ancora in arrivo (libere da altre bolle), dal piu' vecchio.
// Se e' scritto il fornitore, prima quelli di quel marchio.
function bolOfAperti() {
    const occ = bolPezziOccupati(bolForm ? bolForm.id : null);
    const giaQui = [];
    if (bolForm) bolForm.righe.forEach(r => giaQui.push.apply(giaQui, r.pezzi));
    const per = {};
    macPezzi.filter(p => p.stato === 'ORDINATA' && p.ordine_fornitore_id && !occ[p.id]).forEach(p => {
        const r = per[p.ordine_fornitore_id] || (per[p.ordine_fornitore_id] = { id: p.ordine_fornitore_id, of: macOf(p.ordine_fornitore_id), n: 0, qui: 0 });
        r.n++;
        if (giaQui.indexOf(p.id) !== -1) r.qui++;
    });
    const forn = String((document.getElementById('bol-f-forn') || {}).value || '').trim().toUpperCase();
    return Object.values(per).sort((x, y) => {
        const fx = forn && x.of && String(x.of.marchio || '').toUpperCase() === forn ? 0 : 1;
        const fy = forn && y.of && String(y.of.marchio || '').toUpperCase() === forn ? 0 : 1;
        return fx - fy || String(x.of ? x.of.data : '0000').localeCompare(String(y.of ? y.of.data : '0000')) || x.id - y.id;
    });
}

// Elenco degli ordini al fornitore aperti, raggruppati per sezione (COUPON, PRESTAGIONALE, ORDINI NORMALE...),
// con il dettaglio dei modelli. Spuntato = le sue macchine sono nella bolla.
function bolOfTendina() {
    const box = document.getElementById('bol-f-of');
    if (!box) return;
    const ric = listinoPulisciTesto((document.getElementById('bol-f-of-cerca') || {}).value || '') || '';
    const occ = bolPezziOccupati(bolForm ? bolForm.id : null);
    let lista = bolOfAperti().map(r => {
        const pezzi = macPezzi.filter(p => p.stato === 'ORDINATA' && p.ordine_fornitore_id === r.id && !occ[p.id]);
        const perArt = {};
        pezzi.forEach(p => { perArt[p.articolo_id] = (perArt[p.articolo_id] || 0) + 1; });
        r.modelli = Object.keys(perArt).map(id => { const a = macArticolo(Number(id)); return perArt[id] + ' &times; ' + bolEsc(a ? macNome(a) : '?'); });
        r.sezione = macOfNomeSezione(r.of);
        r.clienti = pezzi.filter(p => p.cliente).length;
        return r;
    });
    if (ric) {
        lista = lista.filter(r => {
            const o = r.of || {};
            const tt = [o.marchio, r.sezione, o.operatore, o.consegna, o.note, macDataCorta(o.data), r.modelli.join(' ')].join(' ').toUpperCase().replace(/&TIMES;/g, '');
            return ric.split(' ').every(x => tt.indexOf(x) !== -1);
        });
    }
    if (!lista.length) { box.innerHTML = '<p class="mac-aiuto">' + (ric ? 'Nessun ordine trovato.' : 'Nessun ordine al fornitore con macchine in arrivo.') + '</p>'; return; }
    const sezioni = [];
    lista.forEach(r => {
        const k = (r.of && r.of.marchio ? r.of.marchio : '') + ' | ' + r.sezione;
        let g = sezioni.find(x => x.k === k);
        if (!g) { g = { k: k, marchio: r.of ? r.of.marchio : '', nome: r.sezione, ordini: [] }; sezioni.push(g); }
        g.ordini.push(r);
    });
    box.innerHTML = sezioni.map(g => {
        const tutti = g.ordini.every(r => r.qui > 0 && r.qui === r.n);
        return '<div class="bol-sez"><label class="bol-sez-testa"><input type="checkbox" data-bol-sez="' + g.ordini.map(r => r.id).join(',') + '"' + (tutti ? ' checked' : '') + '>' +
            '<span><strong>' + bolEsc((g.marchio ? g.marchio + ' - ' : '') + g.nome) + '</strong> <small>(' + g.ordini.length + ' ordin' + (g.ordini.length === 1 ? 'e' : 'i') + ') &middot; tutta la sezione</small></span></label>' +
            g.ordini.map(r => {
                const o = r.of || {};
                return '<label class="bol-of' + (r.qui ? ' bol-of-scelto' : '') + '"><input type="checkbox" data-bol-of="' + r.id + '"' + (r.qui ? ' checked' : '') + '>' +
                    '<span class="bol-of-testo"><strong>Ordine del ' + macDataCorta(o.data) + '</strong>' + (o.operatore ? ' ' + bolEsc(o.operatore) : '') +
                    (o.consegna ? ' &middot; ' + bolEsc(o.consegna) : '') + ' &middot; <strong>' + r.n + '</strong> in arrivo' + (r.clienti ? ' (' + r.clienti + ' per clienti)' : '') +
                    (r.qui ? ' &middot; <span class="bol-ok">' + r.qui + ' in questa bolla</span>' : '') +
                    (o.note ? '<br><span class="bol-of-note">' + bolEsc(o.note) + '</span>' : '') +
                    '<br><small>' + r.modelli.join(' &middot; ') + '</small></span></label>';
            }).join('') + '</div>';
    }).join('');
}

// Spunta / togli spunta a un ordine: entrano o escono dalla bolla tutte le sue macchine in arrivo
function bolOrdineScelto(ofId, si, senzaRender) {
    if (si) bolPrendiOrdine(ofId, true);
    else {
        bolLeggiTesta();
        const delOrdine = macPezzi.filter(p => p.ordine_fornitore_id === ofId).map(p => p.id);
        bolForm.righe.forEach(r => {
            const prima = r.pezzi.length;
            r.pezzi = r.pezzi.filter(id => delOrdine.indexOf(id) === -1);
            r.proposti = r.proposti.filter(id => delOrdine.indexOf(id) === -1);
            if (r.daOrdine) r.qta = Math.max(0, r.qta - (prima - r.pezzi.length));
        });
        bolForm.righe = bolForm.righe.filter(r => r.qta > 0);
    }
    if (!senzaRender) { bolOfTendina(); bolRenderRighe(); }
}

// Mette nella bolla TUTTE le macchine in arrivo di quell'ordine (spuntate): poi si toglie quello che manca
function bolPrendiOrdine(ofId, senzaRender) {
    bolLeggiTesta();
    const occ = bolPezziOccupati(bolForm.id);
    const giaQui = [];
    bolForm.righe.forEach(r => giaQui.push.apply(giaQui, r.pezzi));
    const pezzi = macPezzi.filter(p => p.stato === 'ORDINATA' && p.ordine_fornitore_id === ofId && !occ[p.id] && giaQui.indexOf(p.id) === -1)
        .sort((x, y) => (x.cliente ? 0 : 1) - (y.cliente ? 0 : 1) || macConfrontaAttesa(x, y));
    if (!pezzi.length) return;
    pezzi.forEach(p => {
        const a = macArticolo(p.articolo_id);
        if (!a) return;
        let r = bolForm.righe.find(x => x.art.id === a.id);
        if (!r) { r = { art: a, qta: 0, pezzi: [], proposti: [] }; bolForm.righe.push(r); }
        r.daOrdine = true;
        r.qta++;
        r.pezzi.push(p.id);
        r.proposti.push(p.id);
    });
    const o = macOf(ofId);
    if (!bolForm.fornitore && o && o.marchio) {
        bolForm.fornitore = o.marchio;
        const fe = document.getElementById('bol-f-forn');
        if (fe && !fe.value) fe.value = o.marchio;
    }
    if (senzaRender) return;
    bolOfTendina();
    bolRenderRighe();
}

// Rifa' la proposta di una riga (quando cambia la quantita' o si aggiunge)
// v9.6.0: aggiungendo un modello a mano NON si spunta niente da soli (nessuna regola automatica):
// scegli tu le macchine, o prendi le righe da un ordine. Se la quantita' scende, si tolgono le spunte in piu'.
function bolRiproponi(r) {
    if (r.pezzi.length > r.qta) r.pezzi = r.pezzi.slice(0, r.qta);
    r.proposti = r.proposti.filter(id => r.pezzi.indexOf(id) !== -1);
    r.scegliTu = !r.pezzi.length && bolCandidati(r.art.id).some(p => p.stato === 'ORDINATA');
}

function bolRenderRighe() {
    const box = document.getElementById('bol-f-righe');
    if (!box) return;
    if (!bolForm.righe.length) { box.innerHTML = '<p class="mac-aiuto">Aggiungi i modelli che sono sulla bolla, con la quantit&agrave;.</p>'; return; }
    const occ = bolPezziOccupati(bolForm.id);
    box.innerHTML = bolForm.righe.map((r, i) => {
        const k = r.pezzi.length;
        const lib = r.qta - k;
        return '<div class="card bol-riga">' +
            '<div class="bol-riga-testa"><div>' + macNomeHtml(r.art) + '</div>' +
                '<div class="bol-riga-qta"><label>Quantit&agrave; <input type="number" min="1" max="200" value="' + r.qta + '" data-bol-qta="' + i + '"></label>' +
                '<button type="button" class="btn-danger mac-btn-piccolo" data-bol-togli="' + i + '">Togli</button></div></div>' +
            (r.matricole && r.matricole.length ? '<p class="mac-aiuto">&#128290; Matricole lette sulla bolla: <strong>' + r.matricole.map(bolEsc).join(', ') + '</strong> (proposte al carico)</p>' : '') +
            '<label class="bol-dotazione">&#128295; Dotazione <small>(barra, catena, copribarra... la vede il magazziniere)</small>' +
                '<input type="text" data-bol-dot="' + i + '" value="' + bolEsc(r.dotazione || '') + '" placeholder="es. guida 45cm .325, catena 23RM, copribarra" autocomplete="off"></label>' +
            '<p class="mac-aiuto">Per chi sono? Scelte <strong>' + k + ' di ' + r.qta + '</strong>' + (lib > 0 ? ' &middot; ' + lib + ' entr' + (lib === 1 ? 'a' : 'ano') + ' come disponibil' + (lib === 1 ? 'e' : 'i') : '') +
                (r.daOrdine ? '. <strong>Togli la spunta alle macchine che NON sono arrivate</strong> (la quantit&agrave; si aggiorna da sola).</p>'
                    : (k ? '. Le spunte con <strong>proposta</strong> vengono dal riferimento o dall&#39;ordine della bolla: controllale.</p>'
                        : '. <strong class="car-rosso-t">Scegli tu da quale ordine arrivano</strong> (spunta le macchine o &quot;Spunta tutto questo ordine&quot;), altrimenti entrano come disponibili.</p>')) +
            bolCandidatiHtml(i, r, occ) + '</div>';
    }).join('');
}

function bolFormCambio(e) {
    const t = e.target;
    if (t.matches('[data-bol-acc]')) {   // v9.7.1: accessorio arrivato si / no
        const k = t.dataset.bolAcc;
        const q = document.querySelector('[data-bol-acc-qta="' + CSS.escape(k) + '"]');
        bolForm.acc[k] = t.checked ? Math.max(1, parseInt(q && q.value, 10) || 1) : 0;
        bolAccRender();
        return;
    }
    if (t.matches('[data-bol-acc-qta]')) {
        const k = t.dataset.bolAccQta;
        const max = parseInt(t.max, 10) || 9999;
        bolForm.acc[k] = Math.max(0, Math.min(max, parseInt(t.value, 10) || 0));
        return;
    }
    if (t.matches('[data-bol-dot]')) {   // v9.6.4: dotazione scritta o corretta a mano
        const r = bolForm.righe[Number(t.dataset.bolDot)];
        if (r) r.dotazione = String(t.value || '').trim();
        return;
    }
    if (t.matches('[data-bol-qta]')) {
        const r = bolForm.righe[Number(t.dataset.bolQta)];
        const n = Math.max(1, Math.min(200, parseInt(t.value, 10) || 1));
        if (r && n !== r.qta) { r.qta = n; bolRiproponi(r); bolRenderRighe(); }
        return;
    }
    if (t.matches('[data-bol-pezzo]')) {
        const r = bolForm.righe[Number(t.dataset.bolRiga)];
        const id = Number(t.dataset.bolPezzo);
        if (!r) return;
        if (t.checked) {
            if (r.pezzi.length >= r.qta) {
                t.checked = false;
                showCustomAlert('Nella bolla ce ne sono ' + r.qta + ': togli prima una spunta (o aumenta la quantit&agrave;).', 'Troppe scelte', '&#9888;&#65039;');
                return;
            }
            bolForm.righe.forEach(x => { x.pezzi = x.pezzi.filter(p => p !== id); });
            r.pezzi.push(id);
        } else {
            r.pezzi = r.pezzi.filter(p => p !== id);
            // non arrivata: anche la quantita' della bolla scende (se era stata presa dall'ordine)
            if (r.daOrdine && r.proposti.indexOf(id) !== -1 && r.qta > r.pezzi.length) {
                r.qta--;
                r.proposti = r.proposti.filter(p => p !== id);
                if (r.qta < 1) bolForm.righe.splice(bolForm.righe.indexOf(r), 1);
            }
        }
        bolOfTendina();
        bolRenderRighe();
    }
}

function bolFormClick(e) {
    const tg = e.target.closest('[data-bol-togli]');
    if (tg) { bolForm.righe.splice(Number(tg.dataset.bolTogli), 1); bolOfTendina(); bolRenderRighe(); return; }
    const gr = e.target.closest('[data-bol-gruppo]');
    if (gr) {
        const r = bolForm.righe[Number(gr.dataset.bolGruppo)];
        const box = gr.closest('.mac-arrivi-gruppo');
        const ids = Array.from(box.querySelectorAll('input[data-bol-pezzo]:not([disabled])')).map(c => Number(c.dataset.bolPezzo));
        bolForm.righe.forEach(x => { if (x !== r) x.pezzi = x.pezzi.filter(p => ids.indexOf(p) === -1); });
        r.pezzi = ids.slice(0, r.qta);
        if (ids.length > r.qta) showCustomAlert('In questo ordine ce ne sono ' + ids.length + ' ma nella bolla ' + r.qta + ': ho spuntato le prime ' + r.qta + '.', 'Controlla', '&#9888;&#65039;');
        bolRenderRighe();
    }
}

// Foto: rimpicciolita prima di salvarla (lato lungo max 1800 px, JPEG 70%: da 3-4 MB a circa 300 KB, la bolla resta leggibile).
// I PDF si salvano come sono (max 10 MB).
function bolComprimiFoto(file) {
    return new Promise(resolve => {
        if (!/^image\//.test(file.type || '') || /gif|svg/.test(file.type)) { resolve(file); return; }
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            const max = 1800;
            const k = Math.min(1, max / Math.max(img.width, img.height));
            const c = document.createElement('canvas');
            c.width = Math.round(img.width * k);
            c.height = Math.round(img.height * k);
            c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
            URL.revokeObjectURL(url);
            c.toBlob(bl => resolve(bl && bl.size < file.size ? new File([bl], 'bolla.jpg', { type: 'image/jpeg' }) : file), 'image/jpeg', 0.7);
        };
        img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
        img.src = url;
    });
}

async function bolCaricaFile(file) {
    if (!file || !file.size) throw new Error('Il file della bolla risulta vuoto: sceglilo di nuovo.');
    if (/pdf/i.test(file.type || '') && file.size > 10 * 1024 * 1024) throw new Error('Il PDF supera 10 MB: scansionalo a risoluzione pi\u00f9 bassa.');
    file = await bolComprimiFoto(file);
    const est = (String(file.name || '').split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    const path = new Date().toISOString().slice(0, 10) + '/' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '.' + est;
    const { error } = await supabaseClient.storage.from('bolle').upload(path, file, { contentType: file.type || undefined, upsert: false });
    if (error) throw error;
    // controllo: il file salvato non deve essere vuoto
    const cartella = path.split('/')[0], nome = path.split('/')[1];
    const chk = await supabaseClient.storage.from('bolle').list(cartella, { search: nome, limit: 5 });
    const trovato = chk.data && chk.data.find(x => x.name === nome);
    const dim = trovato && trovato.metadata ? Number(trovato.metadata.size || 0) : -1;
    if (dim === 0) {
        supabaseClient.storage.from('bolle').remove([path]).catch(() => {});
        throw new Error('Il file &egrave; arrivato vuoto (0 byte). Se &egrave; su iCloud/File aprilo prima sull&#39;iPad, oppure fai una foto della bolla.');
    }
    return path;
}

async function bolSalva() {
    bolLeggiTesta();
    const f = bolForm;
    if (!f.numero) { showCustomAlert('Scrivi il numero della bolla.', 'Manca il numero', '&#9888;&#65039;'); return; }
    if (!f.righe.length && !bolAccScelti(f).length) { showCustomAlert('Aggiungi almeno un modello o un accessorio.', 'Bolla vuota', '&#9888;&#65039;'); return; }
    // modelli con macchine ordinate in attesa ma nessuna scelta: chiedo conferma (entrerebbero come disponibili)
    const senzaScelta = f.righe.filter(r => r.pezzi.length < r.qta && bolCandidati(r.art.id).some(p => p.stato === 'ORDINATA'));
    if (senzaScelta.length && !window.confirm('Per questi modelli ci sono macchine ordinate in attesa ma non ne hai scelte tutte:\n\n' +
        senzaScelta.map(r => '- ' + macNome(r.art) + ': scelte ' + r.pezzi.length + ' di ' + r.qta).join('\n') +
        '\n\nQuelle non scelte entreranno come DISPONIBILI (non da un ordine). Salvo lo stesso?')) return;
    const btn = document.getElementById('bol-f-salva');
    btn.disabled = true;
    try {
        let foto = f.foto_path;
        if (f.file) foto = await bolCaricaFile(f.file);
        const testa = { fornitore: f.fornitore || null, numero: f.numero, data: f.data || null, note: f.note || null, foto_path: foto,
            updated_at: new Date().toISOString(), updated_by: macUtente() };
        if (f.bozza) { testa.bozza = false; testa.created_by = macUtente(); }   // registrata: diventa "da controllare"
        // v9.7.1: accessori degli ordini al fornitore arrivati con questa bolla (colonna accessori, supabase/of-accessori.sql)
        const accB = bolAccScelti(f);
        if (accB.length || bolElenco.some(x => Object.prototype.hasOwnProperty.call(x, 'accessori'))) testa.accessori = accB;
        let id = f.id;
        if (id) {
            const { error } = await supabaseClient.from('macchine_bolle').update(testa).eq('id', id);
            if (error) throw error;
            const d = await supabaseClient.from('macchine_bolle_righe').delete().eq('bolla_id', id);
            if (d.error) throw d.error;
        } else {
            const { data, error } = await supabaseClient.from('macchine_bolle').insert(Object.assign({ stato: 'DA_CONTROLLARE', created_by: macUtente() }, testa)).select().single();
            if (error) throw error;
            id = data.id;
        }
        const righe = f.righe.map(r => Object.assign({ bolla_id: id, articolo_id: r.art.id, qta: r.qta, pezzi: r.pezzi },
            r.matricole && r.matricole.length ? { matricole: r.matricole } : {},
            r.dotazione ? { dotazione: r.dotazione } : {}));
        const ins = await supabaseClient.from('macchine_bolle_righe').insert(righe);
        if (ins.error) throw ins.error;
        bolChiudi('bol-form-modal');
        await bolCarica();
        bolRender();
        bolContaScrivania();
        bolDettaglio(id);
    } catch (error) {
        btn.disabled = false;
        const doppia = error && (error.code === '23505' || /duplicate|unique/i.test(error.message || ''));
        showCustomAlert(doppia ? 'Questa bolla &egrave; <strong>gi&agrave; registrata</strong> (stesso fornitore e numero). Cercala nell&#39;elenco.'
            : 'Bolla non salvata:<br>' + bolEsc(error.message || error), doppia ? 'Bolla doppia' : 'Errore', doppia ? '&#9888;&#65039;' : '&#10060;');
    }
}

// ---------- dettaglio ----------
function bolPezzoTesto(p) {
    if (!p) return '<em>macchina non pi&ugrave; nel quaderno</em>';
    const of = p.ordine_fornitore_id ? macOf(p.ordine_fornitore_id) : null;
    const num = typeof omOrdineClienteTesto === 'function' ? omOrdineClienteTesto(p) : '';
    return '<span class="mac-quadro mac-quadro-mini ' + (MAC_STATI[p.stato] || MAC_STATI.IN_CASA).classe + '"></span> ' +
        (p.cliente ? '<strong>' + bolEsc(p.cliente) + '</strong>' + (num ? ' <small>(ordine ' + bolEsc(num) + ')</small>' : '') : 'Senza cliente') +
        (of ? ' <small>&middot; ordine al fornitore del ' + macDataCorta(of.data) + (of.consegna ? ' ' + bolEsc(of.consegna) : '') + '</small>' : '') +
        (p.stato !== 'ORDINATA' && p.stato !== 'DA_ORDINARE' ? ' <small>&middot; ' + bolEsc(macStatoTesto(p.stato)) + (p.matricola ? ' matr. ' + bolEsc(p.matricola) : '') + '</small>' : '');
}

// Ordini al fornitore toccati dalla bolla: quante ne restano in arrivo dopo questa bolla
function bolOrdiniToccati(b) {
    const ids = [];
    (bolRighe[b.id] || []).forEach(r => (r.pezzi || []).forEach(id => ids.push(id)));
    const ofs = {};
    ids.forEach(id => { const p = macPezzi.find(x => x.id === id); if (p && p.ordine_fornitore_id) ofs[p.ordine_fornitore_id] = true; });
    return Object.keys(ofs).map(Number).map(ofId => {
        const restano = macPezzi.filter(p => p.ordine_fornitore_id === ofId && p.stato === 'ORDINATA' && ids.indexOf(p.id) === -1).length;
        return { of: macOf(ofId), id: ofId, restano: restano };
    });
}

function bolDettaglio(id) {
    const b = bolElenco.find(x => x.id === id);
    if (!b) return;
    if (b.bozza && b.stato === 'DA_CONTROLLARE') { bolApriBozza(b); return; }
    const st = BOL_STATI[b.stato] || BOL_STATI.DA_CONTROLLARE;
    const righe = bolRighe[b.id] || [];
    const ordini = bolOrdiniToccati(b);
    let corpo = '<div class="bol-det-testa"><span class="bol-stato ' + st.c + '">' + st.t + '</span>' +
        '<div>Registrata da <strong>' + bolEsc(macChi(b.created_by)) + '</strong> il ' + bolDataOra(b.created_at) + '</div>' +
        (b.controllata_by ? '<div>&#10004; Controllata da <strong>' + bolEsc(b.controllata_by) + '</strong> il ' + bolDataOra(b.controllata_at) + '</div>' : '') +
        (b.caricata_at ? '<div>&#128230; Caricata da <strong>' + bolEsc(macChi(b.caricata_by)) + '</strong> il ' + bolDataOra(b.caricata_at) + '</div>' : '') +
        (b.annullata_at ? '<div>Annullata da ' + bolEsc(macChi(b.annullata_by)) + ' il ' + bolDataOra(b.annullata_at) + '</div>' : '') +
        (b.note ? '<div>Note: ' + bolEsc(b.note) + '</div>' : '') +
        '<div class="bol-d-file">' + (b.foto_path ? '<button type="button" class="btn-back mac-btn-piccolo" id="bol-d-foto">&#128206; Vedi foto / PDF</button>' : '<span class="mac-aiuto">Nessuna foto allegata</span>') +
            (b.stato !== 'ANNULLATA' ? ' <label class="btn-back mac-btn-piccolo bol-d-sost">&#128247; ' + (b.foto_path ? 'Sostituisci' : 'Allega') + ' foto / PDF' +
                '<input type="file" id="bol-d-file" accept="image/*,application/pdf" hidden></label>' : '') + '</div>' +
        '</div>';
    corpo += righe.map(r => {
        const a = macArticolo(r.articolo_id);
        const pezzi = (r.pezzi || []).map(pid => macPezzi.find(x => x.id === pid) || null);
        const lib = r.qta - pezzi.length;
        return '<div class="card bol-riga"><div class="bol-riga-testa"><div><strong>' + r.qta + ' &times;</strong> ' + (a ? macNomeHtml(a) : '?') + '</div></div>' +
            (r.dotazione ? '<p class="mac-aiuto">&#128295; Dotazione: <strong>' + bolEsc(r.dotazione) + '</strong></p>' : '') +
            '<ul class="bol-pezzi">' + pezzi.map(p => '<li>' + bolPezzoTesto(p) + '</li>').join('') +
            (lib > 0 ? '<li>&#9989; ' + lib + ' disponibil' + (lib === 1 ? 'e' : 'i') + ' alla vendita</li>' : '') + '</ul></div>';
    }).join('');
    if (Array.isArray(b.accessori) && b.accessori.length) {   // v9.7.1
        corpo += '<div class="card bol-riga"><strong>&#128295; Accessori ordinati al fornitore</strong> <small>(non entrano in magazzino)</small><ul class="bol-pezzi">' +
            b.accessori.map(x => '<li>' + Number(x.qta) + ' &times; ' + bolEsc(x.descrizione) + ' <small>' + bolEsc(x.codice) + '</small>' +
                (b.stato === 'CONTROLLATA' || b.stato === 'CARICATA' ? ' <span class="bol-ok">&#10004; arrivati</span>' : '') + '</li>').join('') + '</ul></div>';
    }
    if (ordini.length && b.stato !== 'ANNULLATA') {
        corpo += '<div class="card bol-ordini"><strong>Ordini al fornitore' + (b.stato === 'CARICATA' ? '' : ' (dopo questa bolla)') + '</strong><ul>' + ordini.map(o =>
            '<li>Ordine del ' + (o.of ? macDataCorta(o.of.data) + (o.of.operatore ? ' ' + bolEsc(o.of.operatore) : '') + (o.of.consegna ? ' &middot; ' + bolEsc(o.of.consegna) : '') : o.id) + ': ' +
            (o.restano ? '<span class="car-rosso-t">ne restano ' + o.restano + ' in arrivo</span>' : '<span class="bol-ok">&#10004; arrivato tutto</span>') + '</li>').join('') + '</ul></div>';
    }
    let piede = '';
    if (b.stato === 'DA_CONTROLLARE') {
        piede = '<button type="button" class="btn-danger" data-bol-az="annulla">Annulla bolla</button>' +
            '<button type="button" class="btn-secondary" data-bol-az="modifica">Modifica</button>' +
            '<button type="button" class="btn-primary" data-bol-az="controlla">&#10004; Confermo: controllata</button>';
    } else if (b.stato === 'CONTROLLATA') {
        piede = '<button type="button" class="btn-danger" data-bol-az="annulla">Annulla bolla</button>' +
            '<button type="button" class="btn-secondary" data-bol-az="stampa-server">&#128424;&#65039; Stampa in negozio</button>' +
            '<button type="button" class="btn-secondary" data-bol-az="stampa">Stampa da qui</button>' +
            '<button type="button" class="btn-primary" data-bol-az="carica">&#128230; Carica la merce</button>';
    } else if (b.stato === 'CARICATA') {
        piede = '<button type="button" class="btn-secondary" data-bol-az="stampa-server">&#128424;&#65039; Stampa in negozio</button>' +
            '<button type="button" class="btn-secondary" data-bol-az="stampa">Stampa da qui</button>';
    }
    const m = bolModal('bol-det-modal', bolEsc(bolTitolo(b)), corpo, piede);
    const ft = m.querySelector('#bol-d-foto');
    if (ft) ft.addEventListener('click', () => bolVediFoto(b));
    const fs = m.querySelector('#bol-d-file');
    if (fs) fs.addEventListener('change', async e => {
        try {
            const f = await bolLeggiFileScelto(e.target.files && e.target.files[0]);
            if (!f) return;
            const path = await bolCaricaFile(f);
            const vecchio = b.foto_path;
            const { error } = await supabaseClient.from('macchine_bolle').update({ foto_path: path, updated_at: new Date().toISOString(), updated_by: macUtente() }).eq('id', b.id);
            if (error) throw error;
            if (vecchio) supabaseClient.storage.from('bolle').remove([vecchio]).catch(() => {});
            await bolCarica();
            bolRender();
            bolDettaglio(b.id);
            showCustomAlert('Foto / PDF della bolla salvato.', 'Bolla', '&#10004;');
        } catch (err) {
            showCustomAlert('File non salvato:<br>' + bolEsc(err.message || err), 'Errore', '&#10060;');
        }
    });
    m.querySelectorAll('[data-bol-az]').forEach(x => x.addEventListener('click', () => {
        const az = x.dataset.bolAz;
        if (az === 'modifica') bolModifica(b.id);
        else if (az === 'controlla') bolControlla(b.id);
        else if (az === 'stampa') bolStampa(b.id);
        else if (az === 'stampa-server') bolStampaServer(b.id, false, x);
        else if (az === 'carica') bolCaricoApri(b.id);
        else if (az === 'annulla') bolAnnulla(b.id);
    }));
}

async function bolLinkFoto(b) {
    if (!b.foto_path) return null;
    const { data, error } = await supabaseClient.storage.from('bolle').createSignedUrl(b.foto_path, 600);
    if (error) throw error;
    return data.signedUrl;
}

async function bolVediFoto(b) {
    const w = window.open('', '_blank');
    try {
        const url = await bolLinkFoto(b);
        if (w) w.location.href = url; else window.location.href = url;
    } catch (e) {
        if (w) w.close();
        showCustomAlert('Foto non disponibile:<br>' + bolEsc(e.message || e), 'Errore', '&#10060;');
    }
}

// ---------- controllo ----------
async function bolControlla(id) {
    const b = bolElenco.find(x => x.id === id);
    if (!b) return;
    const ids = [];
    (bolRighe[id] || []).forEach(r => (r.pezzi || []).forEach(x => ids.push(x)));
    const cambiate = ids.map(pid => macPezzi.find(p => p.id === pid)).filter(p => !p || (p.stato !== 'ORDINATA' && p.stato !== 'DA_ORDINARE'));
    if (cambiate.length) {
        await showCustomAlert(cambiate.length + ' delle macchine scelte non sono pi&ugrave; in attesa (gi&agrave; caricate o tolte). Premi <strong>Modifica</strong> e scegli di nuovo.', 'Controlla la bolla', '&#9888;&#65039;');
        return;
    }
    if (!window.confirm('Confermi di aver controllato la bolla ' + bolTitolo(b) + '?\n\nNel quaderno le macchine scelte prendono l\'angolino "bolla ricevuta" e la bolla si stampa per l\'archivio.')) return;
    const adesso = new Date().toISOString();
    try {
        if (ids.length) {
            const { error } = await supabaseClient.from('macchine_pezzi').update({ bolla_id: id, updated_at: adesso, updated_by: macUtente() }).in('id', ids);
            if (error) throw error;
        }
        // v9.7.1: bolla con soli accessori = non c'e' niente da caricare in magazzino: finisce subito
        const soloAcc = !(bolRighe[id] || []).length;
        const st = soloAcc ? { stato: 'CARICATA', caricata_at: adesso, caricata_by: macUtente() } : { stato: 'CONTROLLATA' };
        const { error } = await supabaseClient.from('macchine_bolle').update(Object.assign(st, { controllata_at: adesso, controllata_by: bolChiSono(), updated_at: adesso, updated_by: macUtente() })).eq('id', id);
        if (error) throw error;
        await bolAccApplica(b, +1);   // v9.7.1: accessori arrivati negli ordini al fornitore
        const ddt = 'DDT ' + b.numero + (b.data ? ' DEL ' + bolDataIt(b.data) : '');
        await macRegistra(ids.map(pid => {
            const p = macPezzi.find(x => x.id === pid);
            return { pezzo_id: pid, articolo_id: p.articolo_id, tipo: 'MODIFICA', stato_prima: p.stato, stato_dopo: p.stato, cliente: p.cliente, matricola: null, netto: null,
                dettaglio: 'BOLLA RICEVUTA (CONTROLLATA DA ' + bolChiSono().toUpperCase() + ') - ' + ddt };
        }));
    } catch (error) {
        showCustomAlert('Non salvato:<br>' + bolEsc(error.message || error), 'Errore', '&#10060;');
        return;
    }
    await macRicarica();
    await bolCarica();
    bolRender();
    bolContaScrivania();
    bolDettaglio(id);
    // v9.6.0: stampa automatica sulla stampante del negozio (server); se non riesce, stampa da questo dispositivo
    if (!(await bolStampaServer(id, true))) bolStampa(id);
}

// ---------- stampa: la BOLLA ORIGINALE (foto o PDF) con la filigrana "PROCESSATA CON AGRIDESK" ----------
// Filigrana nera trasparente in diagonale (non copre il testo) + riga in basso con chi l'ha controllata.
// Il PDF viene trasformato in immagini pagina per pagina con pdf.js (lfCaricaPdfJs, listini-fornitori-functions.js).
// Senza foto/PDF si stampa il riepilogo della bolla. Si stampa da un iframe nascosto (niente popup bloccati).
// Scarica il file della bolla (download diretto: niente problemi di link o di permessi del browser)
async function bolScaricaFile(b) {
    const { data, error } = await supabaseClient.storage.from('bolle').download(b.foto_path);
    if (error) throw error;
    return data;   // Blob
}

// Scrive la filigrana DENTRO la pagina (canvas): diagonale, nera trasparente, grande quanto la pagina ma mai fuori;
// in basso la riga "PROCESSATA CON AGRIDESK - controllata da ...".
function bolFiligrana(canvas, piede) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    const testo = 'PROCESSATA CON AGRIDESK';
    const ang = -Math.atan2(h, w);
    const diag = Math.sqrt(w * w + h * h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(ang);
    ctx.font = '900 100px Arial, sans-serif';
    const k = (diag * 0.62) / ctx.measureText(testo).width;   // il 62% della diagonale: resta dentro il foglio
    const size = Math.max(20, Math.floor(100 * k));
    ctx.font = '900 ' + size + 'px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.fillText(testo, 0, 0);
    ctx.restore();
    // riga in basso, dentro la pagina
    const fs = Math.max(12, Math.round(w / 90));
    ctx.font = '700 ' + fs + 'px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const tw = Math.min(w - 20, ctx.measureText(piede).width + 16);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect((w - tw) / 2, h - fs * 1.8, tw, fs * 1.6);
    ctx.fillStyle = '#000';
    ctx.fillText(piede, w / 2, h - fs * 0.45, w - 30);
    return canvas.toDataURL('image/jpeg', 0.88);
}

function bolCaricaImmagine(src) {
    return new Promise((ok, ko) => {
        const im = new Image();
        im.onload = () => ok(im);
        im.onerror = () => ko(new Error('Immagine della bolla non leggibile (formato non supportato?)'));
        im.src = src;
    });
}

// Foto del telefono: bianco e nero "da fotocopia". Il foglio fotografato viene grigio: si porta il grigio chiaro al bianco
// e si scurisce il testo (livelli calcolati sulla foto stessa). Meno toner e bolla piu' leggibile.
function bolEffettoScanner(canvas) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    let img;
    try { img = ctx.getImageData(0, 0, w, h); } catch (e) { return; }
    const d = img.data;
    const ist = new Array(256).fill(0);
    const lum = new Uint8ClampedArray(w * h);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) {
        const v = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
        lum[j] = v; ist[v]++;
    }
    // il "bianco" del foglio = il valore sotto cui sta il 70% dei punti; il "nero" = il 2% piu' scuro
    const tot = w * h;
    let acc = 0, nero = 0, bianco = 255;
    for (let v = 0; v < 256; v++) { acc += ist[v]; if (acc >= tot * 0.02) { nero = v; break; } }
    acc = 0;
    for (let v = 0; v < 256; v++) { acc += ist[v]; if (acc >= tot * 0.70) { bianco = v; break; } }
    if (bianco - nero < 40) return;   // foto strana: si lascia com'e'
    const k = 255 / (bianco - nero);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) {
        let v = (lum[j] - nero) * k;
        v = v < 0 ? 0 : v > 255 ? 255 : v;
        d[i] = d[i + 1] = d[i + 2] = v;
    }
    ctx.putImageData(img, 0, 0);
}

// Pagine della bolla ORIGINALE gia' con la filigrana (immagini). PDF: pagina per pagina con pdf.js.
// Tutte le pagine della bolla: il file principale e le pagine in piu' arrivate da Telegram (foto_altre)
async function bolPagineOriginale(b) {
    if (!b.foto_path) return [];
    let tutte = await bolPagineFile(b, b.foto_path);
    for (const altro of (b.foto_altre || [])) tutte = tutte.concat(await bolPagineFile(b, altro));
    return tutte;
}

async function bolPagineFile(b, percorso) {
    const blob = await bolScaricaFile({ foto_path: percorso });
    const piede = 'PROCESSATA CON AGRIDESK' + (b.controllata_by ? ' - controllata da ' + b.controllata_by + ' il ' + bolDataOra(b.controllata_at) : '') + ' - ' + bolTitolo(b);
    const pagine = [];
    if (/\.pdf$/i.test(percorso) || /pdf/i.test(blob.type || '')) {
        const pdfjs = await lfCaricaPdfJs();
        const doc = await pdfjs.getDocument({ data: await blob.arrayBuffer() }).promise;
        for (let i = 1; i <= Math.min(doc.numPages, 20); i++) {
            const pg = await doc.getPage(i);
            const vp = pg.getViewport({ scale: 2 });
            const c = document.createElement('canvas');
            c.width = vp.width; c.height = vp.height;
            const ctx = c.getContext('2d');
            ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
            await pg.render({ canvasContext: ctx, viewport: vp }).promise;
            pagine.push(bolFiligrana(c, piede));
        }
        return pagine;
    }
    const url = URL.createObjectURL(blob);
    try {
        const im = await bolCaricaImmagine(url);
        const c = document.createElement('canvas');
        c.width = im.naturalWidth; c.height = im.naturalHeight;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(im, 0, 0);
        bolEffettoScanner(c);   // foto dal telefono: sfondo grigio -> bianco, testo piu' nero (come una fotocopia)
        pagine.push(bolFiligrana(c, piede));
    } finally { URL.revokeObjectURL(url); }
    return pagine;
}

function bolRiepilogoHtml(b) {
    const righe = (bolRighe[b.id] || []).map(r => {
        const a = macArticolo(r.articolo_id);
        const pezzi = (r.pezzi || []).map(pid => macPezzi.find(x => x.id === pid)).filter(Boolean);
        const lib = r.qta - pezzi.length;
        const per = pezzi.map(p => (p.cliente || 'Senza cliente') + (p.matricola ? ' (matr. ' + p.matricola + ')' : '')).concat(lib > 0 ? [lib + ' disponibil' + (lib === 1 ? 'e' : 'i')] : []);
        return '<tr><td>' + r.qta + '</td><td>' + bolEsc(a ? macNome(a) : '?') + '</td><td>' + per.map(bolEsc).join('<br>') + '</td></tr>';
    }).join('');
    return '<div class="pag riep"><h1>Bolla ' + bolEsc(bolTitolo(b)) + '</h1>' +
        '<p>(foto o PDF della bolla non allegati: riepilogo)</p>' +
        '<table><thead><tr><th>Q.t&agrave;</th><th>Modello</th><th>Per chi</th></tr></thead><tbody>' + righe + '</tbody></table>' +
        '<div class="fil">PROCESSATA CON AGRIDESK</div><div class="piede">' + bolPiedeStampa(b) + '</div></div>';
}

function bolPiedeStampa(b) {
    return 'PROCESSATA CON AGRIDESK' + (b.controllata_by ? ' &middot; controllata da ' + bolEsc(b.controllata_by) + ' il ' + bolDataOra(b.controllata_at) : '') +
        ' &middot; ' + bolEsc(bolTitolo(b));
}

// Stampa nella pagina stessa: un riquadro #bol-print con le pagine, e in stampa si nasconde tutto il resto
// (CSS @media print in macchine.css, classe body.bol-stampa). Niente finestre nuove: va bene su iPad e sul computer.
async function bolStampa(id) {
    const b = bolElenco.find(x => x.id === id);
    if (!b) return;
    let pagine = [];
    if (b.foto_path) {
        try { pagine = await bolPagineOriginale(b); }
        catch (e) {
            console.warn('Bolla originale non disponibile:', e);
            await showCustomAlert('Non riesco a leggere la foto/PDF della bolla:<br>' + bolEsc(e.message || e) +
                '<br><br>Premi <strong>Sostituisci foto / PDF</strong> nella bolla e scegli di nuovo il file. Intanto stampo il riepilogo.', 'Stampa bolla', '&#9888;&#65039;');
        }
    }
    const vecchio = document.getElementById('bol-print');
    if (vecchio) vecchio.remove();
    const area = document.createElement('div');
    area.id = 'bol-print';
    area.innerHTML = pagine.length
        ? pagine.map(src => '<div class="bol-pag"><img src="' + src + '"></div>').join('')
        : bolRiepilogoHtml(b).replace('class="pag riep"', 'class="bol-pag bol-riep"');
    document.body.appendChild(area);
    const imgs = Array.from(area.querySelectorAll('img'));
    await Promise.all(imgs.map(im => im.complete ? null : new Promise(ok => { im.onload = ok; im.onerror = ok; })));
    document.body.classList.add('bol-stampa');
    document.documentElement.classList.add('bol-stampa-html');
    // foglio SENZA margini solo per questa stampa (niente indirizzo e data del browser ai bordi)
    let pagina = document.getElementById('bol-print-pagina');
    if (!pagina) { pagina = document.createElement('style'); pagina.id = 'bol-print-pagina'; document.head.appendChild(pagina); }
    pagina.textContent = '@page { size: A4 portrait; margin: 0; }';
    // Su iPad window.print() non aspetta: la finestra di stampa resta aperta e quando si sceglie la stampante
    // l'anteprima si rifa'. Per questo la bolla da stampare NON si toglie subito (sullo schermo non si vede):
    // si toglie al primo tocco su AGRIDESK dopo la stampa, cioe' quando la finestra di stampa e' chiusa.
    const fine = () => {
        document.body.classList.remove('bol-stampa');
        document.documentElement.classList.remove('bol-stampa-html');
        const pg = document.getElementById('bol-print-pagina');
        if (pg) pg.remove();
        area.remove();
        document.removeEventListener('pointerdown', fine, true);
    };
    setTimeout(() => {
        window.print();
        setTimeout(() => document.addEventListener('pointerdown', fine, true), 1500);
    }, 150);
}

// ---------- STAMPA IN NEGOZIO (v9.6.0): PDF con la filigrana -> server aziendale -> stampante (ponte 1.9.0) ----------
// Il PDF si fa qui (le stesse pagine della stampa, gia' con la filigrana), va nella coda del server con la funzione
// bolle-telegram (azione "stampa"); il ponte lo salva in C:\AGRIDESK\BOLLE\BOLLE <anno>\ e lo stampa entro un minuto.
function bolNomeFile(b) {
    const d = b.data ? String(b.data).slice(0, 10) : new Date().toISOString().slice(0, 10);
    return (d + ' ' + (b.fornitore || '') + ' DDT ' + b.numero).replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim() + '.pdf';
}

async function bolStampaServer(id, silenziosa, btn) {
    const b = bolElenco.find(x => x.id === id);
    if (!b) return false;
    // il pulsante mostra che sta lavorando (preparare il PDF richiede qualche secondo)
    const testoBtn = btn ? btn.innerHTML : '';
    if (btn) { if (btn.disabled) return false; btn.disabled = true; btn.innerHTML = 'Preparo la stampa&hellip;'; }
    try {
        if (!b.foto_path) throw new Error('la bolla non ha foto o PDF');
        if (typeof pdfCaricaLibrerie === 'function') await pdfCaricaLibrerie();
        if (!window.jspdf || !window.jspdf.jsPDF) throw new Error('libreria PDF non caricata');
        const pagine = await bolPagineOriginale(b);
        if (!pagine.length) throw new Error('nessuna pagina');
        const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
        for (let i = 0; i < pagine.length; i++) {
            if (i) pdf.addPage('a4', 'portrait');
            const im = await bolCaricaImmagine(pagine[i]);
            const m = 4, W = 210 - 2 * m, H = 297 - 2 * m;
            const k = Math.min(W / im.naturalWidth, H / im.naturalHeight);
            const w = im.naturalWidth * k, h = im.naturalHeight * k;
            pdf.addImage(pagine[i], 'JPEG', (210 - w) / 2, (297 - h) / 2, w, h);
        }
        const b64 = pdf.output('datauristring').split(',')[1];
        const { data, error } = await supabaseClient.functions.invoke('bolle-telegram', {
            body: { azione: 'stampa', nome: bolNomeFile(b), anno: String(b.data || new Date().toISOString()).slice(0, 4), pdf: b64 }
        });
        if (error || !data || !data.ok) {
            let msg = (data && data.errore) || (error && error.message) || 'errore';
            try { if (error && error.context && error.context.json) { const j = await error.context.json(); if (j && j.errore) msg = j.errore; } } catch (e) { /* niente */ }
            throw new Error(msg);
        }
        // avviso sopra le finestre a pagina intera (il "toast" restava nascosto sotto)
        showCustomAlert('Bolla mandata alla stampante del negozio: esce entro un minuto.<br>Il PDF resta anche sul server in BOLLE ' + bolEsc(String(b.data || new Date().toISOString()).slice(0, 4)) + '.', 'Stampa in negozio', '&#128424;&#65039;');
        return true;
    } catch (e) {
        if (!silenziosa) await showCustomAlert('Stampa in negozio non riuscita:<br>' + bolEsc(e.message || e), 'Stampa', '&#9888;&#65039;');
        return false;
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = testoBtn; }
    }
}

// ---------- pulizia annuale: le foto/PDF delle bolle caricate o annullate da piu' di un anno si cancellano ----------
// (una volta stampate non servono piu'). La bolla resta nell'elenco e nei report, senza il file.
// La fa da solo l'admin quando apre la scheda Bolle, al massimo una volta al giorno.
async function bolPuliziaAnnuale() {
    if (currentUserRole !== 'admin') return;
    const oggi = new Date().toISOString().slice(0, 10);
    try { if (localStorage.getItem('agdBollePulizia') === oggi) return; } catch (e) { /* niente */ }
    const limite = new Date(Date.now() - 365 * 86400000).toISOString();
    const { data, error } = await supabaseClient.from('macchine_bolle').select('id, foto_path')
        .not('foto_path', 'is', null).in('stato', ['CARICATA', 'ANNULLATA']).lt('created_at', limite).limit(500);
    if (error || !data || !data.length) { try { localStorage.setItem('agdBollePulizia', oggi); } catch (e) { /* niente */ } return; }
    for (let i = 0; i < data.length; i += 100) {
        const gruppo = data.slice(i, i + 100);
        const rm = await supabaseClient.storage.from('bolle').remove(gruppo.map(x => x.foto_path));
        if (rm.error) { console.warn('Pulizia bolle:', rm.error.message); return; }
        await supabaseClient.from('macchine_bolle').update({ foto_path: null }).in('id', gruppo.map(x => x.id));
    }
    console.log('Pulizia bolle: cancellati ' + data.length + ' file di bolle con piu\' di un anno');
    try { localStorage.setItem('agdBollePulizia', oggi); } catch (e) { /* niente */ }
}

// ---------- carico ----------
function bolCaricoApri(id) {
    const b = bolElenco.find(x => x.id === id);
    if (!b) return;
    const righe = bolRighe[id] || [];
    const corpo = '<p class="mac-aiuto">Leggi o scrivi le <strong>matricole</strong> (si possono lasciare vuote e aggiungere dopo dalla scheda della macchina). Il netto di ogni macchina ordinata &egrave; quello dell&#39;ordine al fornitore; il netto qui sotto vale per quelle senza prezzo d&#39;ordine e per le disponibili.</p>' +
        righe.map((r, ri) => {
            const a = macArticolo(r.articolo_id);
            const pezzi = (r.pezzi || []).map(pid => macPezzi.find(x => x.id === pid)).filter(p => p && (p.stato === 'ORDINATA' || p.stato === 'DA_ORDINARE'));
            const posti = pezzi.map(p => p.cliente || 'Senza cliente').concat(Array(Math.max(0, r.qta - pezzi.length)).fill('Disponibile'));
            return '<div class="card bol-riga"><div class="bol-riga-testa"><div><strong>' + r.qta + ' &times;</strong> ' + (a ? macNomeHtml(a) : '?') + '</div>' +
                '<label class="bol-netto">Netto <input type="text" inputmode="decimal" data-bol-netto="' + ri + '" value="' + bolEsc(listinoNumeroPerForm(a ? macNettoProposto(a) : null)) + '"></label></div>' +
                (r.dotazione ? '<p class="mac-aiuto">&#128295; Dotazione: <strong>' + bolEsc(r.dotazione) + '</strong></p>' : '') +
                posti.map((nome, k) => '<div class="bol-matr"><span>' + bolEsc(nome) + '</span><input type="text" placeholder="Matricola" autocomplete="off" data-bol-matr="' + ri + ':' + k + '" value="' +
                    bolEsc((r.matricole || [])[k] || '') + '"></div>').join('') + '</div>';
        }).join('');
    const m = bolModal('bol-car-modal', 'Carica la merce &middot; ' + bolEsc(bolTitolo(b)), corpo,
        '<button type="button" class="btn-secondary" data-bol-x="1">Annulla</button><button type="button" class="btn-primary" id="bol-car-ok">&#128230; Carica</button>');
    m.querySelector('[data-bol-x]').addEventListener('click', () => m.remove());
    m.querySelector('#bol-car-ok').addEventListener('click', () => bolCaricoEsegui(id));
    // Invio del lettore: passa alla matricola successiva
    m.addEventListener('keydown', e => {
        if (e.key !== 'Enter' || !e.target.matches('[data-bol-matr]')) return;
        e.preventDefault();
        const tutti = Array.from(m.querySelectorAll('[data-bol-matr]'));
        const i = tutti.indexOf(e.target);
        if (tutti[i + 1]) tutti[i + 1].focus();
    });
    const primo = m.querySelector('[data-bol-matr]');
    if (primo) setTimeout(() => primo.focus(), 50);
}

async function bolCaricoEsegui(id) {
    const b = bolElenco.find(x => x.id === id);
    const m = document.getElementById('bol-car-modal');
    if (!b || !m) return;
    const righe = bolRighe[id] || [];
    const matr = {};
    m.querySelectorAll('[data-bol-matr]').forEach(inp => {
        const [ri, k] = inp.dataset.bolMatr.split(':').map(Number);
        (matr[ri] = matr[ri] || [])[k] = String(inp.value || '').trim().toUpperCase();
    });
    // matricole doppie (nella bolla o gia' nel quaderno)
    const tutte = [];
    Object.keys(matr).forEach(k => matr[k].forEach(x => { if (x) tutte.push(x); }));
    const doppie = tutte.filter((x, i) => tutte.indexOf(x) !== i || macPezzi.some(p => p.matricola && String(p.matricola).toUpperCase() === x));
    if (doppie.length) { showCustomAlert('Matricola gi&agrave; usata: <strong>' + bolEsc(doppie[0]) + '</strong>', 'Matricola doppia', '&#9888;&#65039;'); return; }
    const btn = document.getElementById('bol-car-ok');
    btn.disabled = true;
    const ddt = { numero: b.numero, data: b.data || null };
    macArriviInizia();
    try {
        for (let ri = 0; ri < righe.length; ri++) {
            const r = righe[ri];
            const a = macArticolo(r.articolo_id);
            if (!a) continue;
            const scelti = (r.pezzi || []).map(pid => macPezzi.find(x => x.id === pid)).filter(p => p && (p.stato === 'ORDINATA' || p.stato === 'DA_ORDINARE'));
            const nettoEl = m.querySelector('[data-bol-netto="' + ri + '"]');
            const netto = nettoEl ? listinoParseNumero(nettoEl.value) : macNettoProposto(a);
            await macCaricaPezzi({ art: a, n: r.qta, netto: netto, matricole: (matr[ri] || []).map(x => x || null), assegna: true, scelti: scelti,
                nettoOrdine: true, ddt: ddt, dettaglio: 'BOLLA ' + b.numero });
        }
        const adesso = new Date().toISOString();
        const { error } = await supabaseClient.from('macchine_bolle').update({ stato: 'CARICATA', caricata_at: adesso, caricata_by: macUtente(), updated_at: adesso, updated_by: macUtente() }).eq('id', id);
        if (error) throw error;
    } catch (error) {
        btn.disabled = false;
        await macRicarica();
        await showCustomAlert('Errore durante il carico:<br>' + bolEsc(error.message || error) + '<br><br>Controlla nel quaderno cosa &egrave; stato salvato prima di riprovare.', 'Errore', '&#10060;');
        macArriviMostra();
        return;
    }
    bolChiudi('bol-car-modal');
    await macRicarica();
    await bolCarica();
    bolRender();
    bolContaScrivania();
    bolDettaglio(id);   // mostra "arrivato tutto / ne restano N" per ogni ordine al fornitore
    macArriviMostra();
}

// ---------- annulla ----------
async function bolAnnulla(id) {
    const b = bolElenco.find(x => x.id === id);
    if (!b) return;
    if (!window.confirm('Annullare la bolla ' + bolTitolo(b) + '?\n\nLe macchine tornano semplicemente "in arrivo" (senza angolino bolla ricevuta). Gli ordini al fornitore non si toccano.')) return;
    const adesso = new Date().toISOString();
    try {
        const p = await supabaseClient.from('macchine_pezzi').update({ bolla_id: null, updated_at: adesso, updated_by: macUtente() })
            .eq('bolla_id', id).in('stato', ['ORDINATA', 'DA_ORDINARE']);
        if (p.error) throw p.error;
        const { error } = await supabaseClient.from('macchine_bolle').update({ stato: 'ANNULLATA', annullata_at: adesso, annullata_by: macUtente(), updated_at: adesso, updated_by: macUtente() }).eq('id', id);
        if (error) throw error;
        if (b.stato === 'CONTROLLATA') await bolAccApplica(b, -1);   // v9.7.1: gli accessori tornano in arrivo
    } catch (error) {
        showCustomAlert('Non annullata:<br>' + bolEsc(error.message || error), 'Errore', '&#10060;');
        return;
    }
    bolChiudi('bol-det-modal');
    await macRicarica();
    await bolCarica();
    bolRender();
    bolContaScrivania();
}

// ---------- PROVA LETTURA (senza salvare): per provare Claude su bolle vecchie o di prova ----------
function bolProvaApri() {
    const m = bolModal('bol-prova-modal', '&#129514; Prova lettura con Claude (non salva niente)',
        '<p class="mac-aiuto">Scegli la foto o il PDF di una bolla: Claude la legge e qui vedi cosa ha capito e quali modelli AGRIDESK riconosce nel listino. ' +
        '<strong>Non si registra niente</strong>: serve per provare e controllare.</p>' +
        '<input type="file" id="bol-p-file" accept="image/*,application/pdf">' +
        '<div id="bol-p-esito"></div>', '<button type="button" class="btn-secondary" data-bol-px="1">Chiudi</button>');
    m.querySelector('[data-bol-px]').addEventListener('click', () => m.remove());
    m.querySelector('#bol-p-file').addEventListener('change', async e => {
        const box = document.getElementById('bol-p-esito');
        let file;
        try { file = await bolLeggiFileScelto(e.target.files && e.target.files[0]); }
        catch (err) { box.innerHTML = '<p class="car-rosso-t">' + bolEsc(err.message || err) + '</p>'; return; }
        if (!file) return;
        box.innerHTML = '<p>&#8987; Claude sta leggendo <strong>' + bolEsc(file.name) + '</strong>...</p>';
        const inizio = Date.now();
        try {
            const pdf = /pdf/i.test(file.type || '') || /\.pdf$/i.test(file.name || '');
            if (!pdf) file = await bolComprimiFoto(file);
            const marchi = Array.from(new Set(listinoArticoli.map(a => a.marchio).filter(Boolean)));
            const { data, error } = await supabaseClient.functions.invoke('leggi-bolla', {
                body: { file: await bolBase64(file), media_type: pdf ? 'application/pdf' : (file.type || 'image/jpeg'), marchi: marchi }
            });
            if (error || !data || !data.ok) {
                let msg = (data && data.errore) || (error && error.message) || 'errore sconosciuto';
                try { if (error && error.context && error.context.json) { const j = await error.context.json(); if (j && j.errore) msg = j.errore; } } catch (x) { /* niente */ }
                throw new Error(msg);
            }
            const l = data.bolla || {};
            const righe = Array.isArray(l.righe) ? l.righe : [];
            const ofRif = bolOrdiniDaRiferimenti([].concat(l.riferimenti || [], righe.map(r => r.riferimento)));
            const sec = Math.round((Date.now() - inizio) / 1000);
            const u = data.uso || {};
            const costo = u.input_tokens ? ((u.input_tokens * 2 + u.output_tokens * 10) / 1e6) : null;
            box.innerHTML = '<div class="card bol-prova-esito">' +
                '<div><strong>Fornitore:</strong> ' + bolEsc(l.fornitore || '-') + '</div>' +
                '<div><strong>Numero:</strong> ' + bolEsc(l.numero || '-') + ' &middot; <strong>Data:</strong> ' + bolEsc(l.data ? macDataCorta(l.data) : '-') + '</div>' +
                '<div><strong>Riferimenti:</strong> ' + bolEsc((l.riferimenti || []).join(', ') || '-') +
                    (ofRif.length ? ' <span class="bol-ok">(trovati in ' + ofRif.length + ' ordini al fornitore)</span>' : '') + '</div>' +
                '<table class="car-tabella"><thead><tr><th>Codice</th><th>Descrizione letta</th><th>Q.t&agrave;</th><th>Matricole</th><th>Nel listino AGRIDESK</th></tr></thead><tbody>' +
                righe.map(r => {
                    // v9.6.7: come nella registrazione. Codice di un SET del listino -> le sue voci singole
                    const s = bolTrovaSet(r);
                    const q = Math.max(1, parseInt(r.quantita, 10) || 1);
                    const dot = (Array.isArray(r.dotazione) ? r.dotazione : [r.dotazione]).filter(Boolean);
                    let nel;
                    if (s) {
                        const comp = macComponenti(s.id).map(c => ({ c: c, art: macArticolo(c.componente_id) })).filter(x => x.art);
                        nel = '<span class="bol-ok">&#129513; SET ' + bolEsc(macNome(s)) + '</span><br><small>diviso in: ' +
                            comp.map(x => (x.c.quantita * q) + ' &times; ' + bolEsc(macNome(x.art))).join(', ') + '</small>';
                    } else {
                        const a = bolTrovaArticolo(r);
                        // sembra un set (es. "+AS2+AL1") ma nel listino non c'e' un set con quel codice
                        const pareSet = macSembraSet(r.descrizione);   // v9.6.8: stessa regola della scheda Set
                        const acc = bolAccAperti().find(x => bolNorm(x.codice) === bolNorm(r.codice));   // v9.7.1
                        nel = (acc ? '<span class="bol-ok">&#128295; accessorio ordinato (' + bolEsc(acc.of.marchio || '') + ')</span>'
                            : a ? '<span class="bol-ok">&#10004; ' + bolEsc(macNome(a)) + '</span>' : '<span class="car-rosso-t">non trovato</span>') +
                            (pareSet ? '<br><small class="car-rosso-t">&#9888;&#65039; sembra un set: nel listino non c&#39;&egrave; un set con codice ' + bolEsc(r.codice || '?') + ' (entrerebbe solo la macchina)</small>' : '');
                    }
                    return '<tr><td>' + bolEsc(r.codice || '') + '</td><td>' + bolEsc(r.descrizione || '') + (r.riferimento ? '<br><small>rif. ' + bolEsc(r.riferimento) + '</small>' : '') +
                        (dot.length ? '<br><small>&#128295; ' + dot.map(bolEsc).join(' &middot; ') + '</small>' : '') + '</td>' +
                        '<td>' + bolEsc(r.quantita || '') + '</td><td>' + bolEsc((r.matricole || []).join(', ')) + '</td>' +
                        '<td>' + nel + '</td></tr>';
                }).join('') + '</tbody></table>' +
                '<p class="mac-aiuto">Letta in ' + sec + ' secondi' + (costo !== null ? ' &middot; costo circa ' + costo.toFixed(3) + ' $' : '') +
                    '. Confronta con la bolla di carta: se qualcosa &egrave; sbagliato, annotalo (fornitore e cosa ha sbagliato) per migliorare le istruzioni.</p></div>';
        } catch (err) {
            box.innerHTML = '<p class="car-rosso-t">Lettura non riuscita: ' + bolEsc(err.message || err) + '</p>';
        }
        e.target.value = '';
    });
}

// ---------- Gruppo Telegram delle bolle (solo admin): controllo e collegamento del bot ----------
async function bolTelegramChiama(azione) {
    const { data, error } = await supabaseClient.functions.invoke('bolle-telegram', { body: { azione: azione } });
    if (error || !data) {
        let msg = error ? error.message : 'nessuna risposta';
        try { if (error && error.context && error.context.json) { const j = await error.context.json(); if (j && j.errore) msg = j.errore; } } catch (e) { /* niente */ }
        return { ok: false, errore: msg };
    }
    return data;
}

async function bolTelegramApri() {
    const m = bolModal('bol-tg-modal', '&#128242; Bolle da Telegram',
        '<p class="mac-aiuto">Chi riceve una bolla la manda (foto o PDF) nel gruppo Telegram delle bolle: arriva qui in <strong>Da registrare</strong>, gi&agrave; letta da Claude.</p>' +
        '<div id="bol-tg-esito"><p>&#8987; Controllo...</p></div>',
        '<button type="button" class="btn-secondary" data-bol-tgx="1">Chiudi</button><button type="button" class="btn-primary" id="bol-tg-collega">Collega il bot</button>');
    m.querySelector('[data-bol-tgx]').addEventListener('click', () => m.remove());
    const mostra = r => {
        const box = document.getElementById('bol-tg-esito');
        if (!box) return;
        box.innerHTML = (r.ok === false && r.errore ? '<p class="car-rosso-t">' + bolEsc(r.errore) + '</p>' : '') +
            (r.righe ? '<ul class="bol-tg-righe">' + r.righe.map(x => '<li>' + bolEsc(x) + '</li>').join('') + '</ul>' : '');
    };
    m.querySelector('#bol-tg-collega').addEventListener('click', async () => mostra(await bolTelegramChiama('collega')));
    mostra(await bolTelegramChiama('diagnosi'));
}

// ---------- Scrivania ----------
async function bolContaScrivania() {
    try {
        if (typeof currentUserRole === 'undefined' || currentUserRole === 'magazziniere') return;
        const { data, error } = await supabaseClient.from('macchine_bolle').select('id, fornitore, numero, data, created_by, created_at, bozza, inviata_da')
            .eq('stato', 'DA_CONTROLLARE').order('created_at', { ascending: true }).limit(50);
        window.bolleScrivania = error ? null : (data || []);
    } catch (e) { window.bolleScrivania = null; }
    // numerino sulla voce Bolle del menu laterale (da registrare + da controllare)
    const bd = document.getElementById('agd-badge-bolle');
    if (bd) { const n = (window.bolleScrivania || []).length; bd.textContent = n ? String(n) : ''; bd.hidden = !n; }
    if (typeof window.agdScrivaniaAggiorna === 'function') window.agdScrivaniaAggiorna();
}

function bolApriDaScrivania(id) {
    window.bolDaAprire = id;
    if (typeof openSection === 'function') openSection('bolle');
}

document.addEventListener('DOMContentLoaded', () => {
    const nuova = document.getElementById('bol-nuova');
    if (!nuova) return;
    nuova.addEventListener('click', bolNuova);
    const tg = document.getElementById('bol-telegram');
    if (tg) tg.addEventListener('click', bolTelegramApri);
    const prova = document.getElementById('bol-prova');
    if (prova) prova.addEventListener('click', bolProvaApri);
    document.getElementById('bol-aggiorna').addEventListener('click', bolApri);
    document.getElementById('bol-search').addEventListener('input', () => { clearTimeout(window.bolT); window.bolT = setTimeout(bolRender, 200); });
    document.getElementById('bol-filtri').addEventListener('click', e => {
        const f = e.target.closest('[data-bol-filtro]');
        if (f) { bolFiltro = f.dataset.bolFiltro; bolRender(); }
    });
    document.getElementById('bol-lista').addEventListener('click', e => {
        const c = e.target.closest('[data-bol]');
        if (c) bolDettaglio(Number(c.dataset.bol));
    });
});

window.bolContaScrivania = bolContaScrivania;
window.bolApriDaScrivania = bolApriDaScrivania;
window.openBolle = openBolle;
