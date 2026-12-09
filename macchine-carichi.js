// ========================================
// AGRIDESK v9.4.0 - REPORT CARICHI MACCHINE (scheda "Carichi" dell'Inventario Macchine)
// ----------------------------------------
// Tutti i carichi di magazzino divisi per GIORNO e per BOLLA (DDT), con chi li ha fatti, l'ordine al
// fornitore a cui e' attaccata OGGI ogni macchina e gli avvisi per capire subito se qualcosa non torna:
//   - "senza bolla"
//   - "dentro un ordine con consegna ..." (prestagionale: controlla che sia davvero arrivato da li')
//   - "riga d'ordine tolta" / "cliente rimesso da ordinare" (vecchio carico automatico)
//   - "tolta con correzione" (registro Correzioni, solo admin)
//   - sistemazioni fatte a mano (movimenti MODIFICA)
// Legge macchine_movimenti (tipi CARICO, MODIFICA, CANCELLATA) e, per l'admin, macchine_correzioni.
// ========================================
let carUltimo = null;      // ultimo report (per Excel)
let carCacheChiave = '';
let carCacheDati = null;
let carVisti = {};         // movimento_id -> { visto_by, visto_at } (tabella macchine_carichi_visti)
let carVistiOk = true;     // false se la tabella non c'e' ancora (script carichi-visti.sql non eseguito)

// "CONSEGNA GENNAIO 2027", "DIC 2026" -> '2027-01' (null se non si capisce o "IMMEDIATA")
const CAR_MESI = ['GEN', 'FEB', 'MAR', 'APR', 'MAG', 'GIU', 'LUG', 'AGO', 'SET', 'OTT', 'NOV', 'DIC'];
function carMeseConsegna(testo) {
    const t = String(testo || '').toUpperCase();
    if (!t || /IMMEDIAT/.test(t)) return null;
    const anno = /(20\d{2})/.exec(t);
    const i = CAR_MESI.findIndex(m => new RegExp('\\b' + m).test(t));
    if (i === -1 || !anno) return null;
    return anno[1] + '-' + String(i + 1).padStart(2, '0');
}

function carIso(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function carImpostaPeriodo(scelta) {
    const oggi = new Date();
    const da = document.getElementById('car-da');
    const a = document.getElementById('car-a');
    const meno = g => { const d = new Date(); d.setDate(d.getDate() - g); return carIso(d); };
    if (scelta === 'oggi') { da.value = carIso(oggi); a.value = carIso(oggi); }
    else if (scelta === 'ieri') { da.value = meno(1); a.value = meno(1); }
    else if (scelta === '7') { da.value = meno(6); a.value = carIso(oggi); }
    else if (scelta === '30') { da.value = meno(29); a.value = carIso(oggi); }
    else if (scelta === 'mese') { da.value = carIso(new Date(oggi.getFullYear(), oggi.getMonth(), 1)); a.value = carIso(oggi); }
}

function carApri() {
    const per = document.getElementById('car-periodo');
    if (per && !document.getElementById('car-da').value) { per.value = '7'; carImpostaPeriodo('7'); }
    carCarica();
}

// Legge dal database i movimenti del periodo (e le correzioni, se admin)
async function carCarica(forza) {
    const box = document.getElementById('car-risultato');
    if (!box) return;
    const da = document.getElementById('car-da').value;
    const a = document.getElementById('car-a').value;
    if (!da || !a) { box.innerHTML = '<div class="card"><p class="mac-aiuto">Scegli il periodo.</p></div>'; return; }
    const chiave = da + '|' + a;
    if (forza || chiave !== carCacheChiave || !carCacheDati) {
        box.innerHTML = '<div class="card"><p style="text-align:center">&#8987; Carico i movimenti...</p></div>';
        const inizio = new Date(da + 'T00:00:00').toISOString();
        const fine = new Date(new Date(a + 'T00:00:00').getTime() + 86400000).toISOString();
        const mov = await supabaseClient.from('macchine_movimenti').select('*')
            .in('tipo', ['CARICO', 'MODIFICA', 'CANCELLATA'])
            .gte('created_at', inizio).lt('created_at', fine)
            .order('created_at', { ascending: true }).limit(5000);
        if (mov.error) {
            box.innerHTML = '<div class="card"><p style="text-align:center">&#10060; Errore: ' + macEsc(mov.error.message) + '</p></div>';
            return;
        }
        let corr = [];
        if (currentUserRole === 'admin') {
            const c = await supabaseClient.from('macchine_correzioni').select('*')
                .gte('created_at', inizio).lt('created_at', fine).order('created_at', { ascending: true }).limit(1000);
            if (!c.error) corr = c.data || [];
        }
        carCacheChiave = chiave;
        carCacheDati = { mov: mov.data || [], corr: corr };
        await carCaricaVisti();
    }
    carRender();
}

async function carCaricaVisti() {
    const { data, error } = await supabaseClient.from('macchine_carichi_visti').select('*').limit(10000);
    carVistiOk = !error;
    carVisti = {};
    (data || []).forEach(v => { carVisti[v.movimento_id] = v; });
}

// Segna / toglie "Visto, e' giusto" su un movimento
async function carSegnaVisto(movId, visto) {
    if (!carVistiOk) {
        await showCustomAlert('Per usare "Visto" esegui una volta lo script <strong>supabase/carichi-visti.sql</strong> su Supabase.', 'Manca un passaggio', '&#9888;&#65039;');
        return;
    }
    const res = visto
        ? await supabaseClient.from('macchine_carichi_visti').upsert({ movimento_id: movId, visto_by: macUtente(), visto_at: new Date().toISOString() })
        : await supabaseClient.from('macchine_carichi_visti').delete().eq('movimento_id', movId);
    if (res.error) {
        await showCustomAlert('Non salvato:<br>' + macEsc(res.error.message), 'Errore', '&#10060;');
        return;
    }
    if (visto) carVisti[movId] = { movimento_id: movId, visto_by: macUtente(), visto_at: new Date().toISOString() };
    else delete carVisti[movId];
    carRender();
}

// "DDT V226015761 DEL 01/12/26" scritto nel dettaglio del movimento
function carDdtDaTesto(t) {
    const m = /DDT\s+(\S+)(?:\s+DEL\s+(\d{2}\/\d{2}\/\d{2,4}))?/.exec(String(t || ''));
    return m ? { numero: m[1], data: m[2] || '' } : null;
}

function carOraLocale(iso) {
    const d = new Date(iso);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

// Una riga del report da un movimento
function carRiga(m, daCorrezione) {
    const p = macPezzi.find(x => x.id === m.pezzo_id) || null;
    const art = macArticolo(m.articolo_id);
    const testo = String(m.dettaglio || '');
    const ddt = carDdtDaTesto(testo) || (p && p.ddt_numero && m.tipo === 'CARICO' ? { numero: p.ddt_numero, data: p.ddt_data ? macDataCorta(p.ddt_data) : '' } : null);
    const of = p && p.ordine_fornitore_id ? macOf(p.ordine_fornitore_id) : null;
    const avvisi = [];   // { t, liv: 'rosso' | 'arancio' | 'grigio' | 'blu' }
    if (daCorrezione) avvisi.push({ t: 'TOLTA CON CORREZIONE il ' + macData(daCorrezione.created_at) + ' ' + carOraLocale(daCorrezione.created_at) +
        (daCorrezione.motivo ? ' (' + daCorrezione.motivo + ')' : ''), liv: 'rosso' });
    if (/RIGA TOLTA/.test(testo)) avvisi.push({ t: 'RIGA DELL\'ORDINE AL FORNITORE TOLTA DAL VECCHIO CARICO AUTOMATICO', liv: 'rosso' });
    if (/^TORNA DA ORDINARE/.test(testo)) avvisi.push({ t: 'CLIENTE RIMESSO DA ORDINARE DAL VECCHIO CARICO AUTOMATICO', liv: 'rosso' });
    if (m.tipo === 'CANCELLATA') avvisi.push({ t: 'RIGA ELIMINATA A MANO', liv: 'rosso' });
    if (m.tipo === 'MODIFICA') avvisi.push({ t: 'SISTEMAZIONE', liv: 'blu' });
    if (m.tipo === 'CARICO' && !ddt && m.stato_dopo === 'IN_CASA') avvisi.push({ t: 'SENZA BOLLA', liv: 'grigio' });
    // arancione solo se il carico e' PRIMA del mese di consegna dell'ordine (es. caricata a dicembre in un ordine di gennaio)
    const meseCons = of ? carMeseConsegna(of.consegna) : null;
    if (m.tipo === 'CARICO' && meseCons && m.stato_dopo === 'IN_CASA' && carIso(new Date(m.created_at)).slice(0, 7) < meseCons) {
        avvisi.push({ t: 'CARICATA PRIMA DELLA CONSEGNA DELL\'ORDINE (' + of.consegna + '): controlla che sia arrivata da li\'', liv: 'arancio' });
    }
    if (m.tipo === 'CARICO' && !p && !daCorrezione && m.stato_dopo) avvisi.push({ t: 'LA MACCHINA NON C\'E\' PIU\' NEL QUADERNO', liv: 'rosso' });
    const visto = m.id && carVisti[m.id] ? carVisti[m.id] : null;
    return {
        m: m, p: p, art: art, ddt: ddt, of: of, avvisi: avvisi, corretta: !!daCorrezione, visto: visto,
        daControllare: !visto && avvisi.some(x => x.liv === 'rosso' || x.liv === 'arancio'),
        giorno: carIso(new Date(m.created_at)),
        ora: carOraLocale(m.created_at),
        chi: macChi(m.utente) || m.utente || '',
        modello: art ? macNome(art) : '-',
        matricola: m.matricola || (p ? p.matricola : '') || '',
        cliente: m.cliente || '',
        esposizione: p && typeof macInEsposizione === 'function' && macInEsposizione(p) ? macEspNome(p) : '',
        statoOggi: p ? macStatoTesto(p.stato) : (daCorrezione ? 'TOLTA' : '-')
    };
}

function carCalcola() {
    const dati = carCacheDati || { mov: [], corr: [] };
    const filtroChi = (document.getElementById('car-chi') || {}).value || '';
    const soloAvvisi = (document.getElementById('car-solo-avvisi') || {}).checked;
    const ricerca = listinoPulisciTesto((document.getElementById('car-search') || {}).value || '') || '';
    let righe = dati.mov.map(m => carRiga(m, null));
    // carichi poi tolti con la correzione: i loro movimenti sono nel registro
    dati.corr.forEach(c => {
        (Array.isArray(c.movimenti) ? c.movimenti : []).filter(m => m.tipo === 'CARICO').forEach(m => {
            if (righe.some(r => r.m.id === m.id)) return;
            righe.push(carRiga(m, c));
        });
    });
    // tendina "chi"
    const chiSel = document.getElementById('car-chi');
    if (chiSel) {
        const tutti = Array.from(new Set(righe.map(r => r.m.utente).filter(Boolean))).sort();
        const prima = chiSel.value;
        chiSel.innerHTML = '<option value="">Tutti</option>' + tutti.map(u => '<option value="' + macEsc(u) + '">' + macEsc(u) + '</option>').join('');
        chiSel.value = tutti.indexOf(prima) !== -1 ? prima : '';
    }
    righe = righe.filter(r => {
        if (filtroChi && r.m.utente !== filtroChi) return false;
        if (ricerca) {
            const t = [r.modello, r.matricola, r.cliente, r.chi, r.m.utente, r.m.dettaglio, r.ddt ? r.ddt.numero : '', r.esposizione,
                r.of ? 'ORDINE ' + macDataCorta(r.of.data) + ' ' + (r.of.consegna || '') : ''].join(' ').toUpperCase();
            if (!ricerca.split(' ').every(x => t.indexOf(x) !== -1)) return false;
        }
        return true;
    });
    // i numeri in alto contano TUTTO il periodo; "solo da controllare" nasconde solo le righe nell'elenco
    const tutte = righe.slice();
    if (soloAvvisi) righe = righe.filter(r => r.daControllare);
    righe.sort((x, y) => String(x.m.created_at).localeCompare(String(y.m.created_at)) || (x.m.id || 0) - (y.m.id || 0));
    // giorno -> bolla
    const giorni = [];
    righe.forEach(r => {
        let g = giorni.find(x => x.giorno === r.giorno);
        if (!g) { g = { giorno: r.giorno, bolle: [], n: 0, avvisi: 0 }; giorni.push(g); }
        const k = r.m.tipo !== 'CARICO' ? '~SISTEMAZIONI' : (r.ddt ? 'DDT ' + r.ddt.numero : '~SENZA BOLLA');
        let b = g.bolle.find(x => x.k === k);
        if (!b) { b = { k: k, ddt: r.m.tipo === 'CARICO' ? r.ddt : null, righe: [], chi: new Set() }; g.bolle.push(b); }
        b.righe.push(r);
        b.chi.add(r.chi);
        if (r.m.tipo === 'CARICO' && r.m.stato_dopo === 'IN_CASA') g.n++;
        if (r.daControllare) g.avvisi++;
    });
    giorni.sort((x, y) => y.giorno.localeCompare(x.giorno));   // giorno piu' recente in cima
    giorni.forEach(g => g.bolle.sort((x, y) => x.k.localeCompare(y.k)));
    carUltimo = { righe: righe, tutte: tutte, soloAvvisi: soloAvvisi, giorni: giorni, da: document.getElementById('car-da').value, a: document.getElementById('car-a').value };
    return carUltimo;
}

// Pulsante "Visto, e' giusto" (solo per gli avvisi rossi/arancioni) o la scritta di chi l'ha visto
function carVistoHtml(x) {
    if (!x.m.id || !x.avvisi.some(a => a.liv === 'rosso' || a.liv === 'arancio')) return '';
    if (x.visto) {
        return ' <span class="car-visto-ok">&#10004; Visto da ' + macEsc(macChi(x.visto.visto_by) || x.visto.visto_by || '') + ' il ' + macData(x.visto.visto_at) +
            '</span> <button type="button" class="car-visto-btn car-visto-togli" onclick="carSegnaVisto(' + x.m.id + ', false)">Togli visto</button>';
    }
    return ' <button type="button" class="car-visto-btn" onclick="carSegnaVisto(' + x.m.id + ', true)">&#10004; Visto, &egrave; giusto</button>';
}

function carAvvisoHtml(x) {
    return '<span class="car-avviso car-' + x.liv + '">' + macEsc(x.t) + '</span>';
}

function carRender() {
    const box = document.getElementById('car-risultato');
    if (!box) return;
    const r = carCalcola();
    const carichi = r.tutte.filter(x => x.m.tipo === 'CARICO' && x.m.stato_dopo === 'IN_CASA');
    const bolle = new Set(carichi.filter(x => x.ddt).map(x => x.ddt.numero));
    const senza = carichi.filter(x => !x.ddt).length;
    const conAvvisi = r.tutte.filter(x => x.daControllare).length;
    let html = '<div class="car-kpi">' +
        '<div><strong>' + carichi.length + '</strong><span>macchine caricate</span></div>' +
        '<div><strong>' + bolle.size + '</strong><span>bolle</span></div>' +
        '<div><strong>' + senza + '</strong><span>senza bolla</span></div>' +
        '<div class="' + (conAvvisi ? 'car-kpi-rosso' : '') + '"><strong>' + conAvvisi + '</strong><span>da controllare</span></div>' +
    '</div>';
    if (!r.giorni.length) {
        box.innerHTML = html + '<div class="card"><p class="mac-aiuto" style="text-align:center">' +
            (r.soloAvvisi && r.tutte.length ? '&#10004; Niente da controllare. Ci sono ' + r.tutte.length + ' righe giuste nel periodo: togli la spunta <strong>Solo le righe da controllare</strong> per vederle.'
                : 'Nessun carico nel periodo scelto.') + '</p></div>';
        return;
    }
    r.giorni.forEach(g => {
        const d = new Date(g.giorno + 'T12:00:00');
        const nomeG = d.toLocaleDateString('it-IT', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
        html += '<div class="card car-giorno"><div class="car-giorno-testa"><h3>' + macEsc(nomeG.toUpperCase()) + '</h3>' +
            '<span>' + g.n + ' caricat' + (g.n === 1 ? 'a' : 'e') + (g.avvisi ? ' &middot; <span class="car-rosso-t">' + g.avvisi + ' da controllare</span>' : '') + '</span></div>';
        g.bolle.forEach(b => {
            const titolo = b.k === '~SISTEMAZIONI' ? 'Sistemazioni e righe eliminate'
                : b.k === '~SENZA BOLLA' ? 'Senza bolla'
                : 'Bolla <strong>' + macEsc(b.ddt.numero) + '</strong>' + (b.ddt.data ? ' del ' + macEsc(b.ddt.data) : '');
            html += '<div class="car-bolla"><div class="car-bolla-testa"><span>' + titolo + '</span><span>' + b.righe.length + ' righe &middot; ' +
                macEsc(Array.from(b.chi).filter(Boolean).join(', ')) + '</span></div>' +
                '<div class="car-tabella-wrap"><table class="car-tabella"><thead><tr><th>Ora</th><th>Chi</th><th>Modello</th><th>Matricola</th>' +
                '<th>Per / dove</th><th>Ordine al fornitore</th><th>Netto</th><th>Oggi</th></tr></thead><tbody>' +
                b.righe.map(x => {
                    const per = x.cliente ? macEsc(x.cliente) : (x.esposizione ? 'Esposizione: ' + macEsc(x.esposizione) : 'Disponibile');
                    const of = x.of ? 'Ordine del ' + macDataCorta(x.of.data) + (x.of.operatore ? ' ' + macEsc(x.of.operatore) : '') +
                        (x.of.consegna ? '<br><small>' + macEsc(x.of.consegna) + '</small>' : '') : '<span class="mac-aiuto">-</span>';
                    return '<tr class="' + (x.corretta ? 'car-tolta' : '') + '"><td>' + x.ora + '</td><td>' + macEsc(x.chi) + '</td>' +
                        '<td><strong>' + macEsc(x.modello) + '</strong>' + (x.m.tipo !== 'CARICO' ? '<br><small>' + macEsc(x.m.dettaglio || '') + '</small>' : '') + '</td>' +
                        '<td>' + macEsc(x.matricola || '-') + '</td><td>' + per + '</td><td>' + of + '</td>' +
                        '<td>' + (x.m.netto !== null && x.m.netto !== undefined ? macEuro(x.m.netto) : '-') + '</td>' +
                        '<td>' + macEsc(x.statoOggi) + '</td></tr>' +
                        (x.avvisi.length ? '<tr class="car-avvisi-riga' + (x.visto ? ' car-vista' : '') + '"><td></td><td colspan="7">' +
                            x.avvisi.map(carAvvisoHtml).join(' ') + carVistoHtml(x) + '</td></tr>' : '');
                }).join('') + '</tbody></table></div></div>';
        });
        html += '</div>';
    });
    box.innerHTML = html;
}

function carScaricaExcel() {
    const r = carUltimo;
    if (!r || !r.righe.length) { showCustomAlert('Niente da scaricare: il report &egrave; vuoto.', 'Carichi', '&#9888;&#65039;'); return; }
    if (typeof XLSX === 'undefined') { showCustomAlert('Libreria Excel non caricata: aggiorna la pagina e riprova.', 'Errore', '&#10060;'); return; }
    const righe = [['GIORNO', 'ORA', 'CHI', 'TIPO', 'BOLLA', 'DATA BOLLA', 'MODELLO', 'MATRICOLA', 'CLIENTE', 'ESPOSIZIONE',
        'ORDINE FORNITORE', 'CONSEGNA ORDINE', 'NETTO', 'STATO OGGI', 'DETTAGLIO', 'AVVISI']];
    r.righe.forEach(x => righe.push([
        macDataCorta(x.giorno), x.ora, x.m.utente || '', x.m.tipo, x.ddt ? x.ddt.numero : '', x.ddt ? x.ddt.data : '',
        x.modello, x.matricola, x.cliente, x.esposizione, x.of ? macDataCorta(x.of.data) + ' ' + (x.of.operatore || '') : '',
        x.of ? (x.of.consegna || '') : '', x.m.netto !== null && x.m.netto !== undefined ? Number(x.m.netto) : null,
        x.statoOggi, x.m.dettaglio || '', x.avvisi.map(a => a.t).join(' | ')
    ]));
    const ws = XLSX.utils.aoa_to_sheet(righe);
    ws['!cols'] = [10, 6, 24, 10, 16, 10, 30, 18, 24, 18, 16, 22, 11, 12, 50, 50].map(w => ({ wch: w }));
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: righe.length - 1, c: righe[0].length - 1 } }) };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'CARICHI');
    XLSX.writeFile(wb, 'REPORT_CARICHI_MACCHINE_' + r.da + '_' + r.a + '.xlsx');
}

document.addEventListener('DOMContentLoaded', () => {
    const per = document.getElementById('car-periodo');
    if (!per) return;
    per.addEventListener('change', () => { if (per.value !== 'libero') { carImpostaPeriodo(per.value); carCarica(); } });
    ['car-da', 'car-a'].forEach(id => document.getElementById(id).addEventListener('change', () => { per.value = 'libero'; carCarica(); }));
    document.getElementById('car-chi').addEventListener('change', carRender);
    document.getElementById('car-solo-avvisi').addEventListener('change', carRender);
    document.getElementById('car-search').addEventListener('input', () => { clearTimeout(window.carT); window.carT = setTimeout(carRender, 250); });
    document.getElementById('car-aggiorna').addEventListener('click', () => carCarica(true));
    document.getElementById('car-excel').addEventListener('click', carScaricaExcel);
});
