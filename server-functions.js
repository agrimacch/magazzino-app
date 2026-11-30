// ========================================
// ARCHIVIO SUL SERVER AZIENDALE (v8.6.0)
// ----------------------------------------
// I PDF di ordini, buoni e rapportini, oltre che su Drive (finche' non lo spegniamo), vengono salvati
// dal servizio "ponte" sul server in C:\AGRIDESK, con le stesse cartelle:
//   ORDINI CLIENTI / ORDINI CLIENTI <anno> / <nome del PDF>
// "Apri dal server" apre il PDF archiviato: funziona SOLO dalla rete dell'azienda (Wi-Fi o cavo).
// Da fuori il PDF si vede con "Stampa / PDF" (lo rifa' l'app dai dati).
// "Prova server" mostra se il ponte e' acceso e com'e' andato l'ultimo backup.
// Tabelle: server_stato (tutti), server_backup (admin). Script: supabase/server-archivio*.sql
// ========================================

let srvStato = null;
let srvStatoLetto = 0;

function srvEsc(v) {
    return String(v === null || v === undefined ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

async function srvCaricaStato(forza) {
    if (!forza && srvStato && Date.now() - srvStatoLetto < 5 * 60000) return srvStato;
    const { data, error } = await supabaseClient.from('server_stato').select('*').eq('id', 1).maybeSingle();
    if (error) throw error;
    srvStato = data || null;
    srvStatoLetto = Date.now();
    return srvStato;
}

// Percorso del PDF nell'archivio (uguale a quello di Drive)
function srvPercorso(cartella, anno, nome) {
    return cartella + '/' + cartella + ' ' + anno + '/' + nome;
}

// Percorso codificato per stare dentro onclick="srvApriPdf('...')" (anche con apostrofi: D'ANGELO)
function srvCodifica(percorso) {
    return encodeURIComponent(percorso).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29');
}

// Pulsante "Apri dal server" (classe = stile dei pulsanti piccoli della sezione)
function srvBottoneApri(percorso, classe) {
    return '<button type="button" class="btn-back ' + (classe || '') + '" title="Si apre solo dalla rete dell&#39;azienda (Wi-Fi o cavo)" ' +
        'onclick="event.stopPropagation(); srvApriPdf(&#39;' + srvCodifica(percorso) + '&#39;)">&#128452;&#65039; Apri dal server</button>';
}

// Apre il PDF archiviato in una nuova scheda (la scheda si apre subito, se no il browser la blocca)
async function srvApriPdf(percorsoCodificato) {
    const scheda = window.open('', '_blank');
    try {
        const st = await srvCaricaStato();
        if (!st || !st.indirizzo_lan) throw new Error('Il server non ha ancora comunicato il suo indirizzo: controlla che il servizio AGRIDESK Ponte sia acceso.');
        const { data } = await supabaseClient.auth.getSession();
        const token = data && data.session ? data.session.access_token : '';
        if (!token) throw new Error('Sessione scaduta: esci e rientra nell\'app.');
        const url = st.indirizzo_lan + '/pdf?p=' + percorsoCodificato + '&t=' + encodeURIComponent(token);
        if (scheda) scheda.location.href = url;
        else window.location.href = url;
    } catch (err) {
        if (scheda) scheda.close();
        await showCustomAlert(srvEsc(err.message || err) +
            '<br><br>Ricorda: il PDF archiviato si apre solo dalla <strong>rete dell&#39;azienda</strong>. Da fuori usa <strong>Stampa / PDF</strong>.',
            'Apri dal server', '&#9888;&#65039;');
    }
}

function srvTempoFa(iso) {
    if (!iso) return 'mai';
    const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (min < 2) return 'adesso';
    if (min < 120) return min + ' minuti fa';
    if (min < 48 * 60) return Math.round(min / 60) + ' ore fa';
    return Math.round(min / 1440) + ' giorni fa';
}

function srvData(g) {
    const p = String(g || '').slice(0, 10).split('-');
    return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : '';
}

// "Prova server": stato del ponte e ultimo backup
async function srvProva(btn) {
    if (btn) btn.disabled = true;
    try {
        const st = await srvCaricaStato(true);
        if (!st) throw new Error('Stato del server non trovato: esegui su Supabase supabase/server-archivio.sql');
        const min = st.ultimo_contatto ? (Date.now() - new Date(st.ultimo_contatto).getTime()) / 60000 : Infinity;
        const acceso = min <= 5;
        let righe = (acceso ? '&#9989; ' : '&#9888;&#65039; ') + '<strong>Ponte sul server</strong>: ultimo contatto ' + srvTempoFa(st.ultimo_contatto) +
            (st.versione_ponte ? ' (versione ' + srvEsc(st.versione_ponte) + ')' : '') +
            (acceso ? '' : '<br>Controlla che il server sia acceso e che il servizio <strong>AGRIDESK Ponte</strong> sia in esecuzione.') +
            '<br>Cartella: <strong>' + srvEsc(st.cartella || '-') + '</strong>' +
            (st.indirizzo_lan ? '<br>Indirizzo in azienda: ' + srvEsc(st.indirizzo_lan) : '');
        if (currentUserRole === 'admin') {
            const { data: b } = await supabaseClient.from('server_backup').select('*').order('giorno', { ascending: false }).limit(1);
            const ult = b && b[0];
            righe += '<br><br>' + (ult
                ? (ult.errori ? '&#9888;&#65039; ' : '&#9989; ') + '<strong>Ultimo backup</strong>: ' + srvData(ult.giorno) + ', ' +
                    Number(ult.tabelle).toLocaleString('it-IT') + ' tabelle, ' + Number(ult.righe).toLocaleString('it-IT') + ' righe, ' +
                    (ult.errori ? ult.errori + ' errori' : 'nessun errore')
                : '&#9888;&#65039; Nessun backup sul server registrato.');
        }
        await showCustomAlert(righe, acceso ? 'Server OK' : 'Server', acceso ? '&#10004;' : '&#9888;&#65039;');
    } catch (err) {
        await showCustomAlert('Non riesco a leggere lo stato del server:<br><br><strong>' + srvEsc(err.message || err) + '</strong>', 'Server', '&#10060;');
    }
    if (btn) btn.disabled = false;
}

window.srvApriPdf = srvApriPdf;
window.srvProva = srvProva;
