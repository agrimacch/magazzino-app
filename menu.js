// ============================================================
// MENU LATERALE - GRAFICA NUOVA FASE 2 (dic 2026)
// Non cambia la logica dell'app: ogni voce chiama le stesse funzioni
// delle card (openSection / backToDashboard, in app.js).
// - Una voce si vede solo se la sua card in Dashboard e' visibile
//   (cosi' i permessi per ruolo restano quelli di app.js).
// - Evidenzia la voce della sezione aperta e scrive il titolo in alto.
// - Copia il numerino di Assistenza e il pallino dei listini scaduti.
// - Da tablet/telefono il menu si apre e chiude dal pulsante in alto.
// ============================================================
(function () {
    'use strict';

    // Sezione aperta -> voce del menu (ricavato dai pulsanti "Torna a...")
    const AGD_GRUPPI = {
        'magazzino': 'magazzino', 'consumabili': 'magazzino', 'ricambi': 'magazzino',
        'inventario-macchine': 'magazzino', 'mezzi': 'magazzino', 'scanner': 'magazzino',
        'vendite': 'vendite', 'listino-vendite': 'vendite', 'listini-fornitori': 'vendite',
        'listini-prezzi': 'vendite', 'cartellini': 'vendite',
        'ordini': 'ordini', 'ordini-clienti': 'ordini', 'ordini-macchine': 'ordini',
        'buoni-regalo': 'ordini', 'contanti': 'ordini',
        'assistenza': 'assistenza', 'interventi-esterni': 'assistenza', 'richieste-robot': 'assistenza',
        'organizzazione-robot': 'assistenza', 'richieste-interventi': 'assistenza', 'richieste-tagliandi': 'assistenza',
        'azienda': 'azienda', 'utenti': 'utenti'
    };

    function cardVisibile(id) {
        const c = document.getElementById(id);
        return !!c && c.style.display !== 'none';
    }

    let agdInAttesa = false;

    function agdMenuAggiorna() {
        agdInAttesa = false;
        const menu = document.getElementById('agd-menu');
        if (!menu) return;

        // Voci visibili come le card
        menu.querySelectorAll('[data-card]').forEach(function (v) {
            v.hidden = !cardVisibile(v.dataset.card);
        });
        menu.querySelectorAll('[data-titolo-di]').forEach(function (t) {
            t.hidden = !t.dataset.titoloDi.split(',').some(cardVisibile);
        });

        // Numerino Assistenza (stesso della card)
        const src = document.getElementById('ass-badge-dashboard');
        const dst = document.getElementById('agd-badge-assistenza');
        if (dst) {
            const testo = src ? src.textContent.trim() : '';
            dst.textContent = testo;
            dst.hidden = !src || src.classList.contains('hidden') || !testo;
        }

        // Pallino listini fornitori scaduti / in scadenza
        const pal = document.querySelector('#dashboard-vendite-card .lf-card-pallino');
        const dot = document.getElementById('agd-pallino-vendite');
        if (dot) {
            dot.className = 'agd-pallino' + (pal && pal.classList.contains('lf-presto') ? ' agd-presto' : '');
            dot.title = pal ? pal.title : '';
            dot.hidden = !pal;
        }

        // Voce attiva e titolo in alto
        const sez = document.querySelector('#main-screen .section-container:not(.hidden)');
        const gruppo = sez ? (AGD_GRUPPI[sez.id.replace('section-', '')] || '') : 'dashboard';
        let nome = '';
        menu.querySelectorAll('.agd-voce').forEach(function (v) {
            const attiva = v.dataset.gruppo === gruppo;
            v.classList.toggle('attivo', attiva);
            if (attiva) {
                v.setAttribute('aria-current', 'page');
                nome = v.querySelector('.agd-voce-nome').textContent;
            } else {
                v.removeAttribute('aria-current');
            }
        });
        const titolo = document.getElementById('agd-titolo-pagina');
        if (titolo) titolo.textContent = nome;

        // Listini (tabelle con tante colonne) su schermi sotto 1300px: menu ridotto da solo,
        // cosi' la tabella sta nello schermo. Uscendo torna com'era (la scelta salvata non cambia).
        const nomeSez = sez ? sez.id.replace('section-', '') : '';
        const auto = AGD_SEZIONI_LARGHE.indexOf(nomeSez) !== -1 && window.innerWidth < 1300;
        if (document.body.classList.contains('agd-menu-auto') !== auto) {
            document.body.classList.toggle('agd-menu-auto', auto);
            if (window.agdMisuraBarre) setTimeout(window.agdMisuraBarre, 50);
        }
    }

    const AGD_SEZIONI_LARGHE = ['listino-vendite', 'listini-prezzi'];

    // Raggruppa piu' cambi ravvicinati in un solo aggiornamento
    function agdMenuProgramma() {
        if (agdInAttesa) return;
        agdInAttesa = true;
        requestAnimationFrame(agdMenuAggiorna);
    }

    function agdMenuApri() {
        document.body.classList.add('agd-menu-aperto');
        const btn = document.getElementById('agd-menu-btn');
        if (btn) btn.setAttribute('aria-expanded', 'true');
    }

    function agdMenuChiudi() {
        document.body.classList.remove('agd-menu-aperto');
        const btn = document.getElementById('agd-menu-btn');
        if (btn) btn.setAttribute('aria-expanded', 'false');
    }

    // Clic su una voce: chiude il menu a scomparsa e apre la sezione
    function agdMenuVai(azione) {
        agdMenuChiudi();
        try { azione(); } catch (e) { console.error('Menu:', e); }
        agdMenuProgramma();
    }

    // Menu ridotto a sole icone (solo PC): scelta ricordata nel browser
    const AGD_CHIAVE_STRETTO = 'agdMenuStretto';

    function agdMenuApplicaStretto(stretto) {
        document.body.classList.toggle('agd-menu-stretto', stretto);
        const btn = document.getElementById('agd-menu-riduci');
        if (btn) {
            const t = stretto ? 'Allarga il menu' : 'Riduci il menu';
            btn.setAttribute('aria-label', t);
            btn.title = t;
        }
        // le barre fisse in alto cambiano larghezza: ricalcola le altezze
        if (window.agdMisuraBarre) setTimeout(window.agdMisuraBarre, 50);
    }

    // Si ricorda per ogni UTENTE, come i colori per daltonici (app.js daltCambia):
    // nel profilo Supabase (user_metadata.menuRidotto, vale su ogni dispositivo)
    // e nel browser (cosi' si applica subito all'apertura).
    function agdMenuSalvaLocale(stretto) {
        try { localStorage.setItem(AGD_CHIAVE_STRETTO, stretto ? '1' : '0'); } catch (e) { /* niente */ }
    }

    function agdMenuLocale() {
        try { return localStorage.getItem(AGD_CHIAVE_STRETTO) === '1'; } catch (e) { return false; }
    }

    // Dopo il login: vale la scelta del profilo (se c'e'), altrimenti quella del browser
    function agdMenuDaUtente() {
        let meta = {};
        try { if (typeof currentUser !== 'undefined' && currentUser && currentUser.user_metadata) meta = currentUser.user_metadata; } catch (e) { /* niente */ }
        const stretto = typeof meta.menuRidotto === 'boolean' ? meta.menuRidotto : agdMenuLocale();
        agdMenuSalvaLocale(stretto);
        agdMenuApplicaStretto(stretto);
    }

    async function agdMenuRiduci() {
        const stretto = !document.body.classList.contains('agd-menu-stretto');
        agdMenuApplicaStretto(stretto);
        agdMenuSalvaLocale(stretto);
        try {
            if (typeof supabaseClient !== 'undefined' && supabaseClient) {
                const { data, error } = await supabaseClient.auth.updateUser({ data: { menuRidotto: stretto } });
                if (!error && data && data.user && typeof currentUser !== 'undefined') currentUser = data.user;
            }
        } catch (e) {
            console.warn('Scelta del menu non salvata nel profilo:', e.message || e);
        }
    }

    function agdMenuAvvia() {
        agdMenuApplicaStretto(agdMenuLocale());
        // Quando compare la schermata principale (login fatto) si applica la scelta dell'utente
        const main = document.getElementById('main-screen');
        if (main) {
            let eraAttiva = main.classList.contains('active');
            new MutationObserver(function () {
                const attiva = main.classList.contains('active');
                if (attiva && !eraAttiva) agdMenuDaUtente();
                eraAttiva = attiva;
            }).observe(main, { attributes: true, attributeFilter: ['class'] });
            if (eraAttiva) agdMenuDaUtente();
        }
        // Nome della voce come suggerimento (si legge col mouse sopra quando il menu e' ridotto)
        document.querySelectorAll('#agd-menu .agd-voce').forEach(function (v) {
            const n = v.querySelector('.agd-voce-nome');
            if (n) v.title = n.textContent;
        });

        const osserva = new MutationObserver(agdMenuProgramma);
        // sezioni aperte/chiuse
        document.querySelectorAll('#main-screen .section-container').forEach(function (s) {
            osserva.observe(s, { attributes: true, attributeFilter: ['class'] });
        });
        // card visibili per ruolo (+ pallino dei listini aggiunto/tolto dentro la card)
        document.querySelectorAll('#dashboard-view .dashboard-card').forEach(function (c) {
            osserva.observe(c, { attributes: true, attributeFilter: ['style'], childList: true, subtree: true, characterData: true });
        });
        agdMenuAggiorna();

        window.addEventListener('resize', agdMenuProgramma);

        // Esc chiude il menu a scomparsa (solo se aperto)
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && document.body.classList.contains('agd-menu-aperto')) agdMenuChiudi();
        });
    }

    window.agdMenuApri = agdMenuApri;
    window.agdMenuChiudi = agdMenuChiudi;
    window.agdMenuVai = agdMenuVai;
    window.agdMenuAggiorna = agdMenuAggiorna;
    window.agdMenuRiduci = agdMenuRiduci;
    window.agdMenuDaUtente = agdMenuDaUtente;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', agdMenuAvvia);
    } else {
        agdMenuAvvia();
    }
})();
