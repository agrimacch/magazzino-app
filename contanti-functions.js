// ========================================
// CONTANTI (v8.3.0) - chi ha in mano i soldi degli ordini clienti
// ----------------------------------------
// Ogni acconto / saldo pagato in CONTANTI e registrato dall'installazione in poi e' un "incasso".
// All'inizio i soldi sono di chi l'ha registrato. Per passarli a un collega:
//   chi DA' preme "Dai contanti" -> l'app mostra un QR che vale 60 secondi;
//   chi RICEVE preme "Ricevo contanti", legge il QR e conferma con "Ricevo EUR ...".
//   Solo chi riceve cambia chi ha i soldi (funzione contanti_ricevi su Supabase).
// Chi ha i soldi (admin o operatore) alla fine segna "Versato in cassa / banca" (solo i suoi).
// Chi riceve i soldi NON compare sul PDF del cliente.
// Admin e operatori (CONT_RUOLI qui, contanti_puo() su Supabase: supabase/contanti-setup.sql), solo da telefono / tablet.
// ========================================

const CONT_RUOLI = ['admin', 'operatore'];
// v8.9.x: "Versato in cassa / banca" solo per admin e per gli operatori FB e DZ
// (controllo vero su Supabase: contanti_puo_versare() in supabase/contanti-versa-fb-dz.sql)
let contPuoVersa = false;
const CONT_PREFISSO_QR = 'AGRICASH:';
const CONT_LIB_QR = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js';

let contIncassi = [];        // contanti_incassi non versati e non spariti
let contPassaggi = [];       // ultimi passaggi (blocco Movimenti)
const contBlocchiAperti = { situazione: false, movimenti: false, report: false };   // v8.4.1: Situazione e Movimenti chiusi di default

function contBlocco(nome, aperto) { contBlocchiAperti[nome] = !!aperto; }
let contOrdini = {};         // ordine_id -> { numero, anno, cliente }
let contBuoni = {};          // dic 2026: buono_id -> { numero, anno, cliente } (buoni MACCHINE pagati in contanti)
let contSel = new Set();     // miei incassi scelti per il QR / versamento
let contQr = null;           // QR mostrato: { token, scade, timer, poll }
let contScanner = null;
let contLetto = null;        // QR letto da chi riceve: { token, da, importo, n, scade, timer }
let contCaricato = false;

// Solo su smartphone e tablet (v8.3.0): sul PC la sezione non si vede (servono fotocamera e QR a mano)
// iPad recenti si presentano come Mac: li riconosco dallo schermo touch
function contSuTelefono() {
    const ua = navigator.userAgent || '';
    return /iPhone|iPad|iPod|Android/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

// dic 2026: si vede anche dal PC, ma li' c'e' solo il report versamenti (dare / ricevere / versare restano dal telefono)
function contPuoVedere() {
    return typeof currentUserRole !== 'undefined' && CONT_RUOLI.includes(currentUserRole);
}
function contAdmin() { return typeof currentUserRole !== 'undefined' && currentUserRole === 'admin'; }
function contMe() { return String((typeof currentUser !== 'undefined' && currentUser && currentUser.email) || '').toLowerCase(); }
function contEsc(v) {
    return String(v === null || v === undefined ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function contChi(email) {
    if (!email) return '-';
    if (email === 'CASSA') return 'CASSA';
    return typeof macChi === 'function' ? macChi(email) : String(email).split('@')[0].toUpperCase();
}
function contEuro(n) {
    return '&#8364;&nbsp;' + Number(n || 0).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function contEuroTesto(n) {
    return 'EUR ' + Number(n || 0).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function contData(d) {
    if (!d) return '';
    const p = String(d).slice(0, 10).split('-');
    return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : String(d);
}
function contQuando(iso) {
    const d = new Date(iso);
    return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + ' ' +
        String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}
function contSomma(lista) { return Math.round(lista.reduce((t, i) => t + Number(i.importo || 0), 0) * 100) / 100; }
function contMiei() { return contIncassi.filter(i => String(i.detentore).toLowerCase() === contMe()); }

function contErrore(err, cosa) {
    console.error('Contanti - ' + cosa + ':', err);
    const m = String((err && err.message) || err || '');
    const manca = /contanti_|function .* does not exist|schema cache/i.test(m)
        ? '<br><br>Esegui su Supabase gli script <strong>supabase/ordini-incasso.sql</strong> e <strong>supabase/contanti-setup.sql</strong>.' : '';
    if (typeof showCustomAlert === 'function') showCustomAlert(contEsc(m) + manca, 'Incasso macchine', '&#10060;');
}

function contToast(html) {
    if (typeof cartToast === 'function') { cartToast(html); return; }
    if (typeof showCustomAlert === 'function') showCustomAlert(html, 'Incasso macchine', '&#10004;');
}

// ---------- Caricamento ----------
async function contCarica() {
    const s = await supabaseClient.rpc('contanti_sincronizza');
    if (s.error) throw s.error;
    const [inc, pas] = await Promise.all([
        supabaseClient.from('contanti_incassi').select('*').is('versato_at', null).eq('sparito', false).order('data', { ascending: true }).limit(1000),
        supabaseClient.from('contanti_passaggi').select('*').order('at', { ascending: false }).limit(40)
    ]);
    if (inc.error) throw inc.error;
    if (pas.error) throw pas.error;
    contIncassi = inc.data || [];
    contPassaggi = pas.data || [];
    const ids = [...new Set(contIncassi.map(i => i.ordine_id).filter(Boolean))];
    contOrdini = {};
    if (ids.length) {
        const o = await supabaseClient.from('macchine_ordini').select('id, numero, anno, cliente').in('id', ids);
        if (!o.error) (o.data || []).forEach(x => { contOrdini[x.id] = x; });
    }
    const idsB = [...new Set(contIncassi.map(i => i.buono_id).filter(Boolean))];
    contBuoni = {};
    if (idsB.length) {
        const b = await supabaseClient.from('buoni_regalo').select('id, numero, anno, cliente').in('id', idsB);
        if (!b.error) (b.data || []).forEach(x => { contBuoni[x.id] = x; });
    }
    // tengo scelti solo quelli ancora miei (la prima volta: tutti i miei)
    const miei = new Set(contMiei().map(i => i.id));
    if (!contCaricato) contSel = new Set(miei);
    else contSel = new Set([...contSel].filter(id => miei.has(id)));
    contCaricato = true;
}

async function openContanti() {
    const box = document.getElementById('cont-contenuto');
    if (box && !contCaricato) box.innerHTML = '<p class="cont-vuoto">&#8987; Caricamento...</p>';
    try {
        await contCarica();
        try {
            const { data, error } = await supabaseClient.rpc('contanti_puo_versare');
            contPuoVersa = error ? contAdmin() : !!data;
        } catch (e) {
            contPuoVersa = contAdmin();
        }
    } catch (err) {
        // dic 2026: si mostra il motivo vero (prima c'era solo il suggerimento degli script) e si puo' riprovare
        const m = String((err && (err.message || err.details || err.hint)) || err || 'errore sconosciuto');
        const script = /contanti_|function .* does not exist|schema cache|PGRST20/i.test(m + ' ' + ((err && err.code) || ''));
        const permesso = /autorizzat|permission|denied|42501/i.test(m + ' ' + ((err && err.code) || ''));
        if (box) box.innerHTML = '<p class="cont-vuoto">&#10060; Incassi non caricati.<br><small>Motivo: ' + contEsc(m) + (err && err.code ? ' (' + contEsc(err.code) + ')' : '') + '</small>' +
            (permesso ? '<br><br>Il tuo utente non ha il permesso: in Gestione Utenti deve essere <strong>Admin</strong> o <strong>Operatore</strong>.' : '') +
            (script ? '<br><br>Esegui su Supabase gli script <strong>supabase/ordini-incasso.sql</strong> e <strong>supabase/contanti-setup.sql</strong>.' : '') +
            (!permesso && !script ? '<br><br>Controlla la connessione e riprova. Se continua, manda una foto di questa schermata.' : '') +
            '<br><br><button type="button" class="btn-back mac-btn-piccolo" onclick="contCaricato=false;openContanti()">&#128260; Riprova</button></p>';
        console.error('Contanti - caricamento:', err);
        return;
    }
    contRender();
}

// ---------- Disegno ----------
// v9.6.1: gli assegni fanno lo stesso giro dei contanti (supabase/contanti-assegni.sql, colonna metodo)
function contTagAssegno(i) {
    return i && i.metodo === 'ASSEGNO' ? ' <span class="cont-tag-assegno">ASSEGNO</span>' : '';
}

function contTestoIncasso(i) {
    if (i.buono_id) {
        const b = contBuoni[i.buono_id];
        return '<span class="cont-inc-ord">' + (b ? 'Buono N. ' + contEsc(String(b.numero).padStart(4, '0') + '/' + b.anno) + ' &middot; <strong>' + contEsc(b.cliente) + '</strong>' : 'Buono ' + i.buono_id) + '</span>' +
            '<span class="cont-inc-sub">Buono macchine' + contTagAssegno(i) + (i.data ? ' del ' + contData(i.data) : '') + ' &middot; registrato da ' + contEsc(contChi(i.registrato_da)) + '</span>';
    }
    const o = contOrdini[i.ordine_id];
    return '<span class="cont-inc-ord">' + (o ? 'N. ' + contEsc(o.numero + '/' + o.anno) + ' &middot; <strong>' + contEsc(o.cliente) + '</strong>' : 'Ordine ' + i.ordine_id) + '</span>' +
        '<span class="cont-inc-sub">' + (i.tipo === 'SALDO' ? 'Saldo' : 'Acconto') + contTagAssegno(i) + (i.data ? ' del ' + contData(i.data) : '') +
        ' &middot; registrato da ' + contEsc(contChi(i.registrato_da)) + '</span>';
}

function contRender() {
    const box = document.getElementById('cont-contenuto');
    if (!box) return;
    if (!contSuTelefono()) {
        box.innerHTML = '<p class="cont-vuoto">Da PC c&#39;&egrave; solo il report. Per dare, ricevere e versare i contanti usa il telefono.</p>' + contRepHtml();
        return;
    }
    const miei = contMiei();
    const scelti = miei.filter(i => contSel.has(i.id));
    const totScelti = contSomma(scelti);

    // contanti di tutti, per persona
    const perChi = {};
    contIncassi.forEach(i => {
        const k = String(i.detentore).toLowerCase();
        (perChi[k] = perChi[k] || []).push(i);
    });
    const persone = Object.keys(perChi).sort((a, b) => contSomma(perChi[b]) - contSomma(perChi[a]));

    box.innerHTML =
        '<div class="cont-mio">' +
            '<div class="cont-mio-et">&#128181; I tuoi contanti</div>' +
            '<div class="cont-mio-tot">' + contEuro(contSomma(miei)) + '</div>' +
            '<div class="cont-mio-n">' + miei.length + (miei.length === 1 ? ' incasso' : ' incassi') +
                (miei.some(i => i.metodo === 'ASSEGNO') ? ' (di cui ' + miei.filter(i => i.metodo === 'ASSEGNO').length + ' assegn' + (miei.filter(i => i.metodo === 'ASSEGNO').length === 1 ? 'o' : 'i') + ': ' + contEuro(contSomma(miei.filter(i => i.metodo === 'ASSEGNO'))) + ')' : '') + '</div>' +
            '<div class="cont-pulsanti">' +
                '<button type="button" class="btn-primary cont-btn-dai"' + (scelti.length ? '' : ' disabled') + ' onclick="contDai()">&#128228; Dai contanti ' + contEuro(totScelti) + '</button>' +
                '<button type="button" class="btn-primary cont-btn-ricevi" onclick="contApriLettore()">&#128229; Ricevo contanti</button>' +
                (contPuoVersa ? '<button type="button" class="btn-back cont-btn-versa"' + (scelti.length ? '' : ' disabled') + ' onclick="contVersa()">&#127974; Versato in cassa / banca</button>' : '') +
            '</div>' +
        '</div>' +
        (miei.length
            ? '<div class="cont-lista">' + miei.map(i =>
                '<label class="cont-inc">' +
                    '<input type="checkbox"' + (contSel.has(i.id) ? ' checked' : '') + ' onchange="contScegli(' + i.id + ', this.checked)">' +
                    '<span class="cont-inc-testo">' + contTestoIncasso(i) + '</span>' +
                    '<strong class="cont-inc-euro">' + contEuro(i.importo) + '</strong>' +
                '</label>').join('') + '</div>'
            : '<p class="cont-vuoto">Non hai contanti in mano.</p>') +

        '<details class="cont-blocco"' + (contBlocchiAperti.situazione ? ' open' : '') + ' ontoggle="contBlocco(\'situazione\', this.open)">' +
        '<summary class="cont-tit">&#128101; Situazione <small>' + contEuro(contSomma(contIncassi)) + '</small></summary>' +
        (persone.length
            ? '<div class="cont-persone">' + persone.map(k =>
                '<details class="cont-persona"' + (k === contMe() ? ' open' : '') + '>' +
                    '<summary><span class="cont-chi">' + contEsc(contChi(k)) + '</span><strong>' + contEuro(contSomma(perChi[k])) + '</strong>' +
                        '<small>' + perChi[k].length + (perChi[k].length === 1 ? ' incasso' : ' incassi') + '</small></summary>' +
                    perChi[k].map(i => '<div class="cont-inc cont-inc-sola">' +
                        '<span class="cont-inc-testo">' + contTestoIncasso(i) + '</span><strong class="cont-inc-euro">' + contEuro(i.importo) + '</strong></div>').join('') +
                '</details>').join('') + '</div>'
            : '<p class="cont-vuoto">Nessun contante da versare.</p>') +
        '</details>' +

        '<details class="cont-blocco"' + (contBlocchiAperti.movimenti ? ' open' : '') + ' ontoggle="contBlocco(\'movimenti\', this.open)">' +
        '<summary class="cont-tit">&#128260; Movimenti</summary>' +
        (contPassaggi.length
            ? '<div class="cont-passaggi">' + contPassaggi.map(p =>
                '<div class="cont-pass' + (p.tipo === 'VERSATO' ? ' cont-pass-versato' : '') + '">' +
                    '<span class="cont-pass-quando">' + contQuando(p.at) + '</span>' +
                    '<span class="cont-pass-chi">' + contEsc(contChi(p.da_email)) + ' &#10140; ' +
                        (p.tipo === 'VERSATO' ? '&#127974; VERSATO' : contEsc(contChi(p.a_email))) + '</span>' +
                    '<strong>' + contEuro(p.importo) + '</strong>' +
                '</div>').join('') + '</div>'
            : '<p class="cont-vuoto">Nessun passaggio.</p>') +
        '</details>' +
        contRepHtml();
}

function contScegli(id, si) {
    if (si) contSel.add(id); else contSel.delete(id);
    contRender();
}

// ---------- Chi DA': QR per 60 secondi ----------
function contCaricaLibQr() {
    if (typeof window.qrcode === 'function') return Promise.resolve();
    return new Promise((ok, ko) => {
        const s = document.createElement('script');
        s.src = CONT_LIB_QR;
        s.onload = () => ok();
        s.onerror = () => ko(new Error('Libreria QR non caricata (connessione?)'));
        document.head.appendChild(s);
    });
}

async function contDai() {
    const scelti = contMiei().filter(i => contSel.has(i.id));
    if (!scelti.length) return;
    try {
        await contCaricaLibQr();
        const { data, error } = await supabaseClient.rpc('contanti_crea_qr', { p_incassi: scelti.map(i => i.id) });
        if (error) throw error;
        const r = Array.isArray(data) ? data[0] : data;
        if (!r || !r.qr_token) throw new Error('QR non creato');
        contMostraQr(r.qr_token, Number(r.qr_importo), new Date(r.qr_scade), scelti.length);
    } catch (err) {
        contErrore(err, 'creazione QR');
        openContanti();
    }
}

function contMostraQr(token, importo, scade, n) {
    contChiudiQr(true);
    const qr = window.qrcode(0, 'M');
    qr.addData(CONT_PREFISSO_QR + token);
    qr.make();
    document.getElementById('cont-qr-corpo').innerHTML =
        '<div class="cont-qr-euro">' + contEuro(importo) + '</div>' +
        '<div class="cont-qr-n">' + n + (n === 1 ? ' incasso' : ' incassi') + '</div>' +
        '<div class="cont-qr-img">' + qr.createSvgTag(8, 2) + '</div>' +
        '<div class="cont-qr-aiuto">Fai leggere questo QR a chi riceve i soldi<br>(Incasso macchine &#10140; <strong>Ricevo contanti</strong>)</div>' +
        '<div id="cont-qr-tempo" class="cont-qr-tempo"></div>';
    document.getElementById('cont-qr-modal').classList.remove('hidden');
    contQr = { token: token, scade: scade, timer: null, poll: null };
    const tick = () => {
        const s = Math.max(0, Math.ceil((contQr.scade.getTime() - Date.now()) / 1000));
        const el = document.getElementById('cont-qr-tempo');
        if (el) el.innerHTML = s > 0 ? '&#9203; Vale ancora <strong>' + s + '</strong> secondi' : '&#8987; QR scaduto';
        if (s <= 0) contQrScaduto();
    };
    tick();
    contQr.timer = setInterval(tick, 500);
    contQr.poll = setInterval(contControllaQr, 2000);
}

async function contControllaQr() {
    if (!contQr) return;
    const token = contQr.token;
    const { data, error } = await supabaseClient.rpc('contanti_leggi_qr', { p_token: token });
    if (error || !contQr || contQr.token !== token) return;
    const r = Array.isArray(data) ? data[0] : data;
    if (r && r.q_usato) {
        contChiudiQr(true);
        document.getElementById('cont-qr-corpo').innerHTML =
            '<div class="cont-qr-fatto">&#9989;</div>' +
            '<div class="cont-qr-euro">' + contEuro(r.q_importo) + '</div>' +
            '<div class="cont-qr-aiuto">Ricevuti da <strong>' + contEsc(contChi(r.q_a)) + '</strong>.<br>Non sono pi&ugrave; in mano a te.</div>';
        openContanti();
    }
}

function contQrScaduto() {
    if (!contQr) return;
    clearInterval(contQr.timer);
    contQr.timer = null;
    // un ultimo controllo: magari l'ha letto proprio all'ultimo
    contControllaQr();
    const corpo = document.getElementById('cont-qr-corpo');
    const img = corpo && corpo.querySelector('.cont-qr-img');
    if (img) img.classList.add('cont-qr-scaduto');
    const el = document.getElementById('cont-qr-tempo');
    if (el) el.innerHTML = '&#8987; QR scaduto. <button type="button" class="btn-primary cont-btn-piccolo" onclick="contDai()">&#128260; Nuovo QR</button>';
    setTimeout(() => { if (contQr && !contQr.timer) { clearInterval(contQr.poll); contQr.poll = null; } }, 2500);
}

// soloTimer: ferma i controlli ma lascia aperta la finestra
function contChiudiQr(soloTimer) {
    if (contQr) {
        clearInterval(contQr.timer);
        clearInterval(contQr.poll);
        contQr = null;
    }
    if (!soloTimer) document.getElementById('cont-qr-modal').classList.add('hidden');
}

// ---------- Chi RICEVE: legge il QR e conferma ----------
function contApriLettore() {
    contLetto = null;
    document.getElementById('cont-ricevi-corpo').innerHTML =
        '<div id="cont-reader" class="cont-reader"></div>' +
        '<p class="cont-qr-aiuto">Inquadra il QR sul telefono di chi ti d&agrave; i soldi.</p>';
    document.getElementById('cont-ricevi-modal').classList.remove('hidden');
    if (typeof Html5Qrcode === 'undefined') {
        document.getElementById('cont-ricevi-corpo').innerHTML = '<p class="cont-vuoto">&#10060; Lettore non disponibile su questo dispositivo.</p>';
        return;
    }
    if (typeof stopScanner === 'function') stopScanner();
    contScanner = new Html5Qrcode('cont-reader');
    contScanner.start(
        { facingMode: 'environment' },
        { fps: 12, qrbox: { width: 240, height: 240 } },
        (testo) => {
            const t = String(testo || '').trim();
            if (t.indexOf(CONT_PREFISSO_QR) !== 0) return;   // non e' un QR dei contanti: continuo a cercare
            if (navigator.vibrate) navigator.vibrate(80);
            contFermaLettore();
            contQrLetto(t.slice(CONT_PREFISSO_QR.length));
        },
        () => {}
    ).catch(err => {
        console.error('Contanti - fotocamera:', err);
        contFermaLettore();
        document.getElementById('cont-ricevi-corpo').innerHTML = '<p class="cont-vuoto">&#10060; Non riesco ad avviare la fotocamera. Controlla i permessi.</p>';
    });
}

function contFermaLettore() {
    if (!contScanner) return;
    const s = contScanner;
    contScanner = null;
    if (s.isScanning) s.stop().then(() => s.clear()).catch(e => console.error(e));
    else { try { s.clear(); } catch (e) { /* niente */ } }
}

async function contQrLetto(token) {
    const corpo = document.getElementById('cont-ricevi-corpo');
    corpo.innerHTML = '<p class="cont-vuoto">&#8987; Controllo il QR...</p>';
    const { data, error } = await supabaseClient.rpc('contanti_leggi_qr', { p_token: token });
    const r = !error && (Array.isArray(data) ? data[0] : data);
    if (!r) { corpo.innerHTML = '<p class="cont-vuoto">&#10060; QR non valido.</p>' + contBtnRiprova(); return; }
    if (r.q_usato) { corpo.innerHTML = '<p class="cont-vuoto">&#10060; Questo QR &#232; gi&agrave; stato usato.</p>' + contBtnRiprova(); return; }
    if (String(r.q_da).toLowerCase() === contMe()) { corpo.innerHTML = '<p class="cont-vuoto">&#10060; Questo QR &#232; tuo: deve leggerlo chi riceve i soldi.</p>' + contBtnRiprova(); return; }
    contLetto = { token: token, da: r.q_da, importo: Number(r.q_importo), n: r.q_n, scade: new Date(r.q_scade), timer: null };
    corpo.innerHTML =
        '<div class="cont-qr-aiuto">Da <strong>' + contEsc(contChi(r.q_da)) + '</strong> &middot; ' + r.q_n + (r.q_n === 1 ? ' incasso' : ' incassi') + '</div>' +
        '<button type="button" class="btn-primary cont-btn-ricevo" id="cont-btn-ricevo" onclick="contRicevo()">&#128229; Ricevo ' + contEuro(r.q_importo) + '</button>' +
        '<div id="cont-ricevi-tempo" class="cont-qr-tempo"></div>' +
        '<p class="cont-qr-aiuto">Conta i soldi prima di premere: da quel momento li hai tu.</p>';
    const tick = () => {
        if (!contLetto) return;
        const s = Math.max(0, Math.ceil((contLetto.scade.getTime() - Date.now()) / 1000));
        const el = document.getElementById('cont-ricevi-tempo');
        if (el) el.innerHTML = s > 0 ? '&#9203; ' + s + ' secondi per confermare' : '&#8987; QR scaduto: fatti mostrare un QR nuovo';
        const b = document.getElementById('cont-btn-ricevo');
        if (s <= 0 && b) { b.disabled = true; clearInterval(contLetto.timer); }
    };
    tick();
    contLetto.timer = setInterval(tick, 500);
}

function contBtnRiprova() {
    return '<button type="button" class="btn-primary cont-btn-piccolo" onclick="contApriLettore()">&#128247; Leggi di nuovo</button>';
}

async function contRicevo() {
    if (!contLetto) return;
    const b = document.getElementById('cont-btn-ricevo');
    if (b) b.disabled = true;
    const l = contLetto;
    const { data, error } = await supabaseClient.rpc('contanti_ricevi', { p_token: l.token });
    clearInterval(l.timer);
    contLetto = null;
    const corpo = document.getElementById('cont-ricevi-corpo');
    if (error) {
        corpo.innerHTML = '<p class="cont-vuoto">&#10060; ' + contEsc(error.message) + '</p>' + contBtnRiprova();
        return;
    }
    corpo.innerHTML = '<div class="cont-qr-fatto">&#9989;</div><div class="cont-qr-euro">' + contEuro(data) + '</div>' +
        '<div class="cont-qr-aiuto">Ricevuti da <strong>' + contEsc(contChi(l.da)) + '</strong>: ora li hai tu.</div>';
    openContanti();
}

function contChiudiRicevi() {
    contFermaLettore();
    if (contLetto) { clearInterval(contLetto.timer); contLetto = null; }
    document.getElementById('cont-ricevi-modal').classList.add('hidden');
}

// ---------- Versato in cassa / banca (v8.4.0: admin e operatori, solo i soldi che ha in mano chi preme) ----------
async function contVersa() {
    if (!contPuoVersa) return;
    const scelti = contMiei().filter(i => contSel.has(i.id));
    if (!scelti.length) return;
    if (!window.confirm('Segnare come VERSATI in cassa / banca ' + contEuroTesto(contSomma(scelti)) + ' (' + scelti.length + ' incassi)?')) return;
    const { data, error } = await supabaseClient.rpc('contanti_versa', { p_incassi: scelti.map(i => i.id) });
    if (error) { contErrore(error, 'versamento'); return; }
    contToast('&#127974; Versati ' + contEuro(data));
    openContanti();
}

// Uscendo dalla sezione si spegne la fotocamera
document.addEventListener('DOMContentLoaded', () => {
    ['cont-qr-modal', 'cont-ricevi-modal'].forEach(id => {
        const m = document.getElementById(id);
        if (m) m.addEventListener('click', e => {
            if (e.target !== m) return;
            if (id === 'cont-qr-modal') contChiudiQr(); else contChiudiRicevi();
        });
    });
});

// ========================================
// REPORT VERSAMENTI DI CASSA (Excel) - dic 2026
// ----------------------------------------
// Una riga per ogni pagamento degli ordini clienti (acconto o saldo) nel periodo, con la SUA data:
// DATA | CLIENTE | DOCUMENTO (scontrino / fattura n. ...) | CONTANTI | CARTA DI CREDITO |
// BONIFICO / BONIFICO ANTICIPATO | ASSEGNO | FINANZIAMENTO | VERSAMENTO CONTANTI (versato il ... da ... / da versare).
// In fondo i totali delle colonne e i contanti ancora da versare in mano a FB, DZ
// (sempre) e agli altri (DP...) solo se ne hanno. Gli ordini annullati non contano.
// Stesse regole del report incassi per e-mail (supabase/report-incassi.ts, battuteOrdine).
// Si scarica anche dal PC (la sezione da PC mostra solo il report).
// ========================================
const CONT_REP_COLONNE = [
    { k: 'CONTANTI', t: 'CONTANTI' },
    { k: 'CARTA DI CREDITO', t: 'CARTA DI CREDITO' },
    { k: 'BONIFICO', t: 'BONIFICO / BONIFICO ANTICIPATO' },
    { k: 'ASSEGNO', t: 'ASSEGNO' },
    { k: 'FINANZIAMENTO', t: 'FINANZIAMENTO' }
];
const CONT_REP_SEMPRE = ['FB', 'DZ'];   // nei totali dei contanti in mano si vedono sempre; gli altri solo se ne hanno
const CONT_EXCELJS_URL = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';

function contRepOggi() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function contRepHtml() {
    const oggi = contRepOggi();
    const inizio = oggi.slice(0, 8) + '01';
    return '<details class="cont-blocco cont-report"' + (contBlocchiAperti.report || !contSuTelefono() ? ' open' : '') + ' ontoggle="contBlocco(\'report\', this.open)">' +
        '<summary class="cont-tit">&#128202; Report versamenti di cassa (Excel)</summary>' +
        '<p class="cont-rep-aiuto">Tutti i pagamenti degli ordini clienti nel periodo, ognuno con la sua data e sotto il suo metodo, ' +
            'con il versamento dei contanti. In fondo i totali e i contanti ancora in mano a ciascuno.</p>' +
        '<div class="cont-rep-campi">' +
            '<label>Dal <input type="date" id="cont-rep-dal" value="' + inizio + '"></label>' +
            '<label>Al <input type="date" id="cont-rep-al" value="' + oggi + '"></label>' +
        '</div>' +
        '<button type="button" class="btn-primary cont-rep-btn" id="cont-rep-btn" onclick="contRepScarica()">&#128229; Scarica Excel</button>' +
    '</details>';
}

// v9.2.1: i metodi ora sono i pagamenti di EASY ("CARTA DI CREDITO / BANCOMAT", "ASSEGNO BANCARIO",
// "BONIFICO BANCARIO 30 GG..."): li riporto alle colonne del report. Gli altri (RI.BA...) vanno in ALTRO.
function contRepMetodo(m) {
    const t = String(m || '').trim().toUpperCase();
    if (!t) return 'NON INDICATO';
    if (t.includes('CONTANT')) return 'CONTANTI';
    if (/CARTA|BANCOMAT|\bPOS\b/.test(t)) return 'CARTA DI CREDITO';
    if (t.includes('ASSEGN')) return 'ASSEGNO';
    if (t.includes('FINANZ')) return 'FINANZIAMENTO';
    if (t.includes('BONIF')) return 'BONIFICO';
    return t;
}

// v9.6.4: ordini con FATTURA -> solo contanti e assegni (il resto passa dalla fattura), come nel report settimanale
function contRepConta(o, metodo) {
    return o.documento !== 'FATTURA' || metodo === 'CONTANTI' || metodo === 'ASSEGNO';
}

// Pagamenti di un ordine (come battuteOrdine del report per e-mail), con la chiave dei contanti
function contRepBattute(o) {
    const out = [];
    const acconti = Array.isArray(o.acconti) ? o.acconti : [];
    acconti.forEach(a => {
        const data = a && a.data ? String(a.data).slice(0, 10) : null;
        const imp = Math.round((Number(a && a.importo) || 0) * 100) / 100;
        if (data && imp > 0 && contRepConta(o, contRepMetodo(a.metodo))) out.push({ o: o, data: data, metodo: contRepMetodo(a.metodo), importo: imp, chiave: a.at ? 'A:' + a.at : null });
    });
    if (o.pagato && o.saldo_data) {
        const resto = Math.round(((Number(o.totale) || 0) - (Number(o.acconto) || 0)) * 100) / 100;
        if (resto > 0) {
            const metodo = Number(o.acconto) > 0 ? (o.metodo_saldo || o.metodo_pagamento) : o.metodo_pagamento;
            if (contRepConta(o, contRepMetodo(metodo))) out.push({ o: o, data: String(o.saldo_data).slice(0, 10), metodo: contRepMetodo(metodo), importo: resto, chiave: 'S' });
        }
    }
    return out;
}

function contRepDocumento(o) {
    if (o.documento === 'FATTURA') {
        const lista = Array.isArray(o.fatture) ? o.fatture : [];
        // v9.6.1: riferimento DDT (le righe vecchie scritte come fattura restano FATT.)
        return lista.length ? 'FATTURA - ' + lista.map(f => (['ACCONTO', 'SALDO', 'COMPLESSIVA'].indexOf(f.tipo) !== -1 ? 'FATT. N. ' : 'DDT N. ') + f.numero + (f.data ? ' DEL ' + contData(f.data) : '')).join(', ') : 'FATTURA';
    }
    if (o.documento === 'SCONTRINO') return 'SCONTRINO';
    return '';
}

function contRepDataExcel(iso) {
    const p = String(iso).split('-').map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2]));
}

function contRepCaricaExcelJS() {
    return new Promise((resolve, reject) => {
        if (window.ExcelJS) return resolve(window.ExcelJS);
        const s = document.createElement('script');
        s.src = CONT_EXCELJS_URL;
        s.onload = () => window.ExcelJS ? resolve(window.ExcelJS) : reject(new Error('ExcelJS non disponibile'));
        s.onerror = () => reject(new Error('Impossibile caricare ExcelJS'));
        document.head.appendChild(s);
    });
}

async function contRepScarica() {
    const dal = document.getElementById('cont-rep-dal').value;
    const al = document.getElementById('cont-rep-al').value;
    if (!dal || !al || al < dal) { await showCustomAlert('Scegli il periodo (dal ... al ...).', 'Report', '&#9888;&#65039;'); return; }
    const btn = document.getElementById('cont-rep-btn');
    if (btn) { btn.disabled = true; btn.innerHTML = '&#8987; Preparo il file...'; }
    try {
        if ((typeof userInitials === 'undefined' || !Object.keys(userInitials).length) && typeof loadAllUsers === 'function') await loadAllUsers();
        // ordini (tutti tranne gli annullati): i pagamenti si filtrano per data qui sotto
        const ordini = [];
        for (let da = 0; ; da += 1000) {
            const q = await supabaseClient.from('macchine_ordini')
                .select('id, numero, anno, cliente, totale, acconto, acconti, metodo_pagamento, metodo_saldo, pagato, saldo_data, annullato_at, documento, fatture')
                .is('annullato_at', null).order('id').range(da, da + 999);
            if (q.error) throw q.error;
            ordini.push(...(q.data || []));
            if (!q.data || q.data.length < 1000) break;
        }
        // dic 2026: anche i buoni MACCHINE (come un pagamento di un ordine; gli OMAGGIO non sono un incasso)
        const buoni = [];
        for (let da = 0; ; da += 1000) {
            const q = await supabaseClient.from('buoni_regalo').select('id, numero, anno, cliente, data, importo, pagamento, categoria')
                .eq('categoria', 'MACCHINE').is('annullato_at', null).order('id').range(da, da + 999);
            if (q.error) break;   // colonna categoria non ancora creata: niente buoni
            buoni.push(...(q.data || []));
            if (!q.data || q.data.length < 1000) break;
        }
        const battuteBuoni = buoni.filter(b => !/OMAGGIO/i.test(b.pagamento || '') && Number(b.importo) > 0).map(b => ({
            o: { id: 'B' + b.id, cliente: b.cliente, documento: '' },
            etichetta: ' (BUONO ' + String(b.numero).padStart(4, '0') + '/' + b.anno + ')',
            data: String(b.data).slice(0, 10), metodo: contRepMetodo(b.pagamento), importo: Math.round(Number(b.importo) * 100) / 100, chiave: 'B'
        }));
        const righe = ordini.flatMap(contRepBattute).concat(battuteBuoni).filter(b => b.data >= dal && b.data <= al)
            .sort((x, y) => x.data.localeCompare(y.data) || String(x.o.cliente || '').localeCompare(String(y.o.cliente || '')));
        // contanti: versati / da versare (per i pagamenti del periodo) e in mano a chi (adesso)
        const incassi = [];
        for (let da = 0; ; da += 1000) {
            const q = await supabaseClient.from('contanti_incassi').select('*').eq('sparito', false).order('id').range(da, da + 999);
            if (q.error) break;   // tabella dei contanti non c'e': il report si fa lo stesso
            incassi.push(...(q.data || []));
            if (!q.data || q.data.length < 1000) break;
        }
        const perChiave = {};
        incassi.forEach(i => { perChiave[(i.buono_id ? 'B' + i.buono_id : i.ordine_id) + '|' + i.chiave] = i; });

        const titoli = ['DATA', 'CLIENTE', 'SCONTRINO / FATTURA'].concat(CONT_REP_COLONNE.map(c => c.t)).concat(['VERSAMENTO CONTANTI / ASSEGNI']);
        const altri = righe.some(b => !CONT_REP_COLONNE.some(c => c.k === b.metodo));
        if (altri) titoli.splice(3 + CONT_REP_COLONNE.length, 0, 'ALTRO / NON INDICATO');
        const nCol = titoli.length;
        const totali = {};
        const dati = righe.map(b => {
            const r = [contRepDataExcel(b.data), String(b.o.cliente || '').toUpperCase() + (b.etichetta || (b.o.numero ? ' (ORD. ' + b.o.numero + '/' + b.o.anno + ')' : '')), contRepDocumento(b.o)];
            CONT_REP_COLONNE.forEach(c => r.push(c.k === b.metodo ? b.importo : null));
            if (altri) r.push(CONT_REP_COLONNE.some(c => c.k === b.metodo) ? null : b.importo);
            let vers = '';
            if (b.metodo === 'CONTANTI' || b.metodo === 'ASSEGNO') {   // v9.6.1: anche gli assegni
                const inc = b.chiave ? perChiave[b.o.id + '|' + b.chiave] : null;
                if (inc && inc.versato_at) vers = 'VERSATO IL ' + contData(String(inc.versato_at).slice(0, 10)) + ' (' + contChi(inc.versato_da) + ')';
                else if (inc) vers = 'DA VERSARE - CE L\'HA ' + contChi(inc.detentore);
            }
            r.push(vers);
            const k = CONT_REP_COLONNE.some(c => c.k === b.metodo) ? b.metodo : 'ALTRO';
            totali[k] = Math.round(((totali[k] || 0) + b.importo) * 100) / 100;
            return r;
        });
        // contanti in mano adesso (non versati), per persona
        const inMano = {};
        incassi.filter(i => !i.versato_at).forEach(i => {
            const chi = contChi(i.detentore);
            inMano[chi] = Math.round(((inMano[chi] || 0) + Number(i.importo || 0)) * 100) / 100;
        });
        const persone = CONT_REP_SEMPRE.concat(Object.keys(inMano).filter(k => CONT_REP_SEMPRE.indexOf(k) === -1 && inMano[k] > 0).sort());

        const ExcelJS = await contRepCaricaExcelJS();
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet('VERSAMENTI', { views: [{ state: 'frozen', ySplit: 3 }] });
        ws.addRow(['VERSAMENTI DI CASSA - INCASSI MACCHINE dal ' + contData(dal) + ' al ' + contData(al)]).font = { bold: true, size: 13 };
        ws.addRow(['Creato il ' + contData(contRepOggi()) + ' - un pagamento per riga, con la sua data']).font = { italic: true, size: 9, color: { argb: 'FF6B7280' } };
        const testa = ws.addRow(titoli);
        testa.height = 30;
        testa.eachCell(c => {
            c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
            c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2F5D2B' } };
            c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        });
        dati.forEach(r => ws.addRow(r));
        const larghezze = [12, 38, 26].concat(CONT_REP_COLONNE.map(() => 15));
        if (altri) larghezze.push(15);
        larghezze.push(34);
        larghezze.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
        ws.getColumn(1).numFmt = 'dd/mm/yyyy';
        for (let c = 4; c < nCol; c++) ws.getColumn(c).numFmt = '#,##0.00 [$\u20AC-410]';
        // totali delle colonne
        ws.addRow([]);
        const tot = ['TOTALI', '', ''].concat(CONT_REP_COLONNE.map(c => totali[c.k] || 0));
        if (altri) tot.push(totali.ALTRO || 0);
        tot.push('');
        const rTot = ws.addRow(tot);
        rTot.font = { bold: true };
        rTot.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF6EC' } }; c.border = { top: { style: 'thin' } }; });
        const totPeriodo = Object.keys(totali).reduce((t, k) => t + totali[k], 0);
        const rTp = ws.addRow(['TOTALE INCASSATO NEL PERIODO', '', '', Math.round(totPeriodo * 100) / 100]);
        rTp.font = { bold: true };
        // contanti in mano (da versare), ad oggi
        ws.addRow([]);
        ws.addRow(['CONTANTI E ASSEGNI DA VERSARE IN MANO A (ad oggi)']).font = { bold: true };
        persone.forEach(p => {
            const r = ws.addRow(['', p, '', inMano[p] || 0]);
            r.getCell(2).font = { bold: true };
        });
        ws.addRow(['', 'TOTALE DA VERSARE', '', Math.round(persone.reduce((t, p) => t + (inMano[p] || 0), 0) * 100) / 100]).font = { bold: true };
        const buffer = await wb.xlsx.writeBuffer();
        const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'VERSAMENTI CASSA ' + dal + ' ' + al + '.xlsx';
        document.body.appendChild(link);
        link.click();
        setTimeout(() => { URL.revokeObjectURL(link.href); link.remove(); }, 1500);
    } catch (err) {
        console.error('Report versamenti:', err);
        await showCustomAlert('Report non creato:<br>' + contEsc(err.message || err), 'Errore', '&#10060;');
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '&#128229; Scarica Excel'; }
    }
}

window.contRepScarica = contRepScarica;
