# Note per il programmatore di EASY

Aggiornato: 1 dicembre 2026

## Cose da chiedere al programmatore

### 1. Elenco delle macchine (attrezzo + matricola) del cliente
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

### 3. Modifica dell'anagrafica di un cliente esistente - FATTO 7/12/2026 (POST .../erp/clienti con idanagrafiche)
Vogliamo rendere **obbligatorio il codice fiscale o la partita IVA**. Se in EASY un cliente non ce l'ha, dall'app
dobbiamo poterlo **aggiungere**, quindi serve poter **modificare l'anagrafica** di un cliente gia' esistente
(es. anche telefono cambiato).

---

## Cose da aggiungere noi (in AGRIDESK) quando il programmatore ha fatto il suo lavoro

### Dopo il punto 1 (macchine del cliente)
- Richieste di intervento: scelto il cliente EASY, elenco delle sue macchine (attrezzo + matricola) da cui scegliere
  quella dell'intervento.

### Dopo il punto 2 (categorie + consenso)
- Nuova maschera "Elenco clienti": filtro per categoria merceologica, poi per telefono / e-mail, solo con consenso
  privacy; esportazione dell'elenco per la newsletter.
- Ordine: campo obbligatorio del consenso privacy (da definire insieme).

### Dopo il punto 3 (modifica anagrafica)
- Scheda cliente nell'ordine: "Modifica dati" manda le modifiche anche a EASY (oggi valgono solo per l'ordine).
- Codice fiscale o partita IVA obbligatori anche per i clienti gia' in EASY: se mancano, l'app li chiede e li
  aggiunge in EASY.
