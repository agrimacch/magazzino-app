// ============================================================
// LAYOUT COMPATTO (dic 2026, dopo la v8.7.7)
// Misura l'altezza dell'intestazione e della barra "Torna a..."
// visibile e la passa al CSS (layout-compatto.css), cosi' le due
// barre restano ferme in alto una sotto l'altra mentre si scorre.
// Si aggiorna da solo quando si cambia sezione, si ruota il
// telefono o si allarga la finestra.
// ============================================================
(function () {
    'use strict';

    function agdMisuraBarre() {
        const header = document.querySelector('#main-screen > header');
        const altHeader = header ? header.offsetHeight : 0;

        let altBarra = 0;
        document.querySelectorAll('#main-screen .back-to-dashboard').forEach(function (b) {
            // offsetParent e' null quando la sezione e' nascosta
            if (b.offsetParent !== null) altBarra = Math.max(altBarra, b.offsetHeight);
        });

        const r = document.documentElement.style;
        r.setProperty('--agd-header-h', altHeader + 'px');
        r.setProperty('--agd-barre-h', (altHeader + altBarra) + 'px');
    }

    function agdAvvia() {
        agdMisuraBarre();

        if ('ResizeObserver' in window) {
            // Scatta anche quando una sezione passa da nascosta a visibile
            const ro = new ResizeObserver(agdMisuraBarre);
            const header = document.querySelector('#main-screen > header');
            if (header) ro.observe(header);
            document.querySelectorAll('#main-screen .back-to-dashboard').forEach(function (b) { ro.observe(b); });
        } else {
            // Browser vecchi: ricontrolla a ogni click e ridimensionamento
            document.addEventListener('click', function () { setTimeout(agdMisuraBarre, 50); });
        }
        window.addEventListener('resize', agdMisuraBarre);
        window.addEventListener('orientationchange', function () { setTimeout(agdMisuraBarre, 200); });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', agdAvvia);
    } else {
        agdAvvia();
    }

    window.agdMisuraBarre = agdMisuraBarre;
})();
