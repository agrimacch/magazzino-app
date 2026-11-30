// ============================================================
// AGRIDESK - Edge Function "report-incassi" (v8.5.0)
// ------------------------------------------------------------
// Prepara i dati dei report incassi macchine per lo script Google google/report-incassi.gs,
// che costruisce PDF ed Excel e li manda per e-mail.
//
//   SETTIMANA (da lunedi' a domenica, mandata il lunedi' dopo alle 6): le "battute" degli ordini clienti giorno per giorno.
//     Ogni acconto e ogni saldo e' una battuta (senza distinguere acconto o saldo), con la sua data,
//     il metodo di pagamento, il cliente e l'importo; per contanti e assegni anche chi li ha ricevuti.
//     Totali della settimana per metodo.
//   MESE: per ogni operatore (chi ha fatto l'ordine, non chi ha incassato) gli ordini SALDATI nel mese
//     (data del saldo), le macchine e il totale dell'ordine intero. Gli ordini annullati non contano.
//
// Azioni (POST JSON con "chiave"):
//   prova                     -> controllo collegamento e destinatari
//   settimana { dal }         -> dal = un giorno qualsiasi della settimana (si usa il suo lunedi')
//   mese { anno, mese }       -> mese 1-12
//   richieste                 -> report chiesti dal pannello Dati aziendali e non ancora mandati
//   fatto { id, errore? }     -> segna una richiesta come mandata (o con l'errore)
//
// Secrets (Edge Functions > Secrets):
//   REPORT_SCRIPT_KEY = parola segreta, la stessa scritta nello script Google (riga CHIAVE)
//   la chiave di servizio e' quella di Supabase (SUPABASE_SERVICE_ROLE_KEY, c'e' gia')
// Impostazione: "Verify JWT" SPENTO (la chiave la controlla la funzione).
// ============================================================

const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// Ordine fisso dei metodi nei totali (quelli dell'app); gli altri vanno in fondo
const METODI = ['CONTANTI', 'CARTA DI CREDITO', 'BONIFICO', 'BONIFICO ANTICIPATO', 'ASSEGNO', 'FINANZIAMENTO'];
const SENZA_METODO = 'NON INDICATO';
const GIORNI = ['Domenica', 'Lunedi', 'Martedi', 'Mercoledi', 'Giovedi', 'Venerdi', 'Sabato'];
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

function risposta(dati: unknown, stato = 200): Response {
    return new Response(JSON.stringify(dati), { status: stato, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

// ---------- Date (sempre 'YYYY-MM-DD', senza fusi orari) ----------
function dataUtc(s: string): Date {
    const [a, m, g] = s.split('-').map(Number);
    return new Date(Date.UTC(a, m - 1, g));
}
function testoData(d: Date): string {
    return d.toISOString().slice(0, 10);
}
function piuGiorni(s: string, n: number): string {
    const d = dataUtc(s);
    d.setUTCDate(d.getUTCDate() + n);
    return testoData(d);
}
function lunediDi(s: string): string {
    const d = dataUtc(s);
    const dow = d.getUTCDay();                 // 0 = domenica
    return piuGiorni(s, dow === 0 ? -6 : 1 - dow);
}
function dataIt(s: string): string {
    const [a, m, g] = s.split('-');
    return g + '/' + m + '/' + a;
}
function giornoIt(s: string): string {
    return GIORNI[dataUtc(s).getUTCDay()];
}
function soloData(v: unknown): string | null {
    const t = String(v ?? '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null;
}
function cent(n: number): number {
    return Math.round(n * 100) / 100;
}
function metodoPulito(m: unknown): string {
    const t = String(m ?? '').trim().toUpperCase();
    return t || SENZA_METODO;
}
function numeroOrdine(o: any): string {
    return o.numero ? String(o.numero).padStart(4, '0') + '/' + (o.anno || '') : '#' + o.id;
}

// ---------- Calcoli (funzioni pure, provate a parte) ----------
export type Battuta = { data: string; cliente: string; ordine: string; metodo: string; operatore: string; ricevuto: string; importo: number; annullato: boolean };

// Solo per contanti e assegni si scrive chi li ha ricevuti (iniziali); per gli altri pagamenti resta vuoto
const METODI_A_MANO = ['CONTANTI', 'ASSEGNO'];

// Tutte le battute di un ordine: un acconto datato = una battuta; il saldo (ordine "pagato") = totale - acconti.
// Stesse regole del PDF dell'ordine (ordMetodiPdfHtml in ordini-functions.js).
export function battuteOrdine(o: any, iniziali: Record<string, string> = {}): Battuta[] {
    const chi = (email: unknown, metodo: string): string => {
        if (!METODI_A_MANO.includes(metodo) || !email) return '';
        const e = String(email).trim().toLowerCase();
        return iniziali[e] || e.split('@')[0].toUpperCase();
    };
    const base = {
        cliente: String(o.cliente || '').trim().toUpperCase(),
        ordine: numeroOrdine(o),
        operatore: String(o.operatore || '').trim().toUpperCase(),
        annullato: !!o.annullato_at,
    };
    const out: Battuta[] = [];
    const acconti = Array.isArray(o.acconti) ? o.acconti : [];
    for (const a of acconti) {
        const data = soloData(a && a.data);
        const imp = cent(Number(a && a.importo) || 0);
        const metodo = metodoPulito(a.metodo);
        if (data && imp > 0) out.push({ ...base, data, metodo, ricevuto: chi(a.operatore, metodo), importo: imp });
    }
    // Vecchi ordini con un solo acconto senza data: non si sa in che giorno e' stato battuto, non entra nel report
    if (o.pagato) {
        const data = soloData(o.saldo_data);
        const conAcconto = Number(o.acconto) > 0;
        const resto = cent((Number(o.totale) || 0) - (Number(o.acconto) || 0));
        if (data && resto > 0) {
            const metodo = conAcconto ? (o.metodo_saldo || o.metodo_pagamento) : o.metodo_pagamento;
            const m = metodoPulito(metodo);
            out.push({ ...base, data, metodo: m, ricevuto: chi(o.saldo_operatore, m), importo: resto });
        }
    }
    return out;
}

export function calcolaSettimana(ordini: any[], giorno: string, iniziali: Record<string, string> = {}) {
    const dal = lunediDi(giorno);
    const al = piuGiorni(dal, 6);              // domenica (fiere)
    const tutte = ordini.flatMap(o => battuteOrdine(o, iniziali)).filter(b => b.data >= dal && b.data <= al);
    const giorni = [];
    for (let i = 0; i < 7; i++) {
        const data = piuGiorni(dal, i);
        const battute = tutte.filter(b => b.data === data)
            .sort((x, y) => x.cliente.localeCompare(y.cliente) || x.ordine.localeCompare(y.ordine));
        giorni.push({ data, giorno: giornoIt(data), dataIt: dataIt(data), battute, totale: cent(battute.reduce((t, b) => t + b.importo, 0)) });
    }
    const perMetodo: Record<string, number> = {};
    METODI.forEach(m => { perMetodo[m] = 0; });
    tutte.forEach(b => { perMetodo[b.metodo] = cent((perMetodo[b.metodo] || 0) + b.importo); });
    const ordineMetodi = METODI.concat(Object.keys(perMetodo).filter(m => !METODI.includes(m)).sort());
    return {
        tipo: 'SETTIMANA',
        dal, al,
        titolo: 'Incassi macchine - settimana dal ' + dataIt(dal) + ' al ' + dataIt(al),
        nomeFile: 'INCASSI MACCHINE ' + dal + ' ' + al,
        giorni,
        totaliMetodo: ordineMetodi.map(m => ({ metodo: m, totale: perMetodo[m] || 0 })),
        battute: tutte.length,
        totale: cent(tutte.reduce((t, b) => t + b.importo, 0)),
    };
}

export function calcolaMese(ordini: any[], pezzi: any[], anno: number, mese: number) {
    const dal = anno + '-' + String(mese).padStart(2, '0') + '-01';
    const al = piuGiorni(mese === 12 ? (anno + 1) + '-01-01' : anno + '-' + String(mese + 1).padStart(2, '0') + '-01', -1);
    const saldati = ordini.filter(o => o.pagato && !o.annullato_at && soloData(o.saldo_data) &&
        String(o.saldo_data).slice(0, 10) >= dal && String(o.saldo_data).slice(0, 10) <= al);
    const macchinePer: Record<string, number> = {};
    pezzi.forEach(p => { if (p.ordine_id) macchinePer[p.ordine_id] = (macchinePer[p.ordine_id] || 0) + 1; });
    const per: Record<string, { operatore: string; ordini: number; macchine: number; totale: number }> = {};
    saldati.forEach(o => {
        const op = String(o.operatore || '').trim().toUpperCase() || '-';
        const r = per[op] || (per[op] = { operatore: op, ordini: 0, macchine: 0, totale: 0 });
        r.ordini += 1;
        r.macchine += macchinePer[o.id] || 0;
        r.totale = cent(r.totale + (Number(o.totale) || 0));
    });
    const righe = Object.values(per).sort((x, y) => y.totale - x.totale || x.operatore.localeCompare(y.operatore));
    const nomeMese = MESI[mese - 1] + ' ' + anno;
    return {
        tipo: 'MESE',
        dal, al, anno, mese,
        titolo: 'Macchine vendute - ' + nomeMese,
        nomeFile: 'MACCHINE VENDUTE ' + anno + '-' + String(mese).padStart(2, '0'),
        righe,
        totali: {
            ordini: righe.reduce((t, r) => t + r.ordini, 0),
            macchine: righe.reduce((t, r) => t + r.macchine, 0),
            totale: cent(righe.reduce((t, r) => t + r.totale, 0)),
        },
    };
}

// ---------- Database ----------
function chiaveServizio(): string {
    return Deno.env.get('REPORT_SERVICE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
}

async function db(percorso: string, opzioni: { metodo?: string; corpo?: unknown } = {}): Promise<any> {
    const k = chiaveServizio();
    const h: Record<string, string> = { apikey: k, 'Content-Type': 'application/json' };
    if (k.startsWith('eyJ')) h.Authorization = 'Bearer ' + k;
    if (opzioni.metodo === 'PATCH') h.Prefer = 'return=minimal';
    const res = await fetch(Deno.env.get('SUPABASE_URL') + '/rest/v1/' + percorso, {
        method: opzioni.metodo || 'GET', headers: h,
        body: opzioni.corpo === undefined ? undefined : JSON.stringify(opzioni.corpo),
    });
    const testo = await res.text();
    if (!res.ok) throw new Error(percorso.split('?')[0] + ' (' + res.status + '): ' + testo.slice(0, 200));
    return testo ? JSON.parse(testo) : null;
}

async function dbTutto(percorso: string): Promise<any[]> {
    let tutti: any[] = [];
    for (let da = 0; ; da += 1000) {
        const sep = percorso.includes('?') ? '&' : '?';
        const blocco = await db(percorso + sep + 'order=id.asc&offset=' + da + '&limit=1000');
        tutti = tutti.concat(blocco || []);
        if (!blocco || blocco.length < 1000) break;
    }
    return tutti;
}

const CAMPI_ORDINE = 'id,anno,numero,cliente,operatore,totale,acconto,acconti,metodo_pagamento,metodo_saldo,pagato,saldo_data,saldo_operatore,annullato_at';

// email -> iniziali (user_roles), per scrivere chi ha ricevuto contanti e assegni
async function iniziali(): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    try {
        const r = await db('user_roles?select=email,iniziali');
        (r || []).forEach((u: any) => { if (u.email && u.iniziali) out[String(u.email).toLowerCase()] = String(u.iniziali).toUpperCase(); });
    } catch { /* senza iniziali si usa la parte prima della @ */ }
    return out;
}

async function azienda(): Promise<any> {
    const r = await db('impostazioni_azienda?id=eq.1&select=*');
    const a = (r && r[0]) || {};
    return {
        dati: {
            ragione_sociale: a.ragione_sociale || 'Agrimacch srl',
            indirizzo: a.indirizzo || '',
            telefono: a.telefono || '',
            email: a.email || '',
            sito_web: a.sito_web || '',
            partita_iva: a.partita_iva || '',
            logo: a.logo || '',
        },
        destinatari: Array.isArray(a.report_email) ? a.report_email.filter((e: string) => /\S+@\S+\.\S+/.test(e)) : null,
    };
}

Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
    let dati: any = {};
    try { dati = await req.json(); } catch { return risposta({ ok: false, errore: 'Richiesta non leggibile' }, 400); }
    const attesa = (Deno.env.get('REPORT_SCRIPT_KEY') || '').trim();
    if (!attesa) return risposta({ ok: false, errore: 'Manca il secret REPORT_SCRIPT_KEY su Supabase' }, 500);
    if (String(dati.chiave || '').trim() !== attesa) return risposta({ ok: false, errore: 'Chiave non valida (riga CHIAVE dello script = secret REPORT_SCRIPT_KEY)' }, 401);

    try {
        const az = await azienda();
        if (az.destinatari === null) {
            return risposta({ ok: false, errore: 'Manca la colonna report_email: esegui su Supabase lo script supabase/report-incassi.sql' });
        }
        const comuni = { azienda: az.dati, destinatari: az.destinatari };

        if (dati.azione === 'prova') return risposta({ ok: true, ...comuni, azienda: undefined, ragione_sociale: az.dati.ragione_sociale });

        if (dati.azione === 'settimana') {
            const giorno = soloData(dati.dal);
            if (!giorno) return risposta({ ok: false, errore: 'Data della settimana mancante' }, 400);
            const ordini = await dbTutto('macchine_ordini?select=' + CAMPI_ORDINE);
            return risposta({ ok: true, ...comuni, report: calcolaSettimana(ordini, giorno, await iniziali()) });
        }

        if (dati.azione === 'mese') {
            const anno = Number(dati.anno), mese = Number(dati.mese);
            if (!(anno > 2000) || !(mese >= 1 && mese <= 12)) return risposta({ ok: false, errore: 'Mese non valido' }, 400);
            const ordini = await dbTutto('macchine_ordini?select=' + CAMPI_ORDINE + '&pagato=is.true');
            const ids = ordini.map(o => o.id);
            let pezzi: any[] = [];
            for (let i = 0; i < ids.length; i += 200) {
                pezzi = pezzi.concat(await dbTutto('macchine_pezzi?select=id,ordine_id&ordine_id=in.(' + ids.slice(i, i + 200).join(',') + ')'));
            }
            return risposta({ ok: true, ...comuni, report: calcolaMese(ordini, pezzi, anno, mese) });
        }

        if (dati.azione === 'richieste') {
            const limite = new Date(Date.now() - 7 * 86400000).toISOString();
            const r = await db('report_richieste?select=id,tipo,dal,richiesto_da&inviato_at=is.null&errore=is.null&created_at=gte.' + encodeURIComponent(limite) + '&order=id.asc');
            return risposta({ ok: true, richieste: r || [] });
        }

        if (dati.azione === 'fatto') {
            const id = Number(dati.id);
            if (!(id > 0)) return risposta({ ok: false, errore: 'id mancante' }, 400);
            const corpo = dati.errore ? { errore: String(dati.errore).slice(0, 500) } : { inviato_at: new Date().toISOString() };
            await db('report_richieste?id=eq.' + id, { metodo: 'PATCH', corpo });
            return risposta({ ok: true });
        }

        return risposta({ ok: false, errore: 'Azione sconosciuta: ' + dati.azione }, 400);
    } catch (err) {
        return risposta({ ok: false, errore: err instanceof Error ? err.message : String(err) }, 500);
    }
});
