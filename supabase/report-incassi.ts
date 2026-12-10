// ============================================================
// AGRIDESK - Edge Function "report-incassi" (v8.5.0, dic 2026: + consegnati non saldati)
// ------------------------------------------------------------
// Prepara i dati dei report incassi macchine per lo script Google google/report-incassi.gs,
// che costruisce PDF ed Excel e li manda per e-mail.
//
//   SETTIMANA (da lunedi' a domenica, mandata il lunedi' dopo alle 6): le "battute" degli ordini clienti giorno per giorno.
//     Ogni acconto e ogni saldo e' una battuta (senza distinguere acconto o saldo), con la sua data,
//     il metodo di pagamento, il cliente e l'importo; per i contanti CHI LI HA ADESSO (sezione Contanti, CASSA se
//     versati), per gli assegni chi li ha ricevuti. (dic 2026) Anche i buoni MACCHINE, come un ordine pagato.
//     Totali della settimana per metodo.
//     (v9.6.1) Ordini con FATTURA: solo contanti e assegni (acconti e saldo); per i contanti accanto al numero
//     dell'ordine il riferimento del DDT ("DDT N. 45 DEL 10/12/2026").
//   MESE: per ogni operatore (chi ha fatto l'ordine, non chi ha incassato) gli ordini SALDATI nel mese
//     (data del saldo), le macchine e il totale dell'ordine intero. Gli ordini annullati non contano.
//   NON_SALDATI (dic 2026, il sabato alle 13): gli ordini CON SCONTRINO con almeno una macchina consegnata
//     e non ancora saldati (situazione del momento). Le fatture non contano. Solo PDF, non si salva.
//
// Destinatari (dic 2026): impostazioni_azienda.report_destinatari = [{ email, report: ['SETTIMANA','MESE','NON_SALDATI'] }]
//   scelti in Dati aziendali con i pulsanti. Se e' vuoto si usa la vecchia lista report_email (solo settimana e mese).
//
// Azioni (POST JSON con "chiave"):
//   prova                     -> controllo collegamento e destinatari
//   settimana { dal }         -> dal = un giorno qualsiasi della settimana (si usa il suo lunedi')
//   mese { anno, mese }       -> mese 1-12
//   nonsaldati                -> consegnati con scontrino e non saldati (oggi) + rapportini con scontrino non saldati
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
// v9.2.1: i metodi ora sono i pagamenti di EASY ("CARTA DI CREDITO / BANCOMAT", "ASSEGNO BANCARIO",
// "BONIFICO BANCARIO 30 GG..."): li riporto ai tipi del report. Gli altri (RI.BA...) restano col loro nome.
function metodoPulito(m: unknown): string {
    const t = String(m ?? '').trim().toUpperCase();
    if (!t) return SENZA_METODO;
    if (t.includes('CONTANT')) return 'CONTANTI';
    if (/CARTA|BANCOMAT|\bPOS\b/.test(t)) return 'CARTA DI CREDITO';
    if (t.includes('ASSEGN')) return 'ASSEGNO';
    if (t.includes('FINANZ')) return 'FINANZIAMENTO';
    if (t.includes('BONIF')) return t.includes('ANTICIP') ? 'BONIFICO ANTICIPATO' : 'BONIFICO';
    return t;
}
function numeroOrdine(o: any): string {
    return o.numero ? String(o.numero).padStart(4, '0') + '/' + (o.anno || '') : '#' + o.id;
}

// ---------- Calcoli (funzioni pure, provate a parte) ----------
export type Battuta = { data: string; cliente: string; ordine: string; metodo: string; operatore: string; ricevuto: string; importo: number; annullato: boolean };

// Solo per contanti e assegni si scrive chi ha i soldi (iniziali); per gli altri pagamenti resta vuoto
const METODI_A_MANO = ['CONTANTI', 'ASSEGNO'];

// dic 2026: chi ha FISICAMENTE i contanti adesso (sezione Contanti: passaggi col QR e versamenti).
// chiave 'O<ordine>|A:<at>' / 'O<ordine>|S' / 'B<buono>|B' -> { detentore, versato }
export type Detentori = Record<string, { detentore: string; versato: boolean }>;
export function mappaDetentori(incassi: any[]): Detentori {
    const out: Detentori = {};
    (incassi || []).forEach(i => {
        const k = (i.buono_id ? 'B' + i.buono_id : 'O' + i.ordine_id) + '|' + i.chiave;
        out[k] = { detentore: String(i.detentore || '').toLowerCase(), versato: !!i.versato_at };
    });
    return out;
}
function iniz(email: unknown, iniziali: Record<string, string>): string {
    const e = String(email || '').trim().toLowerCase();
    if (!e) return '';
    if (e === 'cassa') return 'CASSA';
    return iniziali[e] || e.split('@')[0].toUpperCase();
}
// contanti -> chi li ha adesso (versati = CASSA); se non sono nei Contanti (prima dell'avvio) chi li ha ricevuti.
// assegni -> chi li ha ricevuti
function chiHa(metodo: string, ricevutoDa: unknown, chiave: string, iniziali: Record<string, string>, det: Detentori): string {
    if (!METODI_A_MANO.includes(metodo)) return '';
    // v9.6.1: anche gli assegni sono nei Contanti (supabase/contanti-assegni.sql): chi li ha adesso
    if (det[chiave]) return det[chiave].versato ? 'CASSA' : iniz(det[chiave].detentore, iniziali);
    return iniz(ricevutoDa, iniziali);
}

// Tutte le battute di un ordine: un acconto datato = una battuta; il saldo (ordine "pagato") = totale - acconti.
// Stesse regole del PDF dell'ordine (ordMetodiPdfHtml in ordini-functions.js).
// v9.6.1: riferimento del documento per i contanti degli ordini con FATTURA: "DDT N. 45 DEL 10/12/2026"
function rifDocumento(o: any): string {
    if (o.documento !== 'FATTURA') return '';
    const lista = Array.isArray(o.fatture) ? o.fatture.filter((f: any) => f && f.numero) : [];
    if (!lista.length) return 'FATTURA (DDT NON INDICATO)';
    return lista.map((f: any) => (['ACCONTO', 'SALDO', 'COMPLESSIVA'].includes(f.tipo) ? 'FATT. N. ' : 'DDT N. ') + f.numero + (soloData(f.data) ? ' DEL ' + dataIt(soloData(f.data) as string) : '')).join(', ');
}

// v9.6.1: ordini con FATTURA -> nel report settimanale solo CONTANTI e ASSEGNI (acconti e saldo); gli altri metodi
// (carta, bonifico, finanziamento...) passano dalla fattura e non si contano qui.
const METODI_CON_FATTURA = ['CONTANTI', 'ASSEGNO'];

export function battuteOrdine(o: any, iniziali: Record<string, string> = {}, det: Detentori = {}): Battuta[] {
    const fattura = o.documento === 'FATTURA';
    const rif = rifDocumento(o);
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
        if (!(data && imp > 0)) continue;
        if (fattura && !METODI_CON_FATTURA.includes(metodo)) continue;
        out.push({ ...base, ordine: base.ordine + (fattura && metodo === 'CONTANTI' && rif ? ' - ' + rif : ''), data, metodo, ricevuto: chiHa(metodo, a.operatore, 'O' + o.id + '|A:' + a.at, iniziali, det), importo: imp });
    }
    // Vecchi ordini con un solo acconto senza data: non si sa in che giorno e' stato battuto, non entra nel report
    if (o.pagato) {
        const data = soloData(o.saldo_data);
        const conAcconto = Number(o.acconto) > 0;
        const resto = cent((Number(o.totale) || 0) - (Number(o.acconto) || 0));
        if (data && resto > 0) {
            const metodo = conAcconto ? (o.metodo_saldo || o.metodo_pagamento) : o.metodo_pagamento;
            const m = metodoPulito(metodo);
            if (!fattura || METODI_CON_FATTURA.includes(m)) {
                out.push({ ...base, ordine: base.ordine + (fattura && m === 'CONTANTI' && rif ? ' - ' + rif : ''), data, metodo: m, ricevuto: chiHa(m, o.saldo_operatore, 'O' + o.id + '|S', iniziali, det), importo: resto });
            }
        }
    }
    return out;
}

// dic 2026: un buono MACCHINE e' come un ordine pagato tutto il giorno dell'emissione (gli OMAGGIO non sono un incasso)
export function buonoVale(b: any): boolean {
    return !!b && b.categoria === 'MACCHINE' && !b.annullato_at && Number(b.importo) > 0 && !/OMAGGIO/i.test(String(b.pagamento || ''));
}
export function battuteBuono(b: any, iniziali: Record<string, string> = {}, det: Detentori = {}): Battuta[] {
    if (!buonoVale(b) || !soloData(b.data)) return [];
    const metodo = metodoPulito(b.pagamento);
    return [{
        data: soloData(b.data) as string,
        cliente: String(b.cliente || '').trim().toUpperCase(),
        ordine: 'BUONO ' + String(b.numero || '').padStart(4, '0') + '/' + (b.anno || ''),
        metodo,
        operatore: String(b.operatore || '').trim().toUpperCase(),
        ricevuto: chiHa(metodo, b.created_by, 'B' + b.id + '|B', iniziali, det),
        importo: cent(Number(b.importo) || 0),
        annullato: false,
    }];
}

export function calcolaSettimana(ordini: any[], giorno: string, iniziali: Record<string, string> = {}, det: Detentori = {}, buoni: any[] = []) {
    const dal = lunediDi(giorno);
    const al = piuGiorni(dal, 6);              // domenica (fiere)
    const tutte = ordini.flatMap(o => battuteOrdine(o, iniziali, det))
        .concat(buoni.flatMap(b => battuteBuono(b, iniziali, det)))
        .filter(b => b.data >= dal && b.data <= al);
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

export function calcolaMese(ordini: any[], pezzi: any[], anno: number, mese: number, buoni: any[] = []) {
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
    // dic 2026: buoni MACCHINE del mese (data di emissione), a chi ha fatto il buono
    buoni.filter(b => buonoVale(b) && soloData(b.data) && String(b.data).slice(0, 10) >= dal && String(b.data).slice(0, 10) <= al).forEach(b => {
        const op = String(b.operatore || '').trim().toUpperCase() || '-';
        const r = per[op] || (per[op] = { operatore: op, ordini: 0, macchine: 0, totale: 0 });
        r.ordini += 1;
        r.totale = cent(r.totale + (Number(b.importo) || 0));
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

// dic 2026: ordini con scontrino consegnati (tutti o in parte) e non saldati. Stesso calcolo dell'app
// (ordConsegnatoNonSaldato in ordini-functions.js). pezzi = macchine_pezzi { ordine_id, stato, data_consegna }
export function calcolaNonSaldati(ordini: any[], pezzi: any[], oggi: string) {
    const consegnatePer: Record<string, string[]> = {};
    pezzi.forEach(p => {
        if (p.ordine_id && p.stato === 'CONSEGNATA') (consegnatePer[p.ordine_id] = consegnatePer[p.ordine_id] || []).push(soloData(p.data_consegna) || '');
    });
    const righe = ordini.filter(o => !o.annullato_at && !o.pagato && o.documento === 'SCONTRINO')
        .map(o => {
            const date = (consegnatePer[o.id] || []).filter(Boolean).sort();
            const consegna = soloData(o.consegnato_at) || date[date.length - 1] || '';
            const consegnato = !!o.consegnato_at || !!consegnatePer[o.id];
            const totale = cent(Number(o.totale) || 0);
            const acconto = cent(Number(o.acconto) || 0);
            return {
                consegnato,
                consegna,
                consegnaIt: consegna ? dataIt(consegna) : '',
                parziale: !o.consegnato_at,
                ordine: numeroOrdine(o),
                dataOrdine: soloData(o.data) ? dataIt(soloData(o.data) as string) : '',
                cliente: String(o.cliente || '').trim().toUpperCase(),
                telefono: String(o.telefono || '').trim(),
                operatore: String(o.operatore || '').trim().toUpperCase(),
                totale, acconto,
                daSaldare: cent(totale - acconto),
            };
        })
        .filter(r => r.consegnato && r.daSaldare > 0)
        .sort((x, y) => x.consegna.localeCompare(y.consegna) || x.cliente.localeCompare(y.cliente))
        .map(({ consegnato: _c, ...r }) => r);
    return {
        tipo: 'NON_SALDATI',
        al: oggi,
        titolo: 'Macchine consegnate non saldate al ' + dataIt(oggi),
        nomeFile: 'CONSEGNATI NON SALDATI ' + oggi,
        righe,
        totali: {
            ordini: righe.length,
            totale: cent(righe.reduce((t, r) => t + r.totale, 0)),
            acconti: cent(righe.reduce((t, r) => t + r.acconto, 0)),
            daSaldare: cent(righe.reduce((t, r) => t + r.daSaldare, 0)),
        },
    };
}

// dic 2026: rapportini di intervento CON SCONTRINO, con la scheda CHIUSA CONSEGNATA (data di consegna scritta)
// e non saldati (stesso calcolo dell'app: mzRapNonSaldato in mezzi-functions.js). Colonne di supabase/rapportini-pagamento.sql.
export function calcolaRapportiniNonSaldati(rapportini: any[], oggi: string) {
    const righe = rapportini
        .filter(x => x.documento === 'SCONTRINO' && !x.pagato && soloData(x.data_consegna))
        .map(x => {
            const totale = cent(Number(x.totale) || 0);
            const acconto = cent(Number(x.acconto) || 0);
            const data = soloData(x.data_consegna) || '';
            return {
                data, dataIt: data ? dataIt(data) : '',
                numero: String(x.numero || '').padStart(4, '0') + '/' + (x.anno || ''),
                cliente: String(x.cliente || '').trim().toUpperCase(),
                telefono: String(x.telefono || '').trim(),
                tecnico: String(x.tecnico || '').trim().toUpperCase(),
                metodo: String(x.metodo_pagamento || '').trim().toUpperCase(),
                scontrino: String(x.numero_scontrino || '').trim(),
                totale, acconto, daSaldare: cent(totale - acconto),
            };
        })
        .filter(r => r.daSaldare > 0)
        .sort((a, b) => a.data.localeCompare(b.data) || a.cliente.localeCompare(b.cliente));
    return {
        tipo: 'RAPPORTINI_NON_SALDATI',
        al: oggi,
        titolo: 'Rapportini non saldati al ' + dataIt(oggi),
        nomeFile: 'RAPPORTINI NON SALDATI ' + oggi,
        righe,
        totali: {
            rapportini: righe.length,
            totale: cent(righe.reduce((t, r) => t + r.totale, 0)),
            acconti: cent(righe.reduce((t, r) => t + r.acconto, 0)),
            daSaldare: cent(righe.reduce((t, r) => t + r.daSaldare, 0)),
        },
    };
}

// Chi riceve un tipo di report (dic 2026: scelto per persona in Dati aziendali)
const TIPI_REPORT = ['SETTIMANA', 'MESE', 'NON_SALDATI'];
export function destinatariPer(a: any, tipo: string): string[] {
    const valida = (e: unknown) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e || '').trim());
    const scelti = Array.isArray(a.report_destinatari) ? a.report_destinatari : [];
    if (scelti.length) {
        return [...new Set(scelti.filter((d: any) => d && valida(d.email) && Array.isArray(d.report) && d.report.includes(tipo))
            .map((d: any) => String(d.email).trim().toLowerCase()))] as string[];
    }
    if (tipo === 'NON_SALDATI') return [];
    return (Array.isArray(a.report_email) ? a.report_email : []).filter(valida);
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

// dic 2026: buoni MACCHINE (senza la colonna categoria: nessun buono) e contanti (senza tabella: chi li ha ricevuti)
async function buoniMacchine(): Promise<any[]> {
    try { return await dbTutto('buoni_regalo?select=id,anno,numero,cliente,data,importo,pagamento,categoria,operatore,created_by,annullato_at&categoria=eq.MACCHINE&annullato_at=is.null'); }
    catch { return []; }
}
async function detentori(): Promise<Detentori> {
    try { return mappaDetentori(await dbTutto('contanti_incassi?select=id,ordine_id,buono_id,chiave,detentore,versato_at&sparito=is.false')); }
    catch {
        try { return mappaDetentori(await dbTutto('contanti_incassi?select=id,ordine_id,chiave,detentore,versato_at&sparito=is.false')); }
        catch { return {}; }
    }
}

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
        perTipo: Object.fromEntries(TIPI_REPORT.map(t => [t, destinatariPer(a, t)])),
        conScelte: Array.isArray(a.report_destinatari),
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
        const comuni = (tipo: string) => ({ azienda: az.dati, destinatari: az.perTipo[tipo] || [] });

        if (dati.azione === 'prova') {
            return risposta({ ok: true, ragione_sociale: az.dati.ragione_sociale, destinatari: az.destinatari, perTipo: az.perTipo, conScelte: az.conScelte });
        }

        if (dati.azione === 'nonsaldati') {
            const oggi = soloData(dati.al) || new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
            const ordini = await dbTutto('macchine_ordini?select=' + CAMPI_ORDINE + ',documento,consegnato_at,data,telefono' +
                '&documento=eq.SCONTRINO&pagato=not.is.true&annullato_at=is.null');
            const ids = ordini.map(o => o.id);
            let pezzi: any[] = [];
            for (let i = 0; i < ids.length; i += 200) {
                pezzi = pezzi.concat(await dbTutto('macchine_pezzi?select=id,ordine_id,stato,data_consegna&stato=eq.CONSEGNATA&ordine_id=in.(' + ids.slice(i, i + 200).join(',') + ')'));
            }
            // dic 2026: anche i rapportini (se le colonne del pagamento non ci sono ancora: niente rapportini, nessun errore)
            let rapportini = null;
            try {
                const rap = await dbTutto('mezzi_rapportini?select=id,anno,numero,data,cliente,telefono,tecnico,totale,acconto,pagato,documento,metodo_pagamento,numero_scontrino,data_consegna' +
                    '&documento=eq.SCONTRINO&pagato=not.is.true&data_consegna=not.is.null');
                rapportini = calcolaRapportiniNonSaldati(rap, oggi);
            } catch (e) {
                console.log('Rapportini non letti (manca supabase/rapportini-pagamento.sql?):', e instanceof Error ? e.message : e);
            }
            return risposta({ ok: true, ...comuni('NON_SALDATI'), report: calcolaNonSaldati(ordini, pezzi, oggi), rapportini });
        }

        if (dati.azione === 'settimana') {
            const giorno = soloData(dati.dal);
            if (!giorno) return risposta({ ok: false, errore: 'Data della settimana mancante' }, 400);
            const ordini = await dbTutto('macchine_ordini?select=' + CAMPI_ORDINE + ',documento,fatture');   // v9.6.1
            return risposta({ ok: true, ...comuni('SETTIMANA'), report: calcolaSettimana(ordini, giorno, await iniziali(), await detentori(), await buoniMacchine()) });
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
            return risposta({ ok: true, ...comuni('MESE'), report: calcolaMese(ordini, pezzi, anno, mese, await buoniMacchine()) });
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
