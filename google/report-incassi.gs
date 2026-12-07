// ============================================================
// AGRIDESK - REPORT INCASSI MACCHINE PER E-MAIL (v8.5.0)
// ------------------------------------------------------------
// Script Google SEPARATO dagli altri.
// (script.google.com > Nuovo progetto > nome "AGRIDESK report incassi" > incolla tutto)
// Meglio con l'account aziendale (lo stesso degli altri script): le mail partono da li'.
//
// Cosa fa (controlla ogni 5 minuti):
//   - il LUNEDI' dalle 6:00 manda il report della settimana appena finita (da lunedi' a domenica,
//     cosi' ci sono anche le fiere della domenica): le battute degli ordini clienti giorno per giorno
//     e i totali per tipo di pagamento;
//   - il PRIMO DEL MESE dalle 6:00 manda il report del mese prima:
//     per ogni operatore gli ordini saldati, le macchine e il totale venduto;
//   - il SABATO dalle 13:00 (dic 2026) manda le macchine CONSEGNATE CON SCONTRINO e NON SALDATE
//     e, in un secondo PDF, i RAPPORTINI CON SCONTRINO NON SALDATI (situazione del momento; le fatture
//     non contano). Solo PDF, non vengono salvati da nessuna parte;
//   - i report chiesti a mano dal pannello Dati aziendali ("Invia adesso").
// Settimana e mese hanno due allegati: PDF ed Excel. I destinatari si scelgono nell'app,
// in Dati aziendali > Report per e-mail: per ogni e-mail i pulsanti dei report che riceve.
// Se un report non ha nessun destinatario, semplicemente non parte.
// Per fare i file lo script crea un foglio Google temporaneo e poi lo mette nel cestino.
//
// DA COMPILARE: la riga CHIAVE qui sotto (uguale al secret REPORT_SCRIPT_KEY su Supabase).
// Poi: esegui "diagnosi" (la prima volta Consenti i permessi), poi "provaSettimana"
// e "provaMese" (arrivano le mail di prova), infine "installaAttivatore" (una volta sola).
// ============================================================

const FUNZIONE_URL = 'https://uiypndhemhgljceylqzl.supabase.co/functions/v1/report-incassi';
const CHIAVE = 'INCOLLA_QUI_LA_CHIAVE';
// Chiave pubblica dell'app (la stessa di app.js, non e' segreta): Supabase la vuole per far passare la chiamata
const SUPABASE_PUBLISHABLE = 'sb_publishable_OVFwbbEr_x9ElXSwu7tNcQ_5qtiUwjE';
const LOGO_APP = 'https://magazzino.agrimacch.it/logo.png';   // se in Dati aziendali non c'e' un logo
const ORA_SETTIMANA = 6;      // lunedi' alle 6:00
const MINUTO_SETTIMANA = 0;
const ORA_INVIO = 6;          // primo del mese alle 6:00
const MINUTO_INVIO = 0;
const ORA_NON_SALDATI = 13;   // sabato alle 13:00
const MINUTO_NON_SALDATI = 0;
const FUSO = 'Europe/Rome';

// Colori dei report dell'app (stessi dei PDF)
const VERDE_SCURO = '#3f5a2c';
const VERDE_LINEA = '#5a7d3a';
const VERDE_CHIARO = '#eef3ea';
const VERDE_GIORNO = '#f6f9f3';
const GRIGIO = '#6b7280';
const FONT = 'Arial';
const EURO = '"€" #,##0.00';

// ------------------------------------------------------------
// Attivatore: ogni 5 minuti
// ------------------------------------------------------------
function controlla() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;        // c'e' gia' un invio in corso
  try {
    const adesso = new Date();
    const oggi = Utilities.formatDate(adesso, FUSO, 'yyyy-MM-dd');
    const minuti = Number(Utilities.formatDate(adesso, FUSO, 'H')) * 60 + Number(Utilities.formatDate(adesso, FUSO, 'm'));
    const dopoOra = minuti >= ORA_INVIO * 60 + MINUTO_INVIO;
    const dopoOraSettimana = minuti >= ORA_SETTIMANA * 60 + MINUTO_SETTIMANA;
    const giornoSett = Number(Utilities.formatDate(adesso, FUSO, 'u'));   // 1 = lunedi' ... 6 = sabato, 7 = domenica
    const giornoMese = Number(Utilities.formatDate(adesso, FUSO, 'd'));
    const props = PropertiesService.getScriptProperties();

    // Settimana appena finita: lunedi' dalle 6:00 (se lunedi' non e' partito, ci riprova il martedi')
    if ((giornoSett === 1 && dopoOraSettimana) || giornoSett === 2) {
      const lunedi = piuGiorni(oggi, 1 - giornoSett - 7);
      if (props.getProperty('ultimaSettimana') !== lunedi) {
        try {
          inviaSettimana(lunedi);
          props.setProperty('ultimaSettimana', lunedi);
        } catch (e) { console.error('Report settimana ' + lunedi + ': ' + e.message); }
      }
    }

    // Mese: il primo del mese dalle 6:00 (se non e' partito, ci riprova il 2)
    if ((giornoMese === 1 && dopoOra) || giornoMese === 2) {
      const primo = oggi.slice(0, 8) + '01';
      const prec = piuGiorni(primo, -1);                 // ultimo giorno del mese prima
      const chiave = prec.slice(0, 7);
      if (props.getProperty('ultimoMese') !== chiave) {
        try {
          inviaMese(Number(prec.slice(0, 4)), Number(prec.slice(5, 7)));
          props.setProperty('ultimoMese', chiave);
        } catch (e) { console.error('Report mese ' + chiave + ': ' + e.message); }
      }
    }

    // Consegnati non saldati: sabato dalle 13:00 (se non e' partito, ci riprova la domenica)
    const dopoOraNonSaldati = minuti >= ORA_NON_SALDATI * 60 + MINUTO_NON_SALDATI;
    if ((giornoSett === 6 && dopoOraNonSaldati) || giornoSett === 7) {
      const sabato = giornoSett === 6 ? oggi : piuGiorni(oggi, -1);
      if (props.getProperty('ultimiNonSaldati') !== sabato) {
        try {
          inviaNonSaldati();
          props.setProperty('ultimiNonSaldati', sabato);
        } catch (e) { console.error('Report non saldati ' + sabato + ': ' + e.message); }
      }
    }

    // Report chiesti a mano dal pannello Dati aziendali
    const richieste = chiama({ azione: 'richieste' }).richieste || [];
    richieste.forEach(function (r) {
      try {
        let mandato;
        if (r.tipo === 'SETTIMANA') mandato = inviaSettimana(r.dal);
        else if (r.tipo === 'NON_SALDATI') mandato = inviaNonSaldati();
        else mandato = inviaMese(Number(r.dal.slice(0, 4)), Number(r.dal.slice(5, 7)));
        if (mandato === false) throw new Error('Nessuno riceve questo report: scegli i destinatari in Dati aziendali');
        chiama({ azione: 'fatto', id: r.id });
      } catch (e) {
        console.error('Richiesta ' + r.id + ': ' + e.message);
        try { chiama({ azione: 'fatto', id: r.id, errore: e.message }); } catch (e2) { /* riprova al giro dopo */ }
      }
    });
  } finally {
    lock.releaseLock();
  }
}

// ------------------------------------------------------------
// Invii
// ------------------------------------------------------------
function inviaSettimana(giorno) {
  const j = chiama({ azione: 'settimana', dal: giorno });
  const r = j.report;
  if (!haDestinatari(j.destinatari, 'settimana')) return false;
  const file = creaFile(r.nomeFile, function (ss) { return foglioSettimana(ss, r, j.azienda); });
  const righeTot = r.totaliMetodo.filter(function (m) { return m.totale > 0; }).map(function (m) {
    return rigaMail(m.metodo, euro(m.totale));
  }).join('');
  manda(j.destinatari, r.titolo,
    '<p>Ciao,<br>in allegato il report degli incassi macchine della settimana dal <strong>' + dataIt(r.dal) +
    '</strong> al <strong>' + dataIt(r.al) + '</strong> (PDF ed Excel).</p>' +
    tabellaMail((righeTot || rigaMail('Nessun incasso', euro(0))) + rigaMail('<strong>Totale settimana</strong>', '<strong>' + euro(r.totale) + '</strong>', true)) +
    '<p style="color:' + GRIGIO + ';font-size:12px">' + r.battute + (r.battute === 1 ? ' battuta' : ' battute') + '. Contano acconti e saldi degli ordini clienti di AGRIDESK, nel giorno in cui sono stati battuti.</p>',
    file);
}

function inviaMese(anno, mese) {
  const j = chiama({ azione: 'mese', anno: anno, mese: mese });
  const r = j.report;
  if (!haDestinatari(j.destinatari, 'mese')) return false;
  const file = creaFile(r.nomeFile, function (ss) { return foglioMese(ss, r, j.azienda); });
  const righe = r.righe.map(function (x) {
    return rigaMail(x.operatore + ' <span style="color:' + GRIGIO + '">(' + x.ordini + (x.ordini === 1 ? ' ordine, ' : ' ordini, ') + x.macchine + (x.macchine === 1 ? ' macchina)' : ' macchine)') + '</span>', euro(x.totale));
  }).join('');
  manda(j.destinatari, r.titolo,
    '<p>Ciao,<br>in allegato il report delle macchine vendute a <strong>' + r.titolo.replace('Macchine vendute - ', '') + '</strong> per operatore (PDF ed Excel).</p>' +
    tabellaMail((righe || rigaMail('Nessun ordine saldato', euro(0))) + rigaMail('<strong>Totale mese</strong>', '<strong>' + euro(r.totali.totale) + '</strong>', true)) +
    '<p style="color:' + GRIGIO + ';font-size:12px">Contano gli ordini clienti saldati nel mese (data del saldo), con il totale dell\'ordine intero, assegnati a chi ha fatto l\'ordine. Gli ordini annullati non contano.</p>',
    file);
}

// dic 2026: i destinatari si scelgono per report; se nessuno riceve questo report non si manda nulla
function haDestinatari(lista, nome) {
  if (lista && lista.length) return true;
  console.log('Report ' + nome + ': nessun destinatario scelto in AGRIDESK > Dati aziendali, non mandato.');
  return false;
}

// Consegnati con scontrino e non saldati + rapportini con scontrino non saldati (situazione di adesso).
// Due PDF distinti nella stessa mail (solo quelli che hanno righe). I file non si salvano.
function inviaNonSaldati() {
  const j = chiama({ azione: 'nonsaldati' });
  const r = j.report;
  const rp = j.rapportini;               // null se Supabase non ha ancora le colonne dei rapportini
  if (!haDestinatari(j.destinatari, 'consegnati non saldati')) return false;
  const nRap = rp ? rp.righe.length : 0;
  const oggetto = 'Non saldati al ' + dataIt(r.al) + ' - macchine consegnate e rapportini';
  if (!r.righe.length && !nRap) {
    manda(j.destinatari, oggetto,
      '<p>Ciao,<br>al <strong>' + dataIt(r.al) + '</strong> non ci sono macchine consegnate n&eacute; rapportini con scontrino non saldati.</p>', null);
    return true;
  }
  const allegati = [];
  let corpo = '<p>Ciao,<br>situazione al <strong>' + dataIt(r.al) + '</strong> di quello che <strong>con scontrino</strong> non &egrave; ancora saldato (in allegato i PDF).</p>';

  corpo += '<p style="margin:14px 0 4px;font-weight:bold;color:' + VERDE_SCURO + '">Macchine consegnate non saldate</p>';
  if (r.righe.length) {
    allegati.push(creaFile(r.nomeFile, function (ss) { return foglioNonSaldati(ss, r, j.azienda); }, true).pdf);
    corpo += tabellaMail(righeMail(r.righe, function (x) {
      return x.cliente + ' <span style="color:' + GRIGIO + '">(ord. ' + x.ordine + ', consegna ' + x.consegnaIt + ')</span>';
    }) + rigaMail('<strong>Totale (' + r.totali.ordini + (r.totali.ordini === 1 ? ' ordine' : ' ordini') + ')</strong>', '<strong>' + euro(r.totali.daSaldare) + '</strong>', true));
  } else {
    corpo += '<p style="color:' + GRIGIO + '">Nessuna.</p>';
  }

  if (rp) {
    corpo += '<p style="margin:14px 0 4px;font-weight:bold;color:' + VERDE_SCURO + '">Rapportini non saldati</p>';
    if (nRap) {
      allegati.push(creaFile(rp.nomeFile, function (ss) { return foglioRapportiniNonSaldati(ss, rp, j.azienda); }, true).pdf);
      corpo += tabellaMail(righeMail(rp.righe, function (x) {
        return x.cliente + ' <span style="color:' + GRIGIO + '">(rapp. ' + x.numero + ', consegna ' + x.dataIt + ')</span>';
      }) + rigaMail('<strong>Totale (' + rp.totali.rapportini + (rp.totali.rapportini === 1 ? ' rapportino' : ' rapportini') + ')</strong>', '<strong>' + euro(rp.totali.daSaldare) + '</strong>', true));
    } else {
      corpo += '<p style="color:' + GRIGIO + '">Nessuno.</p>';
    }
  }
  const totale = (r.totali.daSaldare || 0) + (rp ? rp.totali.daSaldare || 0 : 0);
  corpo += tabellaMail(rigaMail('<strong>TOTALE DA INCASSARE</strong>', '<strong>' + euro(totale) + '</strong>', true)) +
    '<p style="color:' + GRIGIO + '">Le fatture non sono comprese. Consegna "in parte" = solo alcune macchine dell\'ordine sono state consegnate.</p>';
  manda(j.destinatari, oggetto, corpo, allegati);
  return true;
}

// Prime 15 righe nella mail (le altre nel PDF)
function righeMail(lista, testo) {
  return lista.slice(0, 15).map(function (x) { return rigaMail(testo(x), euro(x.daSaldare)); }).join('') +
    (lista.length > 15 ? rigaMail('<em>... e altri ' + (lista.length - 15) + ' (vedi il PDF)</em>', '') : '');
}

function manda(destinatari, oggetto, corpo, file) {
  const mail = {
    to: destinatari.join(','),
    subject: oggetto,
    htmlBody: '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#111827">' + corpo +
      '<p style="color:' + GRIGIO + ';font-size:12px">Mail automatica di AGRIDESK.</p></div>',
    name: 'AGRIDESK'
  };
  if (Array.isArray(file)) { if (file.length) mail.attachments = file; }
  else if (file) mail.attachments = file.xlsx ? [file.pdf, file.xlsx] : [file.pdf];
  MailApp.sendEmail(mail);
}

function rigaMail(sx, dx, totale) {
  const st = totale ? 'border-top:2px solid ' + VERDE_LINEA + ';background:' + VERDE_CHIARO + ';' : 'border-bottom:1px solid #e5e7eb;';
  return '<tr><td style="padding:6px 10px;' + st + '">' + sx + '</td><td style="padding:6px 10px;text-align:right;white-space:nowrap;' + st + '">' + dx + '</td></tr>';
}

function tabellaMail(righe) {
  return '<table style="border-collapse:collapse;min-width:320px;margin:8px 0 12px">' + righe + '</table>';
}

// ------------------------------------------------------------
// Foglio della settimana
// ------------------------------------------------------------
function foglioSettimana(ss, r, azienda) {
  const sh = ss.getSheets()[0];
  sh.setName('Settimana');
  [100, 220, 75, 145, 75, 100].forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
  let riga = intestazione(sh, 6, r.titolo, 'dal ' + giornoLungo(r.dal) + ' a ' + giornoLungo(r.al), azienda);

  intestazioneTabella(sh, riga, ['Giorno', 'Cliente', 'Ordine', 'Pagamento', 'Chi li ha', 'Importo']);
  riga++;
  r.giorni.forEach(function (g) {
    // riga del giorno con il suo totale
    sh.getRange(riga, 1, 1, 5).merge().setValue(g.giorno + ' ' + g.dataIt);
    sh.getRange(riga, 6).setValue(g.totale).setNumberFormat(EURO);
    sh.getRange(riga, 1, 1, 6).setFontWeight('bold').setBackground(VERDE_GIORNO).setFontColor(VERDE_SCURO)
      .setBorder(true, null, true, null, null, null, '#d6e2cc', SpreadsheetApp.BorderStyle.SOLID);
    riga++;
    if (!g.battute.length) {
      sh.getRange(riga, 2, 1, 5).merge().setValue('Nessuna battuta').setFontColor(GRIGIO).setFontStyle('italic');
      riga++;
      return;
    }
    const valori = g.battute.map(function (b) {
      return ['', b.cliente + (b.annullato ? ' (ORDINE ANNULLATO)' : ''), b.ordine, b.metodo, b.ricevuto || '', b.importo];
    });
    sh.getRange(riga, 1, valori.length, 6).setValues(valori)
      .setBorder(null, null, true, null, null, true, '#e5e7eb', SpreadsheetApp.BorderStyle.SOLID);
    sh.getRange(riga, 6, valori.length, 1).setNumberFormat(EURO);
    // nomi lunghi: vanno a capo invece di tagliarsi
    sh.getRange(riga, 1, valori.length, 6).setVerticalAlignment('top');
    sh.getRange(riga, 2, valori.length, 1).setWrap(true);
    sh.getRange(riga, 4, valori.length, 1).setWrap(true);
    sh.getRange(riga, 3, valori.length, 1).setHorizontalAlignment('center');
    sh.getRange(riga, 5, valori.length, 1).setHorizontalAlignment('center');
    riga += valori.length;
  });

  // Totali per tipo di pagamento
  riga++;
  sh.getRange(riga, 1, 1, 6).merge().setValue('Totali della settimana per tipo di pagamento')
    .setFontWeight('bold').setFontColor(VERDE_SCURO).setFontSize(11);
  riga++;
  intestazioneTabella(sh, riga, ['', 'Pagamento', '', '', '', 'Importo']);
  sh.getRange(riga, 2, 1, 4).merge();
  riga++;
  r.totaliMetodo.forEach(function (m) {
    sh.getRange(riga, 2, 1, 4).merge().setValue(m.metodo);
    sh.getRange(riga, 6).setValue(m.totale).setNumberFormat(EURO);
    sh.getRange(riga, 2, 1, 5).setBorder(null, null, true, null, null, null, '#e5e7eb', SpreadsheetApp.BorderStyle.SOLID);
    if (!(m.totale > 0)) sh.getRange(riga, 2, 1, 5).setFontColor(GRIGIO);
    riga++;
  });
  rigaTotale(sh, riga, 2, 'TOTALE SETTIMANA', r.totale, 6);
  riga += 2;
  nota(sh, riga, 6, r.battute + (r.battute === 1 ? ' battuta' : ' battute') +
    '. Contano acconti e saldi degli ordini clienti di AGRIDESK nel giorno in cui sono stati battuti (senza distinguere acconto o saldo). Anche i buoni MACCHINE. Chi li ha = per i contanti chi li ha adesso (CASSA se gi\u00e0 versati), per gli assegni chi li ha ricevuti (vuoto per gli altri pagamenti).');
  return sh;
}

// ------------------------------------------------------------
// Foglio del mese
// ------------------------------------------------------------
function foglioMese(ss, r, azienda) {
  const sh = ss.getSheets()[0];
  sh.setName('Mese');
  [230, 110, 110, 170].forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
  let riga = intestazione(sh, 4, r.titolo, 'ordini saldati dal ' + dataIt(r.dal) + ' al ' + dataIt(r.al), azienda);

  intestazioneTabella(sh, riga, ['Operatore', 'Ordini', 'Macchine', 'Totale venduto']);
  sh.getRange(riga, 2, 1, 2).setHorizontalAlignment('center');
  riga++;
  if (r.righe.length) {
    const valori = r.righe.map(function (x) { return [x.operatore, x.ordini, x.macchine, x.totale]; });
    sh.getRange(riga, 1, valori.length, 4).setValues(valori)
      .setBorder(null, null, true, null, null, true, '#e5e7eb', SpreadsheetApp.BorderStyle.SOLID);
    sh.getRange(riga, 2, valori.length, 2).setHorizontalAlignment('center');
    sh.getRange(riga, 4, valori.length, 1).setNumberFormat(EURO);
    for (let i = 1; i < valori.length; i += 2) sh.getRange(riga + i, 1, 1, 4).setBackground('#fafafa');
    riga += valori.length;
  } else {
    sh.getRange(riga, 1, 1, 4).merge().setValue('Nessun ordine saldato nel mese').setFontColor(GRIGIO).setFontStyle('italic');
    riga++;
  }
  sh.getRange(riga, 1, 1, 4).setValues([['TOTALE', r.totali.ordini, r.totali.macchine, r.totali.totale]]);
  sh.getRange(riga, 2, 1, 2).setHorizontalAlignment('center');
  sh.getRange(riga, 4).setNumberFormat(EURO);
  sh.getRange(riga, 1, 1, 4).setFontWeight('bold').setBackground(VERDE_CHIARO).setFontColor(VERDE_SCURO)
    .setBorder(true, null, null, null, null, null, VERDE_LINEA, SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
  riga += 2;
  nota(sh, riga, 4, 'Ordini clienti saldati nel mese (data del saldo), totale dell\'ordine intero, assegnati a chi ha fatto l\'ordine. Gli ordini annullati non contano.');
  return sh;
}

// ------------------------------------------------------------
// Foglio dei consegnati non saldati (dic 2026)
// ------------------------------------------------------------
function foglioNonSaldati(ss, r, azienda) {
  const sh = ss.getSheets()[0];
  sh.setName('Non saldati');
  [80, 70, 190, 95, 55, 85, 80, 90].forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
  let riga = intestazione(sh, 8, r.titolo, 'ordini con scontrino, macchine consegnate e non ancora saldate', azienda);

  intestazioneTabella(sh, riga, ['Consegna', 'Ordine', 'Cliente', 'Telefono', 'Oper.', 'Totale', 'Acconti', 'Da saldare']);
  sh.getRange(riga, 6, 1, 3).setHorizontalAlignment('right');
  riga++;
  const valori = r.righe.map(function (x) {
    return [x.consegnaIt + (x.parziale ? ' (in parte)' : ''), x.ordine, x.cliente, x.telefono, x.operatore, x.totale, x.acconto, x.daSaldare];
  });
  sh.getRange(riga, 1, valori.length, 8).setValues(valori)
    .setVerticalAlignment('top')
    .setBorder(null, null, true, null, null, true, '#e5e7eb', SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange(riga, 3, valori.length, 1).setWrap(true);
  sh.getRange(riga, 1, valori.length, 1).setWrap(true);
  sh.getRange(riga, 2, valori.length, 1).setHorizontalAlignment('center');
  sh.getRange(riga, 5, valori.length, 1).setHorizontalAlignment('center');
  sh.getRange(riga, 6, valori.length, 3).setNumberFormat(EURO);
  sh.getRange(riga, 8, valori.length, 1).setFontWeight('bold').setFontColor('#b42318');
  for (let i = 1; i < valori.length; i += 2) sh.getRange(riga + i, 1, 1, 8).setBackground('#fafafa');
  riga += valori.length;
  sh.getRange(riga, 1, 1, 5).merge().setValue('TOTALE (' + r.totali.ordini + (r.totali.ordini === 1 ? ' ordine)' : ' ordini)'));
  sh.getRange(riga, 6, 1, 3).setValues([[r.totali.totale, r.totali.acconti, r.totali.daSaldare]]).setNumberFormat(EURO);
  sh.getRange(riga, 1, 1, 8).setFontWeight('bold').setBackground(VERDE_CHIARO).setFontColor(VERDE_SCURO)
    .setBorder(true, null, null, null, null, null, VERDE_LINEA, SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
  riga += 2;
  nota(sh, riga, 8, 'Ordini clienti con documento SCONTRINO, non annullati, con almeno una macchina consegnata e non segnati come pagati. ' +
    'Da saldare = totale meno acconti versati. "(in parte)" = non tutte le macchine dell\'ordine sono state consegnate. Le fatture non sono comprese.');
  return sh;
}

// Foglio dei rapportini non saldati (dic 2026)
function foglioRapportiniNonSaldati(ss, r, azienda) {
  const sh = ss.getSheets()[0];
  sh.setName('Rapportini');
  [72, 72, 185, 95, 70, 80, 75, 90].forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
  let riga = intestazione(sh, 8, r.titolo, 'rapportini di intervento con scontrino non ancora saldati', azienda);
  intestazioneTabella(sh, riga, ['Consegna', 'Rapp.', 'Cliente', 'Telefono', 'Tecnico', 'Totale', 'Acconti', 'Da saldare']);
  sh.getRange(riga, 6, 1, 3).setHorizontalAlignment('right');
  riga++;
  const valori = r.righe.map(function (x) {
    return [x.dataIt, x.numero + (x.scontrino ? '\nscontr. ' + x.scontrino : ''), x.cliente + (x.metodo ? ' (' + x.metodo + ')' : ''), x.telefono, x.tecnico, x.totale, x.acconto, x.daSaldare];
  });
  sh.getRange(riga, 1, valori.length, 8).setValues(valori).setVerticalAlignment('top')
    .setBorder(null, null, true, null, null, true, '#e5e7eb', SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange(riga, 3, valori.length, 1).setWrap(true);
  sh.getRange(riga, 2, valori.length, 1).setHorizontalAlignment('center');
  sh.getRange(riga, 5, valori.length, 1).setHorizontalAlignment('center');
  sh.getRange(riga, 6, valori.length, 3).setNumberFormat(EURO);
  sh.getRange(riga, 8, valori.length, 1).setFontWeight('bold').setFontColor('#b42318');
  for (let i = 1; i < valori.length; i += 2) sh.getRange(riga + i, 1, 1, 8).setBackground('#fafafa');
  riga += valori.length;
  sh.getRange(riga, 1, 1, 5).merge().setValue('TOTALE (' + r.totali.rapportini + (r.totali.rapportini === 1 ? ' rapportino)' : ' rapportini)'));
  sh.getRange(riga, 6, 1, 3).setValues([[r.totali.totale, r.totali.acconti, r.totali.daSaldare]]).setNumberFormat(EURO);
  sh.getRange(riga, 1, 1, 8).setFontWeight('bold').setBackground(VERDE_CHIARO).setFontColor(VERDE_SCURO)
    .setBorder(true, null, null, null, null, null, VERDE_LINEA, SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
  riga += 2;
  nota(sh, riga, 8, 'Rapportini con documento SCONTRINO, scheda chiusa consegnata e non segnati come pagati. Consegna = data di consegna della scheda. Da saldare = totale meno acconto. ' +
    'Tra parentesi il metodo di pagamento scelto sul rapportino. Le fatture non sono comprese.');
  return sh;
}

// ------------------------------------------------------------
// Pezzi comuni del foglio (stesso stile dei report PDF dell'app)
// ------------------------------------------------------------
function intestazione(sh, colonne, titolo, sotto, az) {
  sh.getRange(1, 1, sh.getMaxRows(), colonne).setFontFamily(FONT).setFontSize(10).setFontColor('#111827').setVerticalAlignment('middle');
  sh.setRowHeight(1, 62);
  logo(sh, az);
  const dx = Math.max(2, colonne - 2);                 // il titolo sta nelle ultime colonne, a destra
  sh.getRange(1, dx, 1, colonne - dx + 1).merge().setValue(titolo.toUpperCase())
    .setFontSize(13).setFontWeight('bold').setFontColor(VERDE_SCURO).setHorizontalAlignment('right').setWrap(true);
  sh.getRange(2, 1, 1, colonne).merge().setValue(sotto)
    .setFontSize(10).setFontColor(GRIGIO).setHorizontalAlignment('right');
  const dati = [az.ragione_sociale, az.indirizzo, az.telefono ? 'Tel. ' + az.telefono : '', az.email, az.partita_iva ? 'P.IVA ' + az.partita_iva : '']
    .filter(function (x) { return x; }).join('  ·  ');
  sh.getRange(3, 1, 1, colonne).merge().setValue(dati + '  ·  generato il ' + Utilities.formatDate(new Date(), FUSO, 'dd/MM/yyyy HH:mm'))
    .setFontSize(8).setFontColor(GRIGIO).setHorizontalAlignment('right')
    .setBorder(null, null, true, null, null, null, VERDE_LINEA, SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
  return 5;                                            // prima riga libera (dopo una riga vuota)
}

function logo(sh, az) {
  try {
    let blob = null;
    const m = String(az.logo || '').match(/^data:(image\/[a-z+]+);base64,(.+)$/);
    if (m) blob = Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], 'logo');
    else blob = UrlFetchApp.fetch(LOGO_APP).getBlob();
    const img = sh.insertImage(blob, 1, 1, 4, 4);
    const h = 52;
    const w = Math.round(img.getWidth() * h / img.getHeight());
    img.setHeight(h).setWidth(Math.min(w, 230));
  } catch (e) {
    sh.getRange(1, 1).setValue(az.ragione_sociale || 'AGRIMACCH').setFontSize(14).setFontWeight('bold');
  }
}

function intestazioneTabella(sh, riga, titoli) {
  sh.getRange(riga, 1, 1, titoli.length).setValues([titoli])
    .setFontWeight('bold').setFontColor(VERDE_SCURO).setBackground(VERDE_CHIARO).setFontSize(9)
    .setBorder(null, null, true, null, null, null, VERDE_LINEA, SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange(riga, titoli.length).setHorizontalAlignment('right');
}

function rigaTotale(sh, riga, col, testo, valore, colValore) {
  sh.getRange(riga, col, 1, colValore - col).merge().setValue(testo);
  sh.getRange(riga, colValore).setValue(valore).setNumberFormat(EURO);
  sh.getRange(riga, col, 1, colValore - col + 1).setFontWeight('bold').setFontSize(11).setBackground(VERDE_CHIARO).setFontColor(VERDE_SCURO)
    .setBorder(true, null, null, null, null, null, VERDE_LINEA, SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
}

function nota(sh, riga, colonne, testo) {
  sh.getRange(riga, 1, 1, colonne).merge().setValue(testo).setFontSize(8).setFontColor(GRIGIO).setWrap(true);
  sh.setRowHeight(riga, 30);
}

// Crea il foglio temporaneo, lo esporta in PDF ed Excel e lo mette nel cestino
function creaFile(nome, riempi, soloPdf) {
  const ss = SpreadsheetApp.create(nome);
  try {
    ss.setSpreadsheetLocale('it_IT');
    ss.setSpreadsheetTimeZone(FUSO);
    const sh = riempi(ss) || ss.getSheets()[0];
    sh.setHiddenGridlines(true);
    sh.setFrozenRows(0);
    // via le colonne e le righe vuote in piu' (il PDF resta di una pagina quando ci sta)
    if (sh.getMaxColumns() > sh.getLastColumn()) sh.deleteColumns(sh.getLastColumn() + 1, sh.getMaxColumns() - sh.getLastColumn());
    if (sh.getMaxRows() > sh.getLastRow() + 1) sh.deleteRows(sh.getLastRow() + 2, sh.getMaxRows() - sh.getLastRow() - 1);
    SpreadsheetApp.flush();
    const base = 'https://docs.google.com/spreadsheets/d/' + ss.getId() + '/export?';
    const pdf = esporta(base + 'format=pdf&size=A4&portrait=true&fitw=true&gridlines=false&printtitle=false&sheetnames=false' +
      '&pagenum=CENTER&top_margin=0.5&bottom_margin=0.5&left_margin=0.5&right_margin=0.5&horizontal_alignment=CENTER&gid=' + sh.getSheetId());
    if (soloPdf) return { pdf: pdf.setName(nome + '.pdf'), xlsx: null };
    const xlsx = esporta(base + 'format=xlsx');
    return {
      pdf: pdf.setName(nome + '.pdf'),
      xlsx: xlsx.setName(nome + '.xlsx')
    };
  } finally {
    DriveApp.getFileById(ss.getId()).setTrashed(true);
  }
}

function esporta(url) {
  const res = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Esportazione non riuscita (' + res.getResponseCode() + ')');
  return res.getBlob();
}

// ------------------------------------------------------------
// Supabase e date
// ------------------------------------------------------------
function chiama(dati) {
  dati.chiave = CHIAVE;
  const res = UrlFetchApp.fetch(FUNZIONE_URL, {
    method: 'post',
    contentType: 'application/json',
    headers: { apikey: SUPABASE_PUBLISHABLE },
    payload: JSON.stringify(dati),
    muteHttpExceptions: true
  });
  let j = {};
  try { j = JSON.parse(res.getContentText()); } catch (e) { j = { ok: false, errore: res.getContentText().slice(0, 300) }; }
  if (!j.ok) {
    let msg = j.errore || j.message || j.msg || res.getContentText().slice(0, 200) || 'errore';
    if (res.getResponseCode() === 401 && !j.errore) msg += ' -> controlla "Verify JWT" (spento) e la riga SUPABASE_PUBLISHABLE';
    throw new Error('Funzione Supabase (' + res.getResponseCode() + '): ' + msg);
  }
  return j;
}

function piuGiorni(s, n) {
  const p = s.split('-').map(Number);
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + n));
  return d.toISOString().slice(0, 10);
}

function dataIt(s) {
  const p = String(s).slice(0, 10).split('-');
  return p[2] + '/' + p[1] + '/' + p[0];
}

function giornoLungo(s) {
  const nomi = ['domenica', 'lunedi', 'martedi', 'mercoledi', 'giovedi', 'venerdi', 'sabato'];
  const p = s.split('-').map(Number);
  return nomi[new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay()] + ' ' + dataIt(s);
}

function euro(n) {
  const v = (Math.round(Number(n || 0) * 100) / 100).toFixed(2).split('.');
  return '€ ' + v[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + v[1];
}

// ------------------------------------------------------------
// Da eseguire a mano
// ------------------------------------------------------------

// 1. Controlla il collegamento con Supabase e chi riceve le mail (la prima volta chiede i permessi)
function diagnosi() {
  const j = chiama({ azione: 'prova' });
  console.log('Collegamento OK (' + j.ragione_sociale + ').');
  const per = j.perTipo || { SETTIMANA: j.destinatari, MESE: j.destinatari };
  [['SETTIMANA', 'Incassi settimana'], ['MESE', 'Vendite del mese'], ['NON_SALDATI', 'Consegnati non saldati']].forEach(function (t) {
    const l = per[t[0]] || [];
    console.log(t[1] + ': ' + (l.length ? l.join(', ') : 'nessuno (non parte)'));
  });
  if (!j.perTipo) console.log('ATTENZIONE: la funzione Supabase report-incassi e\' ancora quella vecchia: aggiornala con supabase/report-incassi.ts');
  console.log('Quota mail rimasta oggi: ' + MailApp.getRemainingDailyQuota());
}

// 2. Manda SUBITO il report della settimana in corso, da lunedi' a domenica (prova)
function provaSettimana() {
  inviaSettimana(Utilities.formatDate(new Date(), FUSO, 'yyyy-MM-dd'));
  console.log('Report della settimana mandato: controlla la posta.');
}

// 3. Manda SUBITO il report del mese in corso (prova)
function provaMese() {
  const oggi = Utilities.formatDate(new Date(), FUSO, 'yyyy-MM-dd');
  inviaMese(Number(oggi.slice(0, 4)), Number(oggi.slice(5, 7)));
  console.log('Report del mese mandato: controlla la posta.');
}

// 3b. Manda SUBITO il report dei consegnati non saldati (prova)
function provaNonSaldati() {
  const fatto = inviaNonSaldati();
  console.log(fatto === false ? 'Nessuno riceve questo report: sceglilo in AGRIDESK > Dati aziendali.' : 'Report consegnati non saldati mandato: controlla la posta.');
}

// 4. Installa l'attivatore ogni 5 minuti (se lo riesegui sostituisce quello vecchio)
function installaAttivatore() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'controlla') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('controlla').timeBased().everyMinutes(5).create();
  console.log('Attivatore installato: settimana il lunedi\' dalle ' + ORA_SETTIMANA + ':' + String(MINUTO_SETTIMANA).padStart(2, '0') +
    ', mese il primo del mese dalle ' + ORA_INVIO + ':' + String(MINUTO_INVIO).padStart(2, '0') +
    ', consegnati non saldati il sabato dalle ' + ORA_NON_SALDATI + ':' + String(MINUTO_NON_SALDATI).padStart(2, '0') + ', richieste dall\'app entro 5 minuti.');
}
