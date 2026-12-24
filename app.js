// ========================================
// CONFIGURAZIONE SUPABASE
// ========================================
const SUPABASE_URL = 'https://uiypndhemhgljceylqzl.supabase.co';  
// Chiave "publishable" (sostituisce la vecchia chiave anon, in dismissione entro fine 2026).
// E' pubblica per natura: la sicurezza dei dati e' garantita dalle regole RLS su Supabase.
const SUPABASE_KEY = 'sb_publishable_OVFwbbEr_x9ElXSwu7tNcQ_5qtiUwjE';

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// ========================================
// VARIABILI GLOBALI
// ========================================
const CURRENT_VERSION = '9.8.2';
const SHOW_WHATS_NEW_POPUP = false;

let currentUser = null;
let currentUserRole = null;
let currentUserNome = '';   // dic 2026: nome dell'utente (user_roles.nome) per saluto e menu utente
let loggedInUserEmail = null;
let allArticles = [];
let allMovements = [];
let currentArticleForMovement = null;
let html5QrCode = null;
let audioContext = null;
let audioInitialized = false;
let userInitials = {};

// Variabili per ricambi
let allRicambi = [];
let allMovementsRicambi = [];
let currentRicambioForMovement = null;

// Variabile per sezione attiva
let currentSection = 'dashboard';

// Sezioni accessibili SOLO agli admin.
// (Vendite e' visibile a tutti: admin e operatori hanno gli stessi permessi sul listino)
const ADMIN_ONLY_SECTIONS = ['utenti', 'azienda'];

// Sezione ASSISTENZA (ex Tecnici) / Interventi Esterni.
// Il ruolo "tecnico" vede SOLO queste sezioni (Interventi Esterni in sola lettura).
// Dalla v6.0.0 la vedono admin, operatori e tecnici (false = solo admin e tecnici).
// ('tecnici' e' il vecchio nome della sezione Assistenza: openSection lo trasforma in 'assistenza')
const SEZIONI_TECNICI = ['assistenza', 'interventi-esterni'];
const TECNICI_PER_OPERATORI = true;

// Sezioni dentro ASSISTENZA: ruoli che le vedono (v6.3.0).
// Dal 2/11/2026 (sviluppo finito): Richieste interventi robot = tutti (e tutti le modificano, tecnici compresi).
// Organizzazione (mappa) = solo admin: si apre col pulsante mappamondo in alto accanto alla campanella (id org-btn).
// Richieste interventi e Richieste tagliandi: in costruzione, solo admin.
// Chi puo' MODIFICARE le richieste: RR_RUOLI_MODIFICA in richieste-robot-functions.js
// + funzione richieste_robot_puo_modificare() su Supabase (supabase/richieste-robot-operatori.sql).
const SEZIONI_ASSISTENZA_RUOLI = {
    'richieste-robot': ['admin', 'operatore', 'tecnico'],
    'organizzazione-robot': ['admin'],
    'richieste-interventi': ['admin'],
    'richieste-tagliandi': ['admin']
};

// Inventario Macchine (dentro Magazzino): admin e operatori.
// Il permesso e' deciso da macPuoGestire() in macchine-functions.js
// Ordini Clienti (dentro Vendite): stessi permessi dell'inventario macchine.
const SEZIONI_MACCHINE = ['inventario-macchine', 'ordini-clienti', 'bolle'];   // v9.6.0: + Bolle (sezione a se')

// Vendite > Buoni Regalo: admin e operatori (dal 3/11/2026).
// Deve corrispondere a buoni_puo_gestire() su Supabase (supabase/buoni-regalo-operatori.sql)
const BUONI_RUOLI = ['admin', 'operatore'];

function sezioneConsentita(sectionName) {
    if (sectionName === 'tecnici') sectionName = 'assistenza';
    // v9.6.0: App magazziniere (MAG_RUOLI in magazziniere-functions.js: admin, operatori, magazzinieri).
    // Il magazziniere vede SOLO la sua app.
    if (sectionName === 'magazziniere') return typeof magPuoVedere === 'function' && magPuoVedere();
    if (currentUserRole === 'magazziniere') return false;
    // Magazzino esterno mezzi (v8.1.0): MZ_RUOLI in mezzi-functions.js (dalla v8.5.0 admin, operatori e tecnici)
    if (sectionName === 'mezzi') return typeof mzPuoVedere === 'function' && mzPuoVedere();
    // Cartellini negozio (v8.3.0): CART_RUOLI in cartellini-functions.js (admin e operatori)
    if (sectionName === 'cartellini') return typeof cartPuoVedere === 'function' && cartPuoVedere();
    // Contanti (v8.3.0): CONT_RUOLI in contanti-functions.js (admin e operatori)
    if (sectionName === 'contanti') return typeof contPuoVedere === 'function' && contPuoVedere();
    // Ordini Ricambi (dic 2026): OR_RUOLI in ordini-ricambi-functions.js (admin e operatori)
    if (sectionName === 'ordini-ricambi') return typeof orPuoVedere === 'function' && orPuoVedere();
    if (SEZIONI_ASSISTENZA_RUOLI[sectionName]) return SEZIONI_ASSISTENZA_RUOLI[sectionName].includes(currentUserRole);
    if (sectionName === 'buoni-regalo') return BUONI_RUOLI.includes(currentUserRole);
    // Listini Vendite > Listini Fornitori (prezzi): LF_RUOLI_VEDERE in listini-fornitori-functions.js (admin e operatori)
    if (sectionName === 'listini-prezzi') return typeof lfPuoVedere === 'function' && lfPuoVedere();
    // Ordini > Ordini Macchine: ORDINI_RUOLI in ordini-macchine-functions.js (admin e operatori)
    if (sectionName === 'ordini-macchine') return typeof omPuoVedere === 'function' && omPuoVedere();
    // Menu Ordini: visibile se si vede almeno una sezione dentro (Buoni Regalo, Ordini Clienti, Ordini Macchine)
    if (sectionName === 'ordini') return ['buoni-regalo', 'ordini-clienti', 'ordini-macchine', 'ordini-ricambi', 'contanti'].some(sezioneConsentita);
    if (currentUserRole === 'tecnico') return SEZIONI_TECNICI.includes(sectionName);
    if (SEZIONI_MACCHINE.includes(sectionName)) return typeof macPuoGestire === 'function' && macPuoGestire();
    if (ADMIN_ONLY_SECTIONS.includes(sectionName)) return currentUserRole === 'admin';
    if (SEZIONI_TECNICI.includes(sectionName)) return currentUserRole === 'admin' || TECNICI_PER_OPERATORI;
    return true;
}

function ruoloEtichetta(role) {
    // dic 2026: senza emoji (grafica nuova), il ruolo si legge dalla scritta e dal colore
    if (role === 'admin') return 'Admin';
    if (role === 'tecnico') return 'Tecnico';
    if (role === 'magazziniere') return 'Magazziniere';
    return 'Operatore';
}

// ========================================
// FUNZIONI PERSISTENZA FILTRI
// ========================================

function saveInventoryFilters() {
    const filters = {
        brand: document.getElementById('filter-brand')?.value || '',
        search: document.getElementById('search-input')?.value || '',
        sort: document.getElementById('sort-select')?.value || 'fornitore-asc',
        group: document.getElementById('group-by-supplier')?.checked !== false
    };
    sessionStorage.setItem('inventoryFilters', JSON.stringify(filters));
}

function restoreInventoryFilters() {
    // MODIFICA: prima venivano ripristinati ricerca/filtri salvati in sessionStorage.
    // Ora si riparte sempre puliti ogni volta che si entra/rientra nella sezione,
    // cosi' la ricerca non resta "appesa" quando si cambia sezione o si fa logout.
    if (document.getElementById('filter-brand')) {
        document.getElementById('filter-brand').value = '';
        document.getElementById('search-input').value = '';
        document.getElementById('sort-select').value = 'fornitore-asc';
        document.getElementById('group-by-supplier').checked = true;
    }
}

function saveMovementFilters() {
    const filters = {
        type: document.getElementById('filter-movement-type')?.value || '',
        dateFrom: document.getElementById('filter-date-from')?.value || '',
        dateTo: document.getElementById('filter-date-to')?.value || ''
    };
    sessionStorage.setItem('movementFilters', JSON.stringify(filters));
}

function restoreMovementFilters() {
    // MODIFICA: reset sempre a default (vedi nota in restoreInventoryFilters)
    if (document.getElementById('filter-movement-type')) {
        document.getElementById('filter-movement-type').value = '';
        document.getElementById('filter-date-from').value = '';
        document.getElementById('filter-date-to').value = '';
    }
}

// ========================================
// INIZIALIZZAZIONE AUDIO (iOS FIX)
// ========================================
function initAudioContext() {
    if (!audioContext) {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
    }
    
    if (audioContext.state === 'suspended') {
        audioContext.resume();
    }
    
    audioInitialized = true;
}

// ========================================
// FUNZIONI AUDIO PER SCANNER
// ========================================
function playSuccessSound() {
    if (!audioContext || !audioInitialized) {
        initAudioContext();
    }
    
    try {
        const oscillator = audioContext.createOscillator();
        const gainNode = audioContext.createGain();
        
        oscillator.connect(gainNode);
        gainNode.connect(audioContext.destination);
        
        oscillator.frequency.value = 1200;
        oscillator.type = 'sine';
        
        gainNode.gain.setValueAtTime(0.5, audioContext.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.15);
        
        oscillator.start(audioContext.currentTime);
        oscillator.stop(audioContext.currentTime + 0.15);
    } catch (e) {
        console.log('Audio non disponibile:', e);
    }
}

function playErrorSound() {
    if (!audioContext || !audioInitialized) {
        initAudioContext();
    }
    
    try {
        const oscillator = audioContext.createOscillator();
        const gainNode = audioContext.createGain();
        
        oscillator.connect(gainNode);
        gainNode.connect(audioContext.destination);
        
        oscillator.frequency.value = 250;
        oscillator.type = 'sawtooth';
        
        gainNode.gain.setValueAtTime(0.5, audioContext.currentTime);
        gainNode.gain.setValueAtTime(0, audioContext.currentTime + 0.08);
        gainNode.gain.setValueAtTime(0.5, audioContext.currentTime + 0.12);
        gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.25);
        
        oscillator.start(audioContext.currentTime);
        oscillator.stop(audioContext.currentTime + 0.25);
    } catch (e) {
        console.log('Audio non disponibile:', e);
    }
}

// ========================================
// FEEDBACK VISIVO
// ========================================
function showVisualFeedback(type) {
    const feedbackDiv = document.createElement('div');
    feedbackDiv.style.position = 'fixed';
    feedbackDiv.style.top = '50%';
    feedbackDiv.style.left = '50%';
    feedbackDiv.style.transform = 'translate(-50%, -50%)';
    feedbackDiv.style.zIndex = '9999';
    feedbackDiv.style.padding = '30px 50px';
    feedbackDiv.style.borderRadius = '20px';
    feedbackDiv.style.fontSize = '48px';
    feedbackDiv.style.fontWeight = 'bold';
    feedbackDiv.style.color = 'white';
    feedbackDiv.style.textAlign = 'center';
    feedbackDiv.style.boxShadow = '0 8px 32px rgba(0,0,0,0.4)';
    feedbackDiv.style.animation = 'feedbackPulse 0.3s ease-out';
    
    if (type === 'success') {
        feedbackDiv.style.background = 'linear-gradient(135deg, #10b981 0%, #059669 100%)';
        feedbackDiv.innerHTML = '&#10004; TROVATO!';
    } else {
        feedbackDiv.style.background = 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)';
        feedbackDiv.innerHTML = '&#10060; NON TROVATO';
    }
    
    if (!document.getElementById('feedback-animation-style')) {
        const style = document.createElement('style');
        style.id = 'feedback-animation-style';
        style.textContent = `
            @keyframes feedbackPulse {
                0% { transform: translate(-50%, -50%) scale(0.8); opacity: 0; }
                50% { transform: translate(-50%, -50%) scale(1.05); }
                100% { transform: translate(-50%, -50%) scale(1); opacity: 1; }
            }
        `;
        document.head.appendChild(style);
    }
    
    document.body.appendChild(feedbackDiv);
    
    const displayTime = type === 'success' ? 1200 : 1800;
    setTimeout(() => {
        feedbackDiv.style.opacity = '0';
        feedbackDiv.style.transition = 'opacity 0.3s ease-out';
        setTimeout(() => feedbackDiv.remove(), 300);
    }, displayTime);
}

// ========================================
// COLORI PER DALTONICI (pulsante occhio in alto, daltonici.css)
// ----------------------------------------
// Si ricorda per ogni utente: nel profilo Supabase (user_metadata.daltonici, vale su ogni dispositivo)
// e nel browser (cosi' si applica subito all'apertura). Al logout si torna ai colori normali.
// ========================================
function daltApplica(attivo) {
    document.body.classList.toggle('daltonici', !!attivo);
    const b = document.getElementById('daltonici-btn');
    if (b) {
        b.classList.toggle('attivo', !!attivo);
        b.title = attivo ? 'Colori per daltonici ATTIVI (tocca per tornare ai colori normali)' : 'Colori per daltonici';
    }
}

function daltLocale() {
    try { return localStorage.getItem('daltonici') === 'si'; } catch (e) { return false; }
}

function daltSalvaLocale(attivo) {
    try {
        if (attivo) localStorage.setItem('daltonici', 'si'); else localStorage.removeItem('daltonici');
    } catch (e) { /* niente */ }
}

// Dopo il login: vale l'impostazione del profilo (se c'e'), altrimenti quella del browser
function daltDaUtente() {
    const meta = currentUser && currentUser.user_metadata ? currentUser.user_metadata : {};
    const attivo = typeof meta.daltonici === 'boolean' ? meta.daltonici : daltLocale();
    daltSalvaLocale(attivo);
    daltApplica(attivo);
}

async function daltCambia() {
    const attivo = !document.body.classList.contains('daltonici');
    daltApplica(attivo);
    daltSalvaLocale(attivo);
    try {
        const { data, error } = await supabaseClient.auth.updateUser({ data: { daltonici: attivo } });
        if (!error && data && data.user) currentUser = data.user;
    } catch (e) {
        console.warn('Preferenza colori non salvata nel profilo:', e.message || e);
    }
    if (typeof showCustomAlert === 'function') {
        showCustomAlert(attivo
            ? 'Colori per daltonici <strong>attivi</strong>: il verde diventa <strong>blu</strong>, il rosso <strong>arancio scuro</strong>, l\'arancione <strong>giallo</strong>. ' +
              'Accanto ad alcuni colori compaiono anche dei simboli (&#10004; &#9203; &#9888;&#65039;).<br><br>Vale su tutti i tuoi dispositivi. Per tornare ai colori normali tocca di nuovo l\'occhio in alto.'
            : 'Colori normali ripristinati.', 'Colori', '&#128065;');
    }
}
window.daltCambia = daltCambia;

// ========================================
// GESTIONE "RESTA CONNESSO"
// ========================================
// MODIFICA SICUREZZA: la password NON viene piu' salvata nel browser.
// Per "Resta connesso" ci pensa gia' la sessione di Supabase (resta valida
// nel browser finche' non si fa logout). Si memorizza solo l'email, per
// comodita' di compilazione del campo.
function saveCredentials(email) {
    localStorage.setItem('savedEmail', email);
    localStorage.setItem('rememberMe', 'true');
    // Pulizia: elimina eventuali password salvate in precedenza dalle versioni vecchie
    localStorage.removeItem('savedPassword');
}

function loadSavedCredentials() {
    // Pulizia: elimina eventuali password salvate in precedenza dalle versioni vecchie
    localStorage.removeItem('savedPassword');
    
    const rememberMe = localStorage.getItem('rememberMe') === 'true';
    if (rememberMe) {
        const email = localStorage.getItem('savedEmail');
        if (email) {
            document.getElementById('login-email').value = email;
            document.getElementById('remember-me').checked = true;
        }
    }
}

// La sessione di Supabase resta salvata nel browser (chiave sb-...-auth-token) e si rinnova da sola.
// Se all'apertura (o al ritorno sull'app) la rete non e' ancora pronta, il rinnovo fallisce e prima si
// finiva sulla schermata di login anche se la sessione era ancora buona. Ora si riprova qualche volta;
// si va al login solo se la sessione non c'e' piu' davvero (logout, password cambiata, sessione scaduta su Supabase).
function authHaSessioneSalvata() {
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && /^sb-.+-auth-token$/.test(k)) return true;
        }
    } catch (e) { /* niente */ }
    return false;
}

async function authRecuperaSessione() {
    for (let tentativo = 0; tentativo < 5; tentativo++) {
        let sessione = null;
        try {
            const { data } = await supabaseClient.auth.getSession();
            sessione = data ? data.session : null;
        } catch (e) {
            sessione = null;
        }
        if (sessione) return sessione;
        if (!authHaSessioneSalvata()) return null;           // niente da recuperare: login
        await new Promise(r => setTimeout(r, 1000 + tentativo * 1500));
    }
    return null;
}

let authLogoutVolontario = false;

// ========================================
// USCITA AUTOMATICA PER INATTIVITA' - SOLO PC (v7.9)
// Da PC, dopo INATTIVITA_MINUTI senza toccare mouse o tastiera, l'app si scollega da sola
// (avviso INATTIVITA_AVVISO_MINUTI prima, con "Resta collegato"). Telefoni e tablet no.
// L'ultima attivita' e' condivisa tra le schede dello stesso browser (localStorage).
// ========================================
const INATTIVITA_MINUTI = 60;
const INATTIVITA_AVVISO_MINUTI = 2;
const INATT_CHIAVE = 'agriUltimaAttivita';
let inattUltima = Date.now();
let inattUltimaScritta = 0;
let inattAvviata = false;

// PC = non e' un telefono o un tablet. dic 2026: prima i PC con lo schermo touch (molti portatili Windows)
// venivano scambiati per tablet e non uscivano mai: ora conta il tipo di dispositivo, non il touch.
function inattSuPC() {
    try {
        const ua = navigator.userAgent || '';
        if (/Android|iPhone|iPad|iPod|Mobile|Tablet|Silk|Kindle/i.test(ua)) return false;
        if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) return false;   // iPad che si presenta come Mac
        return true;
    } catch (e) { return false; }
}

// dic 2026: all'apertura dell'app. Se da PC l'ultima attivita' salvata e' di piu' di INATTIVITA_MINUTI fa
// (pagina o browser chiusi da ore), la sessione salvata non vale: si esce e si torna al login.
// Prima il controllo girava solo con la pagina aperta, e riaprendo si entrava senza login.
function inattScaduta() {
    if (!inattSuPC()) return false;
    let ultima = 0;
    try { ultima = Number(localStorage.getItem(INATT_CHIAVE)) || 0; } catch (e) { ultima = 0; }
    return ultima > 0 && Date.now() - ultima >= INATTIVITA_MINUTI * 60000;
}

function inattAttivita() {
    const adesso = Date.now();
    inattUltima = adesso;
    if (adesso - inattUltimaScritta > 15000) {
        inattUltimaScritta = adesso;
        try { localStorage.setItem(INATT_CHIAVE, String(adesso)); } catch (e) { /* niente */ }
    }
    const avviso = document.getElementById('inatt-avviso');
    if (avviso && !avviso.classList.contains('hidden')) avviso.classList.add('hidden');
}

function inattControlla() {
    if (!currentUser || !inattSuPC()) return;
    let ultima = inattUltima;
    try { ultima = Math.max(ultima, Number(localStorage.getItem(INATT_CHIAVE)) || 0); } catch (e) { /* niente */ }
    const ferma = Date.now() - ultima;
    const avviso = document.getElementById('inatt-avviso');
    if (ferma >= INATTIVITA_MINUTI * 60000) {
        try { sessionStorage.setItem('uscitaInattivita', '1'); } catch (e) { /* niente */ }
        handleLogout();
    } else if (ferma >= (INATTIVITA_MINUTI - INATTIVITA_AVVISO_MINUTI) * 60000) {
        if (avviso) avviso.classList.remove('hidden');
    } else if (avviso) {
        avviso.classList.add('hidden');
    }
}

function inattAvvia() {
    if (inattAvviata) return;
    inattAvviata = true;
    try { localStorage.setItem(INATT_CHIAVE, String(Date.now())); } catch (e) { /* niente */ }
    ['mousedown', 'mousemove', 'keydown', 'wheel', 'touchstart'].forEach(ev => document.addEventListener(ev, inattAttivita, { passive: true, capture: true }));
    document.addEventListener('scroll', inattAttivita, { passive: true, capture: true });
    // al ritorno sul PC (risveglio, scheda riaperta) controllo subito
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') inattControlla(); });
    setInterval(inattControlla, 20000);
    const btn = document.getElementById('inatt-resta');
    if (btn) btn.addEventListener('click', inattAttivita);
}

// ========================================
// VERIFICA IN DUE PASSAGGI (v7.9) - obbligatoria per admin e operatori (v7.9.1) e tecnici (v8.4.0)
// Supabase Auth MFA (codice di 6 cifre dall'app Authenticator del telefono, TOTP).
// Dopo email e password: chi ha la verifica attiva scrive il codice; un admin che non l'ha ancora attivata
// (o un operatore) deve attivarla (QR da inquadrare) prima di entrare. Recupero (telefono perso): in Supabase si cancella
// il fattore dell'utente (vedi MANUALE, sezione 3.5).
// ========================================
const MFA_RUOLI_OBBLIGATORI = ['admin', 'operatore', 'tecnico'];   // v7.9.1 operatori, v8.4.0 anche i tecnici
let mfaInCorso = null;

// Prima di mostrare l'app: controlla la verifica in due passaggi
function mfaPoiEntra() {
    if (mfaInCorso) return mfaInCorso;
    mfaInCorso = (async () => {
        try {
            const ok = await mfaControlla();
            if (ok) await showMainScreen();
        } finally {
            mfaInCorso = null;
        }
    })();
    return mfaInCorso;
}

async function mfaControlla() {
    const obbligatoria = MFA_RUOLI_OBBLIGATORI.includes(currentUserRole);
    let livello = null;
    try {
        const { data, error } = await supabaseClient.auth.mfa.getAuthenticatorAssuranceLevel();
        if (error) throw error;
        livello = data;
    } catch (e) {
        console.warn('Verifica in due passaggi non disponibile:', e);
        if (!obbligatoria) return true;
        await showCustomAlert('Non riesco a controllare la verifica in due passaggi. Riprova tra poco.', 'Accesso', '&#128274;');
        await mfaEsci();
        return false;
    }
    if (livello.currentLevel === 'aal2') return true;
    if (livello.nextLevel === 'aal2') return await mfaChiediCodice();
    if (obbligatoria) return await mfaAttiva();
    return true;
}

// Finestra: testo, eventuale QR, campo codice. Resolve(codice) o null (Esci)
// v8.5.1: il QR lo disegna l'app (quadratini neri su fondo bianco, PNG). Quello SVG di Supabase su alcuni
// telefoni con la modalita' scura forzata (es. Samsung Internet) restava un riquadro vuoto.
const MFA_LIB_QR = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js';

function mfaCaricaLibQr() {
    if (typeof window.qrcode === 'function') return Promise.resolve();
    return new Promise((ok, ko) => {
        const s = document.createElement('script');
        s.src = MFA_LIB_QR;
        s.onload = () => ok();
        s.onerror = () => ko(new Error('libreria QR non caricata'));
        document.head.appendChild(s);
    });
}

async function mfaQrPng(uri) {
    await mfaCaricaLibQr();
    const q = window.qrcode(0, 'M');
    q.addData(uri);
    q.make();
    const n = q.getModuleCount();
    const scala = 8, bordo = 4;
    const lato = (n + bordo * 2) * scala;
    const c = document.createElement('canvas');
    c.width = lato; c.height = lato;
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, lato, lato);
    g.fillStyle = '#000000';
    for (let r = 0; r < n; r++) {
        for (let k = 0; k < n; k++) {
            if (q.isDark(r, k)) g.fillRect((k + bordo) * scala, (r + bordo) * scala, scala, scala);
        }
    }
    return c.toDataURL('image/png');
}

function mfaCopiaSegreto() {
    const testo = (document.getElementById('mfa-segreto').textContent || '').trim();
    const btn = document.getElementById('mfa-copia');
    const fatto = () => { if (btn) { btn.innerHTML = '&#9989; Copiato'; setTimeout(() => { btn.innerHTML = '&#128203; Copia codice'; }, 2000); } };
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(testo).then(fatto).catch(() => {});
    }
}

function mfaFinestra(titolo, testo, qr, segreto, uri) {
    return new Promise(resolve => {
        const modal = document.getElementById('mfa-modal');
        const campo = document.getElementById('mfa-codice');
        document.getElementById('mfa-titolo').innerHTML = titolo;
        document.getElementById('mfa-testo').innerHTML = testo;
        const boxQr = document.getElementById('mfa-qr-box');
        if (qr || uri) {
            const img = document.getElementById('mfa-qr');
            img.src = qr || '';
            if (uri) mfaQrPng(uri).then(png => { img.src = png; }).catch(e => console.warn('QR disegnato da Supabase:', e && e.message));
            document.getElementById('mfa-segreto').textContent = segreto || '';
            boxQr.classList.remove('hidden');
        } else {
            boxQr.classList.add('hidden');
        }
        campo.value = '';
        const fine = (valore) => {
            document.getElementById('mfa-ok').onclick = null;
            document.getElementById('mfa-esci').onclick = null;
            campo.onkeydown = null;
            resolve(valore);
        };
        const conferma = () => {
            const codice = campo.value.replace(/\s/g, '');
            if (!/^\d{6}$/.test(codice)) { campo.focus(); return; }
            fine(codice);
        };
        document.getElementById('mfa-ok').onclick = conferma;
        campo.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); conferma(); } };
        document.getElementById('mfa-esci').onclick = () => fine(null);
        modal.classList.remove('hidden');
        setTimeout(() => campo.focus(), 50);
    });
}

function mfaChiudiFinestra() {
    document.getElementById('mfa-modal').classList.add('hidden');
}

async function mfaEsci() {
    mfaChiudiFinestra();
    await handleLogout();
}

// Accesso: codice dall'app Authenticator
async function mfaChiediCodice() {
    const { data, error } = await supabaseClient.auth.mfa.listFactors();
    const fattore = !error && data ? (data.totp || []).find(f => f.status === 'verified') : null;
    if (!fattore) return true;
    for (;;) {
        const codice = await mfaFinestra('&#128274; Verifica in due passaggi',
            'Apri l\'app <strong>Authenticator</strong> sul telefono e scrivi il codice di 6 cifre di <strong>AGRIDESK</strong>.', null, null);
        if (codice === null) { await mfaEsci(); return false; }
        const { error: err } = await supabaseClient.auth.mfa.challengeAndVerify({ factorId: fattore.id, code: codice });
        if (!err) { mfaChiudiFinestra(); return true; }
        await showCustomAlert('Codice non valido o scaduto: riprova con quello nuovo.', 'Verifica in due passaggi', '&#9888;&#65039;');
    }
}

// Primo accesso dell'admin: attivazione con il QR
async function mfaAttiva() {
    // tolgo eventuali attivazioni lasciate a meta'
    try {
        const { data } = await supabaseClient.auth.mfa.listFactors();
        for (const f of ((data && data.all) || []).filter(x => x.status !== 'verified')) {
            await supabaseClient.auth.mfa.unenroll({ factorId: f.id });
        }
    } catch (e) { /* niente */ }
    const { data, error } = await supabaseClient.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'AGRIDESK' });
    if (error) {
        await showCustomAlert('Non riesco ad attivare la verifica in due passaggi:<br>' + error.message, 'Errore', '&#10060;');
        await mfaEsci();
        return false;
    }
    for (;;) {
        const codice = await mfaFinestra('&#128274; Attiva la verifica in due passaggi',
            'Per entrare in AGRIDESK serve un secondo controllo oltre alla password.<br>' +
            '1. Installa sul telefono <strong>Google Authenticator</strong> (o Microsoft Authenticator).<br>' +
            '2. Nell\'app tocca <strong>+</strong> e <strong>inquadra il codice QR</strong> qui sotto.<br>' +
            '3. Scrivi il codice di 6 cifre che compare per <strong>AGRIDESK</strong>.',
            data.totp.qr_code, data.totp.secret, data.totp.uri);
        if (codice === null) { await mfaEsci(); return false; }
        const { error: err } = await supabaseClient.auth.mfa.challengeAndVerify({ factorId: data.id, code: codice });
        if (!err) {
            mfaChiudiFinestra();
            await showCustomAlert('Verifica in due passaggi attivata. Dal prossimo accesso, dopo la password, ti verr&agrave; chiesto il codice dell\'app.', 'Fatto', '&#9989;');
            return true;
        }
        await showCustomAlert('Codice non valido: controlla di aver inquadrato il QR e riprova con il codice nuovo.', 'Verifica in due passaggi', '&#9888;&#65039;');
    }
}

function clearSavedCredentials() {
    localStorage.removeItem('savedEmail');
    localStorage.removeItem('savedPassword');
    localStorage.removeItem('rememberMe');
}

// ========================================
// SISTEMA POP-UP NOVITA VERSIONE
// ========================================
// MODIFICA (fix pop-up su mobile): su smartphone la memoria del browser (localStorage)
// puo' essere svuotata o non disponibile (navigazione privata, pulizia automatica di
// Safari/iOS, app installata sulla Home separata dal browser). Prima, in quel caso,
// il pop-up ricompariva ad ogni login. Ora la versione "gia' vista" viene ricordata in
// DUE posti: nel browser (come prima) e sull'account dell'utente su Supabase, cosi'
// resta valida anche cambiando dispositivo o browser. In piu', c'e' un blocco in memoria
// per non riaprire il pop-up piu' volte durante la stessa sessione.
let whatsNewSeenThisSession = false;

function getSeenVersionLocal() {
    try {
        return localStorage.getItem('lastSeenVersion');
    } catch (e) {
        return null;
    }
}

function setSeenVersionLocal(version) {
    try {
        localStorage.setItem('lastSeenVersion', version);
    } catch (e) {
        console.log('localStorage non disponibile:', e);
    }
}

function checkAndShowWhatsNew() {
    if (!SHOW_WHATS_NEW_POPUP) {
        setSeenVersionLocal(CURRENT_VERSION);
        return;
    }

    if (whatsNewSeenThisSession) return;

    const localSeen = getSeenVersionLocal();
    const accountSeen = (currentUser && currentUser.user_metadata)
        ? currentUser.user_metadata.lastSeenVersion
        : null;

    if (localSeen === CURRENT_VERSION || accountSeen === CURRENT_VERSION) {
        // Gia' visto: riallinea il browser con l'account e non mostrare nulla
        whatsNewSeenThisSession = true;
        setSeenVersionLocal(CURRENT_VERSION);
        return;
    }

    showWhatsNewModal();
}

let whatsNewEscHandler = null;

function showWhatsNewModal() {
    const modal = document.getElementById('whats-new-modal');
    if (!modal) return;
    
    modal.classList.remove('hidden');
    
    // Rimuovi eventuale listener precedente prima di aggiungerne uno nuovo
    // (previene accumulo di listener duplicati sul tasto ESC)
    if (whatsNewEscHandler) {
        document.removeEventListener('keydown', whatsNewEscHandler);
    }
    
    whatsNewEscHandler = (e) => {
        if (e.key === 'Escape') {
            closeWhatsNewModal();
            document.removeEventListener('keydown', whatsNewEscHandler);
            whatsNewEscHandler = null;
        }
    };
    document.addEventListener('keydown', whatsNewEscHandler);
}

function closeWhatsNewModal() {
    const modal = document.getElementById('whats-new-modal');
    if (!modal) return;
    
    modal.classList.add('hidden');
    whatsNewSeenThisSession = true;
    setSeenVersionLocal(CURRENT_VERSION);

    // Ricorda la versione vista anche sull'account utente (Supabase)
    if (currentUser) {
        currentUser.user_metadata = Object.assign({}, currentUser.user_metadata, {
            lastSeenVersion: CURRENT_VERSION
        });
        try {
            supabaseClient.auth.updateUser({ data: { lastSeenVersion: CURRENT_VERSION } })
                .then(({ error }) => {
                    if (error) console.log('Salvataggio versione vista non riuscito:', error.message);
                })
                .catch(err => console.log('Salvataggio versione vista non riuscito:', err));
        } catch (e) {
            console.log('Salvataggio versione vista non riuscito:', e);
        }
    }
}

// ========================================
// FUNZIONE HELPER PER CALCOLO PREZZO CON IVA
// ========================================
function calcolaPrezzoConIVA(prezzoNetto, ivaPercentuale) {
    return prezzoNetto * (1 + (ivaPercentuale / 100));
}

// ========================================
// INIZIALIZZAZIONE
// ========================================
document.addEventListener('DOMContentLoaded', async () => {
    console.log('Inizializzazione app...');
    
    if (!SHOW_WHATS_NEW_POPUP) {
        const whatsNewModal = document.getElementById('whats-new-modal');
        if (whatsNewModal) {
            whatsNewModal.remove();
        }
        setSeenVersionLocal(CURRENT_VERSION);
    }
    
    sessionStorage.removeItem('inventoryFilters');
    sessionStorage.removeItem('movementFilters');
    sessionStorage.removeItem('ricambiFilters');
    sessionStorage.removeItem('movementRicambiFilters');
    
    loadSavedCredentials();
    daltApplica(daltLocale());
    
    document.addEventListener('touchstart', function initAudio() {
        initAudioContext();
        document.removeEventListener('touchstart', initAudio);
    }, { once: true });
    
    let session = await authRecuperaSessione();
    // dic 2026: PC fermo da piu' di 60 minuti (anche a pagina chiusa) = si rifa' il login
    if (session && inattScaduta()) {
        authLogoutVolontario = true;
        try { await supabaseClient.auth.signOut({ scope: 'local' }); } catch (e) { /* niente */ }
        authLogoutVolontario = false;
        session = null;
        try { sessionStorage.setItem('uscitaInattivita', '1'); } catch (e) { /* niente */ }
    }
    
    if (session) {
        currentUser = session.user;
        loggedInUserEmail = session.user.email;
        daltDaUtente();
        await loadUserRole();
        mfaPoiEntra();
    } else {
        showLoginScreen();
        // uscita automatica per inattivita' (solo PC): avviso dopo il ricaricamento
        try {
            if (sessionStorage.getItem('uscitaInattivita')) {
                sessionStorage.removeItem('uscitaInattivita');
                showCustomAlert('Sei stato scollegato dopo ' + INATTIVITA_MINUTI + ' minuti senza usare l\'app. Accedi di nuovo.', 'Accesso', '&#128274;');
            }
        } catch (e) { /* niente */ }
    }
    inattAvvia();
    
    document.body.classList.remove('loading');
    document.body.classList.add('ready');
    
    setupEventListeners();
    
    initPWAFeatures();
    
    supabaseClient.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT') {
            if (!authLogoutVolontario) console.warn('Sessione chiusa da Supabase (non con il pulsante Logout)');
            currentUser = null;
            currentUserRole = null;
            loggedInUserEmail = null;
            showLoginScreen();
            if (!authLogoutVolontario && typeof showCustomAlert === 'function') {
                showCustomAlert('La sessione &egrave; scaduta: accedi di nuovo.', 'Accesso', '&#128274;');
            }
        } else if (event === 'SIGNED_IN' && session) {
            // SIGNED_IN arriva anche quando si torna sulla scheda: se l'utente e' gia' dentro non ricarico tutto
            const giaDentro = currentUser && currentUser.id === session.user.id &&
                document.getElementById('main-screen').classList.contains('active');
            currentUser = session.user;
            loggedInUserEmail = session.user.email;
            if (giaDentro) return;
            daltDaUtente();
            loadUserRole().then(() => mfaPoiEntra());
        } else if ((event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') && session) {
            currentUser = session.user;
        }
    });

    // Ritorno sull'app (telefono sbloccato, scheda riaperta): faccio rinnovare subito la sessione,
    // cosi' la prima operazione non trova il "biglietto" scaduto
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && currentUser) authRecuperaSessione();
    });
});

// ========================================
// GESTIONE RUOLI
// ========================================
async function loadUserRole() {
    const { data, error } = await supabaseClient
        .from('user_roles')
        .select('*')                      // dic 2026: anche il nome (colonna nome, se c'e')
        .eq('email', currentUser.email)
        .single();
    
    if (error || !data) {
        currentUserRole = 'operatore';
        currentUserNome = '';
    } else {
        currentUserRole = data.role;
        currentUserNome = (data.nome || '').trim();
    }
    // Grafica nuova: saluto "Buongiorno, Mario" e menu utente in alto (scrivania.js, menu.js)
    if (window.agdUtenteRiempi) window.agdUtenteRiempi();
    // v9.6.0: il magazziniere non ha Scrivania ne' proposte (non legge quelle tabelle)
    if (currentUserRole !== 'magazziniere') {
        if (window.agdScrivaniaAggiorna) window.agdScrivaniaAggiorna();
        // Ordini Ricambi fase 4: proposte sotto soglia da confermare (Scrivania > Da fare)
        if (typeof orContaProposte === 'function') orContaProposte();
        // v9.7.2: macchine finite da riordinare (Scrivania > Da fare, Ordini Fornitore)
        if (typeof macProposteCarica === 'function' && typeof omPuoVedere === 'function' && omPuoVedere()) macProposteCarica();
        // v9.6.0: macchine pronte da avvisare, problemi, clienti da richiamare (app magazziniere)
        if (typeof magContaAvvisi === 'function') magContaAvvisi();
    }
    
    applyRolePermissions();
}

function applyRolePermissions() {
    const roleBadge = document.getElementById('user-role');
    
    roleBadge.classList.remove('admin', 'operatore', 'tecnico', 'magazziniere');
    
    roleBadge.innerHTML = ruoloEtichetta(currentUserRole);
    roleBadge.classList.add(currentUserRole);
    
    const isAdmin = currentUserRole === 'admin';
    const isTecnico = currentUserRole === 'tecnico';
    document.body.classList.toggle('ruolo-tecnico', isTecnico);
    // v9.6.0: il magazziniere vede solo la sua app (magazziniere.css nasconde menu e dashboard)
    document.body.classList.toggle('ruolo-magazziniere', currentUserRole === 'magazziniere');
    const magCard = document.getElementById('magazzino-magazziniere-card');
    if (magCard) magCard.style.display = (sezioneConsentita('magazziniere') && currentUserRole !== 'magazziniere') ? 'flex' : 'none';

    // Il tecnico vede solo la card Tecnici
    const magazzinoCard = document.getElementById('dashboard-magazzino-card');
    if (magazzinoCard) {
        magazzinoCard.style.display = isTecnico ? 'none' : 'flex';
    }
    
    // Gestione visibilit&agrave; card dashboard
    const utentiCard = document.getElementById('dashboard-utenti-card');
    if (utentiCard) {
        utentiCard.style.display = isAdmin ? 'flex' : 'none';
    }

    // Card Dati aziendali (solo admin)
    const aziendaCard = document.getElementById('dashboard-azienda-card');
    if (aziendaCard) {
        aziendaCard.style.display = isAdmin ? 'flex' : 'none';
    }
    
    // Card ASSISTENZA (ex Tecnici): admin e tecnici (operatori quando TECNICI_PER_OPERATORI = true)
    const tecniciCard = document.getElementById('dashboard-tecnici-card');
    if (tecniciCard) {
        tecniciCard.style.display = sezioneConsentita('assistenza') ? 'flex' : 'none';
    }

    // Pulsante mappamondo in alto (Organizzazione interventi robot): solo chi puo' aprire la sezione (admin)
    const orgBtn = document.getElementById('org-btn');
    if (orgBtn) orgBtn.style.display = sezioneConsentita('organizzazione-robot') ? 'flex' : 'none';

    // Card dentro ASSISTENZA (richieste robot...): secondo SEZIONI_ASSISTENZA_RUOLI
    Object.keys(SEZIONI_ASSISTENZA_RUOLI).forEach(sezione => {
        const card = document.getElementById('ass-card-' + sezione);
        if (card) card.style.display = sezioneConsentita(sezione) ? 'flex' : 'none';
    });

    // Card Vendite: visibile a tutti tranne i tecnici
    const venditeCard = document.getElementById('dashboard-vendite-card');
    if (venditeCard) {
        venditeCard.style.display = isTecnico ? 'none' : 'flex';
    }

    ordinaCardAlfabetico();

    // Card ORDINI: se si vede almeno una sezione dentro; dentro, Ordini Macchine secondo ORDINI_RUOLI
    const ordiniFornCard = document.getElementById('dashboard-ordini-card');
    if (ordiniFornCard) {
        ordiniFornCard.style.display = sezioneConsentita('ordini') ? 'flex' : 'none';
    }
    const ordiniMacchineCard = document.getElementById('ordini-macchine-card');
    if (ordiniMacchineCard) {
        ordiniMacchineCard.style.display = sezioneConsentita('ordini-macchine') ? 'flex' : 'none';
    }

    // Card Inventario Macchine (dentro Magazzino): admin e operatori
    const macchineCard = document.getElementById('magazzino-macchine-card');
    if (macchineCard) {
        macchineCard.style.display = sezioneConsentita('inventario-macchine') ? 'flex' : 'none';
    }

    // Card Ordini Ricambi (dentro Ordini): OR_RUOLI
    const ordiniRicambiCard = document.getElementById('ordini-ricambi-card');
    if (ordiniRicambiCard) {
        ordiniRicambiCard.style.display = sezioneConsentita('ordini-ricambi') ? 'flex' : 'none';
    }

    // Card Magazzino esterno mezzi (dentro Magazzino e scorciatoie in Assistenza: Ricambi nei furgoni e Rapportini): MZ_RUOLI
    ['magazzino-mezzi-card', 'ass-card-mezzi', 'ass-card-rapportini'].forEach(idCard => {
        const card = document.getElementById(idCard);
        if (card) card.style.display = sezioneConsentita('mezzi') ? 'flex' : 'none';
    });

    // Card Ordini Clienti (dentro Ordini): admin e operatori
    const ordiniCard = document.getElementById('vendite-ordini-card');
    if (ordiniCard) {
        ordiniCard.style.display = sezioneConsentita('ordini-clienti') ? 'flex' : 'none';
    }


    // Card Listini Fornitori con i prezzi (dentro Listini Vendite): LF_RUOLI_VEDERE
    const lfCard = document.getElementById('vendite-lf-card');
    if (lfCard) {
        lfCard.style.display = sezioneConsentita('listini-prezzi') ? 'flex' : 'none';
    }

    // Card Contanti (dentro Ordini): CONT_RUOLI
    const contCard = document.getElementById('ordini-contanti-card');
    if (contCard) {
        contCard.style.display = sezioneConsentita('contanti') ? 'flex' : 'none';
    }

    // Card Cartellini negozio (dentro Listini Vendite): CART_RUOLI
    const cartCard = document.getElementById('vendite-cart-card');
    if (cartCard) {
        cartCard.style.display = sezioneConsentita('cartellini') ? 'flex' : 'none';
    }

    // Card Buoni Regalo (dentro Ordini): BUONI_RUOLI
    const buoniCard = document.getElementById('vendite-buoni-card');
    if (buoniCard) {
        buoniCard.style.display = sezioneConsentita('buoni-regalo') ? 'flex' : 'none';
    }

    // Gestione tab report (solo admin)
    const tabReportBtn = document.getElementById('tab-report-btn');
    if (tabReportBtn) {
        tabReportBtn.style.display = isAdmin ? 'inline-flex' : 'none';
    }
    
    const tabRicambiReportBtn = document.getElementById('tab-ricambi-report-btn');
    if (tabRicambiReportBtn) {
        tabRicambiReportBtn.style.display = isAdmin ? 'inline-flex' : 'none';
    }

    // Avvisi listini fornitori scaduti o in scadenza (dopo il login, anche se si riapre una sezione salvata)
    if (typeof lfControllaScadenze === 'function') lfControllaScadenze(true);
}

// ========================================
// GESTIONE SCHERMATE
// ========================================
function showLoginScreen() {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.getElementById('login-screen').classList.add('active');
}

async function showMainScreen() {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.getElementById('main-screen').classList.add('active');
    
    // Carica dati PRIMA di ripristinare la sezione
    // (il tecnico vede solo gli interventi esterni: niente dati di magazzino)
    const isTecnico = currentUserRole === 'tecnico';
    // v9.6.0: il magazziniere entra direttamente nella sua app (non carica magazzino, listini, notifiche)
    if (currentUserRole === 'magazziniere') {
        if (typeof aziendaCarica === 'function') aziendaCarica();
        openSection('magazziniere');
        return;
    }
    await loadAllUsers();
    // Dati aziendali per le intestazioni di ordini e report (non blocca l'avvio)
    if (typeof aziendaCarica === 'function') aziendaCarica();
    if (!isTecnico) {
        loadInventory();
        loadMovements();
        loadRicambi();
        loadMovementsRicambi();
    }
    
    if (currentUserRole === 'admin') {
        populateReportSelects();
        populateReportRicambiSelects();
    }
    
    // Ripristina sezione salvata o mostra dashboard
    const savedSection = sessionStorage.getItem('currentSection');
    const savedTab = sessionStorage.getItem('currentTab');
    
    if (savedSection && savedSection !== 'dashboard') {
        // Ripristina la sezione dove eravamo
        // (se e' una sezione solo-admin e l'utente non e' admin, openSection
        // lo rimanda automaticamente alla dashboard)
        openSection(savedSection);
        
        // Ripristina anche la tab se salvata (solo per le sezioni che hanno le tab:
        // Consumabili e Ricambi. Magazzino e Vendite sono solo menu, senza tab)
        if (savedTab && (savedSection === 'consumabili' || savedSection === 'ricambi')) {
            switchTab(savedTab, savedSection === 'ricambi' ? 'ricambi' : undefined);
        }
    } else if (isTecnico) {
        // Il tecnico entra direttamente negli Interventi Esterni
        openSection('interventi-esterni');
    } else {
        // Prima volta o era sulla dashboard
        showDashboard();
    }
    
    // Pop-up novita': non ai tecnici (riguarda magazzino, vendite...)
    if (!isTecnico) {
        checkAndShowWhatsNew();
    }

    // Notifiche listino: campanella + avvisi in tempo reale (una sola volta per sessione)
    // (non per i tecnici: non vedono listino e magazzino)
    if (!isTecnico && typeof avviaNotificheListino === 'function') {
        avviaNotificheListino();
    }

    // Numerino rosso su ASSISTENZA: richieste robot scadute / in scadenza oggi (solo chi le vede)
    if (typeof rrAggiornaBadge === 'function') rrAggiornaBadge();
}

// ========================================
// NAVIGAZIONE DASHBOARD E SEZIONI
// ========================================
function showDashboard() {
    // v9.6.0: il magazziniere non ha la Dashboard: torna sempre alla sua app
    if (currentUserRole === 'magazziniere') {
        if (currentSection !== 'magazziniere') openSection('magazziniere');
        return;
    }
    currentSection = 'dashboard';
    ordinaCardAlfabetico();
    
    // Salva stato in sessionStorage
    sessionStorage.setItem('currentSection', 'dashboard');
    sessionStorage.removeItem('currentTab');
    
    // Nascondi tutte le sezioni
    document.querySelectorAll('.section-container').forEach(s => s.classList.add('hidden'));
    
    // Mostra dashboard
    document.getElementById('dashboard-view').style.display = 'block';
    
    // Ferma scanner se attivo
    stopScanner();

    // Avvisi listini fornitori scaduti o in scadenza (listini-fornitori-functions.js)
    if (typeof lfControllaScadenze === 'function') lfControllaScadenze();
    // v9.6.0: avvisi dell'app magazziniere aggiornati ogni volta che si torna alla Dashboard
    if (typeof magContaAvvisi === 'function') magContaAvvisi();
}

function openSection(sectionName) {
    // Vecchio nome della sezione Assistenza (es. salvato nella sessione)
    if (sectionName === 'tecnici') sectionName = 'assistenza';
    // Vecchio Listino STIHL (tolto): si apre Listini Fornitori
    if (sectionName === 'listino-stihl') sectionName = 'listini-prezzi';

    // Blocco sezioni non consentite al ruolo (Gestione Utenti solo admin,
    // tecnico solo Tecnici/Interventi Esterni...). Anche se ci arrivasse
    // (es. sezione salvata in sessione), viene riportato alla dashboard.
    if (!sezioneConsentita(sectionName)) {
        showDashboard();
        return;
    }
    
    currentSection = sectionName;
    
    // Salva sezione in sessionStorage
    sessionStorage.setItem('currentSection', sectionName);

    // La tab salvata appartiene alla sezione precedente: la azzeriamo.
    // (se si ripristina la pagina, showMainScreen la rimette da solo)
    sessionStorage.removeItem('currentTab');

    // Se si esce dallo scanner (es. "Torna a Magazzino"), spegni la fotocamera
    if (sectionName !== 'scanner') {
        stopScanner();
    }
    // v9.6.0: uscendo dall'app magazziniere si spegne la sua fotocamera
    if (sectionName !== 'magazziniere' && typeof magChiudiScanner === 'function') magChiudiScanner();
    // Contanti: uscendo dalla sezione si spegne la fotocamera e si chiudono i QR
    if (sectionName !== 'contanti') {
        if (typeof contChiudiRicevi === 'function' && document.getElementById('cont-ricevi-modal')) contChiudiRicevi();
        if (typeof contChiudiQr === 'function' && document.getElementById('cont-qr-modal')) contChiudiQr();
    }

    // Nascondi dashboard
    document.getElementById('dashboard-view').style.display = 'none';
    
    // Nascondi tutte le sezioni
    document.querySelectorAll('.section-container').forEach(s => s.classList.add('hidden'));
    
    // Mostra la sezione richiesta
    const sectionId = 'section-' + sectionName;
    const section = document.getElementById(sectionId);
    if (section) {
        section.classList.remove('hidden');
    }
    
    // Azioni specifiche per sezione
    if (sectionName === 'consumabili') {
        restoreInventoryFilters();
        applyFiltersAndSort();
    } else if (sectionName === 'ricambi') {
        restoreRicambiFilters();
        applyRicambiFiltersAndSort();
    } else if (sectionName === 'scanner') {
        setTimeout(() => initScanner(), 100);
    } else if (sectionName === 'magazziniere') {
        if (typeof openMagazziniere === 'function') openMagazziniere();
    } else if (sectionName === 'utenti') {
        renderUsersList();
        tsMostra('newuser-turnstile');
    } else if (sectionName === 'azienda') {
        if (typeof openDatiAzienda === 'function') openDatiAzienda();
    } else if (sectionName === 'magazzino') {
        // Entrando dal menu Magazzino l'inventario macchine riparte dalla scheda "Inventario"
        sessionStorage.removeItem('macchineTab');
    } else if (sectionName === 'vendite') {
        // Entrando dal menu Listini Vendite il listino riparte dalla scheda "Listino"
        sessionStorage.removeItem('listinoTab');
        sessionStorage.removeItem('lfTab');
    } else if (sectionName === 'ordini') {
        // Entrando dal menu Ordini gli ordini clienti ripartono dall'elenco
        sessionStorage.removeItem('ordiniTab');
    } else if (sectionName === 'listini-fornitori') {
        if (typeof openListiniFornitori === 'function') {
            openListiniFornitori();
        }
    } else if (sectionName === 'listino-vendite') {
        if (typeof openListinoVendite === 'function') {
            openListinoVendite();
        }
    } else if (sectionName === 'listini-prezzi') {
        if (typeof openListiniFornitoriPrezzi === 'function') {
            openListiniFornitoriPrezzi();
        }
    } else if (sectionName === 'inventario-macchine') {
        if (typeof openInventarioMacchine === 'function') {
            openInventarioMacchine();
        }
    } else if (sectionName === 'bolle') {
        if (typeof openBolle === 'function') openBolle();   // v9.6.0 (macchine-bolle.js)
    } else if (sectionName === 'ordini-clienti') {
        if (typeof openOrdiniClienti === 'function') {
            openOrdiniClienti();
        }
    } else if (sectionName === 'ordini-macchine') {
        if (typeof openOrdiniMacchine === 'function') {
            openOrdiniMacchine();
        }
    } else if (sectionName === 'buoni-regalo') {
        if (typeof openBuoniRegalo === 'function') {
            openBuoniRegalo();
        }
    } else if (sectionName === 'contanti') {
        if (typeof openContanti === 'function') {
            openContanti();
        }
    } else if (sectionName === 'cartellini') {
        if (typeof openCartellini === 'function') {
            openCartellini();
        }
    } else if (sectionName === 'ordini-ricambi') {
        if (typeof openOrdiniRicambi === 'function') {
            openOrdiniRicambi();
        }
    } else if (sectionName === 'mezzi') {
        if (typeof openMagazzinoMezzi === 'function') {
            openMagazzinoMezzi();
        }
    } else if (sectionName === 'assistenza') {
        // Entrando dal menu Assistenza gli interventi ripartono dall'elenco settimane
        sessionStorage.removeItem('interventiSettimana');
        if (typeof rrAggiornaBadge === 'function') rrAggiornaBadge();
    } else if (sectionName === 'interventi-esterni') {
        if (typeof openInterventiEsterni === 'function') {
            openInterventiEsterni();
        }
    } else if (sectionName === 'richieste-robot') {
        if (typeof openRichiesteRobot === 'function') {
            openRichiesteRobot();
        }
    } else if (sectionName === 'organizzazione-robot') {
        if (typeof openOrganizzazioneRobot === 'function') {
            openOrganizzazioneRobot();
        }
    }
}

// Card della dashboard e dei menu (Magazzino, Listini Vendite, Ordini, Assistenza) in ordine alfabetico
// del titolo: vale anche per le card che si aggiungeranno in futuro
function ordinaCardAlfabetico() {
    document.querySelectorAll('.dashboard-grid').forEach(griglia => {
        const card = Array.from(griglia.children).filter(el => el.classList.contains('dashboard-card'));
        const titolo = el => (el.querySelector('h3') ? el.querySelector('h3').textContent : '').trim();
        card.sort((a, b) => titolo(a).localeCompare(titolo(b), 'it', { sensitivity: 'base' }))
            .forEach(el => griglia.appendChild(el));
    });
}
document.addEventListener('DOMContentLoaded', ordinaCardAlfabetico);

function backToDashboard() {
    showDashboard();
}

// Esponi funzioni globalmente
window.openSection = openSection;
window.backToDashboard = backToDashboard;

// ========================================
// NAVIGAZIONE TAB INTERNE
// ========================================
function switchTab(tabName, sectionPrefix) {
    // Salva tab corrente in sessionStorage
    sessionStorage.setItem('currentTab', tabName);
    
    // Determina il prefisso basato sulla sezione corrente
    let prefix = '';
    let tabsContainer = null;
    
    if (currentSection === 'consumabili' || !sectionPrefix) {
        prefix = '';
        tabsContainer = document.getElementById('tabs-consumabili');
    } else if (currentSection === 'ricambi' || sectionPrefix === 'ricambi') {
        prefix = 'ricambi-';
        tabsContainer = document.getElementById('tabs-ricambi');
    }
    
    // Rimuovi active da tutti i tab button nella sezione
    if (tabsContainer) {
        tabsContainer.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    }
    
    // Trova e attiva il tab button corretto
    const tabBtn = tabsContainer?.querySelector(`[data-tab="${prefix}${tabName}"]`) || 
                   tabsContainer?.querySelector(`[data-tab="${tabName}"]`);
    if (tabBtn) {
        tabBtn.classList.add('active');
    }
    
    // Nascondi tutti i tab content della sezione
    const sectionContainer = document.getElementById('section-' + currentSection);
    if (sectionContainer) {
        sectionContainer.querySelectorAll('.tab-content').forEach(content => {
            content.classList.remove('active');
        });
    }
    
    // Mostra il tab content richiesto
    const tabId = prefix ? `tab-${prefix}${tabName}` : `tab-${tabName}`;
    const tabContent = document.getElementById(tabId) || document.getElementById(`tab-${tabName}`);
    if (tabContent) {
        tabContent.classList.add('active');
    }
    
    // Azioni specifiche per tab
    if (tabName === 'inventario' && currentSection === 'consumabili') {
        restoreInventoryFilters();
        applyFiltersAndSort();
    } else if (tabName === 'movimenti' && currentSection === 'consumabili') {
        restoreMovementFilters();
        applyMovementFilters();
    } else if (tabName === 'report' && currentUserRole === 'admin') {
        populateReportSelects();
    } else if (tabName === 'inventario' && currentSection === 'ricambi') {
        restoreRicambiFilters();
        applyRicambiFiltersAndSort();
    } else if (tabName === 'movimenti' && currentSection === 'ricambi') {
        restoreMovementRicambiFilters();
        applyMovementRicambiFilters();
    } else if (tabName === 'report' && currentSection === 'ricambi' && currentUserRole === 'admin') {
        populateReportRicambiSelects();
    }
}

// ========================================
// CLOUDFLARE TURNSTILE (v8.4.0) - controllo anti-robot
// Il riquadro "Verifica" compare nel login e in "Aggiungi Nuovo Utente". Il "visto" (token) passa a Supabase
// come captchaToken: quando in Supabase (Authentication > Bot and Abuse Protection) il CAPTCHA e' attivo,
// senza visto login e creazione utenti vengono rifiutati. Il visto vale una volta sola: dopo ogni tentativo si rinnova.
// La chiave qui sotto e' quella PUBBLICA del sito (la segreta sta solo in Supabase).
// ========================================
const TURNSTILE_SITEKEY = '0x4AAAAAAGXUUTvg6s7HuM6e';
const tsWidget = {};
const tsToken = {};

// Chiamata dallo script di Cloudflare quando e' caricato (onload=tsCaricato in index.html)
function tsCaricato() {
    tsMostra('login-turnstile');
    if (currentSection === 'utenti') tsMostra('newuser-turnstile');
}

function tsMostra(idBox) {
    if (!window.turnstile || !document.getElementById(idBox)) return;
    if (tsWidget[idBox] !== undefined) return;
    tsWidget[idBox] = window.turnstile.render('#' + idBox, {
        sitekey: TURNSTILE_SITEKEY,
        language: 'it',
        theme: 'light',   // sempre bianco, anche col Mac in modalita' scura
        callback: (t) => { tsToken[idBox] = t; },
        'expired-callback': () => { tsToken[idBox] = null; },
        'error-callback': () => { tsToken[idBox] = null; }
    });
}

function tsPrendi(idBox) {
    return tsToken[idBox] || null;
}

function tsRinnova(idBox) {
    tsToken[idBox] = null;
    if (window.turnstile && tsWidget[idBox] !== undefined) {
        try { window.turnstile.reset(tsWidget[idBox]); } catch (e) { console.warn('Turnstile reset:', e); }
    }
}

// Se lo script di Cloudflare e' arrivato prima di app.js, il suo onload non trovava ancora tsCaricato
if (window.turnstile) setTimeout(tsCaricato, 0);

async function tsAvvisoAttendi(idBox) {
    if (!window.turnstile) {
        await showCustomAlert('Il controllo di sicurezza non si &egrave; caricato. Controlla la connessione e ricarica la pagina.', 'Verifica', '&#128274;');
    } else {
        tsMostra(idBox);
        await showCustomAlert('Attendi che il riquadro di verifica mostri la spunta verde, poi riprova.', 'Verifica', '&#128274;');
    }
}

// ========================================
// AUTENTICAZIONE
// ========================================
async function handleLogin(e) {
    e.preventDefault();
    const email = document.getElementById('login-email').value;
    const password = document.getElementById('login-password').value;
    const rememberMe = document.getElementById('remember-me').checked;

    // v8.4.0: visto di Cloudflare Turnstile
    const captchaToken = tsPrendi('login-turnstile');
    if (!captchaToken) {
        await tsAvvisoAttendi('login-turnstile');
        return;
    }
    
    const { data, error } = await supabaseClient.auth.signInWithPassword({
        email,
        password,
        options: { captchaToken }
    });
    tsRinnova('login-turnstile');   // il visto vale una volta sola
    
    if (error) {
        await showCustomAlert('Errore login: ' + error.message, 'Errore', '&#10060;');
        return;
    }
    
    // MODIFICA SICUREZZA: si salva solo l'email, mai la password
    if (rememberMe) {
        saveCredentials(email);
    } else {
        clearSavedCredentials();
    }
    
    // NOTA: currentUser, loadUserRole() e showMainScreen() vengono gestiti
    // automaticamente dal listener onAuthStateChange (evento SIGNED_IN) qui sotto.
    // In precedenza venivano chiamati anche qui, causando una DOPPIA esecuzione
    // di showMainScreen() ad ogni login (una volta qui, una volta dal listener).
    // Questo doppio caricamento era la causa del pop-up "novita versione" che
    // ricompariva dopo il login.
}

async function handleLogout() {
    // Pulisci tutti i filtri e stati salvati
    sessionStorage.removeItem('inventoryFilters');
    sessionStorage.removeItem('movementFilters');
    sessionStorage.removeItem('ricambiFilters');
    sessionStorage.removeItem('movementRicambiFilters');
    sessionStorage.removeItem('currentSection');
    sessionStorage.removeItem('currentTab');
    sessionStorage.removeItem('listinoTab');
    sessionStorage.removeItem('macchineTab');
    sessionStorage.removeItem('macchineMarchio');
    sessionStorage.removeItem('omMarchio');
    sessionStorage.removeItem('lfFornitore');
    sessionStorage.removeItem('lfTab');
    sessionStorage.removeItem('lfAvvisoChiuso');
    sessionStorage.removeItem('omSezione');
    sessionStorage.removeItem('ordiniTab');
    sessionStorage.removeItem('interventiSettimana');
    sessionStorage.removeItem('interventiGiorno');

    authLogoutVolontario = true;
    daltSalvaLocale(false);
    // v8.5.1: scope 'local' = esce solo QUESTO browser. Senza, Supabase chiude la sessione dell'utente
    // su tutti i dispositivi (telefono, altri PC, altro browser): l'uscita per inattivita' di un PC
    // scollegava anche gli altri, prima dei 60 minuti.
    await supabaseClient.auth.signOut({ scope: 'local' });
    currentUser = null;
    currentUserRole = null;
    loggedInUserEmail = null;
    
    location.reload();
}

function togglePasswordVisibility() {
    const passwordInput = document.getElementById('login-password');
    const toggleBtn = document.getElementById('toggle-password');
    
    if (passwordInput.type === 'password') {
        passwordInput.type = 'text';
        toggleBtn.innerHTML = '&#128070;';
    } else {
        passwordInput.type = 'password';
        toggleBtn.innerHTML = '&#128065;';
    }
}

// ========================================
// GESTIONE ARTICOLI
// ========================================
async function loadInventory() {
    const { data, error } = await supabaseClient
        .from('articoli')
        .select('*')
        .order('marca_fornitore, nome');
    
    if (error) {
        console.error('Errore caricamento inventario:', error);
        return;
    }
    
    allArticles = data || [];
    populateBrandFilter();
    // I filtri NON si azzerano qui: dopo un carico/scarico o una modifica
    // resta la ricerca che si stava usando (si azzerano solo entrando nella sezione)
    applyFiltersAndSort();
}

function populateBrandFilter() {
    const brands = [...new Set(allArticles.map(a => a.marca_fornitore).filter(Boolean))];
    const select = document.getElementById('filter-brand');
    
    const currentValue = select.value;
    
    select.innerHTML = '<option value="">Tutti i fornitori</option>';
    brands.sort().forEach(brand => {
        const option = document.createElement('option');
        option.value = brand;
        option.textContent = brand;
        select.appendChild(option);
    });
    
    if (currentValue && brands.includes(currentValue)) {
        select.value = currentValue;
    }
}

function applyFiltersAndSort() {
    saveInventoryFilters();
    
    const searchQuery = document.getElementById('search-input').value.toLowerCase();
    const brandFilter = document.getElementById('filter-brand').value;
    const sortValue = document.getElementById('sort-select').value;
    const groupBySupplier = document.getElementById('group-by-supplier').checked;
    
    let filtered = allArticles.filter(article => {
        const matchesSearch = 
            article.nome.toLowerCase().includes(searchQuery) ||
            article.codice_articolo.toLowerCase().includes(searchQuery) ||
            article.codice_barre.includes(searchQuery) ||
            (article.marca_fornitore && article.marca_fornitore.toLowerCase().includes(searchQuery)) ||
            (article.descrizione && article.descrizione.toLowerCase().includes(searchQuery)) ||
            (article.note && article.note.toLowerCase().includes(searchQuery));
        
        const matchesBrand = !brandFilter || article.marca_fornitore === brandFilter;
        
        return matchesSearch && matchesBrand;
    });
    
    const [sortField, sortOrder] = sortValue.split('-');
    
    filtered.sort((a, b) => {
        // Ordinamento scelto; a parita' (es. stesso fornitore) vale il CODICE ARTICOLO
        // in ordine alfabetico (i numeri dentro il codice in ordine naturale: A2 prima di A10)
        const opzioni = { numeric: true, sensitivity: 'base' };
        const perCodice = String(a.codice_articolo || '').localeCompare(String(b.codice_articolo || ''), 'it', opzioni);
        let confronto = 0;

        if (sortField === 'nome') {
            confronto = String(a.nome || '').localeCompare(String(b.nome || ''), 'it', opzioni);
        } else if (sortField === 'codice') {
            confronto = perCodice;
        } else if (sortField === 'quantita') {
            confronto = (Number(a.quantita) || 0) - (Number(b.quantita) || 0);
        } else if (sortField === 'fornitore') {
            confronto = String(a.marca_fornitore || 'ZZZ').localeCompare(String(b.marca_fornitore || 'ZZZ'), 'it', opzioni);
        }

        if (sortOrder === 'desc') confronto = -confronto;
        return confronto || perCodice;
    });
    
    if (groupBySupplier) {
        renderInventoryBySupplier(filtered);
    } else {
        renderInventoryFlat(filtered);
    }
}

function renderInventoryBySupplier(articles) {
    const container = document.getElementById('inventory-container');
    container.innerHTML = '';
    
    if (articles.length === 0) {
        container.innerHTML = '<div class="card"><p style="text-align:center">Nessun articolo trovato</p></div>';
        return;
    }
    
    const groupedBySupplier = {};
    
    articles.forEach(article => {
        const supplier = article.marca_fornitore || 'Senza Fornitore';
        if (!groupedBySupplier[supplier]) {
            groupedBySupplier[supplier] = [];
        }
        groupedBySupplier[supplier].push(article);
    });
    
    Object.keys(groupedBySupplier).sort().forEach(supplier => {
        const supplierArticles = groupedBySupplier[supplier];
        const totalValue = supplierArticles.reduce((sum, a) => {
            const ivaPerc = a.iva_percentuale || 22;
            const prezzoConIVA = calcolaPrezzoConIVA(a.prezzo_acquisto, ivaPerc);
            return sum + (a.quantita * prezzoConIVA);
        }, 0);
        const lowStockCount = supplierArticles.filter(a => a.quantita <= a.soglia_minima).length;
        
        const section = document.createElement('div');
        section.className = 'supplier-section';
        
        section.innerHTML = `
            <div class="supplier-header">
                <h3>&#127970; ${supplier}</h3>
                <div class="supplier-stats">
                    <div class="stat-item">
                        <span class="stat-label">Articoli</span>
                        <span class="stat-value">${supplierArticles.length}</span>
                    </div>
                    <div class="stat-item">
                        <span class="stat-label">Valore Magazzino</span>
                        <span class="stat-value">&#8364; ${totalValue.toFixed(2)}</span>
                    </div>
                    <div class="stat-item">
                        <span class="stat-label">Sotto Soglia</span>
                        <span class="stat-value ${lowStockCount > 0 ? 'warning' : ''}">${lowStockCount}</span>
                    </div>
                </div>
            </div>
            <div class="table-container">
                <table>
                    <thead>
                        <tr>
                            <th>Nome</th>
                            <th>Codice</th>
                            <th>Qty</th>
                            <th>Soglia</th>
                            <th>Pr. Acq. NETTO</th>
                            <th>IVA %</th>
                            <th>Pr. Vend.</th>
                            <th>Barcode</th>
                            <th>Note</th>
                            <th>Azioni</th>
                        </tr>
                    </thead>
                    <tbody id="supplier-tbody-${supplier.replace(/\s+/g, '-')}">
                    </tbody>
                </table>
            </div>
        `;
        
        container.appendChild(section);
        
        const tbody = section.querySelector('tbody');
        supplierArticles.forEach(article => {
            const row = document.createElement('tr');
            
            if (article.quantita <= article.soglia_minima) {
                row.classList.add('low-stock');
            }
            
            const ivaPerc = article.iva_percentuale || 22;
            const editBtn = `<button onclick="openEditModal(${article.id})" class="btn-edit">&#9997;</button>`;
            const deleteBtn = `<button onclick="deleteArticle(${article.id})" class="btn-delete">&#128465;</button>`;
            
            row.innerHTML = `
                <td><strong>${article.nome}</strong></td>
                <td>${article.codice_articolo}</td>
                <td><strong>${article.quantita}</strong></td>
                <td>${article.soglia_minima}</td>
                <td>&#8364; ${parseFloat(article.prezzo_acquisto).toFixed(2)}</td>
                <td>${ivaPerc}%</td>
                <td>&#8364; ${parseFloat(article.prezzo_vendita).toFixed(2)}</td>
                <td>${article.codice_barre}</td>
                <td>${article.note || '-'}</td>
                <td>
                    <div class="action-buttons-grid">
                        <button onclick="openMovementModal(${article.id}, 'carico')" class="btn-success">&#10133;</button>
                        <button onclick="openMovementModal(${article.id}, 'scarico')" class="btn-danger">&#10134;</button>
                        ${editBtn}
                        ${deleteBtn}
                    </div>
                </td>
            `;
            
            tbody.appendChild(row);
        });
    });
}

function renderInventoryFlat(articles) {
    const container = document.getElementById('inventory-container');
    
    if (articles.length === 0) {
        container.innerHTML = '<div class="card"><p style="text-align:center">Nessun articolo trovato</p></div>';
        return;
    }
    
    let html = `
        <div class="table-container">
            <table>
                <thead>
                    <tr>
                        <th>Nome</th>
                        <th>Codice</th>
                        <th>Qty</th>
                        <th>Soglia</th>
                        <th>Pr. Acq. NETTO</th>
                        <th>IVA %</th>
                        <th>Pr. Vend.</th>
                        <th>Barcode</th>
                        <th>Fornitore</th>
                        <th>Note</th>
                        <th>Azioni</th>
                    </tr>
                </thead>
                <tbody>
    `;
    
    articles.forEach(article => {
        const rowClass = article.quantita <= article.soglia_minima ? 'class="low-stock"' : '';
        const ivaPerc = article.iva_percentuale || 22;
        const editBtn = `<button onclick="openEditModal(${article.id})" class="btn-edit">&#9997;</button>`;
        const deleteBtn = `<button onclick="deleteArticle(${article.id})" class="btn-delete">&#128465;</button>`;
        
        html += `
            <tr ${rowClass}>
                <td><strong>${article.nome}</strong></td>
                <td>${article.codice_articolo}</td>
                <td><strong>${article.quantita}</strong></td>
                <td>${article.soglia_minima}</td>
                <td>&#8364; ${parseFloat(article.prezzo_acquisto).toFixed(2)}</td>
                <td>${ivaPerc}%</td>
                <td>&#8364; ${parseFloat(article.prezzo_vendita).toFixed(2)}</td>
                <td>${article.codice_barre}</td>
                <td>${article.marca_fornitore || '-'}</td>
                <td>${article.note || '-'}</td>
                <td>
                    <div class="action-buttons-grid">
                        <button onclick="openMovementModal(${article.id}, 'carico')" class="btn-success">&#10133;</button>
                        <button onclick="openMovementModal(${article.id}, 'scarico')" class="btn-danger">&#10134;</button>
                        ${editBtn}
                        ${deleteBtn}
                    </div>
                </td>
            </tr>
        `;
    });
    
    html += `
                </tbody>
            </table>
        </div>
    `;
    
    container.innerHTML = html;
}

async function handleNewArticle(e) {
    e.preventDefault();
    
    // Converti tutto in maiuscolo
    const name = document.getElementById('new-name').value.toUpperCase();
    const code = document.getElementById('new-code').value.toUpperCase();
    const barcode = document.getElementById('new-barcode').value.toUpperCase();
    const brand = document.getElementById('new-brand').value.toUpperCase();
    const description = document.getElementById('new-description').value.trim().toUpperCase();
    const notes = document.getElementById('new-notes').value.trim().toUpperCase();
    const quantity = parseInt(document.getElementById('new-quantity').value);
    const threshold = parseInt(document.getElementById('new-threshold').value);
    const priceBuy = parseFloat(document.getElementById('new-price-buy').value);
    const iva = parseFloat(document.getElementById('new-iva').value);
    const price = parseFloat(document.getElementById('new-price').value);
    
    const { data: existingCode } = await supabaseClient
        .from('articoli')
        .select('id')
        .eq('codice_articolo', code)
        .single();
    
    if (existingCode) {
        await showCustomAlert('Codice articolo gi&#224; esistente!', 'Errore', '&#10060;');
        return;
    }
    
    const { data: existingBarcode } = await supabaseClient
        .from('articoli')
        .select('id')
        .eq('codice_barre', barcode)
        .single();
    
    if (existingBarcode) {
        await showCustomAlert('Codice a barre gi&#224; esistente!', 'Errore', '&#10060;');
        return;
    }
    
    const { data: newArticle, error } = await supabaseClient
        .from('articoli')
        .insert([{
            nome: name,
            codice_articolo: code,
            codice_barre: barcode,
            marca_fornitore: brand || null,
            descrizione: description || null,
            note: notes || null,
            quantita: quantity,
            soglia_minima: threshold,
            prezzo_acquisto: priceBuy,
            iva_percentuale: iva,
            prezzo_vendita: price,
            // Ordini Ricambi (dic 2026)
            fornitore: orTesto('new-fornitore'),
            riordino: orNum('new-riordino'),
            confezione: orNum('new-confezione')
        }])
        .select('id')
        .single();
    
    if (error) {
        await showCustomAlert('Errore durante il salvataggio:<br>' + error.message, 'Errore', '&#10060;');
        return;
    }
    
    if (quantity > 0 && newArticle) {
        const { error: movementError } = await supabaseClient
            .from('movimenti')
            .insert([{
                articolo_id: newArticle.id,
                tipo: 'carico',
                quantita: quantity,
                utente: currentUser.email,
                note: 'Carico da creazione articolo'
            }]);
        
        if (movementError) {
            console.error('Errore registrazione movimento iniziale:', movementError);
        }
    }
    
    await showCustomAlert('Articolo aggiunto con successo!', 'Successo', '&#10004;');
    document.getElementById('new-article-form').reset();
    document.getElementById('new-quantity').value = 0;
    document.getElementById('new-threshold').value = 10;
    document.getElementById('new-iva').value = 22;
    loadInventory();
    loadMovements();
    
    switchTab('inventario');
}

// ========================================
// MODIFICA E CANCELLAZIONE ARTICOLI
// ========================================
function openEditModal(articleId) {
    const article = allArticles.find(a => a.id === articleId);
    if (!article) return;
    
    document.getElementById('edit-id').value = article.id;
    document.getElementById('edit-name').value = article.nome;
    document.getElementById('edit-code').value = article.codice_articolo;
    document.getElementById('edit-barcode').value = article.codice_barre;
    document.getElementById('edit-brand').value = article.marca_fornitore || '';
    document.getElementById('edit-description').value = article.descrizione || '';
    document.getElementById('edit-notes').value = article.note || '';
    document.getElementById('edit-quantity').value = article.quantita;
    document.getElementById('edit-threshold').value = article.soglia_minima;
    document.getElementById('edit-price-buy').value = article.prezzo_acquisto;
    document.getElementById('edit-iva').value = article.iva_percentuale || 22;
    document.getElementById('edit-price').value = article.prezzo_vendita;
    // Ordini Ricambi (dic 2026)
    orScrivi('edit-fornitore', article.fornitore);
    orScrivi('edit-riordino', article.riordino);
    orScrivi('edit-confezione', article.confezione);
    
    document.getElementById('edit-modal').classList.remove('hidden');
}

async function handleEditArticle(e) {
    e.preventDefault();
    
    const id = parseInt(document.getElementById('edit-id').value);
    const articoloPrima = allArticles.find(a => a.id === id);
    // Converti tutto in maiuscolo
    const name = document.getElementById('edit-name').value.toUpperCase();
    const code = document.getElementById('edit-code').value.toUpperCase();
    const barcode = document.getElementById('edit-barcode').value.toUpperCase();
    const brand = document.getElementById('edit-brand').value.toUpperCase();
    const description = document.getElementById('edit-description').value.trim().toUpperCase();
    const notes = document.getElementById('edit-notes').value.trim().toUpperCase();
    const quantity = parseInt(document.getElementById('edit-quantity').value);
    const threshold = parseInt(document.getElementById('edit-threshold').value);
    const priceBuy = parseFloat(document.getElementById('edit-price-buy').value);
    const iva = parseFloat(document.getElementById('edit-iva').value);
    const price = parseFloat(document.getElementById('edit-price').value);
    
    const { error } = await supabaseClient
        .from('articoli')
        .update({
            nome: name,
            codice_articolo: code,
            codice_barre: barcode,
            marca_fornitore: brand || null,
            descrizione: description || null,
            note: notes || null,
            quantita: quantity,
            soglia_minima: threshold,
            prezzo_acquisto: priceBuy,
            iva_percentuale: iva,
            prezzo_vendita: price,
            // Ordini Ricambi (dic 2026)
            fornitore: orTesto('edit-fornitore'),
            riordino: orNum('edit-riordino'),
            confezione: orNum('edit-confezione')
        })
        .eq('id', id);
    
    if (error) {
        await showCustomAlert('Errore durante la modifica:<br>' + error.message, 'Errore', '&#10060;');
        return;
    }
    
    // Promemoria ordini: notifica (campanella + Telegram) se scende sotto soglia o finisce
    if (typeof magazzinoNotificaScorta === 'function') {
        magazzinoNotificaScorta('consumabili', articoloPrima, Object.assign({}, articoloPrima, {
            id: id, nome: name, codice_articolo: code, marca_fornitore: brand || null,
            quantita: quantity, soglia_minima: threshold
        }));
    }

    // Ordini Ricambi (dic 2026): stesso codice nelle Scorte = stessi dati comuni
    let allineati = 0;
    if (typeof orAllinea === 'function') {
        allineati = await orAllinea('articoli', articoloPrima ? articoloPrima.codice_articolo : code, code, {
            nome: name, marca_fornitore: brand, fornitore: orTesto('edit-fornitore'), codice_barre: barcode,
            prezzo_acquisto: priceBuy, iva_percentuale: iva, prezzo_vendita: price, confezione: orNum('edit-confezione')
        });
    }
    
    await showCustomAlert('Articolo modificato con successo!' + (typeof orTestoAllineati === 'function' ? orTestoAllineati(allineati, 'Scorte') : ''), 'Successo', '&#10004;');
    closeEditModal();
    loadInventory();
}

function closeEditModal() {
    document.getElementById('edit-modal').classList.add('hidden');
}

async function deleteArticle(articleId) {
    const article = allArticles.find(a => a.id === articleId);
    if (!article) return;
    
    const confirm = window.confirm('Sei sicuro di voler eliminare "' + article.nome + '"?\n\nQuesta azione non pu\u00F2 essere annullata.');
    
    if (!confirm) return;
    
    const { error } = await supabaseClient
        .from('articoli')
        .delete()
        .eq('id', articleId);
    
    if (error) {
        await showCustomAlert('Errore durante l\'eliminazione:<br>' + error.message, 'Errore', '&#10060;');
        return;
    }
    
    await showCustomAlert('Articolo eliminato con successo!', 'Successo', '&#10004;');
    loadInventory();
}

// ========================================
// MOVIMENTI MAGAZZINO
// ========================================
function openMovementModal(articleId, type) {
    const article = allArticles.find(a => a.id === articleId);
    if (!article) return;
    
    currentArticleForMovement = { article, type };
    
    document.getElementById('modal-title').innerHTML = 
        type === 'carico' ? '&#10133; Carico Magazzino' : '&#10134; Scarico Magazzino';
    document.getElementById('modal-article-name').textContent = article.nome;
    document.getElementById('modal-current-qty').textContent = article.quantita;
    document.getElementById('modal-quantity').value = 1;
    document.getElementById('modal-notes').value = '';
    
    document.getElementById('movement-modal').classList.remove('hidden');
}

async function confirmMovement() {
    if (!currentArticleForMovement) return;
    
    const { article, type } = currentArticleForMovement;
    const quantity = parseInt(document.getElementById('modal-quantity').value);
    const notes = document.getElementById('modal-notes').value.trim();
    
    if (quantity <= 0) {
        await showCustomAlert('Quantit&#224; non valida', 'Errore', '&#10060;');
        return;
    }
    
    let newQuantity = article.quantita;
    if (type === 'carico') {
        newQuantity += quantity;
    } else {
        newQuantity -= quantity;
        if (newQuantity < 0) {
            await showCustomAlert('Quantit&#224; insufficiente in magazzino!', 'Errore', '&#10060;');
            return;
        }
    }
    
    const { error: updateError } = await supabaseClient
        .from('articoli')
        .update({ quantita: newQuantity })
        .eq('id', article.id);
    
    if (updateError) {
        await showCustomAlert('Errore aggiornamento:<br>' + updateError.message, 'Errore', '&#10060;');
        return;
    }
    
    // Promemoria ordini: notifica (campanella + Telegram) se scende sotto soglia o finisce
    if (typeof magazzinoNotificaScorta === 'function') {
        magazzinoNotificaScorta('consumabili', article, Object.assign({}, article, { quantita: newQuantity }));
    }
    
    const { error: movementError } = await supabaseClient
        .from('movimenti')
        .insert([{
            articolo_id: article.id,
            tipo: type,
            quantita: quantity,
            utente: currentUser.email,
            note: notes || null
        }]);
    
    if (movementError) {
        console.error('Errore registrazione movimento:', movementError);
    }
    
    closeMovementModal();
    loadInventory();
    loadMovements();
    
    if (type === 'scarico' && newQuantity <= article.soglia_minima) {
        await showCustomAlert(
            '<strong>&#128230; ' + article.nome + '</strong><br><br>' +
            '&#9888;&#65039; <strong>ARTICOLO SOTTO SOGLIA!</strong><br><br>' +
            'Quantit&#224; attuale: <strong>' + newQuantity + '</strong><br>' +
            'Soglia minima: <strong>' + article.soglia_minima + '</strong><br><br>' +
            '&#128722; &#200; necessario riordinare!',
            'Attenzione: Sotto Soglia',
            '&#9888;&#65039;'
        );
    } else {
        await showCustomAlert(
            (type === 'carico' ? 'Carico' : 'Scarico') + ' completato!',
            'Successo',
            '&#10004;'
        );
    }
    
    // Se siamo nella sezione scanner, torna a scansionare
    if (currentSection === 'scanner') {
        setTimeout(() => {
            document.getElementById('reader').style.display = 'block';
            initScanner();
        }, 1000);
    }
}

function closeMovementModal() {
    document.getElementById('movement-modal').classList.add('hidden');
    currentArticleForMovement = null;
}

// ========================================
// STORICO MOVIMENTI
// ========================================
async function loadMovements() {
    const { data, error } = await supabaseClient
        .from('movimenti')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500);
    
    if (error) {
        console.error('Errore caricamento movimenti:', error);
        return;
    }
    
    allMovements = data || [];
    // Mantiene i filtri dei movimenti gia' impostati
    applyMovementFilters();
}

function renderMovements(movements) {
    const tbody = document.getElementById('movements-tbody');
    tbody.innerHTML = '';
    
    if (!movements || movements.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center">Nessun movimento registrato</td></tr>';
        return;
    }
    
    movements.forEach(movement => {
        const row = document.createElement('tr');
        
        const fullDate = new Date(movement.created_at).toLocaleString('it-IT');
        const movementDate = new Date(movement.created_at);
        const day = String(movementDate.getDate()).padStart(2, '0');
        const month = String(movementDate.getMonth() + 1).padStart(2, '0');
        const year = String(movementDate.getFullYear()).slice(-2);
        const dateOnly = day + '/' + month + '/' + year;
        
        const article = allArticles.find(a => a.id === movement.articolo_id);
        const articleName = article ? article.nome : 'Articolo eliminato';
        const articleCode = article ? article.codice_articolo : 'N/D';
        
        const tipoEmoji = movement.tipo === 'carico' ? '&#10133;' : '&#10134;';
        const tipoColor = movement.tipo === 'carico' ? 'var(--success)' : 'var(--danger)';
        
        const userDisplay = userInitials[movement.utente] || movement.utente.substring(0, 2).toUpperCase();
        
        row.innerHTML = `
            <td><span class="show-on-mobile">${dateOnly}</span><span class="hide-on-mobile">${fullDate}</span></td>
            <td><span class="show-on-mobile" style="font-weight: 700;">${userDisplay}</span><span class="hide-on-mobile">${movement.utente}</span></td>
            <td>${articleName}</td>
            <td><span style="color: ${tipoColor}; font-weight: 700; font-size: 18px;">${tipoEmoji}</span></td>
            <td style="text-align: center;"><strong>${movement.quantita}</strong></td>
            <td class="hide-on-mobile">${articleCode}</td>
            <td class="hide-on-mobile">${movement.note || '-'}</td>
        `;
        
        tbody.appendChild(row);
    });
}

function applyMovementFilters() {
    saveMovementFilters();
    
    const typeFilter = document.getElementById('filter-movement-type').value;
    const dateFrom = document.getElementById('filter-date-from').value;
    const dateTo = document.getElementById('filter-date-to').value;
    
    let filtered = allMovements.filter(movement => {
        const matchesType = !typeFilter || movement.tipo === typeFilter;
        
        let matchesDate = true;
        if (dateFrom || dateTo) {
            const movementDate = new Date(movement.created_at);
            if (dateFrom) {
                const fromDate = new Date(dateFrom);
                matchesDate = matchesDate && movementDate >= fromDate;
            }
            if (dateTo) {
                const toDate = new Date(dateTo);
                toDate.setHours(23, 59, 59);
                matchesDate = matchesDate && movementDate <= toDate;
            }
        }
        
        return matchesType && matchesDate;
    });
    
    renderMovements(filtered);
}

// ========================================
// REPORT CONSUMABILI
// ========================================
function populateReportSelects() {
    const articleSelect = document.getElementById('report-article');
    const supplierSelect = document.getElementById('report-supplier');
    
    articleSelect.innerHTML = '<option value="">-- Seleziona articolo --</option>';
    allArticles.forEach(article => {
        const option = document.createElement('option');
        option.value = article.id;
        option.textContent = article.nome + ' (' + article.codice_articolo + ')';
        articleSelect.appendChild(option);
    });
    
    const suppliers = [...new Set(allArticles.map(a => a.marca_fornitore).filter(Boolean))];
    supplierSelect.innerHTML = '<option value="">-- Seleziona fornitore --</option>';
    suppliers.sort().forEach(supplier => {
        const option = document.createElement('option');
        option.value = supplier;
        option.textContent = supplier;
        supplierSelect.appendChild(option);
    });
}

function handleReportTypeChange() {
    const reportType = document.getElementById('report-type').value;
    
    document.getElementById('report-article-select').classList.add('hidden');
    document.getElementById('report-supplier-select').classList.add('hidden');
    
    if (reportType === 'articolo') {
        document.getElementById('report-article-select').classList.remove('hidden');
    } else if (reportType === 'fornitore') {
        document.getElementById('report-supplier-select').classList.remove('hidden');
    }
}

async function generateReport() {
    reportDocPdf = null;
    const reportType = document.getElementById('report-type').value;
    const dateFrom = document.getElementById('report-date-from').value;
    const dateTo = document.getElementById('report-date-to').value;
    
    let reportContent = '';
    
    if (reportType === 'generale') {
        reportContent = await generateGeneralOrderReport(dateFrom, dateTo);
    } else if (reportType === 'fornitore') {
        const supplier = document.getElementById('report-supplier').value;
        if (!supplier) {
            await showCustomAlert('Seleziona un fornitore', 'Attenzione', '&#9888;&#65039;');
            return;
        }
        reportContent = await generateSupplierOrderReport(supplier, dateFrom, dateTo);
    } else if (reportType === 'articolo') {
        const articleId = parseInt(document.getElementById('report-article').value);
        if (!articleId) {
            await showCustomAlert('Seleziona un articolo', 'Attenzione', '&#9888;&#65039;');
            return;
        }
        reportContent = await generateArticleOrderReport(articleId, dateFrom, dateTo);
    }
    
    document.getElementById('report-content').innerHTML = reportContent;
    document.getElementById('report-result').classList.remove('hidden');
}

async function generateGeneralOrderReport(dateFrom, dateTo) {
    let query = supabaseClient
        .from('movimenti')
        .select('*')
        .order('created_at', { ascending: false });
    
    if (dateFrom) {
        query = query.gte('created_at', new Date(dateFrom).toISOString());
    }
    if (dateTo) {
        const endDate = new Date(dateTo);
        endDate.setHours(23, 59, 59);
        query = query.lte('created_at', endDate.toISOString());
    }
    
    const { data: movements } = await query;
    
    const supplierData = {};
    
    movements.forEach(movement => {
        const article = allArticles.find(a => a.id === movement.articolo_id);
        if (!article) return;
        
        const supplier = article.marca_fornitore || 'Senza Fornitore';
        
        if (!supplierData[supplier]) {
            supplierData[supplier] = {
                totalCarico: 0,
                totalScarico: 0,
                articoli: new Set()
            };
        }
        
        if (movement.tipo === 'carico') {
            supplierData[supplier].totalCarico += movement.quantita;
        } else {
            supplierData[supplier].totalScarico += movement.quantita;
        }
        
        supplierData[supplier].articoli.add(article.id);
    });
    
    let html = `
        <h3>&#128202; REPORT GENERALE CONSUMABILI E RICAMBI</h3>
        <p><strong>Periodo:</strong> ${dateFrom || 'Inizio'} &#8594; ${dateTo || 'Oggi'}</p>
        <p><strong>Data Generazione:</strong> ${new Date().toLocaleString('it-IT')}</p>
        <hr>
        <h4>&#128230; RIEPILOGO PER FORNITORE</h4>
    `;
    
    Object.keys(supplierData).sort().forEach(supplier => {
        const data = supplierData[supplier];
        const differenza = data.totalCarico - data.totalScarico;
        const differenzaColor = differenza >= 0 ? 'var(--success)' : 'var(--danger)';
        
        const supplierArticles = allArticles.filter(a => (a.marca_fornitore || 'Senza Fornitore') === supplier);
        const lowStockCount = supplierArticles.filter(a => a.quantita <= a.soglia_minima).length;
        
        html += `
            <div style="background: var(--light); padding: 15px; border-radius: 12px; margin-bottom: 15px; border-left: 4px solid var(--primary);">
                <h4 style="margin-bottom: 10px; color: var(--primary);">&#127970; ${supplier}</h4>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; font-size: 13px;">
                    <div><strong>Articoli gestiti:</strong> ${data.articoli.size}</div>
                    <div style="color: var(--success);"><strong>&#128229; Ordinato:</strong> +${data.totalCarico} pz</div>
                    <div style="color: var(--danger);"><strong>&#128228; Venduto:</strong> -${data.totalScarico} pz</div>
                    <div style="color: ${differenzaColor};"><strong>&#128176; Differenza:</strong> ${differenza >= 0 ? '+' : ''}${differenza} pz</div>
                    <div style="color: ${lowStockCount > 0 ? 'var(--danger)' : 'var(--success)'};">
                        <strong>&#9888; Sotto soglia:</strong> ${lowStockCount} articoli
                    </div>
                </div>
            </div>
        `;
    });
    
    // Documento PDF (stile report)
    reportDocPdf = {
        nome: rptNomeFile(['REPORT CONSUMABILI E RICAMBI GENERALE', dateFrom, dateTo]),
        doc: {
            titolo: 'Report generale consumabili e ricambi',
            sottotitolo: 'Movimenti ' + rptPeriodoTesto(dateFrom, dateTo) + ' &middot; creato il ' + rptOggiTesto(),
            kpi: [
                { e: 'Fornitori', v: Object.keys(supplierData).length },
                { e: 'Ordinato (carico)', v: rptPiu(Object.values(supplierData).reduce((n, d) => n + d.totalCarico, 0)) + ' pz' },
                { e: 'Venduto (scarico)', v: rptMeno(Object.values(supplierData).reduce((n, d) => n + d.totalScarico, 0)) + ' pz' }
            ],
            sezioni: [{
                titolo: 'Riepilogo per fornitore',
                colonne: [{ t: 'Fornitore' }, { t: 'Articoli', num: true }, { t: 'Ordinato', num: true }, { t: 'Venduto', num: true },
                    { t: 'Differenza', num: true }, { t: 'Sotto soglia', num: true }],
                righe: Object.keys(supplierData).sort().map(sup => {
                    const d = supplierData[sup];
                    const sotto = allArticles.filter(x => (x.marca_fornitore || 'Senza Fornitore') === sup && x.quantita <= x.soglia_minima).length;
                    return [rptEsc(sup), d.articoli.size, rptPiu(d.totalCarico), rptMeno(d.totalScarico), rptSegno(d.totalCarico - d.totalScarico), sotto];
                })
            }],
            nota: Object.keys(supplierData).length ? '' : 'Nessun movimento nel periodo scelto.'
        }
    };

    return html;
}

async function generateSupplierOrderReport(supplier, dateFrom, dateTo) {
    let query = supabaseClient
        .from('movimenti')
        .select('*')
        .order('created_at', { ascending: false });
    
    if (dateFrom) {
        query = query.gte('created_at', new Date(dateFrom).toISOString());
    }
    if (dateTo) {
        const endDate = new Date(dateTo);
        endDate.setHours(23, 59, 59);
        query = query.lte('created_at', endDate.toISOString());
    }
    
    const { data: movements } = await query;
    
    const supplierArticles = allArticles.filter(a => a.marca_fornitore === supplier);
    const supplierArticleIds = supplierArticles.map(a => a.id);
    
    const supplierMovements = movements.filter(m => supplierArticleIds.includes(m.articolo_id));
    
    const articleData = {};
    
    supplierArticles.forEach(article => {
        articleData[article.id] = {
            nome: article.nome,
            codice: article.codice_articolo,
            quantitaAttuale: article.quantita,
            soglia: article.soglia_minima,
            carico: 0,
            scarico: 0
        };
    });
    
    supplierMovements.forEach(movement => {
        if (articleData[movement.articolo_id]) {
            if (movement.tipo === 'carico') {
                articleData[movement.articolo_id].carico += movement.quantita;
            } else {
                articleData[movement.articolo_id].scarico += movement.quantita;
            }
        }
    });
    
    const totalCarico = Object.values(articleData).reduce((sum, a) => sum + a.carico, 0);
    const totalScarico = Object.values(articleData).reduce((sum, a) => sum + a.scarico, 0);
    const lowStockCount = supplierArticles.filter(a => a.quantita <= a.soglia_minima).length;
    
    let html = `
        <h3>&#128202; REPORT FORNITORE: ${supplier}</h3>
        <p><strong>Periodo:</strong> ${dateFrom || 'Inizio'} &#8594; ${dateTo || 'Oggi'}</p>
        <p><strong>Data Generazione:</strong> ${new Date().toLocaleString('it-IT')}</p>
        <hr>
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 15px; margin: 15px 0;">
            <div style="background: var(--light); padding: 12px; border-radius: 8px;">
                <div style="font-size: 12px; color: var(--gray);">Articoli Totali</div>
                <div style="font-size: 22px; font-weight: 700;">${supplierArticles.length}</div>
            </div>
            <div style="background: var(--green-light); padding: 12px; border-radius: 8px;">
                <div style="font-size: 12px; color: var(--success);">&#128229; Ordinato</div>
                <div style="font-size: 22px; font-weight: 700; color: var(--success);">+${totalCarico}</div>
            </div>
            <div style="background: #fee2e2; padding: 12px; border-radius: 8px;">
                <div style="font-size: 12px; color: var(--danger);">&#128228; Venduto</div>
                <div style="font-size: 22px; font-weight: 700; color: var(--danger);">-${totalScarico}</div>
            </div>
        </div>
        <hr>
        <h4>&#128203; DETTAGLIO ARTICOLI</h4>
        <table style="width: 100%; font-size: 12px; margin-top: 10px;">
            <thead>
                <tr style="background: var(--primary); color: white;">
                    <th style="padding: 10px;">Nome</th>
                    <th style="padding: 10px;">Codice</th>
                    <th style="padding: 10px;">Qty</th>
                    <th style="padding: 10px;">Soglia</th>
                    <th style="padding: 10px; color: #dcfce7;">Ordinato</th>
                    <th style="padding: 10px; color: #fee2e2;">Venduto</th>
                    <th style="padding: 10px;">Diff.</th>
                    <th style="padding: 10px;">Stato</th>
                </tr>
            </thead>
            <tbody>
    `;
    
    Object.values(articleData).forEach(article => {
        const diff = article.carico - article.scarico;
        const diffColor = diff >= 0 ? 'var(--success)' : 'var(--danger)';
        const rowStyle = article.quantitaAttuale <= article.soglia ? 'background: #fee2e2;' : '';
        const stato = article.quantitaAttuale <= article.soglia ? '&#9888; DA ORDINARE' : '&#10004; OK';
        
        html += `
            <tr style="${rowStyle}">
                <td style="padding: 8px;"><strong>${article.nome}</strong></td>
                <td style="padding: 8px; text-align: center;">${article.codice}</td>
                <td style="padding: 8px; text-align: center;"><strong>${article.quantitaAttuale}</strong></td>
                <td style="padding: 8px; text-align: center;">${article.soglia}</td>
                <td style="padding: 8px; text-align: center; color: var(--success);"><strong>+${article.carico}</strong></td>
                <td style="padding: 8px; text-align: center; color: var(--danger);"><strong>-${article.scarico}</strong></td>
                <td style="padding: 8px; text-align: center; color: ${diffColor};"><strong>${diff >= 0 ? '+' : ''}${diff}</strong></td>
                <td style="padding: 8px; text-align: center;">${stato}</td>
            </tr>
        `;
    });
    
    html += '</tbody></table>';
    
    // Documento PDF (stile report)
    reportDocPdf = {
        nome: rptNomeFile(['REPORT CONSUMABILI E RICAMBI', supplier, dateFrom, dateTo]),
        doc: {
            titolo: 'Report consumabili e ricambi &middot; ' + rptEsc(supplier),
            sottotitolo: 'Movimenti ' + rptPeriodoTesto(dateFrom, dateTo) + ' &middot; creato il ' + rptOggiTesto(),
            kpi: [
                { e: 'Articoli', v: supplierArticles.length },
                { e: 'Ordinato (carico)', v: rptPiu(totalCarico) },
                { e: 'Venduto (scarico)', v: rptMeno(totalScarico) },
                { e: 'Da ordinare', v: lowStockCount }
            ],
            sezioni: [{
                titolo: 'Dettaglio articoli',
                piccola: true,
                colonne: [{ t: 'Nome' }, { t: 'Codice' }, { t: 'Q.t&agrave;', num: true }, { t: 'Soglia', num: true },
                    { t: 'Ordinato', num: true }, { t: 'Venduto', num: true }, { t: 'Diff.', num: true }, { t: 'Stato' }],
                righe: Object.values(articleData).map(x => [rptEsc(x.nome), rptEsc(x.codice), x.quantitaAttuale, x.soglia,
                    rptPiu(x.carico), rptMeno(x.scarico), rptSegno(x.carico - x.scarico),
                    x.quantitaAttuale <= x.soglia ? '<strong>DA ORDINARE</strong>' : 'OK'])
            }]
        }
    };

    return html;
}

async function generateArticleOrderReport(articleId, dateFrom, dateTo) {
    const article = allArticles.find(a => a.id === articleId);
    if (!article) return '<p>Articolo non trovato</p>';
    
    let query = supabaseClient
        .from('movimenti')
        .select('*')
        .eq('articolo_id', articleId)
        .order('created_at', { ascending: false });
    
    if (dateFrom) {
        query = query.gte('created_at', new Date(dateFrom).toISOString());
    }
    if (dateTo) {
        const endDate = new Date(dateTo);
        endDate.setHours(23, 59, 59);
        query = query.lte('created_at', endDate.toISOString());
    }
    
    const { data: movements } = await query;
    
    const totalCarico = movements.filter(m => m.tipo === 'carico').reduce((sum, m) => sum + m.quantita, 0);
    const totalScarico = movements.filter(m => m.tipo === 'scarico').reduce((sum, m) => sum + m.quantita, 0);
    const differenza = totalCarico - totalScarico;
    
    let html = `
        <h3>&#128202; REPORT ARTICOLO: ${article.nome}</h3>
        <p><strong>Codice:</strong> ${article.codice_articolo} | <strong>Fornitore:</strong> ${article.marca_fornitore || 'N/D'}</p>
        <p><strong>Periodo:</strong> ${dateFrom || 'Inizio'} &#8594; ${dateTo || 'Oggi'}</p>
        <hr>
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 15px; margin: 15px 0;">
            <div style="background: var(--light); padding: 12px; border-radius: 8px;">
                <div style="font-size: 12px; color: var(--gray);">Qty Attuale</div>
                <div style="font-size: 22px; font-weight: 700;">${article.quantita}</div>
            </div>
            <div style="background: var(--green-light); padding: 12px; border-radius: 8px;">
                <div style="font-size: 12px; color: var(--success);">&#128229; Ordinato</div>
                <div style="font-size: 22px; font-weight: 700; color: var(--success);">+${totalCarico}</div>
            </div>
            <div style="background: #fee2e2; padding: 12px; border-radius: 8px;">
                <div style="font-size: 12px; color: var(--danger);">&#128228; Venduto</div>
                <div style="font-size: 22px; font-weight: 700; color: var(--danger);">-${totalScarico}</div>
            </div>
            <div style="background: var(--light); padding: 12px; border-radius: 8px;">
                <div style="font-size: 12px; color: var(--gray);">Differenza</div>
                <div style="font-size: 22px; font-weight: 700; color: ${differenza >= 0 ? 'var(--success)' : 'var(--danger)'};">
                    ${differenza >= 0 ? '+' : ''}${differenza}
                </div>
            </div>
        </div>
        <hr>
        <h4>&#128203; STORICO MOVIMENTI</h4>
        <table style="width: 100%; font-size: 12px; margin-top: 10px;">
            <thead>
                <tr style="background: var(--primary); color: white;">
                    <th style="padding: 10px;">Data</th>
                    <th style="padding: 10px;">Tipo</th>
                    <th style="padding: 10px;">Qty</th>
                    <th style="padding: 10px;">Utente</th>
                    <th style="padding: 10px;">Note</th>
                </tr>
            </thead>
            <tbody>
    `;
    
    movements.forEach(m => {
        const date = new Date(m.created_at).toLocaleString('it-IT');
        const typeColor = m.tipo === 'carico' ? 'var(--success)' : 'var(--danger)';
        
        html += `
            <tr>
                <td style="padding: 8px;">${date}</td>
                <td style="padding: 8px; text-align: center; color: ${typeColor}; font-weight: 700;">${m.tipo.toUpperCase()}</td>
                <td style="padding: 8px; text-align: center;"><strong>${m.quantita}</strong></td>
                <td style="padding: 8px;">${m.utente}</td>
                <td style="padding: 8px;">${m.note || '-'}</td>
            </tr>
        `;
    });
    
    html += '</tbody></table>';
    
    // Documento PDF (stile report)
    reportDocPdf = {
        nome: rptNomeFile(['REPORT ARTICOLO', article.codice_articolo, dateFrom, dateTo]),
        doc: {
            titolo: 'Report articolo &middot; ' + rptEsc(article.nome),
            sottotitolo: 'Codice ' + rptEsc(article.codice_articolo) + ' &middot; fornitore ' + rptEsc(article.marca_fornitore || 'N/D') +
                '<br>Movimenti ' + rptPeriodoTesto(dateFrom, dateTo) + ' &middot; creato il ' + rptOggiTesto(),
            kpi: [
                { e: 'Q.t&agrave; attuale', v: article.quantita },
                { e: 'Ordinato (carico)', v: rptPiu(totalCarico) },
                { e: 'Venduto (scarico)', v: rptMeno(totalScarico) },
                { e: 'Differenza', v: rptSegno(differenza) }
            ],
            sezioni: [{
                titolo: 'Storico movimenti',
                piccola: true,
                colonne: [{ t: 'Data', w: '20%' }, { t: 'Tipo', w: '12%' }, { t: 'Q.t&agrave;', num: true, w: '9%' }, { t: 'Utente', w: '22%' }, { t: 'Note' }],
                righe: movements.map(m => [new Date(m.created_at).toLocaleString('it-IT'), m.tipo.toUpperCase(), m.quantita, rptEsc(m.utente), rptEsc(m.note || '-')])
            }],
            nota: movements.length ? '' : 'Nessun movimento nel periodo scelto.'
        }
    };

    return html;
}

// Documento PDF del report consumabili (lo prepara il generatore del report)
let reportDocPdf = null;

function printReport() {
    if (!reportDocPdf) {
        showCustomAlert('Genera prima il report.', 'Report', '&#9888;&#65039;');
        return;
    }
    const r = reportDocPdf;
    pdfApriInScheda(() => rptCreaPdfBlob(r.doc), r.nome);
}

// ========================================
// SCANNER CODICE A BARRE
// ========================================
function initScanner() {
    if (html5QrCode) return;
    
    initAudioContext();
    
    html5QrCode = new Html5Qrcode("reader");
    
    html5QrCode.start(
        { facingMode: "environment" },
        {
            fps: 60,
            qrbox: { width: 200, height: 200 },
            aspectRatio: 1.0
        },
        onScanSuccess,
        onScanError
    ).catch(err => {
        console.error('Errore avvio scanner:', err);
        showCustomAlert('Impossibile avviare la fotocamera.<br>Controlla i permessi.', 'Errore', '&#10060;');
    });
}

function stopScanner() {
    if (html5QrCode) {
        html5QrCode.stop().then(() => {
            html5QrCode = null;
        }).catch(err => console.error('Errore stop scanner:', err));
    }
}

async function onScanSuccess(decodedText) {
    if (html5QrCode && html5QrCode.isScanning) {
        await html5QrCode.stop();
        html5QrCode = null;
    }
    
    let article = allArticles.find(a => a.codice_barre === decodedText);
    let ricambio = allRicambi.find(r => r.codice_barre === decodedText);
    
    if (!article && !ricambio) {
        playErrorSound();
        showVisualFeedback('error');
        
        if (navigator.vibrate) {
            navigator.vibrate([100, 50, 100]);
        }
        
        setTimeout(() => {
            initScanner();
        }, 2000);
        return;
    }
    
    playSuccessSound();
    showVisualFeedback('success');
    
    if (navigator.vibrate) {
        navigator.vibrate(200);
    }
    
    document.getElementById('reader').style.display = 'none';
    
    setTimeout(() => {
        if (article) {
            showScanActionModal(article);
        } else if (ricambio) {
            showScanActionModalRicambio(ricambio);
        }
    }, 1500);
}

function onScanError(errorMessage) {
    // Ignora errori di scansione continua
}

function showScanActionModal(article) {
    const modal = document.createElement('div');
    modal.id = 'scan-action-modal';
    modal.className = 'modal';
    modal.style.display = 'flex';
    
    modal.innerHTML = `
        <div class="modal-content" style="max-width: 400px;">
            <h3 style="color: var(--primary); margin-bottom: 15px; text-align: center;">
                &#128230; ${article.nome}
            </h3>
            <div style="background: var(--light); padding: 15px; border-radius: 12px; margin-bottom: 20px; text-align: center;">
                <div style="font-size: 13px; color: var(--gray); margin-bottom: 5px;">Codice: ${article.codice_articolo}</div>
                <div style="font-size: 24px; font-weight: 700; color: var(--primary);">
                    Quantit&#224;: ${article.quantita}
                </div>
                <div style="font-size: 12px; color: var(--gray); margin-top: 5px;">
                    Soglia minima: ${article.soglia_minima}
                </div>
            </div>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px; margin-bottom: 15px;">
                <button id="scan-btn-carico" class="btn-success" style="padding: 20px 15px; font-size: 18px; font-weight: 700;">
                    &#10133; CARICO
                </button>
                <button id="scan-btn-scarico" class="btn-danger" style="padding: 20px 15px; font-size: 18px; font-weight: 700;">
                    &#10134; SCARICO
                </button>
            </div>
            <button id="scan-btn-cancel" class="btn-secondary" style="width: 100%; padding: 12px;">
                &#8592; Torna allo Scanner
            </button>
        </div>
    `;
    
    document.body.appendChild(modal);
    
    document.getElementById('scan-btn-carico').addEventListener('click', () => {
        closeScanActionModal();
        openMovementModal(article.id, 'carico');
    });
    
    document.getElementById('scan-btn-scarico').addEventListener('click', () => {
        closeScanActionModal();
        openMovementModal(article.id, 'scarico');
    });
    
    document.getElementById('scan-btn-cancel').addEventListener('click', () => {
        closeScanActionModal();
        document.getElementById('reader').style.display = 'block';
        initScanner();
    });
    
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            closeScanActionModal();
            document.getElementById('reader').style.display = 'block';
            initScanner();
        }
    });
}

function closeScanActionModal() {
    const modal = document.getElementById('scan-action-modal');
    if (modal) {
        modal.remove();
    }
}

function showScanActionModalRicambio(ricambio) {
    const modal = document.createElement('div');
    modal.id = 'scan-action-ricambi-modal';
    modal.className = 'modal';
    modal.style.display = 'flex';
    
    modal.innerHTML = `
        <div class="modal-content" style="max-width: 400px;">
            <h3 style="color: var(--primary); margin-bottom: 15px; text-align: center;">
                &#128295; ${ricambio.nome}
            </h3>
            <div style="background: var(--light); padding: 15px; border-radius: 12px; margin-bottom: 20px; text-align: center;">
                <div style="font-size: 13px; color: var(--gray); margin-bottom: 5px;">Codice: ${ricambio.codice_articolo}</div>
                <div style="font-size: 24px; font-weight: 700; color: var(--primary);">
                    Quantit&#224;: ${ricambio.quantita}
                </div>
            </div>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px; margin-bottom: 15px;">
                <button id="scan-ricambio-btn-carico" class="btn-success" style="padding: 20px 15px; font-size: 18px; font-weight: 700;">
                    &#10133; CARICO
                </button>
                <button id="scan-ricambio-btn-scarico" class="btn-danger" style="padding: 20px 15px; font-size: 18px; font-weight: 700;">
                    &#10134; SCARICO
                </button>
            </div>
            <button id="scan-ricambio-btn-cancel" class="btn-secondary" style="width: 100%; padding: 12px;">
                &#8592; Torna allo Scanner
            </button>
        </div>
    `;
    
    document.body.appendChild(modal);
    
    document.getElementById('scan-ricambio-btn-carico').addEventListener('click', () => {
        closeScanActionModalRicambio();
        openMovementRicambiModal(ricambio.id, 'carico');
    });
    
    document.getElementById('scan-ricambio-btn-scarico').addEventListener('click', () => {
        closeScanActionModalRicambio();
        openMovementRicambiModal(ricambio.id, 'scarico');
    });
    
    document.getElementById('scan-ricambio-btn-cancel').addEventListener('click', () => {
        closeScanActionModalRicambio();
        document.getElementById('reader').style.display = 'block';
        initScanner();
    });
    
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            closeScanActionModalRicambio();
            document.getElementById('reader').style.display = 'block';
            initScanner();
        }
    });
}

function closeScanActionModalRicambio() {
    const modal = document.getElementById('scan-action-ricambi-modal');
    if (modal) {
        modal.remove();
    }
}

// ========================================
// GESTIONE UTENTI
// ========================================
async function loadAllUsers() {
    const { data, error } = await supabaseClient
        .from('user_roles')
        .select('*');
    
    if (error) {
        console.error('Errore caricamento utenti:', error);
        return [];
    }
    
    userInitials = {};
    if (data) {
        data.forEach(user => {
            if (user.iniziali) {
                userInitials[user.email] = user.iniziali;
            }
        });
    }
    
    return data || [];
}

async function renderUsersList() {
    const tbody = document.getElementById('users-tbody');
    tbody.innerHTML = '';
    
    const users = await loadAllUsers();
    
    if (!users || users.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" style="text-align:center">Nessun utente registrato</td></tr>';
        return;
    }
    
    users.forEach(user => {
        const row = document.createElement('tr');
        const isCurrentUser = user.email === loggedInUserEmail;
        const roleClass = (user.role === 'admin' || user.role === 'tecnico' || user.role === 'magazziniere') ? user.role : 'operatore';
        const roleText = ruoloEtichetta(user.role);
        
        const nomeUtente = String(user.nome || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        row.innerHTML = `
            <td>${nomeUtente ? '<strong>' + nomeUtente + '</strong><br><small style="color: var(--gray);">' + user.email + '</small>' : user.email}</td>
            <td style="font-weight: 700; text-align: center;">${user.iniziali || '-'}</td>
            <td><span class="role-badge ${roleClass}">${roleText}</span></td>
            <td>
                ${isCurrentUser ? 
                    '<span style="color: var(--gray); font-size: 12px;">Il tuo account</span>' : 
                    `<button class="btn-primary btn-edit-user" data-email="${user.email}" data-initials="${user.iniziali || ''}" data-nome="${nomeUtente}" data-role="${user.role}" style="padding: 6px 12px; font-size: 12px; margin-right: 5px;">Modifica</button>
                    <button class="btn-danger btn-delete-user" data-email="${user.email}" style="padding: 6px 12px; font-size: 12px;">Elimina</button>`
                }
            </td>
        `;
        
        tbody.appendChild(row);
    });
    
    document.querySelectorAll('.btn-edit-user').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const email = e.target.dataset.email;
            const initials = e.target.dataset.initials;
            const role = e.target.dataset.role;
            openEditUserModal(email, initials, role, e.target.dataset.nome || '');
        });
    });
    
    document.querySelectorAll('.btn-delete-user').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const email = e.target.dataset.email;
            if (confirm('Vuoi davvero eliminare l\'utente ' + email + '?')) {
                await deleteUser(email);
            }
        });
    });
}

async function handleNewUserForm(e) {
    e.preventDefault();
    
    const email = document.getElementById('new-user-email').value;
    const password = document.getElementById('new-user-password').value;
    const initials = document.getElementById('new-user-initials').value.toUpperCase();
    const role = document.getElementById('new-user-role').value;
    const campoNomeNuovo = document.getElementById('new-user-nome');
    const nomeNuovo = campoNomeNuovo ? campoNomeNuovo.value.trim().replace(/\s+/g, ' ') : '';
    
    try {
        const { data: { session: adminSession } } = await supabaseClient.auth.getSession();
        
        if (!adminSession) {
            await showCustomAlert('Errore: Sessione non valida', 'Errore', '&#10060;');
            return;
        }
        
        const adminEmail = adminSession.user.email;
        const adminRefreshToken = adminSession.refresh_token;
        
        // v8.4.0: visto di Cloudflare Turnstile
        const captchaToken = tsPrendi('newuser-turnstile');
        if (!captchaToken) {
            await tsAvvisoAttendi('newuser-turnstile');
            return;
        }

        const { data: authData, error: authError } = await supabaseClient.auth.signUp({
            email,
            password,
            options: { captchaToken }
        });
        tsRinnova('newuser-turnstile');   // il visto vale una volta sola
        
        if (authError) {
            await showCustomAlert('Errore creazione utente:<br>' + authError.message, 'Errore', '&#10060;');
            return;
        }
        
        await supabaseClient.auth.setSession({
            access_token: adminSession.access_token,
            refresh_token: adminRefreshToken
        });
        
        currentUser = adminSession.user;
        loggedInUserEmail = adminEmail;
        
        const { error: roleError } = await supabaseClient
            .from('user_roles')
            .insert([
                { email, role, iniziali: initials, nome: nomeNuovo || null }
            ]);
        
        if (roleError) {
            await showCustomAlert('Errore salvataggio ruolo:<br>' + roleError.message, 'Errore', '&#10060;');
            return;
        }
        
        await showCustomAlert('Utente creato con successo!', 'Successo', '&#10004;');
        document.getElementById('new-user-form').reset();
        await renderUsersList();
        
    } catch (error) {
        console.error('Errore:', error);
        await showCustomAlert('Errore durante la creazione dell\'utente', 'Errore', '&#10060;');
    }
}

async function deleteUser(email) {
    try {
        const { error } = await supabaseClient
            .from('user_roles')
            .delete()
            .eq('email', email);
        
        if (error) {
            await showCustomAlert('Errore eliminazione utente:<br>' + error.message, 'Errore', '&#10060;');
            return;
        }
        
        await showCustomAlert('Utente eliminato con successo!', 'Successo', '&#10004;');
        renderUsersList();
        
    } catch (error) {
        console.error('Errore:', error);
        await showCustomAlert('Errore durante l\'eliminazione dell\'utente', 'Errore', '&#10060;');
    }
}

function openEditUserModal(email, initials, role, nome) {
    document.getElementById('edit-user-email').value = email;
    const campoNome = document.getElementById('edit-user-nome');
    if (campoNome) campoNome.value = nome || '';
    document.getElementById('edit-user-email-display').textContent = email;
    document.getElementById('edit-user-initials').value = initials || '';
    document.getElementById('edit-user-role').value = role;
    
    document.getElementById('edit-user-modal').classList.remove('hidden');
}

function closeEditUserModal() {
    document.getElementById('edit-user-modal').classList.add('hidden');
    document.getElementById('edit-user-form').reset();
}

async function handleEditUserForm(e) {
    e.preventDefault();
    
    const email = document.getElementById('edit-user-email').value;
    const initials = document.getElementById('edit-user-initials').value.toUpperCase();
    const role = document.getElementById('edit-user-role').value;
    const campoNome = document.getElementById('edit-user-nome');
    const nome = campoNome ? campoNome.value.trim().replace(/\s+/g, ' ') : '';
    
    try {
        const { error } = await supabaseClient
            .from('user_roles')
            .update({
                iniziali: initials,
                role: role,
                nome: nome || null      // dic 2026: supabase/utenti-nome.sql
            })
            .eq('email', email);
        
        if (error) {
            await showCustomAlert('Errore modifica utente:<br>' + error.message, 'Errore', '&#10060;');
            return;
        }
        
        await showCustomAlert('Utente modificato con successo!', 'Successo', '&#10004;');
        closeEditUserModal();
        renderUsersList();
        
    } catch (error) {
        console.error('Errore:', error);
        await showCustomAlert('Errore durante la modifica dell\'utente', 'Errore', '&#10060;');
    }
}

// ========================================
// EVENT LISTENERS
// ========================================
function setupEventListeners() {
    // Login
    document.getElementById('login-form').addEventListener('submit', handleLogin);
    document.getElementById('logout-btn').addEventListener('click', handleLogout);
    document.getElementById('toggle-password').addEventListener('click', togglePasswordVisibility);
    
    document.getElementById('remember-me').addEventListener('change', (e) => {
        if (!e.target.checked) {
            clearSavedCredentials();
        }
    });
    
    // Form articoli
    document.getElementById('new-article-form').addEventListener('submit', handleNewArticle);
    document.getElementById('edit-article-form').addEventListener('submit', handleEditArticle);
    document.getElementById('edit-cancel').addEventListener('click', closeEditModal);
    
    // Pop-up novit&agrave;
    const closeWhatsNewBtn = document.getElementById('close-whats-new');
    if (closeWhatsNewBtn) {
        closeWhatsNewBtn.addEventListener('click', closeWhatsNewModal);
    }
    
    const whatsNewModal = document.getElementById('whats-new-modal');
    if (whatsNewModal) {
        whatsNewModal.addEventListener('click', (e) => {
            if (e.target === whatsNewModal) {
                closeWhatsNewModal();
            }
        });
    }
    
    // Tab buttons - Consumabili
    const tabsConsumabili = document.getElementById('tabs-consumabili');
    if (tabsConsumabili) {
        tabsConsumabili.querySelectorAll('.tab-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const tabName = btn.dataset.tab;
                switchTab(tabName);
            });
        });
    }
    
    // Tab buttons - Ricambi
    const tabsRicambi = document.getElementById('tabs-ricambi');
    if (tabsRicambi) {
        tabsRicambi.querySelectorAll('.tab-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const tabName = btn.dataset.tab.replace('ricambi-', '');
                switchTab(tabName, 'ricambi');
            });
        });
    }
    
    // Movement modals
    document.getElementById('modal-confirm').addEventListener('click', confirmMovement);
    document.getElementById('modal-cancel').addEventListener('click', closeMovementModal);
    
    // Filtri inventario
    document.getElementById('search-input').addEventListener('input', applyFiltersAndSort);
    document.getElementById('filter-brand').addEventListener('change', applyFiltersAndSort);
    document.getElementById('sort-select').addEventListener('change', applyFiltersAndSort);
    document.getElementById('group-by-supplier').addEventListener('change', applyFiltersAndSort);
    
    // Filtri movimenti
    document.getElementById('apply-movement-filters').addEventListener('click', applyMovementFilters);
    
    // Report consumabili
    document.getElementById('report-type').addEventListener('change', handleReportTypeChange);
    document.getElementById('generate-report').addEventListener('click', generateReport);
    document.getElementById('print-report').addEventListener('click', printReport);
    
    // Gestione utenti
    document.getElementById('new-user-form').addEventListener('submit', handleNewUserForm);
    document.getElementById('edit-user-form').addEventListener('submit', handleEditUserForm);
    document.getElementById('edit-user-cancel').addEventListener('click', closeEditUserModal);
    document.getElementById('edit-user-close').addEventListener('click', closeEditUserModal);
    
    const editUserModal = document.getElementById('edit-user-modal');
    if (editUserModal) {
        editUserModal.addEventListener('click', (e) => {
            if (e.target === editUserModal) {
                closeEditUserModal();
            }
        });
    }
    
    // ========================================
    // EVENT LISTENERS RICAMBI
    // ========================================
    
    // Import Excel
    const btnSelectExcel = document.getElementById('btn-select-excel');
    if (btnSelectExcel) {
        btnSelectExcel.addEventListener('click', () => {
            document.getElementById('excel-file-input').click();
        });
    }
    
    const excelFileInput = document.getElementById('excel-file-input');
    if (excelFileInput) {
        excelFileInput.addEventListener('change', handleExcelImport);
    }
    
    const btnImportExcel = document.getElementById('btn-import-excel');
    if (btnImportExcel) {
        btnImportExcel.addEventListener('click', confirmExcelImport);
    }
    
    const btnCancelExcel = document.getElementById('btn-cancel-excel');
    if (btnCancelExcel) {
        btnCancelExcel.addEventListener('click', cancelExcelImport);
    }
    
    // Form nuovo ricambio
    const newRicambioForm = document.getElementById('new-ricambio-form');
    if (newRicambioForm) {
        newRicambioForm.addEventListener('submit', handleNewRicambio);
    }
    
    // Filtri ricambi
    const searchRicambiInput = document.getElementById('search-ricambi-input');
    if (searchRicambiInput) {
        searchRicambiInput.addEventListener('input', applyRicambiFiltersAndSort);
    }
    
    const filterRicambiBrand = document.getElementById('filter-ricambi-brand');
    if (filterRicambiBrand) {
        filterRicambiBrand.addEventListener('change', applyRicambiFiltersAndSort);
    }
    
    const sortRicambiSelect = document.getElementById('sort-ricambi-select');
    if (sortRicambiSelect) {
        sortRicambiSelect.addEventListener('change', applyRicambiFiltersAndSort);
    }
    
    const groupRicambiBySupplier = document.getElementById('group-ricambi-by-supplier');
    if (groupRicambiBySupplier) {
        groupRicambiBySupplier.addEventListener('change', applyRicambiFiltersAndSort);
    }
    
    // Modal ricambi
    const modalRicambiConfirm = document.getElementById('modal-ricambi-confirm');
    if (modalRicambiConfirm) {
        modalRicambiConfirm.addEventListener('click', confirmMovementRicambi);
    }
    
    const modalRicambiCancel = document.getElementById('modal-ricambi-cancel');
    if (modalRicambiCancel) {
        modalRicambiCancel.addEventListener('click', closeMovementRicambiModal);
    }
    
    // Form modifica ricambio
    const editRicambioForm = document.getElementById('edit-ricambio-form');
    if (editRicambioForm) {
        editRicambioForm.addEventListener('submit', handleEditRicambio);
    }
    
    const editRicambioCancel = document.getElementById('edit-ricambio-cancel');
    if (editRicambioCancel) {
        editRicambioCancel.addEventListener('click', closeEditRicambioModal);
    }
    
    // Filtri movimenti ricambi
    const applyMovementRicambiFiltersBtn = document.getElementById('apply-movement-ricambi-filters');
    if (applyMovementRicambiFiltersBtn) {
        applyMovementRicambiFiltersBtn.addEventListener('click', applyMovementRicambiFilters);
    }
    
    // Report ricambi
    const reportRicambiType = document.getElementById('report-ricambi-type');
    if (reportRicambiType) {
        reportRicambiType.addEventListener('change', handleReportRicambiTypeChange);
    }
    
    const generateReportRicambiBtn = document.getElementById('generate-report-ricambi');
    if (generateReportRicambiBtn) {
        generateReportRicambiBtn.addEventListener('click', generateReportRicambi);
    }
    
    const printReportRicambiBtn = document.getElementById('print-report-ricambi');
    if (printReportRicambiBtn) {
        printReportRicambiBtn.addEventListener('click', printReportRicambi);
    }
    
    // Fix: ridisegna la tabella della scheda attiva quando la finestra
    // viene ridimensionata, per evitare che il contenuto sparisca
    // (glitch di rendering dell'intestazione "sticky" nelle tabelle scrollabili)
    window.addEventListener('resize', () => {
        clearTimeout(resizeRenderTimeout);
        resizeRenderTimeout = setTimeout(refreshActiveTabRendering, 250);
    });
}

let resizeRenderTimeout = null;

function refreshActiveTabRendering() {
    // La correzione principale ora e' nel CSS (rimosso "position: sticky"
    // dall'intestazione delle tabelle, causa piu' probabile del glitch).
    // Qui forziamo solo un leggero ricalcolo del layout come rete di sicurezza,
    // senza nascondere/rimostrare nulla (per non rischiare effetti collaterali).
    void document.body.offsetHeight;
    
    // Ri-applichiamo anche i filtri della tabella dati attiva, usando i valori
    // GIA' presenti nei campi di ricerca/filtro (senza cancellarli)
    if (currentSection === 'consumabili') {
        const activeBtn = document.querySelector('#tabs-consumabili .tab-btn.active');
        const activeTab = activeBtn ? activeBtn.dataset.tab : null;
        if (activeTab === 'inventario') {
            applyFiltersAndSort();
        } else if (activeTab === 'movimenti') {
            applyMovementFilters();
        }
    } else if (currentSection === 'ricambi') {
        const activeBtn = document.querySelector('#tabs-ricambi .tab-btn.active');
        const activeTab = activeBtn ? activeBtn.dataset.tab : null;
        if (activeTab === 'ricambi-inventario') {
            applyRicambiFiltersAndSort();
        } else if (activeTab === 'ricambi-movimenti') {
            applyMovementRicambiFilters();
        }
    }
}

// ========================================
// PWA FEATURES
// ========================================
function isMobile() {
    return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
}

function isIOS() {
    return /iPhone|iPad|iPod/i.test(navigator.userAgent);
}

function isAndroid() {
    return /Android/i.test(navigator.userAgent);
}

function isStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches || 
           window.navigator.standalone || 
           document.referrer.includes('android-app://');
}

function initPWAFeatures() {
    const mobileWarning = document.getElementById('mobile-warning');
    const installContainer = document.getElementById('install-app-container');
    const showInstructionsBtn = document.getElementById('show-install-instructions');
    const installModal = document.getElementById('install-instructions-modal');
    const closeModalBtn = document.getElementById('close-install-modal');
    
    if (isMobile() && !isStandalone()) {
        mobileWarning.classList.remove('hidden');
        installContainer.classList.remove('hidden');
    }
    
    showInstructionsBtn.addEventListener('click', () => {
        showInstallInstructions();
    });
    
    closeModalBtn.addEventListener('click', () => {
        installModal.classList.add('hidden');
    });
    
    installModal.addEventListener('click', (e) => {
        if (e.target === installModal) {
            installModal.classList.add('hidden');
        }
    });
}

function showInstallInstructions() {
    const modal = document.getElementById('install-instructions-modal');
    const iosInstructions = document.getElementById('ios-instructions');
    const androidInstructions = document.getElementById('android-instructions');
    const desktopMessage = document.getElementById('desktop-message');
    
    iosInstructions.classList.add('hidden');
    androidInstructions.classList.add('hidden');
    desktopMessage.classList.add('hidden');
    
    if (isIOS()) {
        iosInstructions.classList.remove('hidden');
    } else if (isAndroid()) {
        androidInstructions.classList.remove('hidden');
    } else {
        desktopMessage.classList.remove('hidden');
    }
    
    modal.classList.remove('hidden');
}

// ========================================
// AGGIORNAMENTO AUTOMATICO (v7.1.0)
// ----------------------------------------
// Dopo un ./push-all.sh Vercel pubblica la versione nuova, ma una pagina gia' aperta
// (soprattutto l'app sul telefono) continua a usare quella vecchia finche' non si ricarica.
// Ogni 2 minuti, e ogni volta che si torna sull'app, leggo la versione pubblicata
// (il badge "vX.Y.Z" di index.html) e la confronto con CURRENT_VERSION:
//   - app in secondo piano, o appena riaperta, e nessuna finestra aperta: ricarica da sola
//     (sezione e scheda vengono ripristinate, come con un refresh)
//   - mentre si lavora (finestra aperta, campo in scrittura): barra in alto "Aggiorna"
// ========================================
const AGG_OGNI_MS = 2 * 60 * 1000;   // ogni 2 minuti (6/11/2026: 5 minuti erano troppi)
// dic 2026: la ricarica automatica al ritorno sull'app solo se l'app e' rimasta in secondo piano almeno
// AGG_ASSENZA_MS (es. telefono bloccato). Prima ricaricava anche tornando da un PDF aperto in un'altra scheda
// o dopo un menu a tendina (evento "focus"): sembrava che i filtri facessero ricaricare la pagina.
const AGG_ASSENZA_MS = 10 * 60 * 1000;
let aggNascostaDal = 0;
let aggVersioneNuova = null;
let aggUltimoControllo = 0;

function aggConfrontaVersioni(a, b) {
    const pa = String(a || '').split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(b || '').split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
    }
    return 0;
}

// v8.4.1: la nuvoletta mostra "V 8.4.1". Nel file resta scritto "v8.4.1" perche' update-version.sh e il controllo
// degli aggiornamenti (anche quello delle versioni vecchie gia' aperte sui telefoni) cercano proprio quel testo.
(function versioneLeggibile() {
    const b = document.querySelector('.version-badge');
    const m = b ? b.textContent.match(/([0-9]+(?:\.[0-9]+)*)/) : null;
    if (m) b.textContent = 'V ' + m[1];
})();

async function aggLeggiVersionePubblicata() {
    const indirizzo = location.href.split('#')[0].split('?')[0];
    const risposta = await fetch(indirizzo + '?controllo-versione=' + Date.now(), { cache: 'no-store' });
    if (!risposta.ok) return null;
    const testo = await risposta.text();
    const m = testo.match(/class="version-badge">v([0-9.]+)</);
    return m ? m[1] : null;
}

// Si sta lavorando? (finestra aperta, campo in scrittura, scanner acceso): niente ricarica improvvisa
function aggStaLavorando() {
    const finestra = Array.from(document.querySelectorAll('.modal')).some(m =>
        !m.classList.contains('hidden') && m.id !== 'agg-barra' && m.offsetParent !== null);
    const el = document.activeElement;
    const scrive = el && (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' ||
        (el.tagName === 'INPUT' && !['button', 'checkbox', 'radio', 'submit'].includes(el.type)));
    let scanner = false;
    try { scanner = !!(html5QrCode && html5QrCode.isScanning); } catch (e) { scanner = false; }
    return finestra || scrive || scanner;
}

function aggRicarica() {
    try { sessionStorage.setItem('aggiornataDa', CURRENT_VERSION); } catch (e) { /* niente */ }
    location.reload();
}

function aggMostraBarra(versione) {
    let barra = document.getElementById('agg-barra');
    if (!barra) {
        barra = document.createElement('div');
        barra.id = 'agg-barra';
        barra.className = 'agg-barra';
        document.body.appendChild(barra);
    }
    barra.innerHTML = '<span>&#128260; &Egrave; disponibile la versione <strong>v' + versione + '</strong> dell\'app.</span>' +
        '<button type="button" class="agg-btn" onclick="aggRicarica()">Aggiorna ora</button>' +
        '<button type="button" class="agg-chiudi" onclick="document.getElementById(\'agg-barra\').classList.add(\'hidden\')" title="Dopo">&times;</button>';
    barra.classList.remove('hidden');
}

// appenaTornato = l'utente e' appena tornato sull'app (telefono sbloccato, scheda riaperta)
async function aggControlla(appenaTornato) {
    if (Date.now() - aggUltimoControllo < 20000 && !aggVersioneNuova) return;
    aggUltimoControllo = Date.now();
    let pubblicata = aggVersioneNuova;
    if (!pubblicata) {
        try {
            pubblicata = await aggLeggiVersionePubblicata();
        } catch (e) {
            // offline o rete lenta. v8.19.1: appena tornati sull'app (telefono sbloccato) la rete a volte non e' ancora pronta:
            // riprovo tra 5 secondi invece di aspettare il giro dei 2 minuti
            if (appenaTornato && !aggControlla.riprova) {
                aggControlla.riprova = true;
                setTimeout(() => { aggUltimoControllo = 0; aggControlla(true).finally(() => { aggControlla.riprova = false; }); }, 5000);
            }
            return;
        }
        if (!pubblicata || aggConfrontaVersioni(pubblicata, CURRENT_VERSION) <= 0) return;
        aggVersioneNuova = pubblicata;
    }
    const nascosta = document.visibilityState === 'hidden';
    // tornati dopo poco (PDF in un'altra scheda, menu a tendina...): niente ricarica, solo la barra "Aggiorna"
    if (appenaTornato && !(aggNascostaDal && Date.now() - aggNascostaDal >= AGG_ASSENZA_MS)) appenaTornato = false;
    // Gia' ricaricata una volta e ancora vecchia (file non ancora aggiornati sul server): solo la barra, niente giri a vuoto
    let giaProvato = false;
    try { giaProvato = sessionStorage.getItem('aggiornataDa') === CURRENT_VERSION; } catch (e) { giaProvato = false; }
    // in secondo piano si ricarica solo se ci resta da un po' (non per un PDF aperto in un'altra scheda)
    const nascostaDaTanto = nascosta && aggNascostaDal && Date.now() - aggNascostaDal >= AGG_ASSENZA_MS;
    if ((nascostaDaTanto || appenaTornato) && !giaProvato && !aggStaLavorando()) {
        aggRicarica();
        return;
    }
    aggMostraBarra(pubblicata);
}

function aggAvvia() {
    setInterval(() => aggControlla(false), AGG_OGNI_MS);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
            aggControlla(true).finally(() => { aggNascostaDal = 0; });
        } else {
            aggNascostaDal = Date.now();
            if (aggVersioneNuova) aggControlla(false);   // gia' trovata: ricarico in secondo piano
        }
    });
    // dic 2026: il "focus" (anche dopo un menu a tendina) controlla soltanto, non ricarica
    window.addEventListener('focus', () => aggControlla(false));
    // v8.19.1: iPhone / iPad (app sulla Home) a volte riprendono la pagina "congelata" senza visibilitychange
    window.addEventListener('pageshow', (e) => { if (e.persisted) aggControlla(true); });
    setTimeout(() => aggControlla(false), 15000);
    aggAvvisoAggiornata();
}

// v8.19.1: dopo l'aggiornamento automatico un avviso breve, cosi' si vede che e' successo
function aggAvvisoAggiornata() {
    let da = null;
    try { da = sessionStorage.getItem('aggiornataDa'); } catch (e) { da = null; }
    if (!da || da === CURRENT_VERSION) return;   // uguale = il server non era ancora aggiornato: resta per il controllo
    try { sessionStorage.removeItem('aggiornataDa'); } catch (e) { /* niente */ }
    const mostra = () => {
        const t = document.createElement('div');
        t.className = 'agg-fatto';
        t.innerHTML = '&#9989; App aggiornata alla <strong>V ' + CURRENT_VERSION + '</strong>';
        document.body.appendChild(t);
        setTimeout(() => t.classList.add('via'), 3500);
        setTimeout(() => t.remove(), 4200);
    };
    if (document.body) mostra(); else document.addEventListener('DOMContentLoaded', mostra);
}

window.aggRicarica = aggRicarica;
aggAvvia();
