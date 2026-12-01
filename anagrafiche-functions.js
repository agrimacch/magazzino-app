// ============================================================
// AGRIDESK - ANAGRAFICHE CLIENTI DA EASY (v8.7.0)
// ------------------------------------------------------------
// Ricerca dei clienti nella copia delle anagrafiche di EASY (tabella easy_anagrafiche, la riempie il
// ponte sul server leggendo EASY: vedi server/ponte.mjs e supabase/easy-anagrafiche.sql).
// L'app NON scrive in EASY (per ora): cerca e, scelto un cliente, compila i campi del modulo.
//
// Uso:  anaCollega({ input: 'ord-cliente', onScelta: (cliente) => {...},
//                    azioni: (testo) => [{ html: '&#10133; Nuovo cliente', onClick: (testo) => {...} }] })
//   azioni = voci fisse in fondo all'elenco (es. "Nuovo cliente", "MACCHINA DA PROVE"), anche se non trova niente
//   - scrivendo nel campo (almeno 2 caratteri) compare l'elenco dei clienti di EASY
//   - ogni parola deve esserci (nome, C.F., P.IVA, telefono, e-mail, codice EASY; NON via, CAP, citta', provincia)
//   - frecce su/giu' + Invio per scegliere, Esc per chiudere
// Se la tabella non c'e' ancora (script non eseguito) il campo resta un normale campo di testo.
// ============================================================

const ANA_MAX = 12;
let anaNonDisponibile = false;   // tabella mancante o senza permessi: smetto di cercare

function anaEsc(v) {
    return String(v === null || v === undefined ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Nome da usare sui documenti: ragione sociale fiscale (se manca, quella del documento)
function anaNome(c) {
    return (c.ragsocfiscale || [c.ragsocdoc1, c.ragsocdoc2].filter(Boolean).join(' ') || '').trim();
}

// "VIA CAPITELLO 11, 31059 ZERO BRANCO (TV)"
function anaIndirizzo(c) {
    const luogo = [c.cap, c.citta].filter(Boolean).join(' ') + (c.provincia ? ' (' + c.provincia + ')' : '');
    return [c.via, luogo.trim()].filter(Boolean).join(', ');
}

function anaTelefono(c) {
    return [c.tel1, c.tel2].filter(Boolean).join(' - ');
}

async function anaCerca(testo) {
    if (anaNonDisponibile || typeof supabaseClient === 'undefined') return [];
    const parole = String(testo || '').toUpperCase().replace(/[%_,]/g, ' ').split(/\s+/).filter(p => p.length >= 1).slice(0, 5);
    if (!parole.length) return [];
    let q = supabaseClient.from('easy_anagrafiche')
        .select('id,ragsocfiscale,ragsocdoc1,ragsocdoc2,via,cap,citta,provincia,codfisc,piva,tel1,tel2,email,attivo,disabilitato,bloccato,pec:dati->>pec,sdi:dati->>sdi,pagamento:dati->>pagamento')
        .eq('attivo', true).eq('disabilitato', false);
    parole.forEach(p => { q = q.ilike('cerca', '%' + p + '%'); });
    const { data, error } = await q.order('ragsocfiscale', { ascending: true }).limit(ANA_MAX + 1);
    if (error) {
        // 42P01 / PGRST205 = tabella non ancora creata: niente ricerca, nessun errore a video
        if (/easy_anagrafiche|42P01|PGRST205|schema cache/i.test((error.code || '') + ' ' + (error.message || ''))) anaNonDisponibile = true;
        console.warn('Ricerca anagrafiche EASY non disponibile:', error.message);
        return [];
    }
    return data || [];
}

function anaVoceHtml(c, i, attiva) {
    const sotto = [anaIndirizzo(c), anaTelefono(c)].filter(Boolean).map(anaEsc).join(' &middot; ');
    const fisc = [c.codfisc ? 'C.F. ' + c.codfisc : '', c.piva ? 'P.IVA ' + c.piva : ''].filter(Boolean).map(anaEsc).join(' &middot; ');
    return '<button type="button" class="mac-picker-voce ana-voce' + (attiva ? ' ana-attiva' : '') + '" data-ana-i="' + i + '">' +
        '<span class="ana-nome">' + anaEsc(anaNome(c)) + (c.bloccato ? ' <span class="ana-bloccato">BLOCCATO</span>' : '') + '</span>' +
        '<span class="ana-cod">EASY ' + c.id + '</span>' +
        (sotto ? '<span class="ana-sotto">' + sotto + '</span>' : '') +
        (fisc ? '<span class="ana-sotto">' + fisc + '</span>' : '') +
        '</button>';
}

function anaCollega(opz) {
    const input = document.getElementById(opz.input);
    if (!input || input.dataset.anaCollegato) return;
    input.dataset.anaCollegato = '1';
    // contenitore per posizionare l'elenco sotto il campo
    const box = document.createElement('div');
    box.className = 'mac-picker ana-picker';
    input.parentNode.insertBefore(box, input);
    box.appendChild(input);
    const lista = document.createElement('div');
    lista.className = 'mac-picker-lista ana-lista hidden';
    box.appendChild(lista);

    let risultati = [];
    let attiva = -1;
    let timer = null;
    let ultimaRicerca = '';

    const chiudi = () => { lista.classList.add('hidden'); lista.innerHTML = ''; risultati = []; attiva = -1; };
    let azioni = [];
    const disegna = (testo) => {
        azioni = typeof opz.azioni === 'function' ? (opz.azioni(testo) || []) : [];
        const htmlAzioni = azioni.map((a, i) => '<button type="button" class="mac-picker-voce ana-azione" data-ana-az="' + i + '">' + a.html + '</button>').join('');
        if (!risultati.length) {
            lista.innerHTML = '<div class="mac-picker-vuoto">Nessun cliente di EASY trovato per &quot;' + anaEsc(testo) + '&quot;' +
                (htmlAzioni ? ':' : ': puoi scrivere i dati a mano.') + '</div>' + htmlAzioni;
        } else {
            lista.innerHTML = '<div class="mac-picker-vuoto ana-titolo">&#128101; Clienti EASY</div>' +
                risultati.slice(0, ANA_MAX).map((c, i) => anaVoceHtml(c, i, i === attiva)).join('') +
                (risultati.length > ANA_MAX ? '<div class="mac-picker-vuoto">... altri: scrivi di pi&ugrave; (cognome e nome, C.F., P.IVA o telefono)</div>' : '') +
                htmlAzioni;
        }
        lista.classList.remove('hidden');
    };
    const scegli = (i) => {
        const c = risultati[i];
        if (!c) return;
        chiudi();
        input.value = anaNome(c);
        if (opz.onScelta) opz.onScelta(c);
    };

    input.addEventListener('input', () => {
        if (opz.onScrivi) opz.onScrivi(input.value);
        clearTimeout(timer);
        const testo = input.value.trim();
        if (testo.length < 2 || anaNonDisponibile) { chiudi(); return; }
        timer = setTimeout(async () => {
            ultimaRicerca = testo;
            const r = await anaCerca(testo);
            if (ultimaRicerca !== testo || document.activeElement !== input) return;   // nel frattempo ha scritto altro
            risultati = r;
            attiva = -1;
            disegna(testo);
        }, 250);
    });
    input.addEventListener('keydown', (e) => {
        if (lista.classList.contains('hidden') || !risultati.length) { if (e.key === 'Escape') chiudi(); return; }
        const n = Math.min(risultati.length, ANA_MAX);
        if (e.key === 'ArrowDown') { e.preventDefault(); attiva = (attiva + 1) % n; disegna(input.value.trim()); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); attiva = (attiva - 1 + n) % n; disegna(input.value.trim()); }
        else if (e.key === 'Enter' && attiva >= 0) { e.preventDefault(); scegli(attiva); }
        else if (e.key === 'Escape') { e.preventDefault(); chiudi(); }
    });
    // mousedown (non click): scelgo prima che il campo perda il focus
    lista.addEventListener('mousedown', (e) => {
        const az = e.target.closest('[data-ana-az]');
        if (az) {
            e.preventDefault();
            const a = azioni[parseInt(az.dataset.anaAz, 10)];
            const testo = input.value.trim();
            chiudi();
            if (a && a.onClick) a.onClick(testo);
            return;
        }
        const b = e.target.closest('[data-ana-i]');
        if (!b) return;
        e.preventDefault();
        scegli(parseInt(b.dataset.anaI, 10));
    });
    input.addEventListener('blur', () => setTimeout(chiudi, 150));
}

window.anaCollega = anaCollega;
window.anaNome = anaNome;
window.anaIndirizzo = anaIndirizzo;
window.anaTelefono = anaTelefono;
