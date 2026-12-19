# &#128230; AGRIDESK (ex AGRIMAG) - Manuale d'uso e di manutenzione

**Versione app:** 9.7.8 (dicembre 2026; grafica nuova: vedi capitolo 4)
**Ultimo aggiornamento manuale:** 19 dicembre 2026
**Indirizzo:** magazzino.agrimacch.it
**Tecnologie:** HTML + CSS + JavaScript (senza framework), Supabase (database e login), Vercel (pubblicazione), GitHub (codice)

> **Nota sui numeri di versione.** Il numero vero dell'app &egrave; quello della nuvoletta in basso a destra e di `VERSION.md` (oggi 9.7.8). In alcuni capitoli di questo manuale le funzioni nuove hanno un numero "di lavoro" (v8.8.0 ... v8.14.2) scritto mentre si sviluppavano: indica l'ordine in cui sono arrivate, non la versione pubblicata. D'ora in poi le novit&agrave; sono indicate con la **data**.

---

## INDICE

1. Cos'&egrave; AGRIMAG
2. Struttura dell'app
3. Accesso e utenti
4. Dashboard
5. Magazzino &rarr; Inventario Consumabili
6. Magazzino &rarr; Inventario Ricambi Stock
7. Magazzino &rarr; Scanner (solo mobile)
7bis. Magazzino &rarr; Magazzino esterno mezzi (ricambi nei furgoni, rapportini)
8. Vendite
8bis. Assistenza (ex Tecnici) &rarr; Interventi Esterni, Richieste e Organizzazione interventi robot
8ter. Dati aziendali (solo admin)
9. Gestione Utenti (solo admin)
10. Funzioni automatiche dell'app
11. Manutenzione: file e comandi da terminale
12. Supabase: chiavi e sicurezza
13. Regole per chi modifica il codice
14. Problemi comuni e soluzioni
15. Storico modifiche principali
16. Capitoli aggiunti dopo lo storico (in fondo al manuale): Cartellini negozio, Contanti / Incasso macchine, Ordini Fornitore con pi&ugrave; marchi, pagamenti e fatture degli ordini, Conto esposizione (documenti, scadenze, listino e pagina dei collaboratori), Anagrafiche clienti da EASY, velocit&agrave; di caricamento

---

## 1. COS'&Egrave; AGRIMAG

AGRIMAG &egrave; una web app per gestire il magazzino: articoli consumabili e ricambi a stock, con carichi, scarichi, storico movimenti, report e scansione dei codici a barre da smartphone. Funziona da PC, tablet e smartphone.

**Architettura:**

```
Browser (PC / smartphone)
        |
   Sito su VERCEL  <---- codice caricato da GitHub
        |
   Database e login su SUPABASE
```

- **Vercel** pubblica il sito. Ad ogni caricamento su GitHub il sito si aggiorna da solo in 1-2 minuti.
- **GitHub** conserva il codice.
- **Supabase** conserva dati (articoli, ricambi, movimenti, utenti) e gestisce il login.

---

## 2. STRUTTURA DELL'APP

```
Login
  |
Dashboard
  |
  |-- Magazzino
  |     |-- Inventario Consumabili
  |     |-- Inventario Macchine     (inventario, situazione, quaderno, conto esposizione, carichi, set, report, valore)
  |     |-- Inventario Ricambi Stock
  |     |-- Magazzino esterno mezzi (ricambi nei furgoni, rapportini)
  |     |-- Scanner                 (solo smartphone/tablet)
  |
  |-- Listini Vendite
  |     |-- Listino Agrimacch
  |     |-- Cataloghi Fornitori     (PDF su Google Drive)
  |     |-- Listini Fornitori       (prezzi per fornitore e listino, con scadenze)
  |     |-- Cartellini negozio
  |
  |-- Ordini
  |     |-- Buoni                   (regalo e spesa)
  |     |-- Ordini Clienti
  |     |-- Ordini Fornitore        (ex Ordini Macchine)
  |     |-- Incasso macchine        (contanti degli ordini)
  |
  |-- Assistenza (ex Tecnici)
  |     |-- Interventi Esterni      (planning settimanale dei tecnici)
  |     |-- Rapportini
  |     |-- Ricambi nei furgoni
  |     |-- Richieste interventi robot
  |     |-- Organizzazione interventi robot (solo admin, pulsante mappamondo in alto)
  |
  |-- Dati aziendali                (solo admin)
  |-- Gestione Utenti               (solo admin)

Pagina a parte: collaboratore.html (pagina dei collaboratori del conto esposizione)
```

Le card che un utente non pu&ograve; usare non compaiono (es. il tecnico vede solo Assistenza e le parti a lui aperte).

In ogni sezione c'&egrave; la barra con il pulsante per tornare indietro (es. "Torna a Magazzino", "&#127968; Dashboard") e il titolo della sezione.

---

## 3. ACCESSO E UTENTI

### 3.1 Login
1. Apri l'indirizzo dell'app.
2. Inserisci email e password.
3. Premi **Accedi**.

### 3.2 "Resta connesso" / "Ricorda email"
- L'app **non salva pi&ugrave; la password**. Ricorda solo l'email.
- La sessione di login &egrave; gestita da Supabase e resta attiva finch&eacute; non fai **Esci**.
- Se vuoi che il browser proponga la password, usa il gestore password del dispositivo (iPhone: Portachiavi).

- **Sessione che non cade** (v7.4.1): all'apertura e quando si torna sull'app (telefono sbloccato, PC risvegliato) se la rete non &egrave; ancora pronta l'app riprova per qualche secondo prima di mandare al login (`authRecuperaSessione()` in app.js). Al login si va solo se la sessione non c'&egrave; pi&ugrave; davvero; se la chiude Supabase compare &quot;La sessione &egrave; scaduta&quot;. Tornando sulla scheda l'app non ricarica pi&ugrave; tutto. Le finestre di navigazione **privata** cancellano la sessione quando si chiudono: l&igrave; bisogna rientrare ogni volta.

### 3.2bis Colori per daltonici (v7.4.1)
Voce **Colori per daltonici** nel **menu utente** in alto a destra (con la grafica nuova; prima era l'occhio accanto al ruolo). Per chi confonde rosso e verde: il verde con un significato (disponibile, in casa, valido, ok) diventa **blu**, il rosso (scaduto, da ordinare, errore) **arancio scuro**, l'arancione (in scadenza, attenzione) **giallo**; in pi&ugrave; alcuni simboli (&#10004; &#9203; &#9888;&#65039;) accanto ai colori. Il verde dell'app (pulsanti, intestazioni) resta. Cambiano anche le parole delle legende e delle guide. Si ricorda per ogni utente (profilo Supabase `user_metadata.daltonici`, vale su tutti i dispositivi); al logout si torna ai colori normali. File `daltonici.css` (caricato per ultimo) e funzioni `dalt*` in app.js; nelle legende le parole dei colori si scrivono `<span class="cw-n">verde</span><span class="cw-d">blu</span>`.

### 3.3 Ruoli
| Ruolo | Cosa pu&ograve; fare |
|-------|---------------------|
| **Admin** | Tutto: modificare ed eliminare articoli/ricambi, import Excel, gestire utenti |
| **Operatore** | Consultare, caricare e scaricare, usare scanner e report. Non pu&ograve; modificare/eliminare n&eacute; gestire utenti |
| **Tecnico** | Vede **solo** Assistenza: Interventi Esterni in sola lettura (tutte le settimane, tutti i tecnici; pu&ograve; registrare l'esito delle telefonate TEL) e Richieste interventi robot (le modifica). Entra direttamente nel planning; niente pop-up novit&agrave; n&eacute; campanella. Bloccato anche nel database fuori da questa sezione |

La sezione **Vendite** &egrave; visibile ad admin e operatori. La sezione **Tecnici** ad admin, operatori e tecnici (admin e operatori possono modificare).

### 3.4 Password dimenticata
Chiedi a un admin di reimpostarla da Gestione Utenti oppure dal pannello Supabase (Authentication &rarr; Users).

### 3.4b Controllo anti-robot Cloudflare Turnstile (v8.4.0)
- Nel **login** e in **Gestione Utenti &gt; Aggiungi Nuovo Utente** c'&egrave; il riquadro di verifica di Cloudflare: prima di premere il pulsante deve comparire la spunta verde (di solito da sola, in un paio di secondi).
- Account Cloudflare **dell'azienda** (separato da quello di chi gestisce il sito agrimacch.it): Turnstile &gt; widget `AGRIDESK login`, hostname `magazzino.agrimacch.it` e `localhost`, modalit&agrave; Gestita.
- Chiave **pubblica** del sito in `app.js` (`TURNSTILE_SITEKEY`). Chiave **segreta** solo in Supabase: Authentication &gt; Bot and Abuse Protection &gt; CAPTCHA (Turnstile).
- Con il CAPTCHA attivo in Supabase, login e creazione utenti senza spunta vengono rifiutati. Se il riquadro non compare (rete, blocco pubblicit&agrave;): ricaricare la pagina. Emergenza: in Supabase si spegne l'interruttore del CAPTCHA e si entra come prima.
- Prove dal telefono sul server HTTPS locale (indirizzo IP del Mac) non passano la verifica: provare da `https://localhost` sul Mac o direttamente online.

### 3.5 Verifica in due passaggi per tutti (v7.9, operatori dalla v7.9.1, tecnici dalla v8.5.0)
- Dopo email e password, **admin, operatori e tecnici** scrivono anche il **codice di 6 cifre** dell'app **Authenticator** del telefono (Google Authenticator o Microsoft Authenticator). I ruoli obbligati sono in `MFA_RUOLI_OBBLIGATORI` (`app.js`). Al primo accesso chi non l'ha ancora attivata inquadra il QR.
- **Prima volta**: l'app mostra un **codice QR**; si inquadra con l'app Authenticator (tasto +) e si scrive il codice che compare per AGRIDESK. Finch&eacute; non &egrave; attivata non si entra (si pu&ograve; solo uscire). Ognuno la attiva sul **proprio** telefono.
- La sessione verificata resta valida come le altre (non chiede il codice a ogni apertura, solo a ogni nuovo accesso).
- Funziona con l'MFA di Supabase (TOTP, attivo di default: Authentication &rarr; Multi-Factor). Codice: `mfaPoiEntra`, `mfaControlla`, `mfaChiediCodice`, `mfaAttiva` in `app.js` (`MFA_RUOLI_OBBLIGATORI`), finestra `mfa-modal`.
- **Telefono perso o cambiato**: in Supabase &rarr; SQL Editor:
```
delete from auth.mfa_factors where user_id = (select id from auth.users where email = 'EMAIL DELL UTENTE');
```
  Al prossimo accesso l'app chiede di riattivarla con il QR (sul telefono nuovo). Consiglio: inquadrare il QR anche con un secondo telefono come riserva.
- Per ora il controllo &egrave; nell'app; il passo successivo (da fare dopo qualche giorno di prova) &egrave; far rifiutare anche al database le richieste di chi non ha scritto il codice.

### 3.6 Uscita automatica da PC (v7.9)
- Solo da **PC** (non telefoni, tablet o PC con schermo touch): dopo **60 minuti** senza usare mouse o tastiera l'app si scollega da sola; **2 minuti prima** compare in alto l'avviso con **Resta collegato**. Dopo l'uscita, nella pagina di accesso c'&egrave; il messaggio.
- L'ultima attivit&agrave; vale per tutte le schede dello stesso browser. Tornando sul PC dopo ore (risveglio) esce subito.
- Si cambia in `app.js`: `INATTIVITA_MINUTI`, `INATTIVITA_AVVISO_MINUTI` (funzioni `inatt*`).

### 3.7 Sicurezza del sito e password (v7.9)
- **`vercel.json`** (nella cartella dell'app, letto da Vercel): intestazioni di sicurezza su tutte le pagine (HTTPS obbligatorio, niente app dentro siti altrui, fotocamera solo per l'app, niente microfono). Non blocca librerie n&eacute; servizi esterni.
- **Password** (Supabase &rarr; Authentication &rarr; Sign In / Providers &rarr; Email, sezione password): lunghezza minima consigliata 10 e lettere + numeri. Il controllo delle **password finite in rete** (Leaked password protection) c'&egrave; solo nel piano **Pro** di Supabase.
- Le chiavi vecchie (legacy) di Supabase sono disattivate.

### 3.8 Backup giornaliero su Google Drive (v7.9)
Ogni notte dopo le 2 tutte le tabelle del database vanno su Drive in `BACKUP AGRIDESK / AAAA-MM-GG` (un file .json per tabella + LEGGIMI.txt con le righe). Restano 14 giorni, i pi&ugrave; vecchi vanno nel cestino. Le tabelle nuove entrano da sole. Non copia utenti/password e Storage. Funzione Supabase `backup-dati` (`supabase/backup-dati.ts`, secret `BACKUP_SCRIPT_KEY`, Verify JWT spento) + script Google `google/backup-drive.gs`. Configurazione e recupero: `GUIDA_BACKUP_DRIVE.md`. La cartella &egrave; privata: non condividerla.

---

## 4. DASHBOARD

Dopo il login compare la Dashboard con le card:

- &#127981; **Magazzino** - Consumabili, Inventario Macchine, Ricambi Stock, Magazzino esterno mezzi, Scanner
- &#128176; **Listini Vendite** - Listino Agrimacch, Cataloghi Fornitori, Listini Fornitori, Cartellini negozio
- &#128722; **Ordini** - Buoni, Ordini Clienti, Ordini Fornitore, Incasso macchine
- &#128736;&#65039; **Assistenza** (ex Tecnici) - Interventi Esterni, Rapportini, Ricambi nei furgoni, Richieste interventi robot (il tecnico vede solo questa)
- &#127970; **Dati aziendali** - solo admin
- &#128101; **Gestione Utenti** - solo admin

Sopra le card possono comparire gli avvisi (es. **Listini fornitori da aggiornare**, rosso se scaduti: toccandolo si apre Listini Fornitori). Il numerino rosso su una card indica cose da guardare (es. richieste di assistenza), il pallino rosso un listino in scadenza.

### 4.1 Grafica nuova (dicembre 2026)

**Menu laterale** (file `menu.css`, `menu.js`, logo `logo-bianco.png`)
- **PC (da 1024 pixel):** menu verde scuro fisso a sinistra con il logo bianco: Dashboard, Magazzino, Listini Vendite, Ordini, Assistenza e, sotto *Amministrazione*, Dati aziendali e Gestione Utenti. &Egrave; evidenziata la voce della sezione aperta e il suo nome compare in alto a sinistra.
- Ogni voce si vede **solo se l'utente vede la card corrispondente** in Dashboard (stessi permessi di `app.js`) e usa le stesse funzioni delle card (`openSection`, `backToDashboard`). Il numerino rosso di Assistenza e il pallino dei listini scaduti compaiono anche nel menu.
- **Menu ridotto a icone:** pulsante in cima al menu (o voce *Menu laterale ridotto* nel menu utente). Si ricorda **per utente** (profilo Supabase `user_metadata.menuRidotto`, vale su tutti i dispositivi), come i colori per daltonici.
- **Listini su schermi piccoli:** aprendo Listino Agrimacch o Listini Fornitori su uno schermo sotto i 1300 pixel il menu si riduce **da solo** (la tabella sta nello schermo) e si riapre uscendo; la scelta salvata non cambia.
- **Tablet e telefono:** il menu si apre dal pulsante con le tre righe in alto a sinistra e si chiude toccando fuori o la X.

**Intestazione** (sempre visibile in alto): titolo della sezione (PC) o logo bianco su verde scuro (telefono), &#128276; campanella delle notifiche, &#127758; Organizzazione interventi robot (solo admin) e il **menu utente**.

**Menu utente** (iniziali + nome in alto a destra): nome, e-mail e ruolo (ADMIN / OPERATORE / TECNICO); **Vista della Dashboard: Classica / Scrivania**; **Menu laterale ridotto** (solo PC); **Colori per daltonici**; **Esci**; versione dell'app. Ruolo, colori per daltonici ed Esci sono gli stessi elementi di prima (`#user-role`, `#daltonici-btn`, `#logout-btn`), solo spostati nella tendina.

**Dashboard: due viste** (scelta nel menu utente, ricordata per utente in `user_metadata.vistaDashboard`)
- **Classica:** saluto con la data, avviso dei listini fornitori (barra sottile), etichetta *Sezioni* e le card.
- **Scrivania** (file `scrivania.css`, `scrivania.js`): **Da fare** + **Sezioni** (alti uguali) + **Azioni rapide**. *Da fare* non calcola dati nuovi, raccoglie gli avvisi che l'app mostra gi&agrave;: listini fornitori scaduti o in scadenza (*Aggiorna*), richieste di intervento robot scadute o in scadenza oggi (*Apri*, lo stesso numerino di Assistenza), modifiche al listino non ancora viste (*Vedi*, apre la campanella). Se non c'&egrave; niente: &quot;Niente da fare: tutto in ordine&quot;. *Azioni rapide*: Nuovo ordine cliente, Carico macchine, Rapportini, Nuovo buono, Listino Agrimacch, Planning interventi; ognuna si vede solo a chi ha accesso a quella sezione.
- **Saluto:** Buongiorno / Buon pomeriggio / Buonasera con la data. Con il nome scritto in Gestione Utenti (colonna `user_roles.nome`, letta al login) diventa &quot;Buongiorno, Mario&quot;; il nome intero compare nel menu utente.

**Card** (file `dashboard.css`; la forma in `layout-compatto.css`): da PC rettangoli con l'icona a linea in un quadratino verde chiaro (grigio per Dati aziendali e Gestione Utenti), titolo, descrizione e freccina; da telefono icone in un cerchio con il nome centrato sotto, senza riquadro bianco.

**Icone a linea al posto delle emoji** nelle card, nei titoli delle sezioni, nelle schede, nei pulsanti &quot;Torna a...&quot; e principali e nei titoli delle finestre (circa 210, classe `agd-i`; l'emoji originale &egrave; scritta in `data-emoji`). In tutto il resto ci pensa `icone.js`: **ogni emoji conosciuta in qualunque testo dell'app** (titoli, pulsanti, etichette, badge, messaggi, guide, anche in mezzo alle frasi e anche nei contenuti disegnati dal JavaScript mentre si lavora) diventa l'icona a linea, senza modificare i file con la logica. Nei suggerimenti dei campi (es. &quot;Cerca articolo...&quot;) l'emoji viene tolta. **Restano** apposta: l'euro e le frecce nel testo (non sono emoji), le emoji non in tabella, i pallini colorati dei tipi di intervento (il colore &egrave; l'informazione), i menu a tendina e i campi da compilare (non possono contenere icone), la mappa; buoni, cartellini e fogli da stampare non vengono toccati. Per aggiungere un'emoji: tabella `E` (codice &rarr; nome icona) e, se serve, il disegno in `P`, dentro `icone.js`. Campanella e mappamondo in alto sono icone a linea; il ruolo non ha pi&ugrave; l'emoji.

**Telefono** (fino a 768 pixel): intestazione verde scuro con il logo bianco, barra in basso **Home, Magazzino, Scanner, Ordini, Menu** (secondo i permessi: chi non vede Ordini, es. i tecnici, vede Assistenza). Le barre attaccate al fondo (rapportino in corso, inventario furgoni) e i messaggi a comparsa salgono sopra la barra; la versione dell'app sta nel menu utente.

**Tema** (file `tema.css`): carattere **Manrope** (buoni e cartellini restano in Roboto Mono perch&eacute; si stampano), verde Agrimacch pi&ugrave; scuro (`--primary: #4D6A3B`), sfondo grigio caldo, pulsanti, campi, schede e finestre con bordi sottili. **Tabelle:** da PC stanno nella larghezza dello schermo (i testi lunghi vanno a capo, prezzi e pulsanti no), testi tutti allineati a sinistra (esclusi il planning interventi e quello dei furgoni), pulsanti delle righe piccoli e affiancati. Nel Listino Agrimacch la disponibilit&agrave; (&#127968; N / set) sta sempre sotto il modello.

**Ordini Clienti:** dentro un ordine (nuovo o in modifica) il pulsante indietro diventa **Torna a Ordini Clienti** e riporta all'elenco; dall'elenco resta &quot;Torna a Ordini&quot;.

**Barre ferme in alto** (`layout-compatto.css` / `.js`): intestazione e barra &quot;Torna a...&quot; restano visibili mentre si scorre; le barre interne che si fermano in alto (planning) usano `top: var(--agd-barre-h)`.

**Come tornare alla grafica di prima:** con git (capitolo 11.6) si torna al punto `prima-della-grafica-nuova`. Per togliere solo un pezzo: in `index.html` togliere il `<link>` del relativo file CSS (e lo `<script>` del JS): `tema.css` (colori e carattere), `menu.css`/`menu.js` (+ il blocco `<aside id="agd-menu">`), `dashboard.css` (icone e card), `scrivania.css`/`scrivania.js`.

Le card (anche dentro i menu) sono sempre in **ordine alfabetico** (`ordinaCardAlfabetico()` in `app.js`). Cliccando su una card si entra nella sezione. Se cambi finestra del browser o torni all'app, **l'app ricorda in quale sezione e scheda eri** (fino a refresh manuale o logout).

---

## 5. INVENTARIO CONSUMABILI

Percorso: Dashboard &rarr; Magazzino &rarr; Inventario Consumabili.

Schede disponibili: **Inventario**, **Nuovo Articolo**, **Movimenti**, **Report**.

### 5.1 Inventario
- Elenco articoli raggruppati per fornitore/marca, con quantit&agrave; e stato scorte.
- Ricerca per nome, codice o barcode; filtro per marca; ordinamento.
- Pulsanti per riga: &#10133; carico, &#10134; scarico, &#9997; modifica (admin), &#128465; elimina (admin).
- Gli articoli sotto la soglia minima sono evidenziati.

### 5.2 Nuovo articolo
Compila codice, nome, barcode (facoltativo), marca/fornitore, quantit&agrave; iniziale, soglia minima, note e i campi prezzo/IVA previsti dal modulo. Se la quantit&agrave; iniziale &egrave; maggiore di zero viene registrato in automatico un movimento di carico.

### 5.3 Carico e scarico
Premi &#10133; o &#10134; sulla riga, indica la quantit&agrave; e (facoltativo) una nota. Lo scarico non pu&ograve; superare la quantit&agrave; disponibile.

### 5.4 Movimenti
Storico di tutti i carichi/scarichi con data, utente, articolo, quantit&agrave; e note. Filtri per tipo e per periodo. Su smartphone l'utente &egrave; mostrato con le **iniziali**.

### 5.5 Report
Report generale, per fornitore o per singolo articolo, nel periodo scelto. Il tasto **Stampa** crea il PDF nello stile dei report (vedi sezione 10).

---

## 6. INVENTARIO RICAMBI STOCK

Percorso: Dashboard &rarr; Magazzino &rarr; Inventario Ricambi Stock.

Schede: **Inventario**, **Nuovo Ricambio**, **Import Excel**, **Movimenti**, **Report**.

### 6.1 Inventario ricambi
- Ricambi con quantit&agrave; maggiore di zero, raggruppabili per fornitore.
- I ricambi a quantit&agrave; zero finiscono nella sezione **Ricambi Esauriti** (a fondo pagina, da aprire cliccando). Da l&igrave; si possono **ricaricare** per riportarli in inventario.
- Ricerca per nome, codice, barcode, fornitore, note.

### 6.2 Nuovo ricambio
Campi: codice articolo, nome, barcode, fornitore, quantit&agrave;, note. Il codice articolo deve essere unico.

### 6.3 Import da Excel (solo admin)
- Formato **.xlsx**, prima riga = intestazioni (viene saltata).
- **Massimo 100 righe** per file.
- Colonne, in ordine:

| Colonna | Contenuto | Obbligatorio |
|---------|-----------|--------------|
| A | Codice articolo | S&igrave; |
| B | Nome | S&igrave; |
| C | Barcode | No |
| D | Quantit&agrave; da caricare (maggiore di 0) | S&igrave; |
| E | Fornitore | S&igrave; |
| F | Note | No |

- Se il codice **esiste gi&agrave;** (anche a quantit&agrave; zero) la quantit&agrave; viene **sommata** e registrato un carico; se non esiste viene **creato**.
- A fine import compare un riepilogo con ricambi inseriti, aggiornati ed eventuali errori riga per riga.

### 6.4 Movimenti e report ricambi
Come per i consumabili: storico con filtri e report generale / per fornitore / per ricambio. Se non ci sono movimenti nel periodo il report lo segnala chiaramente; in caso di errore compare un messaggio con il dettaglio.

---

## 7. SCANNER (SOLO MOBILE)

Percorso: Dashboard &rarr; Magazzino &rarr; Scanner. La card &egrave; nascosta su PC.

1. Consenti l'uso della fotocamera quando richiesto.
2. Inquadra il codice a barre.
3. Lo scanner cerca **sia tra gli Articoli consumabili sia tra i Ricambi**.
4. Dal risultato puoi fare subito carico o scarico.

Uscendo dalla sezione Scanner la fotocamera si spegne automaticamente.
Su iPhone serve connessione sicura (HTTPS): il sito su Vercel &egrave; gi&agrave; HTTPS.

---

## 7bis. MAGAZZINO ESTERNO MEZZI (v8.1.0; dalla v8.5.0 admin, operatori e tecnici)

Percorso: Dashboard &rarr; Magazzino &rarr; **Magazzino esterno mezzi** (scorciatoia anche in Assistenza: card **Ricambi nei furgoni**). File `mezzi-functions.js`, `mezzi.css`; tabelle `mezzi_*` (script `supabase/mezzi-setup.sql`). Pulsante **i** = guida rapida.

- **Furgoni**: CITROEN e FORD (tabella `mezzi_furgoni`), inventari separati. Non sono assegnati ai tecnici: in **Cerca** si sceglie in alto il furgone in cui si &egrave; e l'app lo ricorda su quel dispositivo (`localStorage mzFurgone`).
- **Catalogo unico** (`mezzi_ricambi`): marca, modelli compatibili separati da virgola (*TUTTI HONDA* / *TUTTE* = tutti i modelli della marca), codice, EAN, codice EASY, codice gestionale, codice precedente, codice a barre, descrizione, prezzo IVA esclusa e **IVA compresa** (quello che vedono i tecnici), note. Niente doppioni: codice (e codice a barre) unici.
- **Giacenze** (`mezzi_giacenze`): quantit&agrave; e **soglia di avviso** per ricambio e furgone. Ogni variazione passa dalla funzione `mezzi_muovi()` che scrive anche il movimento (`mezzi_movimenti`: CARICO, USO, RESO, RETTIFICA, IMPORT) e non permette quantit&agrave; sotto zero.
- **Cerca**: si scrive il modello (es. HRM1500, WR155E) e compaiono i ricambi compatibili, prima quelli presenti nel furgone scelto, con quantit&agrave; nei due furgoni e prezzo IVA compresa. Si possono scrivere pi&ugrave; parole (es. *hrm1500 lame*), il codice, la descrizione o leggere il codice a barre (con Invio un codice esatto va direttamente nel rapportino).
- **Dati del cliente dalla richiesta di intervento**: in cima al rapportino si sceglie la richiesta (Assistenza &rarr; Richieste interventi robot, ultimi 6 mesi; senza scrivere niente compaiono prima quelle del **tecnico** del rapportino nel planning, oggi e ultimi 14 giorni; il tecnico &egrave; quello scelto oppure chi usa l'app, riconosciuto dall'email scritta nella tabella `tecnici`, che viene anche proposto; se non ne ha, quelle con intervento oggi di tutti, poi le ultime aperte). Si compilano cliente, telefono, indirizzo + paese; dal planning (interventi con `richiesta_id`) **tecnico e data**; se la richiesta nasce da un ordine cliente anche **modello e matricola** della macchina venduta. Il rapportino resta collegato (colonna `mezzi_rapportini.richiesta_id`, pulsante Scollega).
- **Ricambi per tutte le marche (v8.1.1)**: con marca **TUTTE** (o TUTTI / UNIVERSALE) il ricambio esce cercando qualsiasi modello o marca conosciuti (etichetta azzurra TUTTE).
- **Ricambi a metri (v8.1.1)**: nella scheda *Si conta a: Metri* (es. cavo perimetrale; nell'Excel colonna **UNITA** = MT). Quantit&agrave;, soglia, carico, rettifica e righe del rapportino con i decimali (12,5 m), prezzo al metro; anche la riga libera pu&ograve; essere a metri. Script `supabase/mezzi-unita.sql` (colonna `unita`, quantit&agrave; `numeric`, `mezzi_muovi()` con i decimali, `unita` sulle righe dei rapportini).
- **Excel: righe cancellate, codici cambiati, senza scorta (v8.7.0)**: il caricamento **non cancella mai da solo**. I ricambi in app che nel file non ci sono vengono elencati nell'anteprima e restano come sono, a meno di spuntare *Toglili dall'app* (solo con un file completo, scaricato senza filtri; i rapportini fatti non cambiano). Se nel file un ricambio ha un **CODICE nuovo** e nella colonna **CODICE PRECEDENTE** il codice che ha in app, &egrave; riconosciuto come lo stesso ricambio: cambia il codice e restano quantit&agrave;, soglie e storia (l'anteprima mostra *Codici cambiati*). Il codice precedente serve anche nella ricerca. Cancellare solo il codice in una riga crea invece un ricambio nuovo senza codice (meglio non farlo). Colonna **SENZA SCORTA** (SI / NO / vuoto = non cambia).
- **Ricambi senza scorta (v8.7.0)**: spunta *Senza scorta* nella scheda del ricambio (o SI nella colonna dell'Excel): il ricambio si mette nei rapportini con il suo prezzo ma **non si conta** nei furgoni (niente quantit&agrave;, niente scarico, niente avvisi sotto scorta, fuori dall'inventario). In Cerca e in Ricambi e furgoni compare &#8734;. Es. olio, grasso, minuteria. Script `supabase/mezzi-senza-scorta.sql`.
- **Inventario (v8.6.0)**, scheda *Inventario*, pensata per il telefono (anche per i tecnici): scegli il furgone &rarr; *Inizia inventario*. Per ogni ricambio si scrive quanti pezzi / metri ci sono (tasti &minus; / + o numero; ricerca per codice o descrizione, &#128247; codice a barre con la fotocamera, Invio dal lettore). Ogni numero si salva subito nella **bozza** (una per furgone, si riprende anche da un altro telefono). *Vuoto* = non contato (resta com'&egrave;), *0* = non c'&egrave;. I ricambi trovati ma **non in elenco** si annotano in fondo (descrizione, codice, quantit&agrave;): li crea l'ufficio. *Conferma inventario*: le quantit&agrave; contate diventano quelle del furgone (Movimenti: RETTIFICA "INVENTARIO N. x"). Sotto, l'elenco degli **inventari confermati** (toccando uno si vedono i ricambi da creare). Admin e operatori possono annullare una bozza. Script `supabase/mezzi-inventario.sql` (tabella `mezzi_inventari`, funzioni `mezzi_inventario_segna()` e `mezzi_inventario_conferma()`).
- **Chi fa cosa (v8.5.0)**: **admin e operatori** fanno tutto (ricambi, carico e rettifica, Excel, etichette, Da ricaricare, Movimenti, eliminare i rapportini). I **tecnici** (card in Assistenza) cercano i ricambi, vedono quantit&agrave; nei furgoni e prezzo IVA compresa (la scheda del ricambio &egrave; in sola lettura), fanno e correggono i rapportini (i ricambi usati escono dal furgone, gli avvisi sotto scorta partono anche da loro); non vedono Movimenti e non eliminano i rapportini. Script `supabase/mezzi-ruoli.sql` (funzioni `mezzi_puo_gestire()` = admin e operatori, `mezzi_puo_usare()` = anche tecnici, `mezzi_muovi()` che ai tecnici permette solo USO / RESO di un rapportino, avvisi SOTTOSOGLIA_FURGONE dei tecnici in `listino_notifiche`); funzione Supabase `rapportini-drive` aggiornata (permesso `mezzi_puo_usare`).
- **Uscita automatica (v8.3.0)**: nel rapportino l'uscita si compila da sola dal paese del cliente (o dall'indirizzo): zona 1 &euro; 45, zona 2 &euro; 65, IVA compresa. Sotto il campo si vede il comune riconosciuto; se l'uscita &egrave; stata scritta a mano non viene cambiata (link *usa questa* per rimettere quella della zona). Comune fuori elenco: si scrive a mano. Zone e comuni li modifica l'admin in **Dati aziendali** &rarr; *Diritto di uscita* (script `supabase/azienda-uscita.sql`, colonna `impostazioni_azienda.uscita_zone`; senza script valgono le zone predefinite).
- **Rapportino in corso**: con **&#10133; Rapportino** il ricambio va in una bozza salvata sul dispositivo (barra verde in basso, Apri / Svuota).
- **Rapportini** (`mezzi_rapportini` + `mezzi_rapportini_righe`), numero per anno (0001/2026): data, cliente, telefono, indirizzo, modello, matricola, lavori eseguiti, ricambi usati (dal furgone scelto, oppure **riga libera** che non tocca il furgone), ore e minuti (30 minuti = 0,5 h), manodopera **40 &euro; + IVA all'ora** (`MZ_TARIFFA_ORA`), uscita (euro IVA compresa, a seconda di dove si va), note, totale da pagare IVA compresa. Il **tecnico** si sceglie (tabella `tecnici` degli interventi) ma **non compare sul PDF** del cliente. Salvando, i ricambi escono dal furgone (USO); modificando o eliminando il rapportino le differenze tornano nel furgone (RESO). Se nel furgone non ce ne sono abbastanza il rapportino non si salva (prima Carica o usa una riga libera).
- **PDF del rapportino** (Rapporto di intervento N. ...): intestazione aziendale, cliente, macchina, lavori, ricambi con prezzi, ricambi / manodopera / uscita / **totale da pagare**, note. Salvato da solo su **Google Drive** in `RAPPORTINI INTERVENTO / RAPPORTINI INTERVENTO <anno>` (Edge Function `rapportini-drive` + `google/rapportini-drive.gs`, guida `GUIDA_RAPPORTINI_DRIVE.md`); pulsante **Prova Drive** nella scheda Rapportini.
- **Ricambi e furgoni**: tabella con le quantit&agrave; (rossa = finito, gialla = alla soglia), filtri, **Nuovo ricambio**, scheda del ricambio con **Carica** (pezzi presi dal negozio), **Rettifica** (quantit&agrave; contata) e soglia per furgone, **Scarica Excel**, **Carica Excel**, **Da ricaricare** (anche PDF), **Etichette**.
- **Carica Excel**: stesso formato del file del magazzino esterno (MARCA, MODELLO, CODICE, CODICE EAN, CODICE EASY, RICAMBIO, PREZZO IVA E, PREZZO IC, NOTE, CODICE A BARRE, CODICE GESTIONALE, Q. MAG. CITROEN, Q. MAG. FORD, SOGLIA AVVISO, CODICE PRECEDENTE; si possono usare anche SOGLIA CITROEN / SOGLIA FORD). I **codici doppi vengono uniti** da soli (modelli insieme, il resto dalla prima riga che ce l'ha); prima di confermare si vedono nuovi, aggiornati, quantit&agrave; che cambiano, righe senza codice o senza modello. Le celle vuote non cancellano niente; Q. MAG. = quantit&agrave; contata (movimento IMPORT). Lo Scarica Excel ha le stesse colonne, cos&igrave; si pu&ograve; correggere e ricaricare.
- **Avvisi**: quando un ricambio arriva alla soglia (o finisce) in un furgone parte la notifica **SOTTOSOGLIA_FURGONE**: campanella e Telegram nello stesso gruppo dei consumabili (Edge Function `notifica-telegram` aggiornata alla v8.1.0: intestazione *FURGONE - ricambio da ricaricare*). Toccandola nella campanella si apre la tabella filtrata sul codice.
- **Etichette Zebra ZD420 (50 x 20 mm)**: PDF della misura dell'etichetta con descrizione, codice a barre Code 128 (codice a barre della scheda, altrimenti il codice del ricambio) e codice + marca. Si stampa con il driver Zebra a **dimensione reale / 100%** (da Windows; dal Mac aggiungendo la stampante di rete in Impostazioni &gt; Stampanti). Libreria JsBarcode caricata solo quando serve.
- **Permessi**: `MZ_RUOLI` / `MZ_RUOLI_GESTIONE` in `mezzi-functions.js` + `mezzi_puo_usare()` / `mezzi_puo_gestire()` su Supabase (vedi *Chi fa cosa* qui sotto).

---

## 8. VENDITE

- **Listino Agrimacch**: listino macchine con filtri, import Excel con anteprima, storico netti e articoli cancellati. Admin e operatori hanno gli stessi permessi.
- **Cataloghi Fornitori**: listini e cataloghi PDF dei fornitori, presi da Google Drive (vedi 8.3). Fino alla v7.2 si chiamava &quot;Listini Fornitori&quot;.
- **Listini Fornitori**: prezzi dei fornitori caricati dai loro Excel, pi&ugrave; listini per fornitore con la scadenza (vedi 8.4bis).

### 8.1 Notifiche delle modifiche al listino (v4.9.0)
Ogni modifica al listino (modifica di un articolo, nuovo articolo, spostamento nei cancellati, ripristino, import Excel) viene registrata e notificata a tutti:

- **Campanella in alto** (accanto al ruolo, solo da PC): il numerino rosso conta le notifiche degli *altri* utenti che non hai ancora visto. Si aggiorna da sola, senza ricaricare la pagina. Da telefono non c'&egrave;: bastano l'avviso a comparsa e Telegram.
- **Avviso a comparsa**: quando un altro utente modifica il listino compare un riquadro in alto; toccandolo si apre l'elenco.
- **Elenco notifiche**: mostra solo le novit&agrave; non ancora viste, con chi, quando e cosa (es. *NETTO 1: &euro; 284,00 &rarr; &euro; 300,00*). Quando chiudi la finestra spariscono. Il pulsante *Vai all'articolo* apre il listino gi&agrave; filtrato. I netti sono sfocati come nel listino (clic per vederli).
- **Telegram**: lo stesso messaggio arriva nel gruppo Telegram. Un import Excel manda un solo messaggio di riepilogo.
- Se salvi un articolo senza cambiare nulla, non parte nessuna notifica. Le tue modifiche non fanno salire il tuo numerino.
- Gli admin hanno nell'elenco il pulsante **Prova Telegram** per controllare che il bot funzioni.

### 8.2 Promemoria ordini: articoli sotto soglia ed esauriti (v4.9.5)
Quando un carico/scarico (anche dallo Scanner) o una modifica fa scendere un articolo di magazzino al limite, parte un avviso a tutti, in app (campanella da PC, avviso a comparsa anche da telefono) e su Telegram:

- **Consumabili**: *Sotto soglia - da ordinare* quando la quantit&agrave; scende alla soglia minima o sotto; *Esaurito - da ordinare* quando arriva a 0.
- **Ricambi stock**: solo *Esaurito - da ordinare* (la soglia dei ricambi &egrave; fissa e non si gestisce).
- L'avviso parte solo nel momento in cui si supera il limite, non a ogni scarico successivo. I carichi non generano avvisi.
- *Vai all'articolo* apre Consumabili o Ricambi gi&agrave; filtrati sul codice dell'articolo.

### 8.3 Cataloghi Fornitori (ex Listini Fornitori, v4.10.0)
I PDF stanno su **Google Drive**, nella cartella aziendale dei listini, condivisa con i colleghi. L'app legge le cartelle da sola: per aggiungere fornitori o listini **non si modifica l'app**.

- **Cartelle**: `FORNITORE / file` per i fornitori diretti, `IMPORTATORE / MARCHIO / file` per gli importatori.
- **Nomi dei file**: `LISTINO 2026`, `CATALOGO 2026`, con un'eventuale nota dopo l'anno (`LISTINO 2026 RICAMBI`).
- Per ogni marchio l'app mette in evidenza listino e catalogo dell'**anno pi&ugrave; recente**; gli altri anni (e i file in una sottocartella `ARCHIVIO`) vanno in **Archivio**.
- I file con il nome fuori regola si vedono lo stesso, con un avviso. I file lasciati nella cartella principale vengono segnalati.
- Toccando un file si apre su Google Drive (da telefono nell'app Drive: sfogliare, cercare, salvare offline).
- **Telegram**: lo script Google controlla ogni 15 minuti se ci sono file nuovi o aggiornati e manda un messaggio al gruppo.
- La guida per caricare e aggiornare i listini &egrave; scritta anche nell'app, in cima alla sezione.

Configurazione (una volta sola): vedi `GUIDA_LISTINI_FORNITORI.md`. Pezzi: script Google `google/listini-drive.gs` (account aziendale, pubblicato come App web), funzione Supabase `listini-drive` (file `supabase/listini-drive.ts`) con i secrets `DRIVE_SCRIPT_URL` e `DRIVE_SCRIPT_KEY`.

Configurazione notifiche: tabella `listino_notifiche` (script `supabase/listino-notifiche-setup.sql`), funzione Supabase `notifica-telegram` (file `supabase/notifica-telegram.ts`) con i secrets `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID`.

### 8.4bis Listini Fornitori con i prezzi (v7.3.0; admin e operatori dal 9/11/2026)
Ha preso il posto del vecchio Listino STIHL (tolto in v7.3.1) e vale per qualsiasi fornitore. File `listini-fornitori-functions.js` e `listini-fornitori.css`; tabelle `lf_fornitori`, `lf_listini`, `lf_articoli`, `lf_prezzi`. Configurazione: eseguire una volta `supabase/listini-fornitori-setup.sql` (dopo `listino-codice-articolo.sql`): crea le tabelle e la prima volta ha copiato i dati del vecchio Listino STIHL. Poi `supabase/pulizia-vecchio-listino-stihl.sql` ha ricopiato gli ultimi collegamenti/EAN e cancellato le tabelle `stihl_*` (il Listino Agrimacch non viene toccato).
- **Fornitori**: una scheda in alto per ognuno (pallino rosso/arancione se ha un listino scaduto o in scadenza). Admin: **&#10133; Fornitore** (nome, marchio da usare con Crea, ricarico proposto) e &#9997;&#65039; per modificarlo o eliminarlo.
- **Pi&ugrave; listini per fornitore** (es. STIHL OPG e OPM) attivi insieme, ognuno con file, nome, **scadenza** e ricarico suoi. Sotto i fornitori la barra delle scadenze: verde valido, arancione entro 7 giorni, rosso scaduto (si consulta lo stesso, con il riquadro rosso).
- **Stesso codice in pi&ugrave; listini**: nella riga compare un prezzo per listino, uno sotto l'altro (cliente IVA incl., listino, netto e ricarico oscurabili). &#9733; = prezzo cliente pi&ugrave; basso tra i listini non scaduti. Filtri: listino, categoria, collegati s&igrave;/no, ricerca anche per EAN.
- **Collegamento, EAN e codice articolo** valgono per il codice (tabella `lf_articoli`), quindi per tutti i listini del fornitore. **Collega** lega il codice a un articolo che c'&egrave; gi&agrave; nel Listino Agrimacch (gli passa l'EAN nel codice a barre se &egrave; vuoto); **Crea** apre Nuovo articolo del Listino Agrimacch gi&agrave; compilato (marchio del fornitore, modello = descrizione, netto 1, vendita no promo = prezzo cliente, listino, note 1 = codice e listino, codice a barre = EAN, codice articolo) con i prezzi del listino migliore: si sceglie l'attrezzo e si salva, e resta collegato. &quot;Nel listino&quot; apre l'articolo collegato. Funzione Supabase `lf_collega()` (cambia solo `articolo_id`; un trigger copia il codice nel `codice_articolo` del Listino Agrimacch se &egrave; vuoto).
- **Carica file** (solo admin): file &#8594; **Dove va** (Nuovo listino o **Sostituisci** uno esistente, proposto da solo se il PO Number corrisponde) &#8594; nome, scadenza, ricarico, foglio, riga, colonne &#8594; anteprima (nuovi, prezzo cambiato, invariati, tolti, scartati) &#8594; conferma. L'app propone foglio (il primo visibile con le intestazioni), riga dei titoli (STIHL OPG riga 19, OPM riga 28), nome (cella accanto a &quot;PO Number&quot;) e colonne (Codice, Descrizione, Listino IVA esclusa, Netto IVA esclusa = Prezzo Promo, Categoria facoltativa); ricorda le colonne del listino. Sostituisci = il file rimpiazza **per intero** i prezzi di quel listino, senza storico (funzione `lf_carica_listino()`, tutto in un colpo). Gli articoli tolti da tutti i listini non si vedono pi&ugrave; ma tengono EAN e collegamento.
- **Codici EAN da un catalogo** (solo admin, per il fornitore scelto): catalogo con codice ed EAN (per STIHL il Superlistino, foglio &quot;Listino GENERALE&quot;, riga 1). Si salvano SOLO gli EAN degli articoli dei listini del fornitore; agli articoli collegati del Listino Agrimacch l'EAN passa nel codice a barre solo se &egrave; vuoto (mai sovrascritto, EAN gi&agrave; usato da un altro articolo = segnalato e non messo). Si carica dopo i listini. Gli articoli non nel catalogo: EAN imparato dalla scatola con il lettore.
- **Codici a barre con lo zero davanti**: in tutta l'app un codice numerico lungo (11-14 cifre) vale uguale con o senza zeri davanti (UPC-A STIHL 886661774678 = EAN-13 0886661774678).
- **Listini e scadenze**: tutti vedono scadenze, numero di articoli e file; l'admin cambia la scadenza, applica un ricarico nuovo, elimina un listino.
- **Carico a raffica**: chi vede Listini Fornitori ha gli EAN riconosciuti da qui (scatola &quot;FORNITORE ... non &egrave; nel tuo listino&quot; e Crea nel listino da qui). Gli altri hanno il normale &quot;Crea nuovo&quot;.
- **Guida rapida**: pulsante &quot;i&quot; accanto al titolo.
- **Permessi** (dal 9/11/2026): admin e operatori vedono i listini, gli avvisi delle scadenze e usano **Collega** / **Crea**; caricamenti, fornitori, scadenze, ricarico, EAN ed eliminazioni solo admin (`LF_RUOLI_VEDERE`, `LF_RUOLI_COLLEGARE`, `LF_RUOLI_CARICARE` in `listini-fornitori-functions.js`; su Supabase `lf_puo_vedere()` / `lf_puo_caricare()`).
- **Dopo la pulizia** ricaricare OPG e OPM con &quot;Sostituisci&quot; e mettere le scadenze (il vecchio listino teneva un solo prezzo per codice e non aveva scadenze).
- **Avvisi scadenze** (v7.3.2): se un listino scade entro 7 giorni o &egrave; scaduto compare un riquadro in **Dashboard** e nel menu **Listini Vendite** (arancione = in scadenza, rosso = scaduto, con fornitore, nome e data); tocca = apre Listini Fornitori, X = nascosto fino al prossimo accesso o a una scadenza nuova. Pallino rosso/arancione sulle card Listini Vendite e Listini Fornitori. Lo vede chi vede Listini Fornitori (per ora l'admin; con l'apertura anche gli operatori). Funzione `lfControllaScadenze()` chiamata da `showDashboard()` e dopo il login.
- **Codice articolo ed EAN su Collega**: vengono scritti nel Listino Agrimacch solo se sono vuoti, mai sovrascritti. Se il codice articolo c'&egrave; ed &egrave; diverso l'app avvisa (forse &egrave; un altro modello) e lo lascia com'&egrave;. **Modello nuovo** del fornitore (codice ed EAN nuovi) = **Crea** un articolo nuovo; il vecchio resta per le macchine in casa (le scatole vecchie si riconoscono ancora) e quando &egrave; finito si sposta tra i cancellati.
- **Carica file da PDF** (v7.8.0, `lfPdfInCartella` / `lfPdfTabella`): oltre all'Excel si pu&ograve; scegliere il **PDF** del listino, purch&eacute; di testo (non scansionato). pdf.js viene scaricato da cdnjs solo quando serve. L'app legge i pezzi di testo con la loro posizione, tiene le righe con almeno un prezzo in euro, ricava le colonne dalla posizione, unisce le descrizioni andate a capo e d&agrave; un nome alle colonne: CODICE, MODELLO, EAN, DESCRIZIONE, NOTE, ALTRO ..., PREZZO 1 / 2 / 3 (nell'ordine del PDF, con il titolo trovato). Il risultato diventa un foglio &quot;PDF&quot; e segue il solito percorso (colonne, ricarico, scadenza, anteprima). Provato su Cramer e Greenworks (Macchine, Commercial/Pro, Accessori). Controllare sempre l'anteprima.
- **Esiste gi&agrave;? / Vuoi collegarlo?** (v7.8.0, finestra `lf-simili-modal`, `lfPunteggio` / `lfCandidatiPerFornitore` / `lfCandidatiPerArticolo`): stessa logica di Proponi collegamenti (codice a barre o codice articolo uguali = sicuro; tutte le sigle del modello Agrimacch nella descrizione del fornitore, stesso marchio = simile; SET contro singola = simile con avviso). **Crea** controlla prima il Listino Agrimacch: se trova simili li mostra con &quot;Collega a questo&quot; (stesso percorso di Collega) o &quot;No, crea un articolo nuovo&quot;. Un articolo **creato a mano** dalla sezione Listino Agrimacch, dopo l'avviso &quot;Salvato&quot;, propone i codici dei fornitori non ancora collegati che gli somigliano (`lfDopoAvvisoSalvataggio`, chiamata da `saveListinoEdit`); se ne possono collegare pi&ugrave; d'uno. Non si attiva dal carico macchine o dal carico a raffica. I prezzi del Listino Agrimacch non vengono mai toccati. Corretto anche `lfToken`: &quot;50 SET&quot; non diventa pi&ugrave; la sigla 50SET.
- **Prezzo cliente &quot;pubblico consigliato&quot;** (v7.8.0, colonna `lf_listini.prezzo_cliente` RICARICO / PUBBLICO, script `supabase/lf-prezzo-pubblico.sql`): per ogni listino si sceglie se il prezzo cliente &egrave; netto + ricarico (IVA, all'euro) oppure il prezzo al pubblico consigliato del fornitore (colonna Listino IVA esclusa + IVA, con i centesimi). Con &quot;pubblico&quot; il ricarico non &egrave; obbligatorio e vale solo per gli articoli senza prezzo al pubblico. Si sceglie in Carica file (ricordato come le colonne) e si cambia nella scheda Listini (tendina + Applica). La scelta viene salvata con un update dopo `lf_carica_listino()`, che non &egrave; stata toccata.
- **Colonna Modello facoltativa** in Carica file (v7.8.0): se la descrizione non contiene gi&agrave; il modello (confronto solo lettere e numeri), il modello va davanti (&quot;MODELLO - DESCRIZIONE&quot;); se la descrizione manca, diventa il modello. Cos&igrave; la ricerca e Proponi collegamenti lo trovano. Nessuna colonna nuova su Supabase.
- **Colonna EAN facoltativa** in Carica file (v7.8.0): se scelta, dopo il caricamento l'EAN va agli articoli del fornitore che non ne hanno ancora uno (non sovrascrive).
- **Proponi collegamenti** (v7.7.0, `lfCalcolaProposte` / `lfApriProposte`): pulsante in Listino (admin e operatori). Per il fornitore scelto confronta gli articoli NON collegati con il Listino Agrimacch: stesso codice a barre o stesso codice articolo = sicura; stesso modello (tutte le sigle con numeri del modello Agrimacch, es. MS182 / 30CM, presenti nella descrizione del fornitore) = sicura se &egrave; l'unica coppia possibile, altrimenti da controllare (tendina con le alternative); SET contro singola = da controllare. Ogni riga mostra listino / prezzo cliente del fornitore e listino / vendita dell'articolo Agrimacch. &quot;Collega le spuntate&quot; = lf_collega una per una + EAN nel codice a barre se vuoto. Proposto anche dopo un caricamento (Carica file) e dopo un import Excel del Listino Agrimacch (`lfDopoImportListino`). Gli articoli gi&agrave; collegati non compaiono.
- **Filtro &quot;Collegati ma non pi&ugrave; in nessun listino&quot;**: articoli collegati il cui codice &egrave; uscito da tutti i listini del fornitore (fuori produzione).

---

### 8.4 Inventario Macchine (admin e operatori)
Si apre da **Magazzino &rarr; Inventario Macchine** (la sezione sta in Magazzino; gli Ordini Clienti in Vendite). &Egrave; collegato al Listino Agrimacch: ogni macchina fisica &egrave; una riga legata a un articolo del listino (stessa suddivisione: attrezzo, marchio, alimentazione, tipologia, modello, note), senza prezzi.

**Stati (i colori del quadernone)**
| Quadratino | Significato |
|---|---|
| Bianco + nome | Da ordinare (venduta, non ancora ordinata al fornitore) |
| Bianco con l'angolino verde + nome | Ordinata al fornitore per quel cliente (senza nome = in arrivo libera, es. prestagionale) |
| Verde + nome | In casa, assegnata al cliente |
| Verde senza nome | In casa, disponibile alla vendita |
| Verde con la croce | Consegnata |

**Schede**
- **Inventario**: per ogni articolo **venduti nell'anno** (v7.3.3: consegnate dal 1 gennaio + in casa gi&agrave; assegnate a un cliente; le ordinate o da ordinare per un cliente non contano; si azzera ogni 1 gennaio) / disponibili / assegnate / ordinate (in arrivo dal fornitore, per clienti e libere) / da ordinare, stessi filtri del listino, riepilogo in alto con il valore in casa (somma dei netti al carico). Casellina "Solo articoli con pezzi" (mostra anche gli articoli esauriti ma venduti nell'anno).
- **Quaderno**: riproduce il raccoglitore. Divisori per marchio (da PC a destra, da telefono in alto), evidenziatore giallo con attrezzo + marchio, per ogni modello la tabella a quadratini con il nome del cliente. Tocca un quadratino per cambiare stato, cliente, matricola, netto o note; tocca il "+" per aggiungere una riga. La ricerca cerca in tutti i marchi anche per **nome cliente** e **matricola**.
- **Carico Excel**: un file unico per tutti i marchi (colonne del listino + QUANTITA + MATRICOLE + CODICE A BARRE). Si scarica il modello (vuoto oppure gi&agrave; compilato con il listino di un marchio), si scrivono quantit&agrave;, netti e prezzi della conferma d'ordine e si ricarica. Abbinamento MARCHIO + MODELLO + NOTE (se manca la NOTE e c'&egrave; un solo articolo con quel modello viene abbinato a quello). Articolo non in listino = creato (serve l'ATTREZZO); netto 1 diverso = listino aggiornato con scalamento e storico (origine &quot;Carico macchine (Excel)&quot;); prezzi compilati = aggiornati (le celle vuote non cancellano niente); QUANTITA vuota o 0 = solo listino; righe ripetute unite; matricole separate da virgola, punto e virgola o a capo (per 10 macchine uguali: una riga con QUANTITA 10 e le 10 matricole nella stessa cella, oppure 10 righe con QUANTITA 1 e una matricola ciascuna; con QUANTITA vuota si caricano tante macchine quante matricole). Anteprima riga per riga (CARICO / NUOVO / SOLO LISTINO / ERRORE): le righe con errori non vengono caricate. Una sola notifica di riepilogo (campanella + Telegram).
- **Set**: dice di cosa &egrave; fatto ogni set del listino (es. SET BGA110 = BGA110 + AP30 + caricatore). In magazzino si caricano solo i componenti singoli; i set componibili vengono calcolati da soli. L'app propone gli articoli con SET, KIT, CPL o COMPLETA nel nome/note.
- **Movimenti**: registro di carichi, nuove voci, modifiche e cancellazioni (chi e quando).
- **Report**: vendite = macchine **consegnate**, alla **data di consegna**. Filtri: periodo (quest'anno, anno scorso, mese, date a scelta), marchio, attrezzo, ricerca (modello, cliente, matricola, operatore). Raggruppa per marchio, attrezzo, modello, operatore o mese. Per ogni gruppo: pezzi, ricavo (prezzo della riga dell'ordine; per una riga con piu' macchine o un set il prezzo si divide in proporzione ai netti), costo (netto di carico), margine e margine % sul prezzo. Tutti i prezzi (vendita e netti) sono IVA inclusa; casellina &quot;mostra gli importi senza IVA&quot; (attiva di default, scelta ricordata): toglie il 22% sia dal ricavo sia dal costo (il margine % non cambia). Le macchine consegnate senza ordine (segnate a mano) contano nei pezzi e nel costo ma non nel ricavo (&quot;s.p.&quot; = senza prezzo). Dettaglio macchina per macchina; **Scarica Excel** (fogli RIEPILOGO e DETTAGLIO) e **PDF / Stampa** (documento A4 compatto che si apre in una nuova scheda: da l&igrave; si stampa o si salva, senza le scritte del browser in alto e in fondo).
- **Situazione** (v7.10.0, `macchine-report.js` funzioni `sit*`): per **marchio &rarr; tipologia &rarr; modello** (tipologia del listino, se manca l'attrezzo) quante macchine sono: **Consegnati** (nel periodo scelto), **Impegnati in casa** (in casa con cliente), **Impegnati in arrivo** (ordinate con cliente), **Prenotati da ordinare** (da ordinare con cliente), **Liberi in casa**, **Liberi in arrivo** (ordinate senza cliente) e, solo se ce ne sono, **Da ordinare per il magazzino**. Ogni macchina conta una volta sola; i set come pezzi singoli. Filtri marchio, tipologia, ricerca; subtotali per marchio e tipologia; Excel e PDF.
- **Valore**: valore del magazzino macchine **adesso** (macchine in casa, comprese quelle gi&agrave; assegnate a clienti e non consegnate) oppure **a una data** (es. 31/12: le macchine caricate entro quella data e non ancora consegnate quel giorno; le righe cancellate dal quaderno non si possono ricostruire). Valore = netto di carico (se manca, netto 1 del listino); casellina &quot;senza IVA&quot; come nel report. Raggruppa per marchio, attrezzo o modello; filtri; dettaglio; Excel e PDF.

**Carico macchine**: scegli l'articolo, quantit&agrave;, netto (proposto il netto 1) e, se vuoi, le matricole (scritte o lette con la fotocamera da QR/codice a barre). Con la casellina attiva le macchine arrivate vanno **prima ai clienti che le aspettano, a chi ha ordinato per primo** (data dell'ordine cliente, ordinate o da ordinare: non conta da quale ordine al fornitore arrivano), poi alle ordinate senza cliente (prestagionali liberi); l'anteprima "Cosa succede" lo mostra prima di salvare. Se la macchina va a un cliente che era ancora da ordinare, un posto ordinato in piu' non serve: si toglie prima una ordinata senza cliente, altrimenti la ordinata del cliente arrivato per ultimo torna **da ordinare** (l'anteprima e il riepilogo lo dicono). Caricando un set si caricano i suoi componenti. Se l'articolo non c'&egrave; nel listino: "Non c'&egrave; nel listino? Crealo" apre la finestra Nuovo articolo del listino (con netti e prezzi) e poi lo seleziona da solo.

**Carico con il lettore di codici a barre (v6.4.0)**: ogni articolo del listino pu&ograve; avere un **codice a barre per modello** (colonna `codice_barre` di `listino_articoli`, facoltativo, senza doppioni). Il codice non compare nella tabella del listino: si vede e si corregge nella finestra Modifica articolo, e la ricerca lo trova. Il lettore collegato al PC (USB o Bluetooth) funziona come una tastiera: scrive il codice e preme Invio (deve essere impostato con l'Invio finale, di solito lo &egrave; gi&agrave;). Con la finestra **Carico macchine** aperta:
- prima scatola: l'articolo viene scelto da solo, quantit&agrave; 1;
- ogni altra scatola dello stesso modello: quantit&agrave; +1 (massimo 50 per carico);
- scatola di un altro modello: avviso, prima si salva il carico in corso;
- codice non ancora associato: si sceglie l'articolo dall'elenco (oppure lo si crea: il codice &egrave; gi&agrave; scritto nel nuovo articolo) e il codice resta salvato su quell'articolo. Se l'articolo &egrave; gi&agrave; scelto e non ha un codice, l'app chiede se associarlo;
- nel campo matricola un codice che non &egrave; di un modello viene scritto come matricola e il cursore passa alla matricola successiva;
- Invio nella finestra Carico non salva mai: si salva solo con il pulsante **Carica**.
Il lettore viene riconosciuto dalla velocit&agrave; (almeno 4 caratteri, meno di 50 ms l'uno): se un lettore molto lento non viene riconosciuto, il codice scritto nel campo di ricerca funziona comunque premendo Invio.
Nei file Excel (listino e Carico Excel) c'&egrave; la colonna **CODICE A BARRE** (l'ultima): facoltativa, la cella vuota non cancella il codice gi&agrave; salvato, un codice usato per due articoli blocca l'import del listino (e d&agrave; errore sulla riga nel Carico Excel). Nel Carico Excel il codice basta anche da solo per riconoscere l'articolo. Nei codici a barre l'apostrofo vale come trattino e viene salvato come trattino (un lettore impostato con la tastiera americana su un computer italiano scrive 800293'01 invece di 800293-01): il codice si trova con tutte e due le impostazioni del lettore. Il codice a barre non genera notifiche. Configurazione: eseguire una volta `supabase/listino-codice-barre.sql`.

**Pulsanti in alto (dal 3 dicembre 2026)**: **&#128230;&#10133; Carico** (per tutti; prima si chiamava *Carico pi&ugrave; modelli*), **&#128230; Carico macchine** e **&#9889; Carico a raffica** (solo admin). Il pulsante **Nuova voce** in alto &egrave; stato tolto per tutti: le righe a mano si aggiungono toccando il **+** (quadratino vuoto) del modello nel Quaderno.

**Carico (ex Carico pi&ugrave; modelli, v8.8.0, senza lettore)**: pulsante **&#128230;&#10133; Carico** in alto nell'Inventario Macchine. Si cerca ogni modello per descrizione, marchio o codice e lo si tocca: va **in cima** all'elenco (toccandolo di nuovo +1 e torna in cima). Per ogni riga quantit&agrave;, netto (proposto il netto 1) e un **campo matricola per ogni pezzo** (quantit&agrave; 2 = 2 matricole; Invio passa alla successiva, va bene anche il lettore; vuote = senza matricola; nei set vanno al componente principale). Nel campo **Codice a barre** di ogni riga si legge (o scrive) il codice del modello e con Invio si salva sull'articolo del listino (se &egrave; gi&agrave; di un altro articolo lo dice; se l'articolo ne ha gi&agrave; uno chiede se sostituirlo). Leggendo un codice nella **ricerca**: se &egrave; di un articolo lo aggiunge all'elenco, se no resta in sospeso e viene salvato sul modello che si tocca subito dopo. L'anteprima mostra a quali clienti in attesa vanno. **Carica tutto** carica i modelli uno dopo l'altro con le stesse regole del Carico macchine (clienti in attesa se spuntato, il resto disponibili, i set caricano i componenti) e alla fine c'&egrave; il report Da montare / In scatola.

**DDT del fornitore nel Carico pi&ugrave; modelli (v8.6.0)**: in cima alla finestra ci sono **DDT n.** (facoltativo) e **del** (data, proposta oggi). Ogni modello aggiunto prende il DDT scritto in quel momento; ogni riga ha i suoi campi DDT, correggibili. Pi&ugrave; bolle nello stesso carico: si cambia il numero in alto e si continua; lo stesso modello su due DDT diventa due righe (toccandolo di nuovo aumenta la quantit&agrave; solo se il DDT &egrave; lo stesso). Il DDT resta su ogni macchina (`macchine_pezzi.ddt_numero` / `ddt_data`, script `supabase/macchine-ddt.sql`), si vede nella riga del quaderno (&quot;Arrivata con DDT ...&quot;), nel tooltip, nelle Correzioni e nei movimenti; nella ricerca del quaderno si trova scrivendo il numero del DDT. Il report di fine carico ha la colonna **DDT** e il **Riepilogo per DDT** (macchine accorpate per bolla, con matricole e cliente; nel PDF una sezione per DDT).

**Solo admin (v8.6.0)**: **Carico macchine** (anche il &#10133; sulle righe dell'Inventario) e **Carico a raffica** si vedono solo per l'admin. Gli operatori caricano con **Carico** (ex Carico pi&ugrave; modelli).

**Carico a raffica (lettore di codici a barre, pi&ugrave; modelli insieme)**: pulsante **&#9889; Carico a raffica** in alto nell'Inventario Macchine (file `macchine-raffica.js`). Si leggono tutte le scatole arrivate una dopo l'altra, anche di modelli diversi, senza scegliere niente: codice del modello (il codice a barre salvato sull'articolo del listino) e matricola, nell'ordine che si vuole.
- **Ordine di lettura**: Automatico (prova sia "prima il modello, poi la matricola" sia "prima la matricola, poi il modello" e tiene quello che lascia meno scatole incomplete) oppure fissato a mano.
- Un codice che non &egrave; di nessun modello &egrave; una **matricola**. Matricole gi&agrave; nel magazzino o gi&agrave; lette vengono scartate con un avviso.
- Lo **stesso codice sconosciuto su pi&ugrave; scatole** &egrave; quasi certamente il codice di un **modello nuovo**: "Scegli modello" + spunta "&egrave; il codice a barre del modello" lo salva sull'articolo del listino e tutte le scatole si riabbinano da sole alle loro matricole.
- Elenco con riepilogo per modello (pezzi, matricole, clienti in attesa) e scatole lette: Cambia/Scegli modello, togli matricola, elimina scatola, **Annulla ultima operazione**, Svuota.
- Le letture restano salvate nel browser (anche chiudendo la finestra o ricaricando la pagina) finch&eacute; non si conferma o si svuota; il pulsante mostra "N letture in sospeso".
- **Conferma carico**: stesso salvataggio del Carico macchine (prima ai clienti in attesa se la casellina &egrave; attiva, il resto disponibili, netto = netto 1 del listino, i set caricano i componenti). Nei movimenti il dettaglio riporta "CARICO A RAFFICA". In caso di errore i modelli gi&agrave; caricati vengono tolti dall'elenco (niente doppi).
- **Carico iniziale** (casellina in alto): per caricare le macchine gi&agrave; fisicamente in magazzino ma non (o solo in parte) nel quaderno. Nessuna assegnazione ai clienti; le matricole gi&agrave; nel quaderno (in casa) non vengono scartate ma confermate; per ogni modello si usano prima le macchine in casa del quaderno (a quelle senza matricola viene aggiunta la matricola letta, movimento MODIFICA "CARICO INIZIALE"), solo le scatole in pi&ugrave; diventano macchine nuove (dettaglio "CARICO INIZIALE"). Il riepilogo mostra per modello: gi&agrave; nel quaderno / matricole aggiunte / nuove / nel quaderno ma non lette (queste restano come sono: si tolgono dalla scheda Correzioni se mancano davvero). Matricole del quaderno di un altro modello o non in casa bloccano la conferma finch&eacute; non si correggono. Si pu&ograve; fare un marchio alla volta.
- **Articolo non nel listino, creato dal carico**: se il codice letto &egrave; l'EAN di un articolo di **Listini Fornitori**, la scatola mostra "STIHL ... non &egrave; nel tuo listino" (nome del fornitore) con **Crea nel listino** (finestra Nuovo articolo gi&agrave; compilata come con Crea; l'articolo resta collegato). Per gli altri marchi **Crea nuovo** (sulla scatola o nel pannello Scegli modello) apre Nuovo articolo con il codice a barre gi&agrave; messo se &egrave; il codice del modello: basta marchio, modello e attrezzo, **netto e prezzi si possono lasciare vuoti** e completare dopo dal Listino Agrimacch. Dopo il salvataggio le scatole di quel modello si sistemano da sole con le loro matricole (`rafDopoSalvataggioListino`, chiamata da `saveListinoEdit`). Gli EAN dei fornitori vengono riconosciuti nel carico solo per chi vede Listini Fornitori.
- **Guida rapida** (pulsante tondo &quot;i&quot; accanto al titolo della finestra): istruzioni passo passo per impostare il lettore, carico vicino al PC, giro con il lettore staccato, scatole in rosso, carico iniziale e cosa fare se qualcosa non va.
- **Codici del lettore** (pulsante nella finestra): foglio con i codici di impostazione del lettore NETUM U820, disegnati dall'app (Code 128) e stampabili: giro di raccolta (Svuota memoria, Modalit&agrave; memoria, Scarica i dati, Modalit&agrave; normale), impostazioni da fare una volta (tastiera italiana, Invio finale, Windows/Mac/Android, memoria automatica, standby 10 minuti), collegamento (chiavetta 2.4G, abbinamento, Bluetooth tastiera) e utili (grilletto/continua, volume, codici in memoria, batteria, ripristino di fabbrica). Con il foglio aperto i codici letti non finiscono nel carico.
- **Memoria del lettore** (lettore U820): si leggono le scatole con il lettore staccato in modalit&agrave; memoria, poi con la finestra aperta si legge "Upload storage data" (pag. 5 del manuale): i codici arrivano tutti di fila. Dopo la conferma si svuota la memoria con "Clear stored barcode" (pag. 6). Traduzione italiana del manuale del lettore: documento "Manuale lettore U820 - traduzione italiana".

**Correzione inventario (v6.4.3, solo admin)**: scheda **Correzioni** dell'Inventario Macchine. Serve a togliere una macchina caricata per errore **come se non fosse mai entrata**: sparisce dal quaderno, dai movimenti e dal valore del magazzino. Si legge col lettore la **matricola** (QR) o il **codice a barre** della scatola (Invio = cerca), oppure si scrive il modello; con il codice del modello compaiono le macchine in casa di quel modello (in cima l'ultima caricata). Si possono togliere solo macchine **in casa, senza cliente e senza ordine**. Prima di togliere c'&egrave; il riepilogo con la conferma (motivo facoltativo). Ogni correzione resta nel **Registro correzioni** (solo admin: quando, chi, macchina, matricola, data di carico, netto, motivo; nel database anche la copia completa della riga e dei movimenti tolti, tabella `macchine_correzioni`). Configurazione: eseguire una volta `supabase/macchine-correzioni.sql`.

**Nuova voce (dal + del Quaderno)**: serve per riportare il quadernone (e per i casi senza carico): articolo, stato, cliente, quantit&agrave;, matricola. Se l'articolo &egrave; un set crea una riga per ogni componente con lo stesso cliente. Dal 3 dicembre 2026 non c'&egrave; pi&ugrave; il pulsante in alto: si apre toccando il **+** del modello nel Quaderno.

**Nel Listino Agrimacch** (admin e operatori) accanto al modello compare in piccolo &#127968; N (disponibili in casa, pi&ugrave; quelle gi&agrave; assegnate) oppure &#129513; N set componibili.

**Configurazione**: eseguire una volta `supabase/inventario-macchine-setup.sql` (Supabase &rarr; SQL Editor). Dal 2/11/2026 Inventario Macchine e Ordini Clienti sono aperti anche agli **operatori** (stessi permessi dell'admin, tranne Correzioni ed Elimina ordine; i tecnici no): `MACCHINE_PER_OPERATORI = true` in `macchine-functions.js` e su Supabase `supabase/macchine-operatori.sql` (funzione `puo_gestire_macchine()` con `role in ('admin', 'operatore')`).

### 8.5 Ordini Clienti (admin e operatori)
Si apre da **Ordini &rarr; Ordini Clienti**. Sostituisce il blocchetto delle commissioni (niente preventivi: solo ordini).

**Nuovo ordine** (come il modulo cartaceo): data, **operatore** che fa il contratto (proposto chi &egrave; collegato, si pu&ograve; cambiare; compare sulla stampa), Sig./Sig.ra (cliente, obbligatorio), indirizzo, tel/cell, e-mail, C.F., P.IVA, note, pagamento (testo libero). Il numero viene assegnato al salvataggio: progressivo, riparte da 1 ogni anno (es. 12/2026).
- **Articoli dal listino**: per ogni riga scegli **Disponibile** (l'app prende una macchina in casa e la assegna al cliente: nel quaderno diventa verde con il nome) oppure **Da ordinare** (nel quaderno compare il quadratino bianco con il nome). Se in casa non ce ne sono abbastanza l'app lo dice e propone &quot;Da ordinare&quot;. I set assegnano/creano i singoli componenti.
- **Scelta della macchina (matricola)**: sulle righe Disponibile compaiono tutte le macchine libere in casa (matricola, oppure &quot;senza matricola&quot;, e data di carico): spunta quelle che consegni. &Egrave; **obbligatorio**: l'app non sceglie mai da sola, e non salva finch&eacute; le macchine spuntate non sono tante quante la quantit&agrave; (spuntandone di pi&ugrave; la quantit&agrave; sale da sola). Per i set si sceglie ogni componente.
- **Cerca per matricola**: nel campo di ricerca degli articoli si pu&ograve; scrivere anche la matricola (bastano alcune cifre, spazi e trattini non contano): la macchina in casa compare come &quot;MATR. ...&quot; e toccandola entra nell'ordine gi&agrave; scelta. Se la matricola &egrave; gi&agrave; assegnata, ordinata o consegnata l'app lo dice (e a chi). La matricola compare sul PDF sotto l'articolo; se arriva dopo (carico di una macchina ordinata, o modifica nel quaderno) il PDF su Drive viene rifatto da solo.
- **Prezzo proposto**: vendita promo (se c'&egrave; e non &egrave; scaduta), altrimenti vendita no promo, altrimenti prezzo di listino; il prezzo &quot;in scatola&quot; non viene mai usato. Si pu&ograve; sempre cambiare (&egrave; il prezzo totale della riga: quantit&agrave; x prezzo).
- **Bozza dal listino**: nel Listino Agrimacch il carrello &#128722; su ogni articolo lo mette nella **bozza ordine** (toccandolo di nuovo la quantit&agrave; sale). La barra verde in cima al listino mostra la bozza: **Crea l'ordine** apre Ordini Clienti con le macchine gi&agrave; nel nuovo ordine (poi si scrivono i dati del cliente, la firma ecc.), **Svuota** la cancella. La bozza &egrave; legata all'utente: si ritrova anche da un altro dispositivo, e si vede anche in cima agli Ordini Clienti.
- **Articoli dai listini fornitori** (v7.8.0): nella ricerca, sotto gli articoli del Listino Agrimacch, compare la sezione **&quot;Dai listini fornitori&quot;** con i codici dei fornitori **non ancora collegati** (con prezzi; cerca in descrizione, codice, EAN e fornitore). Scegliendone uno compare un avviso: se nel Listino Agrimacch ci sono articoli simili (stesso codice a barre, codice articolo o modello) si pu&ograve; collegare uno di quelli e va nell'ordine quello; altrimenti **&quot;Crea e aggiungi all'ordine&quot;** apre la finestra Nuovo articolo gi&agrave; compilata (marchio, modello, prezzi del fornitore, codice articolo, EAN): si sceglie l'attrezzo e si salva. L'articolo viene collegato al fornitore e aggiunto all'ordine, poi segue quaderno e magazzino come gli altri (`lfPickerFornitoriHtml`, `lfUsaInOrdine`, `lfDopoCreazione`; opzione `onFornitore` di `macPickerImposta`). I listini fornitori si caricano in sottofondo all'apertura di Ordini Clienti.
- **Riga libera**: accessori, olio, servizi... non tocca il magazzino.
- **Firma per accettazione** delle condizioni di vendita: il cliente firma sullo schermo con il dito o la penna.
- **Sconto sul totale**: campo sotto gli articoli; si scrive in euro (50) o in percentuale (10%). Le righe restano a prezzo pieno: sul PDF e nel dettaglio compaiono Totale articoli, Sconto e TOTALE scontato. Nel report vendite lo sconto viene tolto dal ricavo delle macchine (diviso sulle righe in proporzione al prezzo). Serve una volta lo script `supabase/ordini-sconto.sql` su Supabase.
- **Senza servizio di installazione** (robot e prodotti che il cliente monta da s&eacute;): casellina sotto il totale, spenta di default. Spuntandola compare la dichiarazione (il cliente acquista senza installazione e il venditore non risponde di danni dovuti a un'installazione errata) con una **seconda firma**. Sul PDF (come sulla commissione robot) la dichiarazione e la sua firma stanno dentro il riquadro dell'ordine, sopra Disponibile / Totale; le condizioni di vendita e la loro firma restano sotto, fuori dal riquadro. In elenco questi ordini hanno l'etichetta NO INST. La casellina si pu&ograve; cambiare anche con &quot;Modifica dati cliente / firma&quot;. Serve una volta lo script `supabase/ordini-senza-installazione.sql` su Supabase.

**Elenco ordini**: filtri per anno e stato, ricerca per cliente, numero, modello o matricola. Stato calcolato dalle macchine collegate: Da ordinare &rarr; Ordinato &rarr; In casa &rarr; Consegnato (oppure Annullato).

**Dettaglio ordine** (tocca un ordine):
- **Stampa / PDF**: apre in una nuova scheda il PDF dell'ordine, nello stesso stile dei report (logo, intestazione, tabelle verdi; stessi campi del modulo Agrimacch, con condizioni di vendita e firma): da l&igrave; si stampa o si salva, senza le scritte del browser. Tutti i nuovi documenti generati dall'app usano questo stile.
- **Ordinate al fornitore**: si segnano solo dal libro **Ordini &rarr; Ordini Macchine** (il vecchio pulsante &quot;Ordinato al fornitore&quot; del dettaglio &egrave; stato tolto). Nel dettaglio sotto ogni macchina ordinata compaiono data, iniziali e consegna prevista.
- **Correggi lo stato** (admin e operatori): per ogni macchina si sceglie lo stato giusto tra Da ordinare &harr; Ordinata e In casa &harr; Consegnata (es. &quot;consegnato&quot; premuto per sbaglio &rarr; In casa). Con la spunta &quot;restano ordinate al fornitore&quot; le ordinate riportate da ordinare lasciano una macchina in arrivo libera nello stesso ordine al fornitore (cliente con fretta); senza spunta l'ordine al fornitore non c'era (segnato per sbaglio). Una macchina in casa non torna da ordinare: se caricata per errore si toglie da Correzioni. Ordini con sole righe libere: Consegnato / Non ancora consegnato.
- **In arrivo** (nel modulo dell'ordine): se in casa non c'&egrave; ma c'&egrave; una macchina **ordinata senza cliente** (prestagionale), la riga propone da sola **In arrivo (gi&agrave; ordinata)** e mostra data dell'ordine e consegna prevista: al salvataggio il cliente prende quella macchina (non finisce negli ordini da fare). Se la consegna non va bene si sceglie **Da ordinare**. Sul PDF vale come &quot;Da ordinare&quot;.
- Quando arrivano, il **Carico macchine** (o il Carico Excel) le assegna da solo al cliente dell'ordine.
- **Consegnato al cliente**: le macchine in casa diventano consegnate (croce nel quaderno). Dalla v7.8.0 chiede la **data di consegna** (oggi proposto, non nel futuro; finestra `ord-consegna-modal`): va sulle macchine (`data_consegna`), sull'ordine (`consegnato_at`, mezzogiorno del giorno scelto o adesso se oggi) e sul **PDF** (&quot;Consegnato il ...&quot; sotto la data), che si aggiorna da solo anche su Google Drive.
- **Consegnato subito** (v7.8.0): nel nuovo ordine, sotto &quot;Pagato&quot;, la casellina **Consegnato subito al cliente** con la data (oggi proposto). Si pu&ograve; solo se tutte le macchine sono **Disponibili** (in casa): salvando, le macchine scelte diventano consegnate e l'ordine risulta consegnato con quella data. In modifica la casellina non c'&egrave; (si usa Consegnato al cliente dal dettaglio).
- **Modifica dati cliente / firma / pagamento**: si cambiano anche le **righe**: togliere una riga, cambiare quantit&agrave; (il prezzo segue la quantit&agrave; finch&eacute; non lo cambi a mano), prezzo, descrizione e codice, aggiungere articoli o righe libere. Per cambiare articolo: togli la riga e aggiungi quello giusto. Macchine tolte: prima le da ordinare (spariscono dal quaderno), poi le ordinate (restano ordinate al fornitore senza cliente, in arrivo libere), poi quelle in casa (tornano disponibili); le consegnate non si possono togliere. Macchine aggiunte: in casa (scegli la matricola), in arrivo o da ordinare, come in un ordine nuovo. Cambiando il nome si aggiorna anche nel quaderno. Il PDF su Drive viene rifatto.
- **Annulla ordine**: le macchine in casa tornano disponibili, le righe da ordinare spariscono, quelle gi&agrave; ordinate al fornitore restano ordinate senza cliente. Il numero resta usato (l'ordine si vede barrato, il PDF viene rifatto con la scritta ANNULLATO).
- **Pagamento (acconto e pagato)**: nel modulo dell'ordine (nuovo o "Modifica dati cliente / firma / pagamento") ci sono **Acconto versato** (euro, non pi&ugrave; del totale) e la casellina **Pagato**. Con l'acconto il PDF mostra sotto il TOTALE "Acconto versato" e "DA SALDARE" (totale - acconto). Con Pagato il PDF ha il **timbro PAGATO** (largo 150 px, inclinato) al centro della tabella articoli (immagine `timbro-pagato.png` nella cartella dell'app; se manca, un timbro scritto verde). **Metodo di pagamento** (CONTANTI, CARTA DI CREDITO, BONIFICO, BONIFICO ANTICIPATO, ASSEGNO): quello complessivo e, se c'&egrave; un acconto, quello dell'acconto e del saldo (colonne `metodo_pagamento`, `metodo_acconto`, `metodo_saldo`); nel PDF compaiono nel riquadro Pagamento e sotto &quot;Acconto versato&quot; / &quot;DA SALDARE&quot;. Nei totali del PDF le caselle Disponibile / Da ordinare stanno in basso a sinistra in un'unica cella. Dal dettaglio dell'ordine c'&egrave; anche il pulsante **Segna come pagato / Togli "Pagato"** (il PDF su Drive viene rifatto). Colonne `acconto` e `pagato` di `macchine_ordini`: eseguire una volta `supabase/ordini-pagamento.sql`.
- **Pi&ugrave; acconti con la data (v7.11.4)**: al posto del campo unico c'&egrave; l'elenco **Acconti versati**: con **&#10133; Aggiungi acconto** si aggiunge una riga con **data** (oggi proposto: acconto versato insieme all'ordine; per un bonifico si cambia), **importo** e **metodo**; la &#10006; toglie una riga. Gli acconti si sommano e si scalano dal totale (non possono superarlo, data non nel futuro). Spuntando **Pagato** compare la **Data del saldo** (oggi proposta); anche *Segna come pagato* dal dettaglio chiede la data. Dettaglio e PDF mostrano ogni acconto ("Acconto del 21/11/2026 (CONTANTI)"), DA SALDARE e "PAGATO il ...". I vecchi ordini con un acconto senza data: in modifica l'acconto prende la data dell'ordine. Colonne `acconti` (jsonb) e `saldo_data` di `macchine_ordini`: script `supabase/ordini-acconti.sql`; la colonna `acconto` resta la somma, `metodo_acconto` i metodi usati.
- **Documenti (ordini, report, valore)**: logo grande il doppio (68 px nei report, 88 px negli ordini) e data pi&ugrave; grande.
- **Elimina ordine (solo admin, `ORD_RUOLI_ELIMINA` in `ordini-functions.js`)**: come l'annullo, ma l'ordine sparisce del tutto, il PDF va nel cestino di Drive e vengono tolti anche tutti i movimenti con quel numero d'ordine (funzione Supabase `ordine_elimina_tracce`, script `supabase/ordini-elimina-admin.sql` da eseguire una volta): non resta traccia. Le macchine vere restano (in casa = tornano disponibili, ordinate = restano ordinate senza cliente, consegnate = restano consegnate). Se era l'ultimo dell'anno il numero viene riusato, altrimenti resta un buco nella numerazione (l'app avvisa prima). Gli operatori non vedono il pulsante: possono solo annullare.
- **PDF su Google Drive**: salvato da solo a ogni nuovo ordine (e rifatto dopo modifica o annullo) in `ORDINI CLIENTI / ORDINI CLIENTI <anno>`; le cartelle si creano da sole. Nel dettaglio: Apri / Salva di nuovo / Riprova. Pulsante **Prova Drive** sopra l'elenco (solo admin, come tutti i pulsanti di prova). Configurazione: `GUIDA_ORDINI_DRIVE.md`.

**Configurazione**: eseguire una volta `supabase/ordini-clienti-setup.sql` (dopo quello dell'inventario macchine). I dati aziendali e le condizioni stampate sono in cima a `ordini-functions.js` (ORD_AZIENDA, ORD_CONDIZIONI).

**Pulizia delle prove**: `supabase/pulizia-prove-macchine.sql` svuota quaderno, movimenti e ordini e fa ripartire i numeri (non tocca listino, consumabili, ricambi, utenti). I PDF di prova su Drive si cancellano a mano.

**Prossime fasi**: Telegram (da decidere).

### 8.7 Ordini &rarr; Ordini Fornitore (ex Ordini Macchine; admin e operatori dal 9/11/2026)
Dal 9/11/2026 la card si chiama **Ordini Fornitore** (nel codice resta `ordini-macchine`: file, id della sezione, tabelle `macchine_of_*`; il gruppo Telegram resta &quot;Ordini Macchine&quot;).

Card **Ordini** in dashboard &rarr; **Ordini Macchine**. Sostituisce OneNote per gli ordini delle macchine ai fornitori (OneNote resta per i ricambi). File `ordini-macchine-functions.js`, `ordini-macchine.css`; tabelle `macchine_of_ordini` (un ordine al fornitore: marchio, sezione, data, iniziali, consegna, note) e `macchine_of_sezioni` (sezioni dei marchi), colonna `ordine_fornitore_id` di `macchine_pezzi`. Configurazione: eseguire una volta `supabase/ordini-macchine-setup.sql`. Chi la vede: `ORDINI_RUOLI` in `ordini-macchine-functions.js` (per aprirla agli operatori aggiungere `'operatore'`; su Supabase i permessi sono gi&agrave; quelli dell'inventario macchine).
- **Il libro**: un divisorio per **marchio del listino** con il numero rosso delle macchine da ordinare; in alto &quot;Ordini da fare&quot; con i marchi; **Vai al marchio** per aprire un marchio che non ha ancora ordini. Dentro ogni marchio la pagina **ORDINI NORMALE** e le **sezioni** (prestagionali: OPG, TRATTORINI 2026...).
- **Da ordinare** (ORDINI NORMALE): le macchine DA ORDINARE degli ordini clienti, raggruppate per modello (quantit&agrave;, attrezzo, modello, note, &quot;1x ROSSI (45/2026)&quot;). Un ordine da fare = una riga senza data e iniziali. Si spuntano le righe (con **quante** se ne ordinano meno: vanno a chi ha ordinato per primo) e **Segna come ordinate**: data (oggi), iniziali, sezione (normale o prestagionale), consegna prevista (testo libero), note.
- **Ordini fatti**: un blocco per ogni ordine al fornitore, come su OneNote: righe con quadratino (angolino verde = da arrivare, spunta verde = arrivata, &quot;arrivate 1 su 3&quot;), clienti e righe in arrivo libere, in fondo data + iniziali + consegna. Gli ordini tutti arrivati si nascondono (**Mostra ordini gi&agrave; arrivati**). **modifica** sotto l'ordine: data, iniziali, consegna, note, sezione; nelle sezioni si aggiungono righe; **Elimina questo ordine** (clienti di nuovo da ordinare, righe libere tolte, arrivate come sono).
- **Sezioni** (&#10133; Sezione): nome e note (condizioni). **Nuovo ordine** nella sezione: data, iniziali, consegna (ogni consegna diversa = un ordine diverso) e modelli con quantit&agrave; (solo del marchio). Diventano macchine **ordinate senza cliente** (in arrivo libere, nel quaderno senza nome): il primo ordine cliente di quel modello le prende (riga **In arrivo**). Sezione finita: **Sezione chiusa** (in fondo, in grigio, niente nuovi ordini). Una sezione si elimina solo se vuota.
- **Tocca una riga** di un ordine fatto: elenco delle macchine (cliente, numero d'ordine, stato). Spunta e **Riporta da ordinare / togli**: con cliente torna da ordinare (con la spunta &quot;resta ordinata al fornitore&quot; la macchina resta in arrivo libera per il prossimo cliente), senza cliente la riga si toglie.
- **Arrivo**: si carica come sempre; le macchine arrivate restano legate all'ordine al fornitore (spunta nel libro).
- **Codice articolo** del fornitore: colonna `codice_articolo` di `listino_articoli` (script `supabase/listino-codice-articolo.sql`). Si scrive nel Listino Agrimacch (Modifica articolo, campo &quot;Codice articolo del fornitore&quot;) o nella colonna **CODICE ARTICOLO** dell'Excel del listino (ultima colonna, facoltativa; la cella vuota non cancella il codice salvato). Per gli articoli collegati in Listini Fornitori viene preso da solo (a ogni Collega / Crea). Nel libro compare accanto al modello; se manca c'&egrave; &quot;cod. ?&quot; in arancione. La ricerca del listino lo trova.
- **Pulizia delle prove**: per le prove si usano articoli con marchio **PROVA** e clienti PROVA. Alla fine: in Ordini Clienti &rarr; Elimina ordine per ogni ordine di prova, poi `supabase/pulizia-prove-ordini-macchine.sql` (toglie macchine, movimenti, correzioni, ordini al fornitore, sezioni, storico netti, notifiche e articoli del marchio PROVA; si ferma se c'&egrave; ancora un ordine cliente con articoli PROVA). `supabase/pulizia-prove-macchine.sql` (svuota tutto) ora svuota anche il libro.
- **Guida rapida**: pulsante tondo &quot;i&quot; accanto al titolo.
- **Montata / in scatola** (admin e operatori dal 9/11/2026: `MAC_MONTAGGIO_RUOLI` in `macchine-functions.js`): nel modulo dell'ordine cliente, sotto ogni riga con articolo, i riquadrini **Montata pronta all'uso** / **In scatola** (uno solo dei due, si pu&ograve; lasciare vuoto). Si vede nel dettaglio dell'ordine, nel PDF (sotto l'articolo) e nel libro accanto al cliente. Colonna `montaggio` di `macchine_ordini_righe`: eseguire una volta `supabase/ordini-montaggio.sql`.
- **Report arrivo merce** (stessi ruoli): dopo ogni carico (Carico macchine, a raffica, Excel) si apre &quot;Arrivo merce: cosa fare&quot;: **da montare** (cliente, ordine, macchina, matricola), **da tenere in scatola**, montaggio non indicato, **in casa disponibili** (pezzi e matricole per modello). **Stampa / PDF** per il magazzino. Non si apre con il carico iniziale.
- **Telegram alle 19** (lun-sab, gruppo &quot;Ordini Macchine&quot;, stesso bot del listino): i marchi con macchine da ordinare; niente messaggio se non c'&egrave; nulla. Funzione `supabase/promemoria-ordini-macchine.ts` + script `google/ordini-macchine.gs`; configurazione in `GUIDA_ORDINI_MACCHINE_TELEGRAM.md`.
- **Arrivata al posto di...** (admin e operatori dal 9/11/2026: `MAC_SOSTITUZIONE_RUOLI` in `macchine-functions.js`): nel **Carico macchine** (non a raffica, non Excel, non per i set) la casella &quot;Arrivata al posto di un'altra macchina ordinata&quot; mostra le macchine ordinate o da ordinare di altri modelli dello stesso marchio (ricerca per modello, cliente, numero d'ordine; &quot;tutti i marchi&quot; per allargare). Si spuntano quelle sostituite (al massimo la quantit&agrave; caricata, prendono le prime matricole). Per ognuna: il cliente prende la macchina arrivata (in casa), la vecchia si toglie dal quaderno, la riga dell'ordine cliente passa al nuovo modello (se la riga aveva pi&ugrave; pezzi si divide: una in meno sulla vecchia e una riga nuova con lo stesso prezzo a pezzo e lo stesso montata / in scatola), il PDF su Drive viene rifatto e l'ordine al fornitore passa alla macchina arrivata. Le altre macchine del carico si caricano normalmente. Nei movimenti: &quot;SOSTITUITA&quot; e &quot;ARRIVATA AL POSTO DI&quot;.
- **Righe da ordinare per il magazzino** (v7.5.1): in ORDINI NORMALE &rarr; Da ordinare &rarr; **&#10133; Aggiungi riga**: modello e quantit&agrave; senza cliente = macchine DA_ORDINARE senza cliente (&quot;per il magazzino&quot;, in fondo alla riga dopo i clienti; **togli** le cancella). Si ordinano con Segna come ordinate insieme alle altre e diventano in arrivo libere. Nel quaderno: quadratino bianco &quot;da ordinare&quot;. Al carico non prendono macchine (non sono ancora ordinate).
- **Macchine per il magazzino** (v7.5.0): in ORDINI NORMALE &rarr; **quante** si pu&ograve; scrivere pi&ugrave; delle richieste dei clienti (es. 2 clienti, scrivi 3: la terza arriva libera); nella finestra Segna come ordinate e in **modifica** di qualsiasi ordine si aggiungono altri modelli (in arrivo liberi); **&#10133; Nuovo ordine** anche in ORDINI NORMALE (ordine solo per il magazzino); nella finestra di una riga **Aggiungi a questa riga** N in arrivo libere. Le libere vanno al primo cliente che ordina il modello, altrimenti al carico restano disponibili.
- **Carica Excel nelle sezioni** (v7.5.0, `omXls*` in `ordini-macchine-functions.js`): file del fornitore con le quantit&agrave; per mese di consegna (es. STIHL OPM: foglio OPM, riga dei titoli 28 con &quot;Codice&quot;, mesi Jul-26...Nov-26 sulla riga 25 colonne I-M). L'app trova foglio, riga, codice, descrizione e le colonne dei mesi (data o nome del mese nelle 6 righe sopra i titoli; scarta le colonne in euro e con decimali); si possono correggere. Anteprima per mese; **un ordine per ogni mese con quantit&agrave;**: data = oggi, iniziali di chi carica, consegna = &quot;CONSEGNA SETTEMBRE 2026&quot;, note = &quot;DA EXCEL: nome file&quot;, righe = macchine in arrivo libere. Modello dal **codice articolo** del Listino Agrimacch, poi da Listini Fornitori (articoli collegati); i codici non trovati si scelgono dalla tendina (articoli del marchio) o si saltano, e il codice viene scritto nell'articolo scelto se non ne ha uno (la volta dopo lo riconosce). Ricaricare **aggiunge** ordini (avviso se la sezione ne ha gi&agrave;): per sostituire eliminare prima i vecchi.

- **Ordina come set** (v7.8.0, funzioni `omSet*`/`omApriComeSet`/`omComeSetProsegui`, finestra `om-set-modal`): in **Da ordinare**, accanto a un modello che fa parte di uno o pi&ugrave; set, il link **&quot;ordina come set&quot;** apre la scelta del set (composizione e netto del set accanto al netto del modello da solo) e di quanti. Si apre poi la solita finestra Segna come ordinate: il modello va ai clienti che lo aspettano (dal pi&ugrave; vecchio; se avanzano arrivano liberi), gli altri componenti del set sono righe libere (arrivano disponibili), nota &quot;COME SET: n X set (codice)&quot;. Il netto <strong>non</strong> viene diviso tra i pezzi (decisione dei titolari in sospeso): si scrive al carico come sempre.
- **Set con macchine gi&agrave; nel quaderno** (v7.8.0): salvando la composizione di un set per un articolo che ha macchine non consegnate nel quaderno compare un avviso (vanno tolte e ricaricate come componenti).
- **Inserimento veloce (v8.3.0)**: nella finestra *Nuovo ordine* (e *modifica* / *Segna come ordinate*) apri *Inserimento veloce: pi&ugrave; righe insieme* e scrivi o incolla una riga per modello con la quantit&agrave; (`5 HRM1500`, `HRM1500 5`, `HRM1500 x 5` o il codice articolo; senza numero = 1). *Aggiungi tutte* le mette tra le righe; quelle non riconosciute restano nel riquadro con il motivo. Alla fine un solo *Salva*.
- **Ordine di visualizzazione (v8.3.0)**: ordini fatti dal pi&ugrave; vecchio (in alto) al pi&ugrave; recente; le macchine ancora da ordinare sono in fondo alla pagina.

### 8.6 Buoni Regalo (admin e operatori)
Si apre da **Ordini &rarr; Buoni Regalo**.
- **&#10133; Nuovo buono**: data di emissione (oggi), operatore (le tue iniziali), **cliente** e **telefono** (obbligatori),
  **intestato a** (chi riceve il regalo; se vuoto si stampa il nome del cliente), **importo**, **scadenza** (di base 1 anno;
  pulsanti 3 mesi / 6 mesi / 1 anno / 2 anni), note (solo sulla copia per il negozio).
- **Numero progressivo** che riparte da 1 ogni anno (2026/1, 2026/2 ... 2027/1), come gli ordini clienti.
- Salvando si apre subito il **PDF del buono**: foglio A4 con il **buono regalo nella met&agrave; superiore** (da tagliare) e, nella **seconda pagina** (dalla 7.11.2), la **copia per il negozio** (dati del cliente, firma, data di utilizzo).
  Grafica (v6.4.1): fascia verde a sinistra con logo, regalo e dati aziendali; nastro rosso con fiocco; a destra titolo,
  numero, importo, intestato a, date, spazio per la dedica scritta a mano, condizioni e timbro. Zone a misura fissa: niente
  si sovrappone; i nomi lunghi diventano pi&ugrave; piccoli. Logo e dati dai Dati aziendali.
- Elenco con riepilogo (buoni da usare, valore da usare, in scadenza entro 30 giorni), ricerca, filtri per stato e anno.
  Stati: Valido, In scadenza, Scaduto, Utilizzato, Annullato.
- Clic su un buono: modifica, **Stampa buono**, **Segna utilizzato** (o "Non ancora utilizzato"), **Annulla buono**
  (il numero resta usato, il PDF esce con la scritta ANNULLATO), **Elimina** (meglio annullare: eliminando resta un buco nella numerazione,
  tranne per l'ultimo dell'anno).
- **PDF su Google Drive** come gli ordini: salvato da solo alla creazione, rifatto dopo modifica / annullo / ripristino,
  nel cestino di Drive se il buono viene eliminato. Cartelle `BUONI REGALO / BUONI REGALO <anno>`. Nella finestra del buono:
  Apri / Salva di nuovo; nell'elenco l'icona &#128193;. Pulsante **Prova Drive** accanto ai filtri.
  Script e funzione SEPARATI da quelli degli ordini: `google/buoni-drive.gs` + Edge Function `buoni-drive`
  (`supabase/buoni-drive.ts`, secrets BUONI_SCRIPT_URL e BUONI_SCRIPT_KEY). Configurazione: `GUIDA_BUONI_DRIVE.md`.
- Configurazione (una volta): Supabase &rarr; SQL Editor &rarr; `supabase/buoni-regalo-setup.sql` &rarr; Run.
  Dal 3/11/2026 li usano admin e operatori: `BUONI_RUOLI` in `app.js` + funzione `buoni_puo_gestire()` (`supabase/buoni-regalo-operatori.sql`).

## 8bis. ASSISTENZA (ex TECNICI) &rarr; INTERVENTI ESTERNI (v6.0.0)

Dalla v6.3.0 la card **Tecnici** si chiama **ASSISTENZA** e contiene: Interventi Esterni (tutti; tecnici in sola lettura),
Richieste interventi robot, Organizzazione interventi robot, Richieste interventi, Richieste tagliandi (vedi 8bis.7).

Percorso: Dashboard &rarr; Assistenza &rarr; Interventi Esterni. Modificano **admin e operatori**; i **tecnici** vedono soltanto.

### 8bis.1 Elenco settimane
- Settimane da luned&igrave; a sabato, divise per mese, dal 2 novembre 2026. In alto si sceglie l'anno.
- "QUESTA SETTIMANA" in evidenza; su ogni settimana il numero di interventi e un pallino rosso se ci sono righe rosse (assenze).

### 8bis.2 Planning della settimana
- **PC**: una tabella per tecnico (GIORNO, ORA, TIPO, ESITO, CLIENTE), 4 righe la mattina e 4 il pomeriggio (separate da una linea tratteggiata). Pulsanti *Settimane*, *Prec.*, *Oggi*, *Succ.*
- **Telefono**: un giorno alla volta (linguette LUN...SAB), parte dal giorno di oggi.
- **Modificare una riga**: toccarla. Ora (testo libero), Tipo (INT / SOP / MONT / **TEL** = telefonare al cliente), Esito (? / NR / OK / NO), Cliente, Colore. **NO** = intervento annullato (riga barrata). *Svuota riga* cancella testo e colore.
- **Colori** (rosso = assente, giallo, verde, blu):
  - una riga: dalla finestra di modifica;
  - pi&ugrave; righe: **Pennello** (scegli il colore e tocca le righe; la X = gomma, toglie il colore);
  - mezza giornata / giornata intera: toccare la casella del giorno (da telefono "Colora").
- **Tecnici**: pulsante *Tecnici* nella settimana. "Tutte le settimane" = compare sempre; altrimenti "In questa settimana" lo aggiunge solo alla settimana aperta. Si pu&ograve; rinominare e disattivare (resta dove ha gi&agrave; interventi). Per eliminarlo del tutto: SQL su Supabase (vedi sotto).
- Le modifiche dei colleghi compaiono da sole (tempo reale).
- **Tecnici (v7.1.0)**: toccando una riga (o, per tutti, l'icona &#128279; di una riga agganciata) si apre la finestra **Richiesta del cliente**
  con data della chiamata, cliente (telefono e paese cliccabili) e note della richiesta. Se la riga non &egrave; agganciata a una richiesta lo dice.
- **Telefonate TEL (v7.1.0)**: riga con tipo TEL = il tecnico deve chiamare il cliente. Il tecnico tocca la riga e sceglie
  **&#9989; Ha risposto (OK)**: scrive cosa si &egrave; detto con il cliente (campo &quot;Cosa ci siamo detti io e il cliente&quot;) e, salvando, arriva **da solo** nel gruppo Telegram il messaggio "Chiamata eseguita";
  oppure **&#128245; Non risponde (NR)**: viene segnata data e ora del tentativo (si pu&ograve; richiamare pi&ugrave; volte, i tentativi restano in elenco).
  Admin e operatori lo fanno dal pulsante *Registra la telefonata* nella finestra della riga. L'esito passa alla richiesta agganciata come per gli altri tipi
  (OK = chiusa). Sulla riga compare &#128172; quando la telefonata &egrave; registrata; nell'Excel di fine anno c'&egrave; la colonna TELEFONATA.
  Le telefonate non hanno promemoria WhatsApp n&eacute; meteo. Serve lo script `supabase/telefonate-setup.sql`.

### 8bis.3 Telegram: pulsante "Invia a Telegram"
- Salvando le righe **non parte nulla**: le modifiche si accumulano e il pulsante &#128232; *Invia a Telegram* diventa azzurro con il numero di modifiche.
- Premendolo (anteprima + conferma) parte **un solo messaggio** nel gruppo "Interventi esterni" (bot @interventiesterni_bot), raggruppato per tecnico: *Interventi aggiunti per...*, *modificati* (ora/tipo/cliente, con prima &rarr; dopo), *riprogrammati* (tolto l'esito NO), *cancellati* (esito NO o riga svuotata). Arriva solo lo stato finale delle righe.
- **Esito "?"** (cliente non ancora chiamato) e **NR** (non risponde, dal 6/11/2026): la riga resta in attesa e parte quando l'esito cambia (es. NR &rarr; OK); se viene svuotata non parte nulla.
- Non generano avvisi: colori, esito OK, giorni passati. Le telefonate TEL chiuse con OK mandano da sole il loro messaggio "Chiamata eseguita".
- Admin: pulsante *Prova Telegram* nella finestra Tecnici.

### 8bis.3bis Furgoni nel planning (v8.2.0)
- Per ogni tecnico, giorno e **mezza giornata** si sceglie con che furgone esce (CITROEN / FORD, dal Magazzino esterno mezzi). Lo scelgono **admin e operatori**; i **tecnici lo vedono** soltanto.
- PC: segnalino nella colonna del giorno (es. **FOR** = tutto il giorno, **M CIT** / **P FOR** = solo mattina / pomeriggio, &#128656;+ = da scegliere). Telefono: accanto a *Mattina* / *Pomeriggio*. Toccandolo si apre la finestra **Furgone**.
- Lo stesso furgone **non pu&ograve; andare a due tecnici** nella stessa mezza giornata: nella finestra &egrave; grigio con scritto &quot;con NOME&quot; (controllo anche nel database).
- **Numerino arancione** sul furgone = ricambi arrivati alla scorta minima; l'elenco &egrave; nella finestra.
- **Modelli**: se nel campo cliente o nelle note della richiesta agganciata c'&egrave; un modello conosciuto (es. HRM1500, anche scritto HRM 1500) la finestra mostra quanti ricambi compatibili ha ogni furgone (es. *HRM1500: CITROEN 12 &middot; FORD 5*), toccandolo l'elenco con le quantit&agrave;.
- Il furgone parte con **Invia a Telegram**: accanto a ogni intervento e nel blocco *Furgone per ...* quando cambia (mattina e pomeriggio uguali = &quot;giornata&quot;).
- Script `supabase/interventi-furgoni.sql` (tabelle `interventi_furgoni`, `interventi_furgoni_inviati`, funzione `mezzi_stato_planning()`); funzione Supabase `notifica-interventi` aggiornata. Senza lo script il planning funziona come prima, senza furgoni.

### 8bis.3ter Rapportino dal planning (v8.4.0)
- Toccando il cliente di un intervento si apre la finestra con i dati della richiesta: in fondo c'&egrave; **&#129534; Crea rapportino** (per chi usa il Magazzino esterno mezzi; non sulle telefonate TEL).
- Si apre un rapportino nuovo gi&agrave; compilato: cliente, telefono e indirizzo dalla richiesta agganciata (modello e matricola se la richiesta viene da un ordine), **data e tecnico della riga del planning**, uscita automatica dal paese. Riga senza richiesta: va nel campo cliente il testo del planning. Con *Indietro* si torna al planning.

### 8bis.4 Assenze da Google Calendar
- Uno script Google (account agrimacchricambi) legge ogni 2 minuti il calendario condiviso delle assenze e lo passa alla funzione Supabase `assenze-tecnici`.
- Per ogni assenza nuova o modificata di un tecnico arriva a Donny (chat privata con @interventiesterni_bot) un messaggio con la parte di giornata capita e i pulsanti *Come proposto / Solo mattina / Solo pomeriggio / Giornata intera / No*: premendo, il planning si colora di rosso da solo.
- Titoli: serve una parola di assenza (assente, assenza, ferie, malattia, permesso, esce, uscita) e il tecnico (nome e cognome in qualsiasi ordine, o solo nome/cognome se nessun altro tecnico ce l'ha). Persone che non sono tecnici: ignorate. Giornata 8-19: mattina 8-13, pomeriggio 13-19. "Esce ore X": mattina o pomeriggio secondo l'ora.
- Dopo le 7:00 il resoconto "Assenze di oggi"; se un evento viene tolto dal calendario arriva l'avviso con *Togli il rosso*.
- Configurazione completa: `GUIDA_ASSENZE_CALENDARIO.md`.

### 8bis.5 Archivio di fine anno (solo admin)
Nell'elenco settimane: **Archivia anno** scarica `INTERVENTI_ESTERNI_anno.xlsx` (tutte le righe con colori e filtri), chiede di controllare il file e, solo dopo aver scritto l'anno per conferma, svuota il server. Farlo da PC.

### 8bis.6 Configurazione (gi&agrave; fatta)
- Script SQL eseguiti su Supabase: `interventi-esterni-setup.sql`, `tecnici-ruolo-setup.sql`, `interventi-telegram-setup.sql`, `assenze-tecnici-setup.sql`, `organizzazione-setup.sql`, `promemoria-setup.sql`; dalla v7.1.0 `telefonate-setup.sql` (telefonate TEL).
- Funzioni Supabase (Verify JWT spento): `notifica-interventi` (file `supabase/notifica-interventi.ts`, v7.1.0 con le telefonate), `organizzazione-interventi` (file `supabase/organizzazione-interventi.ts`, messaggio delle 17) e `assenze-tecnici` (file `supabase/assenze-tecnici.ts`). Ogni volta che cambia il file va reincollato e ripubblicato (Deploy).
- Secrets: `TELEGRAM_BOT_TOKEN_INTERVENTI`, `TELEGRAM_CHAT_ID_INTERVENTI`, `ASSENZE_CHAT_ID`, `ASSENZE_SCRIPT_KEY`, `ASSENZE_WEBHOOK_SECRET`, `ASSENZE_SERVICE_KEY`.
- Il bot @interventiesterni_bot ha il webhook verso `assenze-tecnici`: `getUpdates` non funziona pi&ugrave;; per sapere il chat id di una chat scrivere `/id` al bot.
- Eliminare un tecnico (SQL Editor):
```
delete from public.interventi where tecnico_id = (select id from public.tecnici where nome = 'NOME COGNOME');
delete from public.tecnici where nome = 'NOME COGNOME';
```

---

### 8bis.7 Richieste e Organizzazione interventi robot (v6.3.0)

**Chi le vede (dal 2/11/2026):** Richieste interventi robot = tutti, e tutti le modificano (tecnici compresi);
Organizzazione = solo admin, si apre con il pulsante **&#127758; mappamondo** in alto accanto alla campanella (niente card in Assistenza). Richieste interventi e Richieste tagliandi ("in costruzione") = solo admin.
Si cambia in `app.js` (`SEZIONI_ASSISTENZA_RUOLI`), in `richieste-robot-functions.js` (`RR_RUOLI_MODIFICA`) e su Supabase
(`supabase/richieste-robot-operatori.sql`: admin, operatori e tecnici).

**Richieste interventi robot** (come il foglio Excel "INTERVENTI ROBOT"):
- Tabella con intestazioni bloccate (v7.1.0: la tabella arriva al fondo dello schermo e scorre al suo interno, la riga gialla resta sempre in vista): OP, DATA, COGNOME NOME, INDIRIZZO, TELEFONO, NOTE, TIPO, URG., ESITO. In ordine di data della chiamata: le pi&ugrave; vecchie in alto, le pi&ugrave; recenti in fondo (la tabella si apre gi&agrave; in fondo).
- **&#10133; Nuova richiesta**: OP = iniziali di chi &egrave; collegato, data = oggi (si possono cambiare). Cognome e nome, indirizzo e telefono obbligatori.
  Scrivendo l'indirizzo (meglio via + numero + paese, es. VIA ROMA 5 MIRANO; Invio = cerca subito) compaiono i **suggerimenti**
  (OpenStreetMap: Photon, e Nominatim se Photon non trova nulla). Sceglierne uno compila anche il **paese** e mette la richiesta sulla mappa;
  se OpenStreetMap conosce solo la via, il numero civico scritto viene rimesso dopo la via. Se non trova nulla lo dice: l'indirizzo si pu&ograve; lasciare scritto a mano.
- **Tipo**: dedotto dalle note (inizia con SOPRALLUOGO = SOP, con MONTAGGIO = MONT, con TELEFONARE / RICHIAMARE = TEL, altrimenti INT = assistenza); si pu&ograve; cambiare a mano.
  **TEL** (telefonata, v7.1.0): basta il telefono, via e paese non sono obbligatori; non va sulla mappa ma nel contenitore viola **&#128222; Da telefonare** dell'Organizzazione.
- **Nascondi OK e NO** (v7.1.0, dalla v7.8.0 anche le NO; sempre attiva quando si apre la sezione): le richieste confermate (OK) e annullate (NO) restano salvate ma non si vedono; sotto la ricerca c'&egrave; quante sono nascoste (es. &quot;3 OK e 2 NO nascoste&quot;). Togliendo la spunta ricompaiono tutte; scegliendo il filtro &quot;Confermate (OK)&quot; o &quot;Annullate (NO)&quot; ricompaiono quelle (`rrNascosta`).
- **Urgenza** Un = da fare entro n giorni lavorativi (U1 = in giornata): non contano sabato, domenica, festivi italiani (Capodanno, Epifania, Pasquetta, 25 aprile, 1 maggio, 2 giugno, Ferragosto, Ognissanti, 8 dicembre, Natale, Santo Stefano) e il **santo patrono (3 ottobre)**. Elenco in `RR_FESTIVI_FISSI` (richieste-robot-functions.js). Sotto si vede la scadenza.
- **Barra in alto** (e numerino rosso sulle card ASSISTENZA): richieste SCADUTE, in scadenza OGGI e DOMANI (solo quelle ancora da organizzare o NR). "Mostra" filtra la tabella.
- **Esito**: vuoto = da organizzare, **-** = organizzato in attesa di conferma, **OK** = confermato, **NR** = non risponde, **NO** = annullato.
- Clic su telefono = chiamata; clic su indirizzo = Google Maps. Clic sulla riga = modifica / elimina.
- **Fine anno (solo admin)**: *PDF anno* scarica il PDF di tutte le richieste dell'anno. *Pulizia fine anno*: crea il PDF (da salvare su Drive),
  poi chiede di scrivere l'anno e cancella dal server SOLO le richieste chiuse (OK e NO). Quelle ancora aperte restano.

**Organizzazione interventi robot**:
- Mappa OpenStreetMap con un pallino per ogni richiesta aperta: **rosso** assistenza, **blu** montaggio, **giallo** sopralluogo
  (colore pi&ugrave; intenso = pi&ugrave; urgente: U1, U2, U3, U4, U5+, senza urgenza), **verde** = organizzato (esito ? nel planning),
  **bianco** = non risponde (NR), **bordo nero** = scaduta. Casa = sede, cerchi tratteggiati ogni 10 km. Legenda sotto la mappa
  (con le spunte si nascondono i tipi). Clic sul pallino = scheda con telefono, Google Maps e Modifica.
- Sotto: contenitori per distanza in linea d'aria dalla sede (0-10, 10-20, 20-30, 30-40, oltre 40 km), divisi per urgenza.
  Organizzati e NR restano ma barrati; OK e NO spariscono. Clic sul cliente = lo mostra sulla mappa.
- "Posizione sconosciuta": indirizzi non trovati, da correggere nella richiesta.
- La sede &egrave; l'indirizzo dei **Dati aziendali**.

**Collegamenti automatici**:
- **Interventi Esterni**: nella finestra della casella, scrivendo il cliente (cognome nome o nome cognome) compaiono le richieste aperte.
  Scegliendone una si compilano "COGNOME NOME - PAESE - TELEFONO" e il tipo, e la casella resta **agganciata** (&#128279;; "Scollega" per toglierla).
  Esito della casella &rarr; richiesta: **?** &rarr; "-" (pallino verde), **NR** &rarr; NR (pallino bianco), **OK** &rarr; OK (sparisce),
  **NO** o casella svuotata &rarr; esito vuoto (torna da organizzare). Una richiesta messa a NO a mano sparisce dalla mappa.
  Lo fa Supabase (trigger), quindi vale anche per gli operatori. "Archivia anno" del planning non riapre le richieste gi&agrave; OK.
- Nel planning (PC, telefono e riquadro Promemoria) **telefono e paese sono link** per tutti, tecnici compresi: chiamata e Google Maps
  (indirizzo completo se la casella &egrave; agganciata; se manca il paese compare &#128205;).
- Planning: nei giorni di **festa** (festivi italiani e santo patrono, 3 ottobre) le righe sono **rosse di default** con la scritta FESTA
  sul giorno (da telefono: pallino rosso sulla linguetta del giorno). &Egrave; solo l'aspetto: non viene salvato nulla, e una riga colorata a mano tiene il suo colore.
- Riquadro **Promemoria clienti**: "tutti inviati" solo se sono davvero stati inviati tutti; altrimenti dice quanti sono da inviare,
  da confermare (?), NR, senza cellulare e gi&agrave; inviati. Le righe con esito **?** o **NR** non contano come "da inviare".
- **Da telefono**: in alto a destra due pulsanti tondi con il numerino: &#128242; promemoria clienti (apre/chiude il riquadro)
  e &#128232; Invia a Telegram. "Archivia anno" si vede solo da PC.
- **Ordini clienti**: un ordine con un **robot** o un **antizanzare** (categoria/attrezzo del listino o descrizione con ROBOT / ZANZAR)
  e SENZA la spunta "senza servizio di installazione" crea da solo la richiesta di **MONTAGGIO** (note "MONTAGGIO ... - ORDINE anno/numero").
  Modificando l'ordine si aggiornano cliente, indirizzo e telefono; ordine annullato, eliminato o con la spunta "senza installazione" messa dopo:
  la richiesta non ancora organizzata viene tolta (se era gi&agrave; organizzata diventa NO).

**Configurazione (una volta)**: Supabase &rarr; SQL Editor &rarr; incolla `supabase/richieste-robot-setup.sql` &rarr; Run.
Finch&eacute; non &egrave; eseguito il planning funziona come prima (senza suggerimenti n&eacute; aggancio).

---

**Indirizzo e posizione (v6.4.0)**: due campi scritti a mano (niente suggerimenti): **Via e civico** e sotto **Paese**, tutti e due obbligatori (il paese non va ripetuto nella via). L'indirizzo completo (link Google Maps, PDF, fumetto sulla mappa) &egrave; l'unione dei due. Sulla mappa dell'Organizzazione la richiesta va al **centro del paese** (OpenStreetMap trova sempre i paesi; pi&ugrave; richieste nello stesso paese si affiancano); le distanze dalla sede sono calcolate dal paese. Il meteo del planning usa il paese (campo Cliente). Il link dell'indirizzo (tabella, fumetto sulla mappa, planning Interventi esterni) apre **Google Maps con l'indirizzo preciso**: &egrave; un link normale, gratis, senza chiavi. Le richieste vecchie posizionate con l'indirizzo si spostano da sole al centro del paese la prima volta che si apre la sezione. Nessun servizio Google a pagamento.

## 8ter. DATI AZIENDALI (SOLO ADMIN)

Dalla Dashboard, card **Dati aziendali** (la vede solo l'admin). Si compilano ragione sociale, indirizzo, telefono, telefono/WhatsApp, e-mail, partita IVA, codice fiscale, codice univoco (SDI), sito web e il **logo** (PNG consigliato; viene rimpicciolito da solo). Sotto c'&egrave; l'anteprima dell'intestazione. **Salva** e i dati valgono per tutti gli utenti: compaiono nell'intestazione di ordini clienti, report vendite e valore macchine, report consumabili e ricambi, storico netti. Senza logo caricato si usa il logo dell'app.

Configurazione: eseguire una volta `supabase/dati-azienda-setup.sql` (crea la tabella `impostazioni_azienda` con i dati attuali; lettura per tutti, modifica solo admin).

---

## 9. GESTIONE UTENTI (SOLO ADMIN)

Percorso: Dashboard &rarr; Gestione Utenti.

- **Aggiungere** un utente: email, password iniziale, **nome e cognome** (per il saluto &quot;Buongiorno, Mario&quot; in Dashboard e il menu utente; facoltativo), ruolo (admin / operatore / **tecnico**) e **iniziali** (usate nelle tabelle movimenti su mobile).
- Il **nome** si salva nella colonna `nome` di `user_roles` (script `supabase/utenti-nome.sql`, da eseguire una volta): si scrive come si vuole (es. Mario Rossi), nel saluto compare solo il primo nome. Nell'elenco utenti il nome sta sopra l'email.
- **Modificare** nome, ruolo e iniziali con &#9997;.
- **Eliminare** un utente con &#128465;. Attenzione: cancella solo il ruolo, l'account resta in Supabase &rarr; Authentication &rarr; Users. Per riusare la stessa email eliminare anche l'account da l&igrave; (o con SQL: `delete from auth.users where lower(email) = lower('email@esempio.it');`).

---

## 10. FUNZIONI AUTOMATICHE DELL'APP

- **Maiuscolo automatico:** tutti i campi di testo vengono salvati in MAIUSCOLO (esclusi email, password e date).
- **Persistenza sessione:** l'app ricorda sezione e scheda quando cambi finestra, fino a refresh manuale o logout.
- **Pop-up novit&agrave;:** quando esce una nuova versione compare una finestra con le novit&agrave;, **una sola volta per utente**. Il "gi&agrave; visto" &egrave; salvato sul dispositivo e nel profilo utente su Supabase, cos&igrave; non ricompare ad ogni login (anche su mobile).
- **Filtri:** tornando in una sezione i filtri ripartono dai valori predefiniti.
- **Aggiornamento automatico (v7.1.0, ogni 2 minuti dalla v7.1.2):** ogni 2 minuti, e ogni volta che si torna sull'app, l'app controlla se su Vercel c'&egrave; una versione nuova (il numero vX.Y.Z di `index.html`, cambiato da `./update-version.sh`). Se l'app era in secondo piano o si sta riaprendo, si ricarica da sola (sezione e scheda restano); se si sta lavorando (finestra aperta o campo in scrittura) compare in alto la barra blu *&Egrave; disponibile la versione... Aggiorna ora*. Funziona solo se la versione &egrave; stata cambiata con `./update-version.sh` prima di `./push-all.sh`.
- **Documenti PDF (tutti nello stesso stile):** ordini clienti, report vendite e valore macchine, report consumabili e ricambi, storico netti del listino. Il PDF si apre in una nuova scheda con in alto il nome del file, **Scarica PDF** (salva il file con il nome giusto, es. &quot;ORDINE 0012-2026 ROSSI MARIO.pdf&quot;, &quot;REPORT RICAMBI NGK.pdf&quot;) e **Stampa**. Su iPhone/iPad ci sono &quot;Scarica PDF&quot; e &quot;Apri il PDF&quot; (da l&igrave; si stampa o si condivide). Niente scritte del browser in alto e in fondo alla pagina. Il fax non compare in nessuna intestazione.

---

## 11. MANUTENZIONE: FILE E COMANDI DA TERMINALE

### 11.1 File principali (cartella `magazzino-app`)
| File | Contenuto |
|------|-----------|
| `index.html` | Struttura delle pagine, dashboard, sezioni, finestre |
| `style.css` | Stili e adattamento mobile |
| `app.js` | Login, navigazione, consumabili, scanner, utenti, pop-up novit&agrave; |
| `ricambi-functions.js` | Tutta la logica dei ricambi stock |
| `listino-functions.js`, `listino.css` | Listino Agrimacch e notifiche (campanella) |
| `fornitori-functions.js`, `fornitori.css` | Cataloghi Fornitori (cartelle Google Drive; ex Listini Fornitori) |
| `daltonici.css` | Colori per daltonici (body.daltonici) |
| `tema.css` | Grafica nuova: colori, carattere Manrope, pulsanti, campi, schede, tabelle (dentro lo schermo, testi a sinistra), finestre |
| `menu.css`, `menu.js`, `logo-bianco.png` | Menu laterale (anche ridotto a icone, per utente), intestazione, menu utente, barra in basso del telefono, &quot;Torna a Ordini Clienti&quot; |
| `icone.js` | Emoji di tutti i testi (anche scritti dal codice) sostituite con icone a linea; tabella emoji &rarr; icona dentro il file |
| `supabase/utenti-nome.sql` | Colonna `nome` di `user_roles` (nome degli utenti per il saluto) |
| `dashboard.css` | Card con le icone a linea (Dashboard e menu interni), icone `agd-i` al posto delle emoji |
| `scrivania.css`, `scrivania.js` | Dashboard vista Scrivania (Da fare, Sezioni, Azioni rapide), saluto, scelta della vista per utente |
| `vai-app.sh`, `vai-grafica.sh` | Solo sul Mac (mai pubblicati): passano tra l'app pubblicata e la copia &quot;grafica-nuova&quot; (capitolo 11.6) |
| `layout-compatto.css`, `layout-compatto.js` | Card compatte e intestazione + barra "Torna a..." ferme in alto (dic 2026). Il CSS deve restare l'**ultimo** caricato in `index.html` |
| `contanti-functions.js`, `contanti.css` | Ordini &rarr; Incasso macchine (contanti, versamenti, situazione, movimenti) |
| `cartellini-functions.js`, `cartellini.css` | Listini Vendite &rarr; Cartellini negozio |
| `azienda-functions.js`, `azienda.css` | Dati aziendali e report incassi per e-mail |
| `anagrafiche-functions.js` | Ricerca clienti EASY (`anaCollega`) usata da ordini, richieste e collaboratori |
| `comuni-cap.json` | Elenco ISTAT dei comuni con CAP (Nuovo cliente in EASY) |
| `macchine-esposizione.js`, `macchine-esposizione-doc.js` | Conto esposizione dei collaboratori (macchine, documenti, scadenze) |
| `macchine-collab-listino.js` | Listino collaboratori |
| `collaboratore.html` | Pagina dei collaboratori (ordini dei collaboratori) |
| `server-functions.js`, `server/` | Archivio sul server aziendale (Prova server, Apri dal server; servizio AGRIDESK Ponte) |
| `NOTE_PROGRAMMATORE_EASY.md` | Cose da chiedere al programmatore di EASY |
| `GUIDA_ORGANIZZAZIONE_INTERVENTI.md` | Guida dell'Organizzazione interventi robot |
| `listini-fornitori-functions.js`, `listini-fornitori.css` | Listini Vendite &rarr; Listini Fornitori (pi&ugrave; fornitori e listini con scadenza, EAN, Collega/Crea) |
| `supabase/listini-fornitori-setup.sql` | Tabelle lf_*, permessi, lf_collega, lf_carica_listino, copia dal vecchio Listino STIHL |
| `supabase/pulizia-vecchio-listino-stihl.sql` | Ricopia gli ultimi collegamenti/EAN e cancella le tabelle e funzioni del vecchio Listino STIHL |
| `interventi-functions.js`, `interventi.css` | Assistenza &rarr; Interventi Esterni (planning, Telegram, archivio, aggancio alle richieste robot) |
| `buoni-functions.js`, `buoni.css` | Ordini &rarr; Buoni Regalo (elenco, numerazione per anno, PDF del buono su mezzo A4) |
| `mezzi-functions.js`, `mezzi.css` | Magazzino &rarr; Magazzino esterno mezzi (ricambi nei furgoni, ricerca per modello, rapportini, Excel, etichette Zebra) |
| `supabase/mezzi-unita.sql` | Ricambi a metri: colonna unita, quantit&agrave; con i decimali (dopo mezzi-setup.sql) |
| `supabase/mezzi-setup.sql` | Tabelle mezzi_* (furgoni, ricambi, giacenze, movimenti, rapportini), funzioni mezzi_puo_gestire() e mezzi_muovi() |
| `google/rapportini-drive.gs`, `supabase/rapportini-drive.ts`, `GUIDA_RAPPORTINI_DRIVE.md` | PDF dei rapportini di intervento su Google Drive |
| `google/buoni-drive.gs`, `supabase/buoni-drive.ts` | PDF dei buoni regalo su Google Drive (script Google + funzione Supabase) |
| `GUIDA_BUONI_DRIVE.md` | Guida di configurazione del salvataggio buoni su Drive |
| `GUIDA_BACKUP_DRIVE.md` | Guida di configurazione del backup giornaliero su Drive (`supabase/backup-dati.ts` + `google/backup-drive.gs`) |
| `vercel.json` | Intestazioni di sicurezza lette da Vercel (v7.9) |
| `richieste-robot-functions.js`, `richieste.css` | Assistenza &rarr; Richieste e Organizzazione interventi robot (tabella, mappa, contenitori, PDF e pulizia di fine anno) |
| `supabase/richieste-robot-setup.sql` | Tabella richieste_robot, aggancio al planning, trigger degli esiti, richieste dagli ordini |
| `supabase/telefonate-setup.sql` | Telefonate TEL: colonne della chiamata, tipo TEL nelle richieste, funzione `intervento_chiamata` |
| `macchine-functions.js`, `macchine.css` | Magazzino &rarr; Inventario Macchine (inventario, quaderno, carico, carico Excel, set, movimenti, correzioni) |
| `macchine-raffica.js` | Inventario Macchine &rarr; Carico a raffica con il lettore, carico iniziale, foglio Codici del lettore, guida |
| `timbro-pagato.png` | Timbro PAGATO stampato sui PDF degli ordini |
| `macchine-report.js` | Inventario Macchine &rarr; schede Report (vendite) e Valore (magazzino), Excel e PDF |
| `ordini-functions.js`, `ordini.css` | Ordini &rarr; Ordini Clienti (commissioni con firma, stampa, correggi lo stato) |
| `ordini-macchine-functions.js`, `ordini-macchine.css` | Ordini &rarr; Ordini Macchine (libro degli ordini ai fornitori per marchio, sezioni prestagionali) |
| `supabase/ordini-macchine-setup.sql` | Tabelle macchine_of_ordini e macchine_of_sezioni, colonna ordine_fornitore_id dei pezzi |
| `supabase/ordini-montaggio.sql` | Colonna montaggio (montata / in scatola) delle righe degli ordini clienti |
| `supabase/promemoria-ordini-macchine.ts`, `google/ordini-macchine.gs` | Telegram delle 19 con i marchi da ordinare (funzione Supabase + script Google) |
| `GUIDA_ORDINI_MACCHINE_TELEGRAM.md` | Guida di configurazione del promemoria Telegram degli ordini macchine |
| `supabase/listino-codice-articolo.sql` | Colonna codice_articolo del listino |
| `supabase/pulizia-prove-ordini-macchine.sql` | Toglie tutte le prove fatte con il marchio PROVA |
| `supabase/` | Script SQL e codice delle funzioni Supabase (notifica-telegram, listini-drive, notifica-interventi, assenze-tecnici) |
| `google/listini-drive.gs` | Script Google dei listini (si incolla su script.google.com) |
| `google/assenze-calendario.gs` | Script Google delle assenze dei tecnici (account agrimacchricambi) |
| `GUIDA_LISTINI_FORNITORI.md` | Guida di configurazione Drive + script + Supabase |
| `google/ordini-drive.gs`, `supabase/ordini-drive.ts` | PDF degli ordini clienti su Google Drive (script Google + funzione Supabase) |
| `GUIDA_ORDINI_DRIVE.md` | Guida di configurazione del salvataggio ordini su Drive |
| `GUIDA_ASSENZE_CALENDARIO.md` | Guida di configurazione assenze: calendario + script + Supabase + Telegram |
| `manifest.json` | Impostazioni per installare l'app sul telefono |
| `VERSION.md` | Storico versioni |
| `push-all.sh`, `update-version.sh`, `start-https-server.sh` | Script di aiuto |

### 11.2 Caricare le modifiche online
```
cd ~/Desktop/magazzino-app
./push-all.sh
```
Lo script mostra i file modificati, chiede conferma, carica su GitHub; Vercel ripubblica in 1-2 minuti.

### 11.3 Cambiare versione
```
cd ~/Desktop/magazzino-app
./update-version.sh
```
Cambia il numero vX.Y.Z e il `?v=` dei file. Va fatto **prima** di `./push-all.sh`: serve per far arrivare la versione nuova ai telefoni (aggiornamento automatico, vedi sezione 10) e, se attivo, per il pop-up novit&agrave;.

### 11.4 Provare l'app in locale (HTTPS)
```
cd ~/Desktop/magazzino-app
bash start-https-server.sh
```
Per fermare il server: **Ctrl + C**.

### 11.5 Certificati locali
`localhost.pem` e `localhost-key.pem` servono solo per il test locale e **non devono finire su GitHub**: sono elencati nel file `.gitignore`. Se risultassero gi&agrave; caricati:
```
cd ~/Desktop/magazzino-app
git ls-files | grep pem
git rm --cached localhost.pem localhost-key.pem
./push-all.sh
```

---

### 11.6 Copia di lavoro &quot;grafica-nuova&quot; (git)
Per lavorare a modifiche grandi senza toccare il sito si usa una copia separata del codice (un &quot;ramo&quot; git).
- `git branch --show-current` dice su quale copia sei: `main` = app pubblicata, `grafica-nuova` = copia di lavoro.
- `./vai-app.sh` torna all'app pubblicata (per una correzione urgente: sistemi, `./push-all.sh`, poi `./vai-grafica.sh`). Le modifiche lasciate a met&agrave; vengono salvate sul Mac prima di cambiare.
- `./vai-grafica.sh` torna alla copia di lavoro.
- Sulla copia di lavoro `./push-all.sh` **salva solo sul Mac** e non pubblica (lo scrive chiaramente).
- Punto di ritorno: `prima-della-grafica-nuova` (stato v8.8.0 prima della grafica). Per vedere com'era: `git log --oneline prima-della-grafica-nuova -1`.
- Quando la copia di lavoro &egrave; pronta: si unisce a `main`, `./update-version.sh`, `./push-all.sh`.

---

## 12. SUPABASE: CHIAVI E SICUREZZA

- L'app usa la nuova **chiave pubblicabile** (`sb_publishable_...`) al posto della vecchia chiave `anon`. &Egrave; pensata per stare nel codice del sito; la sicurezza dei dati dipende dalle regole **RLS** del database.
- Le vecchie chiavi (`anon` / `service_role`) saranno dismesse da Supabase entro fine 2026. Dopo alcuni giorni di funzionamento regolare della nuova chiave si possono disattivare da: *Supabase &rarr; Project Settings &rarr; API Keys &rarr; Legacy API Keys*.
- **Mai** inserire nel codice la chiave segreta (`sb_secret_...` / `service_role`).
- Controllo periodico consigliato: *Supabase &rarr; Advisors &rarr; Security*.
- Librerie esterne usate: supabase-js v2, SheetJS 0.20.1 (Excel), html5-qrcode 2.3.8 (scanner).

---

## 13. REGOLE PER CHI MODIFICA IL CODICE

- **Niente emoji diretti**: usare i codici HTML (es. `&#128230;`).
- **Accenti italiani con codici HTML** (`&agrave; &egrave; &ograve; &ugrave;`) per evitare caratteri corrotti.
- Controllare sempre lo **z-index** quando si aggiungono finestre sovrapposte. Valori in uso: barre interne alle sezioni 50 o meno, barra &quot;Torna a...&quot; 99, intestazione (con il menu utente) 100, barra in basso del telefono 150, menu laterale 200, badge versione 999, menu a scomparsa 1090/1100, finestre 10000.
- **Icone nuove:** nell'interfaccia statica usare le icone a linea (`<span class="agd-i">` con l'SVG, come gli esempi in `index.html`) invece delle emoji. Se un titolo o un pulsante viene riscritto dal JavaScript, l'icona va messa anche nel JavaScript (altrimenti torna l'emoji).
- **Ordine dei CSS** in `index.html`: ... `contanti.css`, `tema.css`, `menu.css`, `dashboard.css`, `scrivania.css`, `daltonici.css`, `layout-compatto.css` (ultimo).
- Una voce nuova in Dashboard va aggiunta anche al menu laterale (`<aside id="agd-menu">`, con `data-card` = id della card) e, se serve, a `AGD_GRUPPI` in `menu.js` (quale voce evidenziare).
- Un elemento nuovo che deve restare fermo in alto dentro una sezione (`position: sticky`) va messo con `top: var(--agd-barre-h)`, non `top: 0`, altrimenti finisce sotto l'intestazione.
- Fornire e sostituire **file completi**, non frammenti.
- Il deploy &egrave; su **Vercel**; il database &egrave; **Supabase**.
- Dopo una modifica: provare in locale, poi `./push-all.sh`.

---

## 14. PROBLEMI COMUNI E SOLUZIONI

| Problema | Soluzione |
|----------|-----------|
| Non vedo le ultime modifiche | Dalla v7.1.0 l'app si aggiorna da sola: entro 2-3 minuti dal push compare la barra blu "Aggiorna ora" (o si ricarica tornando sull'app). Se non succede: controlla di aver fatto `./update-version.sh` prima di `./push-all.sh`, poi aggiorna la pagina a mano |
| Il pop-up novit&agrave; ricompare | Aggiorna all'ultima versione; se persiste, controlla di aver caricato `app.js` e `index.html` aggiornati |
| Login non funziona | Verifica email/password; controlla su Supabase che l'utente esista e sia confermato |
| Scanner non parte | Consenti la fotocamera nelle impostazioni del browser; usa HTTPS |
| L'import Excel rifiuta il file | Controlla formato .xlsx, massimo 100 righe, colonne A, B, D, E compilate |
| Caratteri strani (&Atilde;...) | Sostituire accenti ed emoji con codici HTML |
| Un report sembra vuoto | Allarga il periodo o lascia vuoti i campi Da/A |
| Un'azione d&agrave; errore sui dati | Premi F12 per aprire la Console e leggi il dettaglio |
| Telegram non riceve le notifiche | Campanella &rarr; *Prova Telegram* (admin): il messaggio d'errore dice cosa manca (funzione, &quot;Verify JWT&quot; spento, secrets) |
| "Invia a Telegram" d&agrave; errore | Finestra Tecnici &rarr; *Prova Telegram* (admin): l'errore dice cosa manca (funzione `notifica-interventi`, secrets `TELEGRAM_BOT_TOKEN_INTERVENTI` / `TELEGRAM_CHAT_ID_INTERVENTI`) |
| Non arrivano gli avvisi delle assenze | Apps Script &rarr; esegui `controllaAdesso` e leggi il log (una riga per evento). Vedi `GUIDA_ASSENZE_CALENDARIO.md` |
| Email gi&agrave; registrata creando un utente | L'account &egrave; ancora in Supabase &rarr; Authentication &rarr; Users: eliminarlo da l&igrave; |
| Inventario Macchine: &quot;Errore caricamento&quot; | Eseguire `supabase/inventario-macchine-setup.sql` su Supabase |
| Ordini Clienti: &quot;Errore caricamento ordini&quot; | Eseguire `supabase/ordini-clienti-setup.sql` su Supabase |
| PDF ordine non salvato su Drive | Pulsante *Prova Drive* (admin): il messaggio dice cosa manca. Vedi `GUIDA_ORDINI_DRIVE.md` |
| Un utente non vede una voce nel menu laterale | Il menu mostra solo le voci delle card che l'utente vede in Dashboard: controlla il ruolo in Gestione Utenti |
| Il menu laterale &egrave; ridotto e non lo volevo | Menu utente &rarr; *Menu laterale ridotto* (o il pulsante in cima al menu). Nei listini, sotto i 1300 pixel, si riduce da solo |
| Voglio tornare alla grafica di prima | Capitolo 4.1, ultimo punto, o capitolo 11.6 (punto di ritorno git) |
| La campanella non si aggiorna da sola | Controlla di aver eseguito `listino-notifiche-setup.sql` (attiva il tempo reale); riaprendo l'app il conteggio si aggiorna comunque |

---

## 15. STORICO MODIFICHE PRINCIPALI

- **3 dicembre 2026 (dopo la v8.9.1)** - `icone.js` esteso a **tutti i testi**: emoji anche in etichette, badge, messaggi e guide diventano icone a linea; emoji tolte dai suggerimenti dei campi.
- **3 dicembre 2026 (dopo la v8.9.0)** - Nome degli utenti in Gestione Utenti (saluto &quot;Buongiorno, Mario&quot;, script `supabase/utenti-nome.sql`); `icone.js` (icone al posto delle emoji anche in titoli e pulsanti scritti dal codice); campanella e mappamondo con icone a linea, ruolo senza emoji; barre a tutta larghezza; Richieste interventi robot a schede da telefono; pulsanti di scelta senza testo tagliato.
- **dic 2026 (correzioni conto esposizione)** - Nuovo documento: la matricola scelta e le righe libere (descrizione e quantit&agrave;) non si perdono pi&ugrave; aggiungendo altre righe. Nel documento, sulle macchine in esposizione, **cambia matricola**: la macchina giusta va in esposizione con la stessa data, quella sbagliata torna disponibile in casa (tutto nello storico). **Vedi documento** mostra il documento dentro l'app senza scaricarlo; da l&igrave; resta *PDF / Stampa*.
- **dic 2026 (sconto merce)** - Macchine **in sconto merce** (date gratis dal fornitore): nella finestra dell'ordine al fornitore, su una riga dei modelli per il magazzino, la casella *sconto merce*. Arrivano con **netto 0** (non pesano nel valore di magazzino) e nel quaderno hanno il **quadratino verde con il buco bianco**; passando sopra c'&egrave; *IN SCONTO MERCE*. Nel libro ordini l'etichetta *sconto merce*. Si pu&ograve; segnare anche dopo, dalla finestra della macchina. Script `supabase/macchine-sconto-merce.sql`.
- **v8.10.0 (dic 2026)** - **Ordini Ricambi** (Ordini &rarr; Ordini Ricambi): libro ordini per fornitore, programmi, PDF/Excel con colonne e precodice per fornitore, arrivo merce con carico automatico, proposte sotto soglia da confermare, programma da Excel, Excel per fornitore. Consumabili &rarr; *Consumabili e Ricambi*, Ricambi Stock &rarr; *Scorte*. Telegram dei magazzini e dei furgoni sul gruppo ricambi. Dettagli nel capitolo *Ordini Ricambi* in fondo.
- **v8.9.0 (3 dicembre 2026)** - Pubblicata la grafica nuova (dettagli nella voce seguente e nel capitolo 4.1).
- **3 dicembre 2026 - Grafica nuova (copia &quot;grafica-nuova&quot;)** - Tema da gestionale (Manrope, verde scuro, tabelle dentro lo schermo e allineate a sinistra), menu laterale con menu ridotto per utente (e automatico nei listini sotto 1300 px), menu utente (vista, menu ridotto, daltonici, esci), Dashboard Classica con icone a linea e vista **Scrivania** (Da fare, Sezioni, Azioni rapide), icone al posto delle emoji in titoli, schede e pulsanti, telefono con intestazione verde e barra in basso, &quot;Torna a Ordini Clienti&quot;, disponibilit&agrave; del listino sotto il modello. Dettagli nel capitolo 4.1.

- **3 dicembre 2026 (dopo la v8.7.7)** - **Layout compatto**: card pi&ugrave; piccole in Dashboard e in tutti i menu (pi&ugrave; card per riga), intestazione e barra "Torna a..." ferme in alto mentre si scorre (`layout-compatto.css`, `layout-compatto.js`). Inventario Macchine: tolto per tutti il pulsante **Nuova voce** in alto (resta il + nel Quaderno), **Carico pi&ugrave; modelli** si chiama **Carico**; Carico macchine e Carico a raffica restano solo per l'admin. Manuale aggiornato (intestazione, indice, struttura, dashboard, file).
- **v8.6.x - v8.7.7 (fine novembre / 2 dicembre 2026)** - Conto esposizione e collaboratori (fasi A-D, vedi capitoli in fondo), anagrafiche clienti da EASY, velocit&agrave; di caricamento.

- **v7.8.0 (nov 2026)** - Listini Fornitori: **Carica file anche da PDF** di testo; colonna **EAN** facoltativa nel caricamento; prezzo cliente **pubblico consigliato** in alternativa al ricarico; **Esiste gi&agrave;?** su Crea e proposta di collegamento per gli articoli creati a mano; colonna **Modello**. Ordini Clienti: articoli **dai listini fornitori** (creati e collegati al volo). Ordini Fornitore: **ordina come set**. Ordini Clienti: **consegnato subito** e **data di consegna** sul PDF. Richieste robot: &quot;Nascondi OK e NO&quot;.
- **v7.9.0 (nov 2026)** - Sicurezza: verifica in due passaggi per gli admin, uscita automatica da PC dopo 60 minuti, intestazioni di sicurezza (`vercel.json`), backup giornaliero su Drive (14 giorni).
- **v7.9.1 (nov 2026)** - Verifica in due passaggi obbligatoria anche per gli **operatori** (i tecnici no).
- **v7.10.0 (nov 2026)** - Inventario Macchine: nuova scheda **Situazione** (consegnati, impegnati, prenotati, liberi per marchio, tipologia e modello; Excel e PDF).
- **v7.10.1 (nov 2026)** - Set: la **matricola** letta sulla scatola del set (carico a raffica, Carico macchine, Carico Excel) va alla **macchina del set** (`macComponentePrincipale`: il componente il cui modello &egrave; nel nome del set, es. ASA20 in SETASA20; altrimenti il pi&ugrave; caro). Le matricole degli altri pezzi (batteria, caricatore) si scrivono dal quaderno.
- **v7.10.2 (nov 2026)** - Set: nella scheda **Set** si sceglie con il pallino &quot;matricola&quot; quale pezzo &egrave; la **macchina** (colonna `macchine_composizione.principale`, script `supabase/set-matricola-principale.sql`). Se non &egrave; scelto, l'app propone: esclusi batterie e caricatori, prima il modello nel nome del set, poi le lettere del modello (SETGTA26 &rarr; GTA20), poi il pi&ugrave; caro.
- **v7.11.0 (nov 2026)** - Buoni: scelta **Buono regalo / Buono spesa** (colonna `buoni_regalo.tipo`, script `supabase/buoni-tipo.sql`). Il buono spesa ha grafica propria (blu e oro, borsa della spesa, frase &quot;Da utilizzare per i tuoi acquisti nel nostro negozio&quot; al posto della dedica). Stessa numerazione. Cambiando il tipo e salvando, il PDF su Drive viene rifatto con il nome nuovo (BUONO SPESA ... / BUONO REGALO ...) e il vecchio va nel cestino; stessa cartella BUONI REGALO / anno. Nell'elenco l'icona &#127873; / &#128722; accanto al numero; la ricerca trova &quot;spesa&quot; o &quot;regalo&quot;.
- **v7.11.1 (nov 2026)** - Buoni: buono spesa in **verde chiaro** istituzionale e oro; tutto il buono in **Roboto Mono** (niente pi&ugrave; Kalam/Arial). **Pagato con** obbligatorio (contanti, POS / carta, bonifico, assegno, omaggio, altro; colonna `buoni_regalo.pagamento`, script `supabase/buoni-pagamento.sql`): si vede nell'elenco e sulla copia per il negozio, mai sul buono del cliente. Filtro **regalo / spesa**, riepilogo (da usare, in scadenza, utilizzati, scaduti non usati, con i totali in euro, secondo tipo e anno scelti) e **Excel** dei buoni filtrati.
- **v7.11.2 (nov 2026)** - Buoni: il PDF ha **due pagine**: pagina 1 il buono del cliente (met&agrave; alta del foglio), pagina 2 la **copia per il negozio** (con pagamento e firma del cliente). Le condizioni ("il buono non &egrave; convertibile...") sono nella fascia verde a sinistra; il riquadro **timbro e firma** &egrave; molto pi&ugrave; grande. La card nel menu Ordini si chiama ora **Buoni**. Buono spesa su **fondo bianco** (scritte e dettagli verdi, striscia oro).
- **v7.11.3 (nov 2026)** - Buoni **spesi a pi&ugrave; riprese**: nella finestra del buono il riquadro *Spese del cliente* mostra Valore / Speso / **Residuo**, l'elenco delle spese (data, importo, note, operatore, con &#10006; per toglierne una) e il modulo **Registra spesa** (data, quanto ha speso, note). Non si pu&ograve; spendere pi&ugrave; del residuo. A residuo zero il buono diventa **Utilizzato**; il pulsante *Speso tutto* registra il residuo intero di oggi. Nell'elenco la colonna VALORE mostra il residuo ("residuo su &euro; ...") e lo stato "usato in parte"; riepilogo con *Usati del tutto* e *Gi&agrave; speso dai clienti*; l'Excel ha SPESO, RESIDUO e SPESE. La copia per il negozio (pagina 2 del PDF, rifatta su Drive a ogni spesa) elenca le spese e il residuo. Colonna `buoni_regalo.utilizzi` (jsonb): script `supabase/buoni-utilizzi.sql`. Tolta la linea "taglia qui".
- **v7.11.4 (nov 2026)** - Ordini clienti: **pi&ugrave; acconti, ognuno con data, importo e metodo**, e **data del saldo** quando si segna Pagato (nel modulo e dal dettaglio). Dettaglio e PDF elencano gli acconti con la data. Script `supabase/ordini-acconti.sql`.
- **v7.11.5 (nov 2026)** - Ordini Fornitore: **sposta righe** in un altro ordine o sezione (es. da ORDINI NORMALE a un prestagionale). Nella finestra della riga di un ordine fatto si spuntano le macchine non ancora arrivate, si sceglie in **Sposta le spuntate in** un ordine in corso dello stesso marchio o *Nuovo ordine in ...* (stessa data e iniziali, consegna da scrivere con modifica) e si preme **Sposta**: clienti e stato non cambiano, movimento nel registro, l'ordine rimasto vuoto si elimina. L'ordine intero si sposta gi&agrave; con *modifica* &rarr; Sezione. Guida &quot;i&quot; punto 4ter.
- **v7.11.6 (nov 2026)** - Ordini Fornitore: le righe **ancora da ordinare** si spostano da ORDINI NORMALE in una **sezione** (es. PRESTAGIONALE) e viceversa: in *Da ordinare* si spuntano, **Sposta le spuntate in** &rarr; sezione &rarr; **Sposta**. Ogni sezione ha il suo blocco *Da ordinare* (numero sul nome della sezione) con *Segna come ordinate* (propone quella sezione) e *Aggiungi riga*. Restano DA ORDINARE; i nuovi da ordinare dei clienti arrivano sempre in ORDINI NORMALE. Colonna `macchine_pezzi.sezione_da_ordinare` (svuotata quando si ordinano; sezione eliminata = tornano in ORDINI NORMALE): script `supabase/ordini-fornitore-da-ordinare.sql`.
- **v7.11.7 (nov 2026)** - Ordini clienti: metodo di pagamento **FINANZIAMENTO** (pagamento dell'ordine, acconti e saldo). PDF dell'ordine: colonne dei dati cliente fisse, l'**e-mail lunga** non esce pi&ugrave; dal foglio (va a capo e si rimpicciolisce). **Riga libera**: quantit&agrave; **0** se non la scrivi, per usarla come riga di solo testo (nel PDF la quantit&agrave; resta vuota); script `supabase/ordini-riga-testo.sql`.
- **v8.1.0 (nov 2026)** - Nuova sezione **Magazzino esterno mezzi** (admin e operatori; i tecnici no): ricambi nei furgoni CITROEN e FORD, ricerca per modello, rapportini di intervento con PDF su Drive (manodopera 40 &euro; + IVA all'ora, uscita, totale; tecnico solo nell'app), carico e rettifica, Excel con unione dei codici doppi, avvisi sotto soglia (campanella + Telegram), etichette Zebra 50 x 20 mm. Dati del cliente presi dalla **richiesta di intervento** (con tecnico e data dal planning). Script `supabase/mezzi-setup.sql`, funzione `rapportini-drive`, `notifica-telegram` aggiornata.
- **v8.1.1 (nov 2026)** - Magazzino esterno mezzi: ricambi per **tutte le marche** (marca TUTTE) e ricambi **a metri** con i decimali (es. cavo perimetrale); script `supabase/mezzi-unita.sql`.
- **v8.2.0 (nov 2026)** - Interventi esterni: **furgone per tecnico** per giorno e mezza giornata (admin e operatori), mai lo stesso furgone a due tecnici insieme, avviso ricambi sotto scorta, ricambi compatibili con i modelli scritti negli interventi, furgone nel messaggio Telegram. Script `supabase/interventi-furgoni.sql`, funzione `notifica-interventi` aggiornata.
- **v8.3.0 (nov 2026)** - Rapportini: **diritto di uscita automatico** per comune (zone 45 / 65 &euro; IVA compresa), zone modificabili dall'admin in Dati aziendali. Script `supabase/azienda-uscita.sql`. Ordini Fornitore: **inserimento veloce** di pi&ugrave; righe insieme (es. "5 HRM1500", una per riga) nella finestra dell'ordine; ordini fatti **dal pi&ugrave; vecchio al pi&ugrave; recente** e le macchine **da ordinare in fondo**. Corretto l'avviso "aggiunta alla bozza ordine" (e quello del rapportino) che restava sempre visibile.
- **v8.4.0 (nov 2026)** - Interventi esterni: pulsante **Crea rapportino** nella finestra del cliente: apre il rapportino del Magazzino esterno mezzi gi&agrave; compilato (cliente, indirizzo, telefono, data, tecnico, uscita).
- **v8.4.1 (nov 2026)** - Grafica: la scheda **Conto esposizione** (Magazzino) non spagina pi&ugrave; su smartphone; la sezione Contanti si chiama **Incasso macchine**, con **Situazione** e **Movimenti** apribili e chiusi di default; nuvoletta della versione scritta "V 8.4.1" e sempre dentro lo schermo.
- **v8.5.0 (nov 2026)** - **Report incassi macchine per e-mail**: il luned&igrave; alle 6:00 il report della settimana appena finita (luned&igrave;-domenica, con le fiere: battute degli ordini clienti giorno per giorno, acconti e saldi senza distinzione, totali per tipo di pagamento), il primo del mese alle 6:00 quello del mese prima (per operatore che ha fatto l'ordine: ordini saldati nel mese per data del saldo, macchine, totale dell'ordine intero; annullati esclusi). Allegati PDF ed Excel. Destinatari e invio a mano in **Dati aziendali &gt; Report incassi macchine**. Script `supabase/report-incassi.sql`, Edge Function `report-incassi` (secret `REPORT_SCRIPT_KEY`, Verify JWT spento), script Google `google/report-incassi.gs` (attivatore ogni 5 minuti).
- **v8.5.1 (nov 2026)** - Verifica in due passaggi: il **QR lo disegna l'app** (PNG nero su bianco) perch&eacute; quello di Supabase su alcuni telefoni con modalit&agrave; scura forzata restava vuoto; pulsante **Copia codice** per la chiave; finestra leggibile sugli schermi piccoli; l'app resta sempre chiara (`color-scheme: light only`). Report settimanale: colonna **Ricevuto da** (iniziali di chi ha preso contanti o assegni, vuota per gli altri pagamenti) al posto dell'operatore dell'ordine; nomi lunghi dei clienti a capo.
- **v8.5.2 (nov 2026)** - Richieste di intervento: il paese si aggiunge all'indirizzo per Google Maps confrontando le **parole intere** (prima "VIA MIRANESE" sembrava contenere il paese "MIRA", "VIA NOALESE" il paese "NOALE": il paese veniva tolto e Maps cercava la via senza paese). Nel planning il nome del paese apre l'indirizzo completo solo se la riga &egrave; agganciata a una richiesta (&#128279;); senza aggancio apre il paese.
- **v8.6.0 (nov 2026)** - **Archivio sul server aziendale** (C:\AGRIDESK, Windows Server): servizio **AGRIDESK Ponte** (Node.js + WinSW, `server/ponte.mjs`, `server/AgrideskPonte.xml`, `server/config.json` mai su GitHub). Copia i PDF di ordini, buoni e rapportini (coda `server_coda` + bucket privato `archivio-coda`, riempita da ordini-drive / buoni-drive / rapportini-drive), sposta in `_CESTINO\<data>` quelli cancellati o rinominati, fa il **backup notturno** in `BACKUP AGRIDESK\<data>` (14 giorni, funzione backup-dati). Ogni mattina (pg_cron 6:00 UTC) **un messaggio Telegram** nel gruppo AGRIDESK sistema: backup OK / errori / non arrivato, ponte spento, PDF bloccati (Edge Function `server-ponte`, secret `PONTE_KEY`, `SERVER_CHAT_ID`). Nell'app: **Prova server** al posto di Prova Drive, **PDF archiviato** con **Apri dal server** (sportello del ponte sulla porta 8787, solo rete aziendale e solo utenti loggati; da fuori si usa Stampa / PDF). Script `supabase/server-archivio.sql`, `-2.sql` (con la chiave PONTE_KEY), `-3.sql`. Drive resta acceso in parallelo finch&eacute; non lo spegniamo.
- **Ponte 1.2.1 (dic 2026)** - Se il PDF sul server e' bloccato (antivirus o PDF aperto su un PC) il ponte riprova per qualche secondo e lo sostituisce in un colpo solo; server-ponte chiude le copie vecchie dello stesso PDF rimaste in coda. Per far ripartire la coda bloccata: `supabase/server-riprova-coda.sql`. Se succede spesso: esclusione di C:\AGRIDESK nell'antivirus (ESET).
- **v8.5.0 (nov 2026)** - Magazzino esterno mezzi aperto a **operatori** (tutto) e **tecnici** (cerca, quantit&agrave; in sola lettura, rapportini). Script `supabase/mezzi-ruoli.sql`, funzione `rapportini-drive` aggiornata.
- **v8.5.1 (nov 2026)** - Logout e uscita per inattivit&agrave; chiudono **solo il browser in uso**: prima Supabase chiudeva la sessione dell'utente anche sugli altri dispositivi (altro PC, telefono), che si trovavano scollegati prima dei 60 minuti.
- **v8.6.0 (nov 2026)** - Magazzino esterno mezzi: **Inventario** dei furgoni dal telefono (primo carico / conta), con bozza condivisa, ricambi non in elenco e conferma che aggiorna le quantit&agrave;. Script `supabase/mezzi-inventario.sql`.
- **v8.7.0 (nov 2026)** - Magazzino esterno mezzi: Excel che riconosce i **codici cambiati** (colonna CODICE PRECEDENTE) e, se lo si sceglie, toglie i ricambi non pi&ugrave; nel file; ricambi **senza scorta** (solo per i rapportini, non si contano). Script `supabase/mezzi-senza-scorta.sql`.
- **v8.7.1 (nov 2026)** - Magazzino esterno mezzi: l'Excel scaricato ha la **prima riga bloccata** e le colonne CODICE A BARRE e CODICE GESTIONALE **in fondo** (il caricamento riconosce le colonne dal titolo, l'ordine non conta).
- **v8.7.2 (nov 2026)** - Excel del Magazzino esterno mezzi senza le colonne CODICE EAN e CODICE EASY.
- **v8.7.3 (nov 2026)** - Etichette Zebra: il rotolo esce dal lato corto (20 mm sotto la testina, 50 di lunghezza), quindi il PDF ha pagine **20 x 50 mm** con l'etichetta girata di 90 gradi e disegnata alla risoluzione della stampante (203 dpi). Prima la stampa usciva tagliata. Nel driver: larghezza 20 mm, altezza 50 mm; stampa al 100%, margini nessuno.
- **v8.7.4 (nov 2026)** - Etichette: il PDF si apre **direttamente nel lettore PDF** del browser (stampa con l'icona della stampante del lettore o Ctrl+P). Il pulsante verde *Stampa* della pagina dei PDF stampava la pagina e non il PDF, e sulla Zebra usciva solo un angolo.
- **v8.7.5 (nov 2026)** - Magazzino esterno mezzi, Cerca: pulsante &#128247; accanto alla ricerca per leggere il **codice a barre con la fotocamera** del telefono (trova anche il codice precedente).
- **v8.8.0 (nov 2026)** - Inventario Macchine: **Carico pi&ugrave; modelli** insieme cercando per descrizione (quantit&agrave;, netto e matricole per riga, un solo Carica tutto).
- **v8.8.1 (nov 2026)** - Carico pi&ugrave; modelli: finestra a tutto schermo, ultimo modello in cima, un campo matricola per pezzo e **codice a barre** del modello modificabile dal carico (o letto nella ricerca).
- **v8.8.2 (nov 2026)** - Articoli rinominati o modificati: Inventario Macchine, Ordini Fornitore, Ordini e Carico a raffica **rileggono gli articoli del listino ogni volta che si aprono** (prima tenevano la copia del primo caricamento e mostravano il nome vecchio). Se un collega modifica un articolo mentre l'Inventario Macchine &egrave; aperto, si aggiorna da solo; dopo aver salvato un articolo l'inventario si ridisegna subito.
- **v8.8.3 (nov 2026)** - Listino Vendite, Import Excel: un articolo **rinominato nel file** (marchio, modello o note cambiati) viene riconosciuto dal suo **codice a barre o codice articolo** e rinominato (prima ne nasceva uno nuovo e il vecchio finiva nei cancellati, con le macchine dell'inventario attaccate al vecchio). Anteprima con *Rinominati* e **avviso rosso** se un articolo che va nei cancellati ha macchine in Inventario Macchine (in casa, ordinate o da ordinare), con conferma in pi&ugrave; prima dell'import.
- **v8.9.0 (nov 2026)** - Listino Vendite &rarr; Articoli cancellati: pulsante **Elimina per sempre** (solo admin). Toglie l'articolo e il suo storico dei netti, non si pu&ograve; annullare. Non elimina gli articoli che hanno macchine in Inventario Macchine (anche consegnate) o che sono componenti di un set; le righe degli ordini clienti e i Listini Fornitori collegati restano, senza collegamento. Script `supabase/listino-elimina-definitivo.sql`.
- **v8.9.1 (nov 2026)** - Inventario Macchine: gli articoli **cancellati nel listino che hanno ancora macchine** (es. rinominati nell'Excel prima della v8.8.3) ora si vedono anche nell'Inventario, con l'etichetta rossa *cancellato nel listino*. L'admin ha **&#128256; Sposta su...** (anche in Listino &rarr; Articoli cancellati): sceglie l'articolo giusto e ci passano macchine, ordini dei clienti, storico dei netti, movimenti e codice a barre; poi il vecchio viene eliminato. Non serve rifare il carico. Script `supabase/listino-sposta-articolo.sql`.
- **v7.7.0 (nov 2026)** - Listini Fornitori: **Proponi collegamenti** (coppie per codice a barre, codice articolo o modello, con i prezzi dei due listini; anche dopo i caricamenti).
- **v7.6.0 (nov 2026)** - Ordini clienti: **Documento** obbligatorio (Scontrino / Fattura) prima delle Note, nel dettaglio e nel PDF (colonna `documento`, `supabase/ordini-documento.sql`). PDF di ordini e report con caratteri pi&ugrave; grandi; ragione sociale in MAIUSCOLO nell'intestazione.
- **v7.5.2 (nov 2026)** - La card Ordini Macchine si chiama **Ordini Fornitore**.
- **v7.5.1 (nov 2026)** - Ordini Macchine: **Aggiungi riga** in Da ordinare (macchine per il magazzino da ordinare insieme alle altre).
- **v7.5.0 (nov 2026)** - Ordini Macchine: macchine in pi&ugrave; per il magazzino (quante oltre le richieste, Nuovo ordine in ORDINI NORMALE, Aggiungi a una riga) e **Carica Excel** nelle sezioni (un ordine per mese di consegna).
- **v7.4.1 (nov 2026)** - **Colori per daltonici** (occhio in alto, per utente). Sessione: niente pi&ugrave; uscite al login quando la rete non &egrave; ancora pronta al ritorno sull'app.
- **v7.4.0 (nov 2026)** - Aperti agli **operatori**: Ordini Macchine, Listini Fornitori (consultazione, Collega/Crea, avvisi scadenze), Montata / in scatola, Arrivata al posto di.
- **v7.3.3 (nov 2026)** - Inventario Macchine: colonna **Venduti** dell'anno solare (consegnate quest'anno + in casa assegnate).
- **v7.3.2 (nov 2026)** - Listini Fornitori: avvisi dei listini in scadenza (7 giorni prima) e scaduti in Dashboard e Listini Vendite, pallino sulle card; avviso su Collega se il codice articolo &egrave; diverso; filtro degli articoli collegati fuori listino.
- **v7.3.1 (nov 2026)** - Tolto il vecchio **Listino STIHL** (card, sezione, file `stihl-functions.js` / `stihl.css`, tabelle `stihl_*` su Supabase): STIHL si gestisce solo da Listini Fornitori. Collegamenti ed EAN tenuti.
- **v7.3.0 (nov 2026)** - Nuova card **Listini Vendite &rarr; Listini Fornitori** (admin e operatori; i tecnici no): pi&ugrave; fornitori, pi&ugrave; listini per fornitore con scadenza (es. STIHL OPG e OPM), stesso codice con i prezzi di ogni listino, sostituzione per intero di un listino con un file nuovo, EAN e collegamenti per codice. Dati copiati dal Listino STIHL, che resta come &quot;vecchio&quot;. La sezione PDF su Drive diventa **Cataloghi Fornitori**.

- **v7.2.0 (nov 2026)** - Menu riordinati: card in ordine alfabetico, Vendite diventa **Listini Vendite** (Listino Vendite rinominato **Listino Agrimacch**), Ordini Clienti e Buoni Regalo spostati in **Ordini**. Nuova card **Ordini &rarr; Ordini Macchine** (solo admin): libro degli ordini ai fornitori per marchio con ORDINI NORMALE e sezioni prestagionali, ordini con data + iniziali e consegna prevista, macchine in arrivo libere prese dagli ordini clienti (&quot;In arrivo&quot;). Nel quaderno le ordinate sono bianche con l'angolino verde. Al carico la macchina va a chi ha ordinato per primo. Ordini clienti: **Correggi lo stato** (admin e operatori).

- **v7.1.1 - v7.1.3 (nov 2026)** - Controllo della versione nuova ogni 2 minuti (prima 5); scritta &quot;Cosa ci siamo detti io e il cliente&quot; nella finestra della telefonata; prove dell'aggiornamento automatico.
- **v7.1.0 (nov 2026)** - Aggiornamento automatico dell'app dopo una pubblicazione. Planning: esito NR non va pi&ugrave; su Telegram (resta in attesa come "?"), finestra con data/cliente/note della richiesta per i tecnici, nuovo tipo **TEL** (telefonata con OK + note e Telegram automatico, o NR con data e ora). Richieste robot: intestazioni davvero bloccate, richieste OK nascoste di default, tipo TEL con contenitore "Da telefonare" nell'Organizzazione.
- **v7.0.0 - v7.0.4 (nov 2026)** - Inventario Macchine: **Carico a raffica** con il lettore (pi&ugrave; modelli insieme, memoria del lettore, carico iniziale, foglio Codici del lettore, guida &quot;i&quot;), articoli creati direttamente dal carico. Nuovo **Listino STIHL** (file OPG/OPM, ricarico 30%, prezzo cliente arrotondato, EAN dal Superlistino, Collega/Crea solo admin, operatori in consultazione). Ordini clienti: **Elimina ordine** (solo admin, senza tracce), **acconto, pagato e metodi di pagamento** con timbro PAGATO nel PDF, logo e data pi&ugrave; grandi nei documenti, tolta la scritta sulla fattura.
- **v6.4.1 - v6.4.3 (nov 2026)** - Mappa spostata in Organizzazione interventi, tasti rapidi, scadenze promo, scheda **Correzioni** dell'Inventario Macchine (solo admin).
- **v6.4.0 (nov 2026)** - Richieste robot: indirizzo a mano, paese obbligatorio, mappa per paese. **Codice a barre per modello** nel Listino Agrimacch (non visibile in tabella, usato da ricerca e carico), colonna CODICE A BARRE negli Excel del listino e del Carico Excel, **carico macchine con il lettore di codici a barre** collegato al PC.
- **v6.3.0 (nov 2026)** - La card Tecnici diventa **ASSISTENZA**. Nuove sezioni **Richieste interventi robot** (tabella come il foglio Excel, urgenze con scadenze, suggerimenti indirizzo, PDF e pulizia di fine anno) e **Organizzazione interventi robot** (mappa OpenStreetMap con pallini colorati, contenitori per distanza e urgenza). Planning agganciato alle richieste (esiti automatici), telefono e paese cliccabili. Ordini di robot/antizanzare con installazione = richiesta di montaggio automatica. Planning: festivi e santo patrono (3 ottobre) in rosso. Aperte agli operatori anche Inventario Macchine e Ordini Clienti.
- **v6.0.0 (ott 2026)** - Nuova sezione **Tecnici &rarr; Interventi Esterni**: planning settimanale (4 righe mattina + 4 pomeriggio per tecnico), colori con pennello, tecnici per settimana, tempo reale; ruolo utente **Tecnico** (sola lettura, solo questa sezione); riepilogo Telegram con il pulsante "Invia a Telegram"; assenze lette da Google Calendar con conferma su Telegram e colorazione automatica; archivio di fine anno in Excel.
- **v4.10.0 (ott 2026)** - Listini Fornitori: PDF su Google Drive letti in automatico dall'app (fornitori, marchi, pi&ugrave; recenti e archivio), guida in app, avvisi Telegram dei file nuovi o aggiornati.
- **v4.9.5 (ott 2026)** - Promemoria ordini: notifiche (app e Telegram) per consumabili sotto soglia o esauriti e ricambi esauriti; filtri che restano dopo carico/scarico; ordinamento per codice articolo; finestre con pulsanti sempre visibili; prezzo "No promo" da mobile; pulsante "Dashboard" accanto a "Torna a Magazzino/Vendite".
- **v4.9.0 (ott 2026)** - Notifiche delle modifiche al listino: campanella in app con avvisi in tempo reale e messaggi Telegram.
- **v4.8.0 (ott 2026)** - Listino Agrimacch completo (import Excel, storico netti, articoli cancellati), aperto anche agli operatori.
- **v4.7.5 (2026)** - Pop-up novit&agrave; non ricompare pi&ugrave; ad ogni login su mobile; passaggio alla nuova chiave pubblicabile Supabase; password non pi&ugrave; salvata nel browser; nuova Dashboard con categorie **Magazzino** e **Vendite**; correzione ripristino scheda Ricambi dopo refresh; spegnimento fotocamera uscendo dallo Scanner.
- **v4.7.0 (gen 2026)** - Aggiornamenti 2026.
- **v4.5.x (dic 2025)** - Aggiornamenti vari, sicurezza e login.
- **v4.3.6 (nov 2025)** - Gestione utenti e pulsanti azioni in griglia.
- **v1.0.0 (gen 2025)** - Prima versione.

Storico completo in `VERSION.md`.
---

## Cartellini negozio (v8.3.0)

**Dove:** Dashboard > Listini Vendite > **Cartellini negozio** (admin e operatori; i tecnici no). Si apre anche dal pulsante cartellino su ogni riga del Listino Agrimacch.

**Prima volta:** eseguire su Supabase lo script `supabase/cartellini-setup.sql` (SQL Editor > New query > Run).

**Due cartellini:**
- **Bianco** (10,5 x 14,85 cm): si stampa su A4 normale in un quarto del foglio e poi si piega il foglio in quattro. Contiene logo della marca, tipo, modello, caratteristiche, prezzo LISTINO barrato, riquadro giallo "Per promozioni in corso chiedere al personale", garanzia e assistenza della marca.
- **Promo** (10 x 10,5 cm): 4 per foglio A4 di **carta gialla**, si stampa solo il testo e si taglia lungo il tratteggio. Contiene FINO AL (data presa da SCADENZA PROMO), prezzo VENDITA PROMO e "(salvo esaurimento scorte)".

**I prezzi arrivano sempre dal listino.** Per ogni modello si scrivono e si salvano solo tipo, nome e caratteristiche (una per riga). Dopo l'import del nuovo Excel basta ristampare.

**Marche e loghi:** per ogni marca si carica il logo (meglio PNG con sfondo trasparente) e si scrivono garanzia (es. GARANZIA FINO A 5 ANNI) e assistenza (predefinita ASSISTENZA DIRETTA). Un campo vuoto non viene stampato.

**Stampa:**
- dalla finestra del modello: Stampa bianco / Stampa promo (salva anche le modifiche);
- da elenco: spunta i modelli e premi "Cartellini bianchi" o "Promo gialli";
- in alto si sceglie in quale quarto del foglio va il bianco e da quale posto (1-4) partire sul foglio giallo gia' usato in parte.
- Stampare il PDF al **100% / dimensioni reali** (non "adatta alla pagina").
- **Safari sul Mac:** nella scheda del PDF premere **Apri per stampare** e poi **Cmd+P** (stampando il PDF dentro la pagina Safari manda un foglio bianco). Vale per tutti i PDF dell'app.
- Caratteri dei cartellini: Roboto Mono, come l'app.

**Da ristampare / togliere:** l'app segna quando un cartellino e' stato stampato. Il filtro "Da ristampare / togliere" mostra i modelli con prezzo listino, scheda o marca cambiati dopo la stampa, promo cambiata, promo nuova su un modello gia' esposto, oppure promo finita (cartellino giallo da togliere: nella finestra premere "Giallo tolto").

**File:** `cartellini-functions.js`, `cartellini.css`, `supabase/cartellini-setup.sql`; collegamenti in `index.html`, `app.js` (permessi e apertura sezione) e `listino-functions.js` (pulsante nel listino).

### Linguette colorate nel quaderno (v8.3.0)
Nel quaderno di Inventario Macchine e nel libro Ordini Fornitore ogni marchio ha la sua linguetta colorata. Il colore viene dal nome del marchio, quindi resta sempre lo stesso; due linguette vicine non hanno mai lo stesso colore. La linguetta aperta e' piena del suo colore con la scritta bianca. Colori in `MAC_COLORI_DIVISORI` (macchine-functions.js).

---

## Contanti degli ordini clienti (v8.3.0)

**Prima volta su Supabase**, in quest'ordine: `supabase/ordini-incasso.sql`, poi `supabase/contanti-setup.sql`.

**Iniziali:** ogni acconto e ogni saldo registrati mostrano nell'app le iniziali di chi li ha registrati (chi ha ricevuto i soldi). Sul PDF del cliente NON compaiono.

**Dove:** Dashboard > Ordini > **Incasso macchine** (prima si chiamava Contanti) (admin e operatori; i tecnici no). Solo da **smartphone e tablet**: sul PC la card non c'e'.
- In alto: i **tuoi contanti** (totale e incassi), poi i contanti in mano a ciascun collega e gli ultimi passaggi.
- Contano solo acconti e saldi in **CONTANTI** registrati da quando la sezione e' attiva.

**Passare i soldi a un collega (QR, 60 secondi):**
1. Chi **da'** spunta gli incassi e preme **Dai contanti**: compare un QR valido 60 secondi.
2. Chi **riceve** preme **Ricevo contanti**, inquadra il QR e preme **Ricevo EUR ...** (il totale).
3. Da quel momento i soldi sono suoi. Solo chi riceve puo' fare il passaggio; un QR usato o scaduto non vale piu'.

**Fine del giro:** l'admin, con i soldi in mano, preme **Versato in cassa / banca**.

File: `contanti-functions.js`, `contanti.css`, `supabase/contanti-setup.sql`, `supabase/ordini-incasso.sql`.

**update-version.sh:** ora si ferma se la versione e' vuota o scritta male (es. va scritto 8.3.0).

---

## Ordini Fornitore: fornitori con piu' marchi (v8.3.0)

**Prima volta su Supabase:** `supabase/ordini-fornitore-fornitori.sql`.

**Fornitori e marchi:** pulsante **&#9881; Fornitori** in alto nel libro. Scegli il marchio, scrivi il fornitore (es. ECHO -> CORMIK) e premi **Assegna**. Si compila man mano che serve; i marchi senza fornitore restano linguette da sole. Un marchio ha un solo fornitore (si puo' cambiare: gli ordini gia' fatti non cambiano).

**Vista:** interruttore **Per fornitore** (di default) / **Per marchio**.
- Per fornitore: una linguetta per fornitore (es. CORMIK) con dentro le righe da ordinare di tutti i suoi marchi (con l'etichetta del marchio).
- **Segna come ordinate** con righe di piu' marchi = **un solo ordine** al fornitore: nel libro e' un blocco unico (es. "ECHO + WEIBANG") con una data e le iniziali. Nel database resta un ordine per marchio, legati dallo stesso "gruppo" (quaderno, carichi e storico non cambiano).
- **Modifica** di un ordine di piu' marchi: data, iniziali, consegna, note e sezione cambiano per tutti; **Elimina** elimina tutto il blocco.
- **Sezioni** (prestagionali) create nella pagina del fornitore valgono per tutti i suoi marchi; le sezioni vecchie dei singoli marchi si vedono con il nome del marchio tra parentesi.
- **Carica Excel** in una sezione del fornitore: per ogni mese un ordine con tutti i marchi.

---

## Ordini clienti: pagamenti, fatture, manuale (v8.3.0)

- **Riquadro Pagamento del PDF:** compaiono i pagamenti fatti con la data dello scontrino: "Acconto del 21/11/2026 EUR 200 (CONTANTI)", e quando e' pagato "Saldo del 28/11/2026 EUR 800 (CARTA)" (senza acconti: "Pagato il ..."). Non compare piu' "Saldo EUR ..." da pagare: il resto e' nei totali (DA SALDARE).
- **Fattura:** spuntando Fattura compare "Aggiungi fattura": tipo (di acconto / di saldo / complessiva), numero e data. Si possono scrivere anche dopo (modifica dell'ordine). Compaiono nel dettaglio e nel PDF accanto alla casella Fattura. Script: `supabase/ordini-fatture.sql`.
- **Manuale:** se nell'ordine ci sono macchine o accessori presi dal listino, nella tabella del PDF, subito sotto l'ultima macchina: "Si consegna completa di manuale uso e manutenzione" (piu' pezzi: "Per tutte le macchine si consegna manuale uso e manutenzione").
- **MACCHINA DA PROVE:** con questo nome cliente (anche MACCHINA DA PROVA / MACCHINE DA PROVE) Scontrino o Fattura non e' obbligatorio.
- **Ordini lunghi:** se le righe non stanno in un foglio a grandezza normale, il PDF va su piu' pagine (taglio sempre tra una riga e l'altra, numero di pagina "1 / 2" in basso, totali, condizioni e firma alla fine; il timbro PAGATO sotto la tabella). Gli ordini corti restano su una pagina con le righe vuote come prima.

**Prove dei contanti:** finite le prove, eseguire su Supabase `supabase/contanti-azzera.sql`: cancella incassi, QR e passaggi e fa ripartire il conteggio da quel momento (gli ordini non vengono toccati). L'ordine di prova si elimina dall'app (Elimina ordine, solo admin).

---

## Macchine in conto esposizione (v8.4.0)

**Prima volta su Supabase:** `supabase/macchine-esposizione.sql`.

Macchine nostre messe presso collaboratori / altri negozi. **Restano nostre**: contano nell'inventario e nel valore di magazzino, ma **non sono disponibili alla vendita** (non si scelgono negli ordini clienti, non contano nei set componibili ne' nel badge del listino). Nel quaderno: **quadratino giallo** con "c/o NOME". Il DDT si fa a parte.

- **Collaboratori:** elenco fisso, si aggiunge con "Nuovo collaboratore" man mano (si puo' rinominare; si toglie solo se non ha macchine).
- **Manda in esposizione:** Inventario Macchine > scheda **Esposizione** (scegli collaboratore, macchina disponibile, data), oppure dalla finestra della macchina nel quaderno (solo macchine in casa senza cliente).
- **Rientrata:** torna disponibile in negozio.
- **Venduta (dal collaboratore):** la macchina esce dal magazzino (CONSEGNATA, cliente = collaboratore) e l'app propone di mandargliene subito un'altra uguale disponibile.
- La scheda Esposizione mostra le macchine per collaboratore con data e giorni, e il valore totale in esposizione. In "Situazione" c'e' la colonna "In conto esposizione".

## Contanti: versamento anche per gli operatori (v8.4.0)

**Su Supabase:** `supabase/contanti-versa-operatori.sql`. Il pulsante **Versato in cassa / banca** c'e' per admin e operatori, ma versa SOLO i contanti che ha in mano chi lo preme.

**Righe libere con prezzo a pezzo (v8.4.0):** nelle righe libere dell'ordine cliente ci sono "P. cad." e "P. totale". Si scrive il prezzo a pezzo e la quantita': il totale si calcola da solo (5 x 10 = 50) e si aggiorna se cambia la quantita'. Se si scrive direttamente il totale, il prezzo a pezzo si adegua. Quantita' 0 (riga di solo testo): il prezzo vale una volta.

**Listino Agrimacch, note cambiate nell'Excel (v8.4.0):** l'articolo e' riconosciuto da MARCHIO + MODELLO + NOTE. Se nel file cambi le note di un articolo, l'import lo riconosce come lo stesso articolo ("Rinominati" nell'anteprima) e non lo cancella quando: ha lo stesso codice a barre o codice articolo, OPPURE per quel marchio + modello c'e' una sola riga cambiata. Se lo stesso modello compare piu' volte con note diverse e le cambi tutte, l'app non puo' indovinare quale e' quale: vengono nuovi + cancellati (controlla l'anteprima; con il codice articolo nella riga il problema non c'e').

**Ordini Fornitore, sezioni (prestagionali) in ordine di consegna (v8.4.0):** gli ordini di una sezione sono in ordine di CONSEGNA, in alto la prima che arriva. La data si legge dal testo della consegna ("CONSEGNA SETTEMBRE 2026", "GEN 27", "15/02/2027", "02/2027"; solo il mese = il prossimo che viene). Senza una data riconoscibile vanno in fondo. In ORDINI NORMALE resta l'ordine per data dell'ordine.

**Ordini Fornitore: netto d'acquisto e codice nell'ordine (v8.4.0).** Script: `supabase/ordini-fornitore-prezzi.sql`.
- Nella finestra dell'ordine (Segna come ordinate, Nuovo ordine, modifica) c'e' "Netto d'acquisto a pezzo e codice articolo": per ogni modello sono proposti netto 1 e codice del listino, si cambiano se per quella consegna sono diversi (es. anticipata 450, piu' avanti 480).
- Il netto va sulle macchine di quell'ordine (nel libro: "EUR 450 cad." sulla riga). Il netto 1 e lo storico del listino NON cambiano.
- Codice diverso da quello del listino (o nuovo): prima di salvare l'app chiede conferma mostrando vecchio -> nuovo (doppio controllo), poi lo scrive nel listino. Nella finestra il codice diverso e' evidenziato in giallo.
- Al CARICO viene proposto il netto dell'ordine al posto del netto 1 (si conferma o si cambia); nel carico a raffica ogni macchina ordinata prende il netto del suo ordine.
- **Netto 1 del listino al carico (v8.4.0):** dopo il carico (singolo o di piu' modelli), se il netto confermato e' diverso dal netto 1 del listino l'app chiede "Aggiorno il NETTO 1 del listino?". Si' = netto 1 -> netto 2 -> netto 3 e subito dopo si sceglie la NOTA 1 del nuovo netto (proposta la nota 1 di adesso, es. condizioni di pagamento: si corregge o si aggiunge ordine / consegna; la vecchia resta anche in nota 2), e riga nello storico dei netti (origine CARICO MACCHINE). Annulla = il netto resta solo sulle macchine caricate. Il carico a raffica non chiede.

## Anagrafiche clienti da EASY (v8.7.0)

- **Come funziona**: il ponte sul server (`server/ponte.mjs` v1.3.0) legge i clienti da EASY (ORDS, rete aziendale, solo lettura) e li copia su Supabase nella tabella `easy_anagrafiche` passando dalla funzione `server-ponte` (azioni `anagrafiche` e `anagrafiche_esito`). Ogni 10 minuti copia i clienti modificati (EASY salva solo il giorno della modifica: riprende sempre gli ultimi 2 giorni); una volta al giorno, dalle 3, la copia completa, e chi non c'&egrave; pi&ugrave; in EASY viene tolto (solo se la copia ha visto almeno met&agrave; dei clienti, per sicurezza).
- **Nell'app**: nel campo **Sig./Sig.ra** del nuovo ordine si scrive e compare l'elenco dei clienti EASY (ogni parola deve esserci: nome, via, citt&agrave;, C.F., P.IVA, telefono, e-mail, codice EASY; frecce + Invio). Scelto il cliente si compilano indirizzo, telefono, e-mail, C.F. e P.IVA e sotto compare &quot;Cliente EASY n. ...&quot; (salvato in `macchine_ordini.easy_anagrafica_id`). Cambiando il nome a mano, o con **scollega**, il collegamento si toglie. Esclusi i clienti con `attivo = 0` o `disabilitato = 1`; i bloccati compaiono con l'etichetta BLOCCATO. File `anagrafiche-functions.js` (funzione `anaCollega`, riusabile per altri moduli).
- **Impostazione**: `supabase/easy-anagrafiche.sql` (tabella, permessi lettura admin/operatori/tecnici, colonne di stato in `server_stato`, colonna dell'ordine); funzione `server-ponte` aggiornata; nel `config.json` del ponte la voce `easy` (`url` dell'ORDS, `filtro` = filtro ORDS per avere solo i clienti, `ogni_minuti`, `utente`/`password` solo se ORDS li chiede). Prova: `node ponte.mjs prova` e `node ponte.mjs easy` (copia completa subito).
- **Nuovo cliente in EASY (v8.8.0)**: nel modulo ordine, se il cliente non &egrave; collegato a EASY, sotto il nome c'&egrave; **&#10133; Non &egrave; in EASY? Crea il cliente in EASY**. Si apre la finestra con i dati (presi dall'ordine, indirizzo diviso in via / CAP / citt&agrave; / provincia): obbligatori nome, C.F. o P.IVA e un telefono; se C.F. / P.IVA ci sono gi&agrave; in EASY propone **Usa questo**. **Manda a EASY** salva la richiesta in `easy_coda` (script `supabase/easy-coda.sql`); il ponte (v1.4.0) la manda con `POST .../erp/coda` entro un minuto (indirizzo `coda_url` in config.json) e registra la risposta di EASY (`id`, `stato`). Quando il cliente arriva nella copia, `server-ponte` lo riconosce da C.F. / P.IVA, segna la richiesta CREATO e collega l'ordine (`easy_anagrafica_id`). Stato visibile sotto il nome nell'ordine; una richiesta non ancora mandata si pu&ograve; annullare. Aggiunta la **PEC** all'ordine (`macchine_ordini.pec`, anche nel PDF) e presa da EASY quando si sceglie il cliente.
- **Carico verso EASY (v8.9.0)**: a ogni carico (Carico macchine, Carico pi&ugrave; modelli, a raffica, Excel; escluso il CARICO INIZIALE) ogni macchina entrata in casa diventa una richiesta in `easy_coda` (tipo CARICO, script `supabase/easy-carico.sql`, una sola per macchina). Il ponte (v1.4.1) la manda con `POST .../erp/coda`: per un cliente `{ id_cliente, codice_articolo, descrizione_articolo, serial_number, prezzo }`, per il magazzino senza `id_cliente`. `id_cliente` = cliente EASY dell'ordine (`easy_anagrafica_id`), messo da `server-ponte` al momento dell'invio: se l'ordine non &egrave; ancora collegato a EASY la richiesta aspetta. `codice_articolo` = codice articolo del listino (se manca, il modello); `serial_number` = matricola; `prezzo` = netto di carico. Ordini vecchi: nel dettaglio dell'ordine **&#128228; Manda il carico a EASY** (solo le macchine arrivate e non ancora mandate).
- **Stato verso EASY nel dettaglio ordine (v8.10.7)**: accanto a ogni macchina arrivata compare un'etichetta letta da `easy_coda` (richieste CARICO "per il cliente"): **EASY &#10003;** (ricevuta, con il numero della coda EASY), **in partenza** (entro un minuto), **in attesa** (es. cliente dell'ordine non collegato a EASY: si sblocca da "Modifica dati cliente" scegliendo il cliente dalla ricerca EASY), **sto riprovando** (tentativo N di 10), **errore** (rifiutata 10 volte) o **non mandata** (usare "Manda il carico a EASY"). Sotto le righe un riquadro riassume quante sono state ricevute e il motivo di quelle mancanti. Con macchine in errore compare **&#128260; Riprova invio a EASY**, che le rimette in coda (stato IN_ATTESA, tentativi azzerati). Nell'elenco ordini il filtro stato **&#9888;&#65039; EASY da sistemare** mostra gli ordini (non annullati, dell'anno scelto) con almeno una macchina arrivata non ancora ricevuta da EASY. Nessuno script SQL e nessuna modifica al ponte: se `easy_coda` non c'&egrave; non si vede nulla.
- **Report ordini clienti (v8.10.8)**: nell'elenco ordini il pulsante **&#128424; Report** crea un PDF di controllo con gli ordini dell'elenco (stessi filtri: anno, stato, ricerca; ordinati dal pi&ugrave; vecchio). Per ogni ordine: numero, data, cliente con telefono e collegamento EASY (&#10004; EASY n. / in creazione in EASY / DA COLLEGARE / macchina da prove), cosa ha acquistato con le matricole e, per ogni macchina, lo stato in magazzino e il carico verso EASY (EASY OK, in partenza, in attesa, NON MANDATA, ERRORE, parte al carico), consegna (con la data) e il riassunto dei carichi (OK n/n e cosa manca). In testa i totali: ordini, consegnati, clienti collegati e da collegare, ordini con carichi tutti OK e da sistemare. Lo stato EASY viene riletto al momento della stampa. Con il filtro "EASY da sistemare" si stampa solo cio' che c'&egrave; da sistemare.
- **A EASY solo le macchine vendute (v8.10.9)**: i carichi a magazzino (macchine senza cliente) non vanno pi&ugrave; a EASY. La matricola parte solo quando la macchina &egrave; per un cliente: al carico se era gi&agrave; ordinata per lui, oppure al salvataggio dell'ordine se era in casa. Le richieste "magazzino" rimaste in coda si annullano con `supabase/easy-solo-vendute.sql`, che elenca anche quelle gi&agrave; arrivate a EASY (da sistemare in EASY). Il prezzo mandato resta quello di vendita senza IVA (riga dell'ordine diviso per le macchine della riga).
- **Carico verso EASY (v8.9.1)**: `prezzo` = prezzo di vendita IVA esclusa (per il cliente: riga dell'ordine / macchine della riga / 1,22, calcolato da `server-ponte` all'invio; per il magazzino: listino vendite / 1,22). Quando un ordine prende macchine gi&agrave; in casa (nuovo ordine o righe aggiunte in modifica) parte una richiesta **per il cliente** anche se la macchina era gi&agrave; stata mandata come magazzino: per ogni macchina al massimo una richiesta magazzino e una per il cliente (indice `easy_coda_carico_pezzo_cliente_idx`). Il codice articolo che EASY non conosce lo crea EASY.
- **Cliente nell'ordine (v8.10.0)**: data e operatore sempre visibili; al posto dei campi cliente c'&egrave; la barra **Cerca cliente in EASY**. Scelto il cliente compare la **scheda** (nome con etichetta EASY n. / NUOVO in EASY / MACCHINA DA PROVE, indirizzo, telefono, e-mail, PEC, C.F., P.IVA, codice SDI e pagamento di EASY; avviso se in EASY mancano C.F. / P.IVA) con **Modifica dati** (apre i campi: le modifiche valgono solo per l'ordine, EASY non si aggiorna ancora) e **Cambia cliente**. In fondo all'elenco della ricerca: **Nuovo cliente** (apre la finestra Nuovo cliente in EASY) e **MACCHINA DA PROVE**. Nuovo ordine: il cliente deve essere di EASY (o richiesta di crearlo, o MACCHINA DA PROVE). Tolto il testo libero "Pagamento" (resta nascosto per gli ordini vecchi; nel PDF restano metodo, acconti e saldo). **Metodo di pagamento obbligatorio** (tranne MACCHINA DA PROVE). `anaCollega` ha l'opzione `azioni` (voci fisse in fondo all'elenco). Cose da chiedere al programmatore: `NOTE_PROGRAMMATORE_EASY.md`.
- **Richieste interventi robot con clienti EASY (v8.11.0)**: nella finestra della richiesta, sopra "Cognome e nome", la barra **Cerca cliente in EASY**: scelto il cliente si compilano nome, via, paese e telefono e la richiesta resta collegata (`richieste_robot.easy_anagrafica_id`, badge "Cliente EASY n."; cambiando il nome a mano o con "scollega" il collegamento si toglie). In fondo all'elenco **Nuovo cliente**: apre la stessa finestra "Nuovo cliente in EASY" degli ordini (`anaNuovoClienteEasy(contesto)` in ordini-functions.js); la richiesta si collega da sola quando il cliente arriva nella copia (`richieste_robot.easy_richiesta_id`, `server-ponte`). Una richiesta nuova senza cliente EASY chiede conferma ma si salva lo stesso (telefonate di sconosciuti). La ricerca dei clienti non cerca pi&ugrave; nella via (script `supabase/easy-fase2.sql`).
- **Precisazioni v8.11.0**: la ricerca clienti EASY cerca SOLO in codice EASY, nome, C.F., P.IVA, telefoni ed e-mail (non via, CAP, citt&agrave;, provincia; script `easy-fase2.sql`). Il **nome di un cliente preso da EASY non si cambia a mano** (ordine e richiesta; si potr&agrave; quando EASY permetter&agrave; di modificare le anagrafiche). Richieste nuove solo con cliente EASY o "Nuovo cliente"; nella richiesta gi&agrave; salvata i dati del cliente sono bloccati; le richieste di montaggio dagli ordini prendono il cliente EASY dell'ordine. Planner: casella agganciata a una richiesta = cliente bloccato (si cambia con Scollega); testo a mano senza richiesta = avviso "non verr&agrave; gestito come intervento". Nuovo cliente in EASY: scrivendo il paese l'app propone **CAP e provincia** presi dai clienti gi&agrave; in EASY con quel paese (pi&ugrave; CAP = si sceglie; paese con un solo CAP = si compila da solo).
- **Collegare a EASY le richieste robot gia' salvate (v8.10.7)**: aprendo una richiesta salvata **non collegata a EASY** compare la barra **Cerca cliente in EASY** (e "Crea il cliente in EASY"): scelto il cliente, la richiesta si collega (`easy_anagrafica_id`) e nome, via, paese e telefono arrivano da EASY (se in EASY un dato manca resta quello di prima). Se la richiesta &egrave; collegata al cliente sbagliato c'&egrave; **cambia cliente**: si riapre la ricerca e non si pu&ograve; salvare senza sceglierne uno nuovo. Gli altri dati del cliente restano non modificabili a mano. Negli **ordini** si faceva gi&agrave;: Modifica &rarr; **Cambia cliente** &rarr; ricerca EASY.
- **CAP del Nuovo cliente (v8.11.0)**: fonte = elenco ufficiale dei comuni italiani ISTAT con i CAP, file `comuni-cap.json` (dal progetto open source comuni-json, licenza MIT; 7.904 comuni, nomi scritti come in EASY, es. SCORZE'), caricato la prima volta che si scrive il paese. Comune con un solo CAP = CAP e provincia si compilano da soli; comune con pi&ugrave; CAP (es. VENEZIA) = si sceglie. Le **frazioni** (MESTRE, ZELARINO...) non sono comuni: per quelle i CAP vengono dai clienti gi&agrave; in EASY. Per aggiornare l'elenco: rigenerare `comuni-cap.json` dal file comuni.json del progetto.
- **Firme a schermo intero (v8.12.0)**: nell'ordine le due firme (condizioni di vendita e dichiarazione "senza installazione") sono **pulsanti**: si apre una finestra grande per firmare (`ord-pad-modal`). Sul telefono in verticale il riquadro &egrave; ruotato di 90 gradi (classe `ord-pad-ruotato`, coordinate del tocco ricalcolate in `ordPadPunto`): si gira il telefono e si firma in orizzontale. Su Android/Chrome l'app prova schermo intero + orizzontale automatico (`screen.orientation.lock`); su iPhone non &egrave; permesso. Conferma = immagine PNG salvata come prima (`firma`, `firma_installazione`); nel modulo si vede la firma con **Rifai la firma** / **Cancella firma**.
- **Scanner (v8.13.0)**: nell'ordine, accanto a "Aggiungi articolo dal listino", il pulsante &#128247; legge codice a barre / QR (`ordScanArticolo`): codice a barre di un articolo del Listino Agrimacch = lo aggiunge; matricola di una macchina in casa libera = aggiunge proprio quella (se &egrave; gi&agrave; di un cliente, consegnata o in esposizione lo dice); EAN di un listino fornitori = articolo collegato, o "Crea / Collega" come dall'elenco; altrimenti il codice va nella ricerca. Nella finestra "Nuovo cliente in EASY" il pulsante &#128247; accanto al codice fiscale legge il **codice a barre sul retro della tessera sanitaria** (`ordScanCodiceFiscale`: controlla che sia un C.F. valido, poi cerca se il cliente c'&egrave; gi&agrave;). `macScanApri(campo, titolo, aiuto, dopo)` ora accetta titolo, testo e funzione; i pulsanti con `data-scan-proprio` non usano il lettore generico.
- **Consumabili nell'ordine (v8.14.0)**: sotto "Aggiungi articolo dal listino" c'&egrave; **Aggiungi consumabile / accessorio**: cerca nell'Inventario Consumabili (nome, codice, codice a barre, marca) o legge il codice a barre con &#128247;. La riga prende nome (+ marca), codice e **prezzo di vendita IVA inclusa**; sotto la riga si sceglie **Dalle scorte del magazzino (scarica)** o **Pezzo esposto (non scarica)** (di default **Pezzo esposto**, v8.14.1). Al salvataggio le righe dalle scorte **scaricano** il magazzino consumabili (movimento con il numero d'ordine e il cliente; avviso scorta bassa come nel magazzino); non si salva se i pezzi in magazzino non bastano. In modifica: quantit&agrave; cambiata, scorta &harr; esposto, riga tolta, ordine annullato o eliminato rimettono a posto il magazzino (movimenti di carico "RESO"). Colonne `consumabile_id`, `consumabile_provenienza`, `consumabile_scaricati` di `macchine_ordini_righe` (script `supabase/ordini-consumabili.sql`). Le righe dei consumabili non fanno comparire "Senza installazione". I consumabili si prendono SOLO dall'Inventario Consumabili (non dai mezzi). La **riga libera a mano** resta per le cose non in inventario. Lettura del codice fiscale: riquadro largo (meglio con il telefono in orizzontale).
- **v8.14.2**: nell'ordine il pulsante si chiama solo **Riga libera** ed &egrave; tolto il link "Macchina non presente nel listino? Creala" (se un articolo non c'&egrave; neanche nei listini fornitori l'app lo dice gi&agrave;). **Conto esposizione**: **Nuovo collaboratore** apre la finestra `mac-collab-modal` con la ricerca dei **clienti EASY** (nome, C.F., P.IVA, telefono, e-mail); in fondo **Nuovo cliente** lo crea in EASY. Il nome del collaboratore = nome EASY + paese (es. ROSSI GARDEN - MIRANO); colonne `macchine_collaboratori.easy_anagrafica_id` / `easy_richiesta_id` (script `supabase/collaboratori-easy.sql`); un collaboratore creato in EASY si collega da solo quando la richiesta risulta CREATO. Un collaboratore gi&agrave; in elenco con lo stesso nome viene collegato a EASY invece di farne un doppione. I collaboratori presi da EASY mostrano "EASY n." e non si rinominano a mano.


## Ordine cliente PDF e report del carico (ritocchi)

- **Timbro PAGATO:** ora e' dritto, in basso a sinistra accanto a "Firma per accettazione", e non copre piu' le righe dell'ordine.
- **Ordini su due o piu' pagine:** l'ultima pagina contiene sempre almeno l'ultima riga dell'ordine (mai solo totali, condizioni e firma). In basso a destra c'e' "Pagina 1 di 2".
- **Report del carico (Arrivo merce):** per ogni macchina compaiono la marca e la descrizione completa (es. ECHO - MOTOSEGA DCS2500T CARV. SOLO MACCHINA), sia a video sia nel PDF (colonna Marca).

**Contanti, chi puo' versare:** "Versato in cassa / banca" c'e' solo per l'admin e per gli operatori FB e DZ (script `supabase/contanti-versa-fb-dz.sql`; per cambiare le persone si modifica l'elenco nello script e lo si riesegue). Gli altri operatori vedono i loro contanti e li passano con il QR (Dai / Ricevo contanti).

## Conto esposizione: documenti (Fase A)

**Su Supabase:** `supabase/esposizione-documenti.sql` (tabelle macchine_esposizione_doc e macchine_esposizione_righe). File nuovo: `macchine-esposizione-doc.js`.

- **Nuovo documento** (Inventario Macchine > Conto esposizione > "Nuovo documento di conto esposizione"): destinatario (collaboratore o cliente, preso da EASY), data, **scadenza** (obbligatoria, la scegli tu), rif. DDT (numero e data), note, firma del destinatario (facoltativa, si puo' fare anche dopo).
- **Righe:**
  - articoli del listino (macchine e accessori come lo zaino): per ognuno si sceglie la macchina in casa (matricola), "+1" ne aggiunge un'altra uguale. Si puo' anche scrivere la matricola nella ricerca.
  - se non c'e' in casa: **DA ORDINARE**. Quando arriva, dal documento si sceglie la matricola e "Manda".
  - **riga libera** (es. un cavo) con quantita': non tocca il magazzino.
- Le macchine vanno in esposizione come prima: restano nostre, **non sono vendute**, non contano nei report delle vendite ne' nei conteggi degli operatori, non vanno a EASY.
- **Elenco documenti** nella scheda: aperti in ordine di scadenza (arancione = scade entro 7 giorni, rosso = scaduto), chiusi in fondo. Nelle macchine di ogni collaboratore c'e' il link al documento e la scadenza.
- **Dal documento:** Rientrata (torna disponibile), proroga della scadenza / DDT / note, Aggiungi righe, PDF / Stampa (con condizioni e firma), Firma, Annulla documento (le macchine ancora fuori tornano disponibili).
- **Venduta:** si spuntano le righe vendute e "Venduta -> ordine cliente": si apre il nuovo ordine cliente intestato al collaboratore (cliente EASY) con le macchine gia' dentro. Si mette il **prezzo del collaboratore** (finche' non c'e' il listino collaboratori e' proposto quello di listino), il metodo di pagamento e si salva. Solo allora le macchine escono dal conto esposizione, diventano vendute e parte il carico a EASY come per ogni ordine. Dopo il salvataggio l'app propone di mandargliene un'altra uguale (va nello stesso documento).
- "Venduta" dalla finestra della macchina o dall'elenco dei collaboratori fa la stessa cosa (prima la macchina veniva segnata consegnata senza ordine).
- Le **condizioni** stampate nel PDF sono in `MAC_ED_CONDIZIONI` (macchine-esposizione-doc.js): da rivedere.
- Il PDF per ora non viene salvato sul server: si apre / scarica / stampa dall'app.

**Ritocchi conto esposizione / quaderno:**
- Dalla finestra della macchina (quaderno) "Manda in conto esposizione" passa SEMPRE da un documento: "Nuovo documento" (con la macchina gia' dentro) oppure "Aggiungi al documento" aperto scelto dalla tendina.
- Nel quaderno, per le macchine in esposizione, c'e' solo il nome del collaboratore (senza "c/o" e senza paese), abbreviato con il punto se lungo. Il nome completo e' nel suggerimento passandoci sopra.
- "Nuovo collaboratore" e' in fondo all'elenco dei collaboratori.
- Quaderno tutto in Roboto Mono (prima i nomi erano in corsivo Kalam e i titoli in Arial).

## Conto esposizione: scadenze (Fase B)

- **In app:** sulla scheda "Conto esposizione" un pallino con il numero dei documenti scaduti o in scadenza entro 7 giorni (rosso se ce n'e' almeno uno scaduto, arancione se solo in scadenza). In cima all'elenco dei documenti un avviso con quanti sono.
- **Telegram (ogni mattina dopo le 8, lunedi'-sabato):** funzione Supabase `promemoria-esposizione` (file `supabase/promemoria-esposizione.ts`), chiamata dallo stesso script Google del promemoria Ordini Macchine (`google/ordini-macchine.gs`, stesso attivatore ogni 5 minuti). Avvisa per i documenti aperti che scadono tra 7 giorni, tra 3 giorni, OGGI, il giorno dopo la scadenza e poi ogni lunedi' finche' sono scaduti. Se non c'e' niente, nessun messaggio.
- **Gruppo:** secret `CE_CHAT_ID` se vuoi un gruppo dedicato; se manca usa `OM_CHAT_ID` (gruppo Ordini Macchine). Gli altri secrets sono gli stessi del promemoria Ordini Macchine.
- **Prove dallo script Google:** `diagnosiEsposizione` (controlla secrets, gruppo e database) e `provaEsposizione` (manda subito la situazione completa).
- Un documento non avvisa piu' quando tutte le righe sono rientrate / vendute, quando e' annullato o quando si proroga la scadenza.

## Listino collaboratori (Fase C conto esposizione)

**Su Supabase:** `supabase/collaboratori-listino.sql`. File nuovo: `macchine-collab-listino.js`.

- **Chi cambia sconti e promo mantenuta:** admin e operatori **FB** e **DZ** (controllo anche su Supabase: funzione collab_puo_sconti; per cambiare le persone si modifica l'elenco nello script e lo si riesegue).
- **Sconto standard** per tutti i collaboratori: in cima a Conto esposizione, "Sconto standard: X% - cambia".
- **Sconto di un collaboratore** diverso dallo standard: matita accanto a "sconto X%" nella sua scheda. Vuoto = standard.
- **Prezzo collaboratore** = prezzo di vendita del Listino Agrimacch meno lo sconto: PROMO se c'e' e non e' scaduta, altrimenti VENDITA NO PROMO (altrimenti LISTINO).
- **Prezzi PROMO mantenuti fino al** (nella stessa finestra dello sconto, standard o del singolo collaboratore): fino a quella data, per le promo FINITE il collaboratore paga ancora il prezzo promo meno lo sconto. Nel listino e nell'Excel vede "promo finita il ..." sul prezzo al pubblico (che torna quello no promo) e "prezzo promo mantenuto" sul suo prezzo. Dopo la data torna da solo al prezzo di vendita no promo. Vuoto = no.
- *(tolto)* **"Listino collaboratori"** (pulsante in Conto esposizione): scegli il collaboratore (o lo standard), marchio, ricerca, "solo in promo". Colonne: prezzo pubblico, prezzo collaboratore IVA compresa e IVA esclusa. **"Scarica Excel"** = il file da mandare al collaboratore (senza i netti), con la colonna "prezzo collaboratore da" (promo / promo mantenuta / prezzo di vendita).
- **Venduta** dal conto esposizione: nell'ordine cliente il prezzo e' gia' quello del collaboratore (anche con la promo mantenuta); si puo' sempre correggere a mano.

**Ritocchi listino collaboratori:** finestra a schermo intero, colonne a larghezza fissa e l'articolo va a capo; promo senza data scritta come "PROMO - ULTIMO PZ" (non piu' "fino al ULTIMO PZ"). Nel PDF del conto esposizione tolto il quadratino accanto a "a titolo gratuito".

## Pagina dei collaboratori e ordini dei collaboratori (Fase D)

**Su Supabase:** `supabase/collaboratori-portale.sql` (dopo collaboratori-listino.sql), funzione `collaboratori-portale` (file `supabase/collaboratori-portale.ts`, "Verify JWT" SPENTO), secret NUOVO `COLLAB_WEBHOOK_SECRET` (parola inventata, lettere e numeri). Facoltativo `CO_CHAT_ID` (gruppo Telegram per gli ordini; se manca usa CE_CHAT_ID, poi OM_CHAT_ID = Ordini Macchine). File nuovo nell'app: `collaboratore.html`.

- **Link personale** (admin, FB, DZ): nella scheda del collaboratore "link" -> Crea il link, Copia, WhatsApp, Apri; "Nuovo link" (il vecchio smette subito di funzionare) e "Disattiva".
- **Listino del collaboratore = solo i modelli che ha in conto esposizione** (righe aperte dei suoi documenti e macchine presso di lui): vede e ordina solo quelli; nella scheda Conto esposizione della sua pagina vede anche il suo prezzo di ogni macchina.
- **La pagina del collaboratore** (collaboratore.html?c=CODICE, si puo' aggiungere alla Home del telefono): listino con prezzo al pubblico (promo / promo finita), il suo prezzo IVA compresa ed esclusa (promo mantenuta compresa), disponibile / da ordinare; il suo ordine (carrello) con note; le sue macchine in conto esposizione con la scadenza; i suoi ordini con lo stato. Non vede netti, altri clienti o altri collaboratori: la pagina non legge il database, passa dalla funzione che con il codice restituisce solo i suoi dati. I prezzi dell'ordine li ricalcola la funzione (non quelli della pagina).
- **Ordine del collaboratore:** arriva su Telegram con **Conferma / Rifiuta** (il messaggio si aggiorna con chi l'ha gestito); si puo' fare anche dall'app: Conto esposizione -> "Ordini dei collaboratori" (con il motivo del rifiuto, che il collaboratore vede). Il collaboratore vede lo stato nella sua pagina.
- **Confermato -> "Crea ordine cliente":** si apre il nuovo ordine cliente intestato al collaboratore (EASY) con articoli, quantita' e i prezzi che ha visto lui; si sceglie disponibile / da ordinare / matricola, il pagamento e si salva. L'ordine del collaboratore resta collegato all'ordine cliente. Da li' tutto come un ordine normale (anche EASY).
- Pallino rosso sulla scheda Conto esposizione anche per gli ordini dei collaboratori da gestire.
- **Script Google** (google/ordini-macchine.gs): `diagnosiCollaboratori` e `collegaTelegramCollaboratori` (una volta sola, per i pulsanti). Dopo il collegamento la "diagnosi" degli Ordini Macchine non elenca piu' i gruppi visti dal bot (normale: il bot ora usa il webhook).
- Limiti di sicurezza: max 50 righe per ordine, max 20 ordini al giorno per collaboratore, quantita' 1-99.

**Tolta la finestra "Listino collaboratori" (con "Scarica Excel"):** non serve, i collaboratori vedono i loro prezzi nella loro pagina. In Conto esposizione restano "Sconto standard" (con la promo mantenuta) e, nella scheda di ogni collaboratore, il suo sconto e il link.

**Articoli visibili a un collaboratore** (script `supabase/collaboratori-articoli.sql`): nella scheda del collaboratore "articoli" -> cerca nel listino e aggiungi (con il suo prezzo accanto), X per togliere. Nella sua pagina vede e puo' ordinare i modelli che ha in conto esposizione PIU' questi. Li scelgono admin, FB e DZ.

## Velocita' di caricamento - passo 1 (caricamenti insieme)

Inventario Macchine, Ordini clienti e Ordini Macchine: listino, macchine del quaderno, composizione dei set, collaboratori / documenti / sconti / ordini collaboratori, ordini clienti e righe, utenti ora si scaricano TUTTI INSIEME invece che uno dopo l'altro. Stessi dati, stessa logica: cambia solo l'attesa. Se due parti dell'app chiedono le macchine nello stesso momento si fa un solo caricamento. Nella console del browser c'e' "Inventario macchine caricato in X ms" / "Ordini clienti caricati in X ms" per misurare.
File: macchine-functions.js, macchine-esposizione.js, macchine-collab-listino.js, ordini-functions.js, ordini-macchine-functions.js.

**Aggiornamento dell'app (come funziona):** dopo un push l'app controlla la versione ogni 2 minuti e ogni volta che si torna sull'app. Se stai lavorando (finestra aperta, campo in scrittura, scanner) compare la barra "Aggiorna ora"; se torni sull'app (telefono sbloccato, scheda riaperta) si aggiorna da sola senza barra e (v8.19.1) compare l'avviso "App aggiornata alla V x". v8.19.1: se appena tornati la rete non e' pronta riprova dopo 5 secondi; controllo anche quando iPhone/iPad riprendono la pagina "congelata".

## Ordini Ricambi (dic 2026, copia di lavoro ordini-ricambi)

Libro degli ordini ai fornitori per **Consumabili e Ricambi** e **Scorte**, separato dagli Ordini Fornitore delle macchine. Card in **Ordini &rarr; Ordini Ricambi** (admin e operatori, `OR_RUOLI`).

**Nomi:** "Inventario Consumabili" ora si chiama **Consumabili e Ricambi** (magazzino principale, tabella `articoli`); "Ricambi Stock" si chiama **Scorte** (tabella `ricambi_stock`). Cambiano solo i testi.

**Campi degli articoli (fase 1a):** Fornitore (a chi si ordina, diverso dalla Marca), Quantit&agrave; di riordino, Confezione (multipli). Nelle Scorte anche soglia vera e prezzi: acquisto **NETTO IVA ESCLUSA**, vendita/listino **IVA INCLUSA**. Lo stesso codice nei due posti &egrave; lo stesso articolo: modificando descrizione, marca, fornitore, codice a barre, prezzi o confezione in un posto si aggiorna anche l'altro; soglia, riordino, note e giacenza restano di ogni posto.

**Excel per fornitore (fase 1b, scheda Excel per fornitore):** si scaricano gli articoli di un fornitore (o senza fornitore, o tutti, o un file vuoto), si correggono e si ricaricano con anteprima NUOVO / AGGIORNA / UGUALE / ERRORE. Cella vuota = non cambia niente. Colonne SOGLIA/RIORDINO per Consumabili e Ricambi, SOGLIA SCORTE/RIORDINO SCORTE per le Scorte; le giacenze sono solo da leggere. Istruzioni nel pulsante **i** e nel foglio ISTRUZIONI.

**Libro ordini (fase 2):** divisori = fornitori; pagine ORDINI NORMALE e **Programmi** (prestagionali). *Aggiungi articolo* (ricerca o lettore; quantit&agrave; proposta = riordino a multipli della confezione; destinazione Consumabili e Ricambi o Scorte), *Segna come ordinate* (data, iniziali, programma, consegna, note: il prezzo netto del momento resta sulla riga), *Sposta in* un'altra pagina, avviso **Gi&agrave; in ordine**. *Elimina ordine* rimette le righe in Da ordinare.

**PDF ed Excel dell'ordine (fase 2b):** pulsanti sotto ogni ordine. **Colonne Excel** per fornitore: quali colonne, ordine e titoli, intestazione sopra la tabella, **precodice** (colonna CODICE FORNITORE = precodice + codice). Il PDF usa le stesse colonne.

**Arrivo merce (fase 3):** dalla pagina del fornitore (tutti gli ordini aperti) o sotto un ordine. Quantit&agrave; arrivate anche parziali, oppure lettore di codici a barre (+1 a lettura), DDT facoltativo. *Carica in magazzino* aggiorna la giacenza nel posto giusto con il movimento "CARICO - ORDINE RICAMBI DEL ... (FORNITORE) DDT ..."; se l'articolo non c'&egrave; ancora in quel posto viene creato (poi controllare soglia e prezzi).

**Proposte sotto soglia (fase 4):** uno scarico che porta un articolo sotto soglia o a zero crea una **proposta d'ordine** nel libro del suo fornitore (o in SENZA FORNITORE), una sola per codice e destinazione. Si **conferma** (va in Da ordinare) o si **scarta**. Il messaggio Telegram dice se &egrave; gi&agrave; in ordine. Nella Scrivania compare "proposte d'ordine ricambi da confermare".

**Programma annuale da Excel (fase 5):** nella pagina di un programma, *Modello Excel* (articoli del fornitore e una colonna per mese) e *Carica Excel programma*: un ordine per ogni mese con quantit&agrave; (consegna = CONSEGNA MESE ANNO), con anteprima.

**Telegram:** sotto soglia / esauriti di Consumabili e Ricambi e Scorte e i furgoni da ricaricare vanno nel gruppo dei ricambi (secret `TELEGRAM_CHAT_ID_RICAMBI` nella funzione `notifica-telegram`; se manca, gruppo di `TELEGRAM_CHAT_ID`). Il listino resta nel gruppo di sempre. Prova: pulsante *Prova Telegram ricambi* (admin) nel libro.

**Su Supabase, in ordine:** `supabase/ordini-ricambi-1-campi.sql`, `-2-ordini.sql`, `-3-fornitori.sql`, `-4-proposte.sql`; funzione `notifica-telegram` aggiornata. Pulizia dei dati di prova: `supabase/pulizia-prove-ordini-ricambi.sql`.

**File:** `ordini-ricambi-functions.js` (campi, allineamento, Excel per fornitore), `ordini-ricambi-libro.js` (libro, PDF/Excel, arrivi, proposte, programma), `ordini-ricambi.css`.

## Pagamenti di EASY (v9.2.0, dic 2026)

- **Elenco dei pagamenti da EASY:** il ponte sul server legge ogni ora `http://192.168.1.102:8081/ords/easydata1/erp/pagamenti` (EASY d&agrave; solo la `descrizione`; l'elenco &egrave; a pagine, il ponte segue il link `next`) e lo copia nella tabella `easy_pagamenti`. Chi non c'&egrave; pi&ugrave; in EASY viene tolto (solo se l'elenco arrivato non &egrave; vuoto). I pagamenti in EASY **non si modificano** dall'app: si scelgono soltanto. La voce &quot;.&quot; di EASY non compare.
- **Nuovo cliente EASY:** il campo Pagamento &egrave; ora un **elenco a tendina** (facoltativo). Nella richiesta per EASY va solo la **descrizione** del pagamento, nel campo `pagamento` (come vuole il programmatore).
- **Ordine cliente (v9.2.1):** **Metodo di pagamento** (obbligatorio), **Saldo da pagare con** e il metodo di ogni **acconto** si scelgono dall'**elenco dei pagamenti di EASY** (niente campo separato). Scegliendo un cliente EASY viene proposto come metodo il suo pagamento (campo `pagamento` del cliente in EASY), se c'&egrave; nell'elenco. Senza elenco (script non eseguito / ponte fermo) resta l'elenco fisso di prima. Gli ordini vecchi tengono il loro metodo (es. CARTA DI CREDITO) anche se non &egrave; nell'elenco EASY.
- **Report incassi e contanti:** i pagamenti EASY sono riportati ai tipi di sempre: con CONTANT &rarr; CONTANTI, CARTA / BANCOMAT / POS &rarr; CARTA DI CREDITO, ASSEGN &rarr; ASSEGNO, FINANZ &rarr; FINANZIAMENTO, BONIF &rarr; BONIFICO (o BONIFICO ANTICIPATO nel report per e-mail). Gli altri (RI.BA ecc.) hanno la loro voce (ALTRO nel report della sezione Contanti). Il conteggio dei contanti in mano funziona come prima (cerca CONTANTI nel metodo). Funzione `report-incassi` aggiornata.
- **Per ora** dall'app non si crea e non si modifica nessun pagamento in EASY: si sceglie solo dall'elenco.
- **Installazione:** `supabase/easy-pagamenti.sql` su Supabase; funzione `server-ponte` aggiornata (azione `pagamenti`); ponte `server/ponte.mjs` v1.5.0 sul server (prova: `node ponte.mjs pagamenti`). Facoltativo in `config.json`, voce easy: `"pagamenti_url"` (se manca si usa l'indirizzo dei clienti con /pagamenti al posto di /clienti).

## Modifica del cliente in EASY (v9.3.0, dic 2026)

- Nell'ordine, sulla scheda di un **cliente EASY**, **Modifica dati** apre la finestra del cliente EASY con i dati di EASY (nome, via, citt&agrave;, provincia, CAP, C.F., P.IVA, **due telefoni separati** come in EASY, e-mail, PEC, SDI, pagamento dall'elenco EASY). **Salva in EASY** crea una richiesta in `easy_coda` (tipo `MODIFICA`, `dati` = JSON per EASY); l'ordine prende subito i dati nuovi (poi va salvato l'ordine). Per i clienti non ancora in EASY (richiesta di nuovo cliente in corso) Modifica dati funziona come prima (solo per l'ordine).
- Il ponte (v1.6.0) manda la richiesta con **POST `http://192.168.1.102:8081/ords/easydata1/erp/clienti`** con questo JSON: `idanagrafiche, ragsocfiscale, via, cap, citta, provincia, codfisc, piva, tel1, tel2, email, pagamento, sdi, pec` (campi vuoti = null). Indirizzo: voce `clienti_url` di `config.json` (se manca, la voce `url` senza i filtri ?...).
- Quando EASY ha risposto, la funzione `server-ponte` aggiorna subito la copia `easy_anagrafiche` (la ricerca mostra i dati nuovi) e segna la richiesta CREATO. La copia completa da EASY poi conferma.
- Se il C.F. / P.IVA scritto c'&egrave; gi&agrave; su **un altro** cliente EASY, l'app chiede conferma. Se c'&egrave; gi&agrave; una modifica in attesa per lo stesso cliente, l'app avvisa.
- Nessuno script SQL nuovo (la tabella `easy_coda` accetta gi&agrave; il tipo MODIFICA). Da aggiornare: funzione `server-ponte` e `server/ponte.mjs` sul server.

## Carico macchine verso EASY: tag articolo e consegna (v9.4.0, dic 2026)

- Il carico di una macchina **venduta a un cliente** (richiesta CARICO in `easy_coda`) parte verso EASY **solo quando la macchina &egrave; CONSEGNATA** (prima resta in attesa con la nota "in attesa: la macchina non &egrave; ancora consegnata al cliente").
- Oltre ai campi di prima (`codice_articolo`, `descrizione_articolo`, `serial_number`, `prezzo`, `id_cliente`) vanno a EASY: `marca`, `attrezzo`, `modello` (dal Listino), `data_ordine` = **giorno della consegna** (AAAA-MM-GG, ora italiana) e `id_ordine` = **id AGRIDESK dell'ordine cliente**. Li aggiunge la funzione `server-ponte` al momento dell'invio (niente da cambiare nell'app n&eacute; nel ponte).

## Marche e attrezzi di EASY (v9.5.0, dic 2026)

- **EASY non crea marche n&eacute; attrezzi**: al carico di una macchina venduta (dopo la consegna) `marca` e `attrezzo` vanno col nome **esatto di EASY**.
- Il ponte (v1.7.0) copia ogni ora `.../erp/marche` e `.../erp/attrezzi` (solo `descrizione`) in `easy_marche` / `easy_attrezzi` (insieme ai pagamenti). Prova: `node ponte.mjs elenchi`. Indirizzi: voci `marche_url` / `attrezzi_url` di `config.json` (se mancano: quello dei clienti con /marche, /attrezzi).
- **Listino &gt; Collega a EASY** (solo admin): per ogni marca e attrezzo usati nel Listino (articoli attivi, con il numero di articoli) si sceglie una volta il nome EASY. Quelli scritti uguali (maiuscole e spazi a parte) risultano "uguale in EASY" e vanno da soli. Filtro "solo da sistemare". Il Listino non cambia: i collegamenti sono nella tabella `easy_collegamenti` (tipo, nostro, easy).
- **Al carico** la funzione `server-ponte` usa: collegamento scelto &rarr; altrimenti nome uguale in EASY &rarr; altrimenti il carico **aspetta** (nel dettaglio dell'ordine: "in attesa: marca "X" non c'&egrave; in EASY") e arriva **un messaggio Telegram** nel gruppo AGRIDESK sistema: creare la marca / l'attrezzo in EASY (il carico riparte da solo entro un'ora, alla copia successiva) oppure collegarla in Collega a EASY.
- **Installazione:** `supabase/easy-marche-attrezzi.sql`; funzione `server-ponte` aggiornata; `server/ponte.mjs` v1.7.0 sul server.
- **Matricola (v9.5.1):** al carico verso EASY si usa la matricola **attuale** della macchina (anche se scritta dopo la vendita). Se la macchina non ha matricola, la funzione `server-ponte` ne inventa una: **AGD + numero della macchina** (es. AGD123) e la salva anche sulla macchina in AGRIDESK (modificata da "EASY (matricola inventata)"), perch&eacute; EASY senza matricola non fa il carico.
- **Import Excel del Listino, marchio cambiato (v9.5.2):** se nel file cambi solo il modo di scrivere il **marchio** (es. "MM" &rarr; "M.M." come in EASY) l'articolo viene **rinominato** e non cancellato + creato nuovo, quando per lo stesso attrezzo + modello + note c'&egrave; un solo articolo sparito e una sola riga nuova (come gi&agrave; per le note cambiate). Le macchine in inventario restano sull'articolo.
- **n_riga_ordine (v9.5.3):** al carico va anche `n_riga_ordine` = posizione della riga dell'ordine da cui &egrave; partita la macchina (1, 2, 3... come nel PDF; righe con quantit&agrave; 2 o pi&ugrave; = stesso numero per tutte le macchine).

## Ordini clienti: consegna parziale e consegnati non saldati (v9.0.7 - v9.0.9, dic 2026)

- **Consegna parziale:** con pi&ugrave; macchine in casa, **Consegnato al cliente** chiede quali consegnare adesso (spunte, con modello e matricola) e la data. Quelle non spuntate restano in casa per il cliente e si consegnano dopo con lo stesso pulsante. Nell'elenco compare **CONSEGNATO IN PARTE 1/3**; l'ordine risulta consegnato solo quando sono uscite tutte.
- **Componenti del set:** nel dettaglio e nel PDF, sotto una riga SET, si vedono i componenti dati al cliente con le loro matricole.
- **Consegnati non saldati:** ordini con **Scontrino**, con almeno una macchina consegnata e non ancora pagati per intero. Le fatture e gli ordini annullati non contano. Nell'elenco hanno l'etichetta **DA SALDARE** con l'importo; filtro stato **Consegnati non saldati (scontrino)**.
- **Report per e-mail, il sabato alle 13:** un PDF con gli ordini non saldati e un secondo PDF con i **rapportini** non saldati (solo con scontrino e scheda chiusa consegnata). Arrivano solo per e-mail, non vengono salvati.
- **Chi riceve cosa:** in **Dati aziendali**, per ogni e-mail si accendono i report: Incassi settimana (luned&igrave; alle 6), Vendite del mese (il primo del mese alle 6), Non saldati (sabato alle 13). Poi **Salva dati aziendali**.
- **Script e file:** `supabase/report-non-saldati.sql`; funzione `report-incassi` (`supabase/report-incassi.ts`) e script Google `google/report-incassi.gs`.

## Rapportini: cliente EASY, pagamento e scheda di riparazione (v9.1.8 - v9.2.10, dic 2026)

- **Cliente:** sempre da EASY (ricerca, dalla richiesta di intervento, oppure **Nuovo cliente**, che lo crea in EASY; lo pu&ograve; fare anche il tecnico).
- **Macchina:** attrezzo, marca, modello e matricola, scelti tra le **macchine del cliente in EASY** o scritti a mano. Dalla richiesta di intervento passano al rapportino.
- **Pagamento:** Scontrino (con il numero) o Fattura, metodo dall'elenco di EASY, acconto con la data, **PAGATO** con la data. Lo segna anche il tecnico. I contanti dei rapportini **non** entrano in Incasso macchine.
- **Scheda EASY:** stato (elenco degli stati delle riparazioni di EASY, copiato ogni ora; un rapportino nuovo parte da IN LAVORAZIONE), operatore (iniziali), data di consegna, ritiro (CLIENTE / NOI / ASSISTENZA), consegna (CLIENTE / NOI), numero scheda con l'eventuale testo dopo il + (es. 1234+GARANZIA) e **note interne**, che non vanno sul PDF del cliente.
- **Invio a EASY:** salvando con lo stato **SCHEDA CHIUSA_CONSEGNATO** e un cliente EASY la scheda parte da sola, **una volta sola**. Se il rapportino si corregge dopo, va rimandata a mano con **Manda di nuovo a EASY**. Il pulsante **Manda a EASY** dice anche cosa manca; accanto si vede se la richiesta &egrave; arrivata, in attesa o rifiutata (con il motivo).
- **Cosa arriva in EASY:** l'uscita come prima riga (DIR_1 / DIR_2 = zona 1 / 2), poi i ricambi; la manodopera solo come importo e tempo, senza una riga sua. Prezzi in euro **IVA esclusa**. La tariffa della manodopera si cambia solo in **Dati aziendali**.
- **Script e file:** `supabase/assistenza-easy-completo.sql` (unico, li contiene tutti); richiesta tipo `RIPARAZIONE` in `easy_coda`; funzione `server-ponte` e ponte `server/ponte.mjs` (v1.8.2 o successiva).

## Buoni: reparto Macchine o Ricambi (v9.2.7, dic 2026)

- Nel nuovo buono si sceglie il **Reparto** (obbligatorio): **Macchine** o **Ricambi**.
- I buoni **Macchine** contano nei report per e-mail (incassi della settimana e vendite del mese) come gli ordini clienti. Se sono pagati in **contanti** entrano in **Incasso macchine**: all'inizio i soldi sono di chi ha fatto il buono, poi si passano col QR e si versano come gli altri (dalla v9.6.1 anche gli assegni).
- I buoni omaggio non sono un incasso. Annullando un buono si toglie anche il suo incasso.
- **Script:** `supabase/buoni-macchine.sql`.

## App magazziniere (v9.6.0, dic 2026, copia di lavoro magazziniere)
- **Cosa e':** una sezione pensata solo per il lavoro del magazziniere, da PC, iPad e telefono (stesso indirizzo dell'app). File `magazziniere-functions.js` e `magazziniere.css`; database `supabase/magazziniere-setup.sql` (da eseguire una volta, solo aggiunte).
- **Ruolo "magazziniere"** (Gestione Utenti > ruolo Magazziniere): entra direttamente nell'app, senza menu, dashboard, prezzi, listini, ordini o notifiche. Nel database non legge e non scrive le altre tabelle (regola restrittiva `blocco_magazzinieri`); le macchine le riceve solo da due funzioni: `mag_elenco()` (senza prezzi) e `mag_azione()`. Admin e operatori la aprono da **Magazzino > App magazziniere** per vedere cosa vede lui.
- **Elenchi (solo macchine di ordini clienti; quelle per il magazzino non compaiono):** *Da preparare* (in casa, ordine arrivato tutto oppure l'ufficio ha premuto "Fai preparare le macchine arrivate" nel dettaglio dell'ordine; prima quelle con un problema), *Pronte, aspettano il cliente* (da avvisare / avvisato il / da richiamare dopo 5 giorni), *Arrivate, aspettano il resto dell'ordine* e *In arrivo per i clienti* (solo da vedere).
- **Robot e antizanzare con installazione** (stessa regola di "senza servizio di installazione": ROBOT o ZANZAR nell'attrezzo o nella riga, ordine non "senza installazione"): niente WhatsApp e niente richiamo; il cliente lo avvisa l'Assistenza. Quando sono PRONTI la Scrivania mostra "pronto: fissare l'installazione" con il pulsante **Installazione fissata**.
- **Dopo PRONTA** nella scheda resta scritto "PRONTA il ... da ... - l'ufficio e' avvisato". Barra di ricerca per matricola, cliente, modello, posto; col lettore di codici a barre basta leggere e premere Invio. Pulsante **Scansiona** per la fotocamera.
- **Scheda della macchina:** per chi e', numero d'ordine, come va consegnata (montata o in scatola), note dell'ordine; **matricola** (scritta, col lettore o con la fotocamera; controllo doppioni; se c'e' una richiesta EASY in attesa la aggiorna); **posto** (facoltativo); **Manca un pezzo / c'e' un problema** (arriva all'ufficio; pulsante Risolto); **PRONTA** (l'ufficio la vede subito nella Scrivania); **Avvisa il cliente su WhatsApp**: apre WhatsApp con il testo pronto (cliente, numero d'ordine, macchine pronte dello stesso ordine, orari) e, dopo la conferma, segna "avvisato il ... da ..." su tutte le macchine pronte dell'ordine.
- **Scrivania dell'ufficio (Da fare):** problemi segnalati, macchine PRONTE da avvisare (una voce per ordine, pulsante Avvisa su WhatsApp), clienti avvisati da 5 giorni o piu' che non hanno ritirato. Si aggiorna tornando alla Dashboard.
- **Ordini clienti:** telefono obbligatorio negli ordini nuovi (per il WhatsApp); casella facoltativa "Il cliente ha dato il consenso privacy" (con la data, colonne `privacy_consenso` e `privacy_data`).
- **Testo WhatsApp:** costanti `MAG_WHATSAPP_ORARI` e `MAG_FIRMA` in `magazziniere-functions.js`; giorni per il richiamo `MAG_GIORNI_RICHIAMO` (5).

## Carico macchine: decidi tu per chi sono (v9.4.0, dic 2026)

- Al salvataggio di un carico (singolo, a raffica, da bolla) si apre la finestra **"Per chi sono le macchine arrivate?"**
  con tutte le macchine in attesa di quel modello: clienti con macchina ordinata, ordinate senza cliente, clienti ancora da ordinare.
- AGRIDESK mette la spunta su una **proposta** (prima i clienti con la macchina gi&agrave; ordinata, da chi aspetta da pi&ugrave; tempo;
  poi le ordinate senza cliente dall'ordine pi&ugrave; vecchio). Si controlla e si cambia; "Conferma" salva, "Annulla il carico" non salva quel modello.
- Le macchine non scelte **restano come sono**: niente pi&ugrave; righe tolte dall'ordine al fornitore, niente clienti rimessi "da ordinare" in automatico.
- Se se ne scelgono meno di quelle arrivate, le altre entrano come disponibili alla vendita.

## Correzione inventario: l'ordine al fornitore non si tocca (v9.4.0)

- "Togli" su una macchina arrivata **da un ordine al fornitore** annulla solo il carico: la macchina torna ORDINATA nello stesso ordine
  (via matricola, data, netto di carico e bolla; via il movimento di carico). L'ordine al fornitore resta intatto.
- Le macchine entrate senza ordine al fornitore si tolgono come prima.
- Database: eseguire una volta `supabase/correzione-tieni-ordine.sql`.

## Report Carichi (v9.4.0, dic 2026)

Inventario Macchine, scheda **Carichi**: tutti i carichi di magazzino divisi per **giorno** (il pi&ugrave; recente in cima) e per **bolla**
(DDT; poi "Senza bolla" e "Sistemazioni"). Per ogni macchina: ora, chi, modello, matricola, cliente o collaboratore in esposizione,
ordine al fornitore a cui &egrave; attaccata oggi (con la consegna), netto e stato di oggi.
- Avvisi: **rossi** (riga d'ordine tolta o cliente rimesso da ordinare dal vecchio carico automatico, riga eliminata, carico poi tolto con la correzione,
  macchina non pi&ugrave; nel quaderno), **arancioni** (macchina dentro un ordine con consegna futura: controlla che sia arrivata da l&igrave;),
  grigi (senza bolla), blu (sistemazioni fatte a mano).
- Filtri: periodo, chi ha caricato, ricerca, "solo le righe da controllare". Pulsante **Scarica Excel**.
- I carichi tolti con la Correzione inventario compaiono barrati (solo per l'admin, dal registro Correzioni).

## Bolle delle macchine - Fase 2 (v9.5.0, dic 2026)

Inventario Macchine, scheda **Bolle**. Database: eseguire una volta `supabase/bolle-setup.sql`.
1. **Registra una bolla**: fornitore, numero DDT (obbligatorio), data, foto o PDF, note. **Prendi le righe da un ordine al fornitore**: la tendina mette nella bolla tutte le macchine in arrivo di quell'ordine (spuntate) e si toglie la spunta a quelle NON arrivate (la quantit&agrave; scende da sola); si possono prendere pi&ugrave; ordini. Oppure si aggiungono i modelli a mano con la quantit&agrave;:
   per ogni modello compaiono le macchine in attesa raggruppate per ordine al fornitore, con la spunta sulla **proposta** di AGRIDESK
   (prima i clienti che aspettano da pi&ugrave; tempo, poi le ordinate senza cliente). Decide chi registra; quelle non scelte entrano come disponibili.
   Una macchina gi&agrave; in un'altra bolla aperta non si pu&ograve; scegliere. **Doppioni**: stesso fornitore + numero non si registra due volte.
   Stato: **Da controllare** (compare nella Scrivania di tutti, pulsante "Controlla").
2. **Confermo: controllata**: nel quaderno le macchine scelte prendono l'**angolino "bolla ricevuta"** (verde anche in basso a sinistra),
   resta scritto "Controllata da [nome] il ...", si apre la **stampa** per l'archivio (timbro "PROCESSATA CON AGRIDESK" e foto). Stato: **Controllata, da caricare**.
3. **Carica la merce**: si leggono le matricole (Invio passa alla successiva), il netto delle ordinate &egrave; quello dell'ordine al fornitore.
   Le macchine entrano in casa con la bolla; il dettaglio dice per ogni ordine al fornitore **"arrivato tutto"** o **"ne restano N in arrivo"**. Stato: **Caricata**.
- **Modifica** solo finch&eacute; &egrave; da controllare. **Annulla bolla**: le macchine tornano solo "in arrivo", gli ordini al fornitore non si toccano.
- Il carico normale (Carico, a raffica) funziona come prima.
- **Stampa**: si stampa la **bolla originale** (foto o PDF, tutte le pagine) con la filigrana nera trasparente in diagonale "PROCESSATA CON AGRIDESK"
  (non copre il testo) e in basso chi l'ha controllata e quando. Senza foto/PDF si stampa il riepilogo.
- **Pulizia annuale**: le foto/PDF delle bolle caricate o annullate da pi&ugrave; di un anno si cancellano da sole (le fa l'admin aprendo la scheda Bolle);
  la bolla resta nell'elenco e nei report, senza il file.

## App magazziniere: "Da caricare" (v9.6.0, dic 2026)
Database: eseguire una volta `supabase/magazziniere-bolle.sql`. Nell'app magazziniere la scheda **Da caricare** elenca le bolle
**controllate** dall'ufficio: per ogni macchina (per chi &egrave;) si legge la matricola (lettore o fotocamera) e si spunta **C'&egrave;**;
**Caricata** le fa entrare in magazzino (netto dell'ordine messo dal database, il magazziniere non vede i prezzi). Le macchine "non c'&egrave;"
restano in arrivo e diventano un problema per l'ufficio; sulla bolla resta scritto cosa non &egrave; arrivato.

## Lettura della bolla con Claude (v9.6.0)
Nella registrazione della bolla, dopo aver scelto la foto o il PDF: **&#10024; Leggi la bolla con Claude**. Claude Sonnet legge numero, data,
fornitore e righe; AGRIDESK riconosce i modelli del listino (codice articolo o modello) e propone le macchine, prima quelle dell'ordine
al fornitore il cui riferimento &egrave; scritto sulla bolla (es. "RIF COUPON N ..." nella nota dell'ordine). Le righe non riconosciute sono elencate.
Si controlla e si salva come sempre.
Attivazione: Edge Function `leggi-bolla` (file `supabase/leggi-bolla.ts`, Verify JWT acceso) e secret `ANTHROPIC_API_KEY`.

## Metodo unico per il carico (v9.6.0)
- La merce si carica **dalla bolla**: pulsante **Carico da bolla** in cima all'Inventario Macchine (apre la scheda Bolle), oppure il magazziniere da "Da caricare".
- **Carico**, **Carico macchine** e **Carico a raffica** (carico senza bolla) restano solo all'**admin**, per le eccezioni (rientri dal conto visione, inventario).
- **Nessuna spunta automatica**: AGRIDESK propone le macchine solo se c'&egrave; un ordine chiaro (riferimento scritto sulla bolla, oppure l'ordine che contiene
  la merce della bolla). Altrimenti sceglie sempre chi registra/carica. Nel carico senza bolla non c'&egrave; mai una spunta proposta.

## Bolle da Telegram (v9.6.0)
Gruppo Telegram delle bolle con un bot dedicato: chi riceve una bolla la manda nel gruppo (foto o PDF). Il bot la salva, la fa leggere a Claude e risponde
"Bolla ricevuta: DDT ... del ..." (oppure "GI&Agrave; REGISTRATA"). In AGRIDESK compare in **Bolle > Da registrare** e nella Scrivania ("Bolla da registrare"):
si apre, si controllano numero/data, si scelgono gli ordini (proposta solo se c'&egrave; un ordine chiaro) e si salva; poi segue il solito controllo e carico.
"Scarta" la annulla. Attivazione: `supabase/bolle-telegram.sql`, Edge Function `bolle-telegram` (Verify JWT legacy spento), secrets BOLLE_BOT_TOKEN,
BOLLE_WEBHOOK_SECRET, BOLLE_CHAT_ID; bot amministratore del gruppo; in Bolle il pulsante **Telegram** (admin) controlla tutto e "Collega il bot".

## Bolle nel menu laterale (v9.6.0)
Le Bolle sono una sezione a s&eacute;: voce **Bolle** nel menu laterale (con il numerino delle bolle da registrare e da controllare),
non pi&ugrave; una scheda dell'Inventario Macchine. Il pulsante **Carico da bolla** dell'Inventario e la Scrivania portano l&igrave;.

## Bolle: kit e matricole lette (v9.6.0)
- Bolle con KIT (es. Stihl: riga 900 "MS 251" e sotto "Composto da" 901-904 con motosega, guida, catena, protezione): Claude riporta SOLO la riga principale;
  le matricole dei componenti ("Serial-Nr") vanno alla riga principale.
- Le matricole lette sulla bolla si vedono nella registrazione e si propongono al carico (ufficio e magazziniere): si controllano sulla macchina.
  Database: `supabase/bolle-matricole.sql` e rieseguire `supabase/magazziniere-bolle.sql`.

## Ordini clienti: togliere una macchina gia' consegnata (v9.6.0)
In **Modifica** dell'ordine si pu&ograve; togliere una riga o abbassare la quantit&agrave; anche se la macchina &egrave; gi&agrave; **consegnata**
(es. aggiunta per errore a un ordine chiuso): si tolgono prima le da ordinare, poi le ordinate, poi quelle in casa e per ultime le consegnate.
Con conferma, la macchina consegnata **torna in casa disponibile** (movimento "ERA CONSEGNATA: TORNA IN CASA DISPONIBILE").
Se era gi&agrave; registrata in EASY per il cliente, va sistemata anche in EASY.

## Stampa automatica delle bolle in negozio (v9.6.0, ponte 1.9.0)
Con "Confermo: controllata" la bolla (originale con la filigrana) va al SERVER aziendale: il ponte la salva in
C:\AGRIDESK\BOLLE\BOLLE <anno>\ e la stampa sulla stampante del negozio (Epson) con SumatraPDF, entro un minuto.
Se non riesce, si apre la stampa da questo dispositivo come prima. Nel dettaglio della bolla: **Stampa in negozio** e **Stampa da qui**.
Sul server: SumatraPDF.exe in C:\AGRIDESK\ponte, voce "stampa" in config.json (programma + nome stampante: `node ponte.mjs stampanti`),
prova con `node ponte.mjs stampa C:\...\file.pdf`, poi riavvio del servizio. Va ridistribuita anche la funzione bolle-telegram.

## Ordini con FATTURA (v9.6.1)
- **Rif. DDT**: con "Fattura" nell'ordine si scrive il riferimento del DDT (numero e data), non piu' la fattura. Stessa colonna `fatture` (nessuno script). Le righe vecchie scritte come fattura restano "fatt. n.".
- **Carico EASY subito**: con Fattura il carico delle macchine verso EASY parte appena la macchina e' in casa (al salvataggio dell'ordine o al carico), senza aspettare la consegna (data = oggi, o la consegna se c'e'). Con lo scontrino resta come prima (alla consegna). File: `supabase/server-ponte.ts` (da ripubblicare).
- **Report settimanale** (`supabase/report-incassi.ts`, da ripubblicare): per gli ordini con Fattura contano solo contanti e assegni (acconti e saldo); carte, bonifici, finanziamenti no. Per i contanti accanto al numero dell'ordine c'e' il riferimento "DDT N. ... DEL ...".
- Report versamenti di cassa (Excel, sezione Contanti): nella colonna documento c'e' "FATTURA - DDT N. ...".
- (v9.6.4) Anche nell'Excel versamenti di cassa gli ordini con FATTURA contano solo contanti e assegni.
- **Assegni come i contanti** (`supabase/contanti-assegni.sql`): acconti e saldi pagati con ASSEGNO (es. "ASSEGNO BANCARIO"), di ordini e buoni MACCHINE, entrano nella sezione Contanti con l'etichetta ASSEGNO: si passano col QR e si segna "Versato in cassa / banca". Solo quelli registrati dopo lo script. Nel report settimanale e nell'Excel versamenti si vede chi li ha / quando sono stati versati.

## v9.6.3 - v9.6.4 (dic 2026)
- **App magazziniere - comande**: in Da preparare e Pronte le macchine dello stesso ordine stanno in un unico riquadro (comanda); ogni macchina si apre ancora con la sua scheda. L'elenco non torna piu' in cima aprendo una macchina. La scritta in basso ("PRONTA...", "Segnalato all'ufficio") sparisce del tutto dopo 2,5 secondi.
- **Dotazione dalla bolla**: nei kit (es. motoseghe Stihl) Claude legge gli accessori (guida, catena, copribarra...) in "dotazione" della riga; si corregge nel modulo della bolla e la vede il magazziniere (Da caricare e scheda della macchina, anche nella ricerca). Colonna macchine_bolle_righe.dotazione.
- **Ordine cliente - Riservato Agrimacch** (non va sul PDF): note interne (macchine_ordini.note_interne); per ogni macchina "Gia' pronta" (non compare al magazziniere) o "Da provare" (etichetta DA PROVARE nell'app magazziniere) (macchine_ordini_righe.gestione). Righe libere: "Consegnata al cliente" con la data (macchine_ordini_righe.consegnata_at), che VA sul PDF ("Consegnato il ...").
- Script: `supabase/ordini-riservato-dotazione.sql` (colonne + mag_elenco + mag_bolle_da_caricare). Da ripubblicare: leggi-bolla e bolle-telegram.
- Manuale bolle e App magazziniere aggiornato (manuali/manuale-bolle.html).

## v9.6.7 (dic 2026)
- **Regola dei SET**: in AGRIDESK si ragiona sempre per VOCI SINGOLE (ordini al fornitore, bolle, quaderno, valore del magazzino). Il codice del set serve a riconoscerlo e dividerlo. **Bolle**: se il codice di una riga e' quello di un set del listino (es. Stihl FA10-011-5710 FSA 30 +AS2+AL1) la riga diventa le righe dei componenti (quantita' x quantita' nel set); matricole e dotazione al componente principale. Solo codice uguale, niente somiglianze di nome.
- **Nota del netto** (`supabase/netto-nota.sql`, colonna macchine_pezzi.netto_nota): nell'ordine al fornitore (Modifica, accanto al netto di ogni modello) si scrive perche' quel netto (prezzo set, promo...). Va sulle macchine dell'ordine e resta dopo il carico: si vede e si corregge nella scheda della macchina (quaderno) ed e' nel report Valore magazzino (dettaglio ed Excel, colonna NOTA DEL NETTO).
- Manuale bolle aggiornato (set divisi nella bolla).

## v9.6.8 (dic 2026)
- **Quaderno**: in ogni modello i quadratini sono in ordine: consegnate, assegnate, disponibili, poi in arrivo / da ordinare (dentro ogni gruppo come prima). Le 4 colonne restano uguali e dentro la pagina; i nomi lunghi vanno a capo (si vedono SET e #).
- **Set da configurare** (Inventario Macchine > Set): riconosce anche batterie/caricatori nel nome (es. "+AS2+AL1", "+2xAS2") e K2 / K4 in fondo al modello. I set configurati senza codice articolo (non riconosciuti sulla bolla) o con un solo componente hanno un avviso arancione. Stessa regola nella Prova lettura delle bolle.
- **Prova lettura bolle**: mostra i set divisi nelle voci singole e la dotazione.
- **Cambia modello** (dettaglio dell'ordine cliente, sotto la riga): per una riga con macchine ancora da ordinare o ordinate (non arrivate, senza bolla, non set) si sceglie il modello nuovo (es. nuova versione). Cambiano la riga dell'ordine (articolo, descrizione, codice; il prezzo al cliente resta) e le macchine: restano allo stesso cliente e nello stesso ordine al fornitore, quindi quaderno, ordini al fornitore, bolle e magazziniere vedono subito il modello nuovo. Il netto d'acquisto torna quello del listino del modello nuovo (sconto merce resta 0); nei Movimenti resta "MODELLO CAMBIATO". Da avvisare il fornitore.

## v9.7.1 (dic 2026)
- **Listini fornitori - Sconto sul listino %** (Carica file): se nel file non c'e' la colonna Netto, si sceglie la colonna Listino IVA esclusa e si scrive lo sconto (es. ECHO): netto = listino meno lo sconto. Vale per qualsiasi fornitore; lo sconto si ricorda per fornitore su quel dispositivo.
- **Ordini al fornitore - ACCESSORI** (`supabase/of-accessori.sql`, colonna macchine_of_ordini.accessori): nella finestra dell'ordine al fornitore (nuovo / segna / modifica) c'e' "Accessori dal listino fornitore": si cercano nei listini fornitori (es. ECHO ACCESSORI) e diventano righe dell'ordine con codice, descrizione, quantita' e netto IVA inclusa (netto fornitore x 1,22). NON si crea l'articolo nel Listino Agrimacch e NON entrano nel quaderno / magazzino. Nell'ordine si tocca la riga per segnarli arrivati (anche in parte). L'ordine e' "arrivato" quando sono arrivate macchine e accessori.
- ECHO accessori 2026: Excel preparato dal PDF (offerta 260002, 348 articoli; descrizioni costruite da sezione e misure; listino IVA esclusa = ivato / 1,22).
- **Accessori nelle bolle**: nella registrazione della bolla, in fondo, "Accessori ordinati al fornitore": quelli ancora in arrivo, da spuntare (con la quantita') se sono arrivati con questa bolla; se Claude legge sulla bolla lo stesso codice li spunta lui. Con "Confermo: controllata" risultano arrivati nell'ordine al fornitore (annullando la bolla tornano in arrivo). Una bolla con soli accessori diventa subito "Caricata". Ogni accessorio dell'ordine ha anche una nota (es. per quale cliente). Colonna macchine_bolle.accessori nello stesso script of-accessori.sql.

## v9.7.2 (dic 2026)
- **Proposte d'ordine delle macchine finite** (`supabase/macchine-proposte.sql`, tabella macchine_proposte): come per i consumabili. Quando un modello del Listino Agrimacch passa da 1 o piu' disponibili a 0 perche' venduto (ordine cliente nuovo o modificato, assegnazione a un cliente nel quaderno) nasce una proposta, se il modello non e' gia' ordinato / da ordinare per il magazzino e non ha gia' una proposta aperta. I modelli gia' a zero prima non contano. Si vede nella Scrivania (Da fare) e in Ordini Fornitore, in cima alla pagina del marchio: quantita' + "Da ordinare" (diventa una riga da ordinare per il magazzino) oppure "Scarta". I set non hanno proposte (contano i componenti).
- **Accessori da ordinare** (Ordini Fornitore > Da ordinare > **Aggiungi riga**; tabella macchine_of_acc_dao in `supabase/of-accessori.sql`): nella ricerca della finestra, sotto i modelli, "Dai listini fornitori": scelto un accessorio (es. codice ECHO) diventa una riga **da ordinare** con quantita', netto e nota (es. per quale cliente). Nel blocco Da ordinare si spunta come le macchine e con "Segna come ordinate" passa nell'ordine al fornitore (riga accessorio); "togli" lo cancella. Anche nella finestra Nuovo ordine / modifica la ricerca dei modelli trova gli accessori dei listini fornitori.

## Ordini clienti: consegna a domicilio (v9.7.8, dic 2026)
- **Nel modulo ordine**, sotto gli articoli, la spunta **Consegna a domicilio**. Il prezzo (IVA inclusa) si compila da solo dal **paese del cliente** e si pu&ograve; cambiare a mano; **usa questa** rimette la tariffa. Se il paese non &egrave; in nessuna zona, o la tariffa non &egrave; ancora impostata, il prezzo si scrive a mano (vuoto = l'ordine non si salva).
- **Variazione di destinazione** (script `supabase/consegna-destinazione.sql`, colonne `destinazione_via` / `destinazione_paese` della riga): se si consegna a un indirizzo diverso da quello del cliente si mette la spunta e si scrivono via e paese (obbligatori). Il prezzo segue il paese di destinazione; l'indirizzo esce nel dettaglio dell'ordine e nel PDF, sotto la riga della consegna. I dati del cliente e EASY non cambiano.
- **Nell'ordine e nel PDF** esce per ultima la riga "SERVIZIO DI CONSEGNA A DOMICILIO" con il prezzo. Con prezzo **0**: "SERVIZIO DI CONSEGNA A DOMICILIO **OMAGGIO**".
- **Sconto:** vale solo sugli articoli, mai sulla consegna (il campo ora si chiama "Sconto sugli articoli"). Con lo sconto, nei totali si vedono Totale articoli, Sconto, Consegna a domicilio, TOTALE.
- **Ordini gi&agrave; salvati:** da Modifica si mette, si cambia o si toglie. Il prezzo salvato non cambia da solo se cambia l'indirizzo o la tariffa.
- **Tariffe:** **Dati aziendali** &rarr; *Consegna a domicilio* (solo admin): zone con importo e comuni, separate dal diritto di uscita. La prima volta ci sono gli stessi comuni del diritto di uscita, senza importi. Vuoto = tariffa non decisa; 0 = omaggio.
- **Conti:** la consegna fa parte del totale dell'ordine, quindi anche degli incassi e delle vendite del mese per operatore. Il ricavo delle singole macchine nei report di Inventario Macchine non la comprende. A EASY non viene mandata.
- **Tecnica:** riga di `macchine_ordini_righe` con `servizio = 'CONSEGNA'`, sempre in fondo (cos&igrave; `n_riga_ordine` delle macchine non cambia); tariffe in `impostazioni_azienda.consegna_zone`. Script: `supabase/consegna-domicilio.sql`. File: `ordini-functions.js`, `azienda-functions.js`, `macchine-report.js`, `macchine-functions.js`, `index.html`, `ordini.css`, `azienda.css`.

## Nuovo cliente in EASY: collegamento automatico dell'ordine (correzione 19/12/2026)
- **Percorso giusto:** nuovo cliente dall'ordine, si completa e si salva l'ordine; quando EASY ha creato il cliente l'ordine si collega **da solo** (alla copia dei clienti, circa ogni 10 minuti) e il carico parte: con Fattura appena la macchina &egrave; in casa, con Scontrino alla consegna.
- **Cosa non andava:** il cliente nuovo si riconosceva solo da C.F. o P.IVA, che dal 7/12/2026 non sono pi&ugrave; obbligatori: senza, l'ordine restava "in attesa" finch&eacute; non si usava Cambia cliente. Inoltre il collegamento si perdeva se il cliente arrivava prima del salvataggio dell'ordine, o se si risalvava un ordine aperto da prima.
- **Adesso:** si riconosce da C.F. / P.IVA oppure da **nome + telefono uguali**. Se in EASY ci sono pi&ugrave; clienti con lo stesso nome e telefono l'app non sceglie: avviso nell'ordine e su Telegram (gruppo AGRIDESK sistema), e si usa Cambia cliente. Gli ordini rimasti indietro (ultimi 60 giorni) si collegano da soli.
- **Se non si collega:** controllare che in EASY nome e telefono siano uguali a quelli scritti nell'ordine.
- **File:** `supabase/server-ponte.ts` (da ripubblicare), `ordini-functions.js`. Nessuno script SQL, il ponte sul server non cambia.

## Ordini clienti: dettaglio a schermo intero (v9.7.8, dic 2026)
Toccando un ordine gi&agrave; fatto, la finestra con il dettaglio e i pulsanti si apre a **schermo intero** (PC, iPad e telefono), come quelle degli Ordini Fornitore. In `index.html` la finestra `ord-dettaglio-modal` ha la classe `modal-intera`.
