// ============================================================
// AGRIDESK - Edge Function "leggi-bolla" (v9.6.0)
// ------------------------------------------------------------
// Legge la foto o il PDF di una bolla (DDT) con Claude Sonnet e restituisce i dati in JSON:
//   { fornitore, numero, data (AAAA-MM-GG), riferimenti: [..], righe: [{ codice, descrizione, quantita, riferimento, matricole: [..] }] }
// AGRIDESK poi propone l'ordine al fornitore e le spunte: decide SEMPRE chi registra la bolla.
//
// Chiamata dall'app (utente collegato): supabaseClient.functions.invoke('leggi-bolla', { body: { file, media_type, marchi } })
//   file       = contenuto in base64 (senza "data:...;base64,")
//   media_type = image/jpeg | image/png | image/webp | application/pdf
//   marchi     = elenco dei marchi del listino (aiuta a scrivere il fornitore come in AGRIDESK)
//
// Impostazione su Supabase:
//   Edge Functions > Deploy a new function > nome: leggi-bolla > incolla questo file > Deploy
//   "Verify JWT with legacy secret" SPENTO: il controllo che chi chiama sia collegato ad AGRIDESK lo fa la funzione
//   (chiede a Supabase chi e' l'utente del token: funziona sia con le chiavi vecchie sia con quelle nuove)
//   Secrets: ANTHROPIC_API_KEY = la chiave API di Anthropic (console.anthropic.com > API Keys)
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

const ISTRUZIONI = `Sei l'assistente di un negozio di macchine agricole e da giardino (Agrimacch, Italia).
Ti do un DOCUMENTO DI TRASPORTO (DDT, "bolla") di un fornitore. Leggilo e rispondi SOLO con un oggetto JSON, senza altro testo, con questa forma:
{
  "fornitore": "nome del fornitore o del marchio principale",
  "numero": "numero del DDT esattamente come scritto",
  "data": "data del DDT nel formato AAAA-MM-GG",
  "riferimenti": ["riferimenti a ordini scritti sul documento, es. numeri d'ordine, 'rif coupon n 45012963705'"],
  "righe": [
    { "codice": "codice articolo del fornitore", "descrizione": "descrizione della riga", "quantita": 1,
      "riferimento": "riferimento d'ordine scritto vicino a questa riga, se c'e'", "matricole": ["numeri di serie/matricole della riga, se ci sono"],
      "dotazione": ["accessori/componenti del kit che accompagnano la macchina, se ci sono"] }
  ]
}
Regole:
- Metti SOLO le righe di merce (macchine, batterie, caricabatterie, accessori): niente spese di trasporto, imballi, contributi, totali.
- "quantita" e' un numero intero.
- Se un dato non c'e' o non si legge, usa "" (o [] per gli elenchi). Non inventare niente.
- Il numero del DDT e la data sono di solito in alto (es. "DOCUMENTO DI TRASPORTO N.", "DDT N.", "Numero", "Data").
- KIT / SET: se una riga e' seguita da "Composto da" (o da righe che nella colonna "Ref. Pos." rimandano a quella riga, es. 901, 902... con Ref. 900),
  riporta SOLO la riga principale (es. 900 "MS 251 Motosega") con la sua quantita'. Le righe dei componenti NON vanno riportate,
  ma i loro numeri di serie ("Serial-Nr", "Matricola", "S/N") vanno messi in "matricole" della riga principale.
- I numeri di serie scritti sotto una riga ("Serial-Nr", "S/N", "Matricola") vanno in "matricole" di quella riga.
- DOTAZIONE: nei kit metti in "dotazione" della riga principale la descrizione dei componenti che ACCOMPAGNANO la macchina
  (es. guida/barra, catena, protezione/copribarra, batteria, caricabatteria), con le misure come sono scritte
  (es. "Guida L04 45cm/18\" 1,3mm/0.050\" .325\"", "23 RM Pro Rapid Micro Catena", "Protezione Lama 40/45cm").
  NON mettere il componente che e' la macchina stessa (es. "Motosega MS 251 .325\""), ne' codici e codici a barre.`;

Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
    if (req.method !== 'POST') return risposta({ errore: 'Solo POST' }, 405);

    // Solo utenti collegati ad AGRIDESK (niente spese da chi non e' autorizzato)
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const url = Deno.env.get('SUPABASE_URL') || '';
    const anon = Deno.env.get('SUPABASE_ANON_KEY') || '';
    if (!token || !url) return risposta({ errore: 'Accesso non autorizzato' }, 401);
    try {
        const u = await fetch(url + '/auth/v1/user', { headers: { Authorization: 'Bearer ' + token, apikey: anon || token } });
        const utente = u.ok ? await u.json() : null;
        if (!utente || !utente.id || !utente.email) return risposta({ errore: 'Accesso non autorizzato: rifai il login in AGRIDESK' }, 401);
    } catch {
        return risposta({ errore: 'Controllo accesso non riuscito' }, 401);
    }
    const chiave = Deno.env.get('ANTHROPIC_API_KEY');
    if (!chiave) return risposta({ errore: 'Manca il secret ANTHROPIC_API_KEY nelle Edge Functions di Supabase' }, 500);

    let corpo: { file?: string; media_type?: string; marchi?: string[] };
    try { corpo = await req.json(); } catch { return risposta({ errore: 'Richiesta non valida' }, 400); }
    const file = String(corpo.file || '');
    const tipo = String(corpo.media_type || '');
    if (!file) return risposta({ errore: 'Manca il file della bolla' }, 400);
    const ePdf = /pdf/i.test(tipo);
    if (!ePdf && !/^image\/(jpeg|png|webp|gif)$/i.test(tipo)) return risposta({ errore: 'Formato non supportato: usa una foto (JPG/PNG) o un PDF' }, 400);

    const marchi = Array.isArray(corpo.marchi) ? corpo.marchi.slice(0, 200).join(', ') : '';
    const blocco = ePdf
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: file } }
        : { type: 'image', source: { type: 'base64', media_type: tipo, data: file } };

    let r: Response;
    try {
        r = await fetch('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: { 'x-api-key': chiave, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
            body: JSON.stringify({
                model: MODELLO,
                max_tokens: 4000,
                system: ISTRUZIONI + (marchi ? '\nMarchi che il negozio tratta (se il fornitore e\' uno di questi o li distribuisce, scrivi il marchio): ' + marchi : ''),
                messages: [{ role: 'user', content: [blocco, { type: 'text', text: 'Leggi questa bolla e rispondi solo con il JSON.' }] }],
            }),
        });
    } catch (e) {
        return risposta({ errore: 'Non riesco a contattare Claude: ' + (e as Error).message }, 502);
    }
    const dati = await r.json().catch(() => null);
    if (!r.ok || !dati) {
        const msg = dati && dati.error ? dati.error.message : ('errore ' + r.status);
        return risposta({ errore: 'Claude non ha risposto: ' + msg }, 502);
    }
    const testo = (dati.content || []).filter((c: { type: string }) => c.type === 'text').map((c: { text: string }) => c.text).join('\n');
    const inizio = testo.indexOf('{');
    const fine = testo.lastIndexOf('}');
    if (inizio === -1 || fine <= inizio) return risposta({ errore: 'Claude non ha restituito dati leggibili', testo }, 502);
    let letto: Record<string, unknown>;
    try { letto = JSON.parse(testo.slice(inizio, fine + 1)); } catch { return risposta({ errore: 'Risposta di Claude non leggibile', testo }, 502); }
    return risposta({ ok: true, bolla: letto, uso: dati.usage || null });
});
