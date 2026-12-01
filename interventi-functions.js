// ========================================
// TECNICI - INTERVENTI ESTERNI (v5.1.0)
// ----------------------------------------
// Planning settimanale dei tecnici (lunedi' - sabato), dal 2 novembre 2026.
// Per ogni tecnico e ogni giorno: 4 righe la mattina (M) e 4 il pomeriggio (P)
// con ORA, TIPO (INT/SOP/MONT/TEL), ESITO (?/NR/OK/NO) e CLIENTE.
// Le righe si possono colorare (rosso = assente, giallo, verde, blu):
//   - una riga: dalla finestra di modifica
//   - piu' righe: "Pennello" (scegli il colore e tocca le righe)
//   - mezza giornata / giornata intera: tocca il giorno
// Tabelle Supabase: tecnici, interventi_settimana_tecnici, interventi
// (script supabase/interventi-esterni-setup.sql).
// Modificano admin e operatori; il ruolo "tecnico" vede soltanto.
// Telegram: NIENTE parte da solo. Le modifiche si accumulano e con il pulsante "Invia a Telegram"
// parte UN riepilogo (stato finale delle righe, da oggi in avanti) nel gruppo "Interventi esterni"
// (Edge Function notifica-interventi, bot @interventiesterni_bot).
// Fine anno: "Archivia anno" (solo admin) scarica l'Excel dell'anno e svuota il server.
// Collegamento con le RICHIESTE INTERVENTI ROBOT (v6.3.0): scrivendo il cliente compaiono le
// richieste aperte; scegliendone una la casella si aggancia (colonna richiesta_id) e l'esito
// passa da solo alla richiesta (trigger su Supabase). Telefono e paese del cliente sono link
// (chiamata / Google Maps) per tutti, tecnici compresi.
// ========================================

const INT_INIZIO = '2026-11-02';    // prima settimana gestita dall'app
const INT_GIORNI = ['LUN', 'MAR', 'MER', 'GIO', 'VEN', 'SAB'];
const INT_GIORNI_LUNGHI = ['LUNED&Igrave;', 'MARTED&Igrave;', 'MERCOLED&Igrave;', 'GIOVED&Igrave;', 'VENERD&Igrave;', 'SABATO'];
const INT_MESI = ['GENNAIO', 'FEBBRAIO', 'MARZO', 'APRILE', 'MAGGIO', 'GIUGNO',
    'LUGLIO', 'AGOSTO', 'SETTEMBRE', 'OTTOBRE', 'NOVEMBRE', 'DICEMBRE'];
const INT_TIPI = ['INT', 'SOP', 'MONT', 'TEL'];   // TEL = telefonare al cliente (v7.1.0)
const INT_ESITI = ['?', 'NR', 'OK', 'NO'];
const INT_COLORI = {
    ROSSO: 'Rosso',
    GIALLO: 'Giallo',
    VERDE: 'Verde',
    BLU: 'Blu'
};
const INT_TURNI = { M: 'Mattina', P: 'Pomeriggio' };

let intAnno = null;              // anno mostrato nell'elenco settimane
let intSettimana = null;         // lunedi' della settimana aperta (YYYY-MM-DD) o null = elenco
let intTecnici = [];             // tutti i tecnici
let intExtra = [];               // id dei tecnici aggiunti alla settimana aperta
let intDati = {};                // interventi della settimana: chiave "tecnico|data|turno|pos"
let intGiornoMobile = 0;         // giorno mostrato da telefono (0 = lunedi')
let intPennello = null;          // null = spento, 'ROSSO'... = colore, 'GOMMA' = toglie il colore
let intModifica = null;          // casella aperta nella finestra di modifica
let intColoraCtx = null;         // { tid, data } della finestra "Colora"
let intColoraParte = 'G';        // M / P / G (giornata)
let intCanale = null;
let intRicaricaTimer = null;
let intPrimaApertura = true;

// Collegamento con le Richieste interventi robot (v6.3.0)
let intRichiesteAttive = null;   // null = non ancora controllato; false = script SQL non eseguito
let intRichiesteMappa = {};      // id -> richiesta agganciata a una riga della settimana
let intCandidati = [];           // richieste aperte per i suggerimenti
let intCandidatiAt = 0;
let intRichiestaScelta = null;   // richiesta agganciata nella finestra di modifica

// ---------- Utilita' ----------
function intEsc(valore) {
    if (valore === null || valore === undefined) return '';
    return String(valore)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function intPad(n) {
    return String(n).padStart(2, '0');
}

function intIso(d) {
    return d.getFullYear() + '-' + intPad(d.getMonth() + 1) + '-' + intPad(d.getDate());
}

// Mezzogiorno: evita sorprese col cambio dell'ora legale
function intDaIso(iso) {
    const p = String(iso).split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2], 12, 0, 0);
}

function intPiuGiorni(iso, n) {
    const d = intDaIso(iso);
    d.setDate(d.getDate() + n);
    return intIso(d);
}

function intLunediDi(iso) {
    const d = intDaIso(iso);
    const giorno = (d.getDay() + 6) % 7;   // 0 = lunedi' ... 6 = domenica
    d.setDate(d.getDate() - giorno);
    return intIso(d);
}

function intOggi() {
    return intIso(new Date());
}

function intEtichettaSettimana(lunedi) {
    const a = intDaIso(lunedi);
    const b = intDaIso(intPiuGiorni(lunedi, 5));
    if (a.getMonth() === b.getMonth()) {
        return 'DAL ' + a.getDate() + ' AL ' + b.getDate() + ' ' + INT_MESI[b.getMonth()];
    }
    return 'DAL ' + a.getDate() + ' ' + INT_MESI[a.getMonth()] + ' AL ' + b.getDate() + ' ' + INT_MESI[b.getMonth()];
}

// Settimane di un anno: quelle il cui lunedi' cade nell'anno (dal 2 novembre 2026 in poi)
function intSettimaneAnno(anno) {
    const elenco = [];
    let lun = intLunediDi(anno + '-01-01');
    if (intDaIso(lun).getFullYear() < anno) lun = intPiuGiorni(lun, 7);
    while (intDaIso(lun).getFullYear() === anno) {
        if (lun >= INT_INIZIO) elenco.push(lun);
        lun = intPiuGiorni(lun, 7);
    }
    return elenco;
}

function intPuoModificare() {
    return currentUserRole === 'admin' || currentUserRole === 'operatore';
}

function intChiave(tid, data, turno, pos) {
    return tid + '|' + data + '|' + turno + '|' + pos;
}

function intHaContenuto(r) {
    return !!(r && (r.ora || r.tipo || r.esito || r.cliente));
}

function intErrore(err, azione) {
    console.error('Interventi esterni - ' + azione + ':', err);
    const msg = String((err && err.message) || err || '');
    let testo = 'Errore durante: ' + intEsc(azione) + '<br><small>' + intEsc(msg) + '</small>';
    if (/relation .* does not exist|could not find the table|schema cache/i.test(msg)) {
        testo = 'Le tabelle degli interventi non esistono ancora su Supabase.<br><br>' +
            'Esegui lo script <strong>supabase/interventi-esterni-setup.sql</strong> ' +
            '(Supabase &gt; SQL Editor &gt; New query &gt; incolla &gt; Run).';
    } else if (/row-level security|permission denied/i.test(msg)) {
        testo = 'Non hai i permessi per modificare gli interventi.';
    }
    showCustomAlert(testo, 'Interventi esterni', '&#10060;');
}

// Supabase restituisce al massimo 1000 righe per volta: leggo a pagine
async function intLeggiTutti(creaQuery) {
    const PAGINA = 1000;
    let tutte = [];
    for (let da = 0; ; da += PAGINA) {
        const { data, error } = await creaQuery().range(da, da + PAGINA - 1);
        if (error) return { data: null, error: error };
        tutte = tutte.concat(data || []);
        if (!data || data.length < PAGINA) break;
    }
    return { data: tutte, error: null };
}

// ========================================
// APERTURA SEZIONE
// ========================================
async function openInterventiEsterni() {
    // Pulsanti in alto verso Organizzazione / Richieste robot (funzione in richieste-robot-functions.js)
    if (typeof rrMostraCollegamenti === 'function') rrMostraCollegamenti();
    intAvviaTempoReale();
    const salvata = sessionStorage.getItem('interventiSettimana');
    // Settimana gia' aperta sullo schermo (es. tornando da WhatsApp l'app ricarica la sezione):
    // aggiorno solo i dati, senza tornare al lunedi' e senza scorrere in cima
    const vista = document.getElementById('int-vista-settimana');
    intCaricaPromemoria();
    if (salvata && salvata === intSettimana && vista && !vista.classList.contains('hidden')) {
        await intCaricaSettimana();
        return;
    }
    intPennello = null;
    if (salvata && salvata >= INT_INIZIO) {
        await intApriSettimana(salvata, true);
    } else {
        await intMostraElenco();
    }
}

// ========================================
// ELENCO SETTIMANE
// ========================================
async function intMostraElenco() {
    intSettimana = null;
    sessionStorage.removeItem('interventiSettimana');
    document.getElementById('int-vista-elenco').classList.remove('hidden');
    document.getElementById('int-vista-settimana').classList.add('hidden');

    const lunOggi = intLunediDi(intOggi());
    const annoMin = intDaIso(INT_INIZIO).getFullYear();
    const annoOggi = Math.max(intDaIso(lunOggi).getFullYear(), annoMin);
    if (!intAnno) intAnno = annoOggi;

    // Anni selezionabili: dal 2026 all'anno prossimo
    const sel = document.getElementById('int-anno');
    let opzioni = '';
    for (let a = annoMin; a <= annoOggi + 1; a++) {
        opzioni += '<option value="' + a + '"' + (a === intAnno ? ' selected' : '') + '>' + a + '</option>';
    }
    sel.innerHTML = opzioni;

    const btnArchivia = document.getElementById('int-btn-archivia');
    if (btnArchivia) btnArchivia.classList.toggle('hidden', currentUserRole !== 'admin');

    await intCaricaElenco();
}

async function intCaricaElenco() {
    const box = document.getElementById('int-elenco-settimane');
    const settimane = intSettimaneAnno(intAnno);
    if (settimane.length === 0) {
        box.innerHTML = '<div class="card int-vuoto">Nessuna settimana per il ' + intAnno + '.</div>';
        return;
    }

    // Conteggio interventi e assenze per settimana (+ i miei, se l'utente e' un tecnico)
    const conteggi = {};
    const assenze = {};
    const miei = {};
    if (!intTecnici.length) {
        const resTec = await supabaseClient.from('tecnici').select('*').order('ordine').order('nome');
        if (!resTec.error) intTecnici = resTec.data || [];
    }
    const mioId = intMioTecnicoId();
    const { data, error } = await intLeggiTutti(() => supabaseClient
        .from('interventi')
        .select('tecnico_id, data, ora, tipo, esito, cliente, colore')
        .gte('data', settimane[0])
        .lte('data', intPiuGiorni(settimane[settimane.length - 1], 5))
        .order('id'));
    if (error) {
        intErrore(error, 'lettura elenco settimane');
    } else {
        (data || []).forEach(r => {
            const lun = intLunediDi(r.data);
            if (intHaContenuto(r) && r.esito !== 'NO') conteggi[lun] = (conteggi[lun] || 0) + 1;
            if (r.colore === 'ROSSO') assenze[lun] = true;
            if (intEMio(r, mioId)) miei[lun] = (miei[lun] || 0) + 1;
        });
    }

    const lunOggi = intLunediDi(intOggi());
    let html = '';
    let meseCorrente = -1;
    settimane.forEach(lun => {
        const mese = intDaIso(lun).getMonth();
        if (mese !== meseCorrente) {
            if (meseCorrente !== -1) html += '</div></div>';
            meseCorrente = mese;
            html += '<div class="int-mese"><h3 class="int-mese-titolo">' + INT_MESI[mese] + ' ' + intAnno + '</h3><div class="int-mese-griglia">';
        }
        const classi = ['int-settimana-btn'];
        let etichetta = '';
        if (lun === lunOggi) { classi.push('corrente'); etichetta = '<span class="int-tag int-tag-ora">QUESTA SETTIMANA</span>'; }
        else if (lun === intPiuGiorni(lunOggi, 7)) { etichetta = '<span class="int-tag">PROSSIMA</span>'; }
        else if (lun < lunOggi) classi.push('passata');
        const n = conteggi[lun] || 0;
        html += '<button type="button" class="' + classi.join(' ') + '" id="int-sett-' + lun + '" onclick="intApriSettimana(\'' + lun + '\')">' +
            '<span class="int-sett-titolo">' + intEtichettaSettimana(lun) + '</span>' +
            '<span class="int-sett-info">' + etichetta +
            (n ? '<span class="int-sett-conta">' + n + ' interv.</span>' : '') +
            (miei[lun] ? '<span class="int-tag int-tag-miei">&#11088; ' + miei[lun] + ' TUOI</span>' : '') +
            (assenze[lun] ? '<span class="int-sett-assenza" title="Ci sono righe rosse (assenze)"></span>' : '') +
            '</span></button>';
    });
    html += '</div></div>';
    box.innerHTML = html;
    intAggiornaDaInviare();

    // Alla prima apertura porta in vista la settimana corrente (o la prossima)
    if (intPrimaApertura) {
        intPrimaApertura = false;
        const el = document.getElementById('int-sett-' + lunOggi) || document.getElementById('int-sett-' + intPiuGiorni(lunOggi, 7));
        if (el) setTimeout(() => el.scrollIntoView({ block: 'center', behavior: 'smooth' }), 150);
    }
}

function intCambiaAnno(valore) {
    intAnno = parseInt(valore, 10);
    intCaricaElenco();
}

// ========================================
// SETTIMANA
// ========================================
async function intApriSettimana(lunedi, ripristino) {
    intSettimana = intLunediDi(lunedi);
    sessionStorage.setItem('interventiSettimana', intSettimana);
    intAnno = intDaIso(intSettimana).getFullYear();

    // Da telefono: giorno ricordato per questa settimana (se c'e'), altrimenti oggi
    // (se e' in questa settimana), altrimenti lunedi'
    const ricordato = intGiornoRicordato(intSettimana);
    const diff = Math.round((intDaIso(intOggi()) - intDaIso(intSettimana)) / 86400000);
    intGiornoMobile = ricordato !== null ? ricordato : ((diff >= 0 && diff <= 5) ? diff : 0);
    intRicordaGiorno();
    if (!ripristino) intPennello = null;

    document.getElementById('int-vista-elenco').classList.add('hidden');
    document.getElementById('int-vista-settimana').classList.remove('hidden');
    document.getElementById('int-titolo-settimana').innerHTML = intEtichettaSettimana(intSettimana) + ' ' + intAnno;

    const prec = document.getElementById('int-sett-prec');
    if (prec) prec.disabled = intPiuGiorni(intSettimana, -7) < INT_INIZIO;

    document.getElementById('int-strumenti').classList.toggle('hidden', !intPuoModificare());
    document.getElementById('int-griglia').innerHTML = '<div class="card int-vuoto">Caricamento...</div>';
    document.getElementById('int-mobile').innerHTML = '';
    intAggiornaPennello();
    await intCaricaSettimana();
    window.scrollTo({ top: 0 });
}

function intSpostaSettimana(passo) {
    const nuova = intPiuGiorni(intSettimana, 7 * passo);
    if (nuova < INT_INIZIO) return;
    intApriSettimana(nuova);
}

function intVaiOggi() {
    const lun = intLunediDi(intOggi());
    intApriSettimana(lun < INT_INIZIO ? INT_INIZIO : lun);
}

async function intCaricaSettimana() {
    if (!intSettimana) return;
    const lun = intSettimana;
    const sab = intPiuGiorni(lun, 5);

    const [resTec, resInt, resExtra] = await Promise.all([
        supabaseClient.from('tecnici').select('*').order('ordine').order('nome'),
        supabaseClient.from('interventi').select('*').gte('data', lun).lte('data', sab),
        supabaseClient.from('interventi_settimana_tecnici').select('*').eq('settimana', lun)
    ]);
    const errore = resTec.error || resInt.error || resExtra.error;
    if (errore) {
        document.getElementById('int-griglia').innerHTML = '';
        intErrore(errore, 'lettura settimana');
        return;
    }
    if (intSettimana !== lun) return;   // nel frattempo e' stata aperta un'altra settimana

    intTecnici = resTec.data || [];
    intExtra = (resExtra.data || []).map(r => r.tecnico_id);
    intDati = {};
    (resInt.data || []).forEach(r => {
        intDati[intChiave(r.tecnico_id, r.data, r.turno, r.posizione)] = r;
    });
    await intCaricaRichiesteAgganciate(resInt.data || []);
    await intFurCarica(lun, sab);
    if (intSettimana !== lun) return;
    intRender();
    intAggiornaDaInviare();
    intCaricaMeteo();
}

// Tecnici della settimana: fissi attivi + aggiunti a questa settimana + chi ha gia' righe
function intTecniciSettimana() {
    const conDati = new Set(Object.values(intDati).map(r => r.tecnico_id));
    return intTecnici.filter(t =>
        (t.fisso && t.attivo) || intExtra.includes(t.id) || conDati.has(t.id));
}

function intDateSettimana() {
    return INT_GIORNI.map((g, i) => intPiuGiorni(intSettimana, i));
}

// ---------- "I miei interventi" (utente collegato a un tecnico) ----------
// Il collegamento si fa nella finestra Tecnici ("Utente dell'app").
function intMioTecnicoId() {
    const email = String(loggedInUserEmail || '').toLowerCase();
    if (!email) return null;
    const t = intTecnici.find(x => x.email && String(x.email).toLowerCase() === email);
    return t ? t.id : null;
}

// Intervento "vivo" in carico al tecnico: riga compilata e non annullata (esito NO)
function intEMio(r, mioId) {
    return !!(mioId && r && r.tecnico_id === mioId && intHaContenuto(r) && r.esito !== 'NO');
}

function intMieiNelGiorno(data, mioId) {
    let n = 0;
    ['M', 'P'].forEach(turno => {
        for (let pos = 1; pos <= 4; pos++) {
            if (intEMio(intDati[intChiave(mioId, data, turno, pos)], mioId)) n++;
        }
    });
    return n;
}

// Il mio tecnico per primo
function intOrdinaMioPrimo(tecnici) {
    const mio = intMioTecnicoId();
    if (!mio) return tecnici;
    return tecnici.slice().sort((a, b) => (b.id === mio) - (a.id === mio));
}

// ---------- Disegno ----------
function intRender() {
    const tecnici = intTecniciSettimana();
    const griglia = document.getElementById('int-griglia');
    const mobile = document.getElementById('int-mobile');
    if (tecnici.length === 0) {
        const msg = '<div class="card int-vuoto">Nessun tecnico in questa settimana.' +
            (intPuoModificare() ? ' Usa il pulsante <strong>Tecnici</strong> per aggiungerne.' : '') + '</div>';
        griglia.innerHTML = msg;
        mobile.innerHTML = msg;
        return;
    }
    const ordinati = intOrdinaMioPrimo(tecnici);
    griglia.innerHTML = ordinati.map(t => intRenderTabellaTecnico(t)).join('');
    mobile.innerHTML = intRenderMobile(ordinati);
}

function intCelleRiga(r) {
    const esito = r && r.esito ? r.esito : '';
    return '<td class="int-c-ora">' + intEsc(r && r.ora) + '</td>' +
        '<td class="int-c-tipo">' + intEsc(r && r.tipo) + '</td>' +
        '<td class="int-c-esito"><span class="int-esito ' + intClasseEsito(esito) + '">' + intEsc(esito) + '</span></td>' +
        '<td class="int-c-cliente">' + intClienteHtml(r) + (r ? ' ' + intMeteoBadge(r) : '') + '</td>';
}

function intClasseEsito(esito) {
    if (esito === 'OK') return 'esito-ok';
    if (esito === 'NR') return 'esito-nr';
    if (esito === 'NO') return 'esito-no';
    if (esito === '?') return 'esito-dubbio';
    return '';
}

// Giorno di chiusura (festivo o santo patrono, elenco in richieste-robot-functions.js): righe rosse di default.
// Solo aspetto: non viene salvato nulla; una riga colorata a mano tiene il suo colore.
function intFesta(data) {
    return typeof rrNomeFestivo === 'function' ? rrNomeFestivo(data) : null;
}

function intClassiRiga(r, turno, pos, data) {
    const classi = ['int-riga'];
    if (r && r.colore) classi.push('col-' + r.colore);
    else if (data && intFesta(data)) classi.push('col-ROSSO', 'festa');
    if (turno === 'P' && pos === 1) classi.push('inizio-pom');
    if (r && r.esito === 'NO') classi.push('annullato');
    if (r && r.tipo === 'TEL') classi.push('tel');
    if (intPuoModificare() || intHaContenuto(r)) classi.push('cliccabile');
    return classi.join(' ');
}

function intRenderTabellaTecnico(t) {
    const oggi = intOggi();
    const modificabile = intPuoModificare();
    const mioId = intMioTecnicoId();
    const eMio = mioId === t.id;
    let righe = '';
    intDateSettimana().forEach((data, gi) => {
        ['M', 'P'].forEach(turno => {
            for (let pos = 1; pos <= 4; pos++) {
                const r = intDati[intChiave(t.id, data, turno, pos)];
                righe += '<tr class="' + intClassiRiga(r, turno, pos, data) + (intEMio(r, mioId) ? ' mia' : '') + '"' +
                    ((modificabile || intHaContenuto(r)) ? ' onclick="intClickRiga(' + t.id + ',\'' + data + '\',\'' + turno + '\',' + pos + ')"' : '') + '>';
                if (turno === 'M' && pos === 1) {
                    righe += '<td rowspan="8" class="int-c-giorno' + (data === oggi ? ' oggi' : '') + '"' +
                        (modificabile ? ' onclick="event.stopPropagation(); intApriColora(' + t.id + ',\'' + data + '\')" title="Colora mattina / pomeriggio / giornata"' : '') + '>' +
                        '<span class="int-giorno-nome">' + INT_GIORNI[gi] + '</span>' +
                        '<span class="int-giorno-num">' + intDaIso(data).getDate() + '</span>' +
                        (intFesta(data) ? '<span class="int-giorno-festa" title="' + intEsc(intFesta(data)) + '">FESTA</span>' : '') +
                        (eMio && intMieiNelGiorno(data, mioId) ? '<span class="int-mio-pallino">' + intMieiNelGiorno(data, mioId) + '</span>' : '') +
                        (intPioggiaNelGiorno(data, t.id) ? '<span class="int-giorno-pioggia" title="Pioggia prevista">&#127783;&#65039;</span>' : '') +
                        intFurHtmlGiorno(t.id, data) +
                        (modificabile ? '<span class="int-giorno-colora">&#127912;</span>' : '') +
                        '</td>';
                }
                righe += intCelleRiga(r) + '</tr>';
            }
        });
    });

    return '<div class="int-tecnico-blocco' + (eMio ? ' mio' : '') + '">' +
        '<div class="int-tecnico-nome">' + (eMio ? '&#11088; I TUOI INTERVENTI &middot; ' : '') + intEsc(t.nome) +
        (t.attivo ? '' : ' <small>(non attivo)</small>') + '</div>' +
        '<table class="int-tabella">' +
        '<colgroup><col class="int-col-giorno"><col class="int-col-ora"><col class="int-col-tipo"><col class="int-col-esito"><col></colgroup>' +
        '<thead><tr><th>GIORNO</th><th>ORA</th><th>TIPO</th><th>ESITO</th><th>CLIENTE</th></tr></thead>' +
        '<tbody>' + righe + '</tbody></table></div>';
}

function intRenderMobile(tecnici) {
    const date = intDateSettimana();
    const oggi = intOggi();
    const modificabile = intPuoModificare();
    const mioId = intMioTecnicoId();

    let html = '<div class="int-giorni-tab">';
    date.forEach((data, gi) => {
        const miei = mioId ? intMieiNelGiorno(data, mioId) : 0;
        html += '<button type="button" class="int-giorno-tab' + (gi === intGiornoMobile ? ' attivo' : '') + (data === oggi ? ' oggi' : '') +
            (miei ? ' con-miei' : '') + '" onclick="intScegliGiorno(' + gi + ')">' +
            (intPioggiaNelGiorno(data) ? '<span class="int-tab-pioggia" title="Pioggia prevista su qualche intervento">&#127783;&#65039;</span>' : '') +
            '<span>' + INT_GIORNI[gi] + '</span><strong>' + intDaIso(data).getDate() + '</strong>' +
            (intFesta(data) ? '<span class="int-tab-festa" title="' + intEsc(intFesta(data)) + '"></span>' : '') +
            (miei ? '<span class="int-mio-pallino" title="I tuoi interventi">' + miei + '</span>' : '') + '</button>';
    });
    html += '</div>';
    if (mioId) {
        const totale = date.reduce((n, d) => n + intMieiNelGiorno(d, mioId), 0);
        html += '<div class="int-miei-riepilogo">' + (totale
            ? '&#11088; Questa settimana hai <strong>' + totale + (totale === 1 ? ' intervento' : ' interventi') + '</strong> (numeri sui giorni)'
            : 'Questa settimana non hai interventi in carico') + '</div>';
    }

    const data = date[intGiornoMobile];
    const d = intDaIso(data);
    html += '<div class="int-giorno-titolo">' + INT_GIORNI_LUNGHI[intGiornoMobile] + ' ' + d.getDate() + ' ' + INT_MESI[d.getMonth()] +
        (intFesta(data) ? ' <span class="int-festa-tag">&#127881; ' + intEsc(intFesta(data)) + '</span>' : '') + '</div>';

    tecnici.forEach(t => {
        const eMio = mioId === t.id;
        html += '<div class="int-m-tecnico' + (eMio ? ' mio' : '') + '">' +
            '<div class="int-m-tecnico-nome"><span>' + (eMio ? '&#11088; ' : '') + intEsc(t.nome) + '</span>' +
            (modificabile ? '<button type="button" class="int-m-colora" onclick="intApriColora(' + t.id + ',\'' + data + '\')">&#127912; Colora</button>' : '') +
            '</div>';
        ['M', 'P'].forEach(turno => {
            html += '<div class="int-m-turno"><span>' + INT_TURNI[turno] + '</span>' + intFurHtmlTurno(t.id, data, turno) + '</div>';
            for (let pos = 1; pos <= 4; pos++) {
                const r = intDati[intChiave(t.id, data, turno, pos)];
                const classi = ['int-m-riga'];
                if (r && r.colore) classi.push('col-' + r.colore);
                else if (intFesta(data)) classi.push('col-ROSSO', 'festa');
                if (r && r.esito === 'NO') classi.push('annullato');
                if (!intHaContenuto(r)) classi.push('vuota');
                if (intEMio(r, mioId)) classi.push('mia');
                if (r && r.tipo === 'TEL') classi.push('tel');
                html += '<div class="' + classi.join(' ') + '"' +
                    ((modificabile || intHaContenuto(r)) ? ' onclick="intClickRiga(' + t.id + ',\'' + data + '\',\'' + turno + '\',' + pos + ')"' : '') + '>';
                if (intHaContenuto(r)) {
                    html += '<div class="int-m-riga-alto">' +
                        '<span class="int-m-ora">' + intEsc(r.ora || '--') + '</span>' +
                        (r.tipo ? '<span class="int-m-tipo">' + intEsc(r.tipo) + '</span>' : '') +
                        (r.esito ? '<span class="int-esito ' + intClasseEsito(r.esito) + '">' + intEsc(r.esito) + '</span>' : '') +
                        intMeteoBadge(r) +
                        '</div>' +
                        '<div class="int-m-cliente">' + intClienteHtml(r) + '</div>';
                } else {
                    html += '<span class="int-m-libero">' + (modificabile ? '+ libero' : '&ndash;') + '</span>';
                }
                html += '</div>';
            }
        });
        html += '</div>';
    });
    return html;
}

function intScegliGiorno(gi) {
    intGiornoMobile = gi;
    intRicordaGiorno();
    document.getElementById('int-mobile').innerHTML = intRenderMobile(intOrdinaMioPrimo(intTecniciSettimana()));
}

// Giorno scelto da telefono, ricordato nella sessione (settimana + giorno):
// dopo un salvataggio o tornando da un'altra app si resta sullo stesso giorno
function intRicordaGiorno() {
    try {
        sessionStorage.setItem('interventiGiorno', JSON.stringify({ s: intSettimana, g: intGiornoMobile }));
    } catch (e) { /* ignora */ }
}

function intGiornoRicordato(settimana) {
    try {
        const v = JSON.parse(sessionStorage.getItem('interventiGiorno') || 'null');
        if (v && v.s === settimana && v.g >= 0 && v.g <= 5) return v.g;
    } catch (e) { /* ignora */ }
    return null;
}

// ========================================
// CLIC SU UNA RIGA: pennello oppure modifica
// ========================================
function intClickRiga(tid, data, turno, pos) {
    const r = intDati[intChiave(tid, data, turno, pos)];
    if (!intPuoModificare()) {
        // Tecnici (solo lettura): telefonata da fare -> finestra OK / NR; altrimenti i dati della richiesta
        if (!intHaContenuto(r)) return;
        if (r.tipo === 'TEL' && r.esito !== 'NO') intApriChiamata(r.id);
        else intApriInfo(r.id);
        return;
    }
    if (intPennello) {
        intDipingi([{ tid: tid, data: data, turno: turno, pos: pos }], intPennello === 'GOMMA' ? null : intPennello);
    } else {
        intApriModifica(tid, data, turno, pos);
    }
}

// ---------- Pennello ----------
function intScegliPennello(colore) {
    intPennello = (intPennello === colore) ? null : colore;
    intAggiornaPennello();
}

function intAggiornaPennello() {
    document.querySelectorAll('#int-strumenti .int-pennello-btn').forEach(b => {
        b.classList.toggle('attivo', b.dataset.colore === intPennello);
    });
    const avviso = document.getElementById('int-pennello-avviso');
    if (!avviso) return;
    if (intPennello) {
        const nome = intPennello === 'GOMMA' ? 'Gomma (toglie il colore)' : 'Pennello ' + INT_COLORI[intPennello].toUpperCase();
        avviso.innerHTML = '<strong>' + nome + '</strong>: tocca le righe da ' + (intPennello === 'GOMMA' ? 'pulire' : 'colorare') +
            '. <button type="button" class="int-link" onclick="intScegliPennello(null)">Fine</button>';
        avviso.classList.remove('hidden');
    } else {
        avviso.classList.add('hidden');
    }
    document.getElementById('section-interventi-esterni').classList.toggle('int-pennello-on', !!intPennello);
}

// Colora (o toglie il colore a) un gruppo di caselle
async function intDipingi(caselle, colore) {
    const daSalvare = [];
    const daCancellare = [];
    const adesso = new Date().toISOString();
    caselle.forEach(c => {
        const r = intDati[intChiave(c.tid, c.data, c.turno, c.pos)];
        if (!colore) {
            if (!r || !r.colore) return;
            if (intHaContenuto(r)) {
                daSalvare.push(intRigaDb(c, r, { colore: null }, adesso));
            } else {
                daCancellare.push(r.id);
            }
        } else {
            if (r && r.colore === colore) return;
            daSalvare.push(intRigaDb(c, r, { colore: colore }, adesso));
        }
    });
    if (daSalvare.length === 0 && daCancellare.length === 0) return;

    if (daSalvare.length) {
        const { error } = await supabaseClient.from('interventi')
            .upsert(daSalvare, { onConflict: 'tecnico_id,data,turno,posizione' });
        if (error) { intErrore(error, 'salvataggio colore'); return; }
    }
    if (daCancellare.length) {
        const { error } = await supabaseClient.from('interventi').delete().in('id', daCancellare);
        if (error) { intErrore(error, 'rimozione colore'); return; }
    }
    await intCaricaSettimana();
}

// Riga completa per il database (mantiene i valori esistenti)
function intRigaDb(c, esistente, cambi, adesso) {
    const base = {
        tecnico_id: c.tid,
        data: c.data,
        turno: c.turno,
        posizione: c.pos,
        ora: esistente ? esistente.ora : null,
        tipo: esistente ? esistente.tipo : null,
        esito: esistente ? esistente.esito : null,
        cliente: esistente ? esistente.cliente : null,
        colore: esistente ? esistente.colore : null,
        updated_at: adesso,
        updated_by: loggedInUserEmail || null
    };
    return Object.assign(base, cambi);
}

// ========================================
// FINESTRA MODIFICA RIGA
// ========================================
function intNomeTecnico(tid) {
    const t = intTecnici.find(x => x.id === tid);
    return t ? t.nome : '';
}

function intDescrizioneCasella(tid, data, turno, pos) {
    const d = intDaIso(data);
    const gi = (d.getDay() + 6) % 7;
    return intEsc(intNomeTecnico(tid)) + '<br>' + INT_GIORNI_LUNGHI[gi] + ' ' + d.getDate() + ' ' + INT_MESI[d.getMonth()] +
        ' &middot; ' + INT_TURNI[turno].toUpperCase() + (pos ? ' (riga ' + pos + ')' : '');
}

function intApriModifica(tid, data, turno, pos) {
    const r = intDati[intChiave(tid, data, turno, pos)] || null;
    intModifica = { tid: tid, data: data, turno: turno, pos: pos, riga: r };

    document.getElementById('int-edit-dove').innerHTML = intDescrizioneCasella(tid, data, turno, pos);
    document.getElementById('int-edit-ora').value = r && r.ora ? r.ora : '';
    document.getElementById('int-edit-cliente').value = r && r.cliente ? r.cliente : '';
    intSelezionaScelta('int-edit-tipo', r && r.tipo ? r.tipo : '');
    intSelezionaScelta('int-edit-esito', r && r.esito ? r.esito : '');
    intSelezionaScelta('int-edit-colore', r && r.colore ? r.colore : '');
    document.getElementById('int-edit-svuota').classList.toggle('hidden', !r);
    // Telefonata gia' salvata: pulsante per registrare OK / NR (come fa il tecnico)
    const telBtn = document.getElementById('int-edit-telefonata');
    if (telBtn) {
        telBtn.classList.toggle('hidden', !(r && r.id && r.tipo === 'TEL'));
        telBtn.onclick = r && r.id ? () => intApriChiamata(r.id) : null;
    }
    intRenderPromemoriaFinestra(r);
    intRichiestaScelta = r && r.richiesta_id ? (intRichiesteMappa[r.richiesta_id] || { id: r.richiesta_id, cliente: '' }) : null;
    intNascondiSuggRichieste();
    intRenderCollegata();
    intCaricaCandidati(true);

    document.getElementById('int-edit-modal').classList.remove('hidden');
    if (!isMobile()) setTimeout(() => document.getElementById('int-edit-ora').focus(), 50);
}

function intChiudiModifica() {
    document.getElementById('int-edit-modal').classList.add('hidden');
    intModifica = null;
    intRichiestaScelta = null;
    intNascondiSuggRichieste();
}

// Pulsanti a scelta singola (tipo, esito, colore)
function intSelezionaScelta(gruppoId, valore) {
    const gruppo = document.getElementById(gruppoId);
    gruppo.dataset.valore = valore;
    gruppo.querySelectorAll('button').forEach(b => {
        b.classList.toggle('attivo', b.dataset.valore === valore);
    });
}

function intValoreScelta(gruppoId) {
    return document.getElementById(gruppoId).dataset.valore || '';
}

async function intSalvaModifica() {
    if (!intModifica) return;
    const c = intModifica;
    const valori = {
        ora: document.getElementById('int-edit-ora').value.trim().toUpperCase() || null,
        tipo: intValoreScelta('int-edit-tipo') || null,
        esito: intValoreScelta('int-edit-esito') || null,
        cliente: document.getElementById('int-edit-cliente').value.trim().replace(/\s+/g, ' ').toUpperCase() || null,
        colore: intValoreScelta('int-edit-colore') || null
    };
    const vuota = !valori.ora && !valori.tipo && !valori.esito && !valori.cliente && !valori.colore;
    // v8.11.0: cliente scritto a mano senza richiesta agganciata -> non e' un intervento (resta un appunto del planner)
    if (!vuota && valori.cliente && !intRichiestaScelta && intRichiesteAttive &&
        !window.confirm('"' + valori.cliente + '" non e\' agganciato a una richiesta interventi.\n\n' +
            'NON verra\' gestito come intervento: resta solo un appunto nel planner.\n' +
            'Per un intervento: crea prima la richiesta (con il cliente EASY) e poi sceglila qui.\n\nSalvare lo stesso?')) return;
    // Aggancio alla richiesta interventi robot (solo se lo script SQL e' stato eseguito)
    if (intRichiesteAttive) valori.richiesta_id = (!vuota && intRichiestaScelta) ? intRichiestaScelta.id : null;
    // Ora cambiata: il promemoria gia' mandato non e' piu' giusto -> tolgo il segno "inviato"
    if (c.riga && c.riga.promemoria_at && (c.riga.ora || '') !== (valori.ora || '')) {
        valori.promemoria_at = null;
        valori.promemoria_da = null;
    }

    const btn = document.getElementById('int-edit-salva');
    btn.disabled = true;
    try {
        if (vuota) {
            if (c.riga) {
                const { error } = await supabaseClient.from('interventi').delete().eq('id', c.riga.id);
                if (error) { intErrore(error, 'svuota riga'); return; }
            }
            await intDimenticaSeInAttesa(c, valori);
        } else {
            if (!intHaContenuto(valori)) await intDimenticaSeInAttesa(c, valori);
            const riga = intRigaDb({ tid: c.tid, data: c.data, turno: c.turno, pos: c.pos }, null, valori, new Date().toISOString());
            const { error } = await supabaseClient.from('interventi')
                .upsert(riga, { onConflict: 'tecnico_id,data,turno,posizione' });
            if (error) { intErrore(error, 'salvataggio intervento'); return; }
        }
        intChiudiModifica();
        await intCaricaSettimana();
    } finally {
        btn.disabled = false;
    }
}

async function intSvuotaRiga() {
    if (!intModifica || !intModifica.riga) return;
    if (!window.confirm('Svuotare questa riga (testo e colore)?')) return;
    const { error } = await supabaseClient.from('interventi').delete().eq('id', intModifica.riga.id);
    if (error) { intErrore(error, 'svuota riga'); return; }
    await intDimenticaSeInAttesa(intModifica, null);
    intChiudiModifica();
    await intCaricaSettimana();
}

// Riga con esito "?" (cliente non ancora chiamato) o NR (non risponde) che viene svuotata:
// nessun avviso Telegram. Tolgo la riga anche da "gia' inviati", cosi'
// "Invia a Telegram" non la segnala come intervento cancellato.
async function intDimenticaSeInAttesa(c, dopo) {
    const prima = c.riga;
    if (!prima || (prima.esito !== '?' && prima.esito !== 'NR') || intHaContenuto(dopo)) return;
    try {
        const { error } = await supabaseClient.from('interventi_inviati').delete()
            .eq('tecnico_id', c.tid).eq('data', c.data).eq('turno', c.turno).eq('posizione', c.pos);
        if (error) console.log('Pulizia avvisi inviati non riuscita:', error);
    } catch (err) {
        console.log('Pulizia avvisi inviati non riuscita:', err);
    }
}

// ========================================
// COLLEGAMENTO CON LE RICHIESTE INTERVENTI ROBOT (v6.3.0)
// ========================================
async function intControllaRichieste() {
    // Se e' gia' attivo non ricontrollo; se non lo era riprovo (es. script SQL eseguito dopo l'apertura dell'app)
    if (intRichiesteAttive === true) return true;
    if (typeof rrCandidatiPlanning !== 'function') { intRichiesteAttive = false; return false; }
    try {
        const { error } = await supabaseClient.from('interventi').select('richiesta_id').limit(1);
        intRichiesteAttive = !error;
    } catch (e) {
        intRichiesteAttive = false;
    }
    return intRichiesteAttive;
}

// Richieste agganciate alle righe della settimana (per i link di telefono / Google Maps)
async function intCaricaRichiesteAgganciate(righe) {
    intRichiesteMappa = {};
    if (!(await intControllaRichieste())) return;
    const ids = Array.from(new Set(righe.map(r => r.richiesta_id).filter(Boolean)));
    if (!ids.length) return;
    try {
        const { data, error } = await supabaseClient.from('richieste_robot')
            .select('id, cliente, indirizzo, paese, telefono, tipo, urgenza, esito, lat, lon, data, note, operatore').in('id', ids);
        if (error) throw error;
        (data || []).forEach(x => { intRichiesteMappa[x.id] = x; });
    } catch (e) {
        console.log('Richieste agganciate non lette:', e);
    }
}

// Campo cliente con i link: telefono = chiamata, paese = Google Maps (indirizzo della richiesta se agganciata)
function intClienteHtml(r) {
    if (!r || !r.cliente) return '';
    const ric = r.richiesta_id ? intRichiesteMappa[r.richiesta_id] : null;
    const stop = ' onclick="event.stopPropagation()"';
    // Pezzi separati dal trattino (con uno spazio almeno da una parte: "ROSSI MARIO - MIRA - 347...", "ROSSI MARIO -MIRA")
    const parti = String(r.cliente).split(/\s+-\s*|\s*-\s+/);
    let conMappa = false;
    const html = parti.map((p, i) => {
        const cifre = p.replace(/\D/g, '');
        if (/^[\d\s.+\/()-]+$/.test(p) && cifre.length >= 6) {
            const href = typeof rrTelHref === 'function' ? rrTelHref(p) : 'tel:' + cifre;
            return '<a class="int-link-tel" href="' + intEsc(href) + '"' + stop + '>' + intEsc(p) + '</a>';
        }
        if (i === 1 && p.trim()) {
            conMappa = true;
            const url = (ric && typeof rrMapsUrl === 'function') ? rrMapsUrl(ric)
                : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(p.trim() + ', Italia');
            return '<a class="int-link-paese" href="' + intEsc(url) + '" target="_blank" rel="noopener"' + stop +
                ' title="Apri in Google Maps">' + intEsc(p) + '</a>';
        }
        return intEsc(p);
    }).join(' - ');
    // Senza paese scritto ma agganciata a una richiesta: segnaposto con la posizione
    const pin = (!conMappa && ric && typeof rrMapsUrl === 'function')
        ? ' <a class="int-link-paese" href="' + intEsc(rrMapsUrl(ric)) + '" target="_blank" rel="noopener"' + stop + ' title="Apri in Google Maps">&#128205;</a>' : '';
    return html + pin + (r.richiesta_id ? ' <span class="int-link-agganciata" title="Dati della richiesta (data, cliente, note)"' +
        (r.id ? ' onclick="event.stopPropagation(); intApriInfo(' + r.id + ')"' : '') + '>&#128279;</span>' : '') +
        (r.tipo === 'TEL' && (r.chiamata_note || r.chiamata_tentativi) ? ' <span class="int-tel-segno" title="Telefonata registrata">&#128172;</span>' : '');
}

async function intCaricaCandidati(forza) {
    if (!(await intControllaRichieste())) return;
    if (!forza && Date.now() - intCandidatiAt < 30000) return;
    try {
        intCandidati = await rrCandidatiPlanning();
        intCandidatiAt = Date.now();
    } catch (e) {
        intCandidati = [];
        intCandidatiAt = 0;
        console.log('Richieste aperte non lette:', e);
    }
}

let intSuggTimer = null;
function intSuggerisciRichieste() {
    clearTimeout(intSuggTimer);
    intSuggTimer = setTimeout(intSuggerisciOra, 150);
}

async function intSuggerisciOra() {
    const box = document.getElementById('int-edit-sugg');
    if (!box || intRichiestaScelta || !intModifica) { intNascondiSuggRichieste(); return; }
    const testo = document.getElementById('int-edit-cliente').value;
    const nome = rrNorm(String(testo).split(' - ')[0]);
    if (nome.replace(/\s/g, '').length < 2) { intNascondiSuggRichieste(); return; }
    // Elenco ancora da caricare (o vuoto): lo carico adesso
    if (!intCandidatiAt || (!intCandidati.length && Date.now() - intCandidatiAt > 5000)) await intCaricaCandidati(true);
    if (!intRichiesteAttive) { intNascondiSuggRichieste(); return; }
    if (document.getElementById('int-edit-cliente').value !== testo) return;   // nel frattempo si e' scritto altro
    const trovate = intCandidati.filter(x => rrCorrisponde(x, testo)).slice(0, 8);
    if (!trovate.length) {
        box.innerHTML = '<div class="int-sugg-titolo">Nessuna richiesta interventi robot aperta con questo nome' +
            (intCandidati.length ? '' : ' (non ci sono richieste aperte)') + '</div>';
        box.classList.remove('hidden');
        return;
    }
    box.innerHTML = '<div class="int-sugg-titolo">Richieste interventi robot aperte</div>' + trovate.map(x =>
        '<button type="button" onmousedown="event.preventDefault()" onclick="intScegliRichiesta(' + x.id + ')">' +
            rrPallinoHtml(x) +
            '<span><strong>' + intEsc(x.cliente) + '</strong>' +
            '<span class="int-sugg-riga2">' + intEsc([rrPaese(x), x.telefono].filter(Boolean).join(' - ')) +
                ' &middot; ' + intEsc(x.tipo) + (x.urgenza ? ' &middot; U' + x.urgenza : '') +
                (x.esito ? ' &middot; esito ' + intEsc(x.esito) : '') + '</span>' +
            (x.note ? '<span class="int-sugg-riga2">' + intEsc(String(x.note).slice(0, 90)) + '</span>' : '') +
            '</span></button>').join('');
    box.classList.remove('hidden');
}

function intNascondiSuggRichieste() {
    const box = document.getElementById('int-edit-sugg');
    if (box) { box.classList.add('hidden'); box.innerHTML = ''; }
}

function intScegliRichiesta(id) {
    const x = intCandidati.find(c => c.id === id);
    if (!x) return;
    intRichiestaScelta = x;
    intRichiesteMappa[x.id] = x;
    document.getElementById('int-edit-cliente').value = rrTestoPlanning(x);
    intSelezionaScelta('int-edit-tipo', x.tipo || 'INT');
    if (!intValoreScelta('int-edit-esito')) intSelezionaScelta('int-edit-esito', '?');
    intNascondiSuggRichieste();
    intRenderCollegata();
}

function intScollegaRichiesta() {
    intRichiestaScelta = null;
    intRenderCollegata();
    intSuggerisciRichieste();
}

function intRenderCollegata() {
    const box = document.getElementById('int-edit-collegata');
    if (!box) return;
    const x = intRichiestaScelta;
    // v8.11.0: riga agganciata a una richiesta -> il cliente non si modifica qui (si cambia solo scollegando)
    const campo = document.getElementById('int-edit-cliente');
    if (campo) { campo.readOnly = !!x; campo.classList.toggle('rr-bloccato', !!x); }
    if (!x) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    box.innerHTML = '<span>&#128279; Agganciata alla richiesta di <strong>' + intEsc(x.cliente || ('n. ' + x.id)) + '</strong>' +
        (x.indirizzo ? ' &middot; ' + intEsc(x.indirizzo) : '') + (x.urgenza ? ' &middot; U' + x.urgenza : '') + '</span>' +
        '<button type="button" onclick="intScollegaRichiesta()">Scollega</button>';
    box.classList.remove('hidden');
}

// ========================================
// DATI DELLA RICHIESTA (v7.1.0)
// Toccando un cliente (tecnici: tutta la riga; tutti: l'icona della catena)
// si apre una finestra con data della chiamata, cliente e note della richiesta.
// ========================================
function intRigaPerId(id) {
    return Object.values(intDati).find(x => x.id === id) || null;
}

function intNormNome(t) {
    return typeof rrNorm === 'function' ? rrNorm(t) : String(t || '').toUpperCase();
}

function intDataItaliana(iso) {
    if (!iso) return '';
    const p = String(iso).slice(0, 10).split('-');
    return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : iso;
}

// Blocco comune: data della chiamata, cliente, note (+ telefonata gia' registrata)
function intHtmlDatiCliente(r) {
    const ric = r.richiesta_id ? intRichiesteMappa[r.richiesta_id] : null;
    let html = '<div class="int-info-righe">';
    if (ric && ric.data) {
        html += '<div class="int-info-voce"><span class="int-info-et">&#128197; Data chiamata</span><span>' +
            intDataItaliana(ric.data) + (ric.operatore ? ' <small>(' + intEsc(ric.operatore) + ')</small>' : '') + '</span></div>';
    } else {
        const d = intDaIso(r.data);
        html += '<div class="int-info-voce"><span class="int-info-et">&#128197; Nel planning</span><span>' +
            INT_GIORNI_LUNGHI[(d.getDay() + 6) % 7] + ' ' + d.getDate() + ' ' + INT_MESI[d.getMonth()] +
            (r.ora ? ' &middot; ore ' + intEsc(r.ora) : '') + '</span></div>';
    }
    html += '<div class="int-info-voce"><span class="int-info-et">&#128100; Cliente</span><span class="int-info-cliente">' +
        // Nome della richiesta in grassetto solo se nel planning e' scritto diverso
        (ric && intNormNome(r.cliente).indexOf(intNormNome(ric.cliente)) !== 0 ? '<strong>' + intEsc(ric.cliente) + '</strong><br>' : '') +
        intClienteHtml(Object.assign({}, r, { richiesta_id: null })) + '</span></div>';
    html += '<div class="int-info-voce"><span class="int-info-et">&#128221; Note</span><span class="int-info-note">' +
        (ric ? (ric.note ? intEsc(ric.note) : '<em>nessuna nota</em>') : '<em>riga non agganciata a una richiesta</em>') + '</span></div>';
    html += '</div>';
    return html;
}

function intHtmlTelefonata(r) {
    let html = '';
    const tentativi = String(r.chiamata_tentativi || '').split('\n').filter(Boolean);
    if (tentativi.length) {
        html += '<div class="int-tel-tentativi"><strong>&#128245; Non ha risposto</strong>' +
            tentativi.map(t => '<span>' + intEsc(t) + '</span>').join('') + '</div>';
    }
    if (r.esito === 'OK' && r.chiamata_note) {
        const chi = (typeof userInitials !== 'undefined' && userInitials[r.chiamata_da]) || r.chiamata_da || '';
        html += '<div class="int-tel-fatta"><strong>&#9989; Chiamata eseguita' + (r.chiamata_at ? ' il ' + intDataOra(r.chiamata_at) : '') +
            (chi ? ' (' + intEsc(chi) + ')' : '') + '</strong><span>' + intEsc(r.chiamata_note) + '</span></div>';
    }
    return html;
}

function intApriInfo(id) {
    const r = intRigaPerId(id);
    if (!r) return;
    document.getElementById('int-info-dove').innerHTML = intDescrizioneCasella(r.tecnico_id, r.data, r.turno, null) +
        (r.tipo ? ' &middot; ' + intEsc(r.tipo) : '') + (r.esito ? ' &middot; esito ' + intEsc(r.esito) : '');
    // v8.4.0: pulsante per il rapportino (chi puo' usare il Magazzino esterno mezzi; non per le telefonate)
    const rap = r.tipo !== 'TEL' && typeof mzPuoVedere === 'function' && mzPuoVedere()
        ? '<button type="button" class="btn-primary int-info-rap" onclick="intApriRapportino(' + r.id + ')">&#129534; Crea rapportino</button>' +
          '<p class="int-nota">Apre un rapportino nuovo con cliente, indirizzo e telefono della richiesta, data e tecnico di questo intervento.</p>'
        : '';
    document.getElementById('int-info-corpo').innerHTML = intHtmlDatiCliente(r) + (r.tipo === 'TEL' ? intHtmlTelefonata(r) : '') + rap;
    document.getElementById('int-info-modal').classList.remove('hidden');
}

// Rapportino dall'intervento: i dati passano al Magazzino esterno mezzi (mzApriDaIntervento)
function intApriRapportino(id) {
    const r = intRigaPerId(id);
    if (!r || typeof mzApriDa !== 'function') return;
    const tec = intTecnici.find(t => t.id === r.tecnico_id);
    sessionStorage.setItem('mzDaIntervento', JSON.stringify({
        richiesta_id: r.richiesta_id || null, cliente: r.cliente || '', data: String(r.data).slice(0, 10), tecnico: tec ? tec.nome : ''
    }));
    intChiudiInfo();
    mzApriDa('interventi');
}

function intChiudiInfo() {
    document.getElementById('int-info-modal').classList.add('hidden');
}

// ========================================
// TELEFONATE (tipo TEL, v7.1.0)
// Il tecnico tocca la riga TEL e sceglie:
//   OK = ha risposto -> scrive cosa si e' detto con il cliente; parte da solo il Telegram "Chiamata eseguita"
//   NR = non risponde -> si segna data e ora del tentativo (si puo' richiamare piu' volte)
// Salvataggio con la funzione Supabase intervento_chiamata (script supabase/telefonate-setup.sql):
// funziona anche per il ruolo tecnico, che il planning lo puo' solo leggere.
// L'esito passa alla richiesta agganciata come per gli altri tipi (OK = chiusa).
// ========================================
let intChiamata = null;          // { id, scelta: null / 'OK' / 'NR' }

function intAdessoLocale() {
    const d = new Date();
    return intIso(d) + 'T' + intPad(d.getHours()) + ':' + intPad(d.getMinutes());
}

function intApriChiamata(id) {
    const r = intRigaPerId(id);
    if (!r) return;
    intChiudiModifica();
    intChiamata = { id: id, scelta: null };
    document.getElementById('int-tel-dove').innerHTML = intDescrizioneCasella(r.tecnico_id, r.data, r.turno, null) +
        (r.ora ? ' &middot; ore ' + intEsc(r.ora) : '');
    document.getElementById('int-tel-info').innerHTML = intHtmlDatiCliente(r) + intHtmlTelefonata(r);
    const fatta = r.esito === 'OK';
    document.getElementById('int-tel-scelte').classList.toggle('hidden', fatta);
    document.getElementById('int-tel-ok-box').classList.add('hidden');
    document.getElementById('int-tel-nr-box').classList.add('hidden');
    document.getElementById('int-tel-salva').classList.add('hidden');
    document.getElementById('int-tel-pulsanti').classList.add('solo-chiudi');
    document.getElementById('int-tel-note').value = '';
    document.getElementById('int-tel-quando').value = intAdessoLocale();
    document.querySelectorAll('#int-tel-scelte button').forEach(b => b.classList.remove('attivo'));
    document.getElementById('int-tel-modal').classList.remove('hidden');
}

function intChiudiChiamata() {
    document.getElementById('int-tel-modal').classList.add('hidden');
    intChiamata = null;
}

function intChiamataScegli(scelta) {
    if (!intChiamata) return;
    intChiamata.scelta = scelta;
    document.querySelectorAll('#int-tel-scelte button').forEach(b => b.classList.toggle('attivo', b.dataset.valore === scelta));
    document.getElementById('int-tel-ok-box').classList.toggle('hidden', scelta !== 'OK');
    document.getElementById('int-tel-nr-box').classList.toggle('hidden', scelta !== 'NR');
    const btn = document.getElementById('int-tel-salva');
    btn.innerHTML = scelta === 'OK' ? '&#9989; Salva e invia' : '&#128245; Salva NR';
    btn.classList.remove('hidden');
    document.getElementById('int-tel-pulsanti').classList.remove('solo-chiudi');
    if (scelta === 'OK') setTimeout(() => document.getElementById('int-tel-note').focus(), 50);
    else document.getElementById('int-tel-quando').value = intAdessoLocale();
}

async function intSalvaChiamata() {
    if (!intChiamata || !intChiamata.scelta) return;
    const c = intChiamata;
    const note = String(document.getElementById('int-tel-note').value || '').trim();
    const quandoTxt = document.getElementById('int-tel-quando').value;
    if (c.scelta === 'OK' && !note) {
        showCustomAlert('Scrivi <strong>cosa vi siete detti tu e il cliente</strong>.', 'Telefonata', '&#9888;&#65039;');
        return;
    }
    const quando = c.scelta === 'NR' && quandoTxt ? new Date(quandoTxt) : new Date();
    const btn = document.getElementById('int-tel-salva');
    btn.disabled = true;
    try {
        const { error } = await supabaseClient.rpc('intervento_chiamata', {
            p_id: c.id,
            p_esito: c.scelta,
            p_note: c.scelta === 'OK' ? note.toUpperCase() : null,
            p_quando: isNaN(quando.getTime()) ? new Date().toISOString() : quando.toISOString(),
            p_chi: intIniziali() || null
        });
        if (error) {
            const msg = String(error.message || error);
            const extra = /intervento_chiamata|function|schema cache/i.test(msg)
                ? '<br><br>Hai eseguito su Supabase lo script <strong>supabase/telefonate-setup.sql</strong>?' : '';
            showCustomAlert('Telefonata non salvata:<br>' + intEsc(msg) + extra, 'Errore', '&#10060;');
            return;
        }
        intChiudiChiamata();
        if (c.scelta === 'OK') {
            const { data, error: errTg } = await supabaseClient.functions.invoke('notifica-interventi', {
                body: { chiamata: c.id, iniziali: intIniziali() }
            });
            if (!errTg && data && data.ok) {
                if (typeof rrToast === 'function') rrToast('&#9989; Telefonata salvata e mandata nel gruppo Telegram');
            } else {
                await intMostraErroreTelegram(data, errTg);
            }
        } else if (typeof rrToast === 'function') {
            rrToast('&#128245; Segnato: non risponde. Puoi richiamare quando vuoi.');
        }
        await intCaricaSettimana();
    } finally {
        btn.disabled = false;
    }
}

// ========================================
// FINESTRA "COLORA" (mattina / pomeriggio / giornata)
// ========================================
function intApriColora(tid, data) {
    if (!intPuoModificare()) return;
    intColoraCtx = { tid: tid, data: data };
    document.getElementById('int-colora-dove').innerHTML = intDescrizioneCasella(tid, data, 'M', 0).replace(' &middot; MATTINA', '');
    intScegliParte(intColoraParte);
    document.getElementById('int-colora-modal').classList.remove('hidden');
}

function intChiudiColora() {
    document.getElementById('int-colora-modal').classList.add('hidden');
    intColoraCtx = null;
}

function intScegliParte(parte) {
    intColoraParte = parte;
    document.querySelectorAll('#int-colora-parte button').forEach(b => {
        b.classList.toggle('attivo', b.dataset.valore === parte);
    });
}

async function intApplicaColora(colore) {
    if (!intColoraCtx) return;
    const turni = intColoraParte === 'G' ? ['M', 'P'] : [intColoraParte];
    const caselle = [];
    turni.forEach(turno => {
        for (let pos = 1; pos <= 4; pos++) {
            caselle.push({ tid: intColoraCtx.tid, data: intColoraCtx.data, turno: turno, pos: pos });
        }
    });
    intChiudiColora();
    await intDipingi(caselle, colore || null);
}

// ========================================
// FINESTRA TECNICI
// ========================================
function intApriTecnici() {
    if (!intPuoModificare()) return;
    document.getElementById('int-tecnici-settimana').innerHTML = intEtichettaSettimana(intSettimana) + ' ' + intAnno;
    document.getElementById('int-nuovo-tecnico').value = '';
    document.getElementById('int-nuovo-fisso').checked = false;
    intRenderTecnici();
    intCaricaUtentiApp().then(() => intRenderTecnici());
    const prova = document.getElementById('int-btn-prova-telegram');
    if (prova) prova.classList.toggle('hidden', currentUserRole !== 'admin');
    document.getElementById('int-tecnici-modal').classList.remove('hidden');
}

function intChiudiTecnici() {
    document.getElementById('int-tecnici-modal').classList.add('hidden');
}

function intRenderTecnici() {
    const box = document.getElementById('int-tecnici-lista');
    if (intTecnici.length === 0) {
        box.innerHTML = '<p class="int-nota">Nessun tecnico. Aggiungine uno qui sotto.</p>';
        return;
    }
    box.innerHTML = intTecnici.map(t => {
        const inSettimana = t.fisso ? (t.attivo) : intExtra.includes(t.id);
        return '<div class="int-tec-riga' + (t.attivo ? '' : ' disattivo') + '">' +
            '<div class="int-tec-nome-riga">' +
            '<input type="text" id="int-tec-nome-' + t.id + '" value="' + intEsc(t.nome) + '" maxlength="40">' +
            '<button type="button" class="int-btn-piccolo" onclick="intRinominaTecnico(' + t.id + ')">Salva nome</button>' +
            '</div>' +
            '<div class="int-tec-opzioni">' +
            '<label><input type="checkbox"' + (t.fisso ? ' checked' : '') + ' onchange="intImpostaFisso(' + t.id + ', this.checked)"> Tutte le settimane</label>' +
            '<label><input type="checkbox"' + (inSettimana ? ' checked' : '') + (t.fisso ? ' disabled' : '') +
            ' onchange="intImpostaInSettimana(' + t.id + ', this.checked)"> In questa settimana</label>' +
            '<button type="button" class="int-btn-piccolo ' + (t.attivo ? 'grigio' : '') + '" onclick="intImpostaAttivo(' + t.id + ',' + (!t.attivo) + ')">' +
            (t.attivo ? 'Disattiva' : 'Riattiva') + '</button>' +
            '</div>' +
            '<label class="int-tec-utente">Utente dell\'app (vede evidenziati i suoi interventi):' +
            '<select onchange="intImpostaUtente(' + t.id + ', this.value)">' + intOpzioniUtenti(t.email) + '</select></label>' +
            '</div>';
    }).join('');
}

// Utenti dell'app (Gestione Utenti) per collegarli ai tecnici
let intUtentiApp = [];

async function intCaricaUtentiApp() {
    const { data, error } = await supabaseClient.from('user_roles').select('email, role, iniziali').order('email');
    if (!error) intUtentiApp = data || [];
}

function intOpzioniUtenti(emailAttuale) {
    const attuale = String(emailAttuale || '').toLowerCase();
    let html = '<option value="">&ndash; nessuno &ndash;</option>';
    let trovato = !attuale;
    intUtentiApp.forEach(u => {
        const e = String(u.email || '').toLowerCase();
        if (e === attuale) trovato = true;
        html += '<option value="' + intEsc(e) + '"' + (e === attuale ? ' selected' : '') + '>' +
            intEsc(u.email) + ' (' + intEsc(u.role || '') + ')</option>';
    });
    if (!trovato) html += '<option value="' + intEsc(attuale) + '" selected>' + intEsc(attuale) + '</option>';
    return html;
}

async function intImpostaUtente(id, email) {
    const { error } = await supabaseClient.from('tecnici').update({ email: email || null }).eq('id', id);
    if (error) { intErrore(error, 'collegamento utente'); return; }
    await intDopoCambioTecnici();
}

async function intRinominaTecnico(id) {
    const nome = document.getElementById('int-tec-nome-' + id).value.trim().replace(/\s+/g, ' ').toUpperCase();
    if (!nome) { showCustomAlert('Il nome non pu&ograve; essere vuoto.', 'Tecnici'); return; }
    const { error } = await supabaseClient.from('tecnici').update({ nome: nome }).eq('id', id);
    if (error) {
        if (/duplicate|unique/i.test(error.message)) showCustomAlert('Esiste gi&agrave; un tecnico con questo nome.', 'Tecnici');
        else intErrore(error, 'modifica nome tecnico');
        return;
    }
    await intDopoCambioTecnici();
}

async function intImpostaFisso(id, valore) {
    const { error } = await supabaseClient.from('tecnici').update({ fisso: valore }).eq('id', id);
    if (error) { intErrore(error, 'modifica tecnico'); return; }
    await intDopoCambioTecnici();
}

async function intImpostaAttivo(id, valore) {
    if (!valore && !window.confirm('Disattivare il tecnico? Non comparir\u00E0 pi\u00F9 nelle settimane nuove (resta dove ha gi\u00E0 degli interventi).')) {
        return;
    }
    const { error } = await supabaseClient.from('tecnici').update({ attivo: valore }).eq('id', id);
    if (error) { intErrore(error, 'modifica tecnico'); return; }
    await intDopoCambioTecnici();
}

async function intImpostaInSettimana(id, valore) {
    let res;
    if (valore) {
        res = await supabaseClient.from('interventi_settimana_tecnici')
            .upsert({ settimana: intSettimana, tecnico_id: id }, { onConflict: 'settimana,tecnico_id' });
    } else {
        res = await supabaseClient.from('interventi_settimana_tecnici')
            .delete().eq('settimana', intSettimana).eq('tecnico_id', id);
    }
    if (res.error) { intErrore(res.error, 'tecnici della settimana'); return; }
    await intDopoCambioTecnici();
}

async function intAggiungiTecnico() {
    const campo = document.getElementById('int-nuovo-tecnico');
    const nome = campo.value.trim().replace(/\s+/g, ' ').toUpperCase();
    if (!nome) { campo.focus(); return; }
    const fisso = document.getElementById('int-nuovo-fisso').checked;
    const ordine = intTecnici.reduce((m, t) => Math.max(m, t.ordine || 0), 0) + 1;

    const { data, error } = await supabaseClient.from('tecnici')
        .insert({ nome: nome, fisso: fisso, ordine: ordine })
        .select()
        .single();
    if (error) {
        if (/duplicate|unique/i.test(error.message)) showCustomAlert('Esiste gi&agrave; un tecnico con questo nome.', 'Tecnici');
        else intErrore(error, 'nuovo tecnico');
        return;
    }
    // Se non e' "tutte le settimane", lo aggiungo almeno a questa settimana
    if (!fisso && data) {
        const res = await supabaseClient.from('interventi_settimana_tecnici')
            .insert({ settimana: intSettimana, tecnico_id: data.id });
        if (res.error) intErrore(res.error, 'tecnici della settimana');
    }
    campo.value = '';
    document.getElementById('int-nuovo-fisso').checked = false;
    await intDopoCambioTecnici();
}

async function intDopoCambioTecnici() {
    await intCaricaSettimana();
    intRenderTecnici();
}

// ========================================
// TEMPO REALE: modifiche dei colleghi
// ========================================
function intAvviaTempoReale() {
    if (intCanale || typeof supabaseClient === 'undefined') return;
    try {
        const ricarica = () => intRicaricaDaRemoto();
        intCanale = supabaseClient
            .channel('interventi-esterni')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'interventi' }, ricarica)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'tecnici' }, ricarica)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'interventi_settimana_tecnici' }, ricarica)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'interventi_inviati' }, ricarica)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'interventi_furgoni' }, ricarica)
            .subscribe();
    } catch (err) {
        console.log('Tempo reale interventi non disponibile:', err);
    }

    // Tornando sull'app (es. telefono sbloccato) ricarico: il tempo reale puo' interrompersi
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') intRicaricaDaRemoto();
    });
}

function intRicaricaDaRemoto() {
    if (typeof currentSection === 'undefined' || currentSection !== 'interventi-esterni' || !currentUser) return;
    clearTimeout(intRicaricaTimer);
    intRicaricaTimer = setTimeout(() => {
        intCaricaPromemoria();
        if (intSettimana) {
            intCaricaSettimana().then(() => {
                const finestra = document.getElementById('int-tecnici-modal');
                if (finestra && !finestra.classList.contains('hidden')) intRenderTecnici();
                if (intFurCtx) intFurRender();
            });
        } else {
            intCaricaElenco();
        }
    }, 500);
}

// ========================================
// PROMEMORIA WHATSAPP AI CLIENTI (v6.1.0)
// ----------------------------------------
// Il pulsante apre WhatsApp (telefono, WhatsApp Web o Desktop) con la chat del
// cliente e il messaggio gia' scritto: si preme solo Invia. Il cellulare viene
// preso dal campo CLIENTE (es. "ROSSI MARIO - 3471234567").
// Premendo il pulsante l'intervento viene segnato "promemoria inviato"
// (colonne promemoria_at / promemoria_da). Se si cambia l'ora il segno si toglie.
// Ogni giorno alle 17 la funzione Supabase organizzazione-interventi (sistema separato,
// bot @organizzazioneinterventi_bot) manda nel gruppo Telegram "Organizzazione interventi"
// l'elenco del giorno lavorativo dopo, con meteo, avvisi pioggia e link WhatsApp.
// METEO: per ogni intervento (paese preso dal campo Cliente) la stessa funzione
// restituisce la previsione MET Norway per mattina/pomeriggio: icona sulle righe,
// pioggia segnata sui giorni. Se la funzione non risponde il planning funziona lo stesso.
// IL TESTO E' SCRITTO ANCHE IN supabase/assenze-tecnici.ts: se si cambia, cambiarlo in tutti e due.
// ========================================
const INT_TEL_AZIENDA = '+39 041 5401030';
const INT_FIRMA = 'Agrimacch srl';
const INT_GIORNI_MIN = ['luned\u00EC', 'marted\u00EC', 'mercoled\u00EC', 'gioved\u00EC', 'venerd\u00EC', 'sabato', 'domenica'];
const INT_MESI_MIN = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno',
    'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const INT_TIPI_TESTO = { INT: "l'intervento di assistenza", SOP: 'il sopralluogo', MONT: 'il montaggio' };
let intPromemoriaRighe = [];
let intPromemoriaGiorno = null;
let intPromemoriaAperto = null;    // ricorda se il riquadro e' stato aperto/chiuso a mano

// Giorno lavorativo dopo (il sabato -> lunedi')
function intProssimoLavorativo(iso) {
    let d = intPiuGiorni(iso, 1);
    if (intDaIso(d).getDay() === 0) d = intPiuGiorni(d, 1);
    return d;
}

// Cellulare italiano nel testo (3xx..., anche con spazi/punti/trattini e +39) -> "39xxxxxxxxxx"
function intCellulare(testo) {
    const t = String(testo || '').replace(/(\+|00)39[\s.\-]?/g, ' ');   // tolgo il prefisso internazionale
    const re = /(?<!\d)(3\d{2}(?:[\s.\-]?\d){6,7})(?!\d)/g;
    let m;
    while ((m = re.exec(t))) {
        const cifre = m[1].replace(/\D/g, '');
        if (cifre.length >= 9 && cifre.length <= 10) return '39' + cifre;
    }
    return null;
}

function intOraTesto(ora, turno) {
    let o = String(ora || '').trim().toUpperCase();
    const circa = /\b(CCA|CIRCA|CA)\b/.test(o);
    o = o.replace(/\b(CCA|CIRCA|CA)\b\.?/g, '').trim();
    const orari = o.match(/\d{1,2}(?:[.:,]\d{2})?/g);
    if (!orari) return turno === 'P' ? 'nel pomeriggio' : 'in mattinata';
    const f = s => s.replace(/[:,]/, '.');
    if (orari.length >= 2) return 'tra le ore ' + f(orari[0]) + ' e le ' + f(orari[1]) + (circa ? ' circa' : '');
    return 'alle ore ' + f(orari[0]) + (circa ? ' circa' : '');
}

function intTestoPromemoria(r, oggi) {
    const d = intDaIso(r.data);
    const dataTxt = INT_GIORNI_MIN[(d.getDay() + 6) % 7] + ' ' + d.getDate() + ' ' + INT_MESI_MIN[d.getMonth()];
    const quando = r.data === oggi ? 'di oggi, ' : (r.data === intPiuGiorni(oggi, 1) ? 'di domani, ' : 'di ');
    return 'Buongiorno,\n' +
        "le ricordiamo l'appuntamento " + quando + '*' + dataTxt + ' ' + intOraTesto(r.ora, r.turno) + '*' +
        ', con un nostro tecnico per ' + (INT_TIPI_TESTO[r.tipo] || "l'intervento") + '.\n' +
        'Se ha bisogno di spostarlo o annullarlo, la preghiamo di contattarci telefonicamente al numero ' + INT_TEL_AZIENDA + '.\n' +
        'La ringraziamo e le porgiamo cordiali saluti.\n\n' +
        '*' + INT_FIRMA + '*';
}

function intLinkWhatsApp(r) {
    const num = intCellulare(r.cliente);
    if (!num) return null;
    return 'https://wa.me/' + num + '?text=' + encodeURIComponent(intTestoPromemoria(r, intOggi()));
}

function intDataOra(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return intPad(d.getDate()) + '/' + intPad(d.getMonth() + 1) + ' ' + intPad(d.getHours()) + ':' + intPad(d.getMinutes());
}

function intStatoPromemoria(r) {
    if (!r.promemoria_at) return '';
    const chi = r.promemoria_da === 'TELEGRAM' ? 'da Telegram'
        : ((typeof userInitials !== 'undefined' && userInitials[r.promemoria_da]) || r.promemoria_da || '');
    return '&#9989; Promemoria inviato il ' + intDataOra(r.promemoria_at) + (chi ? ' (' + intEsc(chi) + ')' : '');
}

function intTrovaRiga(id) {
    return intPromemoriaRighe.find(x => x.id === id) || Object.values(intDati).find(x => x.id === id) || null;
}

// Pulsante: apre WhatsApp SUBITO (i browser bloccano le finestre aperte dopo un'attesa), poi segna "inviato"
async function intInviaPromemoria(id) {
    if (!intPuoModificare()) return;
    const r = intTrovaRiga(id);
    if (!r) return;
    const url = intLinkWhatsApp(r);
    if (!url) {
        showCustomAlert('Nel campo <strong>Cliente</strong> non c&#39;&egrave; un numero di cellulare.<br>Scrivilo (es. ROSSI MARIO - 3471234567) e riprova.',
            'Promemoria WhatsApp', '&#128241;');
        return;
    }
    if (r.promemoria_at && !window.confirm('Promemoria gi\u00E0 inviato il ' + intDataOra(r.promemoria_at) + '.\nInviarlo di nuovo?')) return;
    window.open(url, '_blank');
    const { error } = await supabaseClient.from('interventi')
        .update({ promemoria_at: new Date().toISOString(), promemoria_da: loggedInUserEmail || null })
        .eq('id', id);
    if (error) { intErrore(error, 'segno promemoria inviato'); return; }
    if (intModifica && intModifica.riga && intModifica.riga.id === id) {
        intModifica.riga.promemoria_at = new Date().toISOString();
        intModifica.riga.promemoria_da = loggedInUserEmail;
        intRenderPromemoriaFinestra(intModifica.riga);
    }
    intCaricaPromemoria();
    if (intSettimana) intCaricaSettimana();
}

// Riquadro nella finestra di modifica
function intRenderPromemoriaFinestra(r) {
    const box = document.getElementById('int-edit-promemoria');
    if (!box) return;
    if (!r || !intHaContenuto(r) || r.esito === 'NO' || r.tipo === 'TEL') { box.classList.add('hidden'); return; }
    const num = intCellulare(r.cliente);
    let html = '';
    if (!num) {
        html = '<span class="int-nota">&#128241; Per il promemoria WhatsApp scrivi il cellulare nel campo Cliente.</span>';
    } else {
        html = '<button type="button" class="int-btn-whatsapp" onclick="intInviaPromemoria(' + r.id + ')">&#128242; Promemoria WhatsApp</button>' +
            '<span class="int-pm-stato">' + (intStatoPromemoria(r) || 'Promemoria non ancora inviato') + '</span>';
        if (r.esito === '?') html += '<span class="int-nota">Esito &quot;?&quot;: il cliente non &egrave; ancora stato chiamato.</span>';
    }
    box.innerHTML = html;
    box.classList.remove('hidden');
}

// Riquadro "Promemoria clienti" del giorno lavorativo dopo (admin e operatori)
async function intCaricaPromemoria() {
    const box = document.getElementById('int-promemoria');
    if (!box) return;
    if (!intPuoModificare()) { box.classList.add('hidden'); return; }
    const giorno = intProssimoLavorativo(intOggi());
    const { data, error } = await supabaseClient.from('interventi').select('*').eq('data', giorno);
    if (error) {
        console.log('Promemoria non disponibili (eseguito organizzazione-setup.sql?):', error);
        box.classList.add('hidden');
        return;
    }
    if (!intTecnici.length) {
        const resTec = await supabaseClient.from('tecnici').select('*').order('ordine').order('nome');
        if (!resTec.error) intTecnici = resTec.data || [];
    }
    const ordine = id => { const t = intTecnici.find(x => x.id === id); return t ? (t.ordine || 0) : 999; };
    // Telefonate (TEL): niente promemoria al cliente
    const righe = (data || []).filter(r => intHaContenuto(r) && r.esito !== 'NO' && r.tipo !== 'TEL').sort((a, b) =>
        ordine(a.tecnico_id) - ordine(b.tecnico_id) || a.turno.localeCompare(b.turno) || a.posizione - b.posizione);
    intPromemoriaRighe = righe;
    intPromemoriaGiorno = giorno;
    intRenderPromemoria();
    intCaricaMeteo();
}

// Telefono: il riquadro promemoria si apre/chiude dal pulsante compatto in alto
function intApriPromemoriaMobile() {
    const box = document.getElementById('int-promemoria');
    if (!box) return;
    const apri = !box.classList.contains('aperto-mobile');
    box.classList.toggle('aperto-mobile', apri);
    document.getElementById('int-pm-mini').classList.toggle('attivo', apri);
    if (apri) {
        box.open = true;
        // resta in vista anche il pulsante, per richiudere
        const barra = document.getElementById('int-barra-mobile');
        (barra || box).scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
}

function intRenderPromemoria() {
    const box = document.getElementById('int-promemoria');
    const righe = intPromemoriaRighe;
    const giorno = intPromemoriaGiorno;
    if (!box || !giorno) return;
    const mini = document.getElementById('int-pm-mini');
    if (!righe.length) { box.classList.add('hidden'); if (mini) mini.classList.add('hidden'); return; }

    // Esito ? (da confermare) e NR (non risponde): il promemoria non va mandato
    const inAttesa = r => r.esito === '?' || r.esito === 'NR';
    const daInviare = righe.filter(r => !inAttesa(r) && !r.promemoria_at && intCellulare(r.cliente)).length;
    const inviati = righe.filter(r => !inAttesa(r) && r.promemoria_at).length;
    const daConfermare = righe.filter(r => r.esito === '?').length;
    const nonRisponde = righe.filter(r => r.esito === 'NR').length;
    const senzaCell = righe.filter(r => !inAttesa(r) && !r.promemoria_at && !intCellulare(r.cliente)).length;
    if (mini) {
        mini.classList.remove('hidden');
        mini.classList.toggle('da-inviare', daInviare > 0);
        const num = document.getElementById('int-pm-mini-num');
        num.textContent = daInviare;
        num.classList.toggle('hidden', !daInviare);
        mini.title = 'Promemoria clienti: ' + (daInviare ? daInviare + ' da inviare' : 'niente da inviare');
    }
    // Etichetta: "tutti inviati" SOLO se davvero tutti sono stati inviati
    let stato;
    if (inviati === righe.length) stato = 'tutti inviati';
    else stato = [daInviare ? daInviare + ' da inviare' : '', daConfermare ? daConfermare + ' da confermare (?)' : '',
        nonRisponde ? nonRisponde + ' NR' : '', senzaCell ? senzaCell + ' senza cellulare' : '', inviati ? inviati + ' inviat' + (inviati === 1 ? 'o' : 'i') : '']
        .filter(Boolean).join(' &middot; ');
    const d = intDaIso(giorno);
    const giornoTxt = INT_GIORNI_LUNGHI[(d.getDay() + 6) % 7] + ' ' + d.getDate() + ' ' + INT_MESI[d.getMonth()];
    document.getElementById('int-promemoria-titolo').innerHTML =
        '&#128242; Promemoria clienti &middot; ' + giornoTxt +
        ' <span class="int-tag ' + (daInviare ? 'int-tag-pm' : '') + '">' + stato + '</span>';

    document.getElementById('int-promemoria-lista').innerHTML = righe.map(r => {
        let azione;
        let classe = '';
        if (r.esito === '?') { azione = '<span class="int-pm-stato">&#10067; Da confermare (esito ?)</span>'; classe = 'attesa'; }
        else if (r.esito === 'NR') { azione = '<span class="int-pm-stato">&#128245; Non risponde (NR)</span>'; classe = 'attesa'; }
        else if (r.promemoria_at) {
            azione = '<span class="int-pm-stato">' + intStatoPromemoria(r) + '</span>' +
                (intCellulare(r.cliente) ? '<button type="button" class="int-btn-piccolo grigio" onclick="intInviaPromemoria(' + r.id + ')">Di nuovo</button>' : '');
            classe = 'inviato';
        } else if (!intCellulare(r.cliente)) { azione = '<span class="int-pm-stato">&#9888;&#65039; Manca il cellulare nel campo Cliente</span>'; classe = 'senza'; }
        else azione = '<button type="button" class="int-btn-whatsapp" onclick="intInviaPromemoria(' + r.id + ')">&#128242; Invia promemoria</button>';
        return '<div class="int-pm-riga ' + classe + '">' +
            '<div class="int-pm-info"><strong>' + intEsc(r.ora || (r.turno === 'P' ? 'POM.' : 'MAT.')) + '</strong> &middot; ' +
            intEsc(intNomeTecnico(r.tecnico_id)) + (r.tipo ? ' &middot; ' + intEsc(r.tipo) : '') +
            '<br>' + intClienteHtml(r) + ' ' + intMeteoBadge(r) + '</div>' +
            '<div class="int-pm-azione">' + azione + '</div></div>';
    }).join('');

    if (intPromemoriaAperto === null) box.open = daInviare > 0;
    box.classList.remove('hidden');
}

// ---------- Meteo (MET Norway, tramite la funzione organizzazione-interventi) ----------
let intMeteo = {};          // id intervento -> { loc, stato: PIOGGIA/DEBOLE/OK/ND, mm, icona, nota }
let intMeteoChiesto = {};   // id -> { firma, t } per non richiedere di continuo
let intMeteoInCorso = false;

function intRigheMeteo() {
    const oggi = intOggi();
    const limite = intPiuGiorni(oggi, 9);
    const viste = {};
    return Object.values(intDati).concat(intPromemoriaRighe).filter(r => {
        if (!r || viste[r.id] || !intHaContenuto(r) || r.esito === 'NO' || r.tipo === 'TEL' || r.data < oggi || r.data > limite) return false;
        viste[r.id] = true;
        return true;
    });
}

async function intCaricaMeteo() {
    if (intMeteoInCorso) return;
    const adesso = Date.now();
    const daChiedere = intRigheMeteo().filter(r => {
        const f = intMeteoChiesto[r.id];
        return !f || f.firma !== (r.cliente + '|' + r.data + '|' + r.turno) || adesso - f.t > 30 * 60 * 1000;
    });
    if (!daChiedere.length) return;
    intMeteoInCorso = true;
    try {
        const { data, error } = await supabaseClient.functions.invoke('organizzazione-interventi', {
            body: { azione: 'meteo', righe: daChiedere.map(r => ({ id: r.id, cliente: r.cliente, data: r.data, turno: r.turno })) }
        });
        if (error || !data || !data.ok) { console.log('Meteo non disponibile:', error || data); return; }
        daChiedere.forEach(r => { intMeteoChiesto[r.id] = { firma: r.cliente + '|' + r.data + '|' + r.turno, t: adesso }; });
        Object.keys(data.meteo || {}).forEach(id => { intMeteo[id] = data.meteo[id]; });
        if (intSettimana) intRender();
        intRenderPromemoria();
    } catch (err) {
        console.log('Meteo non disponibile:', err);
    } finally {
        intMeteoInCorso = false;
    }
}

function intMeteoBadge(r) {
    const m = r && intMeteo[r.id];
    if (!m || m.stato === 'ND' || !m.icona || !intHaContenuto(r) || r.esito === 'NO') return '';
    const classe = m.stato === 'PIOGGIA' ? 'pioggia' : (m.stato === 'DEBOLE' ? 'debole' : 'ok');
    const mm = (m.stato === 'PIOGGIA' || m.stato === 'DEBOLE') ? ' ' + String(m.mm).replace('.', ',') + ' mm' : '';
    const descr = m.stato === 'PIOGGIA' ? 'PIOGGIA prevista' : (m.stato === 'DEBOLE' ? 'pioggia debole possibile' : 'niente pioggia');
    return '<span class="int-meteo ' + classe + '" title="' + intEsc((m.loc || '') + ': ' + descr + ' (' + INT_TURNI[r.turno] + ') - MET Norway') + '">' +
        m.icona + mm + '</span>';
}

// C'e' pioggia prevista su qualche intervento di quel giorno (di un tecnico o di tutti)?
function intPioggiaNelGiorno(data, tid) {
    return Object.values(intDati).some(r => r.data === data && (!tid || r.tecnico_id === tid) &&
        intHaContenuto(r) && r.esito !== 'NO' && intMeteo[r.id] && intMeteo[r.id].stato === 'PIOGGIA');
}

// ========================================
// TELEGRAM (gruppo "Interventi esterni") - pulsante "Invia a Telegram"
// ----------------------------------------
// Le modifiche NON partono da sole: si accumulano. Il pulsante mostra quante
// sono e, premendolo, la funzione Supabase "notifica-interventi" confronta il
// planning (da oggi in avanti) con quanto gia' mandato (tabella interventi_inviati)
// e manda UN riepilogo con lo stato finale delle righe.
// Il messaggio e' raggruppato per tecnico: "Interventi aggiunti per ...", "modificati" (ora / tipo / cliente),
// "riprogrammati" (tolto l'esito NO), "cancellati" (esito NO oppure riga svuotata).
// Esito "?" (cliente non ancora chiamato) e NR (non risponde, 6/11/2026): la riga resta in attesa
// e parte quando l'esito cambia (es. NR -> OK).
// NON generano avvisi: colori, esito OK, giorni gia' passati.
// Telefonate (tipo TEL) chiuse con OK: messaggio "Chiamata eseguita" che parte da solo (vedi intSalvaChiamata).
// La stessa regola e' scritta anche in supabase/notifica-interventi.ts: se si cambia, cambiarla in tutti e due.
// ========================================
const INT_CAMPI_NOTIFICA = [
    { campo: 'ora', etichetta: 'ora' },
    { campo: 'tipo', etichetta: 'tipo' },
    { campo: 'cliente', etichetta: 'cliente' }
];
const INT_ETICHETTE_EVENTO = {
    NUOVO: 'AGGIUNTO',
    MODIFICA: 'MODIFICATO',
    RIPRISTINATO: 'RIPROGRAMMATO',
    ANNULLATO: 'CANCELLATO',
    RIMOSSO: 'CANCELLATO',
    FURGONE: 'FURGONE'
};
let intDaInviare = [];          // modifiche in attesa di essere mandate
let intContaTimer = null;

// Riga in attesa: esito "?" (cliente da chiamare) o NR (non risponde). Non va su Telegram finche' l'esito non cambia.
// Stessa regola in supabase/notifica-interventi.ts (inAttesa).
function intInAttesa(r) {
    return intHaContenuto(r) && (r.esito === '?' || r.esito === 'NR');
}

function intTipoEvento(prima, dopo) {
    const haPrima = intHaContenuto(prima);
    const haDopo = intHaContenuto(dopo);
    if (!haPrima && !haDopo) return null;
    if (!haPrima) return dopo.esito === 'NO' ? null : 'NUOVO';
    if (!haDopo) return prima.esito === 'NO' ? null : 'RIMOSSO';
    if (dopo.esito === 'NO' && prima.esito !== 'NO') return 'ANNULLATO';
    if (prima.esito === 'NO' && dopo.esito !== 'NO') return 'RIPRISTINATO';
    if (dopo.esito === 'NO') return null;
    const cambiato = INT_CAMPI_NOTIFICA.some(c => (prima[c.campo] || '') !== (dopo[c.campo] || ''));
    return cambiato ? 'MODIFICA' : null;
}

// Calcola le modifiche in attesa (stessa logica della funzione Supabase)
async function intCalcolaDaInviare() {
    const oggi = intOggi();
    const campi = 'tecnico_id, data, turno, posizione, ora, tipo, esito, cliente';
    const [att, inv] = await Promise.all([
        intLeggiTutti(() => supabaseClient.from('interventi').select(campi).gte('data', oggi).order('id')),
        intLeggiTutti(() => supabaseClient.from('interventi_inviati').select(campi).gte('data', oggi).order('data'))
    ]);
    if (att.error || inv.error) return { errore: att.error || inv.error };
    const mappaAtt = {};
    (att.data || []).forEach(r => { mappaAtt[intChiave(r.tecnico_id, r.data, r.turno, r.posizione)] = r; });
    const mappaInv = {};
    (inv.data || []).forEach(r => { mappaInv[intChiave(r.tecnico_id, r.data, r.turno, r.posizione)] = r; });
    const elenco = [];
    let inAttesa = 0;
    new Set(Object.keys(mappaAtt).concat(Object.keys(mappaInv))).forEach(k => {
        const prima = mappaInv[k];
        const dopo = mappaAtt[k];
        // Esito "?" (cliente non ancora chiamato) o NR (non risponde): resta in attesa, non si manda
        if (intInAttesa(dopo)) { inAttesa++; return; }
        const tipo = intTipoEvento(prima, dopo);
        if (tipo) elenco.push({ tipo: tipo, riga: intHaContenuto(dopo) ? dopo : prima });
    });
    // Furgoni cambiati (v8.2.0)
    (await intFurDaInviare(oggi)).forEach(e => elenco.push(e));
    elenco.sort((a, b) => a.riga.data.localeCompare(b.riga.data) || a.riga.turno.localeCompare(b.riga.turno) || a.riga.posizione - b.riga.posizione);
    return { elenco: elenco, inAttesa: inAttesa };
}

// Aggiorna il numerino sui pulsanti "Invia a Telegram" (con un piccolo ritardo per non ripetere le letture)
function intAggiornaDaInviare() {
    const pulsanti = document.querySelectorAll('.int-btn-invia');
    pulsanti.forEach(b => b.classList.toggle('hidden', !intPuoModificare()));
    if (!intPuoModificare()) return;
    clearTimeout(intContaTimer);
    intContaTimer = setTimeout(async () => {
        const ris = await intCalcolaDaInviare();
        if (ris.errore) {
            // Tabella non ancora creata (script interventi-telegram-setup.sql): pulsante nascosto
            console.log('Conteggio modifiche da inviare non disponibile:', ris.errore);
            pulsanti.forEach(b => b.classList.add('hidden'));
            return;
        }
        intDaInviare = ris.elenco;
        const n = intDaInviare.length;
        pulsanti.forEach(b => {
            // Pulsante compatto del telefono: solo icona + numerino
            if (b.classList.contains('int-mini')) b.innerHTML = '&#128232;' + (n ? '<span class="int-mini-num">' + n + '</span>' : '');
            else b.innerHTML = '&#128232; Invia a Telegram' + (n ? ' <span class="int-invia-num">' + n + '</span>' : '');
            b.classList.toggle('da-inviare', n > 0);
            b.title = (n ? n + (n === 1 ? ' modifica da inviare' : ' modifiche da inviare') : 'Nessuna modifica da inviare') +
                (ris.inAttesa ? ' - ' + ris.inAttesa + ' in attesa (esito ? o NR)' : '');
        });
    }, 300);
}

async function intInviaTelegram() {
    if (!intPuoModificare()) return;
    const ris = await intCalcolaDaInviare();
    if (ris.errore) { intErrore(ris.errore, 'controllo modifiche da inviare'); return; }
    const elenco = ris.elenco;
    if (elenco.length === 0) {
        showCustomAlert('Nessuna modifica da inviare: il gruppo Telegram &egrave; gi&agrave; aggiornato.' +
            (ris.inAttesa ? '<br><br>' + ris.inAttesa + (ris.inAttesa === 1 ? ' riga &egrave;' : ' righe sono') +
                ' in attesa con esito <strong>?</strong> o <strong>NR</strong>: partiranno quando cambi l\'esito.' : ''),
            'Invia a Telegram', '&#9989;');
        intAggiornaDaInviare();
        return;
    }

    // Anteprima nella conferma (max 15 righe)
    const righe = elenco.slice(0, 15).map(e => {
        const d = intDaIso(e.riga.data);
        return '- ' + INT_ETICHETTE_EVENTO[e.tipo] + ': ' + INT_GIORNI[(d.getDay() + 6) % 7] + ' ' + d.getDate() + ' ' +
            intNomeTecnico(e.riga.tecnico_id) + ' ' + (e.riga.ora || '') + ' ' + (e.riga.cliente || '');
    });
    if (elenco.length > 15) righe.push('... e altre ' + (elenco.length - 15));
    if (ris.inAttesa) righe.push('\n(' + ris.inAttesa + ' in attesa con esito ? o NR: non vengono inviate)');
    if (!window.confirm('Inviare al gruppo Telegram "Interventi esterni" ' + elenco.length +
        (elenco.length === 1 ? ' modifica' : ' modifiche') + '?\n\n' + righe.join('\n'))) {
        return;
    }

    const pulsanti = document.querySelectorAll('.int-btn-invia');
    pulsanti.forEach(b => { b.disabled = true; b.innerHTML = '&#8987; Invio...'; });
    try {
        const { data, error } = await supabaseClient.functions.invoke('notifica-interventi', {
            body: { invia: true, iniziali: intIniziali() }
        });
        if (!error && data && data.ok) {
            showCustomAlert('Riepilogo inviato nel gruppo Telegram (' + data.inviati + (data.inviati === 1 ? ' modifica' : ' modifiche') + ').',
                'Invia a Telegram', '&#9989;');
        } else {
            await intMostraErroreTelegram(data, error);
        }
    } finally {
        pulsanti.forEach(b => { b.disabled = false; });
        intAggiornaDaInviare();
    }
}

function intIniziali() {
    try {
        return (typeof userInitials !== 'undefined' && userInitials[loggedInUserEmail]) || '';
    } catch (e) {
        return '';
    }
}

async function intMostraErroreTelegram(data, error) {
    let dettaglio = (data && data.errore) || '';
    if (!dettaglio && error && error.context && typeof error.context.json === 'function') {
        try { dettaglio = (await error.context.json()).errore || ''; } catch (e) { /* ignora */ }
    }
    showCustomAlert(
        'Il messaggio non &egrave; partito.<br><small>' + intEsc(dettaglio || (error && error.message) || '') + '</small><br><br>' +
        'Controlla su Supabase che la funzione <strong>notifica-interventi</strong> sia pubblicata (con &quot;Verify JWT&quot; spento) ' +
        'e che i secrets <strong>TELEGRAM_BOT_TOKEN_INTERVENTI</strong> e <strong>TELEGRAM_CHAT_ID_INTERVENTI</strong> siano giusti.',
        'Telegram non configurato', '&#9888;&#65039;'
    );
}

async function intProvaTelegram() {
    const btn = document.getElementById('int-btn-prova-telegram');
    if (btn) btn.disabled = true;
    try {
        const { data, error } = await supabaseClient.functions.invoke('notifica-interventi', {
            body: { prova: true, iniziali: intIniziali() }
        });
        if (!error && data && data.ok) {
            showCustomAlert('Messaggio di prova inviato nel gruppo Telegram &quot;Interventi esterni&quot;.', 'Telegram', '&#9989;');
        } else {
            await intMostraErroreTelegram(data, error);
        }
    } finally {
        if (btn) btn.disabled = false;
    }
}

// ========================================
// ARCHIVIO DI FINE ANNO (solo admin)
// ----------------------------------------
// 1. scarica un Excel con tutti gli interventi dell'anno scelto
// 2. dopo la conferma (scrivendo l'anno) li cancella dal server
// L'anno = settimane il cui lunedi' cade nell'anno (es. 28 dic - 2 gen sta nell'anno vecchio).
// ========================================
const INT_EXCELJS_URL = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
const INT_COLORI_EXCEL = { ROSSO: 'FFEF4444', GIALLO: 'FFFDE047', VERDE: 'FF86EFAC', BLU: 'FF93C5FD' };

function intCaricaExcelJS() {
    return new Promise((resolve, reject) => {
        if (window.ExcelJS) return resolve(window.ExcelJS);
        const script = document.createElement('script');
        script.src = INT_EXCELJS_URL;
        script.onload = () => window.ExcelJS ? resolve(window.ExcelJS) : reject(new Error('ExcelJS non disponibile'));
        script.onerror = () => reject(new Error('Impossibile caricare ExcelJS'));
        document.head.appendChild(script);
    });
}

function intScaricaBlob(blob, nome) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nome;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
}

const INT_COLONNE_ARCHIVIO = [
    { titolo: 'SETTIMANA', larghezza: 34 },
    { titolo: 'DATA', larghezza: 12 },
    { titolo: 'GIORNO', larghezza: 8 },
    { titolo: 'TECNICO', larghezza: 22 },
    { titolo: 'TURNO', larghezza: 12 },
    { titolo: 'RIGA', larghezza: 6 },
    { titolo: 'ORA', larghezza: 12 },
    { titolo: 'TIPO', larghezza: 8 },
    { titolo: 'ESITO', larghezza: 8 },
    { titolo: 'CLIENTE', larghezza: 50 },
    { titolo: 'COLORE', larghezza: 10 },
    { titolo: 'TELEFONATA', larghezza: 50 }
];

function intRigheArchivio(interventi, tecnici) {
    const perId = {};
    tecnici.forEach(t => { perId[t.id] = t; });
    const ordineTec = id => (perId[id] ? (perId[id].ordine || 0) : 999);
    return interventi.slice().sort((a, b) =>
        a.data.localeCompare(b.data) ||
        ordineTec(a.tecnico_id) - ordineTec(b.tecnico_id) ||
        a.turno.localeCompare(b.turno) ||
        a.posizione - b.posizione
    ).map(r => {
        const d = intDaIso(r.data);
        const lun = intLunediDi(r.data);
        return {
            valori: [
                intEtichettaSettimana(lun) + ' ' + intDaIso(lun).getFullYear(),
                intPad(d.getDate()) + '/' + intPad(d.getMonth() + 1) + '/' + d.getFullYear(),
                INT_GIORNI[(d.getDay() + 6) % 7],
                perId[r.tecnico_id] ? perId[r.tecnico_id].nome : ('TECNICO ' + r.tecnico_id),
                r.turno === 'M' ? 'MATTINA' : 'POMERIGGIO',
                r.posizione,
                r.ora || '',
                r.tipo || '',
                r.esito || '',
                r.cliente || '',
                r.colore || '',
                [r.chiamata_tentativi ? String(r.chiamata_tentativi).replace(/\n/g, ' / ') : '', r.chiamata_note || ''].filter(Boolean).join(' - ')
            ],
            colore: r.colore
        };
    });
}

async function intCreaExcelArchivio(righe, anno) {
    try {
        const ExcelJS = await intCaricaExcelJS();
        const wb = new ExcelJS.Workbook();
        wb.creator = 'AGRIDESK';
        const ws = wb.addWorksheet('INTERVENTI ' + anno, { views: [{ state: 'frozen', ySplit: 1 }] });
        ws.columns = INT_COLONNE_ARCHIVIO.map(c => ({ header: c.titolo, width: c.larghezza }));
        const testa = ws.getRow(1);
        testa.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        testa.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4D6A3B' } };
        righe.forEach(r => {
            const riga = ws.addRow(r.valori);
            if (r.colore && INT_COLORI_EXCEL[r.colore]) {
                riga.eachCell({ includeEmpty: true }, cella => {
                    cella.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: INT_COLORI_EXCEL[r.colore] } };
                });
            }
            if (r.valori[8] === 'NO') riga.font = { strike: true };
        });
        ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: INT_COLONNE_ARCHIVIO.length } };
        const buffer = await wb.xlsx.writeBuffer();
        return new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    } catch (err) {
        // Riserva: file semplice senza colori (SheetJS, gia' caricato dall'app)
        console.log('ExcelJS non disponibile, uso il file semplice:', err);
        const dati = [INT_COLONNE_ARCHIVIO.map(c => c.titolo)].concat(righe.map(r => r.valori));
        const ws = XLSX.utils.aoa_to_sheet(dati);
        ws['!cols'] = INT_COLONNE_ARCHIVIO.map(c => ({ wch: c.larghezza }));
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'INTERVENTI ' + anno);
        const buffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
        return new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    }
}

async function intArchiviaAnno() {
    if (currentUserRole !== 'admin') return;
    const anno = intAnno;
    const settimane = intSettimaneAnno(anno);
    if (settimane.length === 0) {
        showCustomAlert('Nessuna settimana da archiviare per il ' + anno + '.', 'Archivia anno');
        return;
    }
    const da = settimane[0];
    const a = intPiuGiorni(settimane[settimane.length - 1], 5);

    if (intOggi() <= a && !window.confirm(
        'Il ' + anno + ' non \u00E8 ancora finito (ultima settimana fino al ' + a.split('-').reverse().join('/') + ').\n\n' +
        'Vuoi archiviarlo lo stesso?')) {
        return;
    }

    const btn = document.getElementById('int-btn-archivia');
    const testoBtn = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.innerHTML = '&#8987; Preparazione...'; }
    try {
        const [resInt, resTec] = await Promise.all([
            intLeggiTutti(() => supabaseClient.from('interventi').select('*')
                .gte('data', da).lte('data', a).order('id')),
            supabaseClient.from('tecnici').select('*')
        ]);
        if (resInt.error || resTec.error) { intErrore(resInt.error || resTec.error, 'lettura anno'); return; }
        const interventi = resInt.data || [];
        if (interventi.length === 0) {
            showCustomAlert('Nel ' + anno + ' non ci sono interventi sul server: niente da archiviare.', 'Archivia anno');
            return;
        }

        // 1. Excel
        const righe = intRigheArchivio(interventi, resTec.data || []);
        const blob = await intCreaExcelArchivio(righe, anno);
        intScaricaBlob(blob, 'INTERVENTI_ESTERNI_' + anno + '.xlsx');

        await showCustomAlert(
            'Ho scaricato <strong>INTERVENTI_ESTERNI_' + anno + '.xlsx</strong> (' + righe.length + ' righe).<br><br>' +
            'Prima di continuare <strong>aprilo e controlla</strong> che sia completo, poi salvalo dove tieni l\'archivio.<br>' +
            'Dopo l\'OK ti chieder&ograve; se svuotare il server.',
            'Archivio ' + anno, '&#128230;');

        // 2. Svuota (conferma scrivendo l'anno)
        const conferma = window.prompt(
            'ATTENZIONE: verranno CANCELLATI dal server tutti gli interventi del ' + anno +
            ' (' + interventi.length + ' righe). Non si possono recuperare dall\'app.\n\n' +
            'Hai controllato il file Excel? Per confermare scrivi ' + anno + ':');
        if (conferma === null || conferma.trim() !== String(anno)) {
            showCustomAlert('Server NON svuotato. Il file Excel resta comunque scaricato.', 'Archivio ' + anno);
            return;
        }

        const canc = await supabaseClient.from('interventi').delete().gte('data', da).lte('data', a);
        if (canc.error) { intErrore(canc.error, 'svuotamento anno'); return; }
        const cancExtra = await supabaseClient.from('interventi_settimana_tecnici').delete()
            .gte('settimana', da).lte('settimana', settimane[settimane.length - 1]);
        if (cancExtra.error) console.log('Pulizia tecnici della settimana non riuscita:', cancExtra.error);
        const cancInviati = await supabaseClient.from('interventi_inviati').delete().gte('data', da).lte('data', a);
        if (cancInviati.error) console.log('Pulizia avvisi inviati non riuscita:', cancInviati.error);

        await showCustomAlert('Anno ' + anno + ' archiviato e server svuotato.', 'Archivio ' + anno, '&#9989;');
        await intCaricaElenco();
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = testoBtn; }
    }
}

// ========================================
// FUNZIONI USATE DALL'HTML (onclick)
// ========================================
window.intProvaTelegram = intProvaTelegram;
window.intInviaTelegram = intInviaTelegram;
window.intImpostaUtente = intImpostaUtente;
window.intInviaPromemoria = intInviaPromemoria;
window.intArchiviaAnno = intArchiviaAnno;
window.openInterventiEsterni = openInterventiEsterni;
window.intMostraElenco = intMostraElenco;
window.intCambiaAnno = intCambiaAnno;
window.intApriSettimana = intApriSettimana;
window.intSpostaSettimana = intSpostaSettimana;
window.intVaiOggi = intVaiOggi;
window.intScegliGiorno = intScegliGiorno;
window.intClickRiga = intClickRiga;
window.intApriInfo = intApriInfo;
window.intChiudiInfo = intChiudiInfo;
window.intApriChiamata = intApriChiamata;
window.intChiudiChiamata = intChiudiChiamata;
window.intChiamataScegli = intChiamataScegli;
window.intSalvaChiamata = intSalvaChiamata;
window.intScegliPennello = intScegliPennello;
window.intApriModifica = intApriModifica;
window.intChiudiModifica = intChiudiModifica;
window.intSuggerisciRichieste = intSuggerisciRichieste;
window.intApriPromemoriaMobile = intApriPromemoriaMobile;
window.intNascondiSuggRichieste = intNascondiSuggRichieste;
window.intScegliRichiesta = intScegliRichiesta;
window.intScollegaRichiesta = intScollegaRichiesta;
window.intSelezionaScelta = intSelezionaScelta;
window.intSalvaModifica = intSalvaModifica;
window.intSvuotaRiga = intSvuotaRiga;
window.intApriColora = intApriColora;
window.intChiudiColora = intChiudiColora;
window.intScegliParte = intScegliParte;
window.intApplicaColora = intApplicaColora;
window.intApriTecnici = intApriTecnici;
window.intChiudiTecnici = intChiudiTecnici;
window.intRinominaTecnico = intRinominaTecnico;
window.intImpostaFisso = intImpostaFisso;
window.intImpostaAttivo = intImpostaAttivo;
window.intImpostaInSettimana = intImpostaInSettimana;
window.intAggiungiTecnico = intAggiungiTecnico;

// ========================================
// FURGONI NEL PLANNING (v8.2.0)
// ----------------------------------------
// Per ogni tecnico, giorno e mezza giornata (M / P) si sceglie con che furgone esce
// (tabella interventi_furgoni, script supabase/interventi-furgoni.sql).
// Lo scelgono admin e operatori; i tecnici lo vedono soltanto.
// Lo stesso furgone non puo' andare a due tecnici nella stessa mezza giornata (controllo qui e nel database).
// Sul furgone: triangolino con il numero di ricambi sotto scorta (dal Magazzino esterno mezzi).
// Nella finestra del furgone: i modelli trovati negli interventi del giorno (campo cliente e note
// della richiesta agganciata) con quanti ricambi compatibili ha ogni furgone ("HRM1500: CITROEN 12 - FORD 5").
// Il furgone parte anche nel riepilogo "Invia a Telegram".
// Se lo script SQL non e' stato eseguito la funzione resta nascosta e il planning funziona come prima.
// ========================================
let intFurAttivi = false;        // tabelle presenti?
let intFurgoni = [];             // [{ id, nome, ordine }]
let intFurDati = {};             // "tecnico|data|turno" -> furgone_id
let intFurRicambi = [];          // [{ id, marca, modelli, codice, descrizione, unita, q: { furgone_id: { q, s } } }]
let intFurCtx = null;            // { tid, data } della finestra aperta

function intFurChiave(tid, data, turno) { return tid + '|' + data + '|' + turno; }
function intFurNome(id) { const f = intFurgoni.find(x => x.id === id); return f ? f.nome : ''; }
function intFurCorto(id) { return intFurNome(id).slice(0, 3); }
function intFurNorm(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
function intFurQ(n) {
    const v = Number(n) || 0;
    return Number.isInteger(v) ? String(v) : v.toFixed(2).replace('.', ',').replace(/,?0+$/, '');
}

async function intFurCarica(lun, sab) {
    try {
        const [f, d, s] = await Promise.all([
            supabaseClient.from('mezzi_furgoni').select('id, nome, ordine, attivo').order('ordine').order('nome'),
            supabaseClient.from('interventi_furgoni').select('data, turno, tecnico_id, furgone_id').gte('data', lun).lte('data', sab),
            supabaseClient.rpc('mezzi_stato_planning')
        ]);
        if (f.error || d.error) throw (f.error || d.error);
        intFurgoni = (f.data || []).filter(x => x.attivo !== false);
        intFurDati = {};
        (d.data || []).forEach(r => { intFurDati[intFurChiave(r.tecnico_id, r.data, r.turno)] = r.furgone_id; });
        const mappa = {};
        if (!s.error) {
            (s.data || []).forEach(x => {
                if (!mappa[x.ricambio_id]) {
                    mappa[x.ricambio_id] = { id: x.ricambio_id, marca: x.marca, modelli: x.modelli, codice: x.codice,
                        descrizione: x.descrizione, unita: x.unita, q: {} };
                }
                mappa[x.ricambio_id].q[x.furgone_id] = { q: Number(x.quantita) || 0, s: Number(x.soglia) || 0 };
            });
        } else {
            console.log('Stato furgoni non disponibile:', s.error);
        }
        intFurRicambi = Object.values(mappa);
        intFurAttivi = intFurgoni.length > 0;
    } catch (err) {
        // Script supabase/interventi-furgoni.sql non ancora eseguito: niente furgoni nel planning
        console.log('Furgoni nel planning non disponibili:', err);
        intFurAttivi = false;
        intFurDati = {};
    }
}

// Ricambi sotto scorta in un furgone (soglia impostata e quantita' arrivata alla soglia)
function intFurSottoScorta(fid) {
    return intFurRicambi.filter(r => r.q[fid] && r.q[fid].s > 0 && r.q[fid].q <= r.q[fid].s);
}

// Tecnico che ha gia' quel furgone nella stessa mezza giornata (escluso tid)
function intFurOccupatoDa(fid, data, turno, tid) {
    const t = intTecnici.find(x => x.id !== tid && intFurDati[intFurChiave(x.id, data, turno)] === fid);
    return t || null;
}

// Segnalino nella cella del giorno (PC) - M e P uguali = uno solo
function intFurHtmlGiorno(tid, data) {
    if (!intFurAttivi) return '';
    const m = intFurDati[intFurChiave(tid, data, 'M')];
    const p = intFurDati[intFurChiave(tid, data, 'P')];
    const modificabile = intPuoModificare();
    if (!m && !p && !modificabile) return '';
    const click = ' onclick="event.stopPropagation(); intApriFurgone(' + tid + ',\'' + data + '\')"';
    const chip = (turno, fid) => {
        const n = intFurSottoScorta(fid).length;
        return '<span class="int-fur-chip" title="' + intEsc((turno ? INT_TURNI[turno] + ': ' : 'Tutto il giorno: ') + intFurNome(fid)) +
            (n ? ' - ' + n + ' ricambi sotto scorta' : '') + '">' + (turno ? turno + ' ' : '') + intEsc(intFurCorto(fid)) +
            (n ? '<span class="int-fur-avviso">' + n + '</span>' : '') + '</span>';
    };
    let html = '';
    if (m && m === p) html = chip('', m);
    else html = (m ? chip('M', m) : '') + (p ? chip('P', p) : '');
    if (!html) html = '<span class="int-fur-chip vuoto" title="Scegli il furgone">&#128656;+</span>';
    return '<span class="int-fur-giorno"' + click + '>' + html + '</span>';
}

// Segnalino accanto a "Mattina" / "Pomeriggio" (telefono)
function intFurHtmlTurno(tid, data, turno) {
    if (!intFurAttivi) return '';
    const fid = intFurDati[intFurChiave(tid, data, turno)];
    if (!fid && !intPuoModificare()) return '';
    const n = fid ? intFurSottoScorta(fid).length : 0;
    return '<button type="button" class="int-fur-m' + (fid ? '' : ' vuoto') + '" onclick="event.stopPropagation(); intApriFurgone(' + tid + ',\'' + data + '\')">' +
        '&#128656; ' + (fid ? intEsc(intFurNome(fid)) : 'scegli furgone') +
        (n ? ' <span class="int-fur-avviso" title="Ricambi sotto scorta">&#9888;&#65039; ' + n + '</span>' : '') + '</button>';
}

// ---------- Modelli scritti negli interventi del giorno ----------
// Testo del giorno: campo cliente + cliente e note della richiesta agganciata
function intFurTestoGiorno(tid, data) {
    const pezzi = [];
    ['M', 'P'].forEach(turno => {
        for (let pos = 1; pos <= 4; pos++) {
            const r = intDati[intChiave(tid, data, turno, pos)];
            if (!intHaContenuto(r) || r.esito === 'NO') continue;
            pezzi.push(r.cliente || '');
            const ric = r.richiesta_id ? intRichiesteMappa[r.richiesta_id] : null;
            if (ric) pezzi.push(ric.note || '', ric.tipo || '');
        }
    });
    return pezzi.join(' ');
}

function intFurUniversale(m) { return /^TUTT[IE]\b/i.test(String(m).trim()); }
function intFurModelliRicambio(r) {
    return String(r.modelli || '').split(',').map(x => x.trim()).filter(x => x && !intFurUniversale(x));
}

// Modelli conosciuti (dai ricambi dei furgoni) trovati nel testo: i piu' lunghi vincono ("HRM1500" batte "HRM150")
function intFurModelliTrovati(testo) {
    const parole = String(testo || '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
    const tutto = intFurNorm(testo);
    if (!tutto) return [];
    const conosciuti = {};
    intFurRicambi.forEach(r => intFurModelliRicambio(r).forEach(m => {
        const n = intFurNorm(m);
        if (n.length >= 3 && !conosciuti[n]) conosciuti[n] = { nome: m.toUpperCase(), marca: String(r.marca || '').toUpperCase() };
    }));
    const trovati = Object.keys(conosciuti).filter(n =>
        // modello con numeri (es. HRM1500, anche scritto "HRM 1500"): basta trovarlo nel testo;
        // senza numeri (es. "MIIMO"): deve essere una parola intera
        (/\d/.test(n) && n.length >= 4) ? tutto.indexOf(n) !== -1 : parole.indexOf(n) !== -1);
    return trovati
        .filter(n => !trovati.some(a => a !== n && a.length > n.length && a.indexOf(n) !== -1))
        .map(n => ({ norm: n, nome: conosciuti[n].nome, marca: conosciuti[n].marca }));
}

// Ricambi compatibili con un modello (anche quelli "TUTTI" della stessa marca), con la quantita' per furgone
function intFurCompatibili(modello) {
    return intFurRicambi.filter(r => {
        const mod = String(r.modelli || '').split(',').map(x => x.trim()).filter(Boolean);
        if (mod.some(x => !intFurUniversale(x) && intFurNorm(x) === modello.norm)) return true;
        return mod.some(intFurUniversale) && intFurNorm(r.marca) && intFurNorm(r.marca) === intFurNorm(modello.marca);
    });
}

// ---------- Finestra del furgone ----------
function intApriFurgone(tid, data) {
    if (!intFurAttivi) return;
    intFurCtx = { tid: tid, data: data };
    intFurRender();
    document.getElementById('int-furgone-modal').classList.remove('hidden');
}

function intChiudiFurgone() {
    document.getElementById('int-furgone-modal').classList.add('hidden');
    intFurCtx = null;
}

function intFurRender() {
    if (!intFurCtx) return;
    const { tid, data } = intFurCtx;
    const modificabile = intPuoModificare();
    document.getElementById('int-furgone-dove').innerHTML = intDescrizioneCasella(tid, data, 'M', 0).replace(' &middot; MATTINA', '');

    let html = '';
    // Scelta del furgone: giornata intera, mattina, pomeriggio
    const righe = [['G', 'Tutto il giorno'], ['M', INT_TURNI.M], ['P', INT_TURNI.P]];
    righe.forEach(([parte, etichetta]) => {
        if (parte === 'G' && !modificabile) return;
        const turni = parte === 'G' ? ['M', 'P'] : [parte];
        const attuali = turni.map(t => intFurDati[intFurChiave(tid, data, t)] || null);
        const uguali = attuali.every(x => x === attuali[0]);
        const scelto = uguali ? attuali[0] : undefined;
        html += '<div class="int-fur-riga"><div class="int-fur-etichetta">' + etichetta + '</div><div class="int-scelte int-fur-scelte">';
        if (modificabile) {
            html += '<button type="button" class="' + (scelto === null ? 'attivo' : '') + '" onclick="intFurImposta(\'' + parte + '\', null)">Nessuno</button>';
            intFurgoni.forEach(f => {
                const occ = turni.map(t => intFurOccupatoDa(f.id, data, t, tid)).find(Boolean);
                const n = intFurSottoScorta(f.id).length;
                html += '<button type="button" class="' + (scelto === f.id ? 'attivo' : '') + (occ ? ' occupato' : '') + '"' +
                    (occ ? ' disabled title="Gi&agrave; assegnato a ' + intEsc(occ.nome) + '"' : '') +
                    ' onclick="intFurImposta(\'' + parte + '\', ' + f.id + ')">&#128656; ' + intEsc(f.nome) +
                    (n ? ' <span class="int-fur-avviso">' + n + '</span>' : '') +
                    (occ ? '<small>con ' + intEsc(occ.nome) + '</small>' : '') + '</button>';
            });
        } else {
            html += '<span class="int-fur-sola">' + (attuali[0] ? '&#128656; ' + intEsc(intFurNome(attuali[0])) : 'nessun furgone') + '</span>';
        }
        html += '</div></div>';
    });

    // Ricambi sotto scorta per furgone
    html += '<h4 class="int-fur-titolo">&#9888;&#65039; Ricambi sotto scorta</h4>';
    if (!intFurRicambi.length) {
        html += '<p class="int-nota">Nessun ricambio caricato nei furgoni (Magazzino esterno mezzi).</p>';
    } else {
        intFurgoni.forEach(f => {
            const sotto = intFurSottoScorta(f.id);
            html += '<details class="int-fur-elenco' + (sotto.length ? '' : ' vuoto') + '"><summary>&#128656; ' + intEsc(f.nome) + ': ' +
                (sotto.length ? '<strong>' + sotto.length + (sotto.length === 1 ? ' ricambio' : ' ricambi') + '</strong>' : 'nessuno') + '</summary>' +
                (sotto.length ? '<ul>' + sotto.map(r => '<li><strong>' + intEsc(r.codice || '') + '</strong> ' + intEsc(r.descrizione || '') +
                    ' <small>(' + intEsc(r.marca || '') + ')</small> &mdash; ' + intFurQ(r.q[f.id].q) + (r.unita === 'MT' ? ' m' : '') +
                    ' / scorta ' + intFurQ(r.q[f.id].s) + '</li>').join('') + '</ul>' : '') + '</details>';
        });
    }

    // Modelli trovati negli interventi del giorno
    const modelli = intFurModelliTrovati(intFurTestoGiorno(tid, data));
    html += '<h4 class="int-fur-titolo">&#128295; Modelli negli interventi del giorno</h4>';
    if (!modelli.length) {
        html += '<p class="int-nota">Nessun modello riconosciuto. Scrivilo nel campo cliente o nelle note della richiesta (es. HRM1500).</p>';
    } else {
        modelli.forEach(m => {
            const comp = intFurCompatibili(m);
            const conteggi = intFurgoni.map(f => intEsc(f.nome) + ' <strong>' + comp.filter(r => r.q[f.id] && r.q[f.id].q > 0).length + '</strong>');
            html += '<details class="int-fur-elenco"><summary>' + intEsc(m.nome) + ': ' + conteggi.join(' &middot; ') + '</summary>' +
                (comp.length ? '<table class="int-fur-tab"><thead><tr><th>RICAMBIO</th>' + intFurgoni.map(f => '<th>' + intEsc(intFurCorto(f.id)) + '</th>').join('') +
                    '</tr></thead><tbody>' + comp.map(r => '<tr><td><strong>' + intEsc(r.codice || '') + '</strong> ' + intEsc(r.descrizione || '') + '</td>' +
                    intFurgoni.map(f => {
                        const g = r.q[f.id];
                        const q = g ? g.q : 0;
                        return '<td class="' + (q > 0 ? (g.s > 0 && q <= g.s ? 'basso' : 'ok') : 'zero') + '">' + intFurQ(q) + '</td>';
                    }).join('') + '</tr>').join('') + '</tbody></table>' : '<p class="int-nota">Nessun ricambio compatibile nei furgoni.</p>') +
                '</details>';
        });
    }
    document.getElementById('int-furgone-corpo').innerHTML = html;
}

async function intFurImposta(parte, fid) {
    if (!intFurCtx || !intPuoModificare()) return;
    const { tid, data } = intFurCtx;
    const turni = parte === 'G' ? ['M', 'P'] : [parte];
    if (fid) {
        const occ = turni.map(t => intFurOccupatoDa(fid, data, t, tid)).find(Boolean);
        if (occ) {
            showCustomAlert('Il furgone <strong>' + intEsc(intFurNome(fid)) + '</strong> &egrave; gi&agrave; assegnato a <strong>' +
                intEsc(occ.nome) + '</strong> in quella mezza giornata.', 'Furgone occupato', '&#9888;&#65039;');
            return;
        }
    }
    try {
        if (fid) {
            const adesso = new Date().toISOString();
            const { error } = await supabaseClient.from('interventi_furgoni').upsert(turni.map(t => ({
                data: data, turno: t, tecnico_id: tid, furgone_id: fid, updated_at: adesso, updated_by: loggedInUserEmail || null
            })), { onConflict: 'data,turno,tecnico_id' });
            if (error) throw error;
        } else {
            const { error } = await supabaseClient.from('interventi_furgoni').delete()
                .eq('data', data).eq('tecnico_id', tid).in('turno', turni);
            if (error) throw error;
        }
        turni.forEach(t => {
            if (fid) intFurDati[intFurChiave(tid, data, t)] = fid;
            else delete intFurDati[intFurChiave(tid, data, t)];
        });
        intFurRender();
        intRender();
        intAggiornaDaInviare();
    } catch (err) {
        if (err && err.code === '23505') {
            showCustomAlert('Il furgone &egrave; appena stato assegnato a un altro tecnico in quella mezza giornata. Ricarico il planning.',
                'Furgone occupato', '&#9888;&#65039;');
            await intCaricaSettimana();
            intFurRender();
            return;
        }
        intErrore(err, 'scelta furgone');
    }
}

// Cambi dei furgoni da mandare su Telegram (stessa logica della funzione notifica-interventi)
async function intFurDaInviare(oggi) {
    if (!intFurAttivi) return [];
    const campi = 'data, turno, tecnico_id, furgone_id';
    const [att, inv] = await Promise.all([
        intLeggiTutti(() => supabaseClient.from('interventi_furgoni').select(campi).gte('data', oggi).order('data')),
        intLeggiTutti(() => supabaseClient.from('interventi_furgoni_inviati').select(campi).gte('data', oggi).order('data'))
    ]);
    if (att.error || inv.error) return [];
    const a = {};
    (att.data || []).forEach(r => { a[intFurChiave(r.tecnico_id, r.data, r.turno)] = r; });
    const b = {};
    (inv.data || []).forEach(r => { if (r.furgone_id) b[intFurChiave(r.tecnico_id, r.data, r.turno)] = r; });
    const elenco = [];
    new Set(Object.keys(a).concat(Object.keys(b))).forEach(k => {
        const prima = b[k] ? b[k].furgone_id : null;
        const dopo = a[k] ? a[k].furgone_id : null;
        if (prima === dopo) return;
        const rif = a[k] || b[k];
        elenco.push({ tipo: 'FURGONE', riga: { tecnico_id: rif.tecnico_id, data: rif.data, turno: rif.turno, posizione: 0,
            ora: '', cliente: dopo ? intFurNome(dopo) : 'NESSUN FURGONE' } });
    });
    return elenco;
}
