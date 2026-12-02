// ============================================================
// AGRIDESK - Edge Function "promemoria-esposizione" (Fase B conto esposizione)
// ------------------------------------------------------------
// Ogni mattina (dal lunedi' al sabato) lo script Google google/ordini-macchine.gs la chiama.
// Manda un messaggio Telegram con i DOCUMENTI DI CONTO ESPOSIZIONE (ancora aperti):
//   - che scadono tra 7 giorni
//   - che scadono tra 3 giorni
//   - che scadono OGGI
//   - gia' scaduti: il giorno dopo la scadenza e poi ogni lunedi', finche' non si chiudono / prorogano
// Se non c'e' niente da segnalare non manda nessun messaggio.
//
// Funzione NUOVA e separata: non tocca le altre funzioni (ne' il ponte / EASY).
// Usa gli stessi secrets del promemoria Ordini Macchine:
//   TELEGRAM_BOT_TOKEN, OM_SCRIPT_KEY (o ORG_SCRIPT_KEY), OM_SERVICE_KEY (o ORG_SERVICE_KEY)
//   CE_CHAT_ID = gruppo Telegram per il conto esposizione (facoltativo: se manca usa OM_CHAT_ID,
//                cioe' il gruppo "Ordini Macchine")
// Impostazione: "Verify JWT" SPENTO (la chiave la controlla la funzione).
// ============================================================

const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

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
function chatId(): string {
    return (Deno.env.get('CE_CHAT_ID') || Deno.env.get('OM_CHAT_ID') || '').trim();
}

async function db(percorso: string): Promise<any> {
    const k = chiaveServizio();
    const h: Record<string, string> = { apikey: k };
    if (k.startsWith('eyJ')) h.Authorization = 'Bearer ' + k;
    const res = await fetch(Deno.env.get('SUPABASE_URL') + '/rest/v1/' + percorso, { headers: h });
    const testo = await res.text();
    if (!res.ok) throw new Error(percorso.split('?')[0] + ' (' + res.status + '): ' + testo.slice(0, 200));
    return testo ? JSON.parse(testo) : null;
}

async function telegram(metodo: string, dati: Record<string, unknown>): Promise<any> {
    const token = (Deno.env.get('TELEGRAM_BOT_TOKEN') || '').trim();
    if (!token) return { ok: false, description: 'Manca il secret TELEGRAM_BOT_TOKEN' };
    const res = await fetch('https://api.telegram.org/bot' + token + '/' + metodo, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dati),
    });
    return await res.json().catch(() => ({ ok: false, description: 'risposta non valida' }));
}

function oggiRoma(): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function giorni(da: string, a: string): number {
    const d1 = Date.UTC(+da.slice(0, 4), +da.slice(5, 7) - 1, +da.slice(8, 10));
    const d2 = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
    return Math.round((d2 - d1) / 86400000);
}
function dataIt(iso: string): string {
    const p = String(iso).slice(0, 10).split('-');
    return p[2] + '/' + p[1] + '/' + p[0];
}

type Voce = { numero: string; dest: string; scadenza: string; g: number; esposte: number; daOrdinare: number };

// Documenti aperti con la scadenza, e quanti giorni mancano
async function documenti(oggi: string): Promise<Voce[]> {
    const docs: any[] = await db('macchine_esposizione_doc?select=id,numero,anno,destinatario,scadenza&annullato_at=is.null&scadenza=not.is.null&limit=2000') || [];
    if (!docs.length) return [];
    const righe: any[] = [];
    const ids = docs.map((d) => d.id);
    for (let i = 0; i < ids.length; i += 150) {
        const blocco = await db('macchine_esposizione_righe?select=doc_id,stato&stato=in.(ESPOSTA,DA_ORDINARE)&doc_id=in.(' + ids.slice(i, i + 150).join(',') + ')');
        righe.push(...(blocco || []));
    }
    return docs.map((d) => {
        const r = righe.filter((x) => x.doc_id === d.id);
        return {
            numero: d.numero + '/' + d.anno, dest: d.destinatario || '-', scadenza: String(d.scadenza).slice(0, 10),
            g: giorni(oggi, String(d.scadenza).slice(0, 10)),
            esposte: r.filter((x) => x.stato === 'ESPOSTA').length, daOrdinare: r.filter((x) => x.stato === 'DA_ORDINARE').length,
        };
    }).filter((v) => v.esposte + v.daOrdinare > 0).sort((a, b) => a.g - b.g);
}

function daAvvisare(v: Voce, lunedi: boolean): boolean {
    if (v.g === 7 || v.g === 3 || v.g === 0) return true;
    if (v.g === -1) return true;            // il giorno dopo la scadenza
    return v.g < 0 && lunedi;               // poi ogni lunedi'
}

async function promemoria(corpo: { oggi?: string; tutti?: boolean }) {
    const chat = chatId();
    if (!chat) throw new Error('Manca il secret CE_CHAT_ID (o OM_CHAT_ID)');
    const oggi = String(corpo.oggi || oggiRoma()).slice(0, 10);
    const lunedi = new Date(Date.UTC(+oggi.slice(0, 4), +oggi.slice(5, 7) - 1, +oggi.slice(8, 10), 12)).getUTCDay() === 1;
    const tutti = await documenti(oggi);
    // "tutti": prova manuale, manda la situazione completa (scaduti e in scadenza entro 7 giorni)
    const voci = corpo.tutti ? tutti.filter((v) => v.g <= 7) : tutti.filter((v) => daAvvisare(v, lunedi));
    if (!voci.length) return { ok: true, inviato: false, documenti: 0, nota: 'Niente da segnalare: nessun messaggio' };
    const riga = (v: Voce) => {
        const quando = v.g < 0 ? '⚠️ <b>SCADUTO</b> il ' + dataIt(v.scadenza) + ' (' + (-v.g) + ' gg fa)'
            : v.g === 0 ? '⚠️ <b>SCADE OGGI</b>'
            : 'scade il ' + dataIt(v.scadenza) + ' (tra ' + v.g + (v.g === 1 ? ' giorno)' : ' giorni)');
        const cosa = [v.esposte ? v.esposte + ' in esposizione' : '', v.daOrdinare ? v.daOrdinare + ' da ordinare' : ''].filter(Boolean).join(', ');
        return '• <b>' + esc(v.dest) + '</b> — doc. N. ' + esc(v.numero) + '\n   ' + quando + (cosa ? ' · ' + cosa : '');
    };
    const testo = '\u{1F7E1} <b>CONTO ESPOSIZIONE: SCADENZE</b> · ' + dataIt(oggi) + '\n\n' + voci.map(riga).join('\n') +
        '\n\n<i>Rientrata, venduta o proroga: AGRIDESK → Inventario Macchine → Conto esposizione</i>';
    const r = await telegram('sendMessage', { chat_id: chat, text: testo, parse_mode: 'HTML', disable_web_page_preview: true });
    if (!r.ok) {
        const nuovo = r.parameters?.migrate_to_chat_id;
        throw new Error('Telegram: ' + (r.description || 'errore') + (nuovo ? ' -> NUOVO chat id del gruppo: ' + nuovo : ''));
    }
    return { ok: true, inviato: true, documenti: voci.length };
}

async function diagnosi(): Promise<string[]> {
    const r: string[] = [];
    const ok = (t: string) => r.push('OK  ' + t);
    const ko = (t: string) => r.push('NO  ' + t);
    if (Deno.env.get('TELEGRAM_BOT_TOKEN')) ok('TELEGRAM_BOT_TOKEN presente'); else ko('Secret TELEGRAM_BOT_TOKEN mancante');
    if (chiaveScript()) ok('Chiave dello script presente'); else ko('Secret OM_SCRIPT_KEY (o ORG_SCRIPT_KEY) mancante');
    if (chiaveServizio()) ok('Chiave di servizio presente'); else ko('Chiave di servizio mancante');
    if (Deno.env.get('CE_CHAT_ID')) ok('Gruppo: CE_CHAT_ID'); else if (Deno.env.get('OM_CHAT_ID')) ok('Gruppo: uso OM_CHAT_ID (Ordini Macchine)'); else ko('Nessun gruppo (CE_CHAT_ID o OM_CHAT_ID)');
    try {
        const v = await documenti(oggiRoma());
        ok('Database: ' + v.length + ' documenti aperti con scadenza' + (v.length ? ' (il primo scade il ' + dataIt(v[0].scadenza) + ')' : ''));
    } catch (err) {
        ko('Database: ' + String((err as Error)?.message || err) + ' (hai eseguito supabase/esposizione-documenti.sql?)');
    }
    return r;
}

Deno.serve(async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
    if (req.method !== 'POST') return risposta({ ok: false, errore: 'Metodo non consentito' }, 405);
    let corpo: any = {};
    try { corpo = await req.json(); } catch (_) { return risposta({ ok: false, errore: 'Richiesta non valida' }, 400); }
    const chiave = chiaveScript();
    if (!chiave || corpo.chiave !== chiave) return risposta({ ok: false, errore: 'Chiave non valida' }, 401);
    try {
        if (corpo.azione === 'promemoria') return risposta(await promemoria(corpo));
        if (corpo.azione === 'diagnosi') return risposta({ ok: true, riepilogo: await diagnosi() });
        return risposta({ ok: false, errore: 'Azione sconosciuta' }, 400);
    } catch (err) {
        return risposta({ ok: false, errore: String((err as Error)?.message || err) }, 500);
    }
});
