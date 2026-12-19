# Note per il programmatore di EASY

Aggiornato: 19 dicembre 2026

## Cose da chiedere al programmatore

### 1. Elenco delle macchine (attrezzo + matricola) del cliente - FATTO 7/12/2026 (GET .../erp/macchine?idanagrafiche=)
Nelle richieste di intervento l'app deve poter pescare **la macchina del cliente** (attrezzo e matricola) su cui
intervenire. Serve una chiamata che, dato il cliente EASY, restituisca l'elenco delle sue macchine con attrezzo
e matricola.

### 2. Elenco clienti per categoria merceologica (newsletter) + consenso privacy
Vogliamo una maschera in AGRIDESK dove interroghiamo EASY per avere l'elenco di tutti i clienti che possiedono,
ad esempio, un trattorino rasaerba, per mandare una newsletter o filtrare per numero di telefono o e-mail.
- Quali sono le **categorie merceologiche** in EASY? Ci servono per interrogarle correttamente.
- Serve una chiamata che dia i clienti filtrati per categoria.
- Solo i clienti che hanno accettato il **consenso privacy**, che metteremo in fase di ordine (sara' un campo
  obbligatorio, da definire).

### 4. Scheda di intervento dal rapportino (NUOVO 7/12/2026)
Il rapportino del tecnico in AGRIDESK deve compilare la **scheda di intervento in EASY**.
- **Elenco degli stati della scheda** (chiamata ORDS, solo lettura, come i pagamenti): ci serve la descrizione esatta
  di ogni stato e quale stato vuol dire "scheda chiusa consegnato".
- **Creazione della scheda** (POST, come la coda dei clienti): parte quando in AGRIDESK la scheda passa a
  "chiusa consegnato". EASY deve rispondere con l'**ID della scheda**, che scriviamo sul rapportino.
  Dati che possiamo mandare: id_cliente EASY, data intervento, data di consegna, operatore (iniziali, uguali a EASY),
  tecnico, marca / attrezzo / modello / matricola della macchina del cliente, lavori eseguiti, ricambi (codice,
  descrizione, quantita', prezzo), ore di manodopera, uscita, totale, Scontrino o Fattura, numero scontrino,
  metodo di pagamento (descrizione dei pagamenti EASY), acconto, pagato.
  Quali campi vuole EASY e con che nomi?
- **Cambio di stato**: se in AGRIDESK si cambia lo stato di una scheda gia' creata, deve cambiare anche in EASY
  (serve una chiamata per aggiornare lo stato dato l'ID della scheda).
- Per marca / attrezzo / modello / matricola usiamo l'elenco delle macchine del cliente (punto 1).

### 3. Modifica dell'anagrafica di un cliente esistente - FATTO 7/12/2026 (POST .../erp/clienti con idanagrafiche)
Vogliamo rendere **obbligatorio il codice fiscale o la partita IVA**. Se in EASY un cliente non ce l'ha, dall'app
dobbiamo poterlo **aggiungere**, quindi serve poter **modificare l'anagrafica** di un cliente gia' esistente
(es. anche telefono cambiato).

### 5. Consegna a domicilio dell'ordine cliente (NUOVO 19/12/2026)
Negli ordini clienti di AGRIDESK c'e' il **servizio di consegna a domicilio**, con il prezzo secondo la zona del
cliente. Oggi a EASY mandiamo solo le macchine vendute (richiesta di carico su POST .../erp/coda), quindi la consegna
in EASY non arriva. Vorremmo mandarla, come facciamo gia' con il diritto di uscita nella scheda di riparazione
(righe DIR_1, DIR_2).
- **Con quale codice** la vuole EASY? Per esempio CONS_1, CONS_2 secondo la zona.
- **Si puo' ricevere insieme alle macchine dell'ordine** (stesso id_ordine), anche se non ha una matricola?
- **Consegna in omaggio**: come la vuole EASY quando il prezzo e' 0?

---

## Cose da aggiungere noi (in AGRIDESK) quando il programmatore ha fatto il suo lavoro

### Dopo il punto 1 (macchine del cliente) - FATTO 7/12/2026 (ponte v1.8.0, tabelle easy_macchine)
- Prossimo: chiamata per leggere anche lo storico delle riparazioni della macchina scelta.
- Richieste di intervento e rapportini: scelto il cliente EASY, elenco delle sue macchine (marca, attrezzo, modello,
  matricola se presente) da cui scegliere quella dell'intervento.

### Dopo il punto 2 (categorie + consenso)
- Nuova maschera "Elenco clienti": filtro per categoria merceologica, poi per telefono / e-mail, solo con consenso
  privacy; esportazione dell'elenco per la newsletter.
- Ordine: campo obbligatorio del consenso privacy (da definire insieme).

### Dopo il punto 4 (scheda di intervento)
- Il ponte manda a EASY i rapportini con easy_scheda_invio = DA_MANDARE (crea la scheda, scrive easy_scheda_id)
  e DA_AGGIORNARE (cambio di stato). Colonne gia' pronte: supabase/rapportini-pagamento.sql.
- Il ponte copia gli stati della scheda di EASY nella tabella easy_stati_scheda (oggi ci sono due stati provvisori).
- Rapportino: marca / attrezzo / modello / matricola scelti dalle macchine del cliente (punto 1).

### Dopo il punto 3 (modifica anagrafica)
- Scheda cliente nell'ordine: "Modifica dati" manda le modifiche anche a EASY (oggi valgono solo per l'ordine).
- Codice fiscale o partita IVA obbligatori anche per i clienti gia' in EASY: se mancano, l'app li chiede e li
  aggiunge in EASY.

### Dopo il punto 5 (consegna a domicilio)
- Mandare a EASY anche la consegna a domicilio dell'ordine, con il codice e nel modo decisi dal programmatore.
