// ============================================================
// AGRIDESK - SERVIZIO PONTE SUL SERVER AZIENDALE (v1.2.1, app v8.6.0)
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
// Verso internet si collega solo lui (HTTPS verso Supabase).
// Scrive SOLO dentro la cartella indicata in config.json.
//
// Comandi (dal Prompt dei comandi, nella cartella C:\AGRIDESK\ponte):
//   node ponte.mjs prova    -> controlla il collegamento e la cartella, poi esce
//   node ponte.mjs backup   -> fa SUBITO il backup di oggi, poi esce (prova)
//   node ponte.mjs          -> lavora sempre (cosi' lo avvia il servizio di Windows)
// Il registro e' in C:\AGRIDESK\ponte\log\ponte-AAAA-MM.log
// ============================================================

import { readFileSync, mkdirSync, existsSync, renameSync, writeFileSync, appendFileSync, unlinkSync, readdirSync, rmSync } from 'node:fs';
import { join, dirname, resolve, sep, basename } from 'node:path';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { createReadStream, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const VERSIONE = '1.2.1';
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
    return c;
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
            if (l.azione === 'SALVA') await salva(cfg, l);
            else if (l.azione === 'CESTINA') await cestina(cfg, l);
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
    writeFileSync(join(QUI, 'stato.json'), JSON.stringify(s, null, 2));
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
    registra('PROVA    ', 'riuscita, in coda ' + j.in_coda);
}

async function lavora() {
    const cfg = leggiConfig();
    mkdirSync(cfg.cartella, { recursive: true });
    registra('AVVIO    ', 'ponte ' + VERSIONE + ', cartella ' + cfg.cartella);
    avviaSportello(cfg);
    let erroriDiFila = 0;
    for (;;) {
        try {
            await giro(cfg);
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
if (comando === 'backup') {
    (async () => { const cfg = leggiConfig(); await backupSeServe(cfg, true); })()
        .catch(e => { console.error('ERRORE: ' + e.message); process.exit(1); });
} else if (comando === 'prova') {
    prova().catch(e => { console.error('ERRORE: ' + e.message); process.exit(1); });
} else {
    lavora().catch(e => { registra('FERMO    ', e.message); process.exit(1); });
}
