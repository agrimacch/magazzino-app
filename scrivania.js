// ============================================================
// SCRIVANIA - vista operativa della Dashboard (grafica nuova fase 5, dic 2026)
// NON calcola dati nuovi: legge gli avvisi che l'app mostra gia'
//  - riquadro listini fornitori (listini-fornitori-functions.js)
//  - numerino Assistenza: richieste robot scadute/in scadenza oggi (richieste-robot-functions.js)
//  - campanella: modifiche al listino non ancora viste (listino-functions.js)
// e li mette in una lista "Da fare". Le azioni rapide aprono le sezioni con le
// stesse funzioni di sempre e si vedono solo se l'utente vede la card relativa.
// La scelta Classica / Scrivania si ricorda per UTENTE (user_metadata.vistaDashboard),
// come il menu ridotto e i colori per daltonici.
// ============================================================
(function () {
    'use strict';

    const AGD_CHIAVE_VISTA = 'agdVistaDashboard';

    // ---------- Icone (a linea, come nel resto della grafica nuova) ----------
    const ICO = {
        alert: '<path d="M12 3l10 18H2zM12 10v5M12 18v.01"/>',
        robot: '<rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M2 13v2M22 13v2"/>',
        bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0"/>',
        ok: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
        plus: '<path d="M12 5v14M5 12h14"/>',
        box: '<path d="M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8"/>',
        doc: '<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7"/>',
        gift: '<path d="M4 10h16v11H4zM3 7h18v3H3zM12 7v14M12 7c-2-4-6-4-6-1s6 1 6 1 6 2 6-1-4-3-6 1"/>',
        list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
        scan: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M7 12h10"/>',
        cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'
    };

    function svg(nome, dim) {
        const d = dim || 20;
        return '<svg width="' + d + '" height="' + d + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">' + ICO[nome] + '</svg>';
    }

    function visibile(id) {
        const el = document.getElementById(id);
        return !!el && el.style.display !== 'none';
    }

    function el(tag, classe, testo) {
        const e = document.createElement(tag);
        if (classe) e.className = classe;
        if (testo !== undefined) e.textContent = testo;
        return e;
    }

    // Apre una sezione e poi (se c'e') preme un pulsante che esiste gia' in quella sezione
    function apriEPremi(sezione, selettore) {
        if (typeof openSection === 'function') openSection(sezione);
        if (selettore) {
            setTimeout(function () {
                const b = document.querySelector(selettore);
                if (b && b.offsetParent !== null) b.click();
            }, 250);
        }
    }

    // "1 scadute, 1 in scadenza oggi" (testo di richieste-robot-functions.js) -> "1 scaduta - 1 in scadenza oggi"
    function dettaglioRichieste(titolo) {
        const m = /(\d+)\s*scadute,\s*(\d+)\s*in scadenza oggi/.exec(titolo || '');
        if (!m) return 'Scadute o in scadenza oggi';
        const parti = [];
        const sc = parseInt(m[1], 10), og = parseInt(m[2], 10);
        if (sc) parti.push(sc + (sc === 1 ? ' scaduta' : ' scadute'));
        if (og) parti.push(og + ' in scadenza oggi');
        return parti.join(' \u00b7 ') || 'Scadute o in scadenza oggi';
    }

    // ---------- Da fare ----------
    function voci() {
        const lista = [];

        // 00) v9.5.0: bolle delle macchine da controllare (macchine-bolle.js, bolContaScrivania): nella Scrivania di tutti
        (window.bolleScrivania || []).forEach(function (b) {
            const d = b.data ? String(b.data).slice(8, 10) + '/' + String(b.data).slice(5, 7) : '';
            lista.push({
                ico: 'doc', tono: 'giallo',
                titolo: (b.bozza ? 'Bolla da registrare: ' : 'Bolla da controllare: ') + (b.fornitore ? b.fornitore + ' ' : '') + 'DDT ' + b.numero + (d ? ' del ' + d : ''),
                dettaglio: b.bozza ? 'Arrivata su Telegram' + (b.inviata_da ? ' da ' + b.inviata_da : '') + ', gi\u00e0 letta da Claude' : 'Registrata da ' + (typeof macChi === 'function' ? macChi(b.created_by) : (b.created_by || '')),
                bottone: b.bozza ? 'Registra' : 'Controlla',
                azione: function () { if (typeof bolApriDaScrivania === 'function') bolApriDaScrivania(b.id); }
            });
        });

        // 0) v9.6.0: macchine dall'app magazziniere (magazziniere-functions.js, magContaAvvisi)
        //    problemi segnalati, macchine PRONTE da avvisare (una voce per ordine), clienti da richiamare
        const mg = window.magAvvisiConteggio;
        if (mg) {
            const nomeM = function (x) { return [x.marchio, x.attrezzo, x.modello].filter(Boolean).join(' ') || x.riga_descrizione || 'Macchina'; };
            const ordN = function (x) { return x.ordine_numero ? x.ordine_numero + '/' + x.ordine_anno : ''; };
            const dataIt = function (ts) { const d = new Date(ts); return isNaN(d) ? '' : String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0'); };
            mg.problemi.forEach(function (x) {
                lista.push({
                    ico: 'alert', tono: 'rosso',
                    titolo: 'Problema: ' + nomeM(x) + (x.cliente ? ' di ' + x.cliente : ''),
                    dettaglio: (x.problema || '') + (x.problema_by ? ' \u00b7 ' + x.problema_by : ''),
                    bottone: 'Apri',
                    azione: function () { if (typeof magApriMacchina === 'function') magApriMacchina(x.id); }
                });
            });
            const visti = {};
            mg.daAvvisare.forEach(function (x) {
                const k = x.ordine_id || ('p' + x.id);
                if (visti[k]) return;
                visti[k] = true;
                const stesse = mg.daAvvisare.filter(function (y) { return (y.ordine_id || ('p' + y.id)) === k; });
                lista.push({
                    ico: 'ok', tono: 'giallo',
                    titolo: (stesse.length > 1 ? stesse.length + ' macchine' : nomeM(x)) + ' di ' + (x.cliente || '') + (stesse.length > 1 ? ' pronte' : ' \u00e8 pronta'),
                    dettaglio: 'PRONTA il ' + dataIt(x.pronta_at) + (x.pronta_by ? ' da ' + x.pronta_by : '') + (ordN(x) ? ' \u00b7 ordine ' + ordN(x) : ''),
                    bottone: 'Avvisa su WhatsApp',
                    azione: function () { if (typeof magAvvisaWhatsapp === 'function') magAvvisaWhatsapp(x.id); }
                });
            });
            (mg.installazione || []).forEach(function (x) {
                lista.push({
                    ico: 'robot', tono: 'verde',
                    titolo: nomeM(x) + ' di ' + (x.cliente || '') + ' pronto: fissare l\u0027installazione',
                    dettaglio: 'PRONTO il ' + dataIt(x.pronta_at) + (x.pronta_by ? ' da ' + x.pronta_by : '') + (ordN(x) ? ' \u00b7 ordine ' + ordN(x) : '') + ' \u00b7 lo avvisa l\u0027Assistenza',
                    bottone: 'Installazione fissata',
                    azione: function () { if (typeof magSegnaInstallazione === 'function') magSegnaInstallazione(x.id); }
                });
            });
            mg.daRichiamare.forEach(function (x) {
                const gg = Math.floor((Date.now() - new Date(x.avvisato_at).getTime()) / 86400000);
                lista.push({
                    ico: 'cal', tono: 'arancio',
                    titolo: (x.cliente || 'Il cliente') + ' non ha ancora ritirato',
                    dettaglio: nomeM(x) + ' \u00b7 avvisato il ' + dataIt(x.avvisato_at) + ', sono passati ' + gg + ' giorni',
                    bottone: 'Apri',
                    azione: function () { if (typeof magApriMacchina === 'function') magApriMacchina(x.id); }
                });
            });
        }

        // 1) Listini fornitori scaduti / in scadenza (stesso riquadro della Dashboard)
        const box = document.querySelector('#dashboard-view .lf-avviso-box');
        if (box && !box.classList.contains('hidden')) {
            const righe = Array.prototype.map.call(box.querySelectorAll('li'), function (li) { return li.textContent.trim(); });
            const scaduti = box.classList.contains('lf-avviso-rosso');
            lista.push({
                ico: 'alert', tono: scaduti ? 'rosso' : 'giallo',
                titolo: scaduti ? 'Listini fornitori da aggiornare' : 'Listini fornitori in scadenza',
                dettaglio: righe.join(' \u00b7 ') || box.textContent.trim(),
                bottone: 'Aggiorna',
                azione: function () { apriEPremi('listini-prezzi'); }
            });
        }

        // 2) Richieste di intervento robot scadute o in scadenza oggi (numerino di Assistenza)
        const rr = document.getElementById('ass-badge-dashboard');
        if (rr && !rr.classList.contains('hidden') && rr.textContent.trim() && visibile('dashboard-tecnici-card')) {
            const n = rr.textContent.trim();
            lista.push({
                ico: 'robot', tono: 'arancio',
                titolo: (n === '1' ? '1 richiesta di intervento' : n + ' richieste di intervento') + ' da gestire',
                dettaglio: dettaglioRichieste(rr.title),
                bottone: 'Apri',
                azione: function () {
                    const sez = (typeof sezioneConsentita === 'function' && sezioneConsentita('richieste-robot')) ? 'richieste-robot' : 'assistenza';
                    apriEPremi(sez);
                }
            });
        }

        // 3) Modifiche al listino non ancora viste (campanella)
        const nb = document.getElementById('notifiche-badge');
        if (nb && !nb.classList.contains('hidden') && nb.textContent.trim()) {
            const n = nb.textContent.trim();
            lista.push({
                ico: 'bell', tono: 'verde',
                titolo: 'Notifiche del listino',
                dettaglio: (n === '1' ? '1 modifica dei colleghi non ancora vista' : n + ' modifiche dei colleghi non ancora viste'),
                bottone: 'Vedi',
                azione: function () { const b = document.getElementById('notifiche-btn'); if (b) b.click(); }
            });
        }
        // 4) Ordini Ricambi: proposte sotto soglia da confermare (ordini-ricambi-libro.js, orContaProposte)
        const pr = window.orProposteConteggio;
        if (pr && pr.tot > 0 && (typeof sezioneConsentita !== 'function' || sezioneConsentita('ordini-ricambi'))) {
            const forn = Object.keys(pr.perFornitore).sort();
            lista.push({
                ico: 'box', tono: 'giallo',
                titolo: (pr.tot === 1 ? '1 proposta d\'ordine ricambi' : pr.tot + ' proposte d\'ordine ricambi') + ' da confermare',
                dettaglio: 'Sotto soglia: ' + forn.map(function (f) { return f + ' (' + pr.perFornitore[f] + ')'; }).join(' \u00b7 '),
                bottone: 'Apri',
                azione: function () { if (typeof orApriProposte === 'function') orApriProposte(); }
            });
        }
        // 5) v9.7.2: macchine finite (venduta l'ultima disponibile): proposte d'ordine (macchine-functions.js, macProposteCarica)
        const mp = window.macProposteConteggio;
        if (mp && mp > 0 && (typeof sezioneConsentita !== 'function' || sezioneConsentita('ordini-macchine'))) {
            lista.push({
                ico: 'box', tono: 'giallo',
                titolo: (mp === 1 ? '1 modello finito' : mp + ' modelli finiti') + ': proposta d\'ordine',
                dettaglio: 'Venduta l\'ultima disponibile: da ordinare o scartare in Ordini Fornitore',
                bottone: 'Apri',
                azione: function () { if (typeof omApriProposte === 'function') omApriProposte(); }
            });
        }
        return lista;
    }

    function disegnaDaFare() {
        const ul = document.getElementById('agd-dafare');
        if (!ul) return 0;
        const lista = voci();
        ul.textContent = '';
        if (!lista.length) {
            const li = el('li', 'agd-df-vuoto');
            const ic = el('span', 'agd-df-ico agd-tono-verde'); ic.innerHTML = svg('ok', 18);
            li.appendChild(ic);
            li.appendChild(el('span', '', 'Niente da fare: tutto in ordine.'));
            ul.appendChild(li);
            return 0;
        }
        lista.forEach(function (v) {
            const li = el('li', 'agd-df-voce');
            const ic = el('span', 'agd-df-ico agd-tono-' + v.tono); ic.innerHTML = svg(v.ico, 18);
            const testo = el('span', 'agd-df-testo');
            testo.appendChild(el('strong', '', v.titolo));
            testo.appendChild(el('span', '', v.dettaglio));
            const b = el('button', 'agd-df-btn', v.bottone);
            b.type = 'button';
            b.addEventListener('click', v.azione);
            li.appendChild(ic); li.appendChild(testo); li.appendChild(b);
            ul.appendChild(li);
        });
        return lista.length;
    }

    // ---------- Sezioni (stesse card della Dashboard, stessi permessi) ----------
    function disegnaSezioni() {
        const ul = document.getElementById('agd-sezioni');
        if (!ul) return;
        ul.textContent = '';
        document.querySelectorAll('#dashboard-view .dashboard-grid > .dashboard-card').forEach(function (card) {
            if (card.style.display === 'none') return;
            const h = card.querySelector('h3');
            const p = card.querySelector('p');
            const li = el('li');
            const b = el('button', 'agd-sz-voce');
            b.type = 'button';
            b.appendChild(el('strong', '', h ? h.textContent.trim() : ''));
            if (p) b.appendChild(el('span', '', p.textContent.trim()));
            b.addEventListener('click', function () { card.click(); });
            li.appendChild(b);
            ul.appendChild(li);
        });
    }

    // ---------- Azioni rapide ----------
    const AZIONI = [
        { card: 'vendite-ordini-card', ico: 'plus', testo: 'Nuovo ordine cliente', fai: function () { apriEPremi('ordini-clienti', '[data-ord-tab="nuovo"]'); } },
        { card: 'magazzino-macchine-card', ico: 'box', testo: 'Carico macchine', fai: function () { apriEPremi('inventario-macchine', '#mac-btn-multi'); } },
        { card: 'ass-card-rapportini', ico: 'doc', testo: 'Rapportini', fai: function () { if (typeof mzApriRapportiniDa === 'function') mzApriRapportiniDa('assistenza'); } },
        { card: 'vendite-buoni-card', ico: 'gift', testo: 'Nuovo buono', fai: function () { apriEPremi('buoni-regalo'); setTimeout(function () { if (typeof buoApriNuovo === 'function') buoApriNuovo(); }, 300); } },
        { card: 'dashboard-vendite-card', ico: 'list', testo: 'Listino Agrimacch', fai: function () { apriEPremi('listino-vendite'); } },
        { card: 'dashboard-tecnici-card', ico: 'cal', testo: 'Planning interventi', fai: function () { apriEPremi('interventi-esterni'); }, sezione: 'interventi-esterni' }
        // Scanner: da telefono e' nella barra in basso
    ];

    function disegnaAzioni() {
        const box = document.getElementById('agd-azioni');
        if (!box) return;
        box.textContent = '';
        const telefono = window.matchMedia('(max-width: 768px)').matches;
        AZIONI.forEach(function (a) {
            if (!visibile(a.card)) return;
            if (a.soloTelefono && !telefono) return;
            if (a.sezione && typeof sezioneConsentita === 'function' && !sezioneConsentita(a.sezione)) return;
            const b = el('button', 'agd-az');
            b.type = 'button';
            const ic = el('span', 'agd-az-ico'); ic.innerHTML = svg(a.ico, 20);
            b.appendChild(ic);
            b.appendChild(el('span', '', a.testo));
            b.addEventListener('click', a.fai);
            box.appendChild(b);
        });
        const sez = box.closest('.agd-scr-azioni');
        if (sez) sez.hidden = !box.children.length;
    }

    // ---------- Saluto ----------
    function disegnaSaluto(n) {
        const t = document.getElementById('agd-saluto-titolo');
        const d = document.getElementById('agd-saluto-data');
        const ora = new Date();
        const h = ora.getHours();
        let nome = '';
        try { if (typeof currentUserNome !== 'undefined' && currentUserNome) nome = currentUserNome; } catch (e) { /* niente */ }
        try { if (!nome && typeof currentUser !== 'undefined' && currentUser && currentUser.user_metadata) nome = (currentUser.user_metadata.nome || '').trim(); } catch (e) { /* niente */ }
        // primo nome con l'iniziale maiuscola ("MARIO ROSSI" -> "Mario")
        if (nome) { nome = nome.split(/\s+/)[0]; nome = nome.charAt(0).toUpperCase() + nome.slice(1).toLowerCase(); }
        // "Buongiorno, Mario": il nome arriva dal profilo utente (user_metadata.nome), quando ci sara'
        if (t) t.textContent = (h < 13 ? 'Buongiorno' : (h < 18 ? 'Buon pomeriggio' : 'Buonasera')) + (nome ? ', ' + nome : '');
        if (d) {
            let data = ora.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
            data = data.charAt(0).toUpperCase() + data.slice(1);
            const scr = document.body.classList.contains('agd-vista-operativa');
            d.textContent = data + (scr ? (n ? ' \u00b7 ' + n + (n === 1 ? ' cosa da guardare' : ' cose da guardare') : ' \u00b7 tutto in ordine') : '');
        }
    }

    let inAttesa = false;
    function aggiorna() {
        inAttesa = false;
        const n = disegnaDaFare();
        disegnaSezioni();
        disegnaAzioni();
        disegnaSaluto(n);
    }
    function programma() {
        if (inAttesa) return;
        inAttesa = true;
        requestAnimationFrame(aggiorna);
    }

    // ---------- Scelta della vista (per utente) ----------
    function applicaVista(vista) {
        const op = vista === 'operativa';
        document.body.classList.toggle('agd-vista-operativa', op);
        document.querySelectorAll('.agd-vista [data-vista]').forEach(function (b) {
            const attivo = b.dataset.vista === (op ? 'operativa' : 'classica');
            b.classList.toggle('attivo', attivo);
            b.setAttribute('aria-pressed', attivo ? 'true' : 'false');
        });
        programma();
    }

    function vistaLocale() {
        try { return localStorage.getItem(AGD_CHIAVE_VISTA) === 'operativa' ? 'operativa' : 'classica'; } catch (e) { return 'classica'; }
    }
    function salvaLocale(v) {
        try { localStorage.setItem(AGD_CHIAVE_VISTA, v); } catch (e) { /* niente */ }
    }

    function vistaDaUtente() {
        let meta = {};
        try { if (typeof currentUser !== 'undefined' && currentUser && currentUser.user_metadata) meta = currentUser.user_metadata; } catch (e) { /* niente */ }
        const v = (meta.vistaDashboard === 'operativa' || meta.vistaDashboard === 'classica') ? meta.vistaDashboard : vistaLocale();
        salvaLocale(v);
        applicaVista(v);
    }

    async function agdVista(v) {
        applicaVista(v);
        salvaLocale(v);
        try {
            if (typeof supabaseClient !== 'undefined' && supabaseClient) {
                const { data, error } = await supabaseClient.auth.updateUser({ data: { vistaDashboard: v } });
                if (!error && data && data.user && typeof currentUser !== 'undefined') currentUser = data.user;
            }
        } catch (e) {
            console.warn('Vista della Dashboard non salvata nel profilo:', e.message || e);
        }
    }

    function avvia() {
        applicaVista(vistaLocale());

        const oss = new MutationObserver(programma);
        const box = document.querySelector('#dashboard-view .lf-avviso-box');
        if (box) oss.observe(box, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true, characterData: true });
        ['ass-badge-dashboard', 'notifiche-badge'].forEach(function (id) {
            const e = document.getElementById(id);
            if (e) oss.observe(e, { attributes: true, attributeFilter: ['class', 'title'], childList: true, characterData: true, subtree: true });
        });
        document.querySelectorAll('#main-screen .dashboard-card[id]').forEach(function (c) {
            oss.observe(c, { attributes: true, attributeFilter: ['style'] });
        });

        // Al login (compare la schermata principale) vale la scelta dell'utente
        const main = document.getElementById('main-screen');
        if (main) {
            let era = main.classList.contains('active');
            new MutationObserver(function () {
                const ora = main.classList.contains('active');
                if (ora && !era) { vistaDaUtente(); programma(); }
                era = ora;
            }).observe(main, { attributes: true, attributeFilter: ['class'] });
            if (era) vistaDaUtente();
        }
        window.addEventListener('resize', programma);
        // il saluto cambia durante la giornata
        setInterval(programma, 5 * 60 * 1000);
        aggiorna();
    }

    window.agdVista = agdVista;
    window.agdScrivaniaAggiorna = aggiorna;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', avvia);
    } else {
        avvia();
    }
})();
