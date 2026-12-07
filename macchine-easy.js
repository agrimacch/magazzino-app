
// ============================================================
// dic 2026: MACCHINE DEL CLIENTE DA EASY (richieste di intervento e rapportini)
// ------------------------------------------------------------
// Scelto un cliente EASY, l'app mostra le sue macchine: prima quelle gia' copiate su Supabase (easy_macchine),
// intanto chiede al ponte di rileggerle da EASY (easy_macchine_richieste) e aggiorna l'elenco appena arrivano.
// EASY da' una riga per ogni vendita (tipo GAR, al carico della macchina al cliente) e per ogni riparazione (RIP):
// le raggruppo per macchina (matricola se c'e', altrimenti attrezzo + marca + modello).
// Uso: anaMacchineMostra({ box: 'id-contenitore', idanagrafiche: 123, onScelta: (m) => {...} })
//      m = { attrezzo, marca, modello, matricola }
// Script: supabase/easy-macchine.sql (senza tabelle il riquadro dice di eseguirlo).
// ============================================================

const ANA_MAC_ATTESA_MS = 25000;            // dopo 25 s senza risposta: server spento o lento
const ANA_MAC_RILEGGI_MS = 2 * 60000;       // se la copia ha meno di 2 minuti non la richiedo
let anaMacTurno = 0;                        // l'ultima chiamata vince (cambiando cliente)

function anaMacNorm(v) {
    return String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim().toUpperCase();
}

// Matricola "pulita" per confrontare: senza spazi/trattini e senza l'anno in fondo (es. "17AIEACL603 - 2023")
function anaMacChiaveMatricola(m) {
    return anaMacNorm(m).replace(/\s*-\s*(19|20)\d{2}$/, '').replace(/[\s\-./]/g, '');
}

// Nelle righe di vendita (GAR) il modello spesso e' vuoto ed e' nella descrizione ("MOTOSEGA ECHO CS280TES"):
// tolgo attrezzo e marca dalla descrizione e resta il modello
function anaMacModello(r) {
    if (r.modello) return anaMacNorm(r.modello);
    let d = anaMacNorm(r.descrizione);
    if (!d) return '';
    [anaMacNorm(r.attrezzo), anaMacNorm(r.marca)].filter(Boolean).forEach(t => { d = d.split(t).join(' '); });
    return d.replace(/\s+/g, ' ').trim();
}

function anaMacRaggruppa(righe) {
    const gruppi = new Map();
    (righe || []).forEach(r => {
        const matr = anaMacChiaveMatricola(r.matricola);
        const modello = anaMacModello(r);
        const chiave = matr ? 'M:' + matr : 'A:' + [anaMacNorm(r.attrezzo), anaMacNorm(r.marca), modello.replace(/[\s\-]/g, '')].join('|');
        let g = gruppi.get(chiave);
        if (!g) { g = { attrezzo: '', marca: '', modello: '', matricola: '', venduta: '', ultimaRip: '', nRip: 0, ultima: '' }; gruppi.set(chiave, g); }
        const data = String(r.data || '').slice(0, 10);
        const tipo = anaMacNorm(r.tipo);
        if (tipo === 'GAR') { if (data && (!g.venduta || data < g.venduta)) g.venduta = data; }
        else { g.nRip++; if (data > g.ultimaRip) g.ultimaRip = data; }
        // i dati piu' recenti vincono (prima i campi vuoti)
        const recente = data >= g.ultima;
        if (recente) g.ultima = data;
        const metti = (campo, valore) => { if (valore && (recente || !g[campo])) g[campo] = valore; };
        metti('attrezzo', anaMacNorm(r.attrezzo));
        metti('marca', anaMacNorm(r.marca));
        metti('modello', modello);
        metti('matricola', anaMacNorm(r.matricola).replace(/\s*-\s*(19|20)\d{2}$/, ''));
    });
    // Vendita (GAR) con il MODELLO scritto al posto della matricola (es. "XZ5L127"): la unisco alla macchina
    // dello stesso attrezzo e marca che ha quel modello
    const lista = Array.from(gruppi.values());
    const pulito = v => anaMacNorm(v).replace(/[\s\-./]/g, '');
    lista.filter(g => !g.nRip && g.venduta && g.matricola).forEach(g => {
        const altra = lista.find(x => x !== g && !x.unita && x.attrezzo === g.attrezzo && x.marca === g.marca && x.modello && pulito(x.modello) === pulito(g.matricola));
        if (!altra) return;
        if (!altra.venduta || g.venduta < altra.venduta) altra.venduta = g.venduta;
        g.unita = true;
    });
    return lista.filter(g => !g.unita).sort((a, b) => String(b.ultima).localeCompare(String(a.ultima)) || a.attrezzo.localeCompare(b.attrezzo));
}

function anaMacDataIt(d) {
    const p = String(d || '').slice(0, 10).split('-');
    return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : '';
}

function anaMacElencoHtml(gruppi) {
    if (!gruppi.length) return '<p class="ana-mac-vuoto">In EASY questo cliente non ha macchine: scrivila a mano qui sotto.</p>';
    return gruppi.map((g, i) =>
        '<button type="button" class="ana-mac-voce" data-ana-mac="' + i + '">' +
            '<strong>' + anaEsc([g.attrezzo, g.marca, g.modello].filter(Boolean).join(' ')) + '</strong>' +
            (g.matricola ? ' <span class="ana-mac-matr">matr. ' + anaEsc(g.matricola) + '</span>' : '') +
            '<small>' + [g.venduta ? 'venduta il ' + anaMacDataIt(g.venduta) : '',
                g.nRip ? (g.nRip === 1 ? '1 riparazione' : g.nRip + ' riparazioni') + ', ultima il ' + anaMacDataIt(g.ultimaRip) : ''].filter(Boolean).join(' &middot; ') + '</small>' +
        '</button>').join('');
}

async function anaMacLeggiCopia(id) {
    const { data, error } = await supabaseClient.from('easy_macchine')
        .select('riga, data, attrezzo, marca, modello, matricola, descrizione, tipo, aggiornato_il')
        .eq('idanagrafiche', id).order('riga', { ascending: true }).limit(2000);
    if (error) throw error;
    return data || [];
}

// Disegna il riquadro "Macchine del cliente in EASY" e lo tiene aggiornato
async function anaMacchineMostra(opz) {
    const box = document.getElementById(opz.box);
    if (!box) return;
    const turno = ++anaMacTurno;
    const id = Number(opz.idanagrafiche);
    if (!(id > 0)) {
        box.innerHTML = opz.nuovo ? '<p class="ana-mac-vuoto">Cliente nuovo: le macchine si potranno scegliere quando EASY l&#39;avr&agrave; creato. Intanto scrivila a mano.</p>' : '';
        box.classList.toggle('hidden', !opz.nuovo);
        return;
    }
    box.classList.remove('hidden');
    let gruppi = [];
    const disegna = (stato) => {
        if (turno !== anaMacTurno || !document.body.contains(box)) return false;
        box.innerHTML = '<div class="ana-mac-testa"><span>&#128668; Macchine del cliente in EASY</span>' +
                '<button type="button" class="ana-mac-aggiorna" data-ana-mac-agg="1" title="Rileggi da EASY">&#128260;</button></div>' +
            '<div class="ana-mac-stato">' + stato + '</div>' +
            '<div class="ana-mac-lista">' + (gruppi.length || !/&#8987;/.test(stato) ? anaMacElencoHtml(gruppi) : '') + '</div>';
        return true;
    };
    box.onclick = (e) => {
        const b = e.target.closest('[data-ana-mac]');
        if (b) {
            const g = gruppi[Number(b.dataset.anaMac)];
            if (!g) return;
            box.querySelectorAll('.ana-mac-voce').forEach(x => x.classList.toggle('ana-mac-scelta', x === b));
            if (opz.onScelta) opz.onScelta({ attrezzo: g.attrezzo, marca: g.marca, modello: g.modello, matricola: g.matricola });
            return;
        }
        if (e.target.closest('[data-ana-mac-agg]')) anaMacchineMostra(Object.assign({}, opz, { forza: true }));
    };

    // 1. la copia su Supabase (subito)
    let copia = [];
    try {
        copia = await anaMacLeggiCopia(id);
    } catch (err) {
        if (turno !== anaMacTurno) return;
        const manca = /easy_macchine|42P01|PGRST205|schema cache/i.test((err.code || '') + ' ' + (err.message || ''));
        box.innerHTML = '<p class="ana-mac-vuoto">' + (manca
            ? 'Per vedere le macchine del cliente va eseguito su Supabase lo script <strong>supabase/easy-macchine.sql</strong>.'
            : 'Macchine del cliente non lette: ' + anaEsc(err.message || err)) + '</p>';
        return;
    }
    gruppi = anaMacRaggruppa(copia);
    const quando = copia.length ? new Date(copia[0].aggiornato_il) : null;
    const fresca = quando && Date.now() - quando.getTime() < ANA_MAC_RILEGGI_MS && !opz.forza;
    if (fresca) { disegna('Aggiornato alle ' + quando.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })); return; }
    if (!disegna('&#8987; Leggo le macchine da EASY...')) return;

    // 2. domanda al ponte e attesa della risposta
    let richiesta = null;
    try {
        const { data, error } = await supabaseClient.from('easy_macchine_richieste')
            .insert([{ idanagrafiche: id, created_by: (typeof loggedInUserEmail !== 'undefined' && loggedInUserEmail) || null }]).select('id').single();
        if (error) throw error;
        richiesta = data;
    } catch (err) {
        disegna('Non riesco a chiedere le macchine a EASY: ' + anaEsc(err.message || err) + (copia.length ? ' (qui sotto l&#39;ultimo elenco)' : ''));
        return;
    }
    const inizio = Date.now();
    while (Date.now() - inizio < ANA_MAC_ATTESA_MS) {
        await new Promise(ok => setTimeout(ok, 1500));
        if (turno !== anaMacTurno || !document.body.contains(box)) return;
        const { data: r } = await supabaseClient.from('easy_macchine_richieste').select('stato, errore').eq('id', richiesta.id).maybeSingle();
        if (r && r.stato === 'FATTA') {
            try { gruppi = anaMacRaggruppa(await anaMacLeggiCopia(id)); } catch (e) { /* resta la copia di prima */ }
            disegna('Aggiornato adesso da EASY');
            return;
        }
        if (r && r.stato === 'ERRORE') {
            disegna('EASY non ha risposto: ' + anaEsc(r.errore || '') + (copia.length ? ' (qui sotto l&#39;ultimo elenco)' : ''));
            return;
        }
    }
    disegna('Il server aziendale non ha risposto (spento o senza internet?)' + (copia.length ? ': qui sotto l&#39;ultimo elenco' : ': scrivi la macchina a mano') +
        '. <button type="button" class="ana-mac-riprova" data-ana-mac-agg="1">Riprova</button>');
}

function anaMacchineNascondi(boxId) {
    anaMacTurno++;
    const box = document.getElementById(boxId);
    if (box) { box.innerHTML = ''; box.classList.add('hidden'); }
}

window.anaMacchineMostra = anaMacchineMostra;
window.anaMacchineNascondi = anaMacchineNascondi;
