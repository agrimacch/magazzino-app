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
        'inventario-macchine': 'magazzino', 'bolle': 'bolle', 'mezzi': 'magazzino', 'scanner': 'magazzino', 'magazziniere': 'magazzino',
        'vendite': 'vendite', 'listino-vendite': 'vendite', 'listini-fornitori': 'vendite',
        'listini-prezzi': 'vendite', 'cartellini': 'vendite',
        'ordini': 'ordini', 'ordini-clienti': 'ordini', 'ordini-macchine': 'ordini', 'ordini-ricambi': 'ordini',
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

        // Barra in basso (telefono): voci secondo i permessi; Assistenza solo se manca Ordini
        const barra = document.getElementById('agd-barra-tel');
        if (barra) {
            barra.querySelectorAll('[data-card]').forEach(function (v) { v.hidden = !cardVisibile(v.dataset.card); });
            const ass = barra.querySelector('[data-gruppo="assistenza"]');
            if (ass && cardVisibile('dashboard-ordini-card')) ass.hidden = true;
        }

        // Voce attiva e titolo in alto
        const sez = document.querySelector('#main-screen .section-container:not(.hidden)');
        const gruppo = sez ? (AGD_GRUPPI[sez.id.replace('section-', '')] || '') : 'dashboard';
        let nome = '';
        const gruppoBarra = (sez && sez.id === 'section-scanner') ? 'scanner' : gruppo;
        document.querySelectorAll('#agd-barra-tel .agd-bt').forEach(function (v) {
            v.classList.toggle('attivo', v.dataset.gruppo === gruppoBarra);
        });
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
                if (attiva && !eraAttiva) { agdMenuDaUtente(); agdUtenteRiempi(); }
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
        agdOrdAvvia();
        agdUtenteAvvia();

        // Esc chiude il menu a scomparsa (solo se aperto)
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && document.body.classList.contains('agd-menu-aperto')) agdMenuChiudi();
        });
    }

    // Ordini Clienti: dentro un ordine (scheda Nuovo / modifica) il pulsante indietro
    // diventa "Torna a Ordini Clienti" e riporta all'elenco (come la scheda Elenco);
    // dall'elenco resta "Torna a Ordini" (menu Ordini).
    function agdOrdNelForm() {
        const f = document.getElementById('tab-ord-nuovo');
        return !!f && f.classList.contains('active');
    }

    function agdOrdAggiornaTorna() {
        const t = document.getElementById('ord-torna-testo');
        if (t) t.textContent = agdOrdNelForm() ? 'Torna a Ordini Clienti' : 'Torna a Ordini';
    }

    function agdOrdTorna() {
        if (agdOrdNelForm() && typeof ordSwitchTab === 'function') {
            ordSwitchTab('elenco');
            window.scrollTo(0, 0);
        } else if (typeof openSection === 'function') {
            openSection('ordini');
        }
        agdOrdAggiornaTorna();
    }

    function agdOrdAvvia() {
        const f = document.getElementById('tab-ord-nuovo');
        if (f) new MutationObserver(agdOrdAggiornaTorna).observe(f, { attributes: true, attributeFilter: ['class'] });
        agdOrdAggiornaTorna();
    }

    // ---------- MENU UTENTE (in alto a destra) ----------
    function agdUtenteDati() {
        let u = null;
        try { if (typeof currentUser !== 'undefined') u = currentUser; } catch (e) { /* niente */ }
        const meta = u && u.user_metadata ? u.user_metadata : {};
        const email = u && u.email ? u.email : '';
        let nome = '';
        try { if (typeof currentUserNome !== 'undefined' && currentUserNome) nome = currentUserNome; } catch (e) { /* niente */ }
        if (!nome) nome = (meta.nome || '').trim();
        if (!nome && email) {
            nome = email.split('@')[0].replace(/[._-]+/g, ' ');
            nome = nome.replace(/\b\w/g, function (c) { return c.toUpperCase(); });
        }
        const parole = nome.split(/\s+/).filter(Boolean);
        const iniziali = parole.length > 1 ? (parole[0][0] + parole[1][0]) : (nome.slice(0, 2) || '?');
        return { nome: nome || 'Utente', email: email, iniziali: iniziali.toUpperCase() };
    }

    function agdUtenteRiempi() {
        const d = agdUtenteDati();
        ['agd-avatar', 'agd-avatar-2'].forEach(function (id) { const e = document.getElementById(id); if (e) e.textContent = d.iniziali; });
        const n1 = document.getElementById('agd-utente-nome'); if (n1) n1.textContent = d.nome;
        const n2 = document.getElementById('agd-um-nome'); if (n2) n2.textContent = d.nome;
        const em = document.getElementById('agd-um-email'); if (em) em.textContent = d.email;
        const vb = document.querySelector('.version-badge');
        const uv = document.getElementById('agd-um-versione');
        if (vb && uv) uv.textContent = 'AGRIDESK ' + vb.textContent.trim();
        agdUtenteStati();
    }

    // "Si'" / "No" accanto a menu ridotto e colori per daltonici
    function agdUtenteStati() {
        const mr = document.querySelector('#agd-um-menuridotto .agd-um-stato');
        if (mr) mr.textContent = document.body.classList.contains('agd-menu-stretto') ? 'S\u00ec' : 'No';
        const dt = document.querySelector('#daltonici-btn .agd-um-stato');
        if (dt) dt.textContent = document.body.classList.contains('daltonici') ? 'S\u00ec' : 'No';
    }

    function agdUtenteChiudi() {
        const m = document.getElementById('agd-utente-menu');
        const b = document.getElementById('agd-utente-btn');
        if (m) m.hidden = true;
        if (b) b.setAttribute('aria-expanded', 'false');
    }

    function agdUtenteApri() {
        const m = document.getElementById('agd-utente-menu');
        const b = document.getElementById('agd-utente-btn');
        if (!m) return;
        const apri = m.hidden;
        if (apri) agdUtenteRiempi();
        m.hidden = !apri;
        if (b) b.setAttribute('aria-expanded', apri ? 'true' : 'false');
    }

    function agdUtenteAvvia() {
        // clic fuori dalla tendina = chiude; le voci "Esci" e la vista la chiudono dopo il clic
        document.addEventListener('click', function (e) {
            const box = document.querySelector('.agd-utente');
            if (box && !box.contains(e.target)) agdUtenteChiudi();
        });
        const m = document.getElementById('agd-utente-menu');
        if (m) m.addEventListener('click', function (e) {
            if (e.target.closest('#logout-btn')) agdUtenteChiudi();
        });
        document.addEventListener('keydown', function (e) {
            const mm = document.getElementById('agd-utente-menu');
            if (e.key === 'Escape' && mm && !mm.hidden) agdUtenteChiudi();
        });
        // aggiorna Si'/No quando cambiano menu ridotto o colori
        new MutationObserver(agdUtenteStati).observe(document.body, { attributes: true, attributeFilter: ['class'] });
        agdUtenteRiempi();
    }

    window.agdUtenteApri = agdUtenteApri;
    window.agdUtenteRiempi = agdUtenteRiempi;
    window.agdOrdTorna = agdOrdTorna;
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
