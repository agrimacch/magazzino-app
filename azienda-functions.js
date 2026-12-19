// ========================================
// DATI AZIENDALI (pannello solo admin)
// ----------------------------------------
// Una sola riga nella tabella impostazioni_azienda (id = 1), letta da tutti gli utenti.
// I dati (e il logo) vanno nell'intestazione di ordini e report: cosi' per cambiarli
// non serve toccare il codice. Se la tabella non c'e' ancora si usano i dati di sempre.
// ========================================
const AZIENDA_PREDEFINITA = {
    ragione_sociale: 'Agrimacch srl',
    indirizzo: 'Via Castellana, 86 - 30030 Martellago (VE)',
    telefono_whatsapp: '',
    telefono: '041 5401030',
    email: 'info@agrimacch.it',
    partita_iva: '',
    codice_fiscale: '',
    codice_univoco: '',
    sito_web: 'www.agrimacch.it',
    logo: ''
};
const AZIENDA_CAMPI = ['ragione_sociale', 'indirizzo', 'telefono_whatsapp', 'telefono', 'email',
    'partita_iva', 'codice_fiscale', 'codice_univoco', 'sito_web'];
const AZIENDA_LOGO_MAX = 700;
// Diritto di uscita (v8.3.0): importo IVA compresa per zona di comuni. Modificabile dall'admin
// in questo pannello (colonna impostazioni_azienda.uscita_zone, script supabase/azienda-uscita.sql).
const AZIENDA_USCITA_PREDEFINITA = [
    { importo: 45, comuni: ['FAVARO VENETO', 'MARTELLAGO', 'MIRANO', 'MOGLIANO VENETO', 'NOALE', 'PREGANZIOL',
        'QUINTO DI TREVISO', 'SALZANO', 'SCORZ\u00C8', 'SPINEA', 'TREBASELEGHE', 'ZERO BRANCO', 'MARGHERA', 'MESTRE'] },
    { importo: 65, comuni: ['BORGORICCO', 'CAMPOSAMPIERO', 'CASALE SUL SILE', 'CASIER', 'DOLO', "FIESSO D'ARTICO",
        'ISTRANA', 'LOREGGIA', 'MARCON', 'MASSANZAGO', 'MIRA', 'MORGANO', 'PAESE', 'PIANIGA', 'PIOMBINO DESE',
        "QUARTO D'ALTINO", 'RONCADE', 'SANTA MARIA DI SALA', 'SILEA', 'TREVISO', 'VEDELAGO', 'VIGONZA', 'VILLANOVA',
        'VILLORBA', 'CAMPALTO', 'MALCONTENTA', 'TESSERA'] }
];
let aziendaUscitaBozza = null;  // zone mentre l'admin le modifica nel pannello   // lato massimo del logo salvato (px): basta per i PDF e resta leggero

let aziendaDati = Object.assign({}, AZIENDA_PREDEFINITA);
let aziendaCaricata = false;
let aziendaUscitaColonna = false;  // colonna uscita_zone presente su Supabase?
let aziendaConsegnaBozza = null;   // v9.8.0: zone della consegna a domicilio mentre l'admin le modifica
let aziendaConsegnaColonna = false; // colonna consegna_zone presente su Supabase? (supabase/consegna-domicilio.sql)
let aziendaLogoNuovo = null;    // logo scelto nel pannello e non ancora salvato ('' = togli)
let aziendaReportColonna = false; // v8.5.0: colonna report_email presente su Supabase?
let aziendaTariffaColonna = false; // dic 2026: colonna tariffa_manodopera presente su Supabase?
const AZIENDA_TARIFFA_PREDEFINITA = 40;   // manodopera dei rapportini: euro all'ora IVA esclusa
let aziendaRepDestColonna = false; // dic 2026: colonna report_destinatari (report scelti per e-mail)?
let aziendaRepBozza = [];          // [{ email, report: [...] }] mentre si modifica il pannello

function aziendaEsc(v) {
    return String(v === null || v === undefined ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function aziendaCarica() {
    try {
        const { data, error } = await supabaseClient.from('impostazioni_azienda').select('*').eq('id', 1).maybeSingle();
        if (error) throw error;
        if (data) {
            const d = Object.assign({}, AZIENDA_PREDEFINITA);
            AZIENDA_CAMPI.concat(['logo']).forEach(c => { if (data[c] !== null && data[c] !== undefined) d[c] = data[c]; });
            if (Array.isArray(data.uscita_zone)) d.uscita_zone = data.uscita_zone;
            aziendaUscitaColonna = Object.prototype.hasOwnProperty.call(data, 'uscita_zone');
            if (Array.isArray(data.consegna_zone)) d.consegna_zone = data.consegna_zone;
            aziendaConsegnaColonna = Object.prototype.hasOwnProperty.call(data, 'consegna_zone');
            aziendaReportColonna = Object.prototype.hasOwnProperty.call(data, 'report_email');
            aziendaTariffaColonna = Object.prototype.hasOwnProperty.call(data, 'tariffa_manodopera');
            d.tariffa_manodopera = Number(data.tariffa_manodopera) > 0 ? Number(data.tariffa_manodopera) : AZIENDA_TARIFFA_PREDEFINITA;
            d.report_email = Array.isArray(data.report_email) ? data.report_email : [];
            aziendaRepDestColonna = Object.prototype.hasOwnProperty.call(data, 'report_destinatari');
            d.report_destinatari = aziendaRepNormalizza(data.report_destinatari, d.report_email);
            aziendaDati = d;
        }
        aziendaCaricata = true;
    } catch (err) {
        // Tabella non ancora creata o rete: restano i dati predefiniti
        console.log('Dati aziendali non letti (uso quelli predefiniti):', err && err.message ? err.message : err);
    }
    return aziendaDati;
}

// ---------- Uso nei documenti ----------
function aziendaLogo() {
    return aziendaDati.logo || 'logo.png';
}

// Righe dell'intestazione dei documenti (HTML, gia' "pulito")
function aziendaIntestazioneHtml() {
    const d = aziendaDati;
    const unisci = arr => arr.filter(Boolean).join(' &middot; ');
    const righe = [
        unisci([d.ragione_sociale ? '<strong>' + aziendaEsc(String(d.ragione_sociale).toUpperCase()) + '</strong>' : '', aziendaEsc(d.indirizzo)]),
        unisci([d.telefono ? 'Tel. ' + aziendaEsc(d.telefono) : '', d.telefono_whatsapp ? 'WhatsApp ' + aziendaEsc(d.telefono_whatsapp) : '',
            aziendaEsc(d.email), aziendaEsc(d.sito_web)]),
        unisci([d.partita_iva ? 'P.IVA ' + aziendaEsc(d.partita_iva) : '', d.codice_fiscale ? 'C.F. ' + aziendaEsc(d.codice_fiscale) : '',
            d.codice_univoco ? 'Cod. univoco ' + aziendaEsc(d.codice_univoco) : ''])
    ].filter(Boolean);
    return righe.join('<br>');
}

// ---------- Diritto di uscita per comune ----------
// dic 2026: tariffa della manodopera dei rapportini (euro all'ora IVA esclusa), si cambia solo qui in Dati aziendali
function aziendaTariffaManodopera() {
    return Number(aziendaDati.tariffa_manodopera) > 0 ? Number(aziendaDati.tariffa_manodopera) : AZIENDA_TARIFFA_PREDEFINITA;
}

function aziendaTariffaRender() {
    const box = document.getElementById('az-tariffa');
    if (!box) return;
    if (!aziendaTariffaColonna) {
        box.innerHTML = '<div class="az-avviso">&#9888;&#65039; Per cambiare la tariffa della manodopera esegui su Supabase lo script <strong>supabase/assistenza-easy-completo.sql</strong>, poi riapri questo pannello. Ora vale ' + AZIENDA_TARIFFA_PREDEFINITA + ' &euro; + IVA all&#39;ora.</div>';
        return;
    }
    const t = aziendaTariffaManodopera();
    box.innerHTML = '<label for="az-tariffa-manodopera">Manodopera rapportini: &euro; all&#39;ora <small>(IVA esclusa)</small></label>' +
        '<input type="text" id="az-tariffa-manodopera" inputmode="decimal" autocomplete="off" value="' + String(t).replace('.', ',') + '" oninput="aziendaTariffaNota()">' +
        '<p class="mac-aiuto" id="az-tariffa-nota"></p>';
    aziendaTariffaNota();
}

function aziendaTariffaLeggi() {
    const el = document.getElementById('az-tariffa-manodopera');
    if (!el) return null;
    const n = Number(String(el.value || '').replace(/\s/g, '').replace(',', '.'));
    return isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

function aziendaTariffaNota() {
    const nota = document.getElementById('az-tariffa-nota');
    if (!nota) return;
    const n = aziendaTariffaLeggi();
    nota.innerHTML = n > 0
        ? 'Con l&#39;IVA: <strong>' + (Math.round(n * 122) / 100).toFixed(2).replace('.', ',') + ' &euro;</strong> all&#39;ora. Vale per i rapportini nuovi; quelli gi&agrave; fatti tengono la tariffa di quando sono stati creati.'
        : 'Scrivi un importo maggiore di zero.';
}

function aziendaZoneUscita() {
    const z = Array.isArray(aziendaDati.uscita_zone) && aziendaDati.uscita_zone.length ? aziendaDati.uscita_zone : AZIENDA_USCITA_PREDEFINITA;
    return z.map(x => ({ importo: Number(x.importo) || 0, comuni: (x.comuni || []).map(c => String(c).trim()).filter(Boolean) }));
}

// "Scorz\u00E8" -> "SCORZE", "Marghera-VE" -> "MARGHERA", "Fiesso d'Artico" -> "FIESSO D ARTICO"
function aziendaNormComune(t) {
    return String(t || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[-\s]\(?VE\)?\s*$/, ' ').replace(/[^A-Z0-9]+/g, ' ').trim();
}

// Cerca nel testo (paese o indirizzo del cliente) un comune delle zone. Il paese di solito e' in fondo
// ("VIA TREVISO 5, MIRANO"): vince il comune trovato piu' a destra; a pari fine il nome piu' lungo
// ("QUINTO DI TREVISO" batte "TREVISO", "MIRANO" non diventa "MIRA"). Restituisce { importo, comune } oppure null.
function aziendaUscitaPer(testo) {
    return aziendaCercaZona(testo, aziendaZoneUscita());
}

// Stessa ricerca per qualsiasi elenco di zone [{ importo, comuni }] (uscita dei rapportini, consegna a domicilio)
function aziendaCercaZona(testo, zone) {
    const t = ' ' + aziendaNormComune(testo) + ' ';
    if (!t.trim()) return null;
    let migliore = null;
    zone.forEach((z, zi) => z.comuni.forEach(c => {
        const n = aziendaNormComune(c);
        if (!n) return;
        const pos = t.lastIndexOf(' ' + n + ' ');
        if (pos === -1) return;
        const fine = pos + n.length;
        if (!migliore || fine > migliore.fine || (fine === migliore.fine && n.length > migliore.n.length)) {
            migliore = { n: n, fine: fine, importo: z.importo, comune: c, zona: zi + 1 };
        }
    }));
    // dic 2026: zona = 1, 2... (in EASY l'uscita va come DIR_1, DIR_2...)
    return migliore ? { importo: migliore.importo, comune: migliore.comune, zona: migliore.zona } : null;
}

// ---------- v9.8.0: CONSEGNA A DOMICILIO (ordini clienti) ----------
// Zone proprie (colonna impostazioni_azienda.consegna_zone). Finche' non sono salvate si parte dagli stessi comuni
// del diritto di uscita, SENZA importo (null = tariffa non ancora scritta; 0 = consegna omaggio).
function aziendaZoneConsegna() {
    const salvate = Array.isArray(aziendaDati.consegna_zone) && aziendaDati.consegna_zone.length ? aziendaDati.consegna_zone : null;
    if (!salvate) return aziendaZoneUscita().map(z => ({ importo: null, comuni: z.comuni.slice() }));
    return salvate.map(x => ({
        importo: x.importo === null || x.importo === undefined || x.importo === '' ? null : Number(x.importo),
        comuni: (x.comuni || []).map(c => String(c).trim()).filter(Boolean)
    }));
}

// { importo (null = tariffa non scritta), comune, zona } oppure null se il comune non e' in nessuna zona
function aziendaConsegnaPer(testo) {
    return aziendaCercaZona(testo, aziendaZoneConsegna());
}

// "45,50" -> 45.5; vuoto -> null; testo non valido o negativo -> NaN
function aziendaConsegnaNumero(v) {
    const t = String(v === null || v === undefined ? '' : v).replace(/[\s\u20ac]/g, '');
    if (!t) return null;
    const n = Number(t.replace(',', '.'));
    return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN;
}

function aziendaConsegnaApri() {
    aziendaConsegnaBozza = aziendaZoneConsegna().map(z => ({ importo: z.importo === null ? '' : String(z.importo).replace('.', ','), comuni: z.comuni.slice() }));
    aziendaConsegnaRender();
}

function aziendaConsegnaRender() {
    const box = document.getElementById('az-consegna');
    if (!box) return;
    if (!aziendaConsegnaColonna) {
        box.innerHTML = '<div class="az-avviso">&#9888;&#65039; Per impostare le tariffe esegui una volta su Supabase lo script <strong>supabase/consegna-domicilio.sql</strong>, poi riapri questo pannello.</div>';
        return;
    }
    box.innerHTML = aziendaConsegnaBozza.map((z, i) =>
        '<div class="az-zona">' +
            '<div class="az-zona-testa">' +
                '<label for="az-cons-imp-' + i + '">Zona ' + (i + 1) + ' &middot; consegna &euro; <small>(IVA compresa)</small></label>' +
                '<input type="text" id="az-cons-imp-' + i + '" inputmode="decimal" autocomplete="off" placeholder="importo" value="' + aziendaEsc(z.importo) + '" oninput="aziendaConsegnaCampo(' + i + ', \'importo\', this.value)">' +
                '<button type="button" class="btn-back mac-btn-piccolo" onclick="aziendaConsegnaTogli(' + i + ')">&#10006; Togli zona</button>' +
            '</div>' +
            '<label for="az-cons-com-' + i + '">Comuni <small>(separati da virgola)</small></label>' +
            '<textarea id="az-cons-com-' + i + '" rows="3" oninput="aziendaConsegnaCampo(' + i + ', \'comuni\', this.value)">' + aziendaEsc(z.comuni.join(', ')) + '</textarea>' +
        '</div>').join('') +
        '<button type="button" class="btn-back mac-btn-piccolo" onclick="aziendaConsegnaAggiungi()">&#10133; Aggiungi zona</button>';
}

function aziendaConsegnaCampo(i, campo, valore) {
    if (!aziendaConsegnaBozza || !aziendaConsegnaBozza[i]) return;
    if (campo === 'importo') aziendaConsegnaBozza[i].importo = String(valore);
    else aziendaConsegnaBozza[i].comuni = String(valore).split(',').map(x => x.trim()).filter(Boolean);
}

function aziendaConsegnaAggiungi() {
    aziendaConsegnaBozza.push({ importo: '', comuni: [] });
    aziendaConsegnaRender();
}

function aziendaConsegnaTogli(i) {
    aziendaConsegnaBozza.splice(i, 1);
    aziendaConsegnaRender();
}

// Pannello: zone modificabili
function aziendaUscitaRender() {
    const box = document.getElementById('az-uscita');
    if (!box) return;
    box.innerHTML = aziendaUscitaBozza.map((z, i) =>
        '<div class="az-zona">' +
            '<div class="az-zona-testa">' +
                '<label for="az-zona-imp-' + i + '">Zona ' + (i + 1) + ' &middot; uscita &euro; <small>(IVA compresa)</small></label>' +
                '<input type="text" id="az-zona-imp-' + i + '" inputmode="decimal" value="' + aziendaEsc(String(z.importo).replace('.', ',')) + '" oninput="aziendaUscitaCampo(' + i + ', \'importo\', this.value)">' +
                '<button type="button" class="btn-back mac-btn-piccolo" onclick="aziendaUscitaTogli(' + i + ')">&#10006; Togli zona</button>' +
            '</div>' +
            '<label for="az-zona-com-' + i + '">Comuni <small>(separati da virgola)</small></label>' +
            '<textarea id="az-zona-com-' + i + '" rows="3" oninput="aziendaUscitaCampo(' + i + ', \'comuni\', this.value)">' + aziendaEsc(z.comuni.join(', ')) + '</textarea>' +
        '</div>').join('') +
        '<button type="button" class="btn-back mac-btn-piccolo" onclick="aziendaUscitaAggiungi()">&#10133; Aggiungi zona</button>' +
        (aziendaUscitaColonna ? '' : '<div class="az-avviso">&#9888;&#65039; Per salvare le zone esegui una volta su Supabase lo script <strong>supabase/azienda-uscita.sql</strong>. Intanto il rapportino usa queste zone predefinite.</div>');
}

function aziendaUscitaCampo(i, campo, valore) {
    if (!aziendaUscitaBozza[i]) return;
    if (campo === 'importo') aziendaUscitaBozza[i].importo = Number(String(valore).replace(',', '.')) || 0;
    else aziendaUscitaBozza[i].comuni = String(valore).split(',').map(x => x.trim()).filter(Boolean);
}

function aziendaUscitaAggiungi() {
    aziendaUscitaBozza.push({ importo: 0, comuni: [] });
    aziendaUscitaRender();
}

function aziendaUscitaTogli(i) {
    aziendaUscitaBozza.splice(i, 1);
    aziendaUscitaRender();
}

// ---------- Report incassi macchine per e-mail (v8.5.0) ----------
const AZ_MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

function aziendaIso(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function aziendaDataCorta(d) {
    return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0');
}

// Ultime 12 settimane (lunedi'-domenica), la prima e' quella in corso
function aziendaSettimane() {
    const oggi = new Date();
    const lun = new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate() - ((oggi.getDay() + 6) % 7));
    const out = [];
    for (let i = 0; i < 12; i++) {
        const d = new Date(lun.getFullYear(), lun.getMonth(), lun.getDate() - 7 * i);
        const dom = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 6);
        out.push({ valore: aziendaIso(d), testo: 'dal ' + aziendaDataCorta(d) + ' al ' + aziendaDataCorta(dom) + '/' + dom.getFullYear() + (i === 0 ? ' (in corso)' : '') });
    }
    return out;
}

// Ultimi 12 mesi, il primo e' quello in corso
function aziendaMesi() {
    const oggi = new Date();
    const out = [];
    for (let i = 0; i < 12; i++) {
        const d = new Date(oggi.getFullYear(), oggi.getMonth() - i, 1);
        out.push({ valore: aziendaIso(d), testo: AZ_MESI[d.getMonth()] + ' ' + d.getFullYear() + (i === 0 ? ' (in corso)' : '') });
    }
    return out;
}

// ---------- Report per e-mail: chi riceve cosa (dic 2026) ----------
const AZ_REPORT_TIPI = [
    { tipo: 'SETTIMANA', nome: 'Incassi settimana', quando: 'il luned&igrave; alle 6' },
    { tipo: 'MESE', nome: 'Vendite del mese', quando: 'il primo del mese alle 6' },
    { tipo: 'NON_SALDATI', nome: 'Non saldati', quando: 'il sabato alle 13: macchine consegnate e rapportini, solo con scontrino' }
];

// Lista pulita [{ email, report }]; senza scelte salvate si parte dalle vecchie e-mail (settimana e mese)
function aziendaRepNormalizza(lista, vecchie) {
    const out = [];
    (Array.isArray(lista) ? lista : []).forEach(d => {
        if (!d || !d.email) return;
        const email = String(d.email).trim().toLowerCase();
        const report = AZ_REPORT_TIPI.map(t => t.tipo).filter(t => Array.isArray(d.report) && d.report.includes(t));
        const gia = out.find(x => x.email === email);
        if (gia) report.forEach(t => { if (!gia.report.includes(t)) gia.report.push(t); });
        else out.push({ email, report });
    });
    if (!out.length && Array.isArray(vecchie)) vecchie.forEach(e => out.push({ email: String(e).trim().toLowerCase(), report: ['SETTIMANA', 'MESE'] }));
    return out;
}

// Destinatari SALVATI di un tipo di report
function aziendaRepSalvatiPer(tipo) {
    if (!aziendaRepDestColonna) return tipo === 'NON_SALDATI' ? [] : (aziendaDati.report_email || []);
    return (aziendaDati.report_destinatari || []).filter(d => d.report.includes(tipo)).map(d => d.email);
}

function aziendaReportRender() {
    const box = document.getElementById('az-report');
    if (!box) return;
    if (!aziendaReportColonna) {
        box.innerHTML = '<div class="az-avviso">&#9888;&#65039; Per usare i report per e-mail esegui una volta su Supabase lo script <strong>supabase/report-incassi.sql</strong>, poi riapri questo pannello.</div>';
        return;
    }
    const opz = lista => lista.map(x => '<option value="' + x.valore + '">' + x.testo + '</option>').join('');
    let chi;
    if (!aziendaRepDestColonna) {
        // Supabase non ancora aggiornato: vecchio riquadro (tutti ricevono settimana e mese)
        chi = '<div class="az-avviso">&#9888;&#65039; Per scegliere quali report riceve ogni persona (e per il nuovo report <strong>Consegnati non saldati</strong>) esegui su Supabase lo script <strong>supabase/report-non-saldati.sql</strong>, poi riapri questo pannello.</div>' +
            '<label for="az-report-email">Chi riceve i report <small>(una e-mail per riga)</small></label>' +
            '<textarea id="az-report-email" class="az-minuscolo" rows="3" placeholder="nome@agrimacch.it">' + aziendaEsc((aziendaDati.report_email || []).join('\n')) + '</textarea>';
    } else {
        chi = '<label>Chi riceve i report <small>(per ogni e-mail accendi i report che deve ricevere)</small></label>' +
            '<div id="az-rep-lista"></div>' +
            '<button type="button" class="btn-back mac-btn-piccolo az-rep-aggiungi" data-az-rep="aggiungi">&#10133; Aggiungi e-mail</button>' +
            '<p class="mac-aiuto az-rep-quando">' + AZ_REPORT_TIPI.map(t => '<strong>' + t.nome + '</strong>: ' + t.quando).join(' &middot; ') +
            '. Le modifiche valgono dopo <strong>Salva dati aziendali</strong>. Questi report arrivano solo per e-mail: non vengono salvati.</p>';
    }
    box.innerHTML = chi +
        '<div class="az-report-invia">' +
            '<div class="az-report-riga">' +
                '<select id="az-report-settimana">' + opz(aziendaSettimane()) + '</select>' +
                '<button type="button" class="btn-back mac-btn-piccolo" onclick="aziendaReportChiedi(\'SETTIMANA\')">&#128228; Invia report settimana</button>' +
            '</div>' +
            '<div class="az-report-riga">' +
                '<select id="az-report-mese">' + opz(aziendaMesi()) + '</select>' +
                '<button type="button" class="btn-back mac-btn-piccolo" onclick="aziendaReportChiedi(\'MESE\')">&#128228; Invia report mese</button>' +
            '</div>' +
            (aziendaRepDestColonna
                ? '<div class="az-report-riga">' +
                    '<span class="az-rep-oggi">Consegnati non saldati: situazione di oggi</span>' +
                    '<button type="button" class="btn-back mac-btn-piccolo" onclick="aziendaReportChiedi(\'NON_SALDATI\')">&#128228; Invia non saldati</button>' +
                  '</div>'
                : '') +
            '<p class="mac-aiuto">Invio a mano (per esempio per una settimana passata): la mail arriva entro 5 minuti a chi riceve quel report.</p>' +
        '</div>';
    if (aziendaRepDestColonna) {
        aziendaRepBozza = (aziendaDati.report_destinatari || []).map(d => ({ email: d.email, report: d.report.slice() }));
        if (!aziendaRepBozza.length) aziendaRepBozza.push({ email: '', report: [] });
        aziendaRepRenderLista();
        box.onclick = aziendaRepClick;
        box.oninput = e => {
            const i = e.target.dataset.azRepEmail;
            if (i !== undefined && aziendaRepBozza[i]) aziendaRepBozza[i].email = e.target.value;
        };
    } else {
        box.onclick = null;
        box.oninput = null;
    }
}

function aziendaRepRenderLista() {
    const el = document.getElementById('az-rep-lista');
    if (!el) return;
    el.innerHTML = aziendaRepBozza.map((d, i) =>
        '<div class="az-rep-dest">' +
            '<input type="email" class="az-minuscolo" data-az-rep-email="' + i + '" value="' + aziendaEsc(d.email) + '" placeholder="nome@agrimacch.it" autocomplete="off">' +
            '<div class="az-rep-chips">' + AZ_REPORT_TIPI.map(t =>
                '<button type="button" class="az-rep-chip' + (d.report.includes(t.tipo) ? ' az-rep-on' : '') + '" data-az-rep-tipo="' + t.tipo + '" data-az-rep-i="' + i + '"' +
                    ' aria-pressed="' + (d.report.includes(t.tipo) ? 'true' : 'false') + '">' +
                    (d.report.includes(t.tipo) ? '&#10003; ' : '') + t.nome + '</button>').join('') +
            '</div>' +
            '<button type="button" class="az-rep-togli" data-az-rep-togli="' + i + '" title="Togli questa e-mail">&times;</button>' +
        '</div>').join('');
}

function aziendaRepClick(e) {
    const chip = e.target.closest('[data-az-rep-tipo]');
    if (chip) {
        const d = aziendaRepBozza[Number(chip.dataset.azRepI)];
        if (!d) return;
        const t = chip.dataset.azRepTipo;
        d.report = d.report.includes(t) ? d.report.filter(x => x !== t) : d.report.concat([t]);
        aziendaRepRenderLista();
        return;
    }
    const togli = e.target.closest('[data-az-rep-togli]');
    if (togli) {
        aziendaRepBozza.splice(Number(togli.dataset.azRepTogli), 1);
        if (!aziendaRepBozza.length) aziendaRepBozza.push({ email: '', report: [] });
        aziendaRepRenderLista();
        return;
    }
    if (e.target.closest('[data-az-rep="aggiungi"]')) {
        aziendaRepBozza.push({ email: '', report: AZ_REPORT_TIPI.map(t => t.tipo) });
        aziendaRepRenderLista();
        const ultimo = document.querySelector('[data-az-rep-email="' + (aziendaRepBozza.length - 1) + '"]');
        if (ultimo) ultimo.focus();
    }
}

// Legge chi riceve i report: { lista (tutte le e-mail), sbagliate, dest [{ email, report }] }
function aziendaReportLeggi() {
    const lista = [];
    const sbagliate = [];
    const valida = x => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x);
    if (!aziendaRepDestColonna) {
        const el = document.getElementById('az-report-email');
        const parti = (el ? el.value : '').split(/[\s,;]+/).map(x => x.trim().toLowerCase()).filter(Boolean);
        parti.forEach(x => {
            if (!valida(x)) sbagliate.push(x);
            else if (!lista.includes(x)) lista.push(x);
        });
        return { lista, sbagliate, dest: null };
    }
    const grezzi = [];
    aziendaRepBozza.forEach(d => {
        const email = String(d.email || '').trim().toLowerCase();
        if (!email) return;
        if (!valida(email)) { sbagliate.push(email); return; }
        grezzi.push({ email, report: d.report });
    });
    const dest = aziendaRepNormalizza(grezzi, null);
    dest.forEach(d => lista.push(d.email));
    return { lista, sbagliate, dest };
}

async function aziendaReportChiedi(tipo) {
    if (currentUserRole !== 'admin') return;
    const nomeReport = (AZ_REPORT_TIPI.find(t => t.tipo === tipo) || {}).nome || 'Report';
    const salvati = aziendaRepSalvatiPer(tipo);
    const letti = aziendaReportLeggi();
    const cambiato = aziendaRepDestColonna
        ? JSON.stringify(letti.dest) !== JSON.stringify(aziendaRepNormalizza(aziendaDati.report_destinatari, null))
        : letti.lista.join(',') !== (aziendaDati.report_email || []).join(',');
    if (cambiato) {
        await showCustomAlert('Hai cambiato chi riceve i report: premi prima <strong>Salva dati aziendali</strong>.', 'Report per e-mail', '&#9888;&#65039;');
        return;
    }
    if (!salvati.length) {
        await showCustomAlert('Nessuno riceve il report <strong>' + nomeReport + '</strong>: accendi il suo pulsante accanto a un\'e-mail e premi <strong>Salva dati aziendali</strong>.', 'Report per e-mail', '&#9888;&#65039;');
        return;
    }
    let dal, testo;
    if (tipo === 'NON_SALDATI') {
        dal = aziendaIso(new Date());
        testo = 'Consegnati non saldati (situazione di oggi)';
    } else {
        const sel = document.getElementById(tipo === 'SETTIMANA' ? 'az-report-settimana' : 'az-report-mese');
        dal = sel.value;
        testo = 'Report ' + (tipo === 'SETTIMANA' ? 'della settimana ' : 'di ') + aziendaEsc(sel.options[sel.selectedIndex].text.replace(' (in corso)', ''));
    }
    try {
        const { error } = await supabaseClient.from('report_richieste').insert({
            tipo, dal, richiesto_da: (currentUser && currentUser.email) || null
        });
        if (error) throw error;
        await showCustomAlert(testo + ' richiesto.<br>Entro 5 minuti arriva a: ' + salvati.map(aziendaEsc).join(', '), 'Report per e-mail', '&#9989;');
    } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        await showCustomAlert('Richiesta non salvata:<br>' + aziendaEsc(msg) +
            (/report_richieste|relation|schema cache/i.test(msg) ? '<br><br>Esegui prima su Supabase lo script <strong>supabase/report-incassi.sql</strong>.' : '') +
            (/check constraint|tipo_check/i.test(msg) ? '<br><br>Esegui prima su Supabase lo script <strong>supabase/report-non-saldati.sql</strong>.' : ''),
            'Errore', '&#10060;');
    }
}

// ---------- Pannello (solo admin) ----------
async function openDatiAzienda() {
    aziendaLogoNuovo = null;
    await aziendaCarica();
    AZIENDA_CAMPI.forEach(c => {
        const el = document.getElementById('az-' + c);
        if (el) el.value = aziendaDati[c] || '';
    });
    document.getElementById('az-logo-file').value = '';
    aziendaUscitaBozza = aziendaZoneUscita().map(z => ({ importo: z.importo, comuni: z.comuni.slice() }));
    aziendaUscitaRender();
    aziendaConsegnaApri();
    aziendaTariffaRender();
    aziendaReportRender();
    aziendaMostraLogo();
    aziendaAnteprima();
    const avviso = document.getElementById('az-avviso');
    if (avviso) avviso.classList.toggle('hidden', aziendaCaricata);
}

function aziendaLogoCorrente() {
    return aziendaLogoNuovo !== null ? aziendaLogoNuovo : aziendaDati.logo;
}

function aziendaMostraLogo() {
    const logo = aziendaLogoCorrente();
    const img = document.getElementById('az-logo-img');
    img.src = logo || 'logo.png';
    document.getElementById('az-logo-nota').innerHTML = logo ? 'Logo caricato' : 'Nessun logo caricato: si usa il logo dell&#39;app';
    document.getElementById('az-logo-togli').classList.toggle('hidden', !logo);
}

// Anteprima dell'intestazione come uscira' su ordini e report
function aziendaAnteprima() {
    const prova = Object.assign({}, aziendaDati);
    AZIENDA_CAMPI.forEach(c => { const el = document.getElementById('az-' + c); if (el) prova[c] = el.value.trim(); });
    prova.logo = aziendaLogoCorrente();
    const salvati = aziendaDati;
    aziendaDati = prova;
    const html = '<div class="az-anteprima-foglio"><img src="' + aziendaLogo() + '" alt="">' +
        '<div class="az-anteprima-testo">' + (aziendaIntestazioneHtml() || '<em>nessun dato</em>') + '</div></div>';
    aziendaDati = salvati;
    document.getElementById('az-anteprima').innerHTML = html;
}

// Il logo scelto viene rimpicciolito (max 700 px) e salvato come PNG
function aziendaLeggiLogo(file) {
    return new Promise((resolve, reject) => {
        if (!file) { resolve(null); return; }
        if (!/^image\//.test(file.type)) { reject(new Error('Scegli un&#39;immagine (PNG consigliato)')); return; }
        const lettore = new FileReader();
        lettore.onerror = () => reject(new Error('Immagine non leggibile'));
        lettore.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error('Immagine non leggibile'));
            img.onload = () => {
                const scala = Math.min(1, AZIENDA_LOGO_MAX / Math.max(img.width, img.height));
                const c = document.createElement('canvas');
                c.width = Math.max(1, Math.round(img.width * scala));
                c.height = Math.max(1, Math.round(img.height * scala));
                c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                resolve(c.toDataURL('image/png'));
            };
            img.src = lettore.result;
        };
        lettore.readAsDataURL(file);
    });
}

async function aziendaSalva() {
    if (currentUserRole !== 'admin') return;
    const dati = {};
    AZIENDA_CAMPI.forEach(c => {
        const v = (document.getElementById('az-' + c).value || '').trim();
        dati[c] = v || null;
    });
    if (dati.email) dati.email = dati.email.toLowerCase();
    if (!dati.ragione_sociale) {
        await showCustomAlert('Scrivi almeno la ragione sociale.', 'Dati aziendali', '&#9888;&#65039;');
        return;
    }
    if (aziendaLogoNuovo !== null) dati.logo = aziendaLogoNuovo || null;
    if (aziendaUscitaColonna && aziendaUscitaBozza) {
        const zone = aziendaUscitaBozza
            .map(z => ({ importo: Math.round((Number(z.importo) || 0) * 100) / 100, comuni: z.comuni.map(c => c.toUpperCase()) }))
            .filter(z => z.comuni.length);
        if (zone.some(z => !(z.importo > 0))) {
            await showCustomAlert('Ogni zona deve avere un importo di uscita maggiore di zero.', 'Diritto di uscita', '&#9888;&#65039;');
            return;
        }
        dati.uscita_zone = zone;
    }
    if (aziendaConsegnaColonna && aziendaConsegnaBozza) {
        const zc = aziendaConsegnaBozza
            .map(z => ({ importo: aziendaConsegnaNumero(z.importo), comuni: z.comuni.map(c => c.toUpperCase()) }))
            .filter(z => z.comuni.length);
        if (zc.some(z => z.importo !== null && isNaN(z.importo))) {
            await showCustomAlert('Un importo della consegna non &egrave; scritto bene: usa solo numeri (es. 45 oppure 45,50). Vuoto = tariffa non ancora decisa.', 'Consegna a domicilio', '&#9888;&#65039;');
            return;
        }
        dati.consegna_zone = zc;
    }
    if (aziendaTariffaColonna && document.getElementById('az-tariffa-manodopera')) {
        const t = aziendaTariffaLeggi();
        if (!(t > 0)) {
            await showCustomAlert('Scrivi la tariffa della manodopera (euro all&#39;ora, IVA esclusa).', 'Manodopera rapportini', '&#9888;&#65039;');
            return;
        }
        dati.tariffa_manodopera = t;
    }
    if (aziendaReportColonna) {
        const rep = aziendaReportLeggi();
        if (rep.sbagliate.length) {
            await showCustomAlert('Queste e-mail dei report non sono scritte bene:<br><strong>' + rep.sbagliate.map(aziendaEsc).join('<br>') + '</strong>', 'Report per e-mail', '&#9888;&#65039;');
            return;
        }
        dati.report_email = rep.lista;
        if (aziendaRepDestColonna) dati.report_destinatari = rep.dest;
    }
    dati.id = 1;
    dati.updated_at = new Date().toISOString();
    dati.updated_by = (currentUser && currentUser.email) || null;
    const btn = document.getElementById('az-salva');
    btn.disabled = true;
    try {
        const { error } = await supabaseClient.from('impostazioni_azienda').upsert(dati, { onConflict: 'id' });
        if (error) throw error;
        aziendaLogoNuovo = null;
        await aziendaCarica();
        aziendaUscitaBozza = aziendaZoneUscita().map(z => ({ importo: z.importo, comuni: z.comuni.slice() }));
        aziendaUscitaRender();
        aziendaConsegnaApri();
        aziendaTariffaRender();
        aziendaReportRender();
        aziendaMostraLogo();
        aziendaAnteprima();
        document.getElementById('az-avviso').classList.add('hidden');
        await showCustomAlert('Dati aziendali salvati. Da ora compaiono su ordini e report di tutti gli utenti.', 'Dati aziendali', '&#9989;');
    } catch (err) {
        console.error('Errore salvataggio dati aziendali:', err);
        const msg = err && err.message ? err.message : String(err);
        await showCustomAlert('Errore durante il salvataggio:<br>' + aziendaEsc(msg) +
            (/impostazioni_azienda|relation|schema cache/i.test(msg) ? '<br><br>Esegui prima su Supabase lo script <strong>supabase/dati-azienda-setup.sql</strong>.' : ''),
            'Errore', '&#10060;');
    } finally {
        btn.disabled = false;
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('az-form');
    if (!form) return;
    form.addEventListener('submit', (e) => { e.preventDefault(); aziendaSalva(); });
    form.addEventListener('input', aziendaAnteprima);
    document.getElementById('az-logo-file').addEventListener('change', async (e) => {
        try {
            const logo = await aziendaLeggiLogo(e.target.files[0]);
            if (logo) { aziendaLogoNuovo = logo; aziendaMostraLogo(); aziendaAnteprima(); }
        } catch (err) {
            e.target.value = '';
            showCustomAlert(err.message, 'Logo', '&#9888;&#65039;');
        }
    });
    document.getElementById('az-logo-togli').addEventListener('click', () => {
        aziendaLogoNuovo = '';
        document.getElementById('az-logo-file').value = '';
        aziendaMostraLogo();
        aziendaAnteprima();
    });
});

window.openDatiAzienda = openDatiAzienda;
window.aziendaCarica = aziendaCarica;
window.aziendaUscitaPer = aziendaUscitaPer;
window.aziendaConsegnaPer = aziendaConsegnaPer;
window.aziendaZoneConsegna = aziendaZoneConsegna;
window.aziendaReportChiedi = aziendaReportChiedi;
window.aziendaTariffaNota = aziendaTariffaNota;
