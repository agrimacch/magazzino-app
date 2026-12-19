// ============================================================
// AGRIDESK - Edge Function "server-ponte" (v8.6.0)
// ------------------------------------------------------------
// Parla con il servizio "ponte" installato sul server aziendale (C:\AGRIDESK\ponte).
// Il ponte chiama questa funzione ogni minuto: si collega SOLO lui verso l'esterno,
// sul server non si apre nessuna porta.
//
// Azioni (POST JSON con "chiave"):
//   prova                    -> controllo collegamento (e segna l'ultimo contatto)
//   coda                     -> PDF da salvare o da togliere, con un link temporaneo per scaricarli
//   fatto { id, errore? }    -> il ponte ha finito un lavoro (o ha avuto un errore)
//   backup_esito { giorno, tabelle, righe, errori, dettaglio } -> il ponte ha finito il backup della notte
//   anagrafiche { righe, inizio? } -> (v8.7.0) anagrafiche di EASY lette dal ponte: copia in easy_anagrafiche
//   anagrafiche_esito { completo, inizio, totale, errore? } -> fine di un giro di copia; dopo una copia COMPLETA
//                               toglie i clienti spariti da EASY (con un controllo di sicurezza)
//   elenco { tabella, righe } -> (v9.5.0) marche / attrezzi di EASY: copia in easy_marche / easy_attrezzi
//                               (dic 2026) riparazioni_stato -> easy_stati_scheda (stati della scheda del rapportino)
//   pagamenti { righe }      -> (v9.2.0) elenco completo dei pagamenti di EASY: copia in easy_pagamenti
//   easy_richieste           -> (v8.8.0) nuovi clienti da creare in EASY (tabella easy_coda, stato IN_ATTESA)
//   easy_richiesta_esito { id, risposta?, errore? } -> il ponte ha mandato la richiesta a EASY (o ha avuto un errore)
//                               (v9.3.0: per le MODIFICA dei clienti aggiorna subito easy_anagrafiche e segna CREATO)
//   macchine_attendi { attesa? } -> (dic 2026) il ponte resta in ascolto fino a ~25 secondi: appena l'app chiede le
//                               macchine di un cliente EASY (tabella easy_macchine_richieste) risponde con le domande
//   macchine_esito { id, idanagrafiche, righe?, errore? } -> macchine del cliente lette da EASY: copia in easy_macchine
//   controllo                -> lo lancia Supabase ogni mattina (pg_cron, 7:00 d'inverno / 8:00 d'estate):
//                               UN messaggio Telegram con l'esito del backup e lo stato del ponte
//
// Secrets (Edge Functions > Secrets):
//   PONTE_KEY = parola segreta, la stessa scritta nel file config.json del ponte
//   SERVER_CHAT_ID = id del gruppo Telegram "AGRIDESK sistema" (numero negativo, col meno)
//   TELEGRAM_BOT_TOKEN = token del bot (c'e' gia', lo stesso delle notifiche del magazzino)
//   la chiave di servizio e' quella di Supabase (SUPABASE_SERVICE_ROLE_KEY, c'e' gia')
// Impostazione: "Verify JWT" SPENTO (la chiave la controlla la funzione).
// ============================================================

const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const BUCKET = 'archivio-coda';
const MAX_TENTATIVI = 10;

function risposta(dati: unknown, stato = 200): Response {
    return new Response(JSON.stringify(dati), { status: stato, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

function base(): string {
    return Deno.env.get('SUPABASE_URL') || '';
}

function intestazioni(extra: Record<string, string> = {}): Record<string, string> {
    const k = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    return { apikey: k, Authorization: 'Bearer ' + k, ...extra };
}

async function db(percorso: string, metodo = 'GET', corpo?: unknown): Promise<any> {
    const res = await fetch(base() + '/rest/v1/' + percorso, {
        method: metodo,
        headers: intestazioni({ 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
        body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const testo = await res.text();
    if (!res.ok) throw new Error(percorso.split('?')[0] + ' (' + res.status + '): ' + testo.slice(0, 200));
    return testo ? JSON.parse(testo) : null;
}

async function linkTemporaneo(storagePath: string): Promise<string> {
    const res = await fetch(base() + '/storage/v1/object/sign/' + BUCKET + '/' + encodeURIComponent(storagePath), {
        method: 'POST',
        headers: intestazioni({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ expiresIn: 900 }),
    });
    const j = await res.json().catch(() => ({}));
    const url = j.signedURL || j.signedUrl;
    if (!res.ok || !url) throw new Error('link non creato per ' + storagePath + ': ' + JSON.stringify(j).slice(0, 150));
    return base() + '/storage/v1' + (String(url).startsWith('/') ? url : '/' + url);
}

async function cancellaDaStorage(storagePath: string): Promise<void> {
    await fetch(base() + '/storage/v1/object/' + BUCKET, {
        method: 'DELETE',
        headers: intestazioni({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ prefixes: [storagePath] }),
    }).catch(() => {});
}

async function telegram(testo: string): Promise<string | null> {
    const token = (Deno.env.get('TELEGRAM_BOT_TOKEN') || '').trim();
    const chat = (Deno.env.get('SERVER_CHAT_ID') || '').trim();
    if (!token || !chat) return 'mancano TELEGRAM_BOT_TOKEN e/o SERVER_CHAT_ID';
    const res = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chat, text: testo, disable_web_page_preview: true }),
    });
    const j = await res.json().catch(() => ({}));
    return j.ok ? null : 'Telegram: ' + (j.description || res.status);
}

function oggiRoma(): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function dataIt(g: string): string {
    const p = String(g).slice(0, 10).split('-');
    return p[2] + '/' + p[1] + '/' + p[0];
}

function numero(n: number): string {
    return Number(n || 0).toLocaleString('it-IT');
}

function minutiFa(iso: string | null): number {
    return iso ? Math.round((Date.now() - new Date(iso).getTime()) / 60000) : Infinity;
}

// Messaggio della mattina: esito del backup di stanotte + ponte acceso + PDF bloccati
async function controllo(): Promise<{ testo: string; problemi: number }> {
    const oggi = oggiRoma();
    const righe: string[] = [];
    let problemi = 0;
    const b = (await db('server_backup?select=*&giorno=eq.' + oggi) || [])[0];
    if (!b) {
        problemi++;
        righe.push('\u26a0\ufe0f Backup di stanotte NON arrivato: controlla che il server sia acceso e il servizio AGRIDESK Ponte in esecuzione.');
    } else if (b.errori > 0) {
        problemi++;
        righe.push('\u26a0\ufe0f Backup ' + dataIt(oggi) + ' con ' + b.errori + (b.errori === 1 ? ' errore' : ' errori') + ': ' +
            numero(b.tabelle) + ' tabelle, ' + numero(b.righe) + ' righe.' + (b.dettaglio ? '\n' + String(b.dettaglio).slice(0, 600) : ''));
    } else {
        righe.push('\u2705 Backup AGRIDESK ' + dataIt(oggi) + ': ' + numero(b.tabelle) + ' tabelle, ' + numero(b.righe) + ' righe, nessun errore.');
    }
    const st = (await db('server_stato?select=ultimo_contatto,versione_ponte&id=eq.1') || [])[0] || {};
    const min = minutiFa(st.ultimo_contatto);
    if (min > 15) {
        problemi++;
        righe.push('\u26a0\ufe0f Il ponte sul server non si sente da ' + (min === Infinity ? 'sempre' : (min >= 120 ? Math.round(min / 60) + ' ore' : min + ' minuti')) + '.');
    }
    const limite = new Date(Date.now() - 60 * 60000).toISOString();
    const bloccati = await db('server_coda?select=id,percorso,errore&fatto_at=is.null&created_at=lt.' + encodeURIComponent(limite) + '&order=id.asc&limit=5') || [];
    if (bloccati.length) {
        problemi++;
        righe.push('\u26a0\ufe0f PDF non ancora salvati sul server da piu\' di un\'ora: ' + bloccati.length + (bloccati.length === 5 ? ' o piu\'' : '') +
            '\n' + bloccati.map((x: any) => '- ' + String(x.percorso).split('/').pop() + (x.errore ? ' (' + String(x.errore).slice(0, 80) + ')' : '')).join('\n'));
    }
    return { testo: righe.join('\n\n'), problemi };
}

// ---------- Anagrafiche di EASY (v8.7.0) ----------
function testo(v: unknown, max = 200): string | null {
    if (v === null || v === undefined) return null;
    const t = String(v).trim();
    return t ? t.slice(0, max) : null;
}

function flag(v: unknown): boolean {
    return v === true || v === 1 || v === '1' || String(v).toUpperCase() === 'S';
}

// Riga di EASY (ORDS) -> riga di easy_anagrafiche (solo i campi che conosciamo + tutta la riga in "dati")
function rigaAnagrafica(x: any): Record<string, unknown> | null {
    const id = Number(x && x.idanagrafiche);
    if (!(id > 0)) return null;
    const dati: Record<string, unknown> = { ...x };
    delete dati.links;
    return {
        id,
        ragsocfiscale: testo(x.ragsocfiscale), ragsocdoc1: testo(x.ragsocdoc1), ragsocdoc2: testo(x.ragsocdoc2),
        via: testo(x.via), cap: testo(x.cap, 20), citta: testo(x.citta), provincia: testo(x.provincia, 10),
        codfisc: testo(x.codfisc, 30), piva: testo(x.piva, 30),
        tel1: testo(x.tel1, 60), tel2: testo(x.tel2, 60), email: testo(x.email),
        attivo: x.attivo === undefined || x.attivo === null ? true : flag(x.attivo),
        disabilitato: flag(x.disabilitato), bloccato: flag(x.bloccato),
        datamodifica: testo(x.datamodifica, 40),
        dati, sincronizzato_il: new Date().toISOString(),
    };
}

async function salvaAnagrafiche(righe: any[]): Promise<number> {
    const buone = righe.map(rigaAnagrafica).filter(Boolean);
    if (!buone.length) return 0;
    const res = await fetch(base() + '/rest/v1/easy_anagrafiche?on_conflict=id', {
        method: 'POST',
        headers: intestazioni({ 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify(buone),
    });
    if (!res.ok) throw new Error('easy_anagrafiche (' + res.status + '): ' + (await res.text()).slice(0, 200));
    return buone.length;
}

async function contaAnagrafiche(filtro = ''): Promise<number> {
    const res = await fetch(base() + '/rest/v1/easy_anagrafiche?select=id' + filtro, {
        method: 'HEAD', headers: intestazioni({ Prefer: 'count=exact', Range: '0-0' }),
    });
    const cr = res.headers.get('content-range') || '';
    return Number(cr.split('/')[1]) || 0;
}

// ---------- Nuovi clienti verso EASY (v8.8.0) ----------
const MAX_TENTATIVI_EASY = 10;

function normCodice(v: unknown): string {
    return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// "Rossi  Mario" -> "ROSSI MARIO" (senza accenti e segni), per confrontare i nomi
function normNome(v: unknown): string {
    return String(v || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim();
}
// "+39 041 123456" -> "041123456"
function normTel(v: unknown): string {
    return String(v || '').replace(/\D/g, '').replace(/^(0039|39(?=\d{9,}$))/, '');
}

// Cliente senza C.F. / P.IVA (non piu' obbligatori dal 7/12/2026), o non trovato con quelli:
// lo riconosco da NOME uguale + almeno un TELEFONO uguale. Restituisce gli id trovati (piu' di uno = dubbio).
async function clientiPerNome(dati: any): Promise<number[]> {
    const nome = normNome(dati && dati.ragione_sociale);
    const tel = [normTel(dati && dati.telefono1), normTel(dati && dati.telefono2)].filter(t => t.length >= 6);
    if (!nome || !tel.length) return [];
    // su Supabase cerco con le parole del nome (massimo 3, le piu' lunghe), il confronto preciso lo faccio qui
    const parole = String(dati.ragione_sociale).toUpperCase().split(/[^A-Z0-9]+/).filter(p => p.length >= 2)
        .sort((a, b) => b.length - a.length).slice(0, 3);
    if (!parole.length) return [];
    const filtri = parole.map(p => 'ragsocfiscale=ilike.*' + encodeURIComponent(p) + '*').join('&');
    const righe = await db('easy_anagrafiche?select=id,ragsocfiscale,tel1,tel2&' + filtri + '&order=id.desc&limit=200') || [];
    return righe.filter((x: any) => normNome(x.ragsocfiscale) === nome &&
        [normTel(x.tel1), normTel(x.tel2)].some(t => t && tel.includes(t))).map((x: any) => Number(x.id));
}

// Richieste mandate a EASY: se il cliente e' arrivato nella copia le segno CREATO e collego l'ordine.
// Si riconosce dal C.F. o dalla P.IVA; se mancano, da nome + telefono (solo se e' uno solo).
// Si fa dopo ogni giro di copia delle anagrafiche.
async function collegaRichieste(): Promise<number> {
    const da = encodeURIComponent(new Date(Date.now() - 60 * 86400000).toISOString());
    // dalle piu' recenti: le vecchie mai riconosciute non devono bloccare le nuove
    const inviate = await db('easy_coda?select=id,codfisc,piva,ordine_id,dati,errore&tipo=eq.CLIENTE&stato=eq.INVIATA&created_at=gte.' + da + '&order=id.desc&limit=100') || [];
    let collegate = 0;
    for (const r of inviate) {
        let idana = 0;
        const codici = [normCodice(r.codfisc), normCodice(r.piva)].filter(c => c.length >= 8);
        if (codici.length) {
            const lista = codici.map(c => encodeURIComponent('"' + c + '"')).join(',');
            const trovati = await db('easy_anagrafiche?select=id&or=(codfisc.in.(' + lista + '),piva.in.(' + lista + '))&order=id.desc&limit=1') || [];
            if (trovati.length) idana = Number(trovati[0].id);
        }
        if (!idana) {
            const ids = await clientiPerNome(r.dati);
            if (ids.length === 1) idana = ids[0];
            else if (ids.length > 1) {
                const msg = 'in EASY ci sono ' + ids.length + ' clienti con questo nome e telefono (n. ' + ids.slice(0, 5).join(', ') + '): scegli quello giusto con Cambia cliente';
                if (r.errore !== msg) {
                    await db('easy_coda?id=eq.' + r.id, 'PATCH', { errore: msg });
                    await telegram('\u26a0\ufe0f EASY: nuovo cliente ' + ((r.dati || {}).ragione_sociale || '') + ' (richiesta ' + r.id +
                        (r.ordine_id ? ', ordine ' + r.ordine_id : '') + ') non collegato da solo: ' + msg + '.').catch(() => null);
                }
                continue;
            }
        }
        if (!idana) continue;
        await db('easy_coda?id=eq.' + r.id, 'PATCH', { stato: 'CREATO', idanagrafiche: idana, errore: null, creato_at: new Date().toISOString() });
        await db('macchine_ordini?easy_richiesta_id=eq.' + r.id + '&easy_anagrafica_id=is.null', 'PATCH', { easy_anagrafica_id: idana }).catch(() => {});
        if (r.ordine_id) await db('macchine_ordini?id=eq.' + r.ordine_id + '&easy_anagrafica_id=is.null', 'PATCH', { easy_anagrafica_id: idana }).catch(() => {});
        // v8.11.0: anche le richieste interventi robot che aspettavano questo cliente
        await db('richieste_robot?easy_richiesta_id=eq.' + r.id + '&easy_anagrafica_id=is.null', 'PATCH', { easy_anagrafica_id: idana }).catch(() => {});
        collegate++;
    }
    return collegate + await collegaOrdiniRimasti(da);
}

// Ordini rimasti senza cliente EASY anche se la richiesta e' gia' CREATO (ordine salvato DOPO che il cliente era arrivato,
// oppure salvato di nuovo da una pagina aperta da prima). Solo se il cliente dell'ordine e' ancora quello della richiesta.
async function collegaOrdiniRimasti(da: string): Promise<number> {
    const ordini = await db('macchine_ordini?select=id,cliente,easy_richiesta_id&easy_richiesta_id=not.is.null&easy_anagrafica_id=is.null&created_at=gte.' + da + '&order=id.desc&limit=200') || [];
    if (!ordini.length) return 0;
    const ids = [...new Set(ordini.map((o: any) => Number(o.easy_richiesta_id)))];
    const create = await db('easy_coda?select=id,dati,idanagrafiche&tipo=eq.CLIENTE&stato=eq.CREATO&idanagrafiche=not.is.null&id=in.(' + ids.join(',') + ')') || [];
    let n = 0;
    for (const o of ordini) {
        const r = create.find((x: any) => Number(x.id) === Number(o.easy_richiesta_id));
        if (!r || normNome(r.dati && r.dati.ragione_sociale) !== normNome(o.cliente)) continue;
        await db('macchine_ordini?id=eq.' + o.id + '&easy_anagrafica_id=is.null', 'PATCH', { easy_anagrafica_id: r.idanagrafiche });
        n++;
    }
    return n;
}

// ---------- v9.5.0: marche e attrezzi di EASY ----------
// Testo confrontabile: maiuscolo, spazi doppi tolti
function normTesto(v: unknown): string {
    return String(v ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
}

// Elenco completo (marche / attrezzi) letto dal ponte: sostituisce la copia (la descrizione resta ESATTA come in EASY)
async function salvaElencoEasy(tabella: string, righe: any[]): Promise<number> {
    const visti = new Set<string>();
    const buone = (righe || []).map((x: any) => String((x && x.descrizione) ?? ''))
        .filter(d => d.trim() && d.trim() !== '.' && d.length <= 300 && !visti.has(d) && visti.add(d));
    if (!buone.length) throw new Error('elenco ' + tabella + ' vuoto: non cambio niente');
    const adesso = new Date().toISOString();
    const res = await fetch(base() + '/rest/v1/' + tabella + '?on_conflict=descrizione', {
        method: 'POST',
        headers: intestazioni({ 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify(buone.map(d => ({ descrizione: d, sincronizzato_il: adesso }))),
    });
    if (!res.ok) throw new Error(tabella + ' (' + res.status + '): ' + (await res.text()).slice(0, 200));
    await db(tabella + '?sincronizzato_il=lt.' + encodeURIComponent(adesso), 'DELETE');
    return buone.length;
}

// Nome giusto in EASY per una marca / un attrezzo del Listino: prima il collegamento scelto dall'admin,
// poi lo stesso testo (maiuscole e spazi a parte) nell'elenco di EASY. null = non c'e' in EASY.
const cacheElenchi: Record<string, { at: number; righe: any[] }> = {};
async function nomeEasy(tipo: 'MARCA' | 'ATTREZZO', nostro: unknown): Promise<string | null> {
    const n = normTesto(nostro);
    if (!n) return null;
    const col = (await db('easy_collegamenti?select=easy&tipo=eq.' + tipo + '&nostro=eq.' + encodeURIComponent(n)) || [])[0];
    if (col && col.easy) return String(col.easy);
    const tabella = tipo === 'MARCA' ? 'easy_marche' : 'easy_attrezzi';
    // elenco tenuto in memoria per 30 secondi (un giro del ponte puo' controllare molte richieste)
    const c = cacheElenchi[tabella];
    let elenco: any[];
    if (c && Date.now() - c.at < 30000) elenco = c.righe;
    else { elenco = await db(tabella + '?select=descrizione') || []; cacheElenchi[tabella] = { at: Date.now(), righe: elenco }; }
    const uguale = elenco.find((x: any) => normTesto(x.descrizione) === n);
    return uguale ? String(uguale.descrizione) : null;
}

async function contatto(dati: any): Promise<void> {
    const agg: Record<string, unknown> = { ultimo_contatto: new Date().toISOString() };
    if (dati.versione) agg.versione_ponte = String(dati.versione).slice(0, 40);
    if (dati.cartella) agg.cartella = String(dati.cartella).slice(0, 200);
    if (dati.indirizzo && /^http:\/\/[0-9a-zA-Z.\-]+:\d+$/.test(String(dati.indirizzo))) agg.indirizzo_lan = String(dati.indirizzo);
    await db('server_stato?id=eq.1', 'PATCH', agg).catch(() => {});
}

Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
    let dati: any = {};
    try { dati = await req.json(); } catch { return risposta({ ok: false, errore: 'Richiesta non leggibile' }, 400); }
    const attesa = (Deno.env.get('PONTE_KEY') || '').trim();
    if (!attesa) return risposta({ ok: false, errore: 'Manca il secret PONTE_KEY su Supabase' }, 500);
    if (String(dati.chiave || '').trim() !== attesa) return risposta({ ok: false, errore: 'Chiave non valida (config.json del ponte = secret PONTE_KEY)' }, 401);

    try {
        if (dati.azione === 'prova') {
            await contatto(dati);
            const coda = await db('server_coda?select=id&fatto_at=is.null&tentativi=lt.' + MAX_TENTATIVI);
            return risposta({ ok: true, ora: new Date().toISOString(), in_coda: (coda || []).length });
        }

        if (dati.azione === 'coda') {
            await contatto(dati);
            const righe = await db('server_coda?select=id,tipo,azione,percorso,storage_path,bytes,tentativi' +
                '&fatto_at=is.null&tentativi=lt.' + MAX_TENTATIVI + '&order=id.asc&limit=20') || [];
            const lavori = [];
            for (const r of righe) {
                if (r.azione === 'SALVA') {
                    try {
                        lavori.push({ ...r, url: await linkTemporaneo(r.storage_path) });
                    } catch (e) {
                        await db('server_coda?id=eq.' + r.id, 'PATCH', { tentativi: r.tentativi + 1, errore: String(e).slice(0, 300) });
                    }
                } else {
                    lavori.push(r);
                }
            }
            return risposta({ ok: true, lavori });
        }

        if (dati.azione === 'fatto') {
            const id = Number(dati.id);
            if (!(id > 0)) return risposta({ ok: false, errore: 'id mancante' }, 400);
            const r = (await db('server_coda?select=id,azione,percorso,storage_path,tentativi&id=eq.' + id) || [])[0];
            if (!r) return risposta({ ok: false, errore: 'lavoro ' + id + ' non trovato' }, 404);
            if (dati.errore) {
                await db('server_coda?id=eq.' + id, 'PATCH', { tentativi: r.tentativi + 1, errore: String(dati.errore).slice(0, 300) });
            } else {
                await db('server_coda?id=eq.' + id, 'PATCH', { fatto_at: new Date().toISOString(), errore: null });
                if (r.storage_path) await cancellaDaStorage(r.storage_path);
                // le copie PIU' VECCHIE dello stesso PDF ancora in coda (es. bloccate) non servono piu': le chiudo
                if (r.azione === 'SALVA') {
                    const vecchie = await db('server_coda?select=id,storage_path&azione=eq.SALVA&fatto_at=is.null&id=lt.' + id +
                        '&percorso=eq.' + encodeURIComponent(r.percorso)) || [];
                    for (const v of vecchie) {
                        await db('server_coda?id=eq.' + v.id, 'PATCH', { fatto_at: new Date().toISOString(), errore: 'sostituito da una copia piu\' recente' });
                        if (v.storage_path) await cancellaDaStorage(v.storage_path);
                    }
                }
            }
            return risposta({ ok: true });
        }

        if (dati.azione === 'backup_esito') {
            await contatto(dati);
            const giorno = String(dati.giorno || '').slice(0, 10);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(giorno)) return risposta({ ok: false, errore: 'giorno mancante' }, 400);
            const riga = {
                giorno, tabelle: Number(dati.tabelle) || 0, righe: Number(dati.righe) || 0, errori: Number(dati.errori) || 0,
                dettaglio: dati.dettaglio ? String(dati.dettaglio).slice(0, 2000) : null, at: new Date().toISOString(),
            };
            const res = await fetch(base() + '/rest/v1/server_backup?on_conflict=giorno', {
                method: 'POST',
                headers: intestazioni({ 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }),
                body: JSON.stringify(riga),
            });
            if (!res.ok) throw new Error('server_backup (' + res.status + '): ' + (await res.text()).slice(0, 200));
            return risposta({ ok: true });
        }

        if (dati.azione === 'anagrafiche') {
            const righe = Array.isArray(dati.righe) ? dati.righe : [];
            if (righe.length > 1000) return risposta({ ok: false, errore: 'massimo 1000 righe per volta' }, 400);
            const salvate = await salvaAnagrafiche(righe);
            return risposta({ ok: true, salvate });
        }

        // v9.2.0: elenco COMPLETO dei pagamenti di EASY (solo la descrizione). Sostituisce la copia:
        // chi non c'e' piu' nell'elenco viene tolto (solo se l'elenco non e' vuoto).
        if (dati.azione === 'pagamenti') {
            const visti = new Set<string>();
            const righe = (Array.isArray(dati.righe) ? dati.righe : [])
                .map((x: any) => ({ descrizione: testo(x && x.descrizione) }))
                .filter((x: any) => x.descrizione && x.descrizione !== '.' && !visti.has(x.descrizione) && visti.add(x.descrizione));
            if (!righe.length) return risposta({ ok: false, errore: 'elenco pagamenti vuoto: non cambio niente' }, 400);
            if (righe.length > 5000) return risposta({ ok: false, errore: 'troppi pagamenti' }, 400);
            const adesso = new Date().toISOString();
            const res = await fetch(base() + '/rest/v1/easy_pagamenti?on_conflict=descrizione', {
                method: 'POST',
                headers: intestazioni({ 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }),
                body: JSON.stringify(righe.map((x: any) => ({ ...x, sincronizzato_il: adesso }))),
            });
            if (!res.ok) throw new Error('easy_pagamenti (' + res.status + '): ' + (await res.text()).slice(0, 200));
            await db('easy_pagamenti?sincronizzato_il=lt.' + encodeURIComponent(adesso), 'DELETE');
            return risposta({ ok: true, salvati: righe.length });
        }

        // v9.5.0: elenchi di EASY (marche, attrezzi): { tabella: 'marche' | 'attrezzi', righe: [{ descrizione }] }
        if (dati.azione === 'elenco') {
            const tab = dati.tabella === 'marche' ? 'easy_marche' : dati.tabella === 'attrezzi' ? 'easy_attrezzi'
                : dati.tabella === 'riparazioni_stato' ? 'easy_stati_scheda' : null;   // dic 2026: stati della scheda (rapportino)
            if (!tab) return risposta({ ok: false, errore: 'tabella sconosciuta: ' + dati.tabella }, 400);
            const righe = Array.isArray(dati.righe) ? dati.righe : [];
            if (righe.length > 10000) return risposta({ ok: false, errore: 'troppe righe' }, 400);
            const salvati = await salvaElencoEasy(tab, righe);
            // dic 2026: lo stato che chiude la scheda (SCHEDA CHIUSA_CONSEGNATO)
            if (tab === 'easy_stati_scheda') {
                await db('easy_stati_scheda?descrizione=not.ilike.*CHIUS*CONSEGN*', 'PATCH', { chiusa_consegnata: false });
                await db('easy_stati_scheda?descrizione=ilike.*CHIUS*CONSEGN*', 'PATCH', { chiusa_consegnata: true });
            }
            return risposta({ ok: true, salvati });
        }

        if (dati.azione === 'anagrafiche_esito') {
            await contatto(dati);
            const agg: Record<string, unknown> = { easy_ultimo_giro: new Date().toISOString(), easy_errore: dati.errore ? String(dati.errore).slice(0, 500) : null };
            let tolte = 0;
            let avviso: string | null = null;
            if (!dati.errore && dati.completo && dati.inizio) {
                // Copia completa riuscita: chi non e' stato toccato da inizio giro non c'e' piu' in EASY.
                // Sicurezza: tolgo solo se la copia ha visto almeno meta' dei clienti che avevo (es. filtro sbagliato = 0 righe)
                const inizio = new Date(String(dati.inizio)).toISOString();
                const totale = await contaAnagrafiche();
                const vecchie = await contaAnagrafiche('&sincronizzato_il=lt.' + encodeURIComponent(inizio));
                const viste = totale - vecchie;
                if (vecchie > 0 && viste >= totale / 2) {
                    await db('easy_anagrafiche?sincronizzato_il=lt.' + encodeURIComponent(inizio), 'DELETE');
                    tolte = vecchie;
                } else if (vecchie > 0) {
                    avviso = 'copia completa con poche righe (' + viste + ' su ' + totale + '): non tolgo niente';
                    agg.easy_errore = avviso;
                }
                agg.easy_ultimo_completo = new Date().toISOString();
            }
            agg.easy_totale = await contaAnagrafiche();
            if (!dati.errore) await collegaRichieste().catch(() => 0);
            await db('server_stato?id=eq.1', 'PATCH', agg).catch(() => {});
            return risposta({ ok: true, tolte, totale: agg.easy_totale, avviso });
        }

        // dic 2026: MACCHINE DEL CLIENTE. Il ponte chiama questa azione di continuo e io aspetto (al massimo ~25 s)
        // che l'app faccia una domanda: cosi' l'elenco arriva in pochi secondi con poche chiamate al giorno.
        if (dati.azione === 'macchine_attendi') {
            const fine = Date.now() + Math.min(Math.max(Number(dati.attesa) || 25, 1), 40) * 1000;
            for (;;) {
                const da = new Date(Date.now() - 10 * 60000).toISOString();
                const righe = await db('easy_macchine_richieste?select=id,idanagrafiche&stato=eq.IN_ATTESA&created_at=gte.' + encodeURIComponent(da) + '&order=id.asc&limit=10') || [];
                if (righe.length || Date.now() > fine) return risposta({ ok: true, richieste: righe });
                await new Promise(ok => setTimeout(ok, 1500));
            }
        }

        if (dati.azione === 'macchine_esito') {
            const id = Number(dati.id), cliente = Number(dati.idanagrafiche);
            if (!(id > 0) || !(cliente > 0)) return risposta({ ok: false, errore: 'id / idanagrafiche mancanti' }, 400);
            const adesso = new Date().toISOString();
            if (dati.errore) {
                await db('easy_macchine_richieste?id=eq.' + id, 'PATCH', { stato: 'ERRORE', errore: String(dati.errore).slice(0, 500), fatta_at: adesso });
                return risposta({ ok: true });
            }
            const righe = (Array.isArray(dati.righe) ? dati.righe : []).slice(0, 2000);
            const testo = (v: unknown, n: number) => { const t = String(v ?? '').replace(/\s+/g, ' ').trim(); return t ? t.slice(0, n) : null; };
            const data = (v: unknown) => { const t = String(v ?? '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null; };
            await db('easy_macchine?idanagrafiche=eq.' + cliente, 'DELETE');
            if (righe.length) {
                await db('easy_macchine', 'POST', righe.map((x: any, i: number) => ({
                    idanagrafiche: cliente, riga: i + 1, data: data(x.data),
                    attrezzo: testo(x.attrezzo, 80), marca: testo(x.marca, 80), modello: testo(x.modello, 120),
                    matricola: testo(x.matricola, 80), descrizione: testo(x.descrizione, 300), tipo: testo(x.tipo, 10),
                    aggiornato_il: adesso,
                })));
            }
            // fatte tutte le domande per quel cliente; via quelle vecchie (piu' di 2 giorni)
            await db('easy_macchine_richieste?idanagrafiche=eq.' + cliente + '&stato=eq.IN_ATTESA', 'PATCH', { stato: 'FATTA', fatta_at: adesso });
            await db('easy_macchine_richieste?created_at=lt.' + encodeURIComponent(new Date(Date.now() - 2 * 86400000).toISOString()), 'DELETE').catch(() => {});
            return risposta({ ok: true, salvate: righe.length });
        }

        if (dati.azione === 'easy_richieste') {
            const righe = await db('easy_coda?select=id,tipo,dati,tentativi,ordine_id,per_cliente,pezzo_id,errore&stato=eq.IN_ATTESA&tentativi=lt.' + MAX_TENTATIVI_EASY + '&order=id.asc&limit=300') || [];
            const pronte: any[] = [];
            for (const r of righe) {
                // v8.9.0: carico per un cliente -> serve il cliente EASY dell'ordine (id_cliente); se manca la richiesta aspetta
                if (r.tipo === 'CARICO' && r.per_cliente) {
                    const o = r.ordine_id ? (await db('macchine_ordini?select=easy_anagrafica_id,documento&id=eq.' + r.ordine_id) || [])[0] : null;
                    const idCliente = o && o.easy_anagrafica_id ? Number(o.easy_anagrafica_id) : null;
                    if (!idCliente) {
                        const msg = r.ordine_id ? 'in attesa: il cliente dell\'ordine non e\' ancora collegato a EASY' : 'in attesa: la macchina non e\' legata a un ordine con un cliente EASY';
                        if (r.errore !== msg) await db('easy_coda?id=eq.' + r.id, 'PATCH', { errore: msg });
                        continue;
                    }
                    // v9.4.0: il carico per il cliente parte SOLO quando la macchina e' consegnata (data_ordine = data di consegna)
                    // v9.6.1: ordine con FATTURA -> parte subito, appena la macchina e' in casa (data_ordine = oggi, o la consegna se c'e')
                    const pc = (await db('macchine_pezzi?select=stato,data_consegna,articolo_id,matricola,ordine_riga_id&id=eq.' + Number(r.pezzo_id)) || [])[0];
                    const conFattura = !!(o && o.documento === 'FATTURA');
                    const prontaFattura = conFattura && pc && (pc.stato === 'IN_CASA' || pc.stato === 'CONSEGNATA');
                    if (!pc || (!prontaFattura && (pc.stato !== 'CONSEGNATA' || !pc.data_consegna))) {
                        const msg = conFattura ? 'in attesa: la macchina non e\' ancora arrivata' : 'in attesa: la macchina non e\' ancora consegnata al cliente';
                        if (r.errore !== msg) await db('easy_coda?id=eq.' + r.id, 'PATCH', { errore: msg });
                        continue;
                    }
                    // v9.5.1: EASY non fa il carico senza matricola. Uso quella attuale della macchina (anche se scritta dopo la
                    // richiesta); se non c'e' la invento: "AGD" + id della macchina (es. AGD123, max 30 caratteri) e la salvo
                    // anche sulla macchina in AGRIDESK, cosi' app ed EASY hanno la stessa.
                    let matricola = String(pc.matricola || '').trim();
                    if (!matricola) {
                        matricola = 'AGD' + Number(r.pezzo_id);
                        await db('macchine_pezzi?id=eq.' + Number(r.pezzo_id) + '&matricola=is.null', 'PATCH', { matricola, updated_at: new Date().toISOString(), updated_by: 'EASY (matricola inventata)' }).catch(() => {});
                        await db('macchine_pezzi?id=eq.' + Number(r.pezzo_id) + '&matricola=eq.', 'PATCH', { matricola, updated_at: new Date().toISOString(), updated_by: 'EASY (matricola inventata)' }).catch(() => {});
                    }
                    // v9.4.0: tag dell'articolo (marca, attrezzo, modello), data_ordine = giorno della consegna (ora italiana),
                    // id_ordine = id AGRIDESK dell'ordine cliente
                    const art = (await db('listino_articoli?select=marchio,attrezzo,modello&id=eq.' + Number(pc.articolo_id)) || [])[0] || {};
                    // v9.5.0: EASY non crea marche ne' attrezzi -> vanno mandati col nome che hanno in EASY.
                    // Se non ci sono: la richiesta aspetta e arriva UN messaggio Telegram (si crea in EASY o si collega nel Listino).
                    const marcaEasy = await nomeEasy('MARCA', art.marchio);
                    const attrezzoEasy = await nomeEasy('ATTREZZO', art.attrezzo);
                    if (!marcaEasy || !attrezzoEasy) {
                        const manca = [
                            !marcaEasy ? (normTesto(art.marchio) ? 'marca "' + normTesto(art.marchio) + '"' : 'marca (vuota nel Listino)') : '',
                            !attrezzoEasy ? (normTesto(art.attrezzo) ? 'attrezzo "' + normTesto(art.attrezzo) + '"' : 'attrezzo (vuoto nel Listino)') : '',
                        ].filter(Boolean).join(' e ');
                        const msg = 'in attesa: ' + manca + ' non ' + (manca.includes(' e ') ? 'sono' : 'c\'e\'') + ' in EASY';
                        if (r.errore !== msg) {
                            await db('easy_coda?id=eq.' + r.id, 'PATCH', { errore: msg });
                            const m = r.dati || {};
                            await telegram('\u26a0\ufe0f EASY: carico macchina ' + (m.codice_articolo || '') + ' matr. ' + (m.serial_number || '-') +
                                ' (richiesta ' + r.id + ', ordine ' + r.ordine_id + ') fermo:\n' + manca + ' non ' + (manca.includes(' e ') ? 'esistono' : 'esiste') + ' in EASY.\n\n' +
                                'Crealo in EASY (il carico riparte da solo entro un\'ora) oppure collegalo al nome giusto in AGRIDESK: Listino > Collega a EASY.').catch(() => null);
                        }
                        continue;
                    }
                    // v9.5.3: n_riga_ordine = posizione della riga dell'ordine da cui e' partita la macchina (1, 2, 3... come nel PDF)
                    let nRiga: number | null = null;
                    if (pc.ordine_riga_id) {
                        const rg = (await db('macchine_ordini_righe?select=posizione&id=eq.' + Number(pc.ordine_riga_id)) || [])[0];
                        if (rg && Number(rg.posizione) > 0) nRiga = Number(rg.posizione);
                    }
                    const giornoConsegna = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(pc.data_consegna ? new Date(pc.data_consegna) : new Date());
                    r.dati = {
                        id_cliente: idCliente, ...(r.dati || {}), serial_number: matricola.slice(0, 30),
                        marca: marcaEasy, attrezzo: attrezzoEasy, modello: testo(art.modello),
                        data_ordine: giornoConsegna, id_ordine: Number(r.ordine_id), n_riga_ordine: nRiga,
                    };
                    // prezzo di vendita al cliente IVA esclusa: riga dell'ordine / macchine della riga / 1,22
                    try {
                        const pz = (await db('macchine_pezzi?select=ordine_riga_id&id=eq.' + Number(r.pezzo_id)) || [])[0];
                        if (pz && pz.ordine_riga_id) {
                            const riga = (await db('macchine_ordini_righe?select=prezzo_totale&id=eq.' + pz.ordine_riga_id) || [])[0];
                            const n = (await db('macchine_pezzi?select=id&ordine_riga_id=eq.' + pz.ordine_riga_id) || []).length || 1;
                            if (riga && riga.prezzo_totale !== null && riga.prezzo_totale !== undefined) {
                                r.dati.prezzo = Math.round(Number(riga.prezzo_totale) / n / 1.22 * 100) / 100;
                            }
                        }
                    } catch (_) { /* resta il prezzo messo dall'app */ }
                }
                pronte.push({ id: r.id, tipo: r.tipo, dati: r.dati, tentativi: r.tentativi });
                if (pronte.length >= 10) break;
            }
            return risposta({ ok: true, richieste: pronte });
        }

        if (dati.azione === 'easy_richiesta_esito') {
            const id = Number(dati.id);
            if (!(id > 0)) return risposta({ ok: false, errore: 'id mancante' }, 400);
            const r = (await db('easy_coda?select=id,tentativi,tipo,dati,idanagrafiche&id=eq.' + id) || [])[0];
            if (!r) return risposta({ ok: false, errore: 'richiesta ' + id + ' non trovata' }, 404);
            if (dati.errore) {
                const t = r.tentativi + 1;
                await db('easy_coda?id=eq.' + id, 'PATCH', { tentativi: t, errore: String(dati.errore).slice(0, 500), stato: t >= MAX_TENTATIVI_EASY ? 'ERRORE' : 'IN_ATTESA' });
                // v9.3.1: avviso su Telegram (gruppo AGRIDESK sistema) al primo errore e quando la richiesta si ferma in ERRORE
                if (t === 1 || t === MAX_TENTATIVI_EASY) {
                    const m = r.dati || {};
                    const cosa = r.tipo === 'MODIFICA' ? 'Modifica cliente EASY n. ' + (r.idanagrafiche || m.idanagrafiche || '?') + ' ' + (m.ragsocfiscale || '')
                        : r.tipo === 'CARICO' ? 'Carico macchina ' + (m.codice_articolo || '') + ' matr. ' + (m.serial_number || '-')
                        : r.tipo === 'RIPARAZIONE' ? 'Scheda riparazione (rapportino ' + (m.id_intervento || '?') + ')'
                        : 'Nuovo cliente EASY ' + (m.ragione_sociale || '');
                    await telegram('\u26a0\ufe0f EASY: ' + cosa.trim() + ' (richiesta ' + id + ')\n' + String(dati.errore).slice(0, 400) +
                        (t === MAX_TENTATIVI_EASY ? '\n\nFermata dopo ' + t + ' tentativi: stato ERRORE.' : '\n\nIl ponte riprova ogni minuto (max ' + MAX_TENTATIVI_EASY + ' volte).')).catch(() => null);
                }
            } else {
                const ris = dati.risposta || {};
                await db('easy_coda?id=eq.' + id, 'PATCH', {
                    stato: 'INVIATA', errore: null, inviata_at: new Date().toISOString(),
                    easy_id: Number(ris.id) > 0 ? Number(ris.id) : null, easy_stato: ris.stato ? String(ris.stato).slice(0, 40) : null,
                });
                // dic 2026: scheda di riparazione arrivata a EASY -> il rapportino risulta inviato
                if (r.tipo === 'RIPARAZIONE') {
                    await db('mezzi_rapportini?easy_scheda_coda_id=eq.' + id, 'PATCH', { easy_scheda_invio: 'INVIATA' }).catch(() => {});
                }
                // v9.3.0: modifica di un cliente arrivata a EASY -> aggiorno subito la copia (la prossima copia da EASY la conferma)
                if (r.tipo === 'MODIFICA' && Number(r.idanagrafiche) > 0) {
                    try {
                        const m = r.dati || {};
                        const ora = (await db('easy_anagrafiche?select=dati&id=eq.' + Number(r.idanagrafiche)) || [])[0];
                        if (ora) {
                            await db('easy_anagrafiche?id=eq.' + Number(r.idanagrafiche), 'PATCH', {
                                ragsocfiscale: testo(m.ragsocfiscale), via: testo(m.via), cap: testo(m.cap, 20), citta: testo(m.citta),
                                provincia: testo(m.provincia, 10), codfisc: testo(m.codfisc, 30), piva: testo(m.piva, 30),
                                tel1: testo(m.tel1, 60), tel2: testo(m.tel2, 60), email: testo(m.email),
                                dati: { ...(ora.dati || {}), ...m },
                            });
                        }
                        await db('easy_coda?id=eq.' + id, 'PATCH', { stato: 'CREATO', creato_at: new Date().toISOString() });
                    } catch (_) { /* la copia da EASY sistemera' */ }
                }
            }
            return risposta({ ok: true });
        }

        if (dati.azione === 'controllo') {
            const c = await controllo();
            const errTg = await telegram(c.testo);
            return risposta({ ok: !errTg, problemi: c.problemi, testo: c.testo, errore: errTg || undefined });
        }

        return risposta({ ok: false, errore: 'Azione sconosciuta: ' + dati.azione }, 400);
    } catch (err) {
        return risposta({ ok: false, errore: err instanceof Error ? err.message : String(err) }, 500);
    }
});
