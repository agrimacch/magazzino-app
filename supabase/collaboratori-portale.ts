// ============================================================
// AGRIDESK - Edge Function "collaboratori-portale" (Fase D conto esposizione)
// ------------------------------------------------------------
// Serve la PAGINA DEL COLLABORATORE (collaboratore.html?c=CODICE) e i pulsanti Telegram degli ordini.
//
// 1. Dalla pagina del collaboratore (nessun login: vale il codice segreto del link personale)
//      { azione: 'dati',   c }                       -> listino con i SUOI prezzi, disponibilita',
//                                                       sue macchine in conto esposizione, suoi ordini
//      { azione: 'ordina', c, righe:[{articolo_id, quantita}], note }
//                                                    -> ordine d'acquisto (prezzi ricalcolati QUI,
//                                                       mai quelli mandati dalla pagina) + Telegram
//    Restituisce SOLO i dati di quel collaboratore: mai netti, altri clienti o altri collaboratori.
// 2. Telegram (webhook del bot, intestazione segreta): pulsanti Conferma / Rifiuta dell'ordine.
// 3. Script Google (google/ordini-macchine.gs, con la chiave): 'diagnosi', 'collega_telegram'.
//
// Funzione NUOVA e separata: non tocca il ponte / EASY ne' le altre funzioni.
// Secrets (Edge Functions > Secrets):
//   TELEGRAM_BOT_TOKEN       (c'e' gia') oppure CO_BOT_TOKEN se vuoi un bot diverso
//   CO_CHAT_ID               gruppo per gli ordini dei collaboratori (facoltativo: se manca CE_CHAT_ID, poi OM_CHAT_ID)
//   COLLAB_WEBHOOK_SECRET    NUOVO: una parola segreta inventata (solo lettere e numeri), per i pulsanti Telegram
//   OM_SCRIPT_KEY / ORG_SCRIPT_KEY, OM_SERVICE_KEY / ORG_SERVICE_KEY  (ci sono gia')
// Impostazione: "Verify JWT" SPENTO.
// ============================================================

const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const IVA = 1.22;
const MAX_RIGHE = 50;
const MAX_ORDINI_GIORNO = 20;

function risposta(dati: unknown, stato = 200): Response {
    return new Response(JSON.stringify(dati), { status: stato, headers: { ...CORS, 'Content-Type': 'application/json' } });
}
function esc(v: unknown): string {
    return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function chiaveServizio(): string {
    return Deno.env.get('OM_SERVICE_KEY') || Deno.env.get('ORG_SERVICE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
}
function chiaveScript(): string {
    return (Deno.env.get('OM_SCRIPT_KEY') || Deno.env.get('ORG_SCRIPT_KEY') || '').trim();
}
function botToken(): string {
    return (Deno.env.get('CO_BOT_TOKEN') || Deno.env.get('TELEGRAM_BOT_TOKEN') || '').trim();
}
function chatId(): string {
    return (Deno.env.get('CO_CHAT_ID') || Deno.env.get('CE_CHAT_ID') || Deno.env.get('OM_CHAT_ID') || '').trim();
}

async function db(percorso: string, opz: { metodo?: string; corpo?: unknown; ritorna?: boolean } = {}): Promise<any> {
    const k = chiaveServizio();
    const h: Record<string, string> = { apikey: k, 'Content-Type': 'application/json' };
    if (k.startsWith('eyJ')) h.Authorization = 'Bearer ' + k;
    if (opz.ritorna) h.Prefer = 'return=representation';
    // tempo massimo 15 secondi: se il database non risponde si ha un errore chiaro invece di restare appesi
    const res = await fetch(Deno.env.get('SUPABASE_URL') + '/rest/v1/' + percorso, {
        method: opz.metodo || 'GET', headers: h, body: opz.corpo === undefined ? undefined : JSON.stringify(opz.corpo),
        signal: AbortSignal.timeout(15000),
    });
    const testo = await res.text();
    if (!res.ok) throw new Error(percorso.split('?')[0] + ' (' + res.status + '): ' + testo.slice(0, 200));
    return testo ? JSON.parse(testo) : null;
}
async function dbTutto(percorso: string): Promise<any[]> {
    let tutti: any[] = [];
    for (let da = 0; ; da += 1000) {
        const sep = percorso.includes('?') ? '&' : '?';
        const blocco = await db(percorso + sep + 'offset=' + da + '&limit=1000');
        tutti = tutti.concat(blocco || []);
        if (!blocco || blocco.length < 1000) break;
    }
    return tutti;
}

async function telegram(metodo: string, dati: Record<string, unknown>): Promise<any> {
    const token = botToken();
    if (!token) return { ok: false, description: 'Manca il secret TELEGRAM_BOT_TOKEN' };
    try {
        const res = await fetch('https://api.telegram.org/bot' + token + '/' + metodo, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dati),
            signal: AbortSignal.timeout(10000),
        });
        return await res.json().catch(() => ({ ok: false, description: 'risposta non valida' }));
    } catch (err) {
        return { ok: false, description: 'Telegram non risponde (' + String((err as Error)?.message || err) + ')' };
    }
}

// ---------- Prezzi (stessa regola dell'app: macchine-collab-listino.js) ----------
function oggiRoma(): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function num(v: unknown): number | null {
    if (v === null || v === undefined || v === '') return null;
    const s = String(v).trim();
    return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}
// data di scadenza della promo scritta nel listino (es. "30/11/2026"), come YYYY-MM-DD; null = non e' una data
function dataPromo(testo: unknown): string | null {
    if (!testo) return null;
    const trovate = String(testo).match(/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})\b/g);
    if (!trovate) return null;
    const m = trovate[trovate.length - 1].match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})$/);
    if (!m) return null;
    const g = parseInt(m[1], 10), me = parseInt(m[2], 10);
    let a = parseInt(m[3], 10);
    if (a < 100) a += 2000;
    if (me < 1 || me > 12 || g < 1 || g > 31) return null;
    const d = new Date(Date.UTC(a, me - 1, g));
    if (d.getUTCMonth() !== me - 1) return null;
    return a + '-' + String(me).padStart(2, '0') + '-' + String(g).padStart(2, '0');
}
function ton(n: number): number { return Math.round(n * 100) / 100; }

type Prezzi = { pubblico: number; promo: boolean; promoTesto: string; promoFinita: string; prezzo: number; prezzoDa: string };
function prezzi(a: any, sconto: number, promoFino: string | null, oggi: string): Prezzi | null {
    const promo = num(a.vendita_promo);
    const scad = dataPromo(a.scadenza_promo);
    const finita = promo !== null && scad !== null && scad < oggi;
    const noPromo = num(a.vendita_no_promo);
    const listino = num(a.listino);
    let pubblico: number | null, inPromo = false;
    if (promo !== null && !finita) { pubblico = promo; inPromo = true; }
    else pubblico = noPromo !== null ? noPromo : listino;
    if (pubblico === null) return null;
    let base = pubblico, da = inPromo ? 'PROMO' : 'VENDITA';
    if (finita && promoFino && promoFino >= oggi && promo !== null) { base = promo; da = 'PROMO_MANTENUTA'; }
    return {
        pubblico, promo: inPromo, promoTesto: inPromo ? String(a.scadenza_promo || '') : '',
        promoFinita: finita ? String(a.scadenza_promo || '') : '', prezzo: ton(base * (1 - sconto / 100)), prezzoDa: da,
    };
}

// ---------- Collaboratore dal link ----------
async function collaboratore(token: unknown): Promise<any> {
    const t = String(token || '');
    if (!/^[A-Za-z0-9_-]{24,80}$/.test(t)) throw new Error('LINK');
    const r = await db('macchine_collaboratori?select=id,nome,sconto,promo_fino,link_token&link_token=eq.' + encodeURIComponent(t) + '&limit=1');
    if (!r || !r.length) throw new Error('LINK');
    return r[0];
}
async function impostazioni(coll: any): Promise<{ sconto: number | null; promoFino: string | null }> {
    const imp = (await db('impostazioni_azienda?select=sconto_collaboratori,promo_coll_fino&id=eq.1'))?.[0] || {};
    const sconto = coll.sconto !== null && coll.sconto !== undefined ? Number(coll.sconto)
        : (imp.sconto_collaboratori !== null && imp.sconto_collaboratori !== undefined ? Number(imp.sconto_collaboratori) : null);
    const promoFino = coll.promo_fino ? String(coll.promo_fino).slice(0, 10) : (imp.promo_coll_fino ? String(imp.promo_coll_fino).slice(0, 10) : null);
    return { sconto, promoFino };
}

// Disponibili in casa per articolo (senza cliente, non in esposizione); i SET dai loro componenti
async function disponibilita(): Promise<(id: number) => boolean> {
    const pezzi = await dbTutto('macchine_pezzi?select=articolo_id,cliente,esposizione_id&stato=eq.IN_CASA&order=id.asc');
    const liberi: Record<number, number> = {};
    pezzi.forEach((p: any) => {
        if (String(p.cliente || '').trim() || p.esposizione_id) return;
        liberi[p.articolo_id] = (liberi[p.articolo_id] || 0) + 1;
    });
    const comp = await dbTutto('macchine_composizione?select=set_id,componente_id,quantita&order=set_id.asc');
    const perSet: Record<number, { c: number; q: number }[]> = {};
    comp.forEach((r: any) => { (perSet[r.set_id] = perSet[r.set_id] || []).push({ c: r.componente_id, q: r.quantita || 1 }); });
    return (id: number) => perSet[id] ? perSet[id].every((x) => (liberi[x.c] || 0) >= x.q) : (liberi[id] || 0) > 0;
}

// Modelli che il collaboratore ha in conto esposizione (righe aperte dei documenti + macchine presso di lui)
// PIU' gli articoli scelti per lui in app (collab_articoli_visibili): nella sua pagina vede e ordina SOLO questi
async function articoliInEsposizione(collId: number): Promise<Set<number>> {
    const ids = new Set<number>();
    const docs = await db('macchine_esposizione_doc?select=id&collaboratore_id=eq.' + collId + '&annullato_at=is.null&limit=500') || [];
    if (docs.length) {
        const righe = await db('macchine_esposizione_righe?select=articolo_id&tipo=eq.MACCHINA&stato=in.(ESPOSTA,DA_ORDINARE)&doc_id=in.(' +
            docs.map((d: any) => d.id).join(',') + ')') || [];
        righe.forEach((r: any) => { if (r.articolo_id) ids.add(Number(r.articolo_id)); });
    }
    const pezzi = await db('macchine_pezzi?select=articolo_id&stato=eq.IN_CASA&esposizione_id=eq.' + collId + '&limit=1000') || [];
    pezzi.forEach((p: any) => { if (p.articolo_id) ids.add(Number(p.articolo_id)); });
    try {
        const visibili = await db('collab_articoli_visibili?select=articolo_id&collaboratore_id=eq.' + collId + '&limit=2000') || [];
        visibili.forEach((v: any) => { if (v.articolo_id) ids.add(Number(v.articolo_id)); });
    } catch (err) {
        console.log('collab_articoli_visibili non letta (manca supabase/collaboratori-articoli.sql?):', String((err as Error)?.message || err));
    }
    return ids;
}

async function articoliAttivi(): Promise<any[]> {
    return await dbTutto('listino_articoli?select=id,attivo,attrezzo,marchio,modello,note,codice_articolo,vendita_promo,scadenza_promo,vendita_no_promo,listino&attivo=eq.true&order=id.asc');
}
function descr(a: any): string {
    return [a.attrezzo, a.marchio, a.modello, a.note].filter(Boolean).join(' ');
}

async function dati(corpo: any) {
    const coll = await collaboratore(corpo.c);
    const imp = await impostazioni(coll);
    const oggi = oggiRoma();
    const [tutti, disp, suoi] = await Promise.all([articoliAttivi(), disponibilita(), articoliInEsposizione(coll.id)]);
    const articoli = tutti.filter((a) => suoi.has(a.id));
    const listino = imp.sconto === null ? [] : articoli.map((a) => {
        const p = prezzi(a, imp.sconto as number, imp.promoFino, oggi);
        if (!p) return null;
        return {
            id: a.id, attrezzo: a.attrezzo || '', marchio: a.marchio || '', modello: a.modello || '', note: a.note || '', codice: a.codice_articolo || '',
            pubblico: p.pubblico, promo: p.promo, promo_testo: p.promoTesto, promo_finita: p.promoFinita,
            prezzo: p.prezzo, prezzo_iva_esclusa: ton(p.prezzo / IVA), prezzo_da: p.prezzoDa, disponibile: disp(a.id),
        };
    }).filter(Boolean);
    // Conto esposizione: documenti aperti con le righe ancora fuori
    const docs = await db('macchine_esposizione_doc?select=id,numero,anno,data,scadenza,ddt_numero,ddt_data&collaboratore_id=eq.' + coll.id + '&annullato_at=is.null&order=data.desc&limit=200') || [];
    let righe: any[] = [];
    if (docs.length) {
        righe = await db('macchine_esposizione_righe?select=doc_id,articolo_id,descrizione,matricola,quantita,stato,tipo&stato=in.(ESPOSTA,DA_ORDINARE)&doc_id=in.(' +
            docs.map((d: any) => d.id).join(',') + ')&order=posizione.asc') || [];
    }
    const esposizione = docs.map((d: any) => ({
        numero: d.numero + '/' + d.anno, data: d.data, scadenza: d.scadenza, ddt: d.ddt_numero ? d.ddt_numero + (d.ddt_data ? ' del ' + d.ddt_data : '') : '',
        righe: righe.filter((r) => r.doc_id === d.id).map((r) => {
            const l: any = listino.find((x: any) => x && x.id === r.articolo_id);
            return { descrizione: r.descrizione, matricola: r.matricola, quantita: Number(r.quantita) || 1, stato: r.stato, prezzo: l ? l.prezzo : null };
        }),
    })).filter((d: any) => d.righe.length);
    const ordini = (await db('collab_ordini?select=id,created_at,righe,totale,note,stato,motivo,gestito_at&collaboratore_id=eq.' + coll.id + '&order=created_at.desc&limit=30')) || [];
    return {
        ok: true, nome: coll.nome, sconto: imp.sconto, promo_mantenuta_fino: imp.promoFino && imp.promoFino >= oggi ? imp.promoFino : null,
        oggi, listino, esposizione, ordini,
    };
}

function euro(n: number): string {
    return '\u20AC ' + Number(n).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function testoOrdine(o: any, nome: string, esito = ''): string {
    const righe = (o.righe || []).map((r: any) => '\u2022 ' + r.quantita + ' x ' + esc(r.descrizione) + (r.codice ? ' (' + esc(r.codice) + ')' : '') +
        '\n   ' + euro(r.prezzo) + ' cad.' + (r.prezzo_da === 'PROMO_MANTENUTA' ? ' (promo mantenuta)' : r.prezzo_da === 'PROMO' ? ' (promo)' : '') +
        ' \u00B7 ' + (r.disponibile ? 'disponibile' : 'da ordinare')).join('\n');
    return '\u{1F6D2} <b>ORDINE COLLABORATORE N. ' + o.id + '</b>\n<b>' + esc(nome) + '</b>\n\n' + righe +
        '\n\n<b>Totale ' + euro(o.totale) + '</b> IVA compresa (' + euro(ton(o.totale / IVA)) + ' + IVA)' +
        (o.note ? '\nNote: ' + esc(o.note) : '') +
        (esito ? '\n\n' + esito : '\n\n<i>Confermato: si fa l\'ordine cliente da AGRIDESK \u2192 Inventario Macchine \u2192 Conto esposizione \u2192 Ordini collaboratori</i>');
}

async function ordina(corpo: any) {
    const coll = await collaboratore(corpo.c);
    const imp = await impostazioni(coll);
    if (imp.sconto === null) throw new Error('U:' + 'Listino non ancora pronto: contatta Agrimacch');
    const richieste = Array.isArray(corpo.righe) ? corpo.righe : [];
    if (!richieste.length) throw new Error('U:' + 'Ordine vuoto');
    if (richieste.length > MAX_RIGHE) throw new Error('U:' + 'Troppe righe (massimo ' + MAX_RIGHE + ')');
    const ieri = new Date(Date.now() - 86400000).toISOString();
    const recenti = await db('collab_ordini?select=id&collaboratore_id=eq.' + coll.id + '&created_at=gte.' + encodeURIComponent(ieri));
    if ((recenti || []).length >= MAX_ORDINI_GIORNO) throw new Error('U:' + 'Troppi ordini nelle ultime 24 ore: contatta Agrimacch');
    const oggi = oggiRoma();
    const ids = [...new Set(richieste.map((r: any) => Number(r.articolo_id)).filter((x: number) => Number.isInteger(x) && x > 0))];
    if (!ids.length) throw new Error('U:' + 'Ordine vuoto');
    const articoli = await db('listino_articoli?select=id,attivo,attrezzo,marchio,modello,note,codice_articolo,vendita_promo,scadenza_promo,vendita_no_promo,listino&id=in.(' + ids.join(',') + ')') || [];
    const disp = await disponibilita();
    const suoi = await articoliInEsposizione(coll.id);
    const righe: any[] = [];
    for (const r of richieste) {
        const a = articoli.find((x: any) => x.id === Number(r.articolo_id));
        const q = Number(r.quantita);
        if (!a || !a.attivo || !suoi.has(a.id)) throw new Error('U:' + 'Un articolo non e\' piu\' nel tuo listino: aggiorna la pagina');
        if (!Number.isInteger(q) || q < 1 || q > 99) throw new Error('U:' + 'Quantita\' non valida');
        const p = prezzi(a, imp.sconto as number, imp.promoFino, oggi);
        if (!p) throw new Error('U:' + 'Un articolo non ha il prezzo: aggiorna la pagina');
        const gia = righe.find((x) => x.articolo_id === a.id);
        if (gia) { gia.quantita += q; continue; }
        righe.push({ articolo_id: a.id, descrizione: descr(a), codice: a.modello || '', quantita: q, prezzo: p.prezzo, prezzo_da: p.prezzoDa, disponibile: disp(a.id) });
    }
    const totale = ton(righe.reduce((t, r) => t + r.prezzo * r.quantita, 0));
    const note = String(corpo.note || '').trim().slice(0, 500) || null;
    const ins = await db('collab_ordini', { metodo: 'POST', corpo: [{ collaboratore_id: coll.id, righe, totale, note: note ? note.toUpperCase() : null }], ritorna: true });
    const o = ins[0];
    // Telegram con i pulsanti (se non va, l'ordine resta e si vede in app)
    const chat = chatId();
    if (chat) {
        const t = await telegram('sendMessage', {
            chat_id: chat, text: testoOrdine(o, coll.nome), parse_mode: 'HTML', disable_web_page_preview: true,
            reply_markup: { inline_keyboard: [[{ text: '\u2705 Conferma', callback_data: 'co:' + o.id + ':ok' }, { text: '\u274C Rifiuta', callback_data: 'co:' + o.id + ':no' }]] },
        });
        if (t.ok) {
            await db('collab_ordini?id=eq.' + o.id, { metodo: 'PATCH', corpo: { telegram_chat: String(t.result.chat.id), telegram_msg: t.result.message_id } }).catch(() => {});
        } else console.log('Telegram ordine collaboratore:', t.description);
    }
    return { ok: true, id: o.id, totale };
}

// ---------- Pulsanti Telegram ----------
async function gestisciTelegram(update: any) {
    const cb = update.callback_query;
    if (!cb || !cb.data) return;
    const rispondi = (testo: string) => telegram('answerCallbackQuery', { callback_query_id: cb.id, text: testo });
    const m = String(cb.data).match(/^co:(\d+):(ok|no)$/);
    if (!m) { await rispondi('Pulsante non riconosciuto'); return; }
    const id = Number(m[1]);
    const o = (await db('collab_ordini?select=*&id=eq.' + id))?.[0];
    if (!o) { await rispondi('Ordine non trovato'); return; }
    const coll = (await db('macchine_collaboratori?select=nome&id=eq.' + o.collaboratore_id))?.[0] || { nome: '-' };
    const chi = [cb.from?.first_name, cb.from?.last_name].filter(Boolean).join(' ') || 'Telegram';
    if (o.stato !== 'NUOVO') {
        await rispondi('Gia\' ' + o.stato.toLowerCase() + (o.gestito_da ? ' da ' + o.gestito_da : ''));
    } else {
        const stato = m[2] === 'ok' ? 'CONFERMATO' : 'RIFIUTATO';
        await db('collab_ordini?id=eq.' + id + '&stato=eq.NUOVO', { metodo: 'PATCH', corpo: { stato, gestito_at: new Date().toISOString(), gestito_da: chi.toUpperCase() } });
        o.stato = stato;
        o.gestito_da = chi.toUpperCase();
        await rispondi(stato === 'CONFERMATO' ? 'Confermato' : 'Rifiutato');
    }
    const esito = (o.stato === 'CONFERMATO' ? '\u2705 <b>CONFERMATO</b>' : '\u274C <b>RIFIUTATO</b>') + (o.gestito_da ? ' da ' + esc(o.gestito_da) : '') +
        (o.stato === 'CONFERMATO' ? '\n<i>Ora fai l\'ordine cliente da AGRIDESK \u2192 Conto esposizione \u2192 Ordini collaboratori</i>' : '');
    if (cb.message) {
        await telegram('editMessageText', {
            chat_id: cb.message.chat.id, message_id: cb.message.message_id, text: testoOrdine(o, coll.nome, esito),
            parse_mode: 'HTML', disable_web_page_preview: true,
        });
    }
}

async function diagnosi(): Promise<string[]> {
    const r: string[] = [];
    const ok = (t: string) => r.push('OK  ' + t);
    const ko = (t: string) => r.push('NO  ' + t);
    if (botToken()) ok('Token del bot presente'); else ko('Secret TELEGRAM_BOT_TOKEN mancante');
    if (chatId()) ok('Gruppo per gli ordini: ' + (Deno.env.get('CO_CHAT_ID') ? 'CO_CHAT_ID' : Deno.env.get('CE_CHAT_ID') ? 'CE_CHAT_ID' : 'OM_CHAT_ID (Ordini Macchine)'));
    else ko('Nessun gruppo (CO_CHAT_ID, CE_CHAT_ID o OM_CHAT_ID)');
    if (Deno.env.get('COLLAB_WEBHOOK_SECRET')) ok('COLLAB_WEBHOOK_SECRET presente'); else ko('Secret COLLAB_WEBHOOK_SECRET mancante (serve per i pulsanti Conferma / Rifiuta)');
    if (chiaveServizio()) ok('Chiave di servizio presente'); else ko('Chiave di servizio mancante');
    console.log('diagnosi: telegram');
    const wh = await telegram('getWebhookInfo', {});
    if (wh.ok) ok('Bot raggiungibile. Webhook: ' + (wh.result.url || '(nessuno)') + (wh.result.last_error_message ? ' - ultimo errore: ' + wh.result.last_error_message : ''));
    else ko('Bot: ' + (wh.description || 'errore'));
    console.log('diagnosi: database');
    try {
        await db('collab_ordini?select=id&limit=1');
        ok('Database: tabella collab_ordini presente');
        const c = await db('macchine_collaboratori?select=id&link_token=not.is.null');
        ok('Collaboratori con link: ' + (c || []).length);
    } catch (err) {
        ko('Database: ' + String((err as Error)?.message || err) + ' (hai eseguito supabase/collaboratori-portale.sql?)');
    }
    console.log('diagnosi: fine');
    return r;
}

async function collegaTelegram() {
    const segreto = (Deno.env.get('COLLAB_WEBHOOK_SECRET') || '').trim();
    if (!segreto) throw new Error('Prima crea il secret COLLAB_WEBHOOK_SECRET su Supabase');
    const url = Deno.env.get('SUPABASE_URL') + '/functions/v1/collaboratori-portale';
    const r = await telegram('setWebhook', { url, secret_token: segreto, allowed_updates: ['callback_query'] });
    if (!r.ok) throw new Error('Telegram: ' + (r.description || 'errore'));
    return { ok: true, riepilogo: ['OK  Pulsanti Telegram collegati a ' + url] };
}

Deno.serve(async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
    if (req.method !== 'POST') return risposta({ ok: false, errore: 'Metodo non consentito' }, 405);

    // Telegram (pulsanti): intestazione segreta impostata con setWebhook
    const segretoTelegram = req.headers.get('X-Telegram-Bot-Api-Secret-Token');
    if (segretoTelegram !== null) {
        const atteso = (Deno.env.get('COLLAB_WEBHOOK_SECRET') || '').trim();
        if (!atteso || segretoTelegram !== atteso) return risposta({ ok: false }, 401);
        try { await gestisciTelegram(await req.json()); } catch (err) { console.log('Errore pulsante Telegram:', err); }
        return risposta({ ok: true });   // a Telegram si risponde sempre 200
    }

    let corpo: any = {};
    try { corpo = await req.json(); } catch (_) { return risposta({ ok: false, errore: 'Richiesta non valida' }, 400); }
    console.log('richiesta: ' + String(corpo.azione || '?'));
    // Pagina del collaboratore (vale il codice del link): al collaboratore solo messaggi chiari, mai dettagli tecnici
    if (corpo.azione === 'dati' || corpo.azione === 'ordina') {
        try {
            return risposta(corpo.azione === 'dati' ? await dati(corpo) : await ordina(corpo));
        } catch (err) {
            const msg = String((err as Error)?.message || err);
            if (msg === 'LINK') return risposta({ ok: false, errore: 'Link non valido o disattivato: chiedi ad Agrimacch un link nuovo', link: false }, 404);
            if (msg.startsWith('U:')) return risposta({ ok: false, errore: msg.slice(2) }, 400);
            console.log('collaboratori-portale ' + corpo.azione + ':', msg);
            return risposta({ ok: false, errore: 'Servizio momentaneamente non disponibile: riprova tra poco' }, 500);
        }
    }
    try {
        // Script Google (vale la chiave)
        const chiave = chiaveScript();
        if (!chiave || corpo.chiave !== chiave) return risposta({ ok: false, errore: 'Chiave non valida' }, 401);
        if (corpo.azione === 'diagnosi') return risposta({ ok: true, riepilogo: await diagnosi() });
        if (corpo.azione === 'collega_telegram') return risposta(await collegaTelegram());
        return risposta({ ok: false, errore: 'Azione sconosciuta' }, 400);
    } catch (err) {
        return risposta({ ok: false, errore: String((err as Error)?.message || err) }, 500);
    }
});
