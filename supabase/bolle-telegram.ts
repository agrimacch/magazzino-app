// ============================================================
// AGRIDESK - Edge Function "bolle-telegram" (v9.6.0)
// ------------------------------------------------------------
// Gruppo Telegram "AGRIDESK bolle": chi riceve una bolla (foto o PDF) la manda nel gruppo.
// Il bot la salva nella cartella "bolle", la fa leggere a Claude Sonnet e crea in AGRIDESK una BOZZA
// (scheda Bolle > "Da registrare"): chi la apre sceglie gli ordini e salva. Nessun carico automatico.
// Nel gruppo il bot risponde: bolla ricevuta (numero, data, fornitore) oppure "gia' registrata".
//
// Chiamate:
//   - da Telegram (webhook, intestazione segreta X-Telegram-Bot-Api-Secret-Token = BOLLE_WEBHOOK_SECRET)
//   - dall'app (admin collegato): { azione: 'diagnosi' } e { azione: 'collega' } (imposta il webhook)
//   - dall'app (utente collegato): { azione: 'stampa', nome, anno, pdf } -> la bolla con la filigrana va nella coda del
//     SERVER AZIENDALE (server_coda, tipo BOLLA_STAMPA): il ponte la salva in C:\AGRIDESK\BOLLE\BOLLE <anno>\ e la stampa
//
// Secrets (Edge Functions > Secrets):
//   BOLLE_BOT_TOKEN       = token del NUOVO bot delle bolle (da @BotFather)
//   BOLLE_WEBHOOK_SECRET  = parola segreta inventata (solo lettere e numeri, almeno 20)
//   BOLLE_CHAT_ID         = id del gruppo "AGRIDESK bolle" (numero negativo). Se manca, il bot risponde nel gruppo con l'id da mettere.
//   ANTHROPIC_API_KEY     = c'e' gia' (la stessa di leggi-bolla)
//   ASSENZE_SERVICE_KEY o SUPABASE_SERVICE_ROLE_KEY = chiave di servizio (c'e' gia')
// Impostazione: "Verify JWT with legacy secret" SPENTO (i controlli li fa la funzione).
// Nel gruppo il bot deve essere AMMINISTRATORE (altrimenti Telegram non gli passa foto e file).
// ============================================================

const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const MODELLO = 'claude-sonnet-5-5';

function risposta(corpo: unknown, stato = 200) {
    return new Response(JSON.stringify(corpo), { status: stato, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

// ---------- Database e cartella (chiave di servizio) ----------
function chiaveServizio(): string {
    return Deno.env.get('ASSENZE_SERVICE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
}
function intestazioni(extra: Record<string, string> = {}): Record<string, string> {
    const k = chiaveServizio();
    const h: Record<string, string> = { apikey: k, ...extra };
    if (k.startsWith('eyJ')) h.Authorization = 'Bearer ' + k;
    return h;
}
async function db(percorso: string, metodo = 'GET', corpo?: unknown, prefer?: string): Promise<any> {
    const res = await fetch(Deno.env.get('SUPABASE_URL') + '/rest/v1/' + percorso, {
        method: metodo,
        headers: intestazioni({ 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) }),
        body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const testo = await res.text();
    if (!res.ok) { const e = new Error(metodo + ' ' + percorso.split('?')[0] + ' (' + res.status + '): ' + testo.slice(0, 300)); (e as any).stato = res.status; (e as any).testo = testo; throw e; }
    return testo ? JSON.parse(testo) : null;
}
async function salvaFile(percorso: string, dati: Uint8Array, tipo: string) {
    const res = await fetch(Deno.env.get('SUPABASE_URL') + '/storage/v1/object/bolle/' + percorso, {
        method: 'POST', headers: intestazioni({ 'Content-Type': tipo, 'x-upsert': 'false' }), body: dati,
    });
    if (!res.ok) throw new Error('Cartella bolle (' + res.status + '): ' + (await res.text()).slice(0, 200));
}

// ---------- Telegram ----------
function tokenBot(): string { return (Deno.env.get('BOLLE_BOT_TOKEN') || '').trim(); }
async function telegram(metodo: string, dati: Record<string, unknown>): Promise<any> {
    const res = await fetch('https://api.telegram.org/bot' + tokenBot() + '/' + metodo, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dati),
    });
    return await res.json().catch(() => ({ ok: false, description: 'risposta non valida' }));
}
async function rispondi(chat: number | string, msgId: number, testo: string) {
    await telegram('sendMessage', { chat_id: chat, text: testo, reply_to_message_id: msgId, allow_sending_without_reply: true });
}

// ---------- Claude ----------
const ISTRUZIONI = `Sei l'assistente di un negozio di macchine agricole e da giardino (Agrimacch, Italia).
Ti do un DOCUMENTO DI TRASPORTO (DDT, "bolla") di un fornitore. Leggilo e rispondi SOLO con un oggetto JSON, senza altro testo, con questa forma:
{"fornitore": "", "numero": "", "data": "AAAA-MM-GG", "riferimenti": [""],
 "righe": [{"codice": "", "descrizione": "", "quantita": 1, "riferimento": "", "matricole": [""], "dotazione": [""]}]}
Regole: solo le righe di merce (niente trasporto, imballi, contributi, totali); "quantita" intero; se un dato non c'e' usa "" o []; non inventare niente.
Il numero del DDT e la data sono di solito in alto (es. "DOCUMENTO DI TRASPORTO N.", "DDT N.", "Numero", "Data").
KIT / SET: se una riga e' seguita da "Composto da" (o da righe che nella colonna "Ref. Pos." rimandano a quella riga, es. 901, 902... con Ref. 900),
riporta SOLO la riga principale con la sua quantita'; le righe dei componenti NON vanno riportate, ma i loro numeri di serie ("Serial-Nr", "Matricola", "S/N")
vanno in "matricole" della riga principale. I numeri di serie scritti sotto una riga vanno in "matricole" di quella riga.
DOTAZIONE: nei kit metti in "dotazione" della riga principale la descrizione dei componenti che ACCOMPAGNANO la macchina (guida/barra, catena,
protezione/copribarra, batteria, caricabatteria...) con le misure come sono scritte (es. "Guida L04 45cm/18\" 1,3mm/0.050\" .325\"", "23 RM Pro Rapid Micro Catena",
"Protezione Lama 40/45cm"); NON il componente che e' la macchina stessa (es. "Motosega MS 251 .325\""), niente codici ne' codici a barre.`;

async function leggiConClaude(b64: string, tipo: string, marchi: string): Promise<any> {
    const chiave = Deno.env.get('ANTHROPIC_API_KEY');
    if (!chiave) throw new Error('manca ANTHROPIC_API_KEY');
    const blocco = /pdf/i.test(tipo)
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64 } }
        : { type: 'image', source: { type: 'base64', media_type: tipo, data: b64 } };
    const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': chiave, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({
            model: MODELLO, max_tokens: 4000,
            system: ISTRUZIONI + (marchi ? '\nMarchi trattati dal negozio (se il fornitore li distribuisce, scrivi il marchio): ' + marchi : ''),
            messages: [{ role: 'user', content: [blocco, { type: 'text', text: 'Leggi questa bolla e rispondi solo con il JSON.' }] }],
        }),
    });
    const d = await r.json().catch(() => null);
    if (!r.ok || !d) throw new Error('Claude: ' + (d && d.error ? d.error.message : r.status));
    const t = (d.content || []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('\n');
    const i = t.indexOf('{'), f = t.lastIndexOf('}');
    if (i === -1 || f <= i) throw new Error('Claude non ha restituito dati leggibili');
    return JSON.parse(t.slice(i, f + 1));
}

function base64(bytes: Uint8Array): string {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
}

// ---------- Messaggio con una bolla ----------
async function gestisciMessaggio(msg: any) {
    if (!msg) return;
    const chat = msg.chat?.id;
    const chatOk = (Deno.env.get('BOLLE_CHAT_ID') || '').trim();
    const testo = String(msg.text || '');
    if (/^\/id\b/.test(testo) || !chatOk) {
        await rispondi(chat, msg.message_id, 'Id di questa chat: ' + chat + (chatOk ? '' : '\nMettilo nel secret BOLLE_CHAT_ID su Supabase per attivare le bolle.'));
        return;
    }
    if (String(chat) !== chatOk) return;   // altre chat: si ignora

    // file: foto (la piu' grande) oppure documento PDF/immagine
    let fileId = '', tipo = '', nome = '';
    if (Array.isArray(msg.photo) && msg.photo.length) {
        fileId = msg.photo[msg.photo.length - 1].file_id; tipo = 'image/jpeg'; nome = 'bolla.jpg';
    } else if (msg.document) {
        tipo = String(msg.document.mime_type || '');
        nome = String(msg.document.file_name || 'bolla');
        if (!/pdf|image\/(jpeg|png|webp)/i.test(tipo)) {
            await rispondi(chat, msg.message_id, 'Mandami la bolla come FOTO o come PDF (questo file non lo so leggere).');
            return;
        }
        fileId = msg.document.file_id;
    } else {
        return;   // testo normale: niente
    }
    const chi = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') || msg.from?.username || 'Telegram';

    // scarico il file da Telegram
    const info = await telegram('getFile', { file_id: fileId });
    if (!info.ok) { await rispondi(chat, msg.message_id, 'Non riesco a scaricare il file (' + (info.description || 'errore') + ').'); return; }
    const fr = await fetch('https://api.telegram.org/file/bot' + tokenBot() + '/' + info.result.file_path);
    const bytes = new Uint8Array(await fr.arrayBuffer());
    if (!bytes.length) { await rispondi(chat, msg.message_id, 'Il file e\' vuoto: rimandalo.'); return; }

    const est = /pdf/i.test(tipo) ? 'pdf' : (tipo.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
    const percorso = new Date().toISOString().slice(0, 10) + '/tg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '.' + est;
    await salvaFile(percorso, bytes, tipo);

    // lettura con Claude (se non riesce, la bozza si crea lo stesso)
    let letta: any = null, errLettura = '';
    try {
        const marchi = ((await db('listino_articoli?select=marchio&attivo=eq.true&limit=5000')) || [])
            .map((x: any) => x.marchio).filter((x: any, i: number, a: any[]) => x && a.indexOf(x) === i).join(', ');
        letta = await leggiConClaude(base64(bytes), tipo, marchi);
    } catch (e) { errLettura = String((e as Error).message || e); }

    const numero = String(letta?.numero || '').trim().toUpperCase() || ('DA VERIFICARE ' + msg.message_id);
    const data = /^\d{4}-\d{2}-\d{2}$/.test(String(letta?.data || '')) ? letta.data : null;
    const fornitore = String(letta?.fornitore || '').trim().toUpperCase() || null;
    try {
        await db('macchine_bolle', 'POST', [{
            fornitore, numero, data, stato: 'DA_CONTROLLARE', bozza: true, origine: 'TELEGRAM', inviata_da: chi,
            letta: letta || { errore: errLettura }, foto_path: percorso, created_by: 'TELEGRAM: ' + chi, updated_by: 'TELEGRAM',
            note: errLettura ? 'LETTURA NON RIUSCITA: ' + errLettura.slice(0, 150) : null,
        }], 'return=minimal');
    } catch (e) {
        if ((e as any).stato === 409 || /23505|duplicate/i.test(String((e as any).testo || ''))) {
            // stesso numero: se e' ancora una BOZZA, e' un'altra PAGINA della stessa bolla -> si aggiunge
            const forn = fornitore ? 'fornitore=eq.' + encodeURIComponent(fornitore) + '&' : '';
            const es = await db('macchine_bolle?select=id,bozza,letta,foto_altre&' + forn + 'numero=eq.' + encodeURIComponent(numero) + '&stato=neq.ANNULLATA&limit=1').catch(() => []);
            const b = Array.isArray(es) && es[0];
            if (b && b.bozza) {
                const vecchia = b.letta && Array.isArray(b.letta.righe) ? b.letta : { righe: [] };
                const unita = { ...vecchia, righe: vecchia.righe.concat(Array.isArray(letta?.righe) ? letta.righe : []),
                    riferimenti: [].concat(vecchia.riferimenti || [], letta?.riferimenti || []) };
                await db('macchine_bolle?id=eq.' + b.id, 'PATCH', { letta: unita, foto_altre: (b.foto_altre || []).concat([percorso]), updated_at: new Date().toISOString() }, 'return=minimal');
                await rispondi(chat, msg.message_id, '\u2795 Pagina aggiunta alla bolla DDT ' + numero + ' (ora ' + unita.righe.length + ' righe).');
                return;
            }
            await fetch(Deno.env.get('SUPABASE_URL') + '/storage/v1/object/bolle/' + percorso, { method: 'DELETE', headers: intestazioni() }).catch(() => {});
            await rispondi(chat, msg.message_id, '⚠️ Bolla ' + (fornitore ? fornitore + ' ' : '') + 'DDT ' + numero + ' GIA\' REGISTRATA in AGRIDESK: non l\'ho aggiunta di nuovo.');
            return;
        }
        throw e;
    }
    const righe = Array.isArray(letta?.righe) ? letta.righe : [];
    await rispondi(chat, msg.message_id, errLettura
        ? '📥 Bolla ricevuta, ma Claude non e\' riuscito a leggerla: in AGRIDESK (Bolle > Da registrare) va compilata a mano.'
        : '✅ Bolla ricevuta: ' + (fornitore ? fornitore + ' - ' : '') + 'DDT ' + numero + (data ? ' del ' + data.split('-').reverse().join('/') : '') +
          ' (' + righe.length + ' righe).\nIn AGRIDESK: Bolle > Da registrare.');
}

// ---------- Dall'app: utente collegato ----------
async function utenteCollegato(req: Request): Promise<string | null> {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) return null;
    const u = await fetch(Deno.env.get('SUPABASE_URL') + '/auth/v1/user', { headers: { Authorization: 'Bearer ' + token, apikey: Deno.env.get('SUPABASE_ANON_KEY') || token } });
    const utente = u.ok ? await u.json() : null;
    return utente?.email || null;
}

// Bolla da stampare sul server: PDF nella cartella archivio-coda + riga in server_coda (la prende il ponte)
async function accodaStampa(corpo: any): Promise<void> {
    const nome = String(corpo.nome || '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150);
    const anno = String(corpo.anno || new Date().getFullYear()).replace(/\D/g, '').slice(0, 4);
    if (!nome || !corpo.pdf) throw new Error('mancano nome o PDF');
    const bin = Uint8Array.from(atob(String(corpo.pdf)), (c) => c.charCodeAt(0));
    const sp = crypto.randomUUID() + '.pdf';
    const up = await fetch(Deno.env.get('SUPABASE_URL') + '/storage/v1/object/archivio-coda/' + sp, {
        method: 'POST', headers: intestazioni({ 'Content-Type': 'application/pdf' }), body: bin,
    });
    if (!up.ok) throw new Error('archivio-coda ' + up.status + ': ' + (await up.text()).slice(0, 150));
    await db('server_coda', 'POST', [{ tipo: 'BOLLA_STAMPA', azione: 'SALVA', percorso: 'BOLLE/BOLLE ' + anno + '/' + (nome.toLowerCase().endsWith('.pdf') ? nome : nome + '.pdf'),
        storage_path: sp, bytes: bin.length }], 'return=minimal');
}

// ---------- Dall'app: utente admin collegato ----------
async function utenteAdmin(req: Request): Promise<boolean> {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) return false;
    const u = await fetch(Deno.env.get('SUPABASE_URL') + '/auth/v1/user', { headers: { Authorization: 'Bearer ' + token, apikey: Deno.env.get('SUPABASE_ANON_KEY') || token } });
    const utente = u.ok ? await u.json() : null;
    if (!utente?.email) return false;
    const r = await db('user_roles?select=role&email=ilike.' + encodeURIComponent(utente.email));
    return Array.isArray(r) && r.some((x: any) => x.role === 'admin');
}

async function diagnosi(): Promise<string[]> {
    const r: string[] = [];
    const ok = (t: string) => r.push('✅ ' + t), ko = (t: string) => r.push('❌ ' + t);
    if (tokenBot()) ok('BOLLE_BOT_TOKEN presente'); else { ko('Manca il secret BOLLE_BOT_TOKEN'); return r; }
    if (Deno.env.get('BOLLE_WEBHOOK_SECRET')) ok('BOLLE_WEBHOOK_SECRET presente'); else ko('Manca il secret BOLLE_WEBHOOK_SECRET');
    if (Deno.env.get('ANTHROPIC_API_KEY')) ok('ANTHROPIC_API_KEY presente'); else ko('Manca il secret ANTHROPIC_API_KEY');
    if (chiaveServizio()) ok('Chiave di servizio presente'); else ko('Manca la chiave di servizio');
    const me = await telegram('getMe', {});
    if (me.ok) ok('Bot: @' + me.result.username); else { ko('Token rifiutato da Telegram: ' + (me.description || '')); return r; }
    const wh = await telegram('getWebhookInfo', {});
    if (wh.ok) {
        if (!wh.result.url) ko('Bot non ancora collegato: premi "Collega il bot"');
        else if (!wh.result.url.includes('/functions/v1/bolle-telegram')) ko('Il bot e\' collegato a un\'altra funzione: ' + wh.result.url);
        else ok('Bot collegato ad AGRIDESK');
        if (wh.result.last_error_message) ko('Ultimo errore: ' + wh.result.last_error_message);
    }
    const id = (Deno.env.get('BOLLE_CHAT_ID') || '').trim();
    if (!id) ko('Manca BOLLE_CHAT_ID: scrivi /id nel gruppo, il bot risponde con il numero');
    else {
        const c = await telegram('getChat', { chat_id: id });
        if (!c.ok) ko('Gruppo ' + id + ': ' + (c.description || 'errore') + (c.parameters?.migrate_to_chat_id ? ' -> nuovo id ' + c.parameters.migrate_to_chat_id : ''));
        else {
            ok('Gruppo: "' + (c.result.title || '') + '"');
            const m = await telegram('getChatMember', { chat_id: id, user_id: me.result.id });
            if (m.ok && m.result.status === 'administrator') ok('Il bot e\' amministratore del gruppo');
            else ko('Il bot NON e\' amministratore del gruppo: rendilo amministratore (serve per ricevere foto e file)');
        }
    }
    return r;
}

Deno.serve(async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
    if (req.method !== 'POST') return risposta({ ok: false, errore: 'Metodo non consentito' }, 405);

    const segreto = req.headers.get('X-Telegram-Bot-Api-Secret-Token');
    if (segreto !== null) {
        if (!Deno.env.get('BOLLE_WEBHOOK_SECRET') || segreto !== Deno.env.get('BOLLE_WEBHOOK_SECRET')) return risposta({ ok: false }, 401);
        let upd: any = null;
        try { upd = await req.json(); } catch { return risposta({ ok: true }); }
        const msg = upd && (upd.message || upd.channel_post);
        // Claude puo' metterci qualche secondo: si risponde SUBITO a Telegram (altrimenti rimanda lo stesso messaggio)
        // e la bolla si lavora in sottofondo
        const lavoro = gestisciMessaggio(msg).catch(async (e) => {
            console.log('Errore bolla Telegram:', e);
            if (msg?.chat?.id) await rispondi(msg.chat.id, msg.message_id, '\u274C Errore nel salvare la bolla: ' + String((e as Error)?.message || e).slice(0, 200));
        });
        // @ts-ignore EdgeRuntime esiste nelle Edge Functions di Supabase
        if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime.waitUntil) EdgeRuntime.waitUntil(lavoro); else await lavoro;
        return risposta({ ok: true });   // a Telegram si risponde sempre 200
    }

    let corpo: any = {};
    try { corpo = await req.json(); } catch { return risposta({ ok: false, errore: 'Richiesta non valida' }, 400); }
    try {
        if (corpo.azione === 'stampa') {
            if (!(await utenteCollegato(req))) return risposta({ ok: false, errore: 'Accesso non autorizzato: rifai il login' }, 401);
            await accodaStampa(corpo);
            return risposta({ ok: true });
        }
        if (!(await utenteAdmin(req))) return risposta({ ok: false, errore: 'Solo l\'admin collegato ad AGRIDESK' }, 401);
        if (corpo.azione === 'diagnosi') return risposta({ ok: true, righe: await diagnosi() });
        if (corpo.azione === 'collega') {
            const s = (Deno.env.get('BOLLE_WEBHOOK_SECRET') || '').trim();
            if (!tokenBot() || !s) return risposta({ ok: false, errore: 'Prima metti i secrets BOLLE_BOT_TOKEN e BOLLE_WEBHOOK_SECRET' });
            const r = await telegram('setWebhook', {
                url: Deno.env.get('SUPABASE_URL') + '/functions/v1/bolle-telegram',
                secret_token: s, allowed_updates: ['message'], drop_pending_updates: true,
            });
            return risposta({ ok: !!r.ok, errore: r.ok ? undefined : (r.description || 'errore'), righe: await diagnosi() });
        }
        return risposta({ ok: false, errore: 'Azione sconosciuta' }, 400);
    } catch (e) {
        return risposta({ ok: false, errore: String((e as Error).message || e) }, 500);
    }
});
