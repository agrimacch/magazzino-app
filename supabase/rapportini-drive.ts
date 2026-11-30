// ============================================================
// AGRIDESK - Edge Function "rapportini-drive" (v8.1.0)
// ------------------------------------------------------------
// Copia SEPARATA di "buoni-drive" (che non viene toccata): fa da ponte
// tra l'app e lo script Google dei RAPPORTINI DI INTERVENTO:
// 1. controlla che chi chiede abbia fatto il login e possa usare
//    il magazzino dei furgoni (funzione mezzi_puo_usare(): admin, operatori e tecnici - v8.5.0)
// 2. manda allo script Google il PDF del rapportino (o la richiesta di
//    prova / cestino) aggiungendo la chiave segreta
//    (la chiave resta qui su Supabase, non e' mai nell'app)
// 3. restituisce all'app il link del file su Drive
//
// Secrets da impostare su Supabase (Edge Functions > Secrets):
//   RAPPORTINI_SCRIPT_URL = indirizzo dello script Google dei rapportini (finisce con /exec)
//   RAPPORTINI_SCRIPT_KEY = la stessa CHIAVE_SEGRETA scritta nello script
//
// Impostazione da fare nella funzione: "Verify JWT" SPENTO
// (il controllo dell'utente lo fa la funzione stessa, sotto).
// ============================================================

const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function risposta(dati: unknown, stato = 200): Response {
    return new Response(JSON.stringify(dati), {
        status: stato,
        headers: { ...CORS, 'Content-Type': 'application/json' },
    });
}

// ------------------------------------------------------------
// v8.6.0: copia per il SERVER AZIENDALE. Dopo il salvataggio su Drive il PDF va anche nella coda
// (tabella server_coda + cartella privata archivio-coda): il servizio "ponte" sul server lo scarica
// e lo salva in C:\AGRIDESK con le stesse cartelle di Drive. Se la coda non funziona, Drive va lo stesso.
// ------------------------------------------------------------
async function serverCoda(percorso: string, metodo = 'GET', corpo?: unknown): Promise<any> {
    const k = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const res = await fetch((Deno.env.get('SUPABASE_URL') || '') + '/rest/v1/' + percorso, {
        method: metodo,
        headers: { apikey: k, Authorization: 'Bearer ' + k, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const testo = await res.text();
    if (!res.ok) throw new Error('server_coda ' + res.status + ': ' + testo.slice(0, 150));
    return testo ? JSON.parse(testo) : null;
}

async function percorsoSulServer(driveFileId: string): Promise<string | null> {
    const r = await serverCoda('server_coda?select=percorso&azione=eq.SALVA&drive_file_id=eq.' + encodeURIComponent(driveFileId) + '&order=id.desc&limit=1');
    return r && r[0] ? r[0].percorso : null;
}

async function accodaServer(tipo: string, cartella: string, corpo: Record<string, unknown>, dati: Record<string, unknown>): Promise<string | null> {
    try {
        const k = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
        if (!k) return 'chiave di servizio mancante';
        const righe: Record<string, unknown>[] = [];
        if (corpo.azione === 'salva' && corpo.pdf && corpo.nome && corpo.anno) {
            const percorso = cartella + '/' + cartella + ' ' + String(corpo.anno) + '/' + String(corpo.nome);
            const bin = Uint8Array.from(atob(String(corpo.pdf)), c => c.charCodeAt(0));
            const sp = crypto.randomUUID() + '.pdf';
            const up = await fetch((Deno.env.get('SUPABASE_URL') || '') + '/storage/v1/object/archivio-coda/' + sp, {
                method: 'POST',
                headers: { apikey: k, Authorization: 'Bearer ' + k, 'Content-Type': 'application/pdf' },
                body: bin,
            });
            if (!up.ok) return 'archivio-coda ' + up.status + ': ' + (await up.text()).slice(0, 150);
            righe.push({ tipo, azione: 'SALVA', percorso, storage_path: sp, drive_file_id: dati.fileId || null, bytes: bin.length });
            // stesso documento salvato prima con un altro nome (es. cliente cambiato): il vecchio va nel cestino del server
            if (corpo.fileId) {
                const vecchio = await percorsoSulServer(String(corpo.fileId));
                if (vecchio && vecchio !== percorso) righe.push({ tipo, azione: 'CESTINA', percorso: vecchio });
            }
        } else if (corpo.azione === 'cestina' && corpo.fileId) {
            const vecchio = await percorsoSulServer(String(corpo.fileId));
            if (vecchio) righe.push({ tipo, azione: 'CESTINA', percorso: vecchio });
        }
        if (righe.length) await serverCoda('server_coda', 'POST', righe);
        return null;
    } catch (e) {
        return e instanceof Error ? e.message : String(e);
    }
}

Deno.serve(async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
    if (req.method !== 'POST') return risposta({ ok: false, errore: 'Metodo non consentito' }, 405);

    // 1. Utente collegato e autorizzato?
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const auth = req.headers.get('Authorization') || '';
    const apikey = req.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY') || '';
    if (!supabaseUrl || !auth || !apikey) {
        return risposta({ ok: false, errore: 'Richiesta non autorizzata' }, 401);
    }
    const utenteRes = await fetch(supabaseUrl + '/auth/v1/user', {
        headers: { Authorization: auth, apikey: apikey },
    });
    if (!utenteRes.ok) return risposta({ ok: false, errore: 'Utente non collegato' }, 401);

    // v8.5.0: i rapportini li salvano anche operatori e tecnici (mezzi_puo_usare, script mezzi-ruoli.sql).
    // Se lo script non e' ancora stato eseguito la funzione non c'e': resta il controllo di prima (mezzi_puo_gestire).
    const chiedi = async (funzione: string) => {
        const res = await fetch(supabaseUrl + '/rest/v1/rpc/' + funzione, {
            method: 'POST',
            headers: { Authorization: auth, apikey: apikey, 'Content-Type': 'application/json' },
            body: '{}',
        });
        return res.ok ? await res.json() : null;
    };
    let permesso = await chiedi('mezzi_puo_usare');
    if (permesso === null) permesso = await chiedi('mezzi_puo_gestire');
    if (permesso !== true) return risposta({ ok: false, errore: 'Non hai i permessi per i rapportini' }, 403);

    // 2. Configurazione
    const scriptUrl = Deno.env.get('RAPPORTINI_SCRIPT_URL');
    const scriptKey = Deno.env.get('RAPPORTINI_SCRIPT_KEY');
    if (!scriptUrl || !scriptKey) {
        return risposta({ ok: false, errore: 'Mancano i secrets RAPPORTINI_SCRIPT_URL e/o RAPPORTINI_SCRIPT_KEY su Supabase' }, 500);
    }

    let corpo: Record<string, unknown> = {};
    try {
        corpo = await req.json();
    } catch (_) {
        return risposta({ ok: false, errore: 'Richiesta non leggibile' }, 400);
    }
    const azione = String(corpo.azione || '');
    if (['salva', 'prova', 'cestina'].indexOf(azione) === -1) {
        return risposta({ ok: false, errore: 'Azione non valida' }, 400);
    }

    // 3. Inoltro allo script Google
    let testo = '';
    try {
        const res = await fetch(scriptUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({ ...corpo, key: scriptKey }),
            redirect: 'follow',
        });
        testo = await res.text();
        if (!res.ok) {
            return risposta({ ok: false, errore: 'Lo script Google ha risposto con errore ' + res.status }, 502);
        }
    } catch (err) {
        return risposta({ ok: false, errore: 'Script Google non raggiungibile: ' + String(err) }, 502);
    }

    let dati: { ok?: boolean; errore?: string } = {};
    try {
        dati = JSON.parse(testo);
    } catch (_) {
        return risposta({
            ok: false,
            errore: 'Lo script Google non ha risposto correttamente (controlla che sia pubblicato come App web, Esegui come: Me, accesso "Chiunque")',
        }, 502);
    }
    // v8.6.0: copia anche sul server aziendale (non blocca Drive se non riesce)
    if (dati.ok) {
        const errServer = await accodaServer('RAPPORTINO', 'RAPPORTINI INTERVENTO', corpo, dati as Record<string, unknown>);
        if (errServer) (dati as Record<string, unknown>).server_errore = errServer;
    }
    return risposta(dati, dati.ok ? 200 : 500);
});
