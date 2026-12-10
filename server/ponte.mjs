// ============================================================
// AGRIDESK - SERVIZIO PONTE SUL SERVER AZIENDALE (v1.9.0, dic 2026)
// ------------------------------------------------------------
// Va in C:\AGRIDESK\ponte\ insieme a config.json. Serve Node.js (22 o piu' recente). Nessun pacchetto da installare.
//
// Cosa fa (ogni minuto):
//   - chiede alla funzione Supabase "server-ponte" i PDF da salvare (ordini, buoni, rapportini)
//     e li salva in C:\AGRIDESK con le stesse cartelle di Google Drive:
//       C:\AGRIDESK\ORDINI CLIENTI\ORDINI CLIENTI 2026\ORDINE 0001-2026 ROSSI MARIO.pdf
//   - i PDF da togliere (documento cancellato o rinominato) NON li cancella: li sposta in
//       C:\AGRIDESK\_CESTINO\<data>\...
//   - ogni notte dopo le 2 fa il BACKUP di tutte le tabelle dell'app (funzione Supabase backup-dati):
//       C:\AGRIDESK\BACKUP AGRIDESK\AAAA-MM-GG\<tabella>.json + LEGGIMI.txt  (tiene gli ultimi 14 giorni)
//     Se il server era spento, il backup del giorno si fa appena il ponte riparte.
//     L'esito va a Supabase: alle 7 arriva il messaggio Telegram (OK / errori / non arrivato).
//   - SPORTELLO PDF nella rete dell'azienda (porta 8787): il pulsante "Apri dal server" dell'app apre qui
//     il PDF archiviato. Risponde solo a chi ha fatto il login nell'app (controllo con Supabase) e solo per le
//     cartelle ORDINI CLIENTI, BUONI REGALO e RAPPORTINI INTERVENTO. Da internet non si raggiunge:
//     la porta va aperta SOLO sul firewall di Windows per la rete locale, MAI sul router.
//   - (v1.3.0) ANAGRAFICHE DI EASY: se in config.json c'e' la voce "easy", legge i clienti da EASY (ORDS, rete
//     aziendale) e li copia su Supabase (tabella easy_anagrafiche) perche' l'app li possa cercare.
//     (v1.4.0) NUOVI CLIENTI: ogni minuto prende da Supabase le richieste "Crea in EASY" dell'app e le manda a EASY
//     (POST .../erp/coda, indirizzo "coda_url" in config.json; se manca: quello dei clienti con /coda al posto di /clienti).
//     (v1.4.1) CARICO MACCHINE: stessa coda, una richiesta per ogni macchina caricata (id_cliente solo se e' per un cliente).
//     (v1.5.0) PAGAMENTI: ogni ora copia l'elenco dei pagamenti di EASY (.../erp/pagamenti, voce "pagamenti_url"
//       in config.json; se manca: quello dei clienti con /pagamenti al posto di /clienti) nella tabella easy_pagamenti.
//     (v1.6.0) MODIFICA CLIENTI: le richieste "MODIFICA" dell'app (stessa coda) vanno con POST all'indirizzo dei clienti
//       (.../erp/clienti, voce "clienti_url" in config.json; se manca: quello della voce "url" senza ?filtri), con idanagrafiche.
//     (v1.7.0) MARCHE e ATTREZZI: ogni ora copia .../erp/marche e .../erp/attrezzi in easy_marche / easy_attrezzi.
//     (v1.8.0) MACCHINE DEL CLIENTE: resta in ascolto (azione "macchine_attendi", ~25 s per chiamata) e appena l'app
//       chiede le macchine di un cliente chiama .../erp/macchine?idanagrafiche=... (voce "macchine_url" in config.json;
//       se manca: quello dei clienti con /macchine al posto di /clienti) e le copia su Supabase (easy_macchine).
//       Di notte (21-6) ascolta solo ogni 2 minuti, per non consumare chiamate inutili.
//     (v1.8.1) STATI DELLA SCHEDA: ogni ora copia .../erp/riparazioni_stato in easy_stati_scheda (con gli altri elenchi).
//     (v1.8.2) SCHEDA DI RIPARAZIONE: le richieste tipo RIPARAZIONE (rapportino chiuso consegnato) vanno con POST /coda.
//   - (v1.9.0) STAMPA DELLE BOLLE: le bolle controllate in AGRIDESK arrivano nella coda come tipo BOLLA_STAMPA:
//     il ponte le salva in C:\AGRIDESK\BOLLE\BOLLE <anno>\ e le STAMPA sulla stampante del negozio con SumatraPDF
//     (voce "stampa" in config.json: { "programma": "C:\\AGRIDESK\\ponte\\SumatraPDF.exe", "stampante": "nome della stampante" };
//     se "stampante" e' vuota usa la stampante predefinita). Senza la voce "stampa" le bolle si salvano soltanto.
//     Copia dei clienti: ogni "ogni_minuti" (10); senza filtri per data ricopia tutto; chi non c'e' piu' in EASY
//       viene tolto anche dalla copia. Verso EASY il ponte scrive SOLO le richieste di nuovi clienti (POST /coda).
// Verso internet si collega solo lui (HTTPS verso Supabase).
// Scrive SOLO dentro la cartella indicata in config.json.
//
// Comandi (dal Prompt dei comandi, nella cartella C:\AGRIDESK\ponte):
//   node ponte.mjs prova    -> controlla il collegamento e la cartella, poi esce
//   node ponte.mjs backup   -> fa SUBITO il backup di oggi, poi esce (prova)
//   node ponte.mjs easy     -> copia SUBITO tutte le anagrafiche di EASY, poi esce (prova)
//   node ponte.mjs pagamenti -> copia SUBITO l'elenco dei pagamenti di EASY, poi esce (prova)
//   node ponte.mjs elenchi  -> copia SUBITO pagamenti, marche e attrezzi di EASY, poi esce (prova)
//   node ponte.mjs macchine 27844 -> legge SUBITO da EASY le macchine del cliente 27844 e le mostra (prova, non salva)
//   node ponte.mjs stampanti -> (v1.9.0) elenca le stampanti installate sul server (per scrivere il nome in config.json)
//   node ponte.mjs stampa C:\cartella\file.pdf -> (v1.9.0) stampa SUBITO quel PDF come farebbe con una bolla (prova)
//   node ponte.mjs          -> lavora sempre (cosi' lo avvia il servizio di Windows)
// Il registro e' in C:\AGRIDESK\ponte\log\ponte-AAAA-MM.log
// ============================================================

import { readFileSync, mkdirSync, existsSync, renameSync, writeFileSync, appendFileSync, unlinkSync, readdirSync, rmSync } from 'node:fs';
import { join, dirname, resolve, sep, basename } from 'node:path';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { createReadStream, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';

const VERSIONE = '1.9.0';
const CARTELLE_SPORTELLO = ['ORDINI CLIENTI', 'BUONI REGALO', 'RAPPORTINI INTERVENTO'];
const ORA_BACKUP = 2;              // dalle 2 di notte (ora italiana)
const NOME_BACKUP = 'BACKUP AGRIDESK';
const QUI = dirname(fileURLToPath(import.meta.url));
const OGNI_SECONDI = 60;

// ---------- Configurazione ----------
function leggiConfig() {
    const file = join(QUI, 'config.json');
    if (!existsSync(file)) throw new Error('Manca il file ' + file);
    const c = JSON.parse(readFileSync(file, 'utf8'));
    for (const k of ['url', 'chiave', 'publishable', 'cartella']) {
        if (!c[k] || String(c[k]).includes('INCOLLA')) throw new Error('config.json: compila la voce "' + k + '"');
    }
    c.cartella = resolve(c.cartella);
    c.giorni_backup = Math.max(1, Number(c.giorni_backup) || 14);
    c.porta = Number(c.porta) || 8787;
    c.supabase = new URL(c.url).origin;
    c.indirizzo = c.indirizzo_lan || ('http://' + ipLocale() + ':' + c.porta);
    // EASY (facoltativo): { "url": "http://192.168.1.164:8081/ords/easydata1/anagrafiche/", "filtro": {}, "ogni_minuti": 10,
    //                       "utente": "", "password": "" }   (utente/password solo se ORDS li chiede)
    if (c.easy && c.easy.url && !String(c.easy.url).includes('INCOLLA')) {
        c.easy.url = String(c.easy.url).trim();   // l'indirizzo si usa com'e' (es. .../anagrafiche-custom/lista)
        // v1.3.1: gli indirizzi fatti dal programmatore (es. .../erp/clienti) non accettano i filtri ?q=...:
        //   niente "solo i modificati", si ricopia tutto (ogni 30 minuti). "usa_q": true solo per le tabelle AutoREST.
        c.easy.usa_q = c.easy.usa_q === true;
        c.easy.ogni_minuti = Math.max(2, Number(c.easy.ogni_minuti) || (c.easy.usa_q ? 10 : 30));
        c.easy.filtro = c.easy.filtro && typeof c.easy.filtro === 'object' ? c.easy.filtro : {};
        c.easy.coda_url = String(c.easy.coda_url || c.easy.url.replace(/\/clienti\/?(\?.*)?$/, '/coda')).trim();
        // v1.6.0: modifica di un cliente esistente (POST con idanagrafiche)
        c.easy.clienti_url = String(c.easy.clienti_url || c.easy.url.replace(/\?.*$/, '')).trim();
        // v1.5.0: elenco dei pagamenti (solo lettura)
        c.easy.pagamenti_url = String(c.easy.pagamenti_url || c.easy.url.replace(/\/clienti\/?(\?.*)?$/, '/pagamenti')).trim();
        // v1.7.0: marche e attrezzi (solo lettura)
        c.easy.marche_url = String(c.easy.marche_url || c.easy.url.replace(/\/clienti\/?(\?.*)?$/, '/marche')).trim();
        c.easy.attrezzi_url = String(c.easy.attrezzi_url || c.easy.url.replace(/\/clienti\/?(\?.*)?$/, '/attrezzi')).trim();
        // v1.8.0: macchine del cliente (solo lettura, con ?idanagrafiche=...)
        // v1.8.1: stati delle riparazioni (= stati della scheda del rapportino)
        c.easy.riparazioni_stato_url = String(c.easy.riparazioni_stato_url || c.easy.url.replace(/\/clienti\/?(\?.*)?$/, '/riparazioni_stato')).trim();
        c.easy.macchine_url = String(c.easy.macchine_url || c.easy.url.replace(/\/clienti\/?(\?.*)?$/, '/macchine')).trim();
    } else {
        c.easy = null;
    }
    // v1.9.0: stampa delle bolle (facoltativa)
    if (c.stampa && c.stampa.programma) {
        c.stampa = { programma: String(c.stampa.programma).trim(), stampante: String(c.stampa.stampante || '').trim() };
    } else {
        c.stampa = null;
    }
    return c;
}

// ---------- Stampa (v1.9.0) ----------
function esegui(programma, argomenti, secondi = 90) {
    return new Promise((ok, ko) => {
        execFile(programma, argomenti, { timeout: secondi * 1000, windowsHide: true }, (err, stdout, stderr) => {
            if (err) ko(new Error((err.killed ? 'tempo scaduto' : err.message) + (stderr ? ' - ' + String(stderr).slice(0, 200) : '')));
            else ok(String(stdout || ''));
        });
    });
}

async function stampaPdf(cfg, file) {
    if (!cfg.stampa) { registra('STAMPA   ', basename(file), '(stampa non impostata in config.json: solo salvata)'); return; }
    if (!existsSync(cfg.stampa.programma)) throw new Error('programma di stampa non trovato: ' + cfg.stampa.programma);
    const dove = cfg.stampa.stampante ? ['-print-to', cfg.stampa.stampante] : ['-print-to-default'];
    // fit = la pagina si adatta al foglio; -silent = nessuna finestra
    await esegui(cfg.stampa.programma, [...dove, '-print-settings', 'fit', '-silent', file]);
    registra('STAMPATA ', basename(file), 'su', cfg.stampa.stampante || 'stampante predefinita');
}

// ---------- Registro ----------
function registra(...parti) {
    const ora = new Date();
    const riga = ora.toLocaleString('it-IT', { timeZone: 'Europe/Rome' }) + '  ' + parti.join(' ');
    console.log(riga);
    try {
        const cartella = join(QUI, 'log');
        mkdirSync(cartella, { recursive: true });
        const mese = ora.toISOString().slice(0, 7);
        appendFileSync(join(cartella, 'ponte-' + mese + '.log'), riga + '\r\n');
    } catch { /* il registro non deve fermare il ponte */ }
}

// ---------- Percorsi sicuri ----------
// Il percorso arriva da Supabase (es. "ORDINI CLIENTI/ORDINI CLIENTI 2026/ORDINE 0001-2026 ROSSI.pdf"):
// tolgo i caratteri vietati da Windows e controllo che resti DENTRO la cartella dell'archivio.
function percorsoSicuro(radice, relativo) {
    const pezzi = String(relativo || '').split(/[\\/]+/).map(p => p
        .replace(/[<>:"|?*\u0000-\u001f]/g, '_')
        .replace(/[. ]+$/g, '')
        .trim()).filter(p => p && p !== '.' && p !== '..');
    if (!pezzi.length) throw new Error('percorso vuoto');
    const completo = resolve(radice, ...pezzi);
    if (!completo.startsWith(radice + sep)) throw new Error('percorso fuori dalla cartella: ' + relativo);
    return completo;
}

// ---------- Supabase ----------
async function chiama(cfg, dati) {
    const res = await fetch(cfg.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: cfg.publishable },
        body: JSON.stringify({ ...dati, chiave: cfg.chiave, versione: VERSIONE, cartella: cfg.cartella, indirizzo: cfg.indirizzo }),
        signal: AbortSignal.timeout(60000),
    });
    const testo = await res.text();
    let j;
    try { j = JSON.parse(testo); } catch { j = { ok: false, errore: testo.slice(0, 200) }; }
    if (!j.ok) {
        let msg = j.errore || j.message || j.msg || ('risposta ' + res.status);
        if (res.status === 401 && !j.errore) msg += ' (controlla "Verify JWT" spento sulla funzione e la voce publishable)';
        throw new Error('server-ponte: ' + msg);
    }
    return j;
}

// ---------- Lavori ----------
async function rinominaConPazienza(da, a) {
    let ultimo;
    for (let i = 1; i <= 8; i++) {
        try { renameSync(da, a); return; } catch (e) {
            ultimo = e;
            if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
            await new Promise(ok => setTimeout(ok, 500 * i));   // 0,5 s ... 4 s
        }
    }
    throw ultimo;
}
async function salva(cfg, lavoro) {
    const dest = percorsoSicuro(cfg.cartella, lavoro.percorso);
    const res = await fetch(lavoro.url, { signal: AbortSignal.timeout(120000) });
    if (!res.ok) throw new Error('download ' + res.status);
    const dati = Buffer.from(await res.arrayBuffer());
    if (lavoro.bytes && dati.length !== lavoro.bytes) throw new Error('file incompleto (' + dati.length + ' di ' + lavoro.bytes + ' byte)');
    mkdirSync(dirname(dest), { recursive: true });
    // scrivo prima un file temporaneo e poi lo rinomino: niente PDF a meta' se si spegne il server
    const tmp = dest + '.parziale';
    writeFileSync(tmp, dati);
    // v1.2.1: rinomino SOPRA il vecchio (Windows lo sostituisce) e riprovo per qualche secondo:
    // l'antivirus che controlla il file appena scritto, o un PDF aperto su un PC, lo tengono bloccato per un attimo
    try {
        await rinominaConPazienza(tmp, dest);
    } catch (e) {
        try { unlinkSync(tmp); } catch { /* niente */ }
        if (e.code === 'EPERM' || e.code === 'EBUSY' || e.code === 'EACCES') {
            throw new Error('PDF bloccato (forse aperto su un PC o controllato dall\'antivirus): riprovo al prossimo giro');
        }
        throw e;
    }
    registra('SALVATO  ', lavoro.percorso, '(' + Math.round(dati.length / 1024) + ' KB)');
    return dest;
}

async function cestina(cfg, lavoro) {
    const da = percorsoSicuro(cfg.cartella, lavoro.percorso);
    if (!existsSync(da)) { registra('CESTINO  ', lavoro.percorso, '(non c\'era, niente da fare)'); return; }
    const giorno = new Date().toISOString().slice(0, 10);
    let a = percorsoSicuro(cfg.cartella, '_CESTINO/' + giorno + '/' + lavoro.percorso);
    if (existsSync(a)) a = a.replace(/(\.pdf)?$/i, ' (' + Date.now() + ')$1');
    mkdirSync(dirname(a), { recursive: true });
    await rinominaConPazienza(da, a);
    registra('CESTINO  ', lavoro.percorso, '-> _CESTINO\\' + giorno);
}

async function giro(cfg) {
    const { lavori } = await chiama(cfg, { azione: 'coda' });
    for (const l of lavori || []) {
        try {
            if (l.azione === 'SALVA') {
                const file = await salva(cfg, l);
                if (l.tipo === 'BOLLA_STAMPA') await stampaPdf(cfg, file);   // v1.9.0: bolla controllata -> stampante del negozio
            } else if (l.azione === 'CESTINA') await cestina(cfg, l);
            await chiama(cfg, { azione: 'fatto', id: l.id });
        } catch (e) {
            registra('ERRORE   ', l.percorso || '', '-', e.message);
            await chiama(cfg, { azione: 'fatto', id: l.id, errore: e.message }).catch(() => {});
        }
    }
}

// ---------- Backup notturno ----------
function oraRoma() {
    const parti = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
        .formatToParts(new Date());
    const v = t => parti.find(p => p.type === t).value;
    return { giorno: v('year') + '-' + v('month') + '-' + v('day'), ora: Number(v('hour')) };
}

function statoLocale() {
    try { return JSON.parse(readFileSync(join(QUI, 'stato.json'), 'utf8')); } catch { return {}; }
}

function salvaStatoLocale(s) {
    // v1.3.3: se il file e' del servizio (permessi di Windows) i comandi a mano non lo possono scrivere: non e' grave
    try { writeFileSync(join(QUI, 'stato.json'), JSON.stringify(s, null, 2)); }
    catch (e) { if (process.argv[2]) console.log('(nota: stato.json non aggiornato - ' + e.code + ', normale se lo usa il servizio)'); }
}

async function chiamaBackup(cfg, dati) {
    const res = await fetch(cfg.backup_url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: cfg.publishable },
        body: JSON.stringify({ ...dati, chiave: cfg.backup_chiave }),
        signal: AbortSignal.timeout(120000),
    });
    const testo = await res.text();
    let j;
    try { j = JSON.parse(testo); } catch { j = { ok: false, errore: testo.slice(0, 200) }; }
    if (!j.ok) throw new Error('backup-dati: ' + (j.errore || j.message || j.msg || 'risposta ' + res.status));
    return j;
}

async function faiBackup(cfg, giorno) {
    if (!cfg.backup_url || !cfg.backup_chiave || String(cfg.backup_chiave).includes('INCOLLA')) {
        throw new Error('config.json: compila "backup_url" e "backup_chiave" per il backup');
    }
    const principale = percorsoSicuro(cfg.cartella, NOME_BACKUP);
    const cartella = join(principale, giorno);
    rmSync(cartella, { recursive: true, force: true });          // backup rifatto nello stesso giorno: sostituisco
    mkdirSync(cartella, { recursive: true });
    const inizio = Date.now();
    const log = ['BACKUP AGRIDESK del ' + giorno + ' (fatto alle ' + new Date().toLocaleTimeString('it-IT', { timeZone: 'Europe/Rome' }) + ' sul server)', ''];
    let errori = 0, righeTot = 0, tabelle = [];
    const dettagli = [];
    try {
        tabelle = (await chiamaBackup(cfg, { azione: 'tabelle' })).tabelle || [];
    } catch (e) {
        log.push('ERRORE elenco tabelle: ' + e.message);
        writeFileSync(join(cartella, 'LEGGIMI.txt'), log.join('\r\n'));
        return { tabelle: 0, righe: 0, errori: 1, dettaglio: 'elenco tabelle: ' + e.message };
    }
    for (const t of tabelle) {
        try {
            let righe = [];
            for (let da = 0; ;) {
                const b = await chiamaBackup(cfg, { azione: 'blocco', nome: t.nome, ordine: t.ordine, da });
                righe = righe.concat(b.righe || []);
                if (b.finito || !(b.righe || []).length) break;
                da += b.righe.length;
            }
            writeFileSync(join(cartella, t.nome + '.json'), JSON.stringify(righe));
            righeTot += righe.length;
            log.push(t.nome + ': ' + righe.length + ' righe');
        } catch (e) {
            errori++;
            log.push(t.nome + ': ERRORE ' + e.message);
            dettagli.push(t.nome + ': ' + e.message);
        }
    }
    log.push('', tabelle.length + ' tabelle, ' + righeTot + ' righe, ' + errori + ' errori, ' + Math.round((Date.now() - inizio) / 1000) + ' secondi.');
    log.push('Per recuperare dei dati: aprire il file .json della tabella (testo) oppure chiedere a Claude di rimetterli nel database.');
    writeFileSync(join(cartella, 'LEGGIMI.txt'), log.join('\r\n'));
    pulisciBackup(principale, cfg.giorni_backup);
    return { tabelle: tabelle.length, righe: righeTot, errori, dettaglio: dettagli.join('\n') || null };
}

// Tiene solo le ultime N cartelle AAAA-MM-GG (le altre si cancellano: sono copie, non originali)
function pulisciBackup(principale, giorni) {
    const nomi = readdirSync(principale, { withFileTypes: true })
        .filter(d => d.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(d.name)).map(d => d.name).sort().reverse();
    for (const n of nomi.slice(giorni)) {
        rmSync(join(principale, n), { recursive: true, force: true });
        registra('BACKUP   ', 'tolto il backup vecchio ' + n);
    }
}

async function backupSeServe(cfg, forza = false) {
    const { giorno, ora } = oraRoma();
    const stato = statoLocale();
    if (!forza && (ora < ORA_BACKUP || stato.ultimoBackup === giorno)) return;
    // dopo un tentativo fallito (es. internet giu') riprovo ogni 30 minuti, non ogni minuto
    if (!forza && stato.ultimoTentativo && Date.now() - stato.ultimoTentativo < 30 * 60000) return;
    salvaStatoLocale({ ...stato, ultimoTentativo: Date.now() });
    registra('BACKUP   ', 'inizio backup ' + giorno);
    const esito = await faiBackup(cfg, giorno);
    registra('BACKUP   ', 'fine: ' + esito.tabelle + ' tabelle, ' + esito.righe + ' righe, ' + esito.errori + ' errori');
    await chiama(cfg, { azione: 'backup_esito', giorno, ...esito });
    // se il backup e' fallito del tutto (es. senza internet) riprovo al giro dopo; con errori parziali no
    if (esito.tabelle > 0) salvaStatoLocale({ ...statoLocale(), ultimoBackup: giorno, ultimoTentativo: null });
}

// ---------- Anagrafiche di EASY (v1.3.0) ----------
// ORDS restituisce pagine: { items: [...], hasMore, limit, offset }. Filtri con ?q={...} (JSON).
const EASY_PAGINA = 500;
const EASY_ORA_COMPLETA = 3;   // copia completa una volta al giorno, dalle 3 di notte

// v1.3.4: con gli indirizzi del programmatore (usa_q spento) la prima pagina e' l'indirizzo cosi' com'e' (senza limit/offset:
// con quei parametri EASY risponde vuoto) e le pagine dopo seguono il link "next" che da' EASY stesso.
async function easyPagina(cfg, q, offset, indirizzo) {
    const url = indirizzo || (cfg.easy.usa_q
        ? cfg.easy.url + (cfg.easy.url.includes('?') ? '&' : '?') + 'limit=' + EASY_PAGINA + '&offset=' + offset + '&q=' + encodeURIComponent(JSON.stringify(q))
        : cfg.easy.url);
    const res = await fetch(url, { headers: easyIntestazioni(cfg), signal: AbortSignal.timeout(60000) });
    const testo = await res.text();
    if (!res.ok) throw new Error('EASY risponde ' + res.status + ': ' + testo.slice(0, 150));
    let j;
    try { j = JSON.parse(testo); } catch { throw new Error('EASY: risposta non JSON'); }
    if (!Array.isArray(j.items)) throw new Error('EASY: manca "items" nella risposta');
    return j;
}

function giornoPrima(giorno, giorni) {
    const d = new Date(giorno + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() - giorni);
    return d.toISOString().slice(0, 10);
}

// completo = tutte le anagrafiche; altrimenti solo quelle modificate da "dal" (YYYY-MM-DD) in poi
async function easyCopia(cfg, completo, dal) {
    if (!cfg.easy.usa_q) completo = true;   // senza filtri si ricopia sempre tutto
    const inizio = new Date().toISOString();
    const q = { ...cfg.easy.filtro, $orderby: { idanagrafiche: 'ASC' } };
    if (!completo && dal) q.datamodifica = { $gte: { $date: dal + 'T00:00:00Z' } };
    let offset = 0, totale = 0, ultimaData = '', prossimo = null;
    const visti = new Set();
    const coda = [];
    let salvateTot = 0;
    for (let giri = 0; giri < 5000; giri++) {
        const j = await easyPagina(cfg, q, offset, prossimo);
        const righe = j.items.map(x => { const y = { ...x }; delete y.links; return y; });
        // Pagina dopo. AutoREST: hasMore + offset. Indirizzi del programmatore: link "next", che puo' essere
        // in links[] ({rel:"next", href}) oppure in cima alla risposta ({"next": {"$ref": "...?page=1"}}).
        let nextHref = null;
        if (!cfg.easy.usa_q) {
            const l = (j.links || []).find(x => x && x.rel === 'next');
            nextHref = (l && l.href) || (j.next && (j.next.$ref || j.next.href)) || null;
            if (nextHref && visti.has(nextHref)) nextHref = null;   // stesso link due volte: mi fermo
        }
        const fine = !righe.length || (cfg.easy.usa_q ? !j.hasMore : !nextHref);
        // le pagine di EASY possono essere piccole: accumulo e mando a Supabase 500 alla volta
        coda.push(...righe);
        let salvate = 0;
        while (coda.length >= 500 || (fine && coda.length)) {
            const r = await chiama(cfg, { azione: 'anagrafiche', righe: coda.splice(0, 500) });
            salvate += Number(r.salvate) || 0;
        }
        salvateTot += salvate;
        // comando a mano (node ponte.mjs easy): mostro ogni pagina
        if (process.argv[2] === 'easy') console.log('  pagina ' + (giri + 1) + ': letti da EASY ' + righe.length + ' - salvati su Supabase finora ' + salvateTot + (fine ? ' (fine)' : ' (continua)'));
        righe.forEach(x => { const d = String(x.datamodifica || '').slice(0, 10); if (d > ultimaData) ultimaData = d; });
        totale += righe.length;
        if (fine) break;
        offset += righe.length;
        if (nextHref) { visti.add(nextHref); prossimo = nextHref; }
    }
    while (coda.length) await chiama(cfg, { azione: 'anagrafiche', righe: coda.splice(0, 500) });
    return { inizio, totale, ultimaData };
}

async function easySeServe(cfg, forzaCompleta = false) {
    if (!cfg.easy) return;
    const st = statoLocale();
    const adesso = Date.now();
    const { giorno, ora } = oraRoma();
    const completa = forzaCompleta || !st.easyUltimaData || (st.easyUltimaCompleta !== giorno && ora >= EASY_ORA_COMPLETA);
    if (!completa && st.easyUltimoGiro && adesso - st.easyUltimoGiro < cfg.easy.ogni_minuti * 60000) return;
    salvaStatoLocale({ ...st, easyUltimoGiro: adesso });
    // EASY salva solo il giorno della modifica: riprendo sempre gli ultimi 2 giorni
    const dal = st.easyUltimaData ? giornoPrima(st.easyUltimaData, 1) : null;
    try {
        const r = await easyCopia(cfg, completa, dal);
        const fattaCompleta = completa || !cfg.easy.usa_q;
        const esito = await chiama(cfg, { azione: 'anagrafiche_esito', completo: fattaCompleta, inizio: r.inizio, totale: r.totale });
        const nuovo = { ...statoLocale(), easyUltimoGiro: adesso, easyErrori: 0 };
        if (r.ultimaData && r.ultimaData > (nuovo.easyUltimaData || '')) nuovo.easyUltimaData = r.ultimaData;
        if (!nuovo.easyUltimaData) nuovo.easyUltimaData = giorno;
        if (completa) nuovo.easyUltimaCompleta = giorno;
        salvaStatoLocale(nuovo);
        // nel registro: la copia del giorno, e ogni volta che cambia qualcosa (clienti tolti, numero in copia diverso)
        const cambiato = esito.tolte || esito.avviso || esito.totale !== st.easyUltimoTotale;
        nuovo.easyUltimoTotale = esito.totale;
        salvaStatoLocale(nuovo);
        if (completa || cambiato || (r.totale && cfg.easy.usa_q)) {
            registra('EASY     ', (fattaCompleta ? 'copia completa: ' : 'aggiornati: ') + r.totale + ' clienti' +
                (esito.tolte ? ', tolti ' + esito.tolte + ' non piu\' in EASY' : '') + (esito.avviso ? ' (' + esito.avviso + ')' : '') +
                ' - in copia ' + esito.totale);
        }
    } catch (e) {
        const n = (statoLocale().easyErrori || 0) + 1;
        salvaStatoLocale({ ...statoLocale(), easyErrori: n });
        // primo errore e poi uno ogni 6 giri (circa un'ora): non riempio il registro se EASY e' spento
        if (n === 1 || n % 6 === 0) registra('ERRORE   ', 'EASY: ' + e.message);
        await chiama(cfg, { azione: 'anagrafiche_esito', completo: false, errore: e.message }).catch(() => {});
        if (forzaCompleta) throw e;
    }
}

// ---------- Elenchi di EASY: pagamenti (v1.5.0), marche e attrezzi (v1.7.0) ----------
// Elenchi corti (solo la descrizione): li leggo tutti, seguendo il link "next" delle pagine, e li mando interi a Supabase.
// Indirizzi: voci "pagamenti_url", "marche_url", "attrezzi_url" di config.json; se mancano, quello dei clienti
// con /pagamenti, /marche, /attrezzi al posto di /clienti.
const ELENCHI_OGNI_MINUTI = 60;
const ELENCHI = ['pagamenti', 'marche', 'attrezzi', 'riparazioni_stato'];   // v1.8.1: + stati della scheda

async function easyElenco(cfg, nome) {
    const tutti = [];
    const visti = new Set();
    let indirizzo = cfg.easy[nome + '_url'];
    for (let giri = 0; giri < 200 && indirizzo; giri++) {
        visti.add(indirizzo);
        const j = await easyPagina(cfg, null, 0, indirizzo);
        // nomi dei campi presi senza badare a maiuscole/minuscole (descrizione / DESCRIZIONE)
        const campo = (x, re) => { const k = Object.keys(x || {}).find(k => re.test(k)); return k ? x[k] : undefined; };
        if (['pagamenti', 'elenchi'].includes(process.argv[2])) console.log('  ' + nome + ' pagina ' + (giri + 1) + ': ' + j.items.length + ' righe' + (j.items[0] ? ', prima riga: ' + JSON.stringify(j.items[0]).slice(0, 200) : ''));
        tutti.push(...j.items.map(x => ({ descrizione: campo(x, /^descr/i) })));
        const l = (j.links || []).find(x => x && x.rel === 'next');
        const next = (l && l.href) || (j.next && (j.next.$ref || j.next.href)) || null;
        indirizzo = j.items.length && next && !visti.has(next) ? next : null;
    }
    if (!tutti.length) throw new Error('EASY: elenco ' + nome + ' vuoto');
    // tengo quelle vere (niente vuote ne' "."); la descrizione resta ESATTA come in EASY
    const buoni = tutti.filter(x => { const d = String(x.descrizione ?? '').trim(); return d && d !== '.'; })
        .map(x => ({ descrizione: String(x.descrizione) }));
    if (!buoni.length) throw new Error('EASY: ' + tutti.length + ' righe di ' + nome + ' lette ma senza descrizione');
    const r = await chiama(cfg, nome === 'pagamenti' ? { azione: 'pagamenti', righe: buoni } : { azione: 'elenco', tabella: nome, righe: buoni });
    return Number(r.salvati) || buoni.length;
}

// Copia degli elenchi (ogni ora, o subito con forza). Restituisce { pagamenti: n, marche: n, attrezzi: n }
async function easyElenchiSeServe(cfg, forza = false, soli = ELENCHI) {
    const esito = {};
    if (!cfg.easy) return esito;
    for (const nome of soli) {
        const url = cfg.easy[nome + '_url'];
        if (!url || !url.includes('/' + nome)) continue;
        const st = statoLocale();
        const chiave = 'elenco_' + nome;
        const s = st[chiave] || {};
        if (!forza && s.giro && Date.now() - s.giro < ELENCHI_OGNI_MINUTI * 60000) continue;
        salvaStatoLocale({ ...st, [chiave]: { ...s, giro: Date.now() } });
        try {
            const n = await easyElenco(cfg, nome);
            esito[nome] = n;
            if (forza || n !== s.totale) registra('EASY     ', nome + ' copiati: ' + n);
            salvaStatoLocale({ ...statoLocale(), [chiave]: { giro: Date.now(), totale: n, errori: 0 } });
        } catch (e) {
            const n = (s.errori || 0) + 1;
            salvaStatoLocale({ ...statoLocale(), [chiave]: { ...s, giro: Date.now(), errori: n } });
            if (n === 1 || n % 6 === 0) registra('ERRORE   ', 'EASY ' + nome + ': ' + e.message);
            if (forza) throw e;
        }
    }
    return esito;
}

// v1.6.2: JSON della modifica cliente nello STESSO ORDINE dell'esempio del programmatore (idanagrafiche per primo,
// numero). Supabase (jsonb) rimescola l'ordine dei campi: qui lo rimetto a posto. I campi vuoti restano null.
const EASY_CAMPI_MODIFICA = ['idanagrafiche', 'ragsocfiscale', 'via', 'cap', 'citta', 'provincia', 'codfisc', 'piva',
    'tel1', 'tel2', 'email', 'pagamento', 'sdi', 'pec'];
function easyCorpoModifica(dati) {
    const d = dati || {};
    const corpo = {};
    for (const k of EASY_CAMPI_MODIFICA) {
        const v = d[k];
        corpo[k] = k === 'idanagrafiche' ? Number(v) : (v === undefined || v === null || String(v).trim() === '' ? null : String(v));
    }
    return corpo;
}

// ---------- Macchine del cliente (v1.8.0) ----------
// .../erp/macchine?idanagrafiche=N -> { items: [{ data, attrezzo, marca, modello, idmatricola, descrizione, tipo }] }
async function easyMacchineCliente(cfg, idanagrafiche) {
    const base = cfg.easy.macchine_url;
    let indirizzo = base + (base.includes('?') ? '&' : '?') + 'idanagrafiche=' + encodeURIComponent(idanagrafiche);
    const tutte = [];
    const visti = new Set();
    const campo = (x, re) => { const k = Object.keys(x || {}).find(k => re.test(k)); return k ? x[k] : undefined; };
    for (let giri = 0; giri < 50 && indirizzo; giri++) {
        visti.add(indirizzo);
        const j = await easyPagina(cfg, null, 0, indirizzo);
        tutte.push(...j.items.map(x => ({
            data: campo(x, /^data$/i), attrezzo: campo(x, /^attrezzo$/i), marca: campo(x, /^marca$/i), modello: campo(x, /^modello$/i),
            matricola: campo(x, /matricola/i), descrizione: campo(x, /^descr/i), tipo: campo(x, /^tipo$/i),
        })));
        const l = (j.links || []).find(x => x && x.rel === 'next');
        const next = (l && l.href) || null;
        indirizzo = j.items.length && next && !visti.has(next) ? next : null;
    }
    return tutte;
}

function notte() {
    const ora = Number(new Date().toLocaleString('en-GB', { timeZone: 'Europe/Rome', hour: '2-digit', hour12: false }));
    return ora >= 21 || ora < 6;
}

// Ascolto continuo delle domande dell'app (separato dal giro di ogni minuto)
async function ascoltaMacchine(cfg) {
    if (!cfg.easy) return;
    let erroriDiFila = 0;
    for (;;) {
        try {
            const { richieste } = await chiama(cfg, { azione: 'macchine_attendi', attesa: notte() ? 2 : 25 });
            const fatti = new Set();
            for (const r of richieste || []) {
                if (fatti.has(r.idanagrafiche)) continue;   // stesso cliente chiesto due volte: basta una lettura
                fatti.add(r.idanagrafiche);
                try {
                    const righe = await easyMacchineCliente(cfg, r.idanagrafiche);
                    await chiama(cfg, { azione: 'macchine_esito', id: r.id, idanagrafiche: r.idanagrafiche, righe });
                    registra('MACCHINE ', 'cliente ' + r.idanagrafiche + ': ' + righe.length + ' righe da EASY');
                } catch (e) {
                    registra('ERRORE   ', 'macchine del cliente ' + r.idanagrafiche + ': ' + e.message);
                    await chiama(cfg, { azione: 'macchine_esito', id: r.id, idanagrafiche: r.idanagrafiche, errore: e.message }).catch(() => {});
                }
            }
            if (erroriDiFila) registra('RIPRESO  ', 'ascolto macchine di nuovo a posto');
            erroriDiFila = 0;
            if (notte()) await new Promise(ok => setTimeout(ok, 120000));
        } catch (e) {
            erroriDiFila++;
            if (erroriDiFila === 1 || erroriDiFila % 60 === 0) registra('ERRORE   ', 'ascolto macchine: ' + e.message);
            await new Promise(ok => setTimeout(ok, 30000));   // senza internet o funzione vecchia: riprovo con calma
        }
    }
}

// ---------- Nuovi clienti verso EASY (v1.4.0) ----------
function easyIntestazioni(cfg, extra = {}) {
    const h = { Accept: 'application/json', ...extra };
    if (cfg.easy.utente) h.Authorization = 'Basic ' + Buffer.from(cfg.easy.utente + ':' + (cfg.easy.password || '')).toString('base64');
    return h;
}

async function easyRichieste(cfg) {
    if (!cfg.easy || !cfg.easy.coda_url || !/\/coda/.test(cfg.easy.coda_url)) return;
    const { richieste } = await chiama(cfg, { azione: 'easy_richieste' });
    for (const r of richieste || []) {
        try {
            // v1.6.0: MODIFICA di un cliente: POST all'indirizzo dei clienti, il JSON e' gia' come lo vuole EASY (senza "tipo")
            const modifica = r.tipo === 'MODIFICA';
            if (modifica && !/\/clienti/.test(cfg.easy.clienti_url)) throw new Error('config.json: manca "clienti_url" (.../erp/clienti) per le modifiche dei clienti');
            // EASY vuole sempre "tipo": CLIENTE (nuovo cliente) oppure ARTICOLO (carico macchina, con o senza id_cliente)
            const corpo = modifica ? easyCorpoModifica(r.dati) : { tipo: r.tipo === 'CARICO' ? 'ARTICOLO' : (r.tipo || 'CLIENTE'), ...(r.dati || {}) };
            if (modifica && !(corpo.idanagrafiche > 0)) throw new Error('manca idanagrafiche nella richiesta');
            // v1.6.2: idanagrafiche anche nell'indirizzo (?idanagrafiche=...), oltre che per primo nel JSON
            const dove = modifica ? cfg.easy.clienti_url + (cfg.easy.clienti_url.includes('?') ? '&' : '?') + 'idanagrafiche=' + corpo.idanagrafiche : cfg.easy.coda_url;
            const res = await fetch(dove, {
                method: 'POST', headers: easyIntestazioni(cfg, { 'Content-Type': 'application/json' }),
                body: JSON.stringify(corpo), signal: AbortSignal.timeout(60000),
            });
            const testo = await res.text();
            // v1.6.1: nel registro il JSON mandato per la modifica (per controllare idanagrafiche e campi con il programmatore)
            if (modifica) registra('EASY     ', 'modifica richiesta ' + r.id + ' -> POST ' + dove + ' JSON ' + JSON.stringify(corpo).slice(0, 600) + ' -> codice ' + res.status);
            // v1.6.1: per la modifica il programmatore risponde 200; qualsiasi altro codice e' un errore (segnalato su Telegram)
            if (modifica ? res.status !== 200 : !res.ok) throw new Error('EASY risponde ' + res.status + ': ' + (testo.slice(0, 200) || '(risposta vuota)'));
            let j = {};
            try { j = JSON.parse(testo); } catch { /* risposta non JSON: va bene lo stesso */ }
            await chiama(cfg, { azione: 'easy_richiesta_esito', id: r.id, risposta: { id: j.id, stato: j.stato } });
            registra('EASY     ', (modifica ? 'modifica cliente mandata a EASY: n. ' + corpo.idanagrafiche + ' ' + (corpo.ragsocfiscale || '')
                : r.tipo === 'RIPARAZIONE' ? 'scheda riparazione mandata a EASY: rapportino ' + (corpo.id_intervento || '') + ' cliente ' + (corpo.id_cliente || '') + ' JSON ' + JSON.stringify(corpo).slice(0, 600)
                : r.tipo === 'CARICO'
                ? 'carico mandato a EASY: ' + (corpo.codice_articolo || '') + ' matr. ' + (corpo.serial_number || '-') + (corpo.id_cliente ? ' cliente ' + corpo.id_cliente : ' magazzino')
                : 'nuovo cliente mandato a EASY: ' + (corpo.ragione_sociale || '')) + ' (richiesta ' + r.id + (j.id ? ', coda EASY ' + j.id : '') + ')');
        } catch (e) {
            registra('ERRORE   ', 'EASY richiesta ' + r.id + ': ' + e.message);
            await chiama(cfg, { azione: 'easy_richiesta_esito', id: r.id, errore: e.message }).catch(() => {});
        }
    }
}

// ---------- Sportello PDF nella rete dell'azienda ----------
// Indirizzo del server nella rete locale (preferisco 192.168.x.x / 10.x.x.x / 172.16-31.x.x)
function ipLocale() {
    const tutti = [];
    for (const lista of Object.values(networkInterfaces())) {
        for (const a of lista || []) if (a.family === 'IPv4' && !a.internal) tutti.push(a.address);
    }
    const privato = tutti.find(ip => /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip));
    return privato || tutti[0] || '127.0.0.1';
}

const accessiValidi = new Map();   // token -> scadenza (5 minuti), per non chiedere a Supabase a ogni PDF

async function utenteValido(cfg, token) {
    if (!token || token.length < 20) return false;
    const ok = accessiValidi.get(token);
    if (ok && ok > Date.now()) return true;
    const h = { apikey: cfg.publishable, Authorization: 'Bearer ' + token };
    const u = await fetch(cfg.supabase + '/auth/v1/user', { headers: h, signal: AbortSignal.timeout(15000) });
    if (!u.ok) return false;
    const utente = await u.json();
    // deve essere un utente dell'app (ha un ruolo)
    const r = await fetch(cfg.supabase + '/rest/v1/user_roles?select=role&email=eq.' + encodeURIComponent(String(utente.email || '').toLowerCase()),
        { headers: h, signal: AbortSignal.timeout(15000) });
    const ruoli = r.ok ? await r.json() : [];
    if (!Array.isArray(ruoli) || !ruoli.length) return false;
    accessiValidi.set(token, Date.now() + 5 * 60000);
    if (accessiValidi.size > 500) accessiValidi.clear();
    return true;
}

function pagina(res, stato, titolo, testo) {
    res.writeHead(stato, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end('<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
        '<title>AGRIDESK</title></head><body style="font-family:Arial,sans-serif;max-width:560px;margin:40px auto;padding:0 16px;color:#1f2937">' +
        '<h2 style="color:#3f5a2c">' + titolo + '</h2><p style="line-height:1.6">' + testo + '</p></body></html>');
}

function avviaSportello(cfg) {
    const server = createServer(async (req, res) => {
        try {
            const u = new URL(req.url, 'http://localhost');
            if (req.method !== 'GET') return pagina(res, 405, 'Non consentito', 'Solo lettura.');
            if (u.pathname === '/') return pagina(res, 200, 'AGRIDESK ponte ' + VERSIONE, 'Il server dell\'archivio &egrave; attivo.');
            if (u.pathname !== '/pdf') return pagina(res, 404, 'Pagina non trovata', '');
            if (!(await utenteValido(cfg, u.searchParams.get('t') || ''))) {
                return pagina(res, 401, 'Accesso non valido', 'Apri il PDF dal pulsante <strong>Apri dal server</strong> dell\'app AGRIDESK, dopo aver fatto il login.');
            }
            const rel = String(u.searchParams.get('p') || '');
            const primo = rel.split(/[\\/]+/)[0];
            if (!CARTELLE_SPORTELLO.includes(primo)) return pagina(res, 403, 'Non consentito', 'Questa cartella non si apre dall\'app.');
            const file = percorsoSicuro(cfg.cartella, rel);
            let info;
            try { info = statSync(file); } catch { info = null; }
            if (!info || !info.isFile()) {
                return pagina(res, 404, 'PDF non trovato sul server', 'Il PDF non &egrave; ancora sul server (si salva entro un minuto dal salvataggio nell\'app) ' +
                    'oppure &egrave; stato salvato con un altro nome. Puoi sempre vederlo con <strong>Stampa / PDF</strong> nell\'app.<br><br><small>' +
                    rel.replace(/</g, '&lt;') + '</small>');
            }
            res.writeHead(200, {
                'Content-Type': 'application/pdf',
                'Content-Length': info.size,
                'Content-Disposition': 'inline; filename*=UTF-8\'\'' + encodeURIComponent(basename(file)),
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff',
            });
            createReadStream(file).pipe(res);
            registra('APERTO   ', rel, 'da', req.socket.remoteAddress || '');
        } catch (e) {
            registra('ERRORE   ', 'sportello:', e.message);
            if (!res.headersSent) pagina(res, 500, 'Errore', 'Riprova tra poco.');
        }
    });
    server.on('error', e => registra('ERRORE   ', 'sportello sulla porta ' + cfg.porta + ': ' + e.message));
    server.listen(cfg.porta, '0.0.0.0', () => registra('SPORTELLO', 'PDF in rete locale su ' + cfg.indirizzo));
}

// ---------- Avvio ----------
async function prova() {
    const cfg = leggiConfig();
    console.log('AGRIDESK ponte ' + VERSIONE + ' - prova');
    console.log('Cartella archivio: ' + cfg.cartella);
    console.log('Sportello PDF in rete locale: ' + cfg.indirizzo);
    mkdirSync(cfg.cartella, { recursive: true });
    const test = join(cfg.cartella, '_prova-scrittura.txt');
    writeFileSync(test, 'prova ' + new Date().toISOString());
    unlinkSync(test);
    console.log('OK  la cartella si puo\' scrivere');
    const j = await chiama(cfg, { azione: 'prova' });
    console.log('OK  collegamento con Supabase (PDF in coda: ' + j.in_coda + ')');
    if (cfg.easy) {
        const e = await easyPagina(cfg, { ...cfg.easy.filtro }, 0);
        console.log('OK  EASY risponde (' + e.items.length + ' clienti nella prima pagina' + (e.hasMore ? ', ce ne sono altri' : '') + ')');
    } else {
        console.log('--  EASY non impostato in config.json (voce "easy"): anagrafiche non copiate');
    }
    registra('PROVA    ', 'riuscita, in coda ' + j.in_coda);
}

async function lavora() {
    const cfg = leggiConfig();
    mkdirSync(cfg.cartella, { recursive: true });
    registra('AVVIO    ', 'ponte ' + VERSIONE + ', cartella ' + cfg.cartella);
    avviaSportello(cfg);
    ascoltaMacchine(cfg);   // v1.8.0: in parallelo al giro di ogni minuto
    let erroriDiFila = 0;
    for (;;) {
        try {
            await giro(cfg);
            await easyRichieste(cfg).catch(() => {});   // senza internet: riprova al giro dopo
            await easySeServe(cfg);
            await easyElenchiSeServe(cfg);
            await backupSeServe(cfg);
            if (erroriDiFila) registra('RIPRESO  ', 'collegamento di nuovo a posto');
            erroriDiFila = 0;
        } catch (e) {
            erroriDiFila++;
            // senza internet non riempio il registro: scrivo il primo errore e poi uno ogni ora
            if (erroriDiFila === 1 || erroriDiFila % 60 === 0) registra('ERRORE   ', e.message);
        }
        await new Promise(ok => setTimeout(ok, OGNI_SECONDI * 1000));
    }
}

const comando = process.argv[2] || '';
if (comando === 'easy') {
    (async () => {
        const cfg = leggiConfig();
        if (!cfg.easy) throw new Error('config.json: manca la voce "easy" con "url"');
        await easySeServe(cfg, true);
        console.log('Fatto: vedi il registro in ' + join(QUI, 'log'));
    })().catch(e => { console.error('ERRORE: ' + e.message); process.exit(1); });
} else if (comando === 'pagamenti') {
    (async () => {
        const cfg = leggiConfig();
        if (!cfg.easy) throw new Error('config.json: manca la voce "easy" con "url"');
        console.log('Pagamenti da: ' + cfg.easy.pagamenti_url);
        const r = await easyElenchiSeServe(cfg, true, ['pagamenti']);
        console.log('Fatto: ' + (r.pagamenti || 0) + ' pagamenti copiati su Supabase');
    })().catch(e => { console.error('ERRORE: ' + e.message); process.exit(1); });
} else if (comando === 'elenchi') {
    (async () => {
        const cfg = leggiConfig();
        if (!cfg.easy) throw new Error('config.json: manca la voce "easy" con "url"');
        ELENCHI.forEach(n => console.log(n + ' da: ' + cfg.easy[n + '_url']));
        const r = await easyElenchiSeServe(cfg, true);
        console.log('Fatto: ' + ELENCHI.map(n => (r[n] || 0) + ' ' + n).join(', ') + ' copiati su Supabase');
    })().catch(e => { console.error('ERRORE: ' + e.message); process.exit(1); });
} else if (comando === 'macchine') {
    (async () => {
        const cfg = leggiConfig();
        if (!cfg.easy) throw new Error('config.json: manca la voce "easy" con "url"');
        const id = Number(process.argv[3]);
        if (!(id > 0)) throw new Error('scrivi il numero del cliente EASY, es. node ponte.mjs macchine 27844');
        console.log('Macchine da: ' + cfg.easy.macchine_url + '?idanagrafiche=' + id);
        const righe = await easyMacchineCliente(cfg, id);
        righe.forEach(r => console.log('  ' + [r.data, r.tipo, r.attrezzo, r.marca, r.modello, r.matricola ? 'matr. ' + r.matricola : '', r.descrizione].filter(Boolean).join(' | ')));
        console.log('Fatto: ' + righe.length + ' righe (non salvate: e\' solo una prova)');
    })().catch(e => { console.error('ERRORE: ' + e.message); process.exit(1); });
} else if (comando === 'stampanti') {
    // v1.9.0: nomi delle stampanti installate (da copiare in config.json, voce "stampa" > "stampante")
    esegui('powershell.exe', ['-NoProfile', '-Command', 'Get-Printer | Select-Object Name, PortName, Default | Format-Table -AutoSize | Out-String -Width 200'], 30)
        .then(t => console.log(t)).catch(e => { console.error('ERRORE: ' + e.message); process.exit(1); });
} else if (comando === 'stampa') {
    (async () => {
        const cfg = leggiConfig();
        const file = resolve(process.argv[3] || '');
        if (!process.argv[3] || !existsSync(file)) throw new Error('scrivi il percorso di un PDF, es. node ponte.mjs stampa C:\\AGRIDESK\\prova.pdf');
        if (!cfg.stampa) throw new Error('config.json: manca la voce "stampa" con "programma" (SumatraPDF.exe)');
        await stampaPdf(cfg, file);
        console.log('Fatto: mandato in stampa su ' + (cfg.stampa.stampante || 'stampante predefinita'));
    })().catch(e => { console.error('ERRORE: ' + e.message); process.exit(1); });
} else if (comando === 'backup') {
    (async () => { const cfg = leggiConfig(); await backupSeServe(cfg, true); })()
        .catch(e => { console.error('ERRORE: ' + e.message); process.exit(1); });
} else if (comando === 'prova') {
    prova().catch(e => { console.error('ERRORE: ' + e.message); process.exit(1); });
} else {
    lavora().catch(e => { registra('FERMO    ', e.message); process.exit(1); });
}
