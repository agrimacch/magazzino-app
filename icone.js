// ============================================================
// ICONE A LINEA AL POSTO DELLE EMOJI (grafica nuova, dic 2026)
// Per titoli e pulsanti scritti dal JavaScript (finestre, tabelle,
// pulsanti delle righe...): quando il testo di un titolo o di un
// pulsante INIZIA con un'emoji conosciuta, l'emoji diventa l'icona a
// linea (come quelle gia' messe in index.html, classe agd-i).
// - Funziona da solo, anche sui contenuti disegnati dopo (MutationObserver):
//   nessun file con la logica e' stato modificato.
// - Solo l'emoji all'INIZIO del testo; le emoji in mezzo al testo restano.
// - Esclusi i fogli che si stampano o si "fotografano" (buoni, cartellini, PDF).
// - Emoji non in tabella = resta com'e'. L'emoji originale e' in data-emoji.
// Per spegnerlo: togliere lo <script> di icone.js da index.html.
// ============================================================
(function () {
    'use strict';

    const P = {
        box: '<path d="M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8"/>',
        tag: '<path d="M20 12l-8 8-9-9V3h8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
        cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.5 12h12L22 7H6"/>',
        wr: '<path d="M15 4a5 5 0 0 0-4.6 6.9L3 18.3 5.7 21l7.4-7.4A5 5 0 0 0 20 9l-3 3-3-1-1-3z"/>',
        bld: '<path d="M4 21V4h11v17M15 9h5v12M8 8h3M8 12h3M8 16h3M3 21h18"/>',
        usr: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
        user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
        gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
        truck: '<path d="M3 6h11v10H3zM14 9h4l3 3v4h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
        van: '<path d="M2 7h12l4 4h4v6H2z"/><path d="M14 7v4h4"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
        camera: '<path d="M3 8h4l2-3h6l2 3h4v12H3z"/><circle cx="12" cy="13" r="3.5"/>',
        list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
        folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
        soldi: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 10v4M18 10v4"/>',
        bookmark: '<path d="M7 3h10v18l-5-3.5L7 21z"/>',
        gift: '<path d="M4 10h16v11H4zM3 7h18v3H3zM12 7v14M12 7c-2-4-6-4-6-1s6 1 6 1 6 2 6-1-4-3-6 1"/>',
        clip: '<path d="M9 3h6v3H9z"/><path d="M9 4.5H6V21h12V4.5h-3M9 11h6M9 15h6"/>',
        robot: '<rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M2 13v2M22 13v2"/>',
        globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
        trattore: '<circle cx="7" cy="17" r="3"/><circle cx="18" cy="18" r="2"/><path d="M4 14V8h7l2 5h5l2 3M11 8V5"/>',
        chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
        cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
        trendsu: '<path d="M3 17l6-6 4 4 7-7M14 8h6v6"/>',
        trendgiu: '<path d="M3 7l6 6 4-4 7 7M14 16h6v-6"/>',
        trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
        book: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>',
        store: '<path d="M3 9l2-5h14l2 5M4 9v11h16V9M3 9h18M9 20v-6h6v6"/>',
        grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
        clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
        eraser: '<path d="M16 3l5 5-11 11H5v-5z"/><path d="M5 19h14"/>',
        srch: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.5-4.5"/>',
        doc: '<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7"/>',
        home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
        download: '<path d="M12 3v12M7 10l5 5 5-5M4 19h16"/>',
        upload: '<path d="M12 15V3M7 8l5-5 5 5M4 19h16"/>',
        refresh: '<path d="M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4"/>',
        archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9M10 13h4"/>',
        printer: '<path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M7 14h10v7H7z"/>',
        send: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>',
        save: '<path d="M5 3h11l4 4v14H5z"/><path d="M8 3v5h8V3M8 21v-7h8v7"/>',
        link: '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
        bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
        undo: '<path d="M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3"/>',
        info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
        pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
        shuffle: '<path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>',
        checkc: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
        check: '<path d="M5 12l5 5 9-10"/>',
        x: '<path d="M6 6l12 12M18 6L6 18"/>',
        plus: '<path d="M12 5v14M5 12h14"/>',
        mobile: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
        star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
        bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0"/>',
        tel: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
        lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
        eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
        alert: '<path d="M12 3l10 18H2zM12 10v5M12 18v.01"/>',
        mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
        msg: '<path d="M4 4h16v12H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
        pin: '<path d="M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>',
        palette: '<circle cx="12" cy="12" r="9"/><circle cx="8" cy="10" r="1"/><circle cx="12" cy="7.5" r="1"/><circle cx="16" cy="10" r="1"/>',
        minus: '<path d="M5 12h14"/>',
        chevL: '<path d="M15 6l-6 6 6 6"/>',
        chevR: '<path d="M9 6l6 6-6 6"/>',
        telno: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/><path d="M3 3l18 18"/>',
        flask: '<path d="M9 3h6M10 3v6L4 19a1 1 0 0 0 1 2h14a1 1 0 0 0 1-2l-6-10V3"/><path d="M7 15h10"/>'
    };

    // codice dell'emoji -> icona
    const E = {
        127981: 'box', 128176: 'tag', 128722: 'cart', 128736: 'wr', 127970: 'bld', 128101: 'usr', 128100: 'user',
        128230: 'box', 128295: 'gear', 128666: 'truck', 128656: 'van', 128247: 'camera', 128248: 'camera',
        127991: 'tag', 128209: 'folder', 128181: 'soldi', 128182: 'soldi', 128204: 'bookmark', 128205: 'pin', 127873: 'gift',
        128221: 'clip', 129302: 'robot', 127758: 'globe', 127757: 'globe', 127759: 'globe', 128668: 'trattore',
        128203: 'clip', 128193: 'folder', 128194: 'folder', 128202: 'chart', 128197: 'cal', 128198: 'cal',
        128200: 'trendsu', 128201: 'trendgiu', 128465: 'trash', 128210: 'book', 128213: 'book', 128214: 'book',
        129513: 'grid', 128337: 'clock', 9203: 'clock', 9200: 'clock', 129529: 'eraser', 128269: 'srch', 128270: 'srch',
        129534: 'doc', 128196: 'doc', 128195: 'doc', 128220: 'doc', 127968: 'home', 128229: 'download', 128228: 'upload',
        128260: 'refresh', 128257: 'refresh', 9851: 'refresh', 128452: 'archive', 9881: 'gear', 128424: 'printer',
        9992: 'send', 128190: 'save', 128279: 'link', 9889: 'bolt', 8617: 'undo', 8630: 'undo', 8505: 'info',
        9999: 'pencil', 9997: 'pencil', 128394: 'pencil', 128395: 'pencil', 128256: 'shuffle', 127978: 'store',
        9989: 'checkc', 10004: 'check', 10003: 'check', 10006: 'x', 10060: 'x', 10133: 'plus',
        128241: 'mobile', 11088: 'star', 127775: 'star', 128276: 'bell', 128222: 'tel', 9742: 'tel',
        128274: 'lock', 128275: 'lock', 128065: 'eye', 9888: 'alert', 128231: 'mail', 128232: 'mail', 128233: 'mail', 9993: 'mail',
        128172: 'msg', 127912: 'palette', 128119: 'usr',
        10134: 'minus', 9664: 'chevL', 9654: 'chevR', 9665: 'chevL', 9655: 'chevR', 128242: 'mobile', 128245: 'telno', 129514: 'flask'
        // I pallini colorati (rosso, giallo, blu...) restano: li' il colore e' l'informazione (tipi del planning)
    };

    // Dove si cerca: titoli e pulsanti (anche i link usati come pulsanti)
    const SEL = 'button, h1, h2, h3, h4, .tab-btn, a.btn-back, a.btn-primary, a.btn-secondary';
    // Dove NON si tocca niente
    const ESCLUSI = '.buo-foglio, .cart-bianco, .cart-promo, .pdf-velo, [id$="-print"], .rpt-temp, .ord-pdf-temp, .agd-i, svg, [data-agd-no-icone]';

    const RE_INIZIO = /^\s*((?:\p{Extended_Pictographic}|[\u2190-\u21FF\u2300-\u27BF\u2B00-\u2BFF])\uFE0F?)/u;

    function svg(k) {
        return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">' + P[k] + '</svg>';
    }

    function converti(el) {
        if (!el || el.nodeType !== 1 || el.closest(ESCLUSI)) return;
        // primo nodo con contenuto
        let n = el.firstChild;
        while (n && n.nodeType === 3 && !n.nodeValue.trim()) n = n.nextSibling;
        if (!n || n.nodeType !== 3) return;
        const m = RE_INIZIO.exec(n.nodeValue);
        if (!m) return;
        const codice = m[1].codePointAt(0);
        const k = E[codice];
        if (!k) return;
        // + dopo il pacco (Carico piu' modelli): piccolo "+" dentro l'icona
        let resto = n.nodeValue.slice(m[0].length);
        let piu = '';
        const m2 = /^(\u2795|\+)\uFE0F?/.exec(resto);
        if (m2 && k === 'box') { piu = '<span class="agd-i-piu">+</span>'; resto = resto.slice(m2[0].length); }
        const span = document.createElement('span');
        span.className = 'agd-i';
        span.setAttribute('data-emoji', m[1]);
        span.innerHTML = svg(k) + piu;
        // solo icona (es. pulsante matita in tabella): niente spazio a destra
        const soloIcona = !resto.trim() && !n.nextSibling;
        if (soloIcona) span.classList.add('agd-i-sola');
        n.nodeValue = resto.replace(/^\s+/, soloIcona ? '' : ' ');
        el.insertBefore(span, n);
    }

    function convertiDentro(radice) {
        if (!radice || radice.nodeType !== 1) return;
        if (radice.matches && radice.matches(SEL)) converti(radice);
        radice.querySelectorAll(SEL).forEach(converti);
    }

    function avvia() {
        convertiDentro(document.body);
        new MutationObserver(function (mut) {
            for (let i = 0; i < mut.length; i++) {
                const m = mut[i];
                if (m.type === 'childList') {
                    // testo riscritto dentro un titolo/pulsante gia' esistente
                    const t = m.target.nodeType === 1 ? m.target : null;
                    if (t && t.matches && t.matches(SEL)) converti(t);
                    m.addedNodes.forEach(function (n) { if (n.nodeType === 1) convertiDentro(n); });
                } else if (m.type === 'characterData' && m.target.parentElement && m.target.parentElement.matches(SEL)) {
                    converti(m.target.parentElement);
                }
            }
        }).observe(document.body, { childList: true, subtree: true, characterData: true });
    }

    window.agdConvertiIcone = convertiDentro;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', avvia);
    } else {
        avvia();
    }
})();
