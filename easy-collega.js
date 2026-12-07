// ========================================
// COLLEGA A EASY (v9.5.0) - marche e attrezzi del Listino <-> elenchi di EASY
// ----------------------------------------
// EASY NON crea marche ne' attrezzi: al carico di una macchina venduta (richiesta CARICO) la funzione server-ponte
// manda marca e attrezzo col nome ESATTO che hanno in EASY:
//   1) il collegamento scelto qui (tabella easy_collegamenti: tipo, nostro, easy)
//   2) se non c'e': lo stesso testo nell'elenco di EASY (maiuscole e spazi a parte) -> "uguale in EASY"
//   3) se non c'e' neanche quello: il carico aspetta e arriva un messaggio Telegram (crearlo in EASY o collegarlo qui)
// Elenchi di EASY copiati dal ponte ogni ora: easy_marche, easy_attrezzi (supabase/easy-marche-attrezzi.sql).
// Il Listino non viene toccato. Pagina solo per gli admin (pulsante "Collega a EASY" nel Listino).
// ========================================

let easyColDati = null;      // { marche: [], attrezzi: [], coll: { 'MARCA|TESTO': 'EASY' }, nostri: { MARCA: [{ testo, n }], ATTREZZO: [...] } }
let easyColTipo = 'MARCA';

function easyColNorm(v) {
    return String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim().toUpperCase();
}

function easyColEsc(v) {
    return String(v === null || v === undefined ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function easyColAdmin() {
    return typeof currentUserRole !== 'undefined' && currentUserRole === 'admin';
}

// Pulsante nel Listino: solo per gli admin
function easyColAggiornaPulsante() {
    const btn = document.getElementById('listino-btn-easy');
    if (btn) btn.classList.toggle('hidden', !easyColAdmin());
}

// Nome in EASY uguale al nostro testo (maiuscole e spazi a parte)
function easyColUguale(elenco, testo) {
    const n = easyColNorm(testo);
    return elenco.find(d => easyColNorm(d) === n) || null;
}

async function easyColCarica() {
    const tutte = async (tabella, campi) => {
        let righe = [];
        for (let da = 0; da < 50000; da += 1000) {
            const { data, error } = await supabaseClient.from(tabella).select(campi).range(da, da + 999);
            if (error) throw error;
            righe = righe.concat(data || []);
            if (!data || data.length < 1000) break;
        }
        return righe;
    };
    const [m, a, c] = await Promise.all([
        tutte('easy_marche', 'descrizione'), tutte('easy_attrezzi', 'descrizione'), tutte('easy_collegamenti', 'tipo,nostro,easy')
    ]);
    const ordina = l => l.map(x => x.descrizione).sort((x, y) => easyColNorm(x).localeCompare(easyColNorm(y)));
    const coll = {};
    c.forEach(x => { coll[x.tipo + '|' + x.nostro] = x.easy; });
    // marche e attrezzi del nostro Listino (articoli attivi), con quanti articoli li usano
    if ((!listinoArticoli || !listinoArticoli.length) && typeof listinoArticoliAggiorna === 'function') await listinoArticoliAggiorna();
    const conta = campo => {
        const mappa = {};
        (listinoArticoli || []).filter(x => x.attivo !== false).forEach(x => {
            const t = easyColNorm(x[campo]);
            if (t) mappa[t] = (mappa[t] || 0) + 1;
        });
        return Object.keys(mappa).sort().map(t => ({ testo: t, n: mappa[t] }));
    };
    easyColDati = { marche: ordina(m), attrezzi: ordina(a), coll: coll, nostri: { MARCA: conta('marchio'), ATTREZZO: conta('attrezzo') } };
}

// Stato di un nostro valore: collegato a mano / uguale in EASY / manca
function easyColStato(tipo, testo) {
    const elenco = tipo === 'MARCA' ? easyColDati.marche : easyColDati.attrezzi;
    const scelto = easyColDati.coll[tipo + '|' + testo];
    if (scelto) return { cod: 'COLLEGATO', easy: scelto, presente: elenco.includes(scelto) };
    const uguale = easyColUguale(elenco, testo);
    if (uguale !== null) return { cod: 'UGUALE', easy: uguale, presente: true };
    return { cod: 'MANCA', easy: '', presente: false };
}

function easyColCreaModal() {
    if (document.getElementById('easy-col-modal')) return;
    const div = document.createElement('div');
    div.id = 'easy-col-modal';
    div.className = 'modal hidden';
    div.innerHTML =
        '<div class="modal-content easy-col-content">' +
            '<div class="modal-header">' +
                '<h3>&#128279; Collega a EASY</h3>' +
                '<button type="button" class="modal-close" id="easy-col-chiudi">&times;</button>' +
            '</div>' +
            '<p class="mac-aiuto">EASY non crea marche n&eacute; attrezzi: quando una macchina venduta viene consegnata, a EASY vanno ' +
                '<strong>marca e attrezzo col nome che hanno in EASY</strong>. Qui scegli, una volta sola, il nome EASY di ogni marca / attrezzo ' +
                'del nostro Listino. Quelli scritti uguali si collegano da soli. Se in EASY manca, crealo in EASY: entro un&#39;ora compare qui ' +
                '(e il carico fermo riparte da solo). Il Listino non viene modificato.</p>' +
            '<div class="easy-col-schede">' +
                '<button type="button" class="btn-back" data-easy-col-tipo="MARCA">Marche</button>' +
                '<button type="button" class="btn-back" data-easy-col-tipo="ATTREZZO">Attrezzi</button>' +
            '</div>' +
            '<div class="easy-col-filtri">' +
                '<input type="text" id="easy-col-cerca" placeholder="&#128269; Cerca..." autocomplete="off">' +
                '<label><input type="checkbox" id="easy-col-solo-mancanti" checked> solo da sistemare</label>' +
            '</div>' +
            '<div id="easy-col-riepilogo" class="easy-col-riepilogo"></div>' +
            '<div id="easy-col-lista" class="easy-col-lista"></div>' +
            '<div class="modal-buttons"><button type="button" class="btn-secondary" id="easy-col-chiudi2">Chiudi</button></div>' +
        '</div>';
    document.body.appendChild(div);
    const chiudi = () => div.classList.add('hidden');
    document.getElementById('easy-col-chiudi').addEventListener('click', chiudi);
    document.getElementById('easy-col-chiudi2').addEventListener('click', chiudi);
    div.querySelectorAll('[data-easy-col-tipo]').forEach(b => b.addEventListener('click', () => { easyColTipo = b.dataset.easyColTipo; easyColRender(); }));
    document.getElementById('easy-col-cerca').addEventListener('input', easyColRender);
    document.getElementById('easy-col-solo-mancanti').addEventListener('change', easyColRender);
    document.getElementById('easy-col-lista').addEventListener('change', e => {
        const sel = e.target.closest('select[data-easy-col]');
        if (sel) easyColSalva(sel);
    });
}

async function easyColApri() {
    if (!easyColAdmin()) return;
    easyColCreaModal();
    const modal = document.getElementById('easy-col-modal');
    document.getElementById('easy-col-lista').innerHTML = '<p style="text-align:center">&#8987; Caricamento...</p>';
    document.getElementById('easy-col-riepilogo').innerHTML = '';
    modal.classList.remove('hidden');
    try {
        await easyColCarica();
    } catch (e) {
        document.getElementById('easy-col-lista').innerHTML = '<p>&#10060; Non riesco a leggere gli elenchi di EASY: ' + easyColEsc(e.message || e) +
            '<br>Esegui su Supabase lo script <strong>supabase/easy-marche-attrezzi.sql</strong> e aggiorna il ponte (comando <strong>node ponte.mjs elenchi</strong>).</p>';
        return;
    }
    easyColRender();
}

function easyColRender() {
    if (!easyColDati) return;
    const tipo = easyColTipo;
    document.querySelectorAll('#easy-col-modal [data-easy-col-tipo]').forEach(b => {
        b.classList.toggle('btn-primary', b.dataset.easyColTipo === tipo);
        b.classList.toggle('btn-back', b.dataset.easyColTipo !== tipo);
    });
    const elenco = tipo === 'MARCA' ? easyColDati.marche : easyColDati.attrezzi;
    const nostri = easyColDati.nostri[tipo];
    const stati = nostri.map(x => ({ x: x, s: easyColStato(tipo, x.testo) }));
    const daSistemare = s => s.cod === 'MANCA' || (s.cod === 'COLLEGATO' && !s.presente);
    const mancano = stati.filter(y => daSistemare(y.s)).length;
    const nome = tipo === 'MARCA' ? 'marche' : 'attrezzi';
    document.getElementById('easy-col-riepilogo').innerHTML =
        '<strong>' + nostri.length + '</strong> ' + nome + ' nel Listino &middot; ' +
        (mancano ? '<span class="easy-col-rosso">&#9888;&#65039; ' + mancano + ' da sistemare</span>' : '<span class="easy-col-verde">&#9989; tutte collegate</span>') +
        ' &middot; ' + elenco.length + ' ' + nome + ' in EASY';
    if (!elenco.length) {
        document.getElementById('easy-col-lista').innerHTML = '<p>&#9888;&#65039; L&#39;elenco delle ' + nome + ' di EASY &egrave; vuoto: ' +
            'sul server lancia <strong>node ponte.mjs elenchi</strong> (o aspetta il giro del ponte, ogni ora).</p>';
        return;
    }
    const cerca = easyColNorm(document.getElementById('easy-col-cerca').value);
    const soloMancanti = document.getElementById('easy-col-solo-mancanti').checked;
    const righe = stati.filter(y => (!soloMancanti || daSistemare(y.s)) && (!cerca || y.x.testo.includes(cerca) || easyColNorm(y.s.easy).includes(cerca)));
    if (!righe.length) {
        document.getElementById('easy-col-lista').innerHTML = '<p style="text-align:center">' + (soloMancanti && !cerca ? '&#9989; Niente da sistemare.' : 'Nessun risultato.') + '</p>';
        return;
    }
    const opzioni = valore => '<option value="">- non collegato -</option>' +
        (valore && !elenco.includes(valore) ? '<option value="' + easyColEsc(valore) + '" selected>' + easyColEsc(valore) + ' (non c&#39;&egrave; pi&ugrave; in EASY)</option>' : '') +
        elenco.map(d => '<option value="' + easyColEsc(d) + '"' + (d === valore ? ' selected' : '') + '>' + easyColEsc(d.trim()) + '</option>').join('');
    document.getElementById('easy-col-lista').innerHTML = righe.map(y => {
        const s = y.s;
        const tag = s.cod === 'UGUALE' ? '<span class="easy-col-tag ok">uguale in EASY</span>'
            : s.cod === 'COLLEGATO' ? (s.presente ? '<span class="easy-col-tag ok">collegato</span>' : '<span class="easy-col-tag no">collegato a un nome che EASY non ha pi&ugrave;</span>')
            : '<span class="easy-col-tag no">manca in EASY</span>';
        // "uguale": la tendina mostra il nome trovato, ma non e' salvato (se scegli altro, lo salvo)
        return '<div class="easy-col-riga">' +
            '<div class="easy-col-nostro"><strong>' + easyColEsc(y.x.testo) + '</strong> <small>' + y.x.n + ' art.</small><br>' + tag + '</div>' +
            '<select data-easy-col="' + easyColEsc(y.x.testo) + '" data-easy-auto="' + (s.cod === 'UGUALE' ? '1' : '') + '">' + opzioni(s.easy) + '</select>' +
        '</div>';
    }).join('');
}

async function easyColSalva(sel) {
    const tipo = easyColTipo;
    const nostro = sel.dataset.easyCol;
    const easy = sel.value;
    const chiave = tipo + '|' + nostro;
    sel.disabled = true;
    let error = null;
    if (!easy) {
        ({ error } = await supabaseClient.from('easy_collegamenti').delete().eq('tipo', tipo).eq('nostro', nostro));
        if (!error) delete easyColDati.coll[chiave];
    } else {
        ({ error } = await supabaseClient.from('easy_collegamenti').upsert([{
            tipo: tipo, nostro: nostro, easy: easy, updated_at: new Date().toISOString(),
            updated_by: typeof macUtente === 'function' ? macUtente() : null
        }], { onConflict: 'tipo,nostro' }));
        if (!error) easyColDati.coll[chiave] = easy;
    }
    sel.disabled = false;
    if (error) {
        await showCustomAlert('Collegamento non salvato:<br>' + easyColEsc(error.message), 'Errore', '&#10060;');
        easyColRender();
        return;
    }
    // la riga resta visibile finche' non si ridisegna (per poter correggere subito); il riepilogo si aggiorna
    const elenco = tipo === 'MARCA' ? easyColDati.marche : easyColDati.attrezzi;
    const mancano = easyColDati.nostri[tipo].filter(x => { const s = easyColStato(tipo, x.testo); return s.cod === 'MANCA' || (s.cod === 'COLLEGATO' && !s.presente); }).length;
    const riep = document.getElementById('easy-col-riepilogo');
    if (riep) {
        const nome = tipo === 'MARCA' ? 'marche' : 'attrezzi';
        riep.innerHTML = '<strong>' + easyColDati.nostri[tipo].length + '</strong> ' + nome + ' nel Listino &middot; ' +
            (mancano ? '<span class="easy-col-rosso">&#9888;&#65039; ' + mancano + ' da sistemare</span>' : '<span class="easy-col-verde">&#9989; tutte collegate</span>') +
            ' &middot; ' + elenco.length + ' ' + nome + ' in EASY &middot; <span class="easy-col-verde">&#10004; salvato</span>';
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const btn = document.getElementById('listino-btn-easy');
    if (btn) btn.addEventListener('click', easyColApri);
    easyColAggiornaPulsante();
});
