// --- KONFIGURACJA FIREBASE --- 
const firebaseConfig = {
    apiKey: "AIzaSyBFSlW9_i877sdlTfGHV4XKGeYlbKPAoM0",
    authDomain: "kl-mobile-3536f.firebaseapp.com",
    projectId: "kl-mobile-3536f",
    storageBucket: "kl-mobile-3536f.firebasestorage.app",
    messagingSenderId: "420035668375",
    appId: "1:420035668375:web:712c93f1765729b39bbcd2"
};
 

if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();
const auth = firebase.auth();
// ⬇️⬇️⬇️ WKLEJ TEN KOD TUTAJ ⬇️⬇️⬇️

// --- OBSŁUGA OFFLINE (PWA) ---
db.enablePersistence()
    .catch((err) => {
        if (err.code == 'failed-precondition') {
            console.warn('Tryb offline ograniczony (wiele kart).');
        } else if (err.code == 'unimplemented') {
            console.warn('Przeglądarka nie obsługuje trybu offline.');
        }
    });

// ✅ INTELIGENTNA REJESTRACJA SERVICE WORKERA (Auto-Aktualizacja)
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').then(reg => {
            console.log('✅ Service Worker (Klient) OK');
            
            // Wymuś sprawdzenie aktualizacji przy każdym wejściu
            reg.update();

            // Nasłuchuj na instalację nowej wersji w tle
            reg.addEventListener('updatefound', () => {
                const newWorker = reg.installing;
                newWorker.addEventListener('statechange', () => {
                    // Jeśli nowa wersja się pobrała i jest gotowa
                    if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                        // Zapytaj użytkownika lub zrób to w tle
                        if (confirm("🚀 Dostępna jest nowa, ulepszona wersja aplikacji!\n\nKliknij OK, aby odświeżyć i wczytać nowości.")) {
                            // Ten kod wymusi przejęcie kontroli przez nowego Workera
                            newWorker.postMessage({ type: 'SKIP_WAITING' });
                        }
                    }
                });
            });
        }).catch(err => console.error('❌ Błąd SW:', err));
    });

    // Przeładuj stronę, gdy nowy Worker przejmie kontrolę (po kliknięciu OK wyżej)
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!refreshing) {
            window.location.reload();
            refreshing = true;
        }
    });
}
// ⬆️⬆️⬆️ KONIEC WKLEJANIA ⬆️⬆️⬆️
// --- STAN APLIKACJI (ZMIENNE GLOBALNE) ---
let activeSynchronizations = [];
let pendingSyncTaskToConfirm = null; // Do zapisu id zadania zgrupowanego

// Słownik programów synchronizacji (Zaktualizowany o Inseminację)
const SYNC_PROTOCOLS = {
    'g6g': {
        name: 'Synchronizacja G6G',
        steps: [
            { dayOffset: 0, time: '', product: 'Luteosyl', dose: '2 ml im./szt' },
            { dayOffset: 2, time: '(Rano)', product: 'Ovarelin', dose: '2 ml im./szt' },
            { dayOffset: 8, time: '(Rano)', product: 'Ovarelin', dose: '2 ml im./szt' },
            { dayOffset: 15, time: '(Rano)', product: 'Luteosyl', dose: '2 ml im./szt' },
            { dayOffset: 16, time: '(Rano)', product: 'Luteosyl', dose: '2 ml im./szt' },
            { dayOffset: 16, time: '(Wieczorem)', product: 'Ovarelin', dose: '2 ml im./szt' },
            { dayOffset: 17, time: '', product: 'Zacielenie', dose: 'Inseminacja' }
        ]
    },
    'ovsynch': {
        name: 'Synchronizacja Ovsynch (Krowy)',
        steps: [
            { dayOffset: 0, time: '', product: 'Ovarelin', dose: '2 ml im./szt' },
            { dayOffset: 6, time: '(Rano)', product: 'Luteosyl', dose: '2 ml im./szt' },
            { dayOffset: 7, time: '(Rano)', product: 'Luteosyl', dose: '2 ml im./szt' },
            { dayOffset: 8, time: '(Wieczorem)', product: 'Ovarelin', dose: '2 ml im./szt' },
            { dayOffset: 9, time: '', product: 'Zacielenie', dose: 'Inseminacja' }
        ]
    },
    'jalowki': {
        name: 'Synchronizacja (Jałówki)',
        steps: [
            { dayOffset: 0, time: '', product: 'Ovarelin', dose: '2 ml im./szt' },
            { dayOffset: 4, time: '(Rano)', product: 'Luteosyl', dose: '2 ml im./szt' },
            { dayOffset: 5, time: '(Rano)', product: 'Luteosyl', dose: '2 ml im./szt' },
            { dayOffset: 7, time: '(Wieczorem)', product: 'Ovarelin', dose: '2 ml im./szt' },
            { dayOffset: 8, time: '', product: 'Zacielenie', dose: 'Inseminacja' }
        ]
    }
};
let currentUser = null;
let myHerd = [];
let completedTasks = [];
let myTreatments = [];
let currentTaskFilter = 'todo'; 
let currentTypeFilter = 'all';
let currentAnimalTypeFilter = 'all';
let currentCalDate = new Date(); 
let currentEditingAnimalId = null;
let activeHerdFilters = [];
let selectedTaskIds = []; // Przechowuje zaznaczone zadania
window.showAllTasks = false;
// Ustawienia Domyślne
const DEFAULT_SETTINGS = {
    usg: { enabled: true, start: 45, end: 180, base: 'insem', label: 'Badanie USG' },
    heat: { enabled: true, start: 18, end: 24, base: 'insem', label: 'Powtórka Rui' },
    dry: { enabled: true, start: 40, end: 60, base: 'calving_minus', label: 'Zasuszenie' },
    sync: { enabled: true, start: 60, end: 70, base: 'calving', label: 'Synchronizacja' },
    rovac: { enabled: true, start: 21, end: 28, base: 'calving_minus', label: 'Rovac' },
    kexxtone: { enabled: true, start: 7, end: 14, base: 'calving_minus', label: 'Kexxtone' },
gestation: 280, 
    heiferReadyAge: 13,
    customRules: [],
    customSyncProtocols: [] // ✅ NOWOŚĆ
};

// Funkcja pomocnicza łącząca wbudowane metody z własnymi
function getMergedProtocols() {
    const merged = JSON.parse(JSON.stringify(SYNC_PROTOCOLS)); // Głęboka kopia
    if (userSettings && userSettings.customSyncProtocols) {
        userSettings.customSyncProtocols.forEach((p, idx) => {
            merged['custom_' + idx] = p;
        });
    }
    return merged;
}

let userSettings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));

// --- AUTH & SYMULACJA (Zaktualizowane, Wersja Bezpieczna) ---
auth.onAuthStateChanged(async (user) => {
    if (user) {
        try {
            // 1. Sprawdź, kim jest zalogowany użytkownik
            let myProfileSnap = await db.collection('konfiguracja').where('uid', '==', user.uid).limit(1).get();
            
            // 🛟 KOŁO RATUNKOWE: Jeśli cache zwrócił pusto przez błąd po przelogowaniu, wymuś pobranie z serwera
            if (myProfileSnap.empty && navigator.onLine) {
                try {
                    myProfileSnap = await db.collection('konfiguracja').where('uid', '==', user.uid).limit(1).get({ source: 'server' });
                } catch(e) { console.error("Błąd zaciągania z serwera:", e); }
            }

            // 🛑 ZABEZPIECZENIE PRZED BIAŁYM EKRANEM (PĘTLĄ)
            if (myProfileSnap.empty) {
                console.error("Brak profilu w bazie konfiguracja!");
                document.body.innerHTML = `
                    <div style="display:flex; flex-direction:column; justify-content:center; align-items:center; height:100vh; background:#f4f7f6; font-family:sans-serif; text-align:center; padding:20px;">
                        <h2 style="color: #e74c3c; margin-bottom: 5px;">Błąd synchronizacji</h2>
                        <p style="color: #555; margin-bottom: 20px;">Aplikacja nie mogła odczytać Twojego profilu z pamięci telefonu.</p>
                        <button onclick="window.location.reload()" style="padding: 14px 24px; background: #27ae60; color: white; border: none; border-radius: 8px; font-size:16px; margin-bottom: 10px; cursor: pointer; font-weight: bold; width: 100%; max-width: 300px; box-shadow: 0 4px 10px rgba(39,174,96,0.3);">🔄 Odśwież stronę</button>
                        <button onclick="firebase.auth().signOut().then(() => window.location.href='index.html')" style="padding: 14px 24px; background: #34495e; color: white; border: none; border-radius: 8px; font-size:16px; cursor: pointer; font-weight: bold; width: 100%; max-width: 300px;">Wyloguj i spróbuj ponownie</button>
                    </div>
                `;
                return;
            }

           const myProfile = myProfileSnap.docs[0].data();
            const myRole = myProfile.Rola;
            window.viewerRole = myRole;

            // 2. Sprawdź, czy w URL jest prośba o symulację
            const urlParams = new URLSearchParams(window.location.search);
            const simulatedUid = urlParams.get('simulatedUid');

            // ✅ SCENARIUSZ A: Admin / Właściciel / Pracownik przegląda Klienta
            if (simulatedUid && (myRole === 'administrator' || myRole === 'właściciel' || myRole === 'pracownik')) {
                console.log("Tryb Symulacji: Personel przegląda konto klienta:", simulatedUid);
                const clientSnap = await db.collection('konfiguracja').where('uid', '==', simulatedUid).limit(1).get();
                if (!clientSnap.empty) {
                    currentUser = { id: clientSnap.docs[0].id, ...clientSnap.docs[0].data(), uid: simulatedUid };
                    showSimulationBanner(myProfile.Imie, currentUser.Imie + ' ' + currentUser.Nazwisko);
                    initApp(); 
                    return;
                } else {
                    alert("Nie znaleziono danych tego klienta.");
                }
            }

           // ✅ SCENARIUSZ B: Zwykłe logowanie (Prawdziwy Klient)
            if (myRole === 'klient') {
                if (!myProfile.Email && user.email) {
                    db.collection('konfiguracja').doc(myProfileSnap.docs[0].id).update({
                        Email: user.email,
                        email: user.email
                    }).catch(() => {});
                }
                currentUser = { id: myProfileSnap.docs[0].id, ...myProfile, uid: user.uid };
                initApp();
            } else {
                // Jeśli personel wszedł tu bez parametru, odeślij na główny ekran (To jest jednorazowe, bezpieczne przekierowanie)
                window.location.href = 'index.html';
            }

        } catch (error) {
            console.error("Błąd autoryzacji:", error);
            document.body.innerHTML = `
                <div style="display:flex; flex-direction:column; justify-content:center; align-items:center; height:100vh; background:#f4f7f6; font-family:sans-serif; text-align:center; padding:20px;">
                    <h2 style="color: #e74c3c; margin-bottom: 5px;">Błąd krytyczny</h2>
                    <p style="color: #555; margin-bottom: 20px;">${error.message}</p>
                    <button onclick="window.location.reload()" style="padding: 14px 24px; background: #27ae60; color: white; border: none; border-radius: 8px; font-size:16px; margin-bottom: 10px; cursor: pointer; font-weight: bold; width: 100%; max-width: 300px;">🔄 Odśwież stronę</button>
                    <button onclick="firebase.auth().signOut().then(() => window.location.href='index.html')" style="padding: 14px 24px; background: #34495e; color: white; border: none; border-radius: 8px; font-size:16px; cursor: pointer; font-weight: bold; width: 100%; max-width: 300px;">Wyloguj</button>
                </div>
            `;
        }
    } else {
        // Niezalogowany
        window.location.href = 'index.html';
    }
});

// Pomocnicza funkcja: Pasek informacyjny o trybie podglądu
function showSimulationBanner(adminName, clientName) {
    const banner = document.createElement('div');
    banner.style.cssText = `
        position: fixed; top: 0; left: 0; width: 100%; 
        background: #8e44ad; color: white; text-align: center; 
        padding: 5px; font-size: 12px; z-index: 10000; font-weight: bold; box-shadow: 0 2px 5px rgba(0,0,0,0.2);
    `;
    banner.innerHTML = `👁️ TRYB PODGLĄDU: Jesteś zalogowany jako ${adminName}, oglądasz panel klienta: ${clientName}`;
    document.body.prepend(banner);
    // Przesuń nieco body, żeby pasek nie zasłaniał treści
    document.body.style.marginTop = "30px"; 
}

function initApp() {
    const dateEl = document.getElementById('welcomeDate');
    if(dateEl) dateEl.textContent = new Date().toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });
    if(typeof renderLicenseBanner === 'function') renderLicenseBanner();
    // Uruchom ładowanie opcji lecznic (dla niebieskiego boxa w Kartach Leczenia)
    loadClinicsForOptions();
    
    const treatmentsList = document.getElementById('treatmentsList');

    if (!currentUser['ID lecznicy']) {
        // --- KLIENT NIEPOWIĄZANY ---
        // Zamiast niszczyć całą sekcję z polami wyboru, wstawiamy błąd tylko w miejscu listy kart!
        if (treatmentsList) {
            treatmentsList.innerHTML = `
                <div style="padding:40px 20px; text-align:center; color:#777;">
                    <i class="bi bi-exclamation-triangle" style="font-size:50px; color:#f39c12;"></i>
                    <h3 style="color:#333;">Konto nieaktywne</h3>
                    <p>Aby pobierać karty leczenia, najpierw wybierz swoją lecznicę w niebieskim polu na górze i kliknij "Zapisz".</p>
                </div>
            `;
        }
    } else {
        // --- STANDARDOWY KLIENT ---
        if(currentUser.numer_gospodarstwa) {
             const farmInput = document.getElementById('cfgFarmNumber');
             if(farmInput) farmInput.value = currentUser.numer_gospodarstwa;
        }
    }

    // Domyślne daty dla filtra leczenia (ostatnie 30 dni)
    const today = new Date();
    const lastMonth = new Date();
    lastMonth.setDate(today.getDate() - 30);
    
    const dateFromEl = document.getElementById('treatmentsDateFrom');
    const dateToEl = document.getElementById('treatmentsDateTo');
    
    if(dateFromEl) dateFromEl.valueAsDate = lastMonth;
    if(dateToEl) dateToEl.valueAsDate = today;

    loadSettings().then(() => {
        loadHerd(); 
        loadCompletedTasks();
        loadSynchronizations();
        renderConfig();
    });
    
    setupNavigation();
    setupModals();
    renderCalendar(new Date());
    
    const insemDateEl = document.getElementById('insemDate');
    if(insemDateEl) insemDateEl.valueAsDate = new Date();
}
// ✅ WKLEJ TĘ FUNKCJĘ POD initApp()
function loadSynchronizations() {
    db.collection('synchronizacje').where('ownerUid', '==', currentUser.uid)
      .onSnapshot(snap => {
          activeSynchronizations = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
          
          const today = new Date();
          today.setHours(0,0,0,0);
          const allProtocols = getMergedProtocols(); 
          
          activeSynchronizations.forEach(sync => {
              const protocol = allProtocols[sync.method];
              if (protocol && protocol.steps && protocol.steps.length > 0) {
                  const maxDay = Math.max(...protocol.steps.map(s => s.dayOffset));
                  
                  // ✅ To samo zerowanie daty dla silnika kasującego z bazy
                  const startDateObj = new Date(sync.startDate);
                  startDateObj.setHours(0,0,0,0);
                  
                  const lastDate = addDays(startDateObj, maxDay);
                  lastDate.setHours(0,0,0,0);
                  
                  // Obliczamy różnicę dni
                  const diff = Math.floor((today - lastDate) / (1000 * 60 * 60 * 24));
                  
                  // Jeśli od końca programu minęło WIĘCEJ niż 3 dni, skasuj go bezpowrotnie z bazy
                  if (diff > 3) {
                      db.collection('synchronizacje').doc(sync.id).delete();
                  }
              }
          });
          generateAndRenderTasks(); 
      });
}
// --- FUNKCJE POMOCNICZE (GLOBALNE) ---
function getCowLactationNumber(animal) {
    if (!animal || animal.type === 'byk') return 0;
    if (animal.lactationNumber !== undefined && animal.lactationNumber !== null && animal.lactationNumber !== '') {
        const parsed = parseInt(animal.lactationNumber, 10);
        if (!isNaN(parsed) && parsed >= 0) return parsed;
    }
    const calvingDatesSet = new Set();
    (animal.historyCalving || []).forEach(c => {
        if (c && c.date) calvingDatesSet.add(c.date);
    });
    if (animal.lastCalving) calvingDatesSet.add(animal.lastCalving);
    return calvingDatesSet.size;
}
function toggleEditFields() {
    const type = document.getElementById('editType').value;
    const isBull = (type === 'byk');
    
    const editSpecEl = document.getElementById('editSpec');
    if (editSpecEl) {
        editSpecEl.value = isBull ? 'opas' : 'mleko';
    }
    
  // Pola do ukrycia dla byka
    const fieldsToHide = [
        'editLactationNumber', 'editLastCalving', 'editLastInsem', 'editSemen', 
        'editPregStatus', 'editIsDriedOff'
    ];
    
    fieldsToHide.forEach(id => {
        const el = document.getElementById(id);
        if(el) {
            el.closest('.form-row').style.display = isBull ? 'none' : 'flex';
        }
    });
}
function addDays(date, days) { 
    const r = new Date(date); 
    r.setDate(r.getDate() + days); 
    return r; 
}

function setDateInput(id, deltaDays) {
    const el = document.getElementById(id);
    if(el) {
        const d = new Date();
        d.setDate(d.getDate() + deltaDays);
        el.valueAsDate = d;
    }
}

// --- ŁADOWANIE DANYCH ---

async function loadSettings() {
    try {
        if(!currentUser || !currentUser.id) return;
        const doc = await db.collection('konfiguracja').doc(currentUser.id).collection('settings').doc('tasks').get();
        if (doc.exists) {
            const saved = doc.data();
            userSettings = { ...DEFAULT_SETTINGS, ...saved };
        }
    } catch (e) { console.error("Błąd ustawień (load):", e); }
}

function loadHerd() {
    db.collection('animals').where('ownerUid', '==', currentUser.uid)
      .onSnapshot(snapshot => {
          myHerd = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
          renderHerdList('all'); 
          populateLists(); 
          generateAndRenderTasks(); 
          renderStatistics();
          renderCalendar(currentCalDate);

          // ✅ Jeśli okno Menedżera Synchronizacji jest otwarte, odśwież je natychmiast po dociągnięciu danych z chmury
          const syncModal = document.getElementById('syncManagerModal');
          if (syncModal && syncModal.style.display === 'flex') {
              if (typeof buildSyncAnimalLists === 'function') buildSyncAnimalLists();
          }

          // ✅ Automatyczne otwarcie karty krowy z parametru URL (gdy weterynarz klika "🐄 Karta" w świadectwie)
          const urlParams = new URLSearchParams(window.location.search);
          const openAnimalId = urlParams.get('openAnimalId');
          if (openAnimalId && !window._openedInitialAnimalCard) {
              window._openedInitialAnimalCard = true;
              setTimeout(() => {
                  if (typeof openAnimalCard === 'function') openAnimalCard(openAnimalId);
              }, 200);
          }
      }, error => console.error("Błąd stada:", error));
}
function loadCompletedTasks() {
    const dateLimit = new Date();
    dateLimit.setDate(dateLimit.getDate() - 60); 
    
    db.collection('task_logs')
      .where('ownerUid', '==', currentUser.uid)
      .where('completedAt', '>=', dateLimit)
      .onSnapshot(snap => {
          completedTasks = [];
          snap.forEach(doc => {
              const data = doc.data();
              if(data.completedAt) {
                  completedTasks.push({ logId: doc.id, ...data });
              }
          });
          generateAndRenderTasks();
      }, error => console.error("Błąd logów:", error));
}

// --- KARTY LECZENIA ---

function saveFarmNumber() {
    const farmNumInput = document.getElementById('cfgFarmNumber');
    const farmNum = farmNumInput.value.trim();

    if(!farmNum) {
        alert("Wpisz numer gospodarstwa.");
        return;
    }

    db.collection('konfiguracja').doc(currentUser.id).update({ 
        numer_gospodarstwa: farmNum 
    }).then(() => {
        currentUser.numer_gospodarstwa = farmNum;
        alert("Numer gospodarstwa zapisany! Przejdź do zakładki Karty Leczenia i pobierz dane.");
        switchSection('section-treatments'); 
    }).catch(err => {
        alert("Błąd zapisu numeru: " + err.message);
    });
}

function loadTreatments() {
    const container = document.getElementById('treatmentsList');
    const farmNum = currentUser.numer_gospodarstwa;
    
    const dateFrom = document.getElementById('treatmentsDateFrom').value;
    const dateTo = document.getElementById('treatmentsDateTo').value;

    if(!farmNum) {
        if(container) container.innerHTML = '<div style="text-align:center; padding:20px; color:#999;">Wpisz i ZAPISZ numer gospodarstwa w Opcjach.</div>';
        return;
    }

    if(!dateFrom || !dateTo) {
        alert("Wybierz zakres dat.");
        return;
    }

    const farmNumbers = farmNum.split(',').map(s => s.trim()).filter(s => s.length > 0);
    if(farmNumbers.length === 0) return;

    if(container) container.innerHTML = '<div style="text-align:center; padding:20px; color:#555;">Pobieranie kart...</div>';

    // Zapytanie z filtrowaniem po dacie
    db.collection('archiwumKarty')
      .where('header.nrStada', 'in', farmNumbers)
      .where('header.dataWykonania', '>=', dateFrom)
      .where('header.dataWykonania', '<=', dateTo)
      .get()
      .then(snap => {
          myTreatments = [];
          snap.forEach(doc => {
              const data = doc.data();
              // ✅ Pobieramy TYLKO karty powiązane z aktualną lecznicą użytkownika
              if (data.id_lecznicy === currentUser['ID lecznicy']) {
                  myTreatments.push({ id: doc.id, ...data });
              }
          });
          
          myTreatments.sort((a,b) => {
              const dA = a.header?.dataWykonania ? new Date(a.header.dataWykonania) : new Date(0);
              const dB = b.header?.dataWykonania ? new Date(b.header.dataWykonania) : new Date(0);
              return dB - dA;
          });

          renderTreatments();
      })
      .catch(error => {
          console.error("Błąd pobierania kart:", error);
          let msg = error.message;
          if(error.code === 'failed-precondition') {
              msg = "Wymagany nowy indeks w bazie danych. Kliknij link w konsoli (F12).";
          }
          if(container) container.innerHTML = `<div style="text-align:center; color:red; padding:20px;">Błąd: ${msg}</div>`;
      });
}

function renderTreatments() {
    const container = document.getElementById('treatmentsList');
    if(!container) return;
    container.innerHTML = '';

    if(myTreatments.length === 0) {
        container.innerHTML = `
            <div style="text-align:center; padding:20px; color:#999;">
                Brak kart leczenia w wybranym okresie.<br>
                <small>Nr gosp: ${currentUser.numer_gospodarstwa}</small>
            </div>`;
        return;
    }

    myTreatments.forEach(card => {
        const h = card.header || {};
        const div = document.createElement('div');
        div.className = 'card';
        div.style.padding = '15px';
        div.style.borderLeft = '5px solid #2980b9'; 

        // Czysta lista - bez leków
        div.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:5px;">
                <span style="font-weight:bold; font-size:16px; color:#333;">📅 ${h.dataWykonania || 'Brak daty'}</span>
                <span style="font-size:14px; color:#2980b9; font-weight:bold;">${h.nrDokumentu}</span>
            </div>
            <div style="font-size:14px; margin-bottom:15px; color:#555;">
                Lecznica: <strong>${h.nazwaLecznicy || 'Nieznana'}</strong>
            </div>
            
            <button class="btn primary small" style="width:100%; background-color: #34495e;" onclick="openClientPrintWindow('${card.id}')">
                📄 Zobacz szczegóły (A4)
            </button>
        `;
        container.appendChild(div);
    });
}

// --- GENEROWANIE OKNA A4 (PODGLĄD 1:1) ---

function openClientPrintWindow(cardId) {
    const card = myTreatments.find(c => c.id === cardId);
    if (!card) return;

    const header = card.header || {};
    header.podpisPosiadaczaImg = card.podpisPosiadacza || '';

    let rowsHTML = '';
    const savedRows = card.table || [];
    const findRowData = (logicalIndex) => savedRows.find(r => r.logicalIndex === logicalIndex);

    const cleanContent = (content) => {
        if (!content) return '';
        let text = content;
        if (content.includes('<')) {
            const tempDiv = document.createElement('div');
            tempDiv.innerHTML = content;
            const input = tempDiv.querySelector('input, textarea');
            text = input ? (input.value + ' ' + (tempDiv.textContent || '')) : tempDiv.textContent;
        }
        return text.replace('📅', '').trim();
    };

    for (let i = 1; i <= 13; i++) {
        let logicalIndex = -1;
        let displayLp = '';

        if (i < 10) {
            logicalIndex = i - 1; 
            displayLp = `${i}.`;
        } else if (i === 10) {
            rowsHTML += `<tr><td colspan="8" style="text-align: left; font-weight: bold; padding: 2px 4px; background-color: #f9f9f9; font-size: 10pt;">Potwierdzenie nabycia produktu leczniczego weterynaryjnego/paszy leczniczej</td></tr>`;
            continue; 
        } else {
            logicalIndex = i - 2; 
            displayLp = `${i - 10}.`; 
        }

        const rowData = findRowData(logicalIndex);

        const opis = rowData ? cleanContent(rowData.opis) : '';
        const liczba = rowData ? cleanContent(rowData.liczba) : '';
        const rozpoznanie = rowData ? cleanContent(rowData.rozpoznanie) : '';
        const lek = rowData ? cleanContent(rowData.lek) : '';
        const seria = rowData ? cleanContent(rowData.seria) : '';
        const ilosc = rowData ? cleanContent(rowData.iloscDawka) : '';
        const karencja = rowData ? cleanContent(rowData.karencja) : '';

        rowsHTML += `
            <tr>
                <td style="text-align: center;">${displayLp}</td>
                <td>${opis}</td>
                <td style="text-align: center;">${liczba}</td>
                <td style="text-align: center;">${rozpoznanie}</td>
                <td>${lek}</td>
                <td style="text-align: center;">${seria}</td>
                <td>${ilosc}</td>
                <td>${karencja}</td>
            </tr>
        `;
    }

    const printWindow = window.open('', '_blank', 'width=1150,height=800,scrollbars=yes,resizable=yes');
    if (!printWindow) { alert('Zablokowano okno.'); return; }

    printWindow.document.write(generateA4HTML(header, rowsHTML));
    printWindow.document.close();
    printWindow.focus();
}

function generateA4HTML(header, rowsHTML) {
    return `
        <!DOCTYPE html>
        <html lang="pl">
        <head>
            <meta charset="utf-8">
            <title>Karta Leczenia</title>
            <link href="https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700&display=swap" rel="stylesheet">
            <style>
                body { font-family: 'Nunito', sans-serif; background-color: #525659; margin: 0; padding: 0; display: block; }
                .print-controls { position: sticky; top: 0; left: 0; z-index: 1000; background: #333; padding: 10px; text-align: center; }
                .btn { padding: 8px 20px; cursor: pointer; border-radius: 4px; border:none; font-weight:bold; font-size: 16px; margin: 0 5px; color: white; }
                .btn-print { background: #4CAF50; }
                .btn-close { background: #f44336; }

                .page-sheet {
                    background: white;
                    width: 297mm; min-height: 210mm;
                    margin: 20px auto; padding: 10mm;
                    box-sizing: border-box; box-shadow: 0 0 15px rgba(0,0,0,0.2);
                }

                h2 { text-align: center; font-size: 12pt; margin: 0 0 5px 0; font-weight: 700; text-transform: uppercase; }
                
                .top-section { display: grid; grid-template-columns: 1fr 1fr 1fr; font-size: 9pt; margin-bottom: 5px; gap: 3px; }
                .top-section div { padding: 3px 4px; border: 1px solid #000; }
                .bold { font-weight: 700; }

                table { border-collapse: collapse; width: 100%; font-size: 9pt; margin-bottom: 3px; }
                th, td { border: 1px solid #000; padding: 2px 3px; text-align: left; vertical-align: middle; }
                th { background-color: #EBF5E6; text-align: center; font-weight: bold; font-size: 8pt; }
                .center-text { text-align: center; }
                
                p { font-size: 9pt; margin: 2px 0; }
                
                .signatures { display: flex; justify-content: space-between; margin-top: 10px; }
                .sig-box { display: flex; flex-direction: column; align-items: center; width: 40%; }
                .sig-label { font-weight: bold; margin-bottom: 0; font-size: 9pt; border-top: 1px dashed #000; padding-top: 5px; width: 100%; text-align: center; }
                .sig-img { display: block; height: 35px; width: 100%; object-fit: contain; margin-top: 1px; }
                .sig-name { margin-top: 0; font-size: 8pt; text-align: center; }

                @media print {
                    body { background-color: white; margin: 0; padding: 0; }
                    .print-controls { display: none; }
                    .page-sheet { margin: 0; padding: 0; box-shadow: none; width: 100%; transform: scale(0.85); transform-origin: top left; }
                    @page { size: A4 landscape; margin: 0.5cm; }
                }
            </style>
        </head>
        <body>
            <div class="print-controls">
                <button class="btn btn-print" onclick="window.print()">🖨️ Drukuj / PDF</button>
                <button class="btn btn-close" onclick="window.close()">❌ Zamknij</button>
            </div>
            
            <div class="page-sheet">
                <h2>KARTA LECZENIA ZWIERZĄT / EWIDENCJA LECZENIA</h2>
                
                <div class="top-section">
                    <div>
                        Nazwa i adres zakładu leczniczego:<br>
                        <span class="bold" style="font-size: 10pt;">${header.nazwaLecznicy}</span><br>
                        Data wykonania: <span class="bold">${header.dataWykonania}</span><br>
                        Nr stada: <span class="bold">${header.nrStada}</span>
                    </div>
                    <div>
                        Posiadacz zwierzęcia:<br>
                        <span class="bold" style="font-size: 10pt;">${header.klient}</span><br>
                        <span class="bold" style="font-size: 10pt;">${header.adresKlienta}</span>
                    </div>
                    <div>
                        Data zgłoszenia: <span class="bold">${header.dataZgloszenia}</span><br>
                        Nr dokumentu: <span class="bold" style="font-size: 10pt;">${header.nrDokumentu}</span>
                    </div>
                </div>

                <table>
                    <colgroup>
                        <col style="width: 30px;">
                        <col style="width: 20%;">
                        <col style="width: 50px;">
                        <col style="width: 15%;">
                        <col style="width: 18%;">
                        <col style="width: 8%;">
                        <col style="width: 12%;">
                        <col>
                    </colgroup>
                    <thead>
                        <tr>
                            <th rowspan="2">Lp.</th>
                            <th rowspan="2" class="center-text">Opis zwierzęcia</th>
                            <th rowspan="2" class="center-text">Liczba</th>
                            <th rowspan="2" class="center-text">Rozpoznanie</th>
                            <th colspan="3">Zastosowane produkty</th>
                            <th rowspan="2">Karencja / Uwagi</th>
                        </tr>
                        <tr>
                            <th>Nazwa</th>
                            <th>Seria</th>
                            <th>Ilość/Dawkowanie</th>
                        </tr>
                    </thead>
                    <tbody>${rowsHTML}</tbody>
                </table>

                <p><b>Oświadczam, że nabyte produkty lecznicze weterynaryjne zostaną zastosowane zgodnie z zaleceniami.</b></p>

                <div class="signatures">
                    <div class="sig-box">
                        <span class="sig-label">Lekarz weterynarii</span>
                        ${header.podpisLekarzaImg ? `<img src="${header.podpisLekarzaImg}" class="sig-img">` : '<div style="height:35px;"></div>'}
                        <span class="sig-name">${header.podpisLekarzaLinia}</span>
                    </div>
                    <div class="sig-box">
                        <span class="sig-label">Podpis posiadacza zwierzęcia</span>
                        ${header.podpisPosiadaczaImg ? `<img src="${header.podpisPosiadaczaImg}" class="sig-img">` : '<div style="height:35px;"></div>'}
                    </div>
                </div>
            </div>
        </body>
        </html>
    `;
}

// --- POMOCNICZA FUNKCJA KOLORÓW KOLCZYKÓW I IKON OPASA ---
function getTagColor(animalOrType) {
    if (typeof animalOrType === 'object' && animalOrType !== null) {
        if (animalOrType.spec === 'opas') return '#8e44ad'; // Fioletowy dla opasów
        if (animalOrType.type === 'jalowka') return '#27ae60';
        if (animalOrType.type === 'byk') return '#c0392b';
        return '#2e7d32';
    }
    if (animalOrType === 'jalowka') return '#27ae60';
    if (animalOrType === 'byk') return '#c0392b';
    return '#2e7d32';
}

function getTagIcon(animal) {
    if (animal && animal.forSale) {
        return ' 🚚';
    }
    if (animal && (animal.spec === 'opas' || animal.type === 'byk')) {
        return ' 🥩';
    }
    return '';
}

// ✅ ETAP 4: Czerwona Tarcza Karencji
function getActiveWithdrawalBadge(animal) {
    if (!animal || !animal.withdrawalUntil) return '';
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const todayISO = `${yyyy}-${mm}-${dd}`;
    if (todayISO <= animal.withdrawalUntil) {
        return `<span style="display:inline-block; background:#c0392b; color:#fff; padding:4px 10px; border-radius:8px; font-size:11.5px; font-weight:800; letter-spacing:0.3px;">🛑 KARENCJA DO ${animal.withdrawalUntil}</span>`;
    }
    return '';
}


// --- NOWA LOGIKA STATUSÓW ---
function getDetailedStatus(a) {
    if (a && a.forSale) {
        return { text: '🚚 Do sprzedaży / ubojni', color: '#d35400', category: 'sprzedaz' };
    }
    const today = new Date();
    today.setHours(0,0,0,0);
    const calvDate = a.lastCalving ? new Date(a.lastCalving) : null;
    const insDate = a.lastInsemination ? new Date(a.lastInsemination) : null;
    const diffCalv = calvDate ? Math.floor((today - calvDate) / (1000 * 60 * 60 * 24)) : null;

    if (a.isDriedOff) return { text: '❄️ Zasuszona', color: '#7f8c8d', category: 'zasuszone' };
    if (a.isPregnantConfirmed) return { text: '✅ Cielna', color: 'green', category: 'cielne' };

    if (insDate) {
        const diffInsem = Math.floor((today - insDate) / (1000 * 60 * 60 * 24));
        if (a.usgStatus === 'negative') return { text: '❌ Pusta (po USG)', color: '#c0392b', category: 'puste' };
        
        const usgStart = (userSettings && userSettings.usg) ? Math.min(userSettings.usg.start, userSettings.usg.end) : 40;
        if (diffInsem < usgStart) {
            const daysLeft = usgStart - diffInsem;
            return { text: `⏳ Do USG za ${daysLeft} dni`, color: '#9b59b6', category: 'inne' };
        }
        return { text: '❓ Do badania USG', color: '#f39c12', category: 'usg' };
    }

    if (calvDate) {
        if (diffCalv <= 60) return { text: '🍼 Wycielona < 60 dni', color: '#2980b9', category: 'puste' };
        if (diffCalv > 365) return { text: '⚠️ Niecielna > 1 rok', color: '#e74c3c', category: 'puste' };
    }

// 5. Jałówki i pozostałe puste (Z WYRÓŻNIENIEM GOTOWYCH WG USTAWIEŃ)
    if (a.type === 'jalowka' && !insDate) {
        const readyAge = (userSettings && userSettings.heiferReadyAge) ? parseInt(userSettings.heiferReadyAge, 10) : 13;
        if (a.dob) {
            const dobDate = new Date(a.dob);
            const ageMonths = (today - dobDate) / (1000 * 60 * 60 * 24 * 30.44);
            if (ageMonths >= readyAge) {
                return { text: `⚪ Jałówka >${readyAge}m (Gotowa)`, color: '#d35400', category: 'jalowki_niekryte' };
            }
        }
        // Zmieniono category z 'puste' na 'jalowki_niekryte'
        return { text: '⚪ Jałówka (niekryta)', color: '#7f8c8d', category: 'jalowki_niekryte' };
    }
    // To zwróci się już tylko dla Krów, które nie miały żadnych zabiegów
    return { text: '⚪ Pusta (Krowa)', color: '#7f8c8d', category: 'puste' };
}
function generateAndRenderTasks() {
    const today = new Date();
    today.setHours(0,0,0,0);
    let generatedTasks = [];

   myHerd.forEach(animal => {
        if (animal.forSale) return; // Sztuki do sprzedaży/ubojni nie generują żadnych zadań
        
       // =================================================================
        // 1. ŚCIEŻKA SZYBKA DLA BYKÓW (Poprawiona logika)
        // =================================================================
        if (animal.type === 'byk') {
            if (!animal.dob) return; 

            const dob = new Date(animal.dob);
            // 1 miesiąc = średnio 30.44 dnia
            const ageMonths = (today - dob) / (1000 * 60 * 60 * 24 * 30.44);

            // WIDOK 1: Od 20 do 24 miesiąca (Normalne przypomnienie)
            if (ageMonths >= 20 && ageMonths < 24) {
                const taskId20 = `${animal.id}_sell_20_24`;
                if (!completedTasks.some(t => t.taskId === taskId20)) {
                    generatedTasks.push({
                        id: taskId20, animalId: animal.id, tag: animal.tag, 
                        title: 'Sprzedaż byka (20-24 msc)',
                        dueDate: today, 
                        sortDate: today, priority: 'warning', type: 'sell_20_24',
                        isDone: false, logId: null, insemDate: null, calvDate: null, 
                        isReallyOverdue: false
                    });
                }
            }
            // WIDOK 2: Powyżej 24 miesiąca (PILNE)
            // Wyświetli się TYLKO jeśli byk nadal jest w stadzie (czyli nie został sprzedany wcześniej)
            else if (ageMonths >= 24) { 
                const taskId24 = `${animal.id}_sell_24_30`;
                // Generujemy to zadanie, nawet jeśli poprzednie (20-24) było wykonane, 
                // bo skoro byk tu dalej jest i ma >24msc, to znaczy że trzeba go sprzedać.
                if (!completedTasks.some(t => t.taskId === taskId24)) {
                    generatedTasks.push({
                        id: taskId24, animalId: animal.id, tag: animal.tag, 
                        title: 'PILNE: Sprzedaż byka (> 24 msc)',
                        dueDate: today,
                        sortDate: today, priority: 'urgent', type: 'sell_24_30',
                        isDone: false, logId: null, insemDate: null, calvDate: null, 
                        isReallyOverdue: false 
                    });
                }
            }
            
            return; // Kończymy dla byka
        }
        // =================================================================


        // 2. USTALANIE DATY WYCIELENIA (Logika dla Krów/Jałówek)
        const insDate = animal.lastInsemination ? new Date(animal.lastInsemination) : null;
        
        let calvingDate = insDate ? addDays(insDate, userSettings.gestation || 280) : null;

        const daysSinceInsem = insDate ? Math.floor((today - insDate) / (1000 * 60 * 60 * 24)) : 0;
        const daysToCalving = calvingDate ? Math.floor((calvingDate - today) / (1000 * 60 * 60 * 24)) : 999;

        // --- AUTOMATYKA STATUSÓW ---
        if (animal.usgStatus === 'pending' && daysSinceInsem > (userSettings.usg.end || 60)) {
            db.collection('animals').doc(animal.id).update({ isPregnantConfirmed: true, usgStatus: 'positive' });
        }
        
        const dryDeadline = Math.min(userSettings.dry.start, userSettings.dry.end);
        if (animal.isPregnantConfirmed && !animal.isDriedOff && daysToCalving < dryDeadline) {
            db.collection('animals').doc(animal.id).update({ isDriedOff: true });
        }

       if (animal.isPregnantConfirmed && calvingDate && daysToCalving < -7) {
            const taskId = `${animal.id}_calving_${calvingDate.toISOString().split('T')[0]}`;
            if (!completedTasks.some(t => t.taskId === taskId)) {
                // ✅ NAPRAWIONY BŁĄD: Dodano type: 'calving', dzięki czemu Firebase nie wyrzuca undefined
                confirmTaskCalving({ animalId: animal.id, taskId: taskId, type: 'calving' }, calvingDate, true);
            }
        }

       // --- GENEROWANIE ZADAŃ WIZUALNYCH (Dla krów) ---

      // Synchronizacja (korzysta z przedziału ustawionego w Menedżerze Zadań)
        if (userSettings.sync && userSettings.sync.enabled && animal.type === 'krowa' && animal.lastCalving) {
            const lastCalv = new Date(animal.lastCalving);
            const dim = Math.floor((today - lastCalv) / (1000 * 60 * 60 * 24));
            const hasActiveInsemination = animal.lastInsemination && animal.usgStatus !== 'negative';
            const isInActiveSync = activeSynchronizations.some(sync => sync.animalIds && sync.animalIds.includes(animal.id));

            const syncStart = Math.min(userSettings.sync.start, userSettings.sync.end);
            const syncEnd = Math.max(userSettings.sync.start, userSettings.sync.end);

            if (dim >= syncStart && dim <= syncEnd && !animal.isPregnantConfirmed && !hasActiveInsemination && !isInActiveSync) {
                 addTask(generatedTasks, animal, 'Wykonaj synchronizację', today, today, 'warning', 'sync_alert', null, lastCalv);
            }
        }
       // ✅ ZADANIA WŁASNE (Od daty urodzenia muszą działać dla każdego, nawet dla pustych/młodych)
        userSettings.customRules.forEach((rule, idx) => {
            if (rule.base === 'insem' && insDate) {
                checkRuleAndAddTask(generatedTasks, animal, rule, daysSinceInsem, insDate, `custom_${idx}`, calvingDate);
            } else if ((rule.base === 'calving' || rule.base === 'calving_minus') && calvingDate) {
                checkRuleAndAddTask(generatedTasks, animal, rule, daysToCalving, calvingDate, `custom_${idx}`, calvingDate, rule.base === 'calving_minus');
            } else if (rule.base === 'dob' && animal.dob) {
                const dobDate = new Date(animal.dob);
                const daysSinceDob = Math.floor((today - dobDate) / (1000 * 60 * 60 * 24));
                checkRuleAndAddTask(generatedTasks, animal, rule, daysSinceDob, dobDate, `custom_${idx}`, calvingDate, false);
            }
        });

        // FILTR PRZEJŚCIA (Odrzuca sztuki, które nie mają żadnych wpisów rozrodczych, by nie liczyć im USG)
        if (animal.usgStatus === 'negative' && !animal.isPregnantConfirmed) return;
        if (!calvingDate && !insDate) return;

        // USG i Ruja
        // USG i Ruja (Zabezpieczone, żeby zapisane zadania nie znikały po zmianie statusu)
        if (insDate) {
            const usgRule = userSettings.usg || { start: 40, end: 40 };
            const usgDateStr = addDays(insDate, Math.max(usgRule.start, usgRule.end)).toISOString().split('T')[0];
            const isUsgDone = completedTasks.some(t => t.taskId === `${animal.id}_usg_${usgDateStr}`);

            // Pokazujemy USG jeśli NIE jest cielna LUB jeśli zadanie zostało już wcześniej wykonane
            if (!animal.isPregnantConfirmed || isUsgDone) {
                checkRuleAndAddTask(generatedTasks, animal, userSettings.usg, daysSinceInsem, insDate, 'usg', calvingDate);
            }

            const heatRule = userSettings.heat || { start: 21, end: 21 };
            const heatDateStr = addDays(insDate, Math.max(heatRule.start, heatRule.end)).toISOString().split('T')[0];
            const isHeatDone = completedTasks.some(t => t.taskId === `${animal.id}_heat_${heatDateStr}`);

            if (!animal.isPregnantConfirmed || isHeatDone) {
                checkRuleAndAddTask(generatedTasks, animal, userSettings.heat, daysSinceInsem, insDate, 'heat', calvingDate);
            }
        }

        // Zasuszenie / Profilaktyka
        if (calvingDate) {
            if (animal.type === 'krowa') {
                checkRuleAndAddTask(generatedTasks, animal, userSettings.dry, daysToCalving, calvingDate, 'dry', calvingDate, true);
            }
            checkRuleAndAddTask(generatedTasks, animal, userSettings.rovac, daysToCalving, calvingDate, 'rovac', calvingDate, true);
            checkRuleAndAddTask(generatedTasks, animal, userSettings.kexxtone, daysToCalving, calvingDate, 'kexxtone', calvingDate, true);
        }
        // Wycielenie (Wizualne)
        if (calvingDate && daysToCalving <= 14 && daysToCalving >= -7) {
            const calvTaskId = `${animal.id}_calving_${calvingDate.toISOString().split('T')[0]}`;
            if (!completedTasks.some(t => t.taskId === calvTaskId)) {
                let priority = (daysToCalving <= 5 && daysToCalving >= -5) ? 'urgent' : 'warning';
                addTask(generatedTasks, animal, 'Spodziewane Wycielenie', calvingDate, calvingDate, priority, 'calving', insDate, calvingDate, (daysToCalving < 0));
            }
        }
    });
    // =================================================================
    // ✅ ZADANIA WŁASNE: KONKRETNA DATA (Generowane jako Grupowe)
    // =================================================================
    userSettings.customRules.forEach((rule, idx) => {
        if (rule.base === 'fixed' && rule.enabled) {
            const dTo = new Date(rule.dateTo);
            const taskId = `custom_fixed_${idx}_${rule.dateFrom}`;
            
            const doneLog = completedTasks.find(t => t.taskId === taskId);
            const isDone = !!doneLog;

            const diffMs = today - dTo;
            const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24)); 

            // Wyświetlamy jeśli jest niewykonane (do 14 dni po terminie), lub jeśli wykonane (do zakładki Wykonane)
            if (isDone || diffDays <= 14) {
                let priority = diffDays > 0 ? 'urgent' : 'warning';
                
                generatedTasks.push({
                    id: taskId,
                    isGroupTask: true, // Renderuje się jako piękny, jeden boks!
                    animalTags: rule.allHerd ? ['🐄 CAŁE STADO'] : rule.tags,
                    title: rule.label,
                    doseDetails: `Okres: Od ${rule.dateFrom} do ${rule.dateTo}`, // Wykorzystujemy pole na datę
                    dueDate: dTo,
                    sortDate: dTo,
                    priority: priority,
                    type: `custom_${idx}`,
                    isDone: isDone,
                    logId: isDone ? doneLog.logId : null,
                    insemDate: null, calvDate: null,
                    isReallyOverdue: diffDays > 0
                });
            }
        }
    });
// =================================================================
    // ✅ NOWOŚĆ: GENEROWANIE ZADAŃ Z SYNCHRONIZACJI (Grupowe)
    // =================================================================
    activeSynchronizations.forEach(sync => {
        const protocol = SYNC_PROTOCOLS[sync.method];
        if (!protocol) return;

        const startDate = new Date(sync.startDate);

        protocol.steps.forEach((step, stepIndex) => {
            const stepDate = addDays(startDate, step.dayOffset);
            // ID zadania: sync_IDdokumentu_krokNumer
            const taskId = `sync_${sync.id}_step_${stepIndex}`;
            
            // Sprawdź czy zrobione w logach
            const doneLog = completedTasks.find(t => t.taskId === taskId);
            const isDone = !!doneLog;

            const diffMs = today - stepDate;
            const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

            // Pokazujemy zadanie jeśli jest Niezrobione i nie minęło 14 dni, ALBO jeśli jest zrobione (żeby wpadło do zakładki Wykonane)
            if (isDone || diffDays <= 14) {
                let priority = diffDays > 0 ? 'urgent' : (diffDays === 0 ? 'warning' : 'info');
                
                generatedTasks.push({
                    id: taskId,
                    isGroupTask: true, // Flaga grupowa
                    syncDocId: sync.id,
                    animalTags: sync.animalTags, // Tablica kolczyków
                    title: `${protocol.name} - ${step.product} ${step.time}`,
                    doseDetails: step.dose,
                    dueDate: stepDate,
                    sortDate: stepDate,
                    priority: priority,
                    type: 'sync',
                    isDone: isDone,
                    logId: isDone ? doneLog.logId : null,
                    insemDate: null, calvDate: null,
                    isReallyOverdue: diffDays > 0
                });
            }
        });
    });
    window.myAllTasksGlobal = generatedTasks;
    renderTasks(generatedTasks);
}

function renderTasks(allTasks) {
    const container = document.getElementById('tasksContainer');
    if (!container) return;
    container.innerHTML = '';
    const today = new Date(); today.setHours(0,0,0,0);
    
    // ✅ AKTUALIZACJA ZNACZKA (BADGE) NA KAFELKU W MENU GŁÓWNYM
    let tasksToBadgeCount = 0;
    allTasks.forEach(t => {
        const diffMs = today - t.dueDate;
        const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
        // Liczymy niezrobione i nie usunięte w zapomnienie (>14 dni po terminie)
        if (!t.isDone && !(t.isReallyOverdue && diffDays > 14)) {
            tasksToBadgeCount++;
        }
    });

    const badge = document.getElementById('tileTaskBadge');
    if (badge) {
        if (tasksToBadgeCount > 0) {
            badge.style.display = 'flex';
            badge.textContent = tasksToBadgeCount;
        } else {
            badge.style.display = 'none';
        }
    }

    // Filtrowanie zadań
    let filtered = allTasks.filter(t => {
        const today = new Date();
        today.setHours(0,0,0,0);
        
        // Obliczamy ile dni minęło od terminu (dueDate)
        const diffMs = today - t.dueDate;
        const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

        // Automatyczne usuwanie starych zadań (powyżej 14 dni po terminie)
        if (!t.isDone && t.isReallyOverdue && diffDays > 14) return false;

        // --- FILTROWANIE ZAKŁADEK ---
        if (currentTaskFilter === 'done') return t.isDone;
        
        if (currentTaskFilter === 'todo') {
            return !t.isDone && !t.isReallyOverdue;
        }
        
        if (currentTaskFilter === 'overdue') {
            return !t.isDone && t.isReallyOverdue;
        }
        
     // 4. TEN MIESIĄC (Wersja Poprawiona - Sztywna)
        if (currentTaskFilter === 'month') {
            const currentMonth = today.getMonth();
            const currentYear = today.getFullYear();
            const taskMonth = t.dueDate.getMonth();
            const taskYear = t.dueDate.getFullYear();
            
            // Pokaż TYLKO jeśli termin (dueDate) wypada w bieżącym miesiącu kalendarzowym
            const isThisMonth = (taskMonth === currentMonth && taskYear === currentYear);
            return !t.isDone && isThisMonth;
        }

        return true;
    });

// Filtrowanie po rodzaju zwierzęcia (Krowy / Jałówki / Byki)
    if (currentAnimalTypeFilter !== 'all') {
        filtered = filtered.filter(t => matchesTaskAnimalType(t));
    }

    // Filtrowanie po typie (chipy na górze)
    if (currentTypeFilter !== 'all') {
        filtered = filtered.filter(t => t.type === currentTypeFilter);
    }

    filtered.sort((a, b) => a.dueDate - b.dueDate);

    // Obsługa limitu 5 zadań dla widoku "Do zrobienia"
    const LIMIT = 5;
    const showAll = window.showAllTasks || false;
   // Limitujemy tylko w zakładce 'todo' jeśli nie kliknięto "Pokaż wszystkie"
    const visibleTasks = (currentTaskFilter === 'todo' && !showAll) ? filtered.slice(0, LIMIT) : filtered;
    
    window.currentVisibleTasks = visibleTasks; // <--- DODAJ TĘ LINIJKĘ

    // Renderowanie kafelków
    visibleTasks.forEach(t => {
        // ✅ NOWOŚĆ: Pobieranie lokalizacji
        const taskAnimal = myHerd.find(a => a.id === t.animalId);
        const locationStr = (taskAnimal && taskAnimal.location) ? `📍 ${taskAnimal.location}` : '';

        const div = document.createElement('div');
        div.className = `task-item ${t.priority} ${t.isDone ? 'done' : ''}`;
        
       const dueStr = t.dueDate.toLocaleDateString('pl-PL');
        const dateColor = t.isReallyOverdue ? 'red' : (t.priority === 'urgent' ? '#e67e22' : '#333'); 
        
        let selectBox = '';
        if (!t.isDone && !t.isGroupTask) {
             selectBox = `<input type="checkbox" class="mass-select-cb" 
                style="margin-right: 10px; transform: scale(1.3);" 
                value="${t.id}" 
                onchange="toggleTaskSelection('${t.id}')"
                ${selectedTaskIds.includes(t.id) ? 'checked' : ''}>`;
        }

// ✅ LOGIKA GRUPOWA (SYNCHRONIZACJA) vs POJEDYNCZA (ZWYKŁA)
        let infoHtml = '';
        let buttonHtml = '';

        if (t.isGroupTask) {
            // --- WYGLĄD ZADANIA SYNCHRONIZACJI (LISTA WIDOCZNA OD RAZU) ---
            
            // Generujemy listę kolczyków jako string, np: "PL-123, PL-456, PL-789"
            const animalsListStr = t.animalTags.map(tag => `🐮 <b>${tag}</b>`).join(', ');

            infoHtml = `
                <div style="cursor: default;">
                    <div style="font-size:15px; font-weight:bold; color:#8e44ad;">${t.title}</div>
                    
                    <div style="font-size: 11px; color: #777; margin: 4px 0 8px 0; line-height: 1.4;">
                        Termin: <b style="color:${dateColor}">${dueStr}</b><br>
                        Liczba sztuk: <b>${t.animalTags.length}</b>
                    </div>

                    <div style="background:#f3e5f5; color:#4a148c; border:1px solid #ce93d8; padding:8px; border-radius:6px; font-size:11px; line-height:1.6;">
                        ${animalsListStr}
                    </div>
                </div>
            `;
            
// Checkbox z blokadą propagacji (żeby nie klikał się cały kafelek pod spodem)
            buttonHtml = t.isDone 
                ? `<button class="btn" style="padding:5px 10px; font-size:11px; background:#ddd;" onclick="undoTask('${t.logId}')">Cofnij</button>`
                : `<input type="checkbox" 
                          style="transform:scale(1.5); border: 2px solid #8e44ad; accent-color: #8e44ad; cursor: pointer;" 
                          onclick="event.stopPropagation(); initiateSyncTaskCompletion('${t.id}')">`;

        } else {
           // --- WYGLĄD STANDARDOWEGO ZADANIA ---
            let insemStr = '-';
            let estCalvStr = '-';
            
            // Pokazujemy daty tylko jeśli krowa NIE JEST oznaczona jako "Pusta po USG"
            if (taskAnimal && taskAnimal.lastInsemination && taskAnimal.usgStatus !== 'negative') {
                insemStr = new Date(taskAnimal.lastInsemination).toLocaleDateString('pl-PL');
                if (taskAnimal.isPregnantConfirmed || taskAnimal.usgStatus === 'pending') {
                    const est = addDays(new Date(taskAnimal.lastInsemination), userSettings.gestation || 280);
                    estCalvStr = est.toLocaleDateString('pl-PL');
                }
            }

            infoHtml = `
                <div style="font-size:15px; font-weight:bold; color:#333;">${t.title}</div>
                <div style="font-size: 11px; color: #777; margin: 4px 0; line-height: 1.4;">
                    Termin: <b style="color:${dateColor}">${dueStr}</b><br>
                    ${(taskAnimal && taskAnimal.usgStatus !== 'negative' && taskAnimal.lastInsemination) 
                        ? `💉 Krycie: <b>${insemStr}</b> | 🍼 Przew. poród: <b>${estCalvStr}</b>` 
                        : '<span style="color:#c0392b; font-weight:bold;">❌ Pusta (Gotowa do zabiegu)</span>'}
                </div>
                <div class="task-animal-tag" onclick="openAnimalCard('${t.animalId}')">
                    ${t.tag} 
                    <span style="font-size:11px; color:#2980b9; margin-left:10px; font-weight:normal;">${locationStr}</span>
                </div>
            `;
            
            buttonHtml = t.isDone 
                ? `<button class="btn" style="padding:5px 10px; font-size:11px; background:#ddd;" onclick="undoTask('${t.logId}')">Cofnij</button>`
                : `<input type="checkbox" 
                          style="transform:scale(1.5); border: 2px solid #2980b9;" 
                          onclick="initiateTaskCompletion('${t.id}', '${t.type}', '${t.animalId}', '${t.dueDate.toISOString()}')">`;
        }

        div.innerHTML = `
            <div style="display:flex; align-items:center;">
                ${selectBox} 
                <div style="flex: 1;" ${t.isGroupTask && !t.isDone ? `onclick="initiateSyncTaskCompletion('${t.id}')"` : ''}>
                    ${infoHtml}
                </div>
            </div>
            <div class="task-check-wrapper">
                ${buttonHtml}
            </div>
        `;
        container.appendChild(div);
    }); // <-- Zamykamy pętlę forEach

    // Przycisk "Pokaż wszystkie" tylko dla zakładki 'todo'
    if (currentTaskFilter === 'todo' && filtered.length > LIMIT) {
        const btnRow = document.createElement('div');
        btnRow.style.textAlign = 'center';
        const btnLabel = showAll ? "ZWIŃ LISTĘ" : `POKAŻ WSZYSTKIE (${filtered.length})`;
        btnRow.innerHTML = `<button class="btn" style="background:#f0f4f8; color:var(--info); font-size:12px; padding:10px; width:100%; border:1px dashed var(--info); margin-top:10px;" 
            onclick="window.showAllTasks=${!showAll}; renderTasks(window.myAllTasksGlobal);">${btnLabel}</button>`;
        container.appendChild(btnRow);
    }

    if (filtered.length === 0) {
        container.innerHTML = '<div style="text-align:center; padding:20px; color:#999;">Brak zadań w tym widoku.</div>';
    }
    renderTaskTypeChips(allTasks);
}

function checkRuleAndAddTask(list, animal, rule, daysCounter, refDate, type, calvDate, isReverse = false) {
    if (!rule || !rule.enabled) return;
    
    // 1. Najpierw wyliczamy datę, żeby sprawdzić ID zadania
    const minVal = Math.min(rule.start, rule.end);
    const maxVal = Math.max(rule.start, rule.end);
    let dueDate = null;
    let isActive = false;
    let isOverdue = false;
    const today = new Date();
    today.setHours(0,0,0,0);

    if (isReverse) {
        dueDate = addDays(calvDate, -minVal); 
        if (daysCounter <= maxVal && daysCounter >= minVal) isActive = true;
        if (daysCounter < minVal) isOverdue = true;
    } else {
        dueDate = addDays(refDate, maxVal); 
        if (daysCounter >= minVal && daysCounter <= maxVal) isActive = true;
        if (daysCounter > maxVal) isOverdue = true;
    }

    // 2. Sprawdzamy czy zadanie zostało już wykonane (szukamy w logach)
    const dateStr = dueDate.toISOString().split('T')[0];
    const taskId = `${animal.id}_${type}_${dateStr}`;
    const isAlreadyDone = completedTasks.some(t => t.taskId === taskId);

    // 3. POPRAWKA LOGIKI:
    // Blokujemy wyświetlanie "do zrobienia" jeśli krowa ma już status (np. isDriedOff), 
    // ALE pozwalamy wyświetlić zadanie jeśli jest ono w "completedTasks" (żeby było w zakładce Wykonane).
    if (isReverse && animal.isDriedOff && type === 'dry' && !isAlreadyDone) return;

    // Reszta bez zmian
    const actualInsemDate = animal.lastInsemination ? new Date(animal.lastInsemination) : null;

    if (isActive || isAlreadyDone) { // Dodano || isAlreadyDone, żeby wpadło do listy wykonanych
        addTask(list, animal, rule.label, dueDate, today, 'warning', type, actualInsemDate, calvDate, false);
    } else if (isOverdue) {
        const diffMs = today - dueDate;
        const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
        if (diffDays <= 14) {
            addTask(list, animal, rule.label, dueDate, today, 'urgent', type, actualInsemDate, calvDate, true);
        }
    }
}
function addTask(list, animal, title, dueDate, sortDate, priority, type, insemDate, calvDate, forceOverdue = false) {
    const dateStr = dueDate.toISOString().split('T')[0];
    const taskId = `${animal.id}_${type}_${dateStr}`; 
    const doneLog = completedTasks.find(t => t.taskId === taskId);
    const isDone = !!doneLog;
    
    // Zapewniamy, że insemDate i calvDate to obiekty Date dla renderera
    const finalInsem = insemDate ? new Date(insemDate) : null;
    const finalCalv = calvDate ? new Date(calvDate) : null;

    list.push({
        id: taskId, animalId: animal.id, tag: animal.tag, title: title,
        dueDate: dueDate, sortDate: sortDate, priority: priority, type: type,
        isDone: isDone, logId: isDone ? doneLog.logId : null, 
        insemDate: finalInsem, 
        calvDate: finalCalv,
        isReallyOverdue: forceOverdue
    });
}

function renderTaskTypeChips(allTasks) {
    const container = document.getElementById('taskTypeChips');
    if (!container) return;
    container.innerHTML = '';
    const counts = {}; 
    const types = new Set(['all']);
    const today = new Date(); today.setHours(0,0,0,0);
    const limitDate = addDays(today, -14);

    allTasks.forEach(t => {
        // Logika widoczności taka sama jak w renderTasks
        let visibleInTab = false;
        if (currentTaskFilter === 'todo' && !t.isDone && !t.isReallyOverdue) visibleInTab = true;
        else if (currentTaskFilter === 'overdue' && !t.isDone && t.isReallyOverdue) visibleInTab = true;
        else if (currentTaskFilter === 'done' && t.isDone) visibleInTab = true;
        else if (currentTaskFilter === 'month' && !t.isDone) visibleInTab = true;

        if (visibleInTab && matchesTaskAnimalType(t)) {
            types.add(t.type);
            counts[t.type] = (counts[t.type] || 0) + 1;
        }
    });

   const labels = { 
        'all': 'Wszystkie', 'usg': 'USG', 'heat': 'Ruja', 
        'dry': 'Zasuszenie', 'rovac': 'Rovac', 'kexxtone': 'Kexxtone', 
        'calving': 'Wycielenia', 'sync': 'Kroki Synchronizacji',
        'sync_alert': 'Do synchronizacji',
        // NOWE WPISY:
        'sell_20_24': 'Sprzedaż (20-24m)',
        'sell_24_30': 'Sprzedaż (24-30m)'
    };
    
    Array.from(types).forEach(type => {
        let label = labels[type];
        
        // --- POPRAWKA: Pobieranie nazwy dla zadań własnych ---
        if (!label && type.startsWith('custom_')) {
            const idx = parseInt(type.split('_')[1]);
            if (userSettings.customRules && userSettings.customRules[idx]) {
                label = userSettings.customRules[idx].label;
            }
        }
        // Fallback, gdyby coś poszło nie tak
        if (!label) label = type; 
        // -----------------------------------------------------

        const count = counts[type] || 0;
        const finalLabel = (type === 'all') ? label : `${label} (${count})`;
        
        const btn = document.createElement('button');
        btn.className = `filter-chip ${currentTypeFilter === type ? 'active' : ''}`;
        btn.textContent = finalLabel;
        btn.onclick = () => { currentTypeFilter = type; renderTasks(allTasks); };
        container.appendChild(btn);
    });
}

// --- CONFIRM, WYCIELENIE ---

function initiateTaskCompletion(taskId, type, animalId, dueDateStr) {
    pendingTask = { taskId, type, animalId, dueDate: new Date(dueDateStr) };
    const modal = document.getElementById('taskConfirmModal');
    const txt = document.getElementById('taskConfirmText');
    
    document.getElementById('usgResultOptions').classList.add('hidden');
    document.getElementById('calvingConfirmOptions').classList.add('hidden');
    document.getElementById('standardConfirmBtns').classList.add('hidden');

    if (type === 'usg') {
        document.getElementById('usgResultOptions').classList.remove('hidden');
        txt.textContent = "Jaki jest wynik badania?";
    } else if (type === 'calving') {
        document.getElementById('calvingConfirmOptions').classList.remove('hidden');
        txt.textContent = "Potwierdź datę wycielenia:";
        const defDate = pendingTask.dueDate.toISOString().split('T')[0];
        document.getElementById('calvingRealDate').value = defDate;
    } else {
        document.getElementById('standardConfirmBtns').classList.remove('hidden');
        txt.textContent = "Czy potwierdzasz wykonanie zadania?";
    }
    modal.style.display = 'flex';
}

// ============================================================
// ✅ RĘCZNE / WCZEŚNIEJSZE WYCIELENIE
// ============================================================
function initiateEarlyCalving(animalId) {
    const animal = myHerd.find(a => a.id === animalId);
    if (!animal) return;

    const todayStr = new Date().toISOString().split('T')[0];
    
    // Zapisujemy "sztuczne" zadanie w systemie, 
    // aby stara, sprawdzona logika mogła je płynnie przejąć.
    pendingTask = { 
        taskId: `${animalId}_calving_manual_${Date.now()}`, 
        type: 'calving', 
        animalId: animalId, 
        dueDate: new Date() 
    };
    
    const modal = document.getElementById('taskConfirmModal');
    const txt = document.getElementById('taskConfirmText');
    
    document.getElementById('usgResultOptions').classList.add('hidden');
    document.getElementById('calvingConfirmOptions').classList.remove('hidden');
    document.getElementById('standardConfirmBtns').classList.add('hidden');
    
    txt.innerHTML = `Zgłaszasz wycielenie dla: <b style="color:#2e7d32;">${animal.tag}</b>.<br>Potwierdź datę:`;
    document.getElementById('calvingRealDate').value = todayStr;
    
    closeModal('animalCardModal'); // Zamykamy kartę krowy
    modal.style.display = 'flex';  // Otwieramy modal potwierdzenia
}

function confirmTaskStandard() {
    if(!pendingTask) return;
    
   // 0. Obsługa zadania "Wykonaj synchronizację"
    if (pendingTask.type === 'sync_alert') {
        if (confirm("Czy chcesz przejść do Menedżera Synchronizacji i rozpisać dla niej program?\n\n[OK] - Otwórz Menedżera\n[Anuluj] - Tylko odhacz to przypomnienie")) {
            const animalIdToPass = pendingTask.animalId;
            closeModal('taskConfirmModal');
            openSyncManager([animalIdToPass]);
        } else {
            saveTaskLog(pendingTask, "Odhaczono ręcznie");
            closeModal('taskConfirmModal');
        }
        return;
    }

    // 1. Obsługa Sprzedaży Byka (PRIORYTET)
    if (pendingTask.type === 'sell_20_24' || pendingTask.type === 'sell_24_30') {
        
        // Najpierw pytamy użytkownika (zanim cokolwiek zamkniemy)
        if (confirm("Czy sprzedałeś tego byka? \nKliknij OK, aby USUNĄĆ go trwale ze stada.\nKliknij Anuluj, aby tylko odhaczyć zadanie (byk zostanie).")) {
            
            // Użytkownik chce usunąć
            db.collection('animals').doc(pendingTask.animalId).delete()
              .then(() => {
                  alert("Byk został usunięty ze stada.");
                  // Zapisujemy log, że sprzedano
                  saveTaskLog(pendingTask, "Sprzedano i usunięto");
              })
              .catch(err => alert("Błąd usuwania: " + err.message));
        } else {
            // Użytkownik chce tylko odhaczyć zadanie
            saveTaskLog(pendingTask, "Wykonano (Pozostawiono w stadzie)");
        }
        
        closeModal('taskConfirmModal');
        return; 
    }

    // 2. Obsługa Zasuszenia
    if (pendingTask.type === 'dry') {
        db.collection('animals').doc(pendingTask.animalId).update({ isDriedOff: true });
        alert("Krowa została oznaczona jako zasuszona.");
    }

    // 3. Standardowe zadania (np. Rovac, Kexxtone)
    saveTaskLog(pendingTask, "Wykonano");
    closeModal('taskConfirmModal');
}

function confirmTaskUSG(isPregnant) {
    if(!pendingTask) return;
    
    const updateData = {
        isPregnantConfirmed: isPregnant,
        usgStatus: isPregnant ? 'positive' : 'negative'
    };

    db.collection('animals').doc(pendingTask.animalId).update(updateData).then(() => {
        if (!isPregnant) {
            // Komunikat informacyjny dla użytkownika
            alert("Sztuka pusta. Status zaktualizowany. Krowa kwalifikuje się do synchronizacji (Zadanie pojawi się na liście zadań).");
        }
        closeModal('taskConfirmModal');
    });

    saveTaskLog(pendingTask, isPregnant ? 'Pozytywny' : 'Negatywny');
}

function confirmTaskCalvingUI() {
    if(!pendingTask) return;
    const realDate = document.getElementById('calvingRealDate').value;
    if(!realDate) return alert("Podaj datę!");
    confirmTaskCalving(pendingTask, new Date(realDate), false);
    closeModal('taskConfirmModal');
}

function confirmTaskCalving(taskData, calvingDate, isAuto) {
    const dateStr = calvingDate.toISOString().split('T')[0];
    
    // Pobieramy aktualne dane zwierzęcia, aby nie nadpisać historii
    const animal = myHerd.find(a => a.id === taskData.animalId);
    let historyCalving = animal.historyCalving || [];
    
    // Dodajemy nową datę do tablicy historii
    historyCalving.push({
        date: dateStr,
        note: isAuto ? "Automatyczne potwierdzenie" : "Ręczne potwierdzenie"
    });

    saveTaskLog(taskData, `Wycielenie: ${dateStr} ${isAuto ? '(Automat)' : ''}`);

const nextLactation = getCowLactationNumber(animal) + 1;

    db.collection('animals').doc(taskData.animalId).update({
        lastCalving: dateStr, historyCalving: historyCalving, lactationNumber: nextLactation,
        lastInsemination: null, semen: null,
        isPregnantConfirmed: false, usgStatus: 'pending', type: 'krowa', isDriedOff: false,
        lastActivityDate: new Date().toISOString().split('T')[0] 
    }).catch(err => console.error("Błąd", err));

    // Pokaż powiadomienie o sukcesie wycielenia
    showToast("Wycielenie zaktualizowane lokalnie.", "success");

    // ✅ Pytanie o dodanie cielaka (uruchamiane z opóźnieniem)
    setTimeout(() => {
        if(confirm("Wycielenie zapisane! Czy chcesz teraz dodać nowo narodzone zwierzę (cielę) do stada?")) {
            const motherAnimal = myHerd.find(a => a.id === taskData.animalId);
            openAnimalModal();
            if (motherAnimal) {
                document.getElementById('inpMother').value = motherAnimal.tag;
            }
            document.getElementById('inpDob').value = dateStr; // Wpisz datę wycielenia jako urodziny
        }
    }, 500);
}

function saveTaskLog(taskData, result) {
    const fakeLogId = 'temp_' + Date.now();
    completedTasks.push({
        logId: fakeLogId, taskId: taskData.taskId, taskType: taskData.type,
        animalId: taskData.animalId, result: result, completedAt: { toDate: () => new Date() }
    });
    generateAndRenderTasks();
    db.collection('task_logs').add({
        ownerUid: currentUser.uid, taskId: taskData.taskId, taskType: taskData.type,
        animalId: taskData.animalId, result: result, completedAt: firebase.firestore.FieldValue.serverTimestamp()
    });
}

function undoTask(logId) {
    if(!confirm("Cofnąć wykonanie zadania?")) return;
    
    // 1. Znajdujemy log w pamięci lokalnej, ZANIM go usuniemy
    // Musimy wiedzieć, jakiego zwierzęcia dotyczyło to zadanie
    const taskLog = completedTasks.find(t => t.logId === logId);
    
    // 2. Usuwamy z lokalnej tablicy (żeby zniknęło z ekranu)
    completedTasks = completedTasks.filter(t => t.logId !== logId);
    generateAndRenderTasks(); // Odświeżamy widok

    // 3. Usuwamy trwale z bazy danych (kolekcja logów)
    if (!logId.startsWith('temp_')) {
        db.collection('task_logs').doc(logId).delete();
    }

    // 4. NAPRAWIAMY STATUS ZWIERZĘCIA (To jest kluczowa nowość)
    if (taskLog && taskLog.animalId) {
        
        // Jeśli cofamy ZASUSZENIE -> odznaczamy 'isDriedOff' w bazie
        if (taskLog.taskType === 'dry') {
            db.collection('animals').doc(taskLog.animalId).update({ isDriedOff: false })
              .then(() => console.log("Cofnięto status zasuszenia w bazie."));
        }

      // Jeśli cofamy USG -> odznaczamy cielność i cofamy status
        if (taskLog.taskType === 'usg') {
             db.collection('animals').doc(taskLog.animalId).update({ 
                 isPregnantConfirmed: false, 
                 usgStatus: 'pending' // Niezależnie od tego czy była Pusta czy Cielna, wraca do 'Do badania'
              }).then(() => console.log("Cofnięto badanie USG."));
        }
    }
}

// --- POPULACJA LIST (DATALISTS) ---

function populateLists() {
    const tagList = document.getElementById('tagList');
    const semenList = document.getElementById('semenList');
    if(!tagList || !semenList) return;

    tagList.innerHTML = '';
    semenList.innerHTML = '';
    
    const semenMap = new Set();

    myHerd.forEach(a => {
        // Lista kolczyków (dla inseminacji i wyboru matki)
        const opt = document.createElement('option');
        opt.value = a.tag;
        tagList.appendChild(opt);

        // Zbierz wszystkie użyte nazwy nasienia
        if(a.semen) semenMap.add(a.semen);
        if(a.fatherSemen) semenMap.add(a.fatherSemen);
        if(a.historyInsemination) {
            a.historyInsemination.forEach(h => { if(h.bull) semenMap.add(h.bull); });
        }
    });

    semenMap.forEach(s => {
        const opt = document.createElement('option');
        opt.value = s;
        semenList.appendChild(opt);
    });
}

// --- KARTA ZWIERZĘCIA I EDYCJA (ROZBUDOWANA O ARCHIWUM) ---

// --- FUNKCJA PRZEŁĄCZANIA ZAKŁADEK W KARCIE KROWY ---
function switchCowTab(tab) {
    const btnData = document.getElementById('tabCowData');
    const btnArchive = document.getElementById('tabCowArchive');
    const viewData = document.getElementById('cowDataView');
    const viewArchive = document.getElementById('cowArchiveView');

    if (tab === 'data') {
        btnData.classList.replace('ghost', 'primary');
        btnArchive.classList.replace('primary', 'ghost');
        viewData.classList.remove('hidden');
        viewArchive.classList.add('hidden');
    } else {
        btnArchive.classList.replace('ghost', 'primary');
        btnData.classList.replace('primary', 'ghost');
        viewArchive.classList.remove('hidden');
        viewData.classList.add('hidden');
    }
}

async function openAnimalCard(id) {
    const animal = myHerd.find(a => a.id === id);
    if (!animal) return;
    currentEditingAnimalId = id;
    
    document.getElementById('viewMode').classList.remove('hidden');
    document.getElementById('editMode').classList.add('hidden');

    // Reset zakładek na domyślną ("Dane Zwierzęcia")
    if(document.getElementById('tabCowData')) switchCowTab('data');

// --- 1. Podstawowe dane ---
    document.getElementById('cardTag').innerHTML = animal.tag + getTagIcon(animal);
    document.getElementById('cardTag').style.color = getTagColor(animal);
    const quickForSaleCb = document.getElementById('cardQuickForSaleCb');
    if (quickForSaleCb) quickForSaleCb.checked = Boolean(animal.forSale);
    const shieldEl = document.getElementById('cardWithdrawalShield');
    if (shieldEl) {
        shieldEl.innerHTML = getActiveWithdrawalBadge(animal);
    }
document.getElementById('cardDob').textContent = animal.dob;
    document.getElementById('cardType').textContent = animal.type.toUpperCase();

    if(document.getElementById('cardMother')) document.getElementById('cardMother').textContent = animal.motherTag || 'Brak danych';
    if(document.getElementById('cardFather')) document.getElementById('cardFather').textContent = animal.fatherSemen || 'Brak danych';
    if(document.getElementById('cardLocation')) document.getElementById('cardLocation').textContent = animal.location || 'Brak danych';
    if(typeof loadCowPhotoThumb === 'function') loadCowPhotoThumb(id);

    // --- 2. LOGIKA UKRYWANIA SEKCJI (Byk vs Krowa) ---
    const isBull = (animal.type === 'byk');

    const elementsToToggle = [
        'cowStatsPanel', 'headerOffspring', 'cardOffspring', 
        'headerInsem', 'cardHistory', 'headerCalving', 'cardCalvingHistory'
    ];

    elementsToToggle.forEach(elId => {
        const el = document.getElementById(elId);
        if(el) el.style.display = isBull ? 'none' : 'block';
    });

    const oldBullSection = document.getElementById('bullAgeSection');
    if (oldBullSection) oldBullSection.remove();

    if (isBull) {
        const bullSection = document.createElement('div');
        bullSection.id = 'bullAgeSection';
        bullSection.style.cssText = "background:#fff3e0; padding:10px; border-radius:10px; margin:10px 0; border:1px solid #ffe0b2; font-size:14px;";
        const photoWidget = document.getElementById('cowPhotoWidget');
        const basicInfoBox = photoWidget ? photoWidget.parentElement : document.getElementById('cardType').closest('div');
        if(basicInfoBox) basicInfoBox.after(bullSection);
        const dob = new Date(animal.dob);
        const d24 = new Date(dob); d24.setMonth(d24.getMonth() + 24);
        const d30 = new Date(dob); d30.setMonth(d30.getMonth() + 30);
        bullSection.innerHTML = `<strong>🎯 Cele hodowlane:</strong><br>24 mies: <b>${d24.toLocaleDateString('pl-PL')}</b><br>30 mies: <b>${d30.toLocaleDateString('pl-PL')}</b>`;
    } else {
        document.getElementById('cardLastCalving').textContent = animal.lastCalving || '---';
        const lactEl = document.getElementById('cardLactationNumber');
        if (lactEl) {
            const lactNr = getCowLactationNumber(animal);
            lactEl.textContent = lactNr > 0 ? lactNr : '---';
        }
        const insText = (animal.lastInsemination && animal.usgStatus !== 'negative') ? animal.lastInsemination : 'Brak aktywnego';
        document.getElementById('cardLastInsem').textContent = insText;
        
        const dimEl = document.getElementById('cardDimStat');
        if (dimEl) {
            if (animal.lastCalving) {
                const today = new Date(); today.setHours(0,0,0,0);
                const lastCalv = new Date(animal.lastCalving);
                const diffTime = today - lastCalv;
                const days = Math.floor(diffTime / (1000 * 60 * 60 * 24));
                if (days >= 0) { dimEl.innerHTML = `📊 Dni laktacji: <b>${days}</b>`; dimEl.style.color = '#2e7d32'; } 
                else { dimEl.textContent = 'Błąd daty'; }
            } else {
                dimEl.textContent = 'Brak trwającej laktacji'; dimEl.style.color = '#7f8c8d'; 
            }
        }

        const statusDiv = document.getElementById('cardPregStatus');
        if(statusDiv) {
            const statusInfo = getDetailedStatus(animal); 
            statusDiv.textContent = statusInfo.text;
            statusDiv.style.color = statusInfo.color;
            if (animal.lastInsemination && animal.usgStatus !== 'negative') {
                const estCalv = addDays(new Date(animal.lastInsemination), userSettings.gestation || 280);
                statusDiv.innerHTML += `<br><span style="color:#e67e22; font-size: 13px; font-weight: normal;">🐮 Prognozowany poród: <b style="font-size:14px;">${estCalv.toLocaleDateString('pl-PL')}</b></span>`;
            }
        }

        const insemStatsDiv = document.getElementById('cardInsemStats');
        if (insemStatsDiv) {
            let currentLactInsems = 0; let prevLactInsems = 0;
            let totalInsems = animal.historyInsemination ? animal.historyInsemination.length : 0;
            const sortedCalvings = (animal.historyCalving || []).map(c => new Date(c.date)).sort((a,b) => b - a);
            const lastCalv = sortedCalvings[0] || new Date(0);
            const prevCalv = sortedCalvings[1] || new Date(0);
            (animal.historyInsemination || []).forEach(ins => {
                const d = new Date(ins.date);
                if (d >= lastCalv) currentLactInsems++;
                else if (d >= prevCalv && d < lastCalv) prevLactInsems++;
            });
            let pregnanciesCount = sortedCalvings.length + (animal.isPregnantConfirmed ? 1 : 0);
            let avgDisplay = pregnanciesCount > 0 ? (totalInsems / pregnanciesCount).toFixed(1) + ' zab. / ciążę' : totalInsems + ' zab. (Brak ciąż)';
            insemStatsDiv.innerHTML = `<div style="display:flex; justify-content: space-between; border-bottom: 1px dashed #ccc; padding-bottom: 4px; margin-bottom: 4px;"><span style="color:#2e7d32; font-weight:bold;">Średnia skuteczność:</span> <strong style="color:#c0392b;">${avgDisplay}</strong></div><div style="display:flex; justify-content: space-between; color: #555;"><span>Bieżąca: <b>${currentLactInsems}</b></span><span>Poprzednia: <b>${prevLactInsems}</b></span><span>Łącznie: <b>${totalInsems}</b></span></div>`;
            insemStatsDiv.style.display = 'block';
        }

        const existingEarlyBtn = document.getElementById('btnEarlyCalvingDynamic');
        if (existingEarlyBtn) existingEarlyBtn.remove(); 
        if (animal.isPregnantConfirmed) {
            const earlyBtn = document.createElement('button');
            earlyBtn.id = 'btnEarlyCalvingDynamic'; earlyBtn.className = 'btn small';
            earlyBtn.style.cssText = 'background:#d35400; color:white; margin-top:10px; width:100%; border:none; font-weight:bold; font-size:14px; padding: 10px; border-radius: 8px; cursor:pointer;';
            earlyBtn.innerHTML = '🍼 Zgłoś Wycielenie'; earlyBtn.onclick = () => initiateEarlyCalving(animal.id);
            const statsPanel = document.getElementById('cowStatsPanel');
            if (statsPanel) statsPanel.appendChild(earlyBtn);
        }

        const cardTasksDiv = document.getElementById('cardTasksSection');
        if (cardTasksDiv) cardTasksDiv.remove(); 
        const animalTasks = window.myAllTasksGlobal.filter(t => t.animalId === id && !t.isDone);
        if (animalTasks.length > 0) {
            const tasksContainer = document.createElement('div');
            tasksContainer.id = 'cardTasksSection';
            tasksContainer.style.cssText = "background:#fff3e0; padding:10px; border-radius:10px; margin:10px 0; border:1px solid #ffe0b2;";
            tasksContainer.innerHTML = '<h4 style="margin:0 0 10px 0; color:#e67e22; font-size:14px;">⚡ Aktywne Zadania:</h4>';
            animalTasks.forEach(t => {
                const btn = document.createElement('button');
                btn.className = 'btn small';
                btn.style.cssText = "margin-bottom:5px; background:white; border:1px solid #e67e22; color:#e67e22; text-align:left; width:100%; display:flex; justify-content:space-between; align-items:center;";
                btn.innerHTML = `<span>${t.title}</span> <span style="font-weight:bold;">✔ Wykonaj</span>`;
                btn.onclick = () => {
                    closeModal('animalCardModal'); 
                    if (t.isGroupTask) initiateSyncTaskCompletion(t.id);
                    else initiateTaskCompletion(t.id, t.type, t.animalId, t.dueDate.toISOString());
                };
                tasksContainer.appendChild(btn);
            });
            const statsPanel = document.getElementById('cowStatsPanel');
            if (statsPanel) statsPanel.after(tasksContainer);
        }
        renderSubListsForCow(animal);
    }

// --- 5. WYPEŁNIANIE FORMULARZA EDYCJI I NATYCHMIASTOWE OTWARCIE KARTY ---
    document.getElementById('editTag').value = animal.tag;
    document.getElementById('editDob').value = animal.dob;
    document.getElementById('editLocation').value = animal.location || '';

    if (document.getElementById('editType')) {
        document.getElementById('editType').value = animal.type;
        toggleEditFields();
    }
    if (document.getElementById('editSpec')) {
        document.getElementById('editSpec').value = animal.spec || (animal.type === 'byk' ? 'opas' : 'mleko');
    }

    document.getElementById('editMother').value = animal.motherTag || '';
    document.getElementById('editFather').value = animal.fatherSemen || '';

    if (!isBull) {
        document.getElementById('editLastCalving').value = animal.lastCalving || '';
        const editLactEl = document.getElementById('editLactationNumber');
        if (editLactEl) {
            const lactNr = getCowLactationNumber(animal);
            editLactEl.value = lactNr > 0 ? lactNr : '';
        }
        document.getElementById('editLastInsem').value = animal.lastInsemination || '';
        if (document.getElementById('editSemen')) document.getElementById('editSemen').value = animal.semen || '';
        if (document.getElementById('editIsDriedOff')) document.getElementById('editIsDriedOff').checked = animal.isDriedOff || false;
        if (document.getElementById('editForSale')) document.getElementById('editForSale').checked = Boolean(animal.forSale);
        let statusVal = 'unknown';
        if (animal.isPregnantConfirmed) statusVal = 'pregnant';
        else if (animal.usgStatus === 'negative') statusVal = 'negative';
        else if (animal.usgStatus === 'pending') statusVal = 'check';
        document.getElementById('editPregStatus').value = statusVal;
    }

    // Natychmiastowe wyświetlenie karty (bez czekania na internet)
    document.getElementById('animalCardModal').style.display = 'flex';

    // =========================================================================
    // ✅ 4. WYSZUKIWANIE DOKUMENTÓW Z ARCHIWUM W TLE (NIE BLOKUJE OTWARCIA)
    // =========================================================================
    const archiveTreatmentsDiv = document.getElementById('cowArchiveTreatments');
    const archiveSwiadectwaDiv = document.getElementById('cowArchiveSwiadectwa');

    if (archiveTreatmentsDiv && archiveSwiadectwaDiv && currentUser['ID lecznicy']) {
        archiveTreatmentsDiv.innerHTML = '<i>Szukam kart leczenia...</i>';
        archiveSwiadectwaDiv.innerHTML = '<i>Szukam świadectw...</i>';

        (async () => {
            try {
                // 1. Świadectwa Inseminacji
                const swiSnap = await db.collection("archiwumSwiadectwa")
                    .where("id_lecznicy", "==", currentUser['ID lecznicy'])
                    .where("krowaKolczyk", "==", animal.tag)
                    .orderBy("createdAt", "desc").limit(20).get();

                if (currentEditingAnimalId !== id) return;

                if (swiSnap.empty) {
                    archiveSwiadectwaDiv.innerHTML = '<div style="color:#999; padding:5px;">Brak wystawionych świadectw dla tej sztuki.</div>';
                } else {
                    archiveSwiadectwaDiv.innerHTML = '';
                    swiSnap.forEach(doc => {
                        const d = doc.data();
                        const div = document.createElement('div');
                        div.style.cssText = 'padding: 8px; border-bottom: 1px solid #eee; display: flex; justify-content: space-between; align-items: center; background: #fff; margin-bottom: 5px; border-radius: 4px;';
                        div.innerHTML = `
                            <div>
                                <span style="font-weight:bold; color:#d35400;">${d.dataZabiegu}</span><br>
                                <span style="font-size:11px; color:#555;">${d.buhajNazwa || 'Brak nazwy buhaja'} (${d.nrDokumentu})</span>
                            </div>
                        `;
                        archiveSwiadectwaDiv.appendChild(div);
                    });
                }

                // 2. Karty Leczenia
                if (currentUser.numer_gospodarstwa) {
                    const farmNumbers = currentUser.numer_gospodarstwa.split(',').map(s => s.trim()).filter(Boolean);

                    const kartySnap = await db.collection("archiwumKarty")
                        .where("id_lecznicy", "==", currentUser['ID lecznicy'])
                        .where("header.nrStada", "in", farmNumbers)
                        .orderBy("header.dataWykonania", "desc").limit(50).get();

                    if (currentEditingAnimalId !== id) return;

                    let foundKarty = 0;
                    archiveTreatmentsDiv.innerHTML = '';

                    kartySnap.forEach(doc => {
                        const d = doc.data();
                        let dotyczyKrowy = false;
                        let rozpoznanieText = "Zabieg ogólny";

                        if (d.table) {
                            for (const row of d.table) {
                                if (row.opis && row.opis.includes(animal.tag)) {
                                    dotyczyKrowy = true;
                                    if (row.rozpoznanie) rozpoznanieText = row.rozpoznanie;
                                    break;
                                }
                            }
                        }

                        if (dotyczyKrowy) {
                            foundKarty++;
                            const div = document.createElement('div');
                            div.style.cssText = 'padding: 8px; border-bottom: 1px solid #eee; display: flex; justify-content: space-between; align-items: center; background: #fff; margin-bottom: 5px; border-radius: 4px; cursor: pointer; border-left: 3px solid #2980b9;';
                            div.onclick = () => { openClientPrintWindow(doc.id); };
                            div.innerHTML = `
                                <div>
                                    <span style="font-weight:bold; color:#2980b9;">${d.header.dataWykonania}</span><br>
                                    <span style="font-size:11px; color:#555;">Dolegliwość: ${rozpoznanieText}</span>
                                </div>
                                <span style="font-size: 18px; color: #2980b9;">📄</span>
                            `;
                            archiveTreatmentsDiv.appendChild(div);
                        }
                    });

                    if (foundKarty === 0) {
                        archiveTreatmentsDiv.innerHTML = '<div style="color:#999; padding:5px;">Brak historii chorobowej (kart leczenia) dla tej sztuki.</div>';
                    }
                }
            } catch (e) {
                console.error("Błąd ładowania archiwum w karcie zwierzęcia:", e);
                if (currentEditingAnimalId === id) {
                    archiveTreatmentsDiv.innerHTML = '<div style="color:#c0392b; padding:5px;">Błąd łączenia z bazą.</div>';
                }
            }
        })();
    }
}

// Funkcja pomocnicza do renderowania list (żeby openAnimalCard nie było za długie)
function renderSubListsForCow(animal) {
    // Potomstwo
    const offspringDiv = document.getElementById('cardOffspring');
    if(offspringDiv) {
        const offspring = myHerd.filter(a => a.motherTag === animal.tag);
        if(offspring.length > 0) {
            offspringDiv.innerHTML = offspring.map(child => 
                `<div onclick="closeModal('animalCardModal'); openAnimalCard('${child.id}')" 
                      style="padding:8px; border-bottom:1px solid #eee; color:#1976d2; cursor:pointer; display:flex; align-items:center; gap:10px;">
                    <i class="bi bi-cow"></i> 
                    <span><b>${child.tag}</b> (${child.type})</span>
                </div>`
            ).join('');
        } else {
            offspringDiv.innerHTML = '<div style="color:#999; font-size:12px; padding:5px;">Brak potomstwa.</div>';
        }
    }
   // Historia Insem + Logika Skuteczności
    const histDiv = document.getElementById('cardHistory');
    if(histDiv) {
        histDiv.innerHTML = '';
        const h = animal.historyInsemination || [];
        
        // Przygotowanie danych do sprawdzenia, czy inseminacja była udana
        const calvings = (animal.historyCalving || []).map(c => new Date(c.date));
        const checkSuccess = (insemItem) => {
            // 1. Jeśli krowa jest obecnie cielna i to jest to zacielenie
            if (animal.isPregnantConfirmed && insemItem.date === animal.lastInsemination) return true;
            // 2. Jeśli zacielenie doprowadziło do historycznego wycielenia (ciąża trwa ok. 270-295 dni)
            const insemD = new Date(insemItem.date);
            return calvings.some(calvD => {
                const diff = (calvD - insemD) / (1000 * 3600 * 24);
                return diff >= 260 && diff <= 300;
            });
        };

        h.map((val, idx) => ({val, idx})).reverse().forEach(item => {
            const x = item.val;
            const row = document.createElement('div');
            row.style.cssText = 'border-bottom:1px solid #eee; padding:5px 0; display:flex; justify-content:space-between; align-items:center;';
            
            const timeStr = x.time ? ` ${x.time}` : '';
            const successIcon = checkSuccess(x) ? '<span style="color:#27ae60; font-weight:bold; margin-left:5px;" title="Skuteczne zacielenie">✅</span>' : '';

            row.innerHTML = `<span>💉 ${x.date}${timeStr} <small>(${x.bull})</small>${successIcon}</span>
                <button class="btn-danger" style="padding:2px 8px; font-size:10px;" onclick="deleteInsemination('${animal.id}', ${item.idx})">🗑</button>`;
            histDiv.appendChild(row);
        });
    }
    // Historia Wycielen
    const calvDiv = document.getElementById('cardCalvingHistory');
    if(calvDiv) {
        calvDiv.innerHTML = '';
        const ch = animal.historyCalving || [];
        [...ch].reverse().forEach(c => {
            calvDiv.innerHTML += `<div style="font-size:12px; padding:5px 0; border-bottom:1px solid #eee;"><span>🍼 Data: <b>${c.date}</b></span></div>`;
        });
    }
}
 
function toggleEditMode() {
    const view = document.getElementById('viewMode');
    const edit = document.getElementById('editMode');
    if (view.classList.contains('hidden')) {
        view.classList.remove('hidden');
        edit.classList.add('hidden');
    } else {
        view.classList.add('hidden');
        edit.classList.remove('hidden');
    }
}
function toggleAnimalForSaleQuick(isForSale) {
    if (!currentEditingAnimalId) return;
    const animal = myHerd.find(a => a.id === currentEditingAnimalId);
    if (animal) animal.forSale = Boolean(isForSale);

    const editCb = document.getElementById('editForSale');
    if (editCb) editCb.checked = Boolean(isForSale);

    db.collection('animals').doc(currentEditingAnimalId).update({
        forSale: Boolean(isForSale),
        lastActivityDate: new Date().toISOString().split('T')[0]
    }).then(() => {
        showToast(isForSale ? "🚚 Oznaczono jako: Do sprzedaży / ubojni" : "↩️ Przywrócono do stada produkcyjnego", "success");
        openAnimalCard(currentEditingAnimalId);
        renderHerdList();
        generateAndRenderTasks();
    }).catch(err => {
        console.error("Błąd zmiany statusu sprzedaży:", err);
        alert("Błąd zapisu: " + err.message);
    });
}
function saveAnimalChanges() {
    if(!currentEditingAnimalId) return;
    let newType = document.getElementById('editType').value; 
    const newSpec = document.getElementById('editSpec') ? document.getElementById('editSpec').value : (newType === 'byk' ? 'opas' : 'mleko');
    const newTag = document.getElementById('editTag').value;
    const dob = document.getElementById('editDob').value;
    
    const lastCalvDate = document.getElementById('editLastCalving') ? document.getElementById('editLastCalving').value : null;

    // ✅ AUTO-AWANS: Jeśli to była jałówka i dopisano datę wycielenia, staje się krową
    if (newType === 'jalowka' && lastCalvDate) {
        newType = 'krowa';
        document.getElementById('editType').value = 'krowa';
    }
    const location = document.getElementById('editLocation').value || '';
    const motherTag = document.getElementById('editMother').value || '';
    const fatherSemen = document.getElementById('editFather').value || '';
    
    let updateData = {
        type: newType,
        spec: newSpec,
        tag: newTag,
        dob: dob,
        location: location,
        motherTag: motherTag,
        fatherSemen: fatherSemen,
        forSale: document.getElementById('editForSale') ? document.getElementById('editForSale').checked : false,
        lastActivityDate: new Date().toISOString().split('T')[0]
    };

    if (newType !== 'byk') {
        const lastCalving = document.getElementById('editLastCalving').value || null;
        const lastInsem = document.getElementById('editLastInsem').value || null;
        const lastSemen = document.getElementById('editSemen')?.value || '';
        const newStatus = document.getElementById('editPregStatus').value;
        const isDriedOffManual = document.getElementById('editIsDriedOff') ? document.getElementById('editIsDriedOff').checked : false;

        let isPreg = false;
        let usg = 'pending';
        if(newStatus === 'pregnant') { isPreg = true; usg = 'positive'; }
        else if(newStatus === 'negative') { isPreg = false; usg = 'negative'; }
        else if(newStatus === 'check') { isPreg = false; usg = 'pending'; }

       const existingAnimal = myHerd.find(a => a.id === currentEditingAnimalId);
        if (existingAnimal) {
            // Aktualizacja wpisu w historii inseminacji po zmianie daty lub buhaja w Edycji
            const prevInsemDate = existingAnimal.lastInsemination || null;
            let histInsem = Array.isArray(existingAnimal.historyInsemination)
                ? existingAnimal.historyInsemination.map(h => ({ ...h }))
                : [];

            if (lastInsem) {
                let targetIdx = -1;
                if (prevInsemDate) {
                    for (let i = histInsem.length - 1; i >= 0; i--) {
                        if (histInsem[i].date === prevInsemDate) {
                            targetIdx = i;
                            break;
                        }
                    }
                }

                if (targetIdx !== -1) {
                    histInsem[targetIdx].date = lastInsem;
                    if (lastSemen) histInsem[targetIdx].bull = lastSemen;
                } else if (!histInsem.some(h => h.date === lastInsem)) {
                    histInsem.push({
                        date: lastInsem,
                        bull: lastSemen || 'Nieznany',
                        note: 'Edycja karty',
                        added: new Date().toISOString()
                    });
                }
                histInsem.sort((a, b) => new Date(a.date) - new Date(b.date));
                updateData.historyInsemination = histInsem;
            }

            // Analogiczna korekta historii wycieleń przy poprawieniu daty ostatniego wycielenia
            const prevCalvDate = existingAnimal.lastCalving || null;
            if (lastCalving && prevCalvDate && lastCalving !== prevCalvDate && Array.isArray(existingAnimal.historyCalving) && existingAnimal.historyCalving.length > 0) {
                const histCalv = existingAnimal.historyCalving.map(c => ({ ...c }));
                for (let i = histCalv.length - 1; i >= 0; i--) {
                    if (histCalv[i].date === prevCalvDate) {
                        histCalv[i].date = lastCalving;
                        break;
                    }
                }
                histCalv.sort((a, b) => new Date(a.date) - new Date(b.date));
                updateData.historyCalving = histCalv;
            }
        }

        updateData.lastCalving = lastCalving;
        const editLactRaw = document.getElementById('editLactationNumber')?.value;
        if (editLactRaw !== undefined && editLactRaw !== '') {
            const parsedLact = parseInt(editLactRaw, 10);
            updateData.lactationNumber = (!isNaN(parsedLact) && parsedLact >= 0) ? parsedLact : null;
        } else {
            updateData.lactationNumber = null;
        }
        updateData.lastInsemination = lastInsem;
        updateData.semen = lastSemen;
        updateData.isPregnantConfirmed = isPreg;
        updateData.usgStatus = usg;
        updateData.isDriedOff = isDriedOffManual;
    }

    // Natychmiastowa aktualizacja pamięci lokalnej (żeby otwarta karta od razu pokazała nową historię)
    const localRef = myHerd.find(a => a.id === currentEditingAnimalId);
    if (localRef) Object.assign(localRef, updateData);

    db.collection('animals').doc(currentEditingAnimalId).update(updateData).catch(err => {
        console.error("Błąd zapisu (offline/online):", err);
    });

    if (typeof commitEditPhotoState === 'function') {
        commitEditPhotoState(currentEditingAnimalId);
    }

    // TO WYKONA SIĘ OD RAZU (NIE ZALEŻY OD INTERNETU)
    showToast(navigator.onLine ? "Zapisano zmiany!" : "Edycja zapisana offline. Dane zostaną wysłane w tle.", navigator.onLine ? "success" : "warning");
    openAnimalCard(currentEditingAnimalId);
    // Ważne: Odśwież listę, bo zmiana typu wpływa na filtry
    renderHerdList(); 
}
function deleteCurrentAnimal() {
    if (!currentEditingAnimalId) return;

    if (confirm("Czy na pewno chcesz TRWALE usunąć to zwierzę ze stada? \nTej operacji nie można cofnąć!")) {
        const deletedId = currentEditingAnimalId;
        db.collection('animal_photos').doc(deletedId).delete().catch(() => {});
        if (typeof cowPhotosCache !== 'undefined') delete cowPhotosCache[deletedId];
        
        db.collection('animals').doc(currentEditingAnimalId).delete()
            .then(() => {
                alert("Zwierzę zostało usunięte.");
                closeModal('animalCardModal'); // Zamknij kartę
                currentEditingAnimalId = null; 
                // Lista stada odświeży się sama dzięki onSnapshot
            })
            .catch(error => {
                console.error("Błąd usuwania:", error);
                alert("Wystąpił błąd podczas usuwania: " + error.message);
            });
    }
}
function deleteInsemination(animalId, index) {
    if(!confirm("Usunąć ten wpis?")) return;
    const animal = myHerd.find(a => a.id === animalId);
    if(!animal) return;
    
    const newHistory = [...animal.historyInsemination];
    newHistory.splice(index, 1);
    
    let newLastInsem = null;
    let newSemen = null;
    if(newHistory.length > 0) {
        const sorted = [...newHistory].sort((a,b) => new Date(b.date) - new Date(a.date));
        newLastInsem = sorted[0].date;
        newSemen = sorted[0].bull;
    }

    db.collection('animals').doc(animalId).update({
        historyInsemination: newHistory, lastInsemination: newLastInsem, semen: newSemen
    }).then(() => {
        openAnimalCard(animalId);
    });
}

// --- ZARZĄDZANIE MODALAMI ---

function openAnimalModal() {
    document.getElementById('animalForm').reset();
    document.getElementById('animalModal').style.display = 'flex';
    document.getElementById('cowFields').classList.remove('hidden');
    document.getElementById('inpType').value = 'krowa';
}

function closeModal(id) { document.getElementById(id).style.display = 'none'; }

function setupModals() {
    document.getElementById('inpType').addEventListener('change', (e) => {
        const type = e.target.value;
        const specSelect = document.getElementById('inpSpec');
        if(type === 'krowa' || type === 'jalowka') {
            document.getElementById('cowFields').classList.remove('hidden');
            if(specSelect) specSelect.value = 'mleko';
        } else {
            document.getElementById('cowFields').classList.add('hidden');
            if(specSelect) specSelect.value = 'opas';
        }
    });
// --- NOWOŚĆ: Automatyczna podpowiedź statusu przy dodawaniu ---
    document.getElementById('inpLastInsem').addEventListener('change', (e) => {
        const insemDateVal = e.target.value;
        if (!insemDateVal) return;

        const insemDate = new Date(insemDateVal);
        const today = new Date();
        today.setHours(0,0,0,0);
        
        const diff = Math.floor((today - insemDate) / (1000 * 60 * 60 * 24));
        const statusSelect = document.getElementById('inpPregStatus');

        if (diff < 0) {
            alert("Data zacielenia nie może być z przyszłości!");
            e.target.value = '';
            return;
        }

        // Logika podpowiedzi:
        if (diff < 30) {
            // Poniżej 30 dni - status "Pusta" (bo za wcześnie na USG)
            statusSelect.value = 'negative'; 
            alert("Od zacielenia minęło tylko " + diff + " dni. Status ustawiony na 'Pusta' (Za wcześnie na USG).");
        } else {
            // 30 dni i więcej - status "Do USG"
            statusSelect.value = 'check';
        }
    });
    // --- TUTAJ WKLEJ ---
    document.getElementById('inpLastCalving').addEventListener('change', (e) => {
        if (e.target.value) {
            // Jeśli wpisujesz datę wycielenia, krowa na start jest "Pusta"
            document.getElementById('inpPregStatus').value = 'negative';
            // Czyścimy datę zacielenia, bo po wycieleniu krowa jest pusta
            document.getElementById('inpLastInsem').value = '';
        }
    });
    
document.getElementById('animalForm').addEventListener('submit', (e) => {
        e.preventDefault();
        
       // 1. Podstawowe dane
        let type = document.getElementById('inpType').value;
        const spec = document.getElementById('inpSpec') ? document.getElementById('inpSpec').value : (type === 'byk' ? 'opas' : 'mleko');
        const tag = document.getElementById('inpTag').value;
        const dob = document.getElementById('inpDob').value;
        
        const lastCalving = document.getElementById('inpLastCalving').value || null;

        if (type === 'jalowka' && lastCalving) {
            type = 'krowa';
        }

        const location = document.getElementById('inpLocation')?.value || '';
        const motherTag = document.getElementById('inpMother')?.value || '';
        const fatherSemen = document.getElementById('inpFather')?.value || '';

        const lastInsem = document.getElementById('inpLastInsem').value || null;
        const semen = document.getElementById('inpSemen')?.value || null;
        const pregStatus = document.getElementById('inpPregStatus').value;

        let isPregnantConfirmed = false;
        let usgStatus = 'pending';

        if (pregStatus === 'pregnant') { 
            isPregnantConfirmed = true; 
            usgStatus = 'positive'; 
        } else if (pregStatus === 'check') { 
            isPregnantConfirmed = false; 
            usgStatus = 'pending'; 
        } else { 
            usgStatus = 'negative'; 
            if(lastInsem) usgStatus = 'pending'; 
        }

        let historyInsemination = [];
        if(lastInsem) {
            historyInsemination.push({ 
                date: lastInsem, 
                bull: semen || 'Nieznany', 
                note: 'Wpis początkowy', 
                added: new Date().toISOString() 
            });
        }

        db.collection('animals').add({
            ownerUid: currentUser.uid,
            tag: tag,
            type: type,
            spec: spec,
            dob: dob,
            location: location,
            motherTag: motherTag,
            fatherSemen: fatherSemen,
            lastCalving: lastCalving,
            lastInsemination: lastInsem,
            semen: semen,
            historyInsemination: historyInsemination,
            isPregnantConfirmed: isPregnantConfirmed,
            usgStatus: usgStatus,
            historyCalving: [],
            isDriedOff: false,
            createdAt: firebase.firestore.FieldValue.serverTimestamp(),
            lastActivityDate: new Date().toISOString().split('T')[0]
        }).catch(err => {
            console.error("Błąd zapisu (offline/online):", err);
        });

        // TO WYKONA SIĘ OD RAZU (NIE ZALEŻY OD INTERNETU)
        showToast(navigator.onLine ? "Dodano zwierzę do stada!" : "Zapisano offline. Dane zostaną wysłane w tle.", navigator.onLine ? "success" : "warning");
        closeModal('animalModal');
        document.getElementById('animalForm').reset();
            
        // KLUCZOWE: Odświeżamy widok stada i zadań natychmiast
        if (typeof generateAndRenderTasks === "function") {
            generateAndRenderTasks();
        }
    }); // Koniec listenera submit
} // Koniec funkcji setupModals

// --- KONFIGURACJA ---

function renderConfig() {
    const list = document.getElementById('configList');
    list.innerHTML = '';

   const getBaseText = (base) => {
        if(base === 'insem') return '(od daty zacielenia)';
        if(base === 'calving' || base === 'calving_minus') return '(od daty wycielenia)';
        if(base === 'dob') return '(od daty urodzenia)';
        if(base === 'fixed') return '(w konkretnym dniu)';
        return '';
    };

    const createInput = (key, rule) => {
        const div = document.createElement('div');
        div.className = 'config-item';
        div.innerHTML = `
            <div style="display:flex; flex-direction:column;">
                <span>${rule.label}</span>
                <span style="font-size:10px; color:#999;">${getBaseText(rule.base)}</span>
            </div>
            <div class="config-inputs">
                <input type="number" id="cfg_start_${key}" value="${rule.start}"> - 
                <input type="number" id="cfg_end_${key}" value="${rule.end}">
                <input type="checkbox" id="cfg_enable_${key}" ${rule.enabled ? 'checked' : ''}>
            </div>
        `;
        list.appendChild(div);
    };

    ['usg', 'heat', 'sync', 'dry', 'rovac', 'kexxtone'].forEach(k => createInput(k, userSettings[k]));
const heiferAgeDiv = document.createElement('div');
    heiferAgeDiv.className = 'config-item';
    heiferAgeDiv.innerHTML = `
        <div style="display:flex; flex-direction:column;">
            <span>Wiek rozrodczy jałówek</span>
            <span style="font-size:10px; color:#999;">(minimalny wiek w miesiącach do gotowości i synchronizacji)</span>
        </div>
        <div class="config-inputs">
            <input type="number" id="cfg_heifer_ready_age" min="6" max="36" value="${userSettings.heiferReadyAge || 13}" style="width:65px;">
            <span style="font-size:12px; color:#555; font-weight:700;">msc</span>
        </div>
    `;
    list.appendChild(heiferAgeDiv);
userSettings.customRules.forEach((rule, idx) => {
        const div = document.createElement('div');
        div.className = 'config-item';
        
        if (rule.base === 'fixed') {
            div.innerHTML = `
                <div style="display:flex; flex-direction:column; flex:1;">
                    <span style="font-weight:bold;">${rule.label}</span>
                    <small style="color:#2980b9;">(W konkretnym dniu)</small>
                </div>
                <div class="config-inputs" style="flex-wrap: wrap; gap:5px;">
                    <input type="date" id="cfg_cust_dateFrom_${idx}" value="${rule.dateFrom}" style="width:110px;">
                    <input type="date" id="cfg_cust_dateTo_${idx}" value="${rule.dateTo}" style="width:110px;">
                    <input type="checkbox" id="cfg_cust_enable_${idx}" ${rule.enabled ? 'checked' : ''} style="width:20px; height:20px;">
                    <button class="btn-danger" style="width:34px; height:34px; display:flex; align-items:center; justify-content:center; border-radius:6px; padding:0;" onclick="removeCustomRule(${idx})"><i class="bi bi-trash"></i></button>
                </div>
            `;
        } else {
            div.innerHTML = `
                <div style="display:flex; flex-direction:column;">
                    <span>${rule.label}</span>
                    <small style="color:#999;">${getBaseText(rule.base)}</small>
                </div>
                <div class="config-inputs">
                    <input type="number" id="cfg_cust_start_${idx}" value="${rule.start}">
                    <input type="number" id="cfg_cust_end_${idx}" value="${rule.end}">
                    <input type="checkbox" id="cfg_cust_enable_${idx}" ${rule.enabled ? 'checked' : ''} style="width:20px; height:20px;">
                    <button class="btn-danger" style="width:34px; height:34px; display:flex; align-items:center; justify-content:center; border-radius:6px; padding:0;" onclick="removeCustomRule(${idx})">
                        <i class="bi bi-trash"></i>
                    </button>
                </div>
            `;
        }
        list.appendChild(div);
    });
}

function saveConfiguration(fromDOM = true) {
    if(!currentUser || !currentUser.id) {
        alert("Błąd: Brak ID użytkownika.");
        return Promise.reject("No user config ID");
    }

   if(fromDOM) {
        ['usg', 'heat', 'sync', 'dry', 'rovac', 'kexxtone'].forEach(k => {
            const s = document.getElementById(`cfg_start_${k}`);
            const e = document.getElementById(`cfg_end_${k}`);
            const en = document.getElementById(`cfg_enable_${k}`);
            if(s) userSettings[k].start = parseInt(s.value);
            if(e) userSettings[k].end = parseInt(e.value);
            if(en) userSettings[k].enabled = en.checked;
        });
const heiferAgeEl = document.getElementById('cfg_heifer_ready_age');
        if (heiferAgeEl) {
            const parsedAge = parseInt(heiferAgeEl.value, 10);
            userSettings.heiferReadyAge = (!isNaN(parsedAge) && parsedAge > 0) ? parsedAge : 13;
        }
      userSettings.customRules.forEach((r, idx) => {
            const en = document.getElementById(`cfg_cust_enable_${idx}`);
            if(en) r.enabled = en.checked;

            if (r.base === 'fixed') {
                const df = document.getElementById(`cfg_cust_dateFrom_${idx}`);
                const dt = document.getElementById(`cfg_cust_dateTo_${idx}`);
                if (df && dt) {
                    r.dateFrom = df.value;
                    r.dateTo = dt.value;
                }
            } else {
                const s = document.getElementById(`cfg_cust_start_${idx}`);
                const e = document.getElementById(`cfg_cust_end_${idx}`);
                if(s && e) {
                    r.start = parseInt(s.value);
                    r.end = parseInt(e.value);
                }
            }
        });
    }

return db.collection('konfiguracja').doc(currentUser.id).collection('settings').doc('tasks').set(userSettings, {merge: true})
        .then(() => {
            if (fromDOM) {
                if (typeof showToast === 'function') {
                    showToast("✅ Zmiany w zadaniach zostały zapisane!", "success");
                } else {
                    alert("Zmiany w zadaniach zostały zapisane!");
                }
                if (typeof generateAndRenderTasks === 'function') {
                    generateAndRenderTasks();
                }
                if (typeof renderHerdList === 'function') {
                    renderHerdList();
                }
            }
        })
        .catch(err => {
            console.error("Błąd zapisu ustawień zadań:", err);
            alert("❌ Nie udało się zapisać zmian: " + err.message);
        });
}

function toggleCustomTaskFields(val) {
    if (val === 'fixed') {
        document.getElementById('cfgRelativeFields').style.display = 'none';
        document.getElementById('cfgFixedFields').style.display = 'block';
    } else {
        document.getElementById('cfgRelativeFields').style.display = 'block';
        document.getElementById('cfgFixedFields').style.display = 'none';
    }
}

document.getElementById('customTaskForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('newCfgName').value;
    const base = document.getElementById('newCfgBase').value;
    
    let ruleObj = { label: name, base: base, enabled: true };

    if (base === 'fixed') {
        const dFrom = document.getElementById('newCfgDateFrom').value;
        const dTo = document.getElementById('newCfgDateTo').value;
        if (!dFrom || !dTo) return alert("Wybierz obie daty wydarzenia!");
        if (new Date(dFrom) > new Date(dTo)) return alert("Data początkowa nie może być późniejsza niż końcowa.");
        
       const allHerd = document.getElementById('newCfgAllHerd').checked;
        
        // Pobieramy zaznaczone checkboxy z nowej listy
        const checkboxes = document.querySelectorAll('.custom-task-cb:checked');
        const tags = Array.from(checkboxes).map(cb => cb.value);

        if (!allHerd && tags.length === 0) return alert("Zaznacz z listy przynajmniej jedną sztukę!");

        ruleObj.dateFrom = dFrom;
        ruleObj.dateTo = dTo;
        ruleObj.allHerd = allHerd;
        ruleObj.tags = tags;
    } else {
        const s = parseInt(document.getElementById('newCfgStart').value);
        const end = parseInt(document.getElementById('newCfgEnd').value);
        if (isNaN(s) || isNaN(end)) return alert("Podaj prawidłowy zakres dni!");
        ruleObj.start = s;
        ruleObj.end = end;
    }

    userSettings.customRules.push(ruleObj);
    
    saveConfiguration(false).then(() => {
        alert(`Dodano zadanie: ${name}`);
        renderConfig();
        document.getElementById('customTaskForm').reset();
        toggleCustomTaskFields('insem'); // Zresetuj UI
    }).catch(err => alert("Błąd zapisu: " + err.message));
});

function removeCustomRule(idx) {
    if(!confirm("Usunąć?")) return;
    userSettings.customRules.splice(idx, 1);
    saveConfiguration(false).then(() => renderConfig());
}

function resetConfiguration() {
    if(confirm("Przywrócić domyślne?")) {
        userSettings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
        saveConfiguration(false).then(() => renderConfig());
    }
}

// --- HELPERY I NAV ---

function setDateInput(id, deltaDays) {
    const el = document.getElementById(id);
    const d = new Date();
    d.setDate(d.getDate() + deltaDays);
    el.valueAsDate = d;
}

function matchesTaskAnimalType(t) {
    if (currentAnimalTypeFilter === 'all') return true;
    if (t.isGroupTask) {
        if (!Array.isArray(t.animalTags)) return true;
        if (t.animalTags.some(tag => String(tag).includes('CAŁE STADO'))) return true;
        return t.animalTags.some(tag => {
            const a = myHerd.find(x => x.tag === tag);
            return a && a.type === currentAnimalTypeFilter;
        });
    }
    const animal = myHerd.find(a => a.id === t.animalId);
    return animal && animal.type === currentAnimalTypeFilter;
}

function switchTaskAnimalType(animalType) {
    currentAnimalTypeFilter = animalType;
    window.showAllTasks = false;
    document.querySelectorAll('#taskAnimalTypeTabs .sub-tab').forEach(b => {
        b.classList.toggle('active', b.dataset.animalType === animalType);
    });
    if (window.myAllTasksGlobal) {
        renderTasks(window.myAllTasksGlobal);
    }
}

function switchTaskFilter(mode) {
    currentTaskFilter = mode;
    window.showAllTasks = false;
    document.querySelectorAll('#section-tasks > .sub-tabs:not(#taskAnimalTypeTabs) .sub-tab').forEach(b => {
        b.classList.remove('active');
        if(b.getAttribute('onclick')?.includes(mode)) b.classList.add('active');
    });
    generateAndRenderTasks();
}
function filterHerd(type) {
    switchSection('section-herd');
    renderHerdList(type);
}



function setupNavigation() { 
    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', () => { 
            if(confirm("Czy na pewno chcesz się wylogować?")) {
                auth.signOut().then(() => {
                    window.location.replace('index.html'); 
                });
            }
        });
    }
}

function switchSection(id) { 
    // Przewiń na górę
    window.scrollTo(0,0);
    
    // Ukryj wszystkie sekcje
    document.querySelectorAll('.section').forEach(s => s.classList.remove('active')); 
    
    // Pokaż wybraną
    const targetSection = document.getElementById(id);
    if(targetSection) targetSection.classList.add('active'); 
    
    // Upewnijmy się, że przy powrocie do Zadań są one aktualne
    if (id === 'section-tasks') {
        if (typeof generateAndRenderTasks === 'function') generateAndRenderTasks();
    }
}
function toggleHerdFilter(filter) {
    const idx = activeHerdFilters.indexOf(filter);
    if (idx > -1) activeHerdFilters.splice(idx, 1);
    else activeHerdFilters.push(filter);
    
    // Wizualna zmiana koloru przycisku
    const btn = document.getElementById('f-' + filter);
    if(btn) btn.classList.toggle('active');
    
    renderHerdList(); 
}
// --- FUNKCJE RENDERUJĄCE (NAPRAWA BŁĘDÓW) ---
function getHerdSortMode() {
    try { return localStorage.getItem('kl_herd_sort_mode') || 'default'; } catch (_) { return 'default'; }
}

function changeHerdSortMode(mode) {
    try { localStorage.setItem('kl_herd_sort_mode', mode); } catch (_) {}
    renderHerdList();
}
function renderHerdList(forceType = null) {
    const list = document.getElementById('herdList');
    if (!list) return;
    list.innerHTML = '';

    // 1. Przygotowanie danych
    let filtered = [...myHerd];
    const searchInput = document.getElementById('herdSearch');
    const search = searchInput ? searchInput.value.toLowerCase().trim() : '';
    
    const locInput = document.getElementById('herdLocationSearch');
    const locSearch = locInput ? locInput.value.toLowerCase().trim() : '';

// 2. Liczniki (Aktualizacja)
    const counts = { puste: 0, usg: 0, inne: 0, cielne: 0, jalowka: 0, krowa: 0, byk: 0, zasuszone: 0, sprzedaz: 0 };
    myHerd.forEach(a => {
        if (a.forSale) {
            counts.sprzedaz++;
            return;
        }
        const s = getDetailedStatus(a);

        if (a.type === 'jalowka') counts.jalowka++;
        if (a.type === 'krowa') counts.krowa++;
        if (a.type === 'byk') counts.byk++;

        if (a.type !== 'byk') {
            if (s.category === 'puste') counts.puste++;
            if (s.category === 'usg') counts.usg++;
            if (s.category === 'inne') counts.inne++;
            if (a.isPregnantConfirmed) counts.cielne++;
            if (a.isDriedOff) counts.zasuszone++;
        }
    });

    for (let key in counts) {
        const el = document.getElementById(`count-${key}`);
        if (el) el.textContent = `(${counts[key]})`;
    }

    // 3. Logika Filtrowania (ŚCISŁA)
    if (activeHerdFilters.length > 0) {
        filtered = filtered.filter(a => {
            if (a.forSale) {
                return activeHerdFilters.includes('sprzedaz');
            }
            if (activeHerdFilters.includes('byk') && a.type === 'byk') return true;
            if (activeHerdFilters.includes('jalowka') && a.type === 'jalowka') return true;

            if (a.type !== 'byk') {
                const s = getDetailedStatus(a);
                if (activeHerdFilters.includes('cielne') && a.isPregnantConfirmed) return true;
                if (activeHerdFilters.includes('puste') && s.category === 'puste') return true;
                if (activeHerdFilters.includes('inne') && s.category === 'inne') return true;
                if (activeHerdFilters.includes('usg') && s.category === 'usg') return true;
                if (activeHerdFilters.includes('zasuszone') && a.isDriedOff) return true;
                if (activeHerdFilters.includes('krowa') && a.type === 'krowa') return true;
            }
            return false;
        });
    } else if (!search && !locSearch) {
        // Domyślny widok: TYLKO KROWY (bez sztuk do sprzedaży/ubojni)
        filtered = filtered.filter(a => a.type === 'krowa' && !a.forSale);
    }

    // Obsługa wyszukiwarek
    if (search || locSearch) {
        if (activeHerdFilters.length === 0) {
            filtered = [...myHerd];
        }
        if (search) {
            filtered = filtered.filter(a => a.tag && a.tag.toLowerCase().includes(search));
        }
        if (locSearch) {
            filtered = filtered.filter(a => {
                if (!a.location) return false;
                const locLower = a.location.toLowerCase().trim();
                if (locLower === locSearch) return true;
                const tokens = locLower.split(/[\s,.-]+/);
                return tokens.includes(locSearch);
            });
        }
    }

    // 4. Sortowanie (Domyślne LUB Po nr lokalizacji — zapamiętywane w localStorage)
    const herdSortMode = getHerdSortMode();
    const sortSel = document.getElementById('herdSortSelect');
    if (sortSel && sortSel.value !== herdSortMode) sortSel.value = herdSortMode;

    if (herdSortMode === 'location') {
        filtered.sort((a, b) => {
            const locA = (a.location || '').trim();
            const locB = (b.location || '').trim();
            if (!locA && !locB) return (a.tag || '').localeCompare(b.tag || '', 'pl');
            if (!locA) return 1;
            if (!locB) return -1;
            const cmp = locA.localeCompare(locB, 'pl', { numeric: true, sensitivity: 'base' });
            return cmp !== 0 ? cmp : (a.tag || '').localeCompare(b.tag || '', 'pl');
        });
    } else {
        filtered.sort((a, b) => {
            if (activeHerdFilters.includes('byk') || activeHerdFilters.includes('jalowka')) {
                const dateA = a.dob ? new Date(a.dob) : new Date();
                const dateB = b.dob ? new Date(b.dob) : new Date();
                return dateA - dateB;
            }

            const getPriority = (x) => {
                const s = getDetailedStatus(x);
                if (x.isDriedOff) return 5;
                if (x.isPregnantConfirmed) return 4;
                if (s.category === 'usg' || (x.lastInsemination && !x.isPregnantConfirmed && s.category !== 'puste')) return 3;
                if (s.text.includes('Wycielona')) return 2;
                return 1;
            };

            const pA = getPriority(a);
            const pB = getPriority(b);
            if (pA !== pB) return pA - pB;

            const dateA = a.lastInsemination || a.lastCalving || '9999-99-99';
            const dateB = b.lastInsemination || b.lastCalving || '9999-99-99';
            return dateA.localeCompare(dateB);
        });
    }

    window.currentVisibleHerd = filtered;

    if (filtered.length === 0) {
        list.innerHTML = '<div style="text-align:center; padding:20px; color:#999;">Brak zwierząt w tym widoku.</div>';
        return;
    }

    // 5. Renderowanie Kart
    const today = new Date();
    filtered.forEach(a => {
        const div = document.createElement('div');
        div.className = 'card';
        div.style.padding = '10px';
        div.onclick = () => openAnimalCard(a.id);

        let detailsHtml = '';

        // --- WIDOK DLA BYKA (Pkt 5) ---
        if (a.type === 'byk') {
            const dob = new Date(a.dob);
            
            // Obliczanie dat granicznych (24m i 30m)
            const date24m = new Date(dob); date24m.setMonth(date24m.getMonth() + 24);
            const date30m = new Date(dob); date30m.setMonth(date30m.getMonth() + 30);
            
            let targetDate = date24m;
            let targetLabel = "do 24 mies.";
            
            // Jeśli przekroczył 24m, pokazujemy cel na 30m
            if (today > date24m) {
                targetDate = date30m;
                targetLabel = "do 30 mies.";
            }

            // Licznik dni
            const diffTime = targetDate - today;
            const daysLeft = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
            const daysLeftColor = daysLeft < 30 ? '#c0392b' : '#2e7d32';
            const displayDays = daysLeft > 0 ? `Zostało: ${daysLeft} dni` : `PRZEKROCZONO o ${Math.abs(daysLeft)} dni`;

            detailsHtml = `
                <div style="font-size:12px; color:#555; margin-top:5px; line-height:1.6;">
                    <div style="display:flex; justify-content:space-between;">
                        <span>📅 Ur: <b>${a.dob}</b></span>
                        <span>📍 Lok: <b>${a.location || '-'}</b></span>
                    </div>
                    <div style="margin-top:5px; padding-top:5px; border-top:1px dashed #ccc;">
                        Cel ${targetLabel}: <b>${targetDate.toLocaleDateString('pl-PL')}</b><br>
                        <span style="color:${daysLeftColor}; font-weight:bold;">${displayDays}</span>
                    </div>
                </div>`;
        } 
       // --- WIDOK DLA JAŁÓWKI (Pkt 6 + status cielności) ---
        else if (a.type === 'jalowka') {
            const statusInfo = getDetailedStatus(a);
            // Ukrywamy datę, jeśli po USG jest pusta
            const ins = (a.lastInsemination && a.usgStatus !== 'negative') ? a.lastInsemination : '-';
            
            detailsHtml = `
                <div style="font-size:11px; color:#555; margin-top:5px; display:grid; grid-template-columns: 1fr 1fr; gap:5px;">
                    <span style="grid-column: span 2;">📅 Ur: <b>${a.dob}</b> | 📍 Lok: <b>${a.location || '-'}</b></span>
                    <span>💉 Ost. zac: <b>${ins}</b></span>
                    <span style="font-weight:bold; color:${statusInfo.color}; text-align:right;">
                        ${statusInfo.text}
                    </span>
                </div>`;
        }
// --- WIDOK DLA KROWY (Z LOKALIZACJĄ) ---
        else {
            const statusInfo = getDetailedStatus(a);
            // Ukrywamy datę, jeśli po USG jest pusta
            const ins = (a.lastInsemination && a.usgStatus !== 'negative') ? a.lastInsemination : '-';
            let calvTermin = '-';
            let dimLabel = '-';
            
            // ✅ POPRAWKA: Pokazuj termin tylko wtedy, gdy status USG NIE jest negatywny
            if (a.lastInsemination && a.usgStatus !== 'negative') {
                const est = addDays(new Date(a.lastInsemination), userSettings.gestation || 280);
                calvTermin = est.toLocaleDateString('pl-PL');
            }
            if (a.lastCalving) {
                const days = Math.floor((today - new Date(a.lastCalving)) / (1000 * 60 * 60 * 24));
                dimLabel = `${days} dni`;
            }

            detailsHtml = `
                <div style="font-size:11px; color:#555; margin-top:5px; display:grid; grid-template-columns: 1fr 1fr; gap:5px;">
                    <span style="grid-column: span 2; color:#2980b9; border-bottom:1px dashed #eee; padding-bottom:3px; margin-bottom:3px;">
                        📍 Lok: <b>${a.location || '-'}</b>
                    </span>
                    
                    <span>💉 Ost. zac: <b>${ins}</b></span>
                    <span>🐮 Termin: <b>${calvTermin}</b></span>
                    <span>📊 Laktacja: <b>${dimLabel}</b></span>
                    <span style="font-weight:bold; color:${statusInfo.color}; grid-column: span 2; font-size: 12px; margin-top: 2px;">
                        ${statusInfo.text}
                    </span>
                </div>`;
        }
const tagColor = getTagColor(a);
        const tagIcon = getTagIcon(a);
        const specBadge = a.spec === 'opas' ? ' (OPAS)' : '';
        const withdrawalBadge = getActiveWithdrawalBadge(a);

        div.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center;">
                <div style="display:flex; align-items:center; gap:10px;">
                    <input type="checkbox" class="mass-animal-cb" value="${a.id}" onchange="toggleMassAnimalSelection()" style="width:20px; height:20px; accent-color:#c0392b;" onclick="event.stopPropagation();">
                    <strong style="color:${tagColor}; font-size:16px;">${a.tag}${tagIcon}</strong>
                </div>
                <span class="badge" style="background:#eee; color:#333; padding:2px 8px; border-radius:10px; font-size:10px;">${a.type.toUpperCase()}${specBadge}</span>
            </div>
            ${withdrawalBadge ? `<div style="margin-top:6px;">${withdrawalBadge}</div>` : ''}
            ${detailsHtml}
        `;
        list.appendChild(div);
    });
}

// ============================================================
// ✅ LOGIKA MASOWEGO USUWANIA ZWIERZĄT
// ============================================================

function toggleMassAnimalSelection() {
    const checkedBoxes = document.querySelectorAll('.mass-animal-cb:checked');
    let bar = document.getElementById('massAnimalActionBar');
    
    if (!bar) {
        bar = document.createElement('div');
        bar.id = 'massAnimalActionBar';
        bar.style.cssText = "position:fixed; bottom:75px; left:50%; transform:translateX(-50%); background:#c0392b; color:white; padding:15px 20px; border-radius:30px; display:none; align-items:center; gap:15px; z-index:9999; box-shadow: 0 5px 15px rgba(0,0,0,0.3);";
        bar.innerHTML = `
            <span id="massAnimalCount" style="font-weight:bold;">0 zazn.</span>
            <button onclick="executeMassAnimalDelete()" style="background:white; color:#c0392b; border:none; padding:8px 15px; border-radius:20px; font-weight:bold; cursor:pointer;">🗑️ Usuń zaznaczone</button>
            <button onclick="clearMassAnimalSelection()" style="background:transparent; border:1px solid white; color:white; padding:8px 15px; border-radius:20px; cursor:pointer;">❌</button>
        `;
        document.body.appendChild(bar);
    }

    if (checkedBoxes.length > 0) {
        bar.style.display = 'flex';
        document.getElementById('massAnimalCount').textContent = `${checkedBoxes.length} zazn.`;
    } else {
        bar.style.display = 'none';
    }
}

function clearMassAnimalSelection() {
    document.querySelectorAll('.mass-animal-cb:checked').forEach(cb => cb.checked = false);
    toggleMassAnimalSelection();
}

async function executeMassAnimalDelete() {
    const checkedBoxes = document.querySelectorAll('.mass-animal-cb:checked');
    const idsToDelete = Array.from(checkedBoxes).map(cb => cb.value);

    if (!confirm(`⚠️ Czy na pewno chcesz BEZPOWROTNIE usunąć ${idsToDelete.length} zaznaczonych zwierząt ze stada?`)) {
        return;
    }

    try {
        const batch = db.batch();
        idsToDelete.forEach(id => {
            const ref = db.collection('animals').doc(id);
            batch.delete(ref);
        });
        await batch.commit();
        
        clearMassAnimalSelection();
        showToast(`Usunięto ${idsToDelete.length} zwierząt.`, "success");
    } catch (e) {
        console.error("Błąd masowego usuwania:", e);
        alert("Wystąpił błąd podczas usuwania.");
    }
}

async function deleteAllHerd() {
    if (!myHerd || myHerd.length === 0) {
        alert("Twoje stado jest już puste.");
        return;
    }
    
    if (!confirm(`⚠️ KRYTYCZNE OSTRZEŻENIE ⚠️\n\nCzy na pewno chcesz usunąć WSZYSTKIE ${myHerd.length} ZWIERZĄT ze swojego stada?\n\nTej operacji nie można cofnąć!`)) {
        return;
    }
    
    const verify = prompt('Aby potwierdzić, wpisz wielkimi literami: USUŃ');
    if (verify !== 'USUŃ') {
        alert("Anulowano operację.");
        return;
    }

    try {
        const batch = db.batch();
        let counter = 0;
        
        for (const animal of myHerd) {
            batch.delete(db.collection('animals').doc(animal.id));
            counter++;
            
            if (counter % 450 === 0) {
                await batch.commit(); // Opróżnij partię, żeby nie przekroczyć limitu Firestore
            }
        }
        
        if (counter > 0) {
            await batch.commit();
        }
        
        showToast("Całe stado zostało usunięte.", "success");
        clearMassAnimalSelection();
    } catch (e) {
        console.error("Błąd usuwania całego stada:", e);
        alert("Wystąpił błąd podczas usuwania.");
    }
}
// --- MASOWE AKCJE ---

function toggleTaskSelection(taskId) {
    if (selectedTaskIds.includes(taskId)) {
        selectedTaskIds = selectedTaskIds.filter(id => id !== taskId);
    } else {
        selectedTaskIds.push(taskId);
    }
    renderMassActionBar();
}

function renderMassActionBar() {
    let bar = document.getElementById('massActionBar');
    if (!bar) {
        bar = document.createElement('div');
        bar.id = 'massActionBar';
        bar.style.cssText = "position:fixed; bottom:20px; left:50%; transform:translateX(-50%); background:#333; color:white; padding:15px 20px; border-radius:30px; display:none; align-items:center; gap:15px; z-index:9999; box-shadow: 0 5px 15px rgba(0,0,0,0.3);";
        bar.innerHTML = `
            <span id="massCount" style="font-weight:bold;">0 zaznaczonych</span>
            <button onclick="executeMassTasks()" style="background:#4CAF50; border:none; color:white; padding:8px 15px; border-radius:20px; font-weight:bold; cursor:pointer;">✅ Zatwierdź wszystkie</button>
            <button onclick="selectedTaskIds=[]; renderTasks(window.myAllTasksGlobal); renderMassActionBar();" style="background:#f44336; border:none; color:white; padding:8px 15px; border-radius:20px; cursor:pointer;">❌</button>
        `;
        document.body.appendChild(bar);
    }

    if (selectedTaskIds.length > 0) {
        bar.style.display = 'flex';
        document.getElementById('massCount').textContent = `${selectedTaskIds.length} zazn.`;
    } else {
        bar.style.display = 'none';
    }
}

async function executeMassTasks() {
    if (!confirm(`Czy na pewno chcesz potwierdzić wykonanie ${selectedTaskIds.length} zadań?`)) return;

    const tasksToProcess = window.myAllTasksGlobal.filter(t => selectedTaskIds.includes(t.id));
    let syncAnimalIdsToPass = [];
    
    for (const task of tasksToProcess) {
        if (task.type === 'sync_alert') {
            syncAnimalIdsToPass.push(task.animalId);
        }
        else if (task.type === 'usg') {
            await db.collection('animals').doc(task.animalId).update({ isPregnantConfirmed: true, usgStatus: 'positive' });
            saveTaskLog({ taskId: task.id, type: task.type, animalId: task.animalId }, "Pozytywny (Masowo)");
        } 
        else if (task.type === 'dry') {
            await db.collection('animals').doc(task.animalId).update({ isDriedOff: true });
            saveTaskLog({ taskId: task.id, type: task.type, animalId: task.animalId }, "Wykonano (Masowo)");
        }
        else {
            saveTaskLog({ taskId: task.id, type: task.type, animalId: task.animalId }, "Wykonano (Masowo)");
        }
    }

    selectedTaskIds = [];
    renderMassActionBar();
    renderTasks(window.myAllTasksGlobal);

    if (syncAnimalIdsToPass.length > 0) {
        if (confirm(`Zaznaczono ${syncAnimalIdsToPass.length} szt. do synchronizacji.\n\nCzy chcesz teraz wybrać dla nich program w Menedżerze Synchronizacji?`)) {
            openSyncManager(syncAnimalIdsToPass);
            return;
        } else {
            syncAnimalIdsToPass.forEach(aId => {
                const t = tasksToProcess.find(x => x.animalId === aId && x.type === 'sync_alert');
                if (t) saveTaskLog({ taskId: t.id, type: t.type, animalId: aId }, "Odhaczono masowo");
            });
        }
    } else {
        alert("Zadania wykonane!");
    }
}
function renderStatistics() {
    const today = new Date();
    today.setHours(0,0,0,0);
    
    // --- 1. WYKRES LAKTACJI (Dni w dojeniu) ---
    try {
        const ctxLactation = document.getElementById('lactationChart');
        if (ctxLactation) {
            const buckets = [0, 0, 0, 0, 0, 0, 0];
            const bucketAnimals = [[], [], [], [], [], [], []];
            const bucketLabels = ['0-2m', '2-4m', '4-6m', '6-8m', '8-10m', '10-12m', '>12m'];
            
            myHerd.forEach(a => {
                if (a.type === 'krowa' && a.lastCalving) {
                    const calvDate = new Date(a.lastCalving);
                    // ✅ ZABEZPIECZENIE: Sprawdź czy to jest poprawna data
                    if (!isNaN(calvDate.getTime())) {
                        const months = (today - calvDate) / (1000 * 60 * 60 * 24 * 30.4);
                        let idx = 0;
                        if (months <= 2) idx = 0;
                        else if (months <= 4) idx = 1;
                        else if (months <= 6) idx = 2;
                        else if (months <= 8) idx = 3;
                        else if (months <= 10) idx = 4;
                        else if (months <= 12) idx = 5;
                        else idx = 6;
                        
                        buckets[idx]++;
                        bucketAnimals[idx].push(a);
                    }
                }
            });
            
            if (window.myChartLactation) window.myChartLactation.destroy();
            window.myChartLactation = new Chart(ctxLactation, {
                type: 'bar',
                data: {
                    labels: bucketLabels,
                    datasets: [{ label: 'Liczba krów', data: buckets, backgroundColor: '#8e44ad', borderRadius: 4 }]
                },
                options: {
                    responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
                    scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } },
                    onClick: (evt, activeEls) => {
                        if (activeEls.length > 0) {
                            const idx = activeEls[0].index;
                            showListModal(`Krowy w laktacji: ${bucketLabels[idx]}`, bucketAnimals[idx]);
                        }
                    }
                }
            });
        }
    } catch(e) { console.error("Błąd wykresu laktacji:", e); }

    // --- 2. WYKRES STATUSÓW (Krowy i Jałówki) ---
    try {
        const ctxStatus = document.getElementById('statusPieChart');
        if (ctxStatus) {
            const statusBuckets = [0, 0, 0, 0, 0]; 
           const statusAnimals = [[], [], [], [], []];
            // Zmieniono etykietę na "Puste (Krowy)"
            const statusLabels = ['Cielne', 'Zasuszone', 'Do USG', 'Czeka na USG', 'Puste (Krowy)'];
            
            myHerd.forEach(a => {
                if (a.type !== 'byk') {
                    const s = getDetailedStatus(a);
                    if (a.isDriedOff) { statusBuckets[1]++; statusAnimals[1].push(a); }
                    else if (a.isPregnantConfirmed) { statusBuckets[0]++; statusAnimals[0].push(a); }
                    else if (s.category === 'usg') { statusBuckets[2]++; statusAnimals[2].push(a); }
                    else if (s.category === 'inne') { statusBuckets[3]++; statusAnimals[3].push(a); } 
                    // ✅ Warunek wpuszcza do wykresu TYLKO krowy z kategorią puste. Niekryte jałówki są ignorowane na wykresie.
                    else if (a.type === 'krowa' && s.category === 'puste') { 
                        statusBuckets[4]++; statusAnimals[4].push(a); 
                    } 
                }
            });

            if (window.myChartStatus) window.myChartStatus.destroy();
            window.myChartStatus = new Chart(ctxStatus, {
                type: 'pie',
                data: {
                    labels: statusLabels,
                    datasets: [{
                        data: statusBuckets,
                        backgroundColor: ['#27ae60', '#7f8c8d', '#f39c12', '#9b59b6', '#2980b9'] 
                    }]
                },
                options: { 
                    responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right' } },
                    onClick: (evt, activeEls) => {
                        if (activeEls.length > 0) {
                            const idx = activeEls[0].index;
                            showListModal(`Lista zwierząt: ${statusLabels[idx]}`, statusAnimals[idx]);
                        }
                    }
                }
            });
        }
    } catch(e) { console.error("Błąd wykresu statusów:", e); }

    // --- 3. WYKRES STRUKTURY STADA (Typy) ---
    try {
        const ctxType = document.getElementById('typePieChart');
        if (ctxType) {
            const typeBuckets = [0, 0, 0];
            const typeAnimals = [[], [], []];
            const typeLabels = ['Krowy', 'Jałówki', 'Byki'];

            myHerd.forEach(a => {
                if (a.type === 'krowa') { typeBuckets[0]++; typeAnimals[0].push(a); }
                else if (a.type === 'jalowka') { typeBuckets[1]++; typeAnimals[1].push(a); }
                else if (a.type === 'byk') { typeBuckets[2]++; typeAnimals[2].push(a); }
            });

            if (window.myChartType) window.myChartType.destroy();
            window.myChartType = new Chart(ctxType, {
                type: 'doughnut',
                data: {
                    labels: typeLabels,
                    datasets: [{
                        data: typeBuckets,
                        backgroundColor: ['#2e7d32', '#f39c12', '#c0392b']
                    }]
                },
                options: { 
                    responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right' } },
                    onClick: (evt, activeEls) => {
                        if (activeEls.length > 0) {
                            const idx = activeEls[0].index;
                            showListModal(`Zwierzęta typu: ${typeLabels[idx]}`, typeAnimals[idx]);
                        }
                    }
                }
            });
        }
    } catch(e) { console.error("Błąd wykresu typu:", e); }

    // --- 4. PROGNOZA WYCIELEŃ (Słupki - Najbliższe 6 miesięcy) ---
    try {
        const ctxCalving = document.getElementById('upcomingCalvingsChart');
        if (ctxCalving) {
            const monthNames = ["Sty", "Lut", "Mar", "Kwi", "Maj", "Cze", "Lip", "Sie", "Wrz", "Paź", "Lis", "Gru"];
            const upcomingMonths = [];
            const calvCounts = [0, 0, 0, 0, 0, 0];
            const calvAnimals = [[], [], [], [], [], []];
            const currentMonthIdx = today.getMonth();

            for (let i = 0; i < 6; i++) {
                upcomingMonths.push(monthNames[(currentMonthIdx + i) % 12]);
            }

            myHerd.forEach(a => {
                if (a.isPregnantConfirmed && a.lastInsemination) {
                    const insemDate = new Date(a.lastInsemination);
                    // ✅ ZABEZPIECZENIE: Sprawdź czy to jest poprawna data
                    if (!isNaN(insemDate.getTime())) {
                        const estCalv = addDays(insemDate, userSettings.gestation || 280);
                        const diffMonths = (estCalv.getFullYear() - today.getFullYear()) * 12 + (estCalv.getMonth() - today.getMonth());
                        if (diffMonths >= 0 && diffMonths < 6) {
                            calvCounts[diffMonths]++;
                            calvAnimals[diffMonths].push(a);
                        }
                    }
                }
            });

            if (window.myChartCalving) window.myChartCalving.destroy();
            window.myChartCalving = new Chart(ctxCalving, {
                type: 'bar',
                data: {
                    labels: upcomingMonths,
                    datasets: [{ label: 'Spodziewane wycielenia', data: calvCounts, backgroundColor: '#e67e22', borderRadius: 4 }]
                },
                options: {
                    responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
                    scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } },
                    onClick: (evt, activeEls) => {
                        if (activeEls.length > 0) {
                            const idx = activeEls[0].index;
                            showListModal(`Wycielenia w miesiącu: ${upcomingMonths[idx]}`, calvAnimals[idx]);
                        }
                    }
                }
            });
        }
   } catch(e) { console.error("Błąd wykresu wycieleń:", e); }

   // --- 5. WYKRES SKUTECZNOŚCI INSEMINACJI ---
    try {
        const ctxEfficiency = document.getElementById('chartInsemEfficiency');
        if (ctxEfficiency) {
            const effBuckets = [0, 0, 0, 0]; 
            const effAnimals = [[], [], [], []]; // NOWOŚĆ: Tablice z krowami dla każdego słupka
            const effLabels = ['1-2 zab.', '3-4 zab.', '5-6 zab.', '> 6 zab.'];

            myHerd.forEach(a => {
                if(a.type !== 'krowa' && a.type !== 'jalowka') return;
                
                const calvings = (a.historyCalving || []).map(c => new Date(c.date)).sort((x,y) => x - y);
                const insems = (a.historyInsemination || []).map(i => new Date(i.date)).sort((x,y) => x - y);

                let currentCount = 0;

                for (let i = 0; i < insems.length; i++) {
                    const insD = insems[i];
                    currentCount++;
                    
                    const matchingCalving = calvings.find(c => {
                        const diff = (c - insD) / (1000 * 3600 * 24);
                        return diff >= 260 && diff <= 300;
                    });
                    
                    const isCurrentPregnancy = a.isPregnantConfirmed && a.lastInsemination && insD.getTime() === new Date(a.lastInsemination).getTime();

                    if (matchingCalving || isCurrentPregnancy) {
                        if (currentCount <= 2) { effBuckets[0]++; effAnimals[0].push(a); }
                        else if (currentCount <= 4) { effBuckets[1]++; effAnimals[1].push(a); }
                        else if (currentCount <= 6) { effBuckets[2]++; effAnimals[2].push(a); }
                        else { effBuckets[3]++; effAnimals[3].push(a); }
                        currentCount = 0; 
                    }
                }
            });

            if (window.myChartEfficiency) window.myChartEfficiency.destroy();
            window.myChartEfficiency = new Chart(ctxEfficiency, {
                type: 'bar',
                data: {
                    labels: effLabels,
                    datasets: [{ 
                        label: 'Liczba uzyskanych ciąż', 
                        data: effBuckets, 
                        backgroundColor: ['#27ae60', '#f39c12', '#e67e22', '#c0392b'], 
                        borderRadius: 4 
                    }]
                },
                options: {
                    responsive: true, 
                    maintainAspectRatio: false, 
                    plugins: { legend: { display: false } },
                    scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } },
                    // NOWOŚĆ: Wykres stał się klikalny!
                    onClick: (evt, activeEls) => {
                        if (activeEls.length > 0) {
                            const idx = activeEls[0].index;
                            // Używamy globalnej funkcji modala
                            showListModal(`Ciąża z: ${effLabels[idx]}`, effAnimals[idx]);
                        }
                    }
                }
            });
        }
    } catch(e) { console.error("Błąd wykresu skuteczności inseminacji:", e); }
// --- 6. WYKRES LICZBY LAKTACJI KRÓW ---
    try {
        const ctxLactNr = document.getElementById('lactationNumberChart');
        if (ctxLactNr) {
            const lactBuckets = [0, 0, 0, 0, 0];
            const lactAnimals = [[], [], [], [], []];
            const lactLabels = ['1 lakt.', '2 lakt.', '3 lakt.', '4 lakt.', '5+ lakt.'];

            myHerd.forEach(a => {
                if (a.type !== 'krowa') return;
                const nr = getCowLactationNumber(a);
                if (nr <= 0) return;

                const idx = nr >= 5 ? 4 : (nr - 1);
                lactBuckets[idx]++;
                lactAnimals[idx].push(a);
            });

            if (window.myChartLactationNr) window.myChartLactationNr.destroy();
            window.myChartLactationNr = new Chart(ctxLactNr, {
                type: 'bar',
                data: {
                    labels: lactLabels,
                    datasets: [{
                        label: 'Liczba krów',
                        data: lactBuckets,
                        backgroundColor: ['#1abc9c', '#16a085', '#2980b9', '#8e44ad', '#d35400'],
                        borderRadius: 4
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } },
                    onClick: (evt, activeEls) => {
                        if (activeEls.length > 0) {
                            const idx = activeEls[0].index;
                            showListModal(`Krowy — ${lactLabels[idx]}`, lactAnimals[idx]);
                        }
                    }
                }
            });
        }
    } catch (e) { console.error("Błąd wykresu liczby laktacji:", e); }
} // <-- TO JEST KONIEC FUNKCJI renderStatistics()

// =====================================================================
// ✅ FUNKCJE OBSŁUGI MODALU SYNCHRONIZACJI
// =====================================================================

let selectedSyncAnimalIds = new Set();

async function openSyncManager(preselectedIds = []) {
    if (typeof populateSyncMethods === 'function') populateSyncMethods();
    
    const select = document.getElementById('syncMethodSelect');
    // Zabezpieczenie: Jeśli select nie ma wybranej żadnej wartości, wymuś pierwszą dostępną opcję
    if (select && !select.value && select.options.length > 0) {
        select.selectedIndex = 0;
    }

    document.getElementById('syncManagerModal').style.display = 'flex';
    document.getElementById('syncStartDate').valueAsDate = new Date();
    document.getElementById('syncAnimalSearch').value = '';
    
    selectedSyncAnimalIds = new Set(preselectedIds);
    switchSyncTab('new');

    // ✅ ZABEZPIECZENIE: Jeśli tablica myHerd jest jeszcze pusta (np. wolny internet na telefonie),
    // pobierz stado bezpośrednio z serwera w tej chwili, zamiast czekać na listener
    if ((!myHerd || myHerd.length === 0) && currentUser && currentUser.uid) {
        const dueList = document.getElementById('syncDueAnimalList');
        const otherList = document.getElementById('syncOtherAnimalList');
        if (dueList) dueList.innerHTML = '<div style="padding:10px; text-align:center; color:#e67e22; font-size:12px;">⏳ Pobieranie stada...</div>';
        if (otherList) otherList.innerHTML = '<div style="padding:10px; text-align:center; color:#7f8c8d; font-size:12px;">⏳ Ładowanie...</div>';
        
        try {
            const snap = await db.collection('animals').where('ownerUid', '==', currentUser.uid).get();
            myHerd = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
            generateAndRenderTasks();
        } catch (e) {
            console.error("Błąd dociągania stada w Menedżerze:", e);
        }
    }

    if ((!window.myAllTasksGlobal || window.myAllTasksGlobal.length === 0) && myHerd.length > 0) {
        generateAndRenderTasks();
    }
    
    buildSyncAnimalLists();
    renderSyncPreview();
}

function switchSyncTab(tab) {
    if (tab === 'new') {
        document.getElementById('syncNewSection').classList.remove('hidden');
        document.getElementById('syncActiveSection').classList.add('hidden');
        document.getElementById('tabSyncNew').classList.add('primary');
        document.getElementById('tabSyncNew').classList.remove('ghost');
        document.getElementById('tabSyncActive').classList.add('ghost');
        document.getElementById('tabSyncActive').classList.remove('primary');
    } else {
        document.getElementById('syncNewSection').classList.add('hidden');
        document.getElementById('syncActiveSection').classList.remove('hidden');
        document.getElementById('tabSyncActive').classList.add('primary');
        document.getElementById('tabSyncActive').classList.remove('ghost');
        document.getElementById('tabSyncNew').classList.add('ghost');
        document.getElementById('tabSyncNew').classList.remove('primary');
        renderActiveSyncs();
    }
}

function buildSyncAnimalLists() {
    const dueList = document.getElementById('syncDueAnimalList');
    const otherList = document.getElementById('syncOtherAnimalList');
    if (!dueList || !otherList) return;

    dueList.innerHTML = '';
    otherList.innerHTML = '';

    const methodSelect = document.getElementById('syncMethodSelect');
    const method = (methodSelect && methodSelect.value) ? methodSelect.value : 'g6g';
    const today = new Date(); today.setHours(0,0,0,0);

    const dueAnimalIds = new Set(
        (window.myAllTasksGlobal || [])
            .filter(t => t.type === 'sync_alert' && !t.isDone)
            .map(t => t.animalId)
    );

    const eligible = (myHerd || []).filter(a => a.type !== 'byk');
    eligible.sort((a, b) => a.tag.localeCompare(b.tag));

    let dueCount = 0;
    let otherCount = 0;

    eligible.forEach(a => {
        let ageMonths = 0;
        if (a.dob) ageMonths = (today - new Date(a.dob)) / (1000 * 60 * 60 * 24 * 30.4);
        
        if (method === 'jalowki' && a.type !== 'jalowka') return;
        if ((method === 'g6g' || method === 'ovsynch') && a.type === 'jalowka') return;
        const readyAge = (userSettings && userSettings.heiferReadyAge) ? parseInt(userSettings.heiferReadyAge, 10) : 13;
        if (a.type === 'jalowka' && ageMonths < readyAge) return;

        const status = getDetailedStatus(a);
        const tagColor = getTagColor(a);
        const tagIcon = getTagIcon(a);
        let dimInfo = '';
        if (a.type === 'krowa' && a.lastCalving) {
            const diffDays = Math.floor((today - new Date(a.lastCalving)) / (1000 * 60 * 60 * 24));
            dimInfo = ` | <span style="color:#2e7d32; font-weight:700;">DIM: ${diffDays}</span>`;
        }
        
        let subDetails = a.type.toUpperCase();
        if (a.type === 'jalowka') subDetails += ` (${Math.floor(ageMonths)} msc)`;
        if (a.location) subDetails += ` | Lok: ${a.location}`;

        const isChecked = selectedSyncAnimalIds.has(a.id) ? 'checked' : '';

        const div = document.createElement('div');
        div.className = 'sync-animal-row';
        div.dataset.tag = a.tag.toLowerCase();
        div.style.cssText = "display:flex; justify-content: space-between; align-items: center; padding: 10px 8px; border-bottom: 1px solid #eee; background: white; width: 100%; box-sizing: border-box;";
        
        div.innerHTML = `
            <div style="text-align: left; flex-grow: 1; padding-right: 10px; cursor:pointer;" onclick="openAnimalCard('${a.id}')">
                <div style="display:flex; align-items:center; gap: 8px; margin-bottom: 4px; flex-wrap: wrap;">
                    <span style="font-weight:800; font-size:15px; color:${tagColor};">${a.tag}${tagIcon}</span>
                    <span style="font-size:10px; font-weight:bold; color:${status.color}; background:${status.color}15; border: 1px solid ${status.color}33; padding:2px 6px; border-radius:4px; white-space: nowrap;">
                        ${status.text}
                    </span>
                </div>
                <div style="font-size:11px; color:#7f8c8d; line-height: 1.4;">
                    ${subDetails}${dimInfo}
                </div>
            </div>
            <input type="checkbox" class="sync-animal-cb" value="${a.id}" data-tag="${a.tag}" ${isChecked} onchange="toggleSyncAnimalCheck(this)" style="width: 24px; height: 24px; cursor: pointer; flex-shrink: 0; accent-color: #8e44ad;">
        `;

        if (dueAnimalIds.has(a.id)) {
            dueList.appendChild(div);
            dueCount++;
        } else {
            otherList.appendChild(div);
            otherCount++;
        }
    });

    if (dueCount === 0) dueList.innerHTML = '<div style="padding:10px; text-align:center; color:#999; font-size:12px;">Brak krów oczekujących na synchronizację.</div>';
    if (otherCount === 0) otherList.innerHTML = '<div style="padding:10px; text-align:center; color:#999; font-size:12px;">Brak pozostałych sztuk.</div>';

    filterSyncAnimals();
    updateSyncCount();
}
function toggleSyncAnimalCheck(cb) {
    if (cb.checked) {
        selectedSyncAnimalIds.add(cb.value);
    } else {
        selectedSyncAnimalIds.delete(cb.value);
    }
    updateSyncCount();
}

function filterSyncAnimals() {
    const searchTerm = document.getElementById('syncAnimalSearch').value.toLowerCase().trim();
    const rows = document.querySelectorAll('.sync-animal-row');
    
    rows.forEach(row => {
        const tag = row.dataset.tag;
        if (searchTerm === '' || tag.includes(searchTerm)) {
            row.style.display = 'flex';
        } else {
            row.style.display = 'none';
        }
    });
}

function updateSyncCount() {
    document.getElementById('syncAnimalCount').textContent = `${selectedSyncAnimalIds.size} wybrano`;
}

function renderSyncPreview() {
    const preview = document.getElementById('syncPreview');
    const method = document.getElementById('syncMethodSelect').value;
    const startDate = document.getElementById('syncStartDate').valueAsDate;
    
    if (!startDate) return;
    
    const protocol = getMergedProtocols()[method];
    if (!protocol) return;

    let html = `<strong>Kroki dla: ${protocol.name}</strong><ul style="margin:5px 0 0 15px; padding:0;">`;
    
    protocol.steps.forEach(step => {
        const d = addDays(startDate, step.dayOffset);
        html += `<li>${d.toLocaleDateString('pl-PL')}: <b>${step.product}</b> ${step.time}</li>`;
    });
    html += '</ul>';
    preview.innerHTML = html;
}
function startSynchronization() {
    const method = document.getElementById('syncMethodSelect').value;
    const startDate = document.getElementById('syncStartDate').value;
    
    const checkboxes = document.querySelectorAll('.sync-animal-cb:checked');
    const animalIds = Array.from(checkboxes).map(cb => cb.value);
    const animalTags = Array.from(checkboxes).map(cb => cb.dataset.tag);

    if (animalIds.length === 0) {
        alert("Wybierz przynajmniej jedno zwierzę!");
        return;
    }
    if (!startDate) {
        alert("Wybierz datę początkową!");
        return;
    }

    db.collection('synchronizacje').add({
        ownerUid: currentUser.uid,
        method: method,
        protocolName: SYNC_PROTOCOLS[method].name,
        startDate: startDate,
        animalIds: animalIds,
        animalTags: animalTags,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
    }).then(() => {
        alert("Program synchronizacji został pomyślnie uruchomiony!");
        closeModal('syncManagerModal');
    }).catch(err => alert("Błąd: " + err.message));
}

function renderActiveSyncs() {
    const list = document.getElementById('activeSyncList');
    list.innerHTML = '';
    
    // Pobieramy "dzisiaj" i brutalnie zerujemy mu godziny, minuty i sekundy (północ)
    const today = new Date();
    today.setHours(0,0,0,0);
    
    const allProtocols = getMergedProtocols(); 

    // ✅ ZAAWANSOWANE FILTROWANIE (Oporne na strefy czasowe)
    const reallyActiveSyncs = activeSynchronizations.filter(sync => {
        const protocol = allProtocols[sync.method];
        if (!protocol || !protocol.steps || protocol.steps.length === 0) return false;
        
        const maxDay = Math.max(...protocol.steps.map(s => s.dayOffset));
        
        // Pobieramy datę startu i też ją zerujemy
        const startDateObj = new Date(sync.startDate);
        startDateObj.setHours(0,0,0,0);
        
        // Dodajemy dni do zera i wyliczamy dokładną datę końca
        const lastDate = addDays(startDateObj, maxDay);
        lastDate.setHours(0,0,0,0); 
        
        // Zwróci PRAWDA (pokaże na liście), tylko jeśli dzisiaj NIE przekroczyło daty końca
        return today <= lastDate; 
    });

    if (reallyActiveSyncs.length === 0) {
        list.innerHTML = '<p style="text-align:center; color:#999;">Brak aktywnych programów.</p>';
        return;
    }

    reallyActiveSyncs.forEach(sync => {
        const start = new Date(sync.startDate).toLocaleDateString('pl-PL');
        const animals = (sync.animalTags || []).join(', ');
        const div = document.createElement('div');
        div.className = 'sync-item-card';
        div.innerHTML = `
            <div>
                <strong style="color:#8e44ad;">${sync.protocolName}</strong><br>
                <div class="details" style="font-size:12px; color:#555; margin-top:4px;">
                    Start: <b>${start}</b><br>
                    Zwierzęta: <b>${animals}</b>
                </div>
            </div>
            <button class="btn warn small" onclick="deleteSynchronization('${sync.id}')">Usuń</button>
        `;
        list.appendChild(div);
    });
}
function deleteSynchronization(syncId) {
    if (confirm("Czy usunąć ten program? Spowoduje to skasowanie wszystkich ZAPLANOWANYCH kroków (już wykonane zostaną w historii).")) {
        db.collection('synchronizacje').doc(syncId).delete()
            .then(() => renderActiveSyncs())
            .catch(err => alert("Błąd: " + err.message));
    }
}

// -----------------------------------------------------
// Obsługa potwierdzania konkretnego kroku w "Zadaniach"
// -----------------------------------------------------

function initiateSyncTaskCompletion(taskId) {
    const task = window.myAllTasksGlobal.find(t => t.id === taskId);
    if (!task) return;

    pendingSyncTaskToConfirm = task; // Zapisz do potwierdzenia
    
    document.getElementById('syncTaskTitle').textContent = task.title;
    document.getElementById('syncTaskSubtitle').textContent = `Termin podania: ${task.dueDate.toLocaleDateString('pl-PL')}`;
    document.getElementById('syncTaskDose').textContent = task.doseDetails;
    
    const animalsList = document.getElementById('syncTaskAnimals');
    animalsList.innerHTML = task.animalTags.map(tag => `<div>🐮 ${tag}</div>`).join('');

    document.getElementById('syncTaskConfirmModal').style.display = 'flex';
}

function confirmSyncTask() {
    if (!pendingSyncTaskToConfirm) return;
    const t = pendingSyncTaskToConfirm;
    
    // Sprawdzamy czy to zadanie Inseminacji
    const isInsem = t.doseDetails === 'Inseminacja' || t.title.includes('Zacielenie');

    const fakeLogId = 'temp_sync_' + Date.now();
    completedTasks.push({
        logId: fakeLogId, 
        taskId: t.id, 
        taskType: 'sync',
        animalId: 'GROUP', 
        result: `Wykonano dla ${t.animalTags.length} szt.`, 
        completedAt: { toDate: () => new Date() }
    });
    generateAndRenderTasks(); 

    db.collection('task_logs').add({
        ownerUid: currentUser.uid, 
        taskId: t.id, 
        taskType: 'sync',
        animalId: 'GROUP', 
        animalTags: t.animalTags, 
        result: "Wykonano", 
        completedAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    closeModal('syncTaskConfirmModal');
    
    if (isInsem) {
        showToast("Otwieram panel masowej inseminacji...", "info");
        openInsemModal();
        
        // Zaznacz automatycznie krowy należące do tego zadania
        setTimeout(() => {
            const checkboxes = document.querySelectorAll('.mass-insem-cb');
            const tagsToSelect = t.animalTags.map(tag => tag.toLowerCase());
            
            checkboxes.forEach(cb => {
                const row = cb.closest('.mass-insem-row');
                if (row && tagsToSelect.includes(row.dataset.tag)) {
                    cb.checked = true;
                }
            });
        }, 400); // 400ms pozwala na bezpieczne załadowanie modala insem
    } else {
        showToast("Zatwierdzono podanie leków w ramach synchronizacji!", "success");
    }
}
// ============================================================
// ✅ NOWY MODUŁ IMPORTU (6 KOLUMN + DOB + WSPÓLNA LOGIKA)
// ============================================================

// 1. Inicjalizacja tabeli
document.addEventListener('DOMContentLoaded', () => {
    const tbody = document.getElementById('importTableBody');
    if (tbody) {
        addEmptyRows(20);
        tbody.addEventListener('paste', handleImportPaste);
        tbody.addEventListener('input', handleSmartLogic);
    }
    
    // Podpięcie logiki dla pojedynczego dodawania (Moduł Pkt 3 twojego pytania)
    const inpLastInsem = document.getElementById('inpLastInsem');
    if (inpLastInsem) {
        // Usuwamy stare listenery (klonowanie)
        const newInp = inpLastInsem.cloneNode(true);
        inpLastInsem.parentNode.replaceChild(newInp, inpLastInsem);
        
        newInp.addEventListener('change', (e) => {
             const dateStr = e.target.value; // Format YYYY-MM-DD z input date
             const statusSelect = document.getElementById('inpPregStatus');
             if (dateStr && statusSelect) {
                 const result = calculateDetailedStatusFromDate(dateStr);
                 // Mapujemy wynik tekstu na wartości selecta w formularzu
                 if (result.statusText.includes('Zasuszona') || result.statusText.includes('Cielna')) {
                     statusSelect.value = 'pregnant';
                 } else if (result.statusText.includes('Do USG')) {
                     statusSelect.value = 'check';
                 } else {
                     statusSelect.value = 'negative';
                 }
                 // Alert opcjonalny, żeby użytkownik wiedział co się stało
                 // alert(`Data wskazuje na status: ${result.statusText}`);
             }
        });
    }
});

// 2. WSPÓLNA FUNKCJA LOGIKI STATUSU (Naprawiona)
function calculateDetailedStatusFromDate(dateIsoStr) {
    if (!dateIsoStr) return { statusText: "Pusta", color: "#333", isPregnant: false, isDriedOff: false, usgStatus: 'negative' };
    const today = new Date();
    const eventDate = new Date(dateIsoStr);
    const diffDays = Math.floor((today - eventDate) / (1000 * 60 * 60 * 24));
    
    const usgEnd = (typeof userSettings !== 'undefined' && userSettings.usg) ? userSettings.usg.end : 180; 
    const usgStart = (typeof userSettings !== 'undefined' && userSettings.usg) ? userSettings.usg.start : 30;

    let statusText = ""; let color = "#333"; let isPregnant = false; let isDriedOff = false; let usgStatus = 'negative';

    if (diffDays > 220) {
        statusText = "Zasuszona"; color = "#7f8c8d"; isPregnant = true; isDriedOff = true; usgStatus = 'positive';
    } else if (diffDays > usgEnd) {
        statusText = "Cielna"; color = "#27ae60"; isPregnant = true; usgStatus = 'positive';
    } else if (diffDays > usgStart) {
        statusText = "Do USG"; color = "#f39c12"; usgStatus = 'pending';
    } else {
        // ✅ POPRAWKA: Za wcześnie na USG!
        statusText = "Zacielona (<" + usgStart + " dni)"; color = "#9b59b6"; usgStatus = 'pending';
    }

    return { statusText, color, isPregnant, isDriedOff, usgStatus };
}


// 3. Funkcja dodająca puste wiersze (8 kolumn - dodana Matka)
function addEmptyRows(count = 10) {
    const tbody = document.getElementById('importTableBody');
    if (!tbody) return;
    
    for (let i = 0; i < count; i++) {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td><input type="text" class="imp-tag" placeholder="PL..."></td>
            <td><input type="text" class="imp-loc" placeholder="np. Obora 1"></td>
            <td><input type="text" class="imp-mother" placeholder="PL..."></td>
            <td><input type="text" class="imp-type" list="impTypeList" placeholder="krowa"></td>
            <td><input type="text" class="imp-dob" placeholder="DD.MM.RRRR"></td>
            <td><input type="text" class="imp-calv" placeholder="DD.MM.RRRR"></td>
            <td><input type="text" class="imp-insem" placeholder="DD.MM.RRRR"></td>
            <td><input type="text" class="imp-status" list="impStatusList" placeholder="-- automat --" onclick="this.select()"></td>
        `;
        tbody.appendChild(tr);
    }
}

// 4. Obsługa zmian w tabeli (Smart Logic)
function handleSmartLogic(e) {
    const input = e.target;
    const row = input.closest('tr');
    
    if (input.classList.contains('imp-insem')) {
        const insemStr = input.value.trim();
        const statusInput = row.querySelector('.imp-status');

        // Przeliczamy tylko jeśli status nie został ręcznie ustawiony na "Cielna" (lub inny finalny) przez usera
        // Ale zgodnie z życzeniem, chcemy być pomocni, więc jeśli pole jest puste lub ma stary automat -> nadpisz
        const parsedDate = parseDatePL(insemStr);
        
        if (parsedDate) {
            const result = calculateDetailedStatusFromDate(parsedDate);
            statusInput.value = result.statusText;
            statusInput.style.color = result.color;
            statusInput.style.fontWeight = "bold";
        }
    }
}

// 5. Inteligentne wklejanie z zachowaniem pustych komórek/wierszy
function handleImportPaste(e) {
    const targetInput = e.target;
    if (targetInput.tagName !== 'INPUT') return;

    e.preventDefault();
    const clipboardData = e.clipboardData || window.clipboardData;
    const pastedData = clipboardData.getData('Text');
    
    // ✅ POPRAWKA: Rozdzielamy na linie, ale NIE usuwamy pustych ze środka
    let rows = pastedData.split(/\r?\n/);
    
    // Usuwamy tylko OSTATNIĄ linię, jeśli jest całkowicie pusta 
    // (Excel zawsze dodaje pusty znak nowej linii na końcu kopiowanego bloku)
    if (rows.length > 0 && rows[rows.length - 1] === '') {
        rows.pop();
    }

    const targetCell = targetInput.parentElement;
    const targetRow = targetCell.parentElement;
    const startRowIndex = Array.from(targetRow.parentElement.children).indexOf(targetRow);
    const startColIndex = Array.from(targetRow.children).indexOf(targetCell);
    const tableRows = document.getElementById('importTableBody').children;

    rows.forEach((rowText, i) => {
        const rowIndex = startRowIndex + i;
        
        // Jeśli wklejasz więcej wierszy niż jest w tabeli, dodaj nowe (teraz mają 7 kolumn)
        if (rowIndex >= tableRows.length) addEmptyRows(1);
        
        const currentRow = tableRows[rowIndex];
        
        // Rozdzielamy wiersz na kolumny po znaku tabulacji (Taba)
        const cols = rowText.split('\t');

        cols.forEach((cellText, j) => {
            const colIndex = startColIndex + j;
            if (currentRow.children[colIndex]) {
                const input = currentRow.children[colIndex].querySelector('input');
                if (input) {
                    // Wpisujemy wartość. Jeśli Excel miał pustą komórkę, wpisze się pusty ciąg.
                    input.value = cellText.trim(); 
                    
                    // Wywołaj event dla daty zacielenia, żeby przeliczyć status
                    if (input.classList.contains('imp-insem')) {
                        input.dispatchEvent(new Event('input', { bubbles: true }));
                    }
                }
            }
        });
    });
}
// 6. Konwerter daty
function parseDatePL(dateStr) {
    if (!dateStr) return null;
    dateStr = dateStr.split(' ')[0].trim();
    const match = dateStr.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    if (match) {
        return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
    }
    if (dateStr.match(/^\d{4}-\d{2}-\d{2}$/)) return dateStr;
    return null;
}

// 7. Główny Import do Bazy (Z WALIDACJĄ I NAPRAWĄ WYKRESÓW)
async function processHerdImport() {
    const tbody = document.getElementById('importTableBody');
    const rows = tbody.querySelectorAll('tr');
    
    // --- 1. ETAP WALIDACJI DANYCH ---
    let hasErrors = false;
    const allowedStatuses = ['pusta', 'do usg', 'cielna', 'zasuszona', 'wycielona < 60 dni', 'zacielona', '']; // Akceptowalne statusy

    for (const row of rows) {
        const inputs = row.querySelectorAll('input');
        if (inputs.length < 8) continue;
        
        const tag = inputs[0].value.trim();
        if (tag.length < 3) continue; // Pusty wiersz - ignorujemy

        // Walidacja Dat (muszą przejść przez parseDatePL jeśli są wpisane)
        [4, 5, 6].forEach(idx => {
            const dateVal = inputs[idx].value.trim();
            if (dateVal && !parseDatePL(dateVal)) {
                inputs[idx].style.backgroundColor = '#ffcdd2'; // Czerwone tło błędu
                hasErrors = true;
            } else {
                inputs[idx].style.backgroundColor = ''; // Reset
            }
        });

        // Walidacja Statusu (Musi pasować do jakiegoś słowa z listy)
        const statusVal = inputs[7].value.trim().toLowerCase();
        const isStatusValid = allowedStatuses.some(s => statusVal.includes(s)) || statusVal === '';
        
        if (!isStatusValid) {
            inputs[7].style.backgroundColor = '#ffcdd2';
            hasErrors = true;
        } else {
            inputs[7].style.backgroundColor = '';
        }
    }

    if (hasErrors) {
        alert("❌ Wykryto błędy w danych!\n\nKomórki ze złym formatem daty lub nieprawidłowym statusem zostały zaznaczone na czerwono. Popraw je przed zapisem.");
        return; // PRZERYWAMY IMPORT!
    }

    // --- 2. ETAP ZAPISU DO BAZY ---
    let addedCount = 0;
    const batch = db.batch();

    for (const row of rows) {
        const inputs = row.querySelectorAll('input');
        if (inputs.length < 8) continue;

        // Indexy: 0=Tag, 1=Loc, 2=Mother, 3=Typ, 4=DOB, 5=Calv, 6=Insem, 7=Status
        const tag = inputs[0].value.trim();
        const locRaw = inputs[1].value.trim(); 
        const motherRaw = inputs[2].value.trim(); // ✅ KOLUMNA MATKA
        const typeRaw = inputs[3].value.trim().toLowerCase();
        const dobRaw = inputs[4].value.trim(); 
        const calvRaw = inputs[5].value.trim();
        const insemRaw = inputs[6].value.trim();
        const statusRaw = inputs[7].value.trim().toLowerCase();

        if (tag.length > 2) {
            let animalType = 'krowa';
            if (typeRaw.includes('jał') || typeRaw.includes('jal')) animalType = 'jalowka';
            else if (typeRaw.includes('byk')) animalType = 'byk';

            const dob = parseDatePL(dobRaw);
            const lastCalving = parseDatePL(calvRaw);
            const lastInsem = parseDatePL(insemRaw);
            
            let pregStatus = 'negative';
            let isPregnant = false;
            let usgStatus = 'negative';
            let isDriedOff = false;

            // Zaawansowana logika statusu
            if (statusRaw.includes('zasusz')) {
                isDriedOff = true; isPregnant = true; usgStatus = 'positive';
            } else if (statusRaw.includes('cieln') || statusRaw.includes('ciąża')) {
                isPregnant = true; usgStatus = 'positive';
            } else if (statusRaw.includes('usg') || statusRaw.includes('badani')) {
                usgStatus = 'pending';
            } else if (statusRaw.includes('zacielona')) {
                usgStatus = 'pending'; // Nowy status "Za wcześnie"
            }

            // Jeśli użytkownik nic nie wpisał, pozwól systemowi zadecydować
            if (lastInsem && !isPregnant && !isDriedOff && usgStatus === 'negative') {
                 const result = calculateDetailedStatusFromDate(lastInsem);
                 isDriedOff = result.isDriedOff;
                 isPregnant = result.isPregnant;
                 usgStatus = result.usgStatus;
            }

            const animalRef = db.collection('animals').doc();
            batch.set(animalRef, {
                ownerUid: currentUser.uid,
                tag: tag,
                location: locRaw, 
                motherTag: motherRaw, // ✅ ZAPIS MATKI
                type: animalType,
                dob: dob,       
                lastCalving: lastCalving,
                lastInsemination: lastInsem,
                isPregnantConfirmed: isPregnant,
                usgStatus: usgStatus,
                isDriedOff: isDriedOff,
                createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                
                // ✅ FIX WYKRESÓW: Te 3 linie ratują aplikację przed crashowaniem!
                historyInsemination: [],
                historyCalving: [],
                lastActivityDate: new Date().toISOString().split('T')[0]
            });
            addedCount++;

            if (addedCount % 450 === 0) await batch.commit();
        }
    }

    if (addedCount > 0) {
        await batch.commit();
        alert(`Sukces! Zaimportowano ${addedCount} sztuk.`);
        tbody.innerHTML = '';
        addEmptyRows(20);
        closeModal('importHerdModal');
    } else {
        alert("Brak danych do importu (upewnij się, że wpisałeś numery kolczyków).");
    }
}
// ✅ FUNKCJA USUWANIA KONTA (BEZ ZMIAN)
async function deleteMyAccount() {
    const confirmation = prompt("⚠️ USUWANIE KONTA ⚠️\n\nAby trwale usunąć konto i wszystkie dane stada, wpisz wielkimi literami słowo: USUŃ");
    if (confirmation !== "USUŃ") return alert("Anulowano. Kod niepoprawny.");
    try {
        const uid = currentUser.uid;
        const animalsSnap = await db.collection('animals').where('ownerUid', '==', uid).get();
        if (!animalsSnap.empty) {
            const batch = db.batch();
            animalsSnap.forEach(doc => batch.delete(doc.ref));
            await batch.commit();
        }
        await db.collection('konfiguracja').doc(currentUser.id).delete();
        const logsSnap = await db.collection('task_logs').where('ownerUid', '==', uid).get();
        if (!logsSnap.empty) {
            const batchLogs = db.batch();
            logsSnap.forEach(doc => batchLogs.delete(doc.ref));
            await batchLogs.commit();
        }
        const user = auth.currentUser;
        try { await user.delete(); } catch (e) { console.warn("Relogin required", e); }
        alert("Konto usunięte.");
        window.location.href = 'index.html';
    } catch (e) {
        console.error(e);
        alert("Błąd: " + e.message);
    }
}
// ✅ FUNKCJA: Otwórz inseminację z Karty Zwierzęcia (od razu zaznacza tę sztukę na górze listy)
function openInsemForCurrentAnimal() {
    if (!currentEditingAnimalId) return;
    const animal = myHerd.find(a => a.id === currentEditingAnimalId);
    if (!animal) return;

    closeModal('animalCardModal');
    openInsemModal(animal.id);
}
// ============================================================
// ✅ MODUŁ: ZMIANA LECZNICY (W OPCJACH)
// ============================================================

async function loadClinicsForOptions() {
    const select = document.getElementById('cfgLecznicaSelect');
    if (!select) return;

    try {
        const q = await db.collection('konfiguracja').where('Rola', '==', 'właściciel').get();
        select.innerHTML = '<option value="">-- Wybierz Lecznicę --</option>';

        const uniqueClinics = new Map();

        q.forEach(doc => {
            const data = doc.data();
            let clinicId = data['ID lecznicy'];
            const clinicName = data['Nazwa lecznicy'];

            if (clinicId && clinicName) {
                clinicId = clinicId.trim();
                if (!uniqueClinics.has(clinicId)) {
                    uniqueClinics.set(clinicId, {
                        id: clinicId,
                        name: clinicName,
                        owner: data.Nazwisko
                    });
                }
            }
        });

        // Generowanie opcji
        uniqueClinics.forEach((val) => {
            const opt = document.createElement('option');
            opt.value = val.id;
            opt.textContent = `${val.name} (${val.owner})`;
            select.appendChild(opt);
        });

        const optNone = document.createElement('option');
        optNone.value = "";
        optNone.textContent = "-- Brak / Niepowiązane --";
        select.appendChild(optNone);

        // Ustaw domyślnie obecną lecznicę usera
        if (currentUser && currentUser['ID lecznicy']) {
            select.value = currentUser['ID lecznicy'];
        }

    } catch (e) {
        console.error("Błąd ładowania lecznic w opcjach:", e);
        select.innerHTML = '<option value="">Błąd ładowania</option>';
    }
}

async function saveClinicChoice() {
    const select = document.getElementById('cfgLecznicaSelect');
    if (!select) return;

    const newClinicId = select.value;
    
    if (!confirm("Czy na pewno chcesz zmienić przypisaną lecznicę? Spowoduje to odświeżenie aplikacji i wyczyszczenie starych kart z pamięci.")) {
        return;
    }

    try {
        await db.collection('konfiguracja').doc(currentUser.id).update({
            'ID lecznicy': newClinicId
        });
        
        alert("Lecznica została zaktualizowana!");
        // Omijamy pamięć podręczną (Cache) ładując stronę z unikalnym parametrem czasu
        window.location.href = window.location.pathname + "?refresh=" + new Date().getTime();

    } catch (e) {
        console.error("Błąd zapisu lecznicy:", e);
        alert("Błąd podczas zapisu: " + e.message);
    }
}
// ============================================================
// ✅ MODUŁ: OBSŁUGA TRYBU OFFLINE I POWIADOMIEŃ
// ============================================================

// 1. Funkcja Toast (Powiadomienia - brakowało jej w kodzie!)
function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    const bgColor = type === 'success' ? '#27ae60' : (type === 'warning' ? '#f39c12' : '#333');
    
    toast.style.cssText = `
        position: fixed; bottom: 80px; left: 50%; transform: translateX(-50%);
        background: ${bgColor}; color: white; padding: 10px 20px;
        border-radius: 20px; z-index: 10000; font-size: 13px; font-weight: bold;
        box-shadow: 0 4px 10px rgba(0,0,0,0.2);
        transition: opacity 0.3s; opacity: 0; text-align: center; white-space: nowrap;
    `;
    toast.textContent = message;
    document.body.appendChild(toast);
    
    // Animacja pojawiania się i znikania
    setTimeout(() => toast.style.opacity = '1', 10);
    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

// 2. Nasłuchiwanie statusu sieci (Online / Offline)
window.addEventListener('load', () => {
    const offlineBanner = document.getElementById('offlineBanner');
    
    function updateNetworkStatus() {
        if (navigator.onLine) {
            // Połączono z internetem
            if (offlineBanner) offlineBanner.classList.add('hidden');
            showToast("🌐 Połączenie przywrócone! Zsynchronizowano dane.", "success");
        } else {
            // Brak internetu
            if (offlineBanner) offlineBanner.classList.remove('hidden');
            showToast("⚠️ Jesteś offline. Zmiany zapiszą się lokalnie.", "warning");
        }
    }

    // Podpinamy listenery pod system operacyjny/przeglądarkę
    window.addEventListener('online', updateNetworkStatus);
    window.addEventListener('offline', updateNetworkStatus);
    
    // Sprawdź status od razu przy uruchomieniu aplikacji
    if (!navigator.onLine) {
        updateNetworkStatus();
    }
});
// ============================================================
// ✅ MODUŁ: DRUKOWANIE ZADAŃ
// ============================================================

function getTaskTypeLabelPL(type) {
    const labels = {
        'usg': 'Badanie USG', 'heat': 'Powtórka Rui', 'dry': 'Zasuszenie',
        'rovac': 'Rovac', 'kexxtone': 'Kexxtone', 'calving': 'Wycielenia',
        'sync': 'Kroki Synchronizacji', 'sync_alert': 'Do synchronizacji',
        'sell_20_24': 'Sprzedaż byka (20-24m)', 'sell_24_30': 'Sprzedaż byka (>24m)'
    };
    if (labels[type]) return labels[type];
    if (type && type.startsWith('custom_')) {
        const idx = parseInt(type.split('_')[1], 10);
        if (userSettings.customRules && userSettings.customRules[idx]) {
            return userSettings.customRules[idx].label;
        }
    }
    return type || 'Inne';
}

function getTasksForCurrentTabAndAnimalType() {
    const allTasks = window.myAllTasksGlobal || [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    return allTasks.filter(t => {
        const diffDays = Math.floor((today - t.dueDate) / (1000 * 60 * 60 * 24));
        if (!t.isDone && t.isReallyOverdue && diffDays > 14) return false;

        if (currentTaskFilter === 'done' && !t.isDone) return false;
        if (currentTaskFilter === 'todo' && (t.isDone || t.isReallyOverdue)) return false;
        if (currentTaskFilter === 'overdue' && (t.isDone || !t.isReallyOverdue)) return false;
        if (currentTaskFilter === 'month') {
            const isThisMonth = t.dueDate.getMonth() === today.getMonth() && t.dueDate.getFullYear() === today.getFullYear();
            if (t.isDone || !isThisMonth) return false;
        }

        if (typeof matchesTaskAnimalType === 'function' && !matchesTaskAnimalType(t)) return false;
        return true;
    });
}

function printCurrentTaskList() {
    const availableTasks = getTasksForCurrentTabAndAnimalType();
    if (availableTasks.length === 0) {
        alert("Brak zadań do wydruku w obecnym widoku.");
        return;
    }

    const typeCounts = new Map();
    availableTasks.forEach(t => {
        typeCounts.set(t.type, (typeCounts.get(t.type) || 0) + 1);
    });

    const listEl = document.getElementById('printTasksTypesList');
    if (listEl) {
        listEl.innerHTML = '';
        typeCounts.forEach((cnt, type) => {
            const isChecked = (currentTypeFilter === 'all' || currentTypeFilter === type) ? 'checked' : '';
            const lbl = document.createElement('label');
            lbl.style.cssText = 'display:flex; align-items:center; gap:8px; cursor:pointer; font-size:13.5px; padding:4px 2px;';
            lbl.innerHTML = `
                <input type="checkbox" class="print-task-type-cb" value="${type}" ${isChecked} style="width:19px; height:19px; accent-color:#2e7d32;">
                <span><b>${getTaskTypeLabelPL(type)}</b> (${cnt})</span>
            `;
            listEl.appendChild(lbl);
        });
    }

    const sortSel = document.getElementById('printTasksSortSelect');
    if (sortSel) {
        try {
            sortSel.value = localStorage.getItem('kl_print_tasks_sort') || 'date';
        } catch (_) {}
    }

    document.getElementById('printTasksOptionsModal').style.display = 'flex';
}

function toggleAllPrintTaskTypes() {
    const cbs = Array.from(document.querySelectorAll('.print-task-type-cb'));
    const allChecked = cbs.every(cb => cb.checked);
    cbs.forEach(cb => { cb.checked = !allChecked; });
}

function executePrintSelectedTasks() {
    const selectedTypes = Array.from(document.querySelectorAll('.print-task-type-cb:checked')).map(cb => cb.value);
    if (selectedTypes.length === 0) {
        alert("Zaznacz przynajmniej jeden typ zadania do wydruku.");
        return;
    }

    const sortMode = document.getElementById('printTasksSortSelect')?.value || 'date';
    try { localStorage.setItem('kl_print_tasks_sort', sortMode); } catch (_) {}

    let tasksToPrint = getTasksForCurrentTabAndAnimalType().filter(t => selectedTypes.includes(t.type));
    if (tasksToPrint.length === 0) {
        alert("Brak zadań dla wybranych typów.");
        return;
    }

    tasksToPrint.sort((a, b) => {
        if (sortMode === 'location') {
            const locA = (myHerd.find(x => x.id === a.animalId)?.location || '').trim();
            const locB = (myHerd.find(x => x.id === b.animalId)?.location || '').trim();
            if (!locA && !locB) return a.dueDate - b.dueDate;
            if (!locA) return 1;
            if (!locB) return -1;
            const cmp = locA.localeCompare(locB, 'pl', { numeric: true, sensitivity: 'base' });
            return cmp !== 0 ? cmp : (a.dueDate - b.dueDate);
        }
        if (sortMode === 'tag') {
            return String(a.tag || '').localeCompare(String(b.tag || ''), 'pl', { numeric: true });
        }
        return a.dueDate - b.dueDate;
    });

    closeModal('printTasksOptionsModal');

const selectedNames = selectedTypes.map(getTaskTypeLabelPL).join(', ');
    const taskTitle = `Zadania: ${selectedNames}`;
    const isSingleTaskType = selectedTypes.length === 1;

    const getShortTaskLabel = (type) => {
        const shortMap = {
            'usg': 'USG',
            'heat': 'Ruja',
            'dry': 'Zasusz.',
            'rovac': 'Rovac',
            'kexxtone': 'Kexxt.',
            'calving': 'Wyciel.',
            'sync': 'Sync.',
            'sync_alert': 'Sync.',
            'sell_20_24': 'Sprz.20m',
            'sell_24_30': 'Sprz.24m'
        };
        if (shortMap[type]) return shortMap[type];
        const full = getTaskTypeLabelPL(type);
        return full.length > 10 ? full.slice(0, 9) + '.' : full;
    };

    const getShortAnimalType = (type) => {
        if (type === 'krowa') return 'K';
        if (type === 'jalowka') return 'J';
        if (type === 'byk') return 'B';
        return (type || '-').charAt(0).toUpperCase();
    };

    let rowsHTML = '';
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    tasksToPrint.forEach((t, index) => {
        if (t.isGroupTask) {
            rowsHTML += `
                <tr>
                    <td style="text-align:center;">${index + 1}</td>
                    <td colspan="9" style="background:#f9f9f9;">
                        <b>Grupowe:</b> ${t.title} — <b>Sztuki:</b> ${(t.animalTags || []).join(', ')}
                    </td>
                </tr>
            `;
            return;
        }

        const animal = myHerd.find(a => a.id === t.animalId);
        if (!animal) return;

        const shortType = getShortAnimalType(animal.type);
        const typeCellText = isSingleTaskType
            ? shortType
            : `${shortType} • ${getShortTaskLabel(t.type)}`;
        const tag = animal.tag;
        const loc = animal.location || '-';
        const insDate = animal.lastInsemination || '-';

        let calvTermin = '-';
        if (animal.lastInsemination && animal.usgStatus !== 'negative') {
            const est = addDays(new Date(animal.lastInsemination), userSettings.gestation || 280);
            calvTermin = est.toLocaleDateString('pl-PL');
        }

let dimLabel = '-';
        if (animal.type === 'krowa' && animal.lastCalving) {
            const days = Math.floor((today - new Date(animal.lastCalving)) / (1000 * 60 * 60 * 24));
            dimLabel = `${days}`;
        }

        // Nr laktacji i ilość prób krycia w obecnej laktacji
        let lactNrLabel = '-';
        let insemAttemptsLabel = '-';

        if (animal.type !== 'byk') {
            const calvingDatesSet = new Set();
            (animal.historyCalving || []).forEach(c => {
                if (c && c.date) calvingDatesSet.add(c.date);
            });
            if (animal.lastCalving) calvingDatesSet.add(animal.lastCalving);

            const sortedCalvings = Array.from(calvingDatesSet)
                .map(d => new Date(d))
                .filter(d => !isNaN(d.getTime()))
                .sort((a, b) => b - a);

           const lactNr = getCowLactationNumber(animal);
            if (lactNr > 0) {
                lactNrLabel = `${lactNr}`;
            }

            const lastCalvDate = sortedCalvings[0] || new Date(0);
            const histInsem = animal.historyInsemination || [];
            let attempts = 0;

            if (histInsem.length > 0) {
                histInsem.forEach(ins => {
                    if (ins && ins.date) {
                        const d = new Date(ins.date);
                        if (!isNaN(d.getTime()) && d >= lastCalvDate) attempts++;
                    }
                });
            } else if (animal.lastInsemination) {
                const d = new Date(animal.lastInsemination);
                if (!isNaN(d.getTime()) && d >= lastCalvDate) attempts = 1;
            }
            insemAttemptsLabel = `${attempts}`;
        }

        rowsHTML += `
            <tr>
                <td style="text-align:center;">${index + 1}</td>
                <td style="text-align:center; white-space:nowrap; font-weight:bold;">${typeCellText}</td>
                <td style="font-weight:bold; color:#2e7d32; white-space:nowrap;">${tag}</td>
                <td>${loc}</td>
                <td style="text-align:center; white-space:nowrap;">${insDate}</td>
                <td style="text-align:center; white-space:nowrap;">${calvTermin}</td>
                <td style="text-align:center; font-weight:bold;">${dimLabel}</td>
                <td style="text-align:center; font-weight:bold;">${lactNrLabel}</td>
                <td style="text-align:center; font-weight:bold;">${insemAttemptsLabel}</td>
                <td></td>
            </tr>
        `;
    });

    const printWindow = window.open('', '_blank');
    if (!printWindow) { alert('Zablokowano okno pop-up. Zezwól na wyskakujące okienka.'); return; }

    printWindow.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>Wydruk Zadań - KL-Mobile</title>
            <style>
                body { font-family: Arial, sans-serif; padding: 14px; color: #333; }
                h2 { text-align: center; margin: 0 0 4px 0; color: #2c3e50; font-size: 16px; }
                .subtitle { text-align: center; font-size: 12px; color: #666; margin: 0 0 10px 0; }
                table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 11px; }
                th, td { border: 1px solid #000; padding: 4px 5px; text-align: left; vertical-align: middle; line-height: 1.2; }
                th { background-color: #e8f5e9; text-align:center; font-weight:bold; }
                .print-btn { display: block; margin: 0 auto 12px; padding: 10px 22px; font-size: 15px; cursor: pointer; background: #2e7d32; color: white; border: none; border-radius: 8px; }
                @media print {
                    .print-btn { display: none; }
                    body { padding: 0; }
                }
            </style>
        </head>
        <body>
            <button class="print-btn" onclick="window.print()">🖨️ Kliknij tutaj, aby wydrukować</button>
            <h2>${taskTitle}</h2>
            <p class="subtitle">Gospodarstwo: ${currentUser.numer_gospodarstwa || '-'} | Stan na dzień: ${new Date().toLocaleDateString('pl-PL')} | Legenda: K – Krowa, J – Jałówka, B – Byk</p>
            <table>
                <thead>
<tr>
                        <th style="width:3%;">Lp.</th>
                        <th style="width:${isSingleTaskType ? '5%' : '11%'};">${isSingleTaskType ? 'Typ' : 'Typ / Zad.'}</th>
                        <th style="width:14%;">Nr Kolczyka</th>
                        <th style="width:11%;">Lokalizacja</th>
                        <th style="width:11%;">Ost. Zacielenie</th>
                        <th style="width:11%;">Prog. Wyciel.</th>
                        <th style="width:6%;">DIM</th>
                        <th style="width:6%;">Lakt.</th>
                        <th style="width:6%;">Próby</th>
                        <th style="width:${isSingleTaskType ? '27%' : '21%'};">Uwagi / Wynik</th>
                    </tr>
                </thead>
                <tbody>
                    ${rowsHTML}
                </tbody>
            </table>
        </body>
        </html>
    `);
    printWindow.document.close();
}

// 3. Moduł Masowej Inseminacji
let preselectedInsemAnimalId = null;

function openInsemModal(preselectId = null) { 
    preselectedInsemAnimalId = preselectId || null;
    document.getElementById('insemModal').style.display = 'flex'; 
    document.getElementById('insemDate').valueAsDate = new Date();
    const timeInput = document.getElementById('insemTime');
    if (timeInput) timeInput.value = new Date().toTimeString().slice(0,5);
    
    document.getElementById('massInsemBull').value = '';
    const searchInput = document.getElementById('insemAnimalSearch');
    if (searchInput) searchInput.value = '';
    
    // ✅ WYMUSZAMY CZYSZCZENIE LISTY PRZY KAŻDYM NOWYM OTWARCIU MODALA
    const listEl = document.getElementById('insemAnimalList');
    listEl.innerHTML = ''; 
    
    populateMassInsemAnimals();
    listEl.scrollTop = 0;
}

function populateMassInsemAnimals() {
    const list = document.getElementById('insemAnimalList');
    const searchTerm = document.getElementById('insemAnimalSearch').value.toLowerCase().trim();
    
    // --- 1. BUDOWANIE LISTY ---
    if (list.innerHTML.trim() === '') {
        const eligible = myHerd.filter(a => a.type !== 'byk');
        eligible.sort((a, b) => {
            if (preselectedInsemAnimalId) {
                if (a.id === preselectedInsemAnimalId) return -1;
                if (b.id === preselectedInsemAnimalId) return 1;
            }
            return a.tag.localeCompare(b.tag);
        });

        if(eligible.length === 0) {
            list.innerHTML = '<div style="padding:10px; color:#999; text-align:center;">Brak zwierząt do zacielenia.</div>';
            return;
        }

        eligible.forEach(a => {
            const status = getDetailedStatus(a);
            const loc = a.location || 'Brak lokalizacji'; 
            const isPreselected = (preselectedInsemAnimalId && a.id === preselectedInsemAnimalId);
            
            const div = document.createElement('div');
            div.className = 'mass-insem-row';
            div.dataset.tag = a.tag.toLowerCase();
            div.style.cssText = isPreselected
                ? "display:flex; justify-content:space-between; align-items:center; padding:10px; border:1.5px solid #2e7d32; background:#e8f5e9; border-radius:6px; margin-bottom:2px;"
                : "display:flex; justify-content:space-between; align-items:center; padding:10px; border-bottom:1px solid #eee; background:white; border-radius:4px;";
            
            div.innerHTML = `
                <div style="flex:1; cursor:pointer;" onclick="openAnimalCard('${a.id}')" title="Kliknij, aby otworzyć kartę">
                    <div style="font-weight:bold; color:${getTagColor(a.type)}; font-size: 15px;">${a.tag}</div>
                    <div style="font-size:11px; color:#555; margin-top: 2px;">📍 ${loc}</div>
                    <div style="font-size:11px; font-weight:bold; color:${status.color}; margin-top: 2px;">${status.text}</div>
                </div>
                <div style="display:flex; gap:10px; align-items:center;">
                    <input type="text" class="mass-insem-bull-input" data-id="${a.id}" list="semenList" placeholder="Nasienie" style="padding:8px; border:1px solid #ccc; border-radius:4px; width:100px; font-size:12px; background:#fff;">
                    <input type="checkbox" class="mass-insem-cb" value="${a.id}" ${isPreselected ? 'checked' : ''} style="width:26px; height:26px; accent-color:#2980b9; cursor:pointer;">
                </div>
            `;
            list.appendChild(div);
        });
    }

    // --- 2. FILTROWANIE LOKALNE ---
    // Zamiast kasować całą listę z zaznaczonymi checkboxami, po prostu ukrywamy wiersze CSS-em!
    const rows = list.querySelectorAll('.mass-insem-row');
    rows.forEach(row => {
        const tag = row.dataset.tag;
        
        // Jeśli wyszukiwarka jest pusta LUB wpisany tekst znajduje się w numerze kolczyka
        if (searchTerm === '' || tag.includes(searchTerm)) {
            row.style.display = 'flex'; // Pokaż wiersz
        } else {
            row.style.display = 'none'; // Ukryj wiersz
        }
    });
}

function applyMassSemen() {
    const globalSemen = document.getElementById('massInsemBull').value;
    if (!globalSemen) return alert("Wpisz najpierw nazwę nasienia w górnym polu!");
    
    const checkboxes = document.querySelectorAll('.mass-insem-cb');
    let appliedCount = 0;
    checkboxes.forEach(cb => {
        if (cb.checked) {
            const input = document.querySelector(`.mass-insem-bull-input[data-id="${cb.value}"]`);
            if (input) {
                input.value = globalSemen;
                appliedCount++;
            }
        }
    });
    
    if (appliedCount === 0) alert("Zaznacz ptaszkiem z prawej strony przynajmniej jedną sztukę, aby zastosować to nasienie.");
}

function submitMassInsem() {
    const date = document.getElementById('insemDate').value;
    const timeInput = document.getElementById('insemTime');
    const time = timeInput ? timeInput.value : ''; // Pobierz godzinę
    
    if (!date) return alert("Wybierz datę inseminacji!");

    const checkboxes = document.querySelectorAll('.mass-insem-cb:checked');
    if (checkboxes.length === 0) return alert("Zaznacz ptaszkiem przynajmniej jedną sztukę do zacielenia!");

    let count = 0;
    checkboxes.forEach(cb => {
        const animalId = cb.value;
        const bullInput = document.querySelector(`.mass-insem-bull-input[data-id="${animalId}"]`);
        const bull = bullInput ? bullInput.value.trim() : '';
        
        const animal = myHerd.find(a => a.id === animalId);
        if (!animal) return;

        // ✅ Dodano parametr "time" do zapisywanej historii
        const newHistory = { date: date, time: time, bull: bull, note: 'Zacielenie', added: new Date().toISOString() };
        const history = animal.historyInsemination || [];
        history.push(newHistory);

        // Wysyłamy w tło (nie blokujemy UI)
        db.collection('animals').doc(animal.id).update({
            lastInsemination: date, semen: bull, historyInsemination: history,
            isPregnantConfirmed: false, usgStatus: 'pending',
            lastActivityDate: new Date().toISOString().split('T')[0]
        }).catch(e => console.error(e));
        
        count++;
    });

    showToast(navigator.onLine ? `Zapisano zacielenie dla ${count} sztuk!` : "Zapisano offline.", navigator.onLine ? "success" : "warning");
    closeModal('insemModal');
}
// ============================================================
// ✅ MODUŁ: LISTA ZWIERZĄT DLA ZADAŃ WŁASNYCH
// ============================================================

function populateCustomTaskAnimals() {
    const list = document.getElementById('customTaskAnimalList');
    if(!list) return;
    list.innerHTML = '';
    const searchTerm = document.getElementById('customTaskAnimalSearch').value.toLowerCase();
    
    const eligible = myHerd.filter(a => {
        // Szukamy po kolczyku jeśli wpisano tekst
        if (searchTerm && !a.tag.toLowerCase().includes(searchTerm)) return false;
        return true;
    });
    
    // Sortuj alfabetycznie
    eligible.sort((a,b) => a.tag.localeCompare(b.tag));

    if(eligible.length === 0) {
        list.innerHTML = '<div style="padding:10px; color:#999; text-align:center;">Brak zwierząt.</div>';
        return;
    }

    eligible.forEach(a => {
        const status = getDetailedStatus(a);
        const div = document.createElement('div');
        div.style.cssText = "display:flex; justify-content:space-between; align-items:center; padding:8px; border-bottom:1px solid #eee; background:white; border-radius:4px;";
        
        // Zaznaczamy checkbox automatycznie, jeśli rolnik wpisał kolczyk z palca w szukajkę i znalazł
        const isChecked = searchTerm && a.tag.toLowerCase().includes(searchTerm) ? 'checked' : '';

        div.innerHTML = `
            <div style="flex:1;">
                <div style="font-weight:bold; color:#2c3e50; font-size:14px;">${a.tag}</div>
                <div style="font-size:10px; font-weight:bold; color:${status.color};">${status.text}</div>
            </div>
            <input type="checkbox" class="custom-task-cb" value="${a.tag}" ${isChecked} style="width:24px; height:24px; accent-color:#2980b9; cursor:pointer;">
        `;
        list.appendChild(div);
    });
}
// ============================================================
// ✅ MODUŁ: INSTALACJA PWA (PŁYWAJĄCY GUZIK W PANELU KLIENTA)
// ============================================================
let deferredPromptKlient;
const installBtnKlient = document.getElementById('installFloatingBtnKlient');

// Sprawdź, czy aplikacja jest już zainstalowana (tryb standalone)
const isStandaloneKlient = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

// 1. Pokaż przycisk DOMYŚLNIE zaraz po uruchomieniu, jeśli apka nie jest zainstalowana
if (!isStandaloneKlient && installBtnKlient) {
    installBtnKlient.style.display = 'flex';
}

window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPromptKlient = e;
    if (!isStandaloneKlient && installBtnKlient) {
        installBtnKlient.style.display = 'flex';
    }
});

if (installBtnKlient) {
    installBtnKlient.addEventListener('click', async () => {
        if (deferredPromptKlient) {
            // Jeśli przeglądarka nagle pozwoliła - instalujemy od razu z tego ekranu
            deferredPromptKlient.prompt();
            const { outcome } = await deferredPromptKlient.userChoice;
            deferredPromptKlient = null;
            if (outcome === 'accepted') installBtnKlient.style.display = 'none';
        } else {
            // Sprawdzamy czy użytkownik ma urządzenie od Apple (iOS/iPadOS)
            const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
            
            if (isIOS) {
                // Dla Apple okienko informacyjne z instrukcją
                alert("🍎 W systemie iOS Apple blokuje automatyczną instalację.\n\nAby zainstalować:\n1. Kliknij ikonę 'Udostępnij' (kwadrat ze strzałką w górę) na dolnym pasku przeglądarki Safari.\n2. Wybierz opcję 'Do ekranu początkowego'.");
            } else {
                // Dla Androida / PC: Logika wylogowania i przekierowania
                const msg = "Ze względów bezpieczeństwa przeglądarki, instalacja musi odbyć się z ekranu głównego.\n\nZostaniesz teraz wylogowany i przeniesiony do okna logowania, gdzie od razu pojawi się instrukcja instalacji.\n\nCzy chcesz kontynuować?";
                
              if (confirm(msg)) {
                    // Zapisujemy intencję w pamięci sesji, odpornej na wszelkie przekierowania
                    sessionStorage.setItem('pwa_install_intent', 'true');
                    if (typeof auth !== 'undefined') {
                        auth.signOut(); // System autoryzacji sam wykryje wylogowanie i przeniesie do index.html
                    } else {
                        window.location.href = 'index.html';
                    }
                }
            }
        }
    });
}

// Jeśli w międzyczasie zainstalowano aplikację - ukryj guzik
window.addEventListener('appinstalled', () => {
    if (installBtnKlient) installBtnKlient.style.display = 'none';
});

// Jeśli aplikacja jest uruchomiona w trybie pełnoekranowym (jako zainstalowana PWA) - ukryj guzik
if (isStandaloneKlient) {
    if (installBtnKlient) installBtnKlient.style.display = 'none';
}
// ============================================================
// ✅ PRZYWRÓCONE FUNKCJE: KALENDARZ WYCIELEŃ I WYKRES LAKTACJI
// ============================================================

function addDays(date, days) { 
    const r = new Date(date); 
    r.setDate(r.getDate() + days); 
    return r; 
}

function changeMonth(delta) { 
    currentCalDate.setMonth(currentCalDate.getMonth() + delta); 
    renderCalendar(currentCalDate); 
}

function renderCalendar(date) { 
    const container = document.getElementById('calendarDays');
    if (!container) return; // Zabezpieczenie przed błędem
    container.innerHTML = ''; 
    const year = date.getFullYear(); 
    const month = date.getMonth(); 
    
    const calTitle = document.getElementById('calTitle');
    if (calTitle) calTitle.textContent = date.toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' });
    
    let monthEvents = []; 
    myHerd.forEach(a => { 
        if (!a.lastInsemination || a.usgStatus === 'negative') return; 
        const est = addDays(new Date(a.lastInsemination), userSettings.gestation || 280); 
        if (est.getFullYear() === year && est.getMonth() === month) { 
            monthEvents.push({ animal: a, date: est }); 
        } 
    });
    
    monthEvents.sort((a,b) => a.date - b.date);
    renderCalendarEventsList(monthEvents, `Wycielenia: ${date.toLocaleDateString('pl-PL', { month: 'long' })}`);
    
    const calMonthCount = document.getElementById('calMonthCount');
    if (calMonthCount) calMonthCount.textContent = `+${monthEvents.length}`;
    
    const firstDay = new Date(year, month, 1).getDay(); 
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    let startOffset = firstDay === 0 ? 6 : firstDay - 1;
    
    for (let i = 0; i < startOffset; i++) container.appendChild(document.createElement('div'));
    
    for (let d = 1; d <= daysInMonth; d++) { 
        const dayDiv = document.createElement('div'); 
        dayDiv.className = 'cal-day'; 
        dayDiv.textContent = d;
        const dayEvents = monthEvents.filter(e => e.date.getDate() === d); 
        if (dayEvents.length > 0) { 
            dayDiv.classList.add('has-event'); 
            const dot = document.createElement('div');
            dot.className = 'cal-dot'; 
            dayDiv.appendChild(dot); 
            dayDiv.onclick = () => { renderCalendarEventsList(dayEvents, `Wycielenia: ${d}.${month+1}`); }; 
        } 
        const t = new Date();
        if (d === t.getDate() && month === t.getMonth() && year === t.getFullYear()) dayDiv.classList.add('today'); 
        container.appendChild(dayDiv);
    }
}

function renderCalendarEventsList(events, title) { 
    const list = document.getElementById('calEventsList'); 
    if(!list) return;
    list.innerHTML = ''; 
    const titleEl = document.getElementById('calSelectedDateTitle');
    if (titleEl) titleEl.textContent = title;
    
    if (events.length === 0) { 
        list.innerHTML = '<p style="color:#999; text-align:center;">Brak wydarzeń</p>'; 
        return;
    } 
events.forEach(e => {
        const el = document.createElement('div');
        el.className = 'card';
        el.style.padding = '10px';
        const dateStr = e.date.toLocaleDateString('pl-PL');
        const typeLabel = e.animal.type === 'jalowka' ? 'JAŁÓWKA' : (e.animal.type || 'KROWA').toUpperCase();
        const locHtml = e.animal.location
            ? `<span style="font-size:11px; color:#2980b9; font-weight:700;">📍 ${e.animal.location}</span>`
            : '';

        el.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
                <span style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                    <span>🐮 <b style="color:${getTagColor(e.animal)};">${e.animal.tag}</b></span>
                    <span style="background:#eee; color:#333; padding:1px 6px; border-radius:8px; font-size:10px; font-weight:700;">${typeLabel}</span>
                    ${locHtml}
                </span>
                <span style="font-size:11px; color:#555; font-weight:700;">${dateStr}</span>
            </div>
            <div style="font-size:11px; color:#2e7d32; margin-top:3px;">Spodziewane wycielenie</div>
        `;
        el.onclick = () => openAnimalCard(e.animal.id);
        list.appendChild(el);
    });
}

function showListModal(title, animals) {
    const modal = document.getElementById('listModal');
    const contentEl = document.getElementById('listModalContent');
    if(!modal || !contentEl) return;

    document.getElementById('listModalTitle').textContent = title;
    contentEl.innerHTML = '';
    if (animals.length === 0) {
        contentEl.innerHTML = '<p style="text-align:center; color:#999;">Brak zwierząt</p>';
        return;
    }

    const today = new Date();
    today.setHours(0,0,0,0);
    animals.forEach(a => {
        const div = document.createElement('div');
        div.className = 'card';
        div.style.padding = '10px';
        div.style.marginBottom = '10px';
        div.style.cursor = 'pointer';

        let lastActivityDateStr = a.lastInsemination || a.lastCalving || null; 
        let isInactive = false;
        
        if (lastActivityDateStr) {
            const lastActDate = new Date(lastActivityDateStr);
            const diffDays = Math.floor((today - lastActDate) / (1000 * 60 * 60 * 24));
            if (diffDays > 365) {
                isInactive = true;
            }
        }

        const statusInfo = getDetailedStatus(a);
        let detailsHtml = '';
        
        if (isInactive) {
            detailsHtml = `
                <div style="margin-top:8px; padding:8px; background:#ffebee; border:1px solid #ffcdd2; border-radius:6px; font-size:12px;">
                    <span style="color:#c0392b; font-weight:bold;">⚠️ Prawdopodobnie sprzedana (brak aktywności >365 dni)</span><br>
                    <button class="btn btn-danger small" style="margin-top:5px; padding:4px 8px; font-size:11px;" onclick="event.stopPropagation(); deleteAnimalFromList('${a.id}')">🗑️ Usuń ze stada</button>
                </div>
            `;
       } else if (a.type === 'krowa' || a.type === 'jalowka') {
            const ins = a.lastInsemination || '-';
            const loc = a.location || 'Brak lokalizacji';
            let calv = '-';
            
            // ✅ POPRAWKA: Ukrywaj datę u pustych po USG również w modalu
            if (a.lastInsemination && a.usgStatus !== 'negative') {
                const est = addDays(new Date(a.lastInsemination), userSettings.gestation || 280);
                calv = est.toLocaleDateString('pl-PL');
            }
            
            detailsHtml = `
                <div style="font-size:11px; color:#555; margin-top:5px; display:grid; grid-template-columns: 1fr 1fr; gap:5px;">
                    <span style="grid-column: span 2; color:#2980b9;">📍 Lok: <b>${loc}</b></span>
                    <span>💉 Ost. zac: <b>${ins}</b></span>
                    <span>👶 Termin: <b>${calv}</b></span>
                    <span style="grid-column: span 2; font-weight:bold; color:${statusInfo.color}; text-align:right;">${statusInfo.text}</span>
                </div>`;
        }

        div.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center;">
                <strong style="color:${getTagColor(a.type)}; font-size:16px;">${a.tag}</strong>
                <span class="badge" style="background:#eee; color:#333; padding:2px 6px; border-radius:10px; font-size:10px;">${a.type.toUpperCase()}</span>
            </div>
            ${detailsHtml}`;
        div.onclick = () => {
            closeModal('listModal'); 
            openAnimalCard(a.id);    
        };
        
        contentEl.appendChild(div);
    });
    
    modal.style.display = 'flex';
}

function deleteAnimalFromList(id) {
    if (confirm("Czy na pewno chcesz TRWALE usunąć to zwierzę ze stada?")) {
        db.collection('animals').doc(id).delete()
            .then(() => {
                alert("Zwierzę zostało usunięte.");
                closeModal('listModal'); 
            })
            .catch(error => {
                alert("Błąd podczas usuwania: " + error.message);
            });
    }
}
// =====================================================================
// ✅ KREATOR WŁASNYCH METOD SYNCHRONIZACJI
// =====================================================================

function populateSyncMethods() {
    const select = document.getElementById('syncMethodSelect');
    if (!select) return;
    
    // Zapisz aktualnie wybrany element
    const currentVal = select.value;
    select.innerHTML = '';
    
    const allProtocols = getMergedProtocols();
    
    for (const [key, protocol] of Object.entries(allProtocols)) {
        const opt = new Option(protocol.name, key);
        select.add(opt);
    }
    
    if (currentVal && allProtocols[currentVal]) {
        select.value = currentVal;
    }
}

// Uruchamiamy przy zmianie metody, żeby przeładować listy i podgląd kroków
document.getElementById('syncMethodSelect').addEventListener('change', () => {
    renderSyncPreview();
    buildSyncAnimalLists();
});

// Zmodyfikowana funkcja zapisu by wspierała własne metody
const originalStartSync = startSynchronization;
startSynchronization = function() {
    const methodKey = document.getElementById('syncMethodSelect').value;
    const allProtocols = getMergedProtocols();
    const protocolName = allProtocols[methodKey] ? allProtocols[methodKey].name : 'Nieznany program';
    
    // Podmieniamy to na żywo w obiekcie, zanim wyśle się do bazy
    SYNC_PROTOCOLS[methodKey] = allProtocols[methodKey]; 
    
    // --- AUTOMATYCZNE ODHACZANIE ZADAŃ "Wykonaj synchronizację" ---
    // Sprawdzamy, które krowy zostały zaznaczone w Menedżerze
    const checkboxes = document.querySelectorAll('.sync-animal-cb:checked');
    const animalIds = Array.from(checkboxes).map(cb => cb.value);
    const todayStr = new Date().toISOString().split('T')[0];

    animalIds.forEach(aId => {
        // Generujemy ID zadania 'sync_alert' dla dzisiejszego dnia
        const taskId = `${aId}_sync_alert_${todayStr}`;
        
        // Zapisujemy fałszywe ukończenie zadania w tle, aby od razu zniknęło z widoku "Zadań na dziś"
        const fakeLogId = 'temp_auto_' + Date.now() + Math.random();
        completedTasks.push({
            logId: fakeLogId, taskId: taskId, taskType: 'sync_alert',
            animalId: aId, result: "Rozpisano program", completedAt: { toDate: () => new Date() }
        });
        
        // Wysyłamy info o ukończeniu zadania do Firebase
        db.collection('task_logs').add({
            ownerUid: currentUser.uid, taskId: taskId, taskType: 'sync_alert',
            animalId: aId, result: "Rozpisano program", completedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
    });

    originalStartSync();
    
    // Wymuś odświeżenie zadań na głównym ekranie, by ostrzeżenia zniknęły
    setTimeout(generateAndRenderTasks, 500); 
};;

// UI Kreatora
function openCustomSyncBuilder() {
    document.getElementById('customSyncBuilderModal').style.display = 'flex';
    renderCustomSyncList();
    
    // Wyczyść formularz na nową metodę
    document.getElementById('csbName').value = '';
    document.getElementById('csbStepsContainer').innerHTML = '';
    addCustomSyncStepUI(0); // Pierwszy krok domyślnie
}

function renderCustomSyncList() {
    const list = document.getElementById('customSyncList');
    list.innerHTML = '';
    
    if (!userSettings.customSyncProtocols || userSettings.customSyncProtocols.length === 0) {
        list.innerHTML = '<p style="color:#777; font-size:12px;">Brak własnych metod. Stwórz pierwszą poniżej.</p>';
        return;
    }
    
    userSettings.customSyncProtocols.forEach((p, idx) => {
        const div = document.createElement('div');
        div.style.cssText = "display:flex; justify-content:space-between; align-items:center; padding:10px; background:#fff; border:1px solid #ccc; border-radius:8px; margin-bottom:5px;";
        div.innerHTML = `
            <strong>${p.name}</strong>
            <button class="btn warn small" style="margin:0; width:auto; padding:5px 10px;" onclick="deleteCustomSyncProtocol(${idx})">Usuń</button>
        `;
        list.appendChild(div);
    });
}

function addCustomSyncStepUI(dayOffset = '') {
    const container = document.getElementById('csbStepsContainer');
    const stepDiv = document.createElement('div');
    stepDiv.className = 'csb-step';
    stepDiv.style.cssText = "background:#fff; padding:10px; border:1px dashed #bbb; border-radius:8px; position:relative;";
    
    stepDiv.innerHTML = `
        <button class="btn-danger" style="position:absolute; top:5px; right:5px; width:25px; height:25px; padding:0; display:flex; align-items:center; justify-content:center; border-radius:4px;" onclick="this.parentElement.remove()">✕</button>
        <div style="display:grid; grid-template-columns: 1fr 1fr; gap:10px;">
            <div>
                <label style="font-size:11px;">Ile dni od startu?</label>
                <input type="number" class="csb-day" placeholder="np. 0, 7, 9..." value="${dayOffset}" style="width:100%; padding:8px; border:1px solid #ccc; border-radius:6px;">
            </div>
            <div>
                <label style="font-size:11px;">Pora dnia</label>
                <select class="csb-time" style="width:100%; padding:8px; border:1px solid #ccc; border-radius:6px;">
                    <option value="">Dowolna</option>
                    <option value="(Rano)">(Rano)</option>
                    <option value="(Wieczorem)">(Wieczorem)</option>
                </select>
            </div>
     <div style="grid-column: span 2;">
                <label style="font-size:11px;">Produkt (zastrzyk)</label>
                <input type="text" class="csb-product" placeholder="np. Receptal" style="width:100%; padding:8px; border:1px solid #ccc; border-radius:6px; box-sizing: border-box;">
            </div>
            <div style="grid-column: span 2;">
                <label style="font-size:11px;">Dawka (opcjonalnie)</label>
                <input type="text" class="csb-dose" placeholder="np. 2 ml im." style="width:100%; padding:8px; border:1px solid #ccc; border-radius:6px; box-sizing: border-box;">
            </div>
        </div>
    `;
    container.appendChild(stepDiv);
}

function saveCustomSyncProtocol() {
    const name = document.getElementById('csbName').value.trim();
    if (!name) return alert("Podaj nazwę programu!");

    const stepsUI = document.querySelectorAll('.csb-step');
    if (stepsUI.length === 0) return alert("Musisz dodać przynajmniej jeden krok!");

    const steps = [];
    let hasError = false;

    stepsUI.forEach(s => {
        const day = parseInt(s.querySelector('.csb-day').value);
        const time = s.querySelector('.csb-time').value;
        const prod = s.querySelector('.csb-product').value.trim();
        const dose = s.querySelector('.csb-dose').value.trim();

        if (isNaN(day) || !prod) hasError = true;
        
        steps.push({ dayOffset: day, time: time, product: prod, dose: dose });
    });

   if (hasError) return alert("Wypełnij poprawnie Dzień oraz Nazwę produktu we wszystkich krokach!");
    // Sortuj kroki po dniach
    steps.sort((a, b) => a.dayOffset - b.dayOffset);

    // Dodaj inseminację jeśli wpisano wartość
    const insemOffset = parseInt(document.getElementById('csbInsemOffset').value);
    if (!isNaN(insemOffset) && steps.length > 0) {
        const maxDay = steps[steps.length - 1].dayOffset;
        steps.push({ dayOffset: maxDay + insemOffset, time: '', product: 'Zacielenie', dose: 'Inseminacja' });
    }

    const newProtocol = { name: name, steps: steps };

    if (!userSettings.customSyncProtocols) userSettings.customSyncProtocols = [];
    userSettings.customSyncProtocols.push(newProtocol);

    saveConfiguration(false).then(() => {
        alert("Zapisano nowy schemat!");
        populateSyncMethods(); // Odśwież główną listę
        renderCustomSyncList(); // Odśwież listę w edytorze
        document.getElementById('csbName').value = '';
        document.getElementById('csbStepsContainer').innerHTML = '';
        addCustomSyncStepUI(0);
    });
}

function deleteCustomSyncProtocol(index) {
    if(!confirm("Usunąć ten schemat?")) return;
    
    userSettings.customSyncProtocols.splice(index, 1);
    saveConfiguration(false).then(() => {
        populateSyncMethods();
        renderCustomSyncList();
    });
}
// =====================================================================
// ✅ MODUŁ ZDJĘĆ ZWIERZĄT HD (KARTA, DODAWANIE, EDYCJA -> animal_photos)
// =====================================================================

const cowPhotosCache = {};
let activePhotoContext = 'view'; // 'view' | 'add' | 'edit'
const stagedCowPhotos = { add: undefined, edit: undefined };

function renderCowPhotoUI(photoDataUrl, isLoading = false) {
    const placeholder = document.getElementById('cowPhotoPlaceholder');
    const img = document.getElementById('cowPhotoImg');
    const actions = document.getElementById('cowPhotoActions');
    const thumbBox = document.getElementById('cowPhotoThumbBox');
    if (!placeholder || !img || !actions || !thumbBox) return;

    if (isLoading) {
        img.style.display = 'none';
        img.src = '';
        placeholder.style.display = 'block';
        placeholder.innerHTML = '⏳';
        actions.style.display = 'none';
        thumbBox.style.border = '1.5px dashed #ccc';
        return;
    }

    if (photoDataUrl) {
        img.src = photoDataUrl;
        img.style.display = 'block';
        placeholder.style.display = 'none';
        actions.style.display = 'flex';
        thumbBox.style.border = '2px solid #2e7d32';
    } else {
        img.style.display = 'none';
        img.src = '';
        placeholder.style.display = 'block';
        placeholder.innerHTML = '📷<br>Zdjęcie';
        actions.style.display = 'none';
        thumbBox.style.border = '1.5px dashed #bbb';
    }
}

function renderStagedPhotoUI(mode, dataUrl) {
    const prefix = mode === 'edit' ? 'editCowPhoto' : 'addCowPhoto';
    const img = document.getElementById(prefix + 'Img');
    const placeholder = document.getElementById(prefix + 'Placeholder');
    const removeBtn = document.getElementById(prefix + 'RemoveBtn');
    if (!img || !placeholder) return;

    if (dataUrl) {
        img.src = dataUrl;
        img.style.display = 'block';
        placeholder.style.display = 'none';
        if (removeBtn) removeBtn.style.display = 'block';
    } else {
        img.src = '';
        img.style.display = 'none';
        placeholder.style.display = 'block';
        if (removeBtn) removeBtn.style.display = 'none';
    }
}

async function loadCowPhotoThumb(animalId) {
    if (!animalId) return;
    if (Object.prototype.hasOwnProperty.call(cowPhotosCache, animalId)) {
        renderCowPhotoUI(cowPhotosCache[animalId], false);
        return;
    }

    renderCowPhotoUI(null, true);
    try {
        const doc = await db.collection('animal_photos').doc(animalId).get();
        const dataUrl = (doc.exists && doc.data() && doc.data().photoData) ? doc.data().photoData : null;
        cowPhotosCache[animalId] = dataUrl;
        if (currentEditingAnimalId === animalId) {
            renderCowPhotoUI(dataUrl, false);
            const editDiv = document.getElementById('editMode');
            if (editDiv && !editDiv.classList.contains('hidden') && stagedCowPhotos.edit === undefined) {
                renderStagedPhotoUI('edit', dataUrl || '');
            }
        }
    } catch (err) {
        console.warn("Błąd wczytywania zdjęcia:", err);
        if (currentEditingAnimalId === animalId) {
            renderCowPhotoUI(null, false);
        }
    }
}

// Kompresja wysokiej jakości (1280px, jakość 0.85) z bezpiecznym limitem < 800 KB pod dokument Firestore
function compressImageToTinyThumb(file, maxSide = 1280, quality = 0.85) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Nie udało się odczytać pliku."));
        reader.onload = (ev) => {
            const img = new Image();
            img.onerror = () => reject(new Error("Nieprawidłowy format obrazu."));
            img.onload = () => {
                let w = img.width;
                let h = img.height;
                if (w > h) {
                    if (w > maxSide) {
                        h = Math.round((h * maxSide) / w);
                        w = maxSide;
                    }
                } else if (h > maxSide) {
                    w = Math.round((w * maxSide) / h);
                    h = maxSide;
                }

                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = 'high';
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, w, h);
                ctx.drawImage(img, 0, 0, w, h);

                const encodeAt = (q) => {
                    let out = canvas.toDataURL('image/webp', q);
                    if (!out || !out.startsWith('data:image/webp')) {
                        out = canvas.toDataURL('image/jpeg', q);
                    }
                    return out;
                };

                let currentQuality = quality;
                let dataUrl = encodeAt(currentQuality);

                // Zabezpieczenie przed przekroczeniem limitu 1 MB dokumentu w Firestore
                while (dataUrl.length > 800000 && currentQuality > 0.5) {
                    currentQuality -= 0.1;
                    dataUrl = encodeAt(currentQuality);
                }

                resolve(dataUrl);
            };
            img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
    });
}

function savePhotoDocToFirestore(animalId, dataUrl) {
    if (!animalId || !currentUser) return;
    cowPhotosCache[animalId] = dataUrl;
    return db.collection('animal_photos').doc(animalId).set({
        ownerUid: currentUser.uid,
        animalId: animalId,
        photoData: dataUrl,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }).catch(err => {
        console.error("Błąd zapisu zdjęcia:", err);
        alert("Błąd zapisu zdjęcia w bazie: " + err.message);
    });
}

function triggerCowPhotoUpload() {
    const srcModal = document.getElementById('cowPhotoSourceModal');
    if (srcModal) {
        srcModal.style.display = 'flex';
    } else {
        triggerCowPhotoInput('view', 'gallery');
    }
}

function triggerCowPhotoInput(context = 'view', source = 'gallery') {
    activePhotoContext = context;
    closeModal('cowPhotoSourceModal');
    if (context === 'view') closeModal('cowPhotoPreviewModal');

    const inputId = (source === 'camera') ? 'cowCameraInput' : 'cowGalleryInput';
    const inp = document.getElementById(inputId) || document.getElementById('cowPhotoInput');
    if (inp) {
        inp.value = '';
        inp.click();
    }
}

function clearStagedPhoto(mode) {
    if (mode === 'edit') {
        stagedCowPhotos.edit = '__REMOVE__';
        renderStagedPhotoUI('edit', '');
    } else {
        stagedCowPhotos.add = undefined;
        renderStagedPhotoUI('add', '');
    }
}

async function handleCowPhotoSelect(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    const context = (event.target.id === 'cowPhotoInput') ? 'view' : activePhotoContext;

    // 1. Zdjęcie robione / wybierane podczas DODAWANIA lub EDYCJI sztuki
    if (context === 'add' || context === 'edit') {
        try {
            const hdDataUrl = await compressImageToTinyThumb(file, 1280, 0.85);
            stagedCowPhotos[context] = hdDataUrl;
            renderStagedPhotoUI(context, hdDataUrl);
        } catch (err) {
            console.error("Błąd kompresji zdjęcia:", err);
            alert("Nie udało się przetworzyć zdjęcia.");
        }
        return;
    }

    // 2. Zdjęcie robione / wybierane bezpośrednio w KARCIE zwierzęcia
    if (!currentEditingAnimalId || !currentUser) return;
    const targetId = currentEditingAnimalId;
    renderCowPhotoUI(null, true);

    try {
        const hdDataUrl = await compressImageToTinyThumb(file, 1280, 0.85);
        if (currentEditingAnimalId === targetId) {
            renderCowPhotoUI(hdDataUrl, false);
        }

        const prevImg = document.getElementById('cowPhotoPreviewLarge');
        if (prevImg && document.getElementById('cowPhotoPreviewModal')?.style.display === 'flex') {
            prevImg.src = hdDataUrl;
        }

        savePhotoDocToFirestore(targetId, hdDataUrl);
        showToast(navigator.onLine ? "Zapisano zdjęcie!" : "Zapisano offline (wyśle się w tle).", navigator.onLine ? "success" : "warning");
    } catch (err) {
        console.error("Błąd kompresji zdjęcia:", err);
        alert("Nie udało się przetworzyć zdjęcia.");
        renderCowPhotoUI(cowPhotosCache[targetId] || null, false);
    }
}

function handleCowThumbClick() {
    if (!currentEditingAnimalId) return;
    const existing = cowPhotosCache[currentEditingAnimalId];
    if (!existing) {
        triggerCowPhotoUpload();
    } else {
        const modal = document.getElementById('cowPhotoPreviewModal');
        const largeImg = document.getElementById('cowPhotoPreviewLarge');
        const titleEl = document.getElementById('cowPhotoPreviewTag');
        const animal = myHerd.find(a => a.id === currentEditingAnimalId);
        if (largeImg) largeImg.src = existing;
        if (titleEl) titleEl.textContent = animal ? animal.tag : 'Zdjęcie';
        if (modal) modal.style.display = 'flex';
    }
}

function deleteCowPhoto() {
    if (!currentEditingAnimalId) return;
    if (!confirm("Usunąć zdjęcie tej sztuki?")) return;

    const targetId = currentEditingAnimalId;
    cowPhotosCache[targetId] = null;
    renderCowPhotoUI(null, false);
    closeModal('cowPhotoPreviewModal');

    db.collection('animal_photos').doc(targetId).delete().catch(err => {
        console.warn("Błąd usuwania zdjęcia:", err);
    });
    showToast("Zdjęcie zostało usunięte.", "info");
}

// Integracja z otwieraniem modala Dodawania Zwierzęcia
const _origOpenAnimalModal = openAnimalModal;
openAnimalModal = function () {
    stagedCowPhotos.add = undefined;
    renderStagedPhotoUI('add', '');
    return _origOpenAnimalModal.apply(this, arguments);
};

// Integracja z przełączaniem trybu Edycji w Karcie Zwierzęcia
const _origToggleEditMode = toggleEditMode;
toggleEditMode = function () {
    const res = _origToggleEditMode.apply(this, arguments);
    const editDiv = document.getElementById('editMode');
    if (editDiv && !editDiv.classList.contains('hidden') && currentEditingAnimalId) {
        stagedCowPhotos.edit = undefined;
        renderStagedPhotoUI('edit', cowPhotosCache[currentEditingAnimalId] || '');
    } else {
        stagedCowPhotos.edit = undefined;
    }
    return res;
};

// Integracja z "Zapisz Zmiany" w Edycji (zapisuje do animal_photos przed odświeżeniem karty)
const _origSaveAnimalChanges = saveAnimalChanges;
saveAnimalChanges = function () {
    if (currentEditingAnimalId && stagedCowPhotos.edit !== undefined) {
        const targetId = currentEditingAnimalId;
        const pending = stagedCowPhotos.edit;
        stagedCowPhotos.edit = undefined;

        if (pending === '__REMOVE__') {
            cowPhotosCache[targetId] = null;
            db.collection('animal_photos').doc(targetId).delete().catch(err => console.warn(err));
        } else {
            savePhotoDocToFirestore(targetId, pending);
        }
    }
    return _origSaveAnimalChanges.apply(this, arguments);
};

// Integracja z formularzem "Dodaj do stada" (zapisuje zdjęcie do animal_photos dla nowo utworzonej sztuki)
document.addEventListener('DOMContentLoaded', () => {
    const animalFormEl = document.getElementById('animalForm');
    if (!animalFormEl) return;

    animalFormEl.addEventListener('submit', () => {
        if (!stagedCowPhotos.add) return;
        const photoToSave = stagedCowPhotos.add;
        const newTag = document.getElementById('inpTag')?.value?.trim();
        const existingIds = new Set((myHerd || []).map(a => a.id));

        stagedCowPhotos.add = undefined;
        renderStagedPhotoUI('add', '');
        if (!newTag) return;

        let attempts = 0;
        const timer = setInterval(() => {
            attempts++;
            const created = (myHerd || []).find(a => !existingIds.has(a.id) && a.tag === newTag);
            if (created && created.id) {
                clearInterval(timer);
                savePhotoDocToFirestore(created.id, photoToSave);
            } else if (attempts >= 25) {
                clearInterval(timer);
            }
        }, 200);
    }, true);
});
// =====================================================================
// ✅ MODUŁ: LICENCJE, PŁATNOŚCI ORAZ BLOKADA KONTA KLIENTA
// =====================================================================

let clientLockUnsubscribe = null;

function showClientBlockedOverlay(reasonText = '') {
    // Ukryj zawartość aplikacji, jeśli była wcześniej otwarta
    document.querySelectorAll('.section, .modal').forEach(el => { el.style.display = 'none'; });

    let overlay = document.getElementById('clientAccountBlockedOverlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'clientAccountBlockedOverlay';
        overlay.style.cssText = 'position:fixed; inset:0; z-index:2147483647; background:#f4f7f6; display:flex; align-items:center; justify-content:center; padding:20px; box-sizing:border-box; font-family:inherit;';
        document.body.appendChild(overlay);
    }

    const safeReason = String(reasonText || '').replace(/</g, '&lt;').replace(/>/g, '&gt;').trim();

    overlay.innerHTML = `
        <div style="background:#fff; max-width:400px; width:100%; border-radius:16px; padding:28px 22px; text-align:center; box-shadow:0 10px 30px rgba(0,0,0,0.12); border-top:6px solid #c0392b;">
            <div style="font-size:52px; line-height:1; margin-bottom:12px;">🔒</div>
            <h2 style="margin:0 0 10px 0; color:#c0392b; font-size:21px; font-weight:900;">Konto zostało zablokowane</h2>
            <p style="margin:0 0 14px 0; color:#444; font-size:14.5px; line-height:1.5;">
                Dostęp do Twojego Panelu Hodowcy został tymczasowo wstrzymany przez lecznicę weterynaryjną.
            </p>
            ${safeReason ? `
                <div style="background:#fff5f5; border:1px solid #f5b7b1; color:#922b21; padding:10px 12px; border-radius:10px; font-size:13.5px; font-weight:700; margin-bottom:16px;">
                    Powód: ${safeReason}
                </div>
            ` : ''}
            <p style="margin:0 0 20px 0; color:#666; font-size:13px; line-height:1.45;">
                Skontaktuj się ze swoim lekarzem weterynarii w celu odblokowania konta. Twoje dane oraz historia stada są bezpieczne.
            </p>
            <button type="button" id="blockedLogoutBtn" style="width:100%; padding:13px; border:none; border-radius:10px; background:#c0392b; color:#fff; font-size:15px; font-weight:800; cursor:pointer;">
                🚪 Wyloguj się
            </button>
        </div>
    `;

    document.getElementById('blockedLogoutBtn')?.addEventListener('click', async () => {
        if (clientLockUnsubscribe) { clientLockUnsubscribe(); clientLockUnsubscribe = null; }
        await auth.signOut();
        window.location.href = 'index.html';
    });
}

function watchClientAccountLockState(docId, wasBlockedInitially) {
    if (!docId) return;
    if (clientLockUnsubscribe) clientLockUnsubscribe();

    let lockedNow = Boolean(wasBlockedInitially);
    clientLockUnsubscribe = db.collection('konfiguracja').doc(docId).onSnapshot(snap => {
        if (!snap.exists) return;
        const d = snap.data();
        if (currentUser) {
            currentUser.licencjaWaznaDo = d.licencjaWaznaDo || '';
            currentUser.statusPlatnosci = d.statusPlatnosci || '';
            currentUser.kontoZablokowane = Boolean(d.kontoZablokowane);
            currentUser.powodBlokady = d.powodBlokady || '';
        }

        if (d.kontoZablokowane === true) {
            lockedNow = true;
            showClientBlockedOverlay(d.powodBlokady);
        } else if (lockedNow && !d.kontoZablokowane) {
            // Lekarz właśnie odblokował konto -> automatycznie przeładuj panel klienta
            window.location.reload();
        } else {
            renderLicenseBanner();
        }
    }, err => console.warn("Nasłuch licencji:", err));
}

function canManageClientLicense() {
    return ['administrator', 'właściciel', 'pracownik'].includes(window.viewerRole);
}

function formatLicenseDatePL(isoStr) {
    if (!isoStr) return '---';
    const parts = String(isoStr).split('-');
    if (parts.length === 3) return `${parts[2]}.${parts[1]}.${parts[0]}`;
    return isoStr;
}

function renderLicenseBanner() {
    const box = document.getElementById('licenseStatusBox');
    const content = document.getElementById('licenseStatusContent');
    const editBtn = document.getElementById('btnEditLicenseAdmin');
    if (!box || !content || !currentUser) return;

    const canEdit = canManageClientLicense();
    if (editBtn) editBtn.style.display = canEdit ? 'inline-block' : 'none';

    const validUntil = currentUser.licencjaWaznaDo || '';
    const payStatus = currentUser.statusPlatnosci || '';
    const isBlocked = currentUser.kontoZablokowane === true;

    if (!validUntil && !payStatus && !isBlocked) {
        if (canEdit) {
            box.style.display = 'flex';
            box.style.borderLeftColor = '#7f8c8d';
            box.style.background = '#fff';
            content.innerHTML = `<span style="color:#666;">🛡️ Brak ustawionej daty ważności licencji dla tego klienta.</span>`;
        } else {
            box.style.display = 'none';
        }
        return;
    }

    const now = new Date();
    const todayISO = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    let daysLeft = 999;
    if (validUntil) {
        const dEnd = new Date(validUntil);
        const dNow = new Date(todayISO);
        daysLeft = Math.floor((dEnd - dNow) / (1000 * 60 * 60 * 24));
    }

    let accentColor = '#27ae60';
    let bgColor = '#ffffff';
    let statusBadgeBg = '#e8f5e9';

    if (isBlocked || (validUntil && daysLeft < 0) || payStatus === 'Nieopłacone') {
        accentColor = '#c0392b';
        bgColor = '#fff5f5';
        statusBadgeBg = '#fdecea';
    } else if ((validUntil && daysLeft <= 14) || payStatus === 'Oczekuje na płatność' || payStatus === 'Okres próbny') {
        accentColor = '#e67e22';
        bgColor = '#fffaf2';
        statusBadgeBg = '#fff3e0';
    }

    box.style.display = 'flex';
    box.style.borderLeftColor = accentColor;
    box.style.background = bgColor;

    const dateLabel = validUntil ? `<b>${formatLicenseDatePL(validUntil)}</b>` : '<b>Bezterminowo</b>';
    const statusLabel = payStatus || 'Brak statusu';
    const blockedBannerLine = isBlocked
        ? `<div style="margin-bottom:4px;"><span style="display:inline-block; background:#c0392b; color:#fff; padding:2px 8px; border-radius:6px; font-weight:800; font-size:12px;">🔒 KONTO KLIENTA ZABLOKOWANE</span>${currentUser.powodBlokady ? ` <small style="color:#922b21; font-weight:700;">(${currentUser.powodBlokady})</small>` : ''}</div>`
        : '';

    content.innerHTML = `
        ${blockedBannerLine}
        <div>🛡️ Aplikacja ważna do: ${dateLabel}</div>
        <div style="margin-top:3px;">Status płatności: <span style="display:inline-block; background:${statusBadgeBg}; color:${accentColor}; padding:1px 8px; border-radius:6px; font-weight:800; font-size:12px;">${statusLabel}</span></div>
    `;
}

function ensureLockControlsInLicenseModal() {
    const modal = document.getElementById('licenseEditModal');
    if (!modal || document.getElementById('licModalBlockWrap')) return;
    const statusSelect = document.getElementById('licPaymentStatusSelect');
    const targetParent = statusSelect?.closest('.form-row');
    if (!targetParent) return;

    const wrap = document.createElement('div');
    wrap.id = 'licModalBlockWrap';
    wrap.style.cssText = 'margin-top:12px; padding:10px; border-radius:8px; background:#fff5f5; border:1px solid #f5b7b1;';
    wrap.innerHTML = `
        <label style="display:flex; align-items:center; gap:8px; font-weight:800; color:#c0392b; font-size:13.5px; cursor:pointer; margin:0;">
            <input type="checkbox" id="licModalBlockedCb" style="width:18px; height:18px; accent-color:#c0392b;">
            🔒 Zablokuj konto klienta
        </label>
        <input type="text" id="licModalBlockReason" placeholder="Powód blokady (opcjonalnie)..." style="display:none; width:100%; margin-top:8px; padding:7px 9px; font-size:13px; border:1px solid #e6b0aa; border-radius:6px; box-sizing:border-box; background:#fff;">
    `;
    targetParent.insertAdjacentElement('afterend', wrap);

    const cb = wrap.querySelector('#licModalBlockedCb');
    const reasonInp = wrap.querySelector('#licModalBlockReason');
    cb.addEventListener('change', () => {
        reasonInp.style.display = cb.checked ? 'block' : 'none';
    });
}

function openLicenseEditModal() {
    if (!canManageClientLicense()) return;
    ensureLockControlsInLicenseModal();

    const dateInp = document.getElementById('licValidUntilInput');
    const statusSel = document.getElementById('licPaymentStatusSelect');
    const blockCb = document.getElementById('licModalBlockedCb');
    const reasonInp = document.getElementById('licModalBlockReason');

    if (dateInp) dateInp.value = currentUser.licencjaWaznaDo || '';
    if (statusSel) statusSel.value = currentUser.statusPlatnosci || 'Opłacone';
    if (blockCb) blockCb.checked = Boolean(currentUser.kontoZablokowane);
    if (reasonInp) {
        reasonInp.value = currentUser.powodBlokady || '';
        reasonInp.style.display = currentUser.kontoZablokowane ? 'block' : 'none';
    }

    document.getElementById('licenseEditModal').style.display = 'flex';
}

function shiftLicenseDateMonths(monthsToAdd) {
    const dateInp = document.getElementById('licValidUntilInput');
    const statusSel = document.getElementById('licPaymentStatusSelect');
    const blockCb = document.getElementById('licModalBlockedCb');
    const reasonInp = document.getElementById('licModalBlockReason');
    if (!dateInp) return;

    const now = new Date();
    let baseDate = now;
    if (dateInp.value) {
        const parsed = new Date(dateInp.value);
        if (!isNaN(parsed.getTime()) && parsed > now) {
            baseDate = parsed;
        }
    }
    baseDate.setMonth(baseDate.getMonth() + monthsToAdd);
    const yyyy = baseDate.getFullYear();
    const mm = String(baseDate.getMonth() + 1).padStart(2, '0');
    const dd = String(baseDate.getDate()).padStart(2, '0');
    dateInp.value = `${yyyy}-${mm}-${dd}`;
    if (statusSel) statusSel.value = 'Opłacone';
    if (blockCb) blockCb.checked = false;
    if (reasonInp) reasonInp.style.display = 'none';
}

async function saveClientLicenseData() {
    if (!canManageClientLicense() || !currentUser || !currentUser.id) return;
    const validUntil = document.getElementById('licValidUntilInput')?.value || '';
    const payStatus = document.getElementById('licPaymentStatusSelect')?.value || 'Opłacone';
    const isBlocked = Boolean(document.getElementById('licModalBlockedCb')?.checked);
    const blockReason = isBlocked ? (document.getElementById('licModalBlockReason')?.value || '').trim() : '';

    try {
        await db.collection('konfiguracja').doc(currentUser.id).update({
            licencjaWaznaDo: validUntil,
            statusPlatnosci: payStatus,
            kontoZablokowane: isBlocked,
            powodBlokady: blockReason
        });
        currentUser.licencjaWaznaDo = validUntil;
        currentUser.statusPlatnosci = payStatus;
        currentUser.kontoZablokowane = isBlocked;
        currentUser.powodBlokady = blockReason;
        renderLicenseBanner();
        closeModal('licenseEditModal');
        showToast(isBlocked ? "Zapisano i zablokowano konto klienta!" : "Zapisano dane licencji klienta!", "success");
    } catch (err) {
        console.error("Błąd zapisu licencji:", err);
        alert("Błąd zapisu licencji: " + err.message);
    }
}
// =========================================================================
// ✅ MODUŁ: NR SIEDZIBY STADA, SZYBKA EDYCJA CAŁEGO STADA ORAZ PASZPORT BYDŁA
// =========================================================================

const ARIMR_BREED_NAMES = {
    'HO': 'Polska Holsztyńsko-Fryzyjska (HO)',
    'RW': 'Polska Holsztyńsko-Fryzyjska odm. czerwono-biała (RW)',
    'PHF': 'Polska Holsztyńsko-Fryzyjska (PHF)',
    'MM': 'Mieszaniec mięsny (MM)',
    'MS': 'Mieszaniec ogólnoużytkowy (MS)',
    'SM': 'Simentalska (SM)',
    'LM': 'Limousine (LM)',
    'CH': 'Charolaise (CH)',
    'AN': 'Angus (AN)',
    'HH': 'Hereford (HH)',
    'BB': 'Belgijska Biało-Błękitna (BB)',
    'BD': 'Blonde d\'Aquitaine (BD)',
    'PI': 'Piemontese (PI)',
    'SL': 'Salers (SL)',
    'MO': 'Montbeliarde (MO)',
    'JE': 'Jersey (JE)',
    'BS': 'Brown Swiss (BS)',
    'NR': 'Norweska Czerwona (NR)',
    'RP': 'Polska Czerwona (RP)',
    'ZB': 'Polska Czarno-Biała (ZB)',
    'BG': 'Białogrzbieta (BG)'
};

function escHtmlSafe(val) {
    return String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function isoToPLDate(isoStr) {
    if (!isoStr) return '';
    const m = String(isoStr).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return `${m[3]}.${m[2]}.${m[1]}`;
    return String(isoStr).trim();
}

function getDefaultUserHerdNumber() {
    if (currentUser && currentUser.numer_gospodarstwa) {
        const first = String(currentUser.numer_gospodarstwa).split(',')[0].trim();
        if (first) return first.toUpperCase();
    }
    const fromExisting = (myHerd || []).find(a => a.herdNumber && String(a.herdNumber).trim());
    return fromExisting ? String(fromExisting.herdNumber).trim().toUpperCase() : '';
}

function refreshHerdNumberDatalist() {
    const dl = document.getElementById('herdNumberList');
    if (!dl) return;
    const nums = new Set();
    if (currentUser && currentUser.numer_gospodarstwa) {
        String(currentUser.numer_gospodarstwa).split(',').forEach(s => {
            const clean = s.trim().toUpperCase();
            if (clean) nums.add(clean);
        });
    }
    (myHerd || []).forEach(a => {
        if (a.herdNumber) {
            const clean = String(a.herdNumber).trim().toUpperCase();
            if (clean) nums.add(clean);
        }
    });
    dl.innerHTML = '';
    nums.forEach(n => {
        const opt = document.createElement('option');
        opt.value = n;
        dl.appendChild(opt);
    });
}

// --- 1. INTEGRACJA Z ISTNIEJĄCYMI FUNKCJAMI KARTY I DODAWANIA SZTUKI ---

// Aktualizacja listy podpowiedzi numerów siedzib stada
if (typeof populateLists === 'function') {
    const _basePopulateLists = populateLists;
    populateLists = function () {
        const res = _basePopulateLists.apply(this, arguments);
        refreshHerdNumberDatalist();
        return res;
    };
}

// Domyślne podpowiedzenie numeru siedziby stada przy otwieraniu "Dodaj Zwierzę"
if (typeof openAnimalModal === 'function') {
    const _baseOpenAnimalModalForHerd = openAnimalModal;
    openAnimalModal = function () {
        const res = _baseOpenAnimalModalForHerd.apply(this, arguments);
        refreshHerdNumberDatalist();
        const herdInp = document.getElementById('inpHerdNumber');
        const breedInp = document.getElementById('inpBreed');
        if (herdInp) herdInp.value = getDefaultUserHerdNumber();
        if (breedInp) breedInp.value = '';
        return res;
    };
}

// Przechwycenie pól Nr Siedziby Stada i Rasy podczas dodawania pojedynczej sztuki (100% zgodne z offline)
let _stagedNewAnimalFields = null;
document.addEventListener('DOMContentLoaded', () => {
    const af = document.getElementById('animalForm');
    if (af) {
        af.addEventListener('submit', () => {
            _stagedNewAnimalFields = {
                herdNumber: (document.getElementById('inpHerdNumber')?.value || '').trim().toUpperCase(),
                breed: (document.getElementById('inpBreed')?.value || '').trim().toUpperCase()
            };
        }, true);
    }
});

if (typeof firebase !== 'undefined' && firebase.firestore) {
    const _origFirestoreAdd = firebase.firestore.CollectionReference.prototype.add;
    firebase.firestore.CollectionReference.prototype.add = function (data) {
        if (this.id === 'animals' && _stagedNewAnimalFields && data && typeof data === 'object') {
            data.herdNumber = _stagedNewAnimalFields.herdNumber || '';
            data.breed = _stagedNewAnimalFields.breed || '';
            _stagedNewAnimalFields = null;
        }
        return _origFirestoreAdd.call(this, data);
    };
}

// Wyświetlanie Nr Siedziby Stada i Rasy w Karcie Zwierzęcia (#viewMode i #editMode)
if (typeof openAnimalCard === 'function') {
    const _baseOpenAnimalCardForHerd = openAnimalCard;
    openAnimalCard = async function (id) {
        await _baseOpenAnimalCardForHerd.apply(this, arguments);
        const animal = (myHerd || []).find(a => a.id === id);
        if (!animal) return;

        refreshHerdNumberDatalist();

        const cardHerdEl = document.getElementById('cardHerdNumber');
        if (cardHerdEl) {
            cardHerdEl.textContent = animal.herdNumber || 'Brak danych';
            cardHerdEl.style.color = animal.herdNumber ? '#1565c0' : '#888';
        }

        const cardBreedEl = document.getElementById('cardBreedBadge');
        if (cardBreedEl) {
            cardBreedEl.textContent = animal.breed ? `• Rasa: ${animal.breed}` : '';
        }

        const editHerdEl = document.getElementById('editHerdNumber');
        if (editHerdEl) editHerdEl.value = animal.herdNumber || '';

        const editBreedEl = document.getElementById('editBreed');
        if (editBreedEl) editBreedEl.value = animal.breed || '';
    };
}

// Zapis Nr Siedziby Stada i Rasy w Edycji Karty Zwierzęcia
if (typeof saveAnimalChanges === 'function') {
    const _baseSaveAnimalChangesForHerd = saveAnimalChanges;
    saveAnimalChanges = function () {
        if (currentEditingAnimalId) {
            const herdVal = (document.getElementById('editHerdNumber')?.value || '').trim().toUpperCase();
            const breedVal = (document.getElementById('editBreed')?.value || '').trim().toUpperCase();

            const localRef = (myHerd || []).find(a => a.id === currentEditingAnimalId);
            if (localRef) {
                localRef.herdNumber = herdVal;
                localRef.breed = breedVal;
            }
            db.collection('animals').doc(currentEditingAnimalId).update({
                herdNumber: herdVal,
                breed: breedVal
            }).catch(err => console.error("Błąd zapisu nr siedziby/rasy:", err));
        }
        return _baseSaveAnimalChangesForHerd.apply(this, arguments);
    };
}

// Uwzględnienie Nr Siedziby Stada na wydruku listy stada (🖨️ Drukuj)
printHerdList = function () {
    if (!window.currentVisibleHerd || window.currentVisibleHerd.length === 0) {
        alert("Brak zwierząt do wydruku. Zmień filtry.");
        return;
    }

    let rowsHTML = '';
    window.currentVisibleHerd.forEach((a, index) => {
        const typ = (a.type || '').toUpperCase();
        const dob = a.dob ? new Date(a.dob).toLocaleDateString('pl-PL') : '-';
        const herdNum = a.herdNumber || '-';
        const loc = a.location || '-';
        const statusInfo = getDetailedStatus(a);

        rowsHTML += `
            <tr>
                <td style="text-align:center;">${index + 1}</td>
                <td>${escHtmlSafe(typ)}</td>
                <td style="font-weight:bold; color:${getTagColor(a)};">${escHtmlSafe(a.tag)}</td>
                <td style="text-align:center;">${escHtmlSafe(herdNum)}</td>
                <td style="text-align:center;">${escHtmlSafe(dob)}</td>
                <td>${escHtmlSafe(loc)}</td>
                <td style="font-weight:bold; color:${statusInfo.color};">${escHtmlSafe(statusInfo.text)}</td>
            </tr>
        `;
    });

    const printWindow = window.open('', '_blank');
    if (!printWindow) { alert('Zablokowano okienko. Zezwól na wyskakujące okienka.'); return; }

    printWindow.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="utf-8">
            <title>Wydruk Stada</title>
            <style>
                body { font-family: Arial, sans-serif; padding: 20px; color: #333; }
                h2 { text-align: center; margin-bottom: 5px; }
                table { width: 100%; border-collapse: collapse; margin-top: 20px; font-size: 12.5px; }
                th, td { border: 1px solid #000; padding: 7px; text-align: left; vertical-align:middle; }
                th { background-color: #e8f5e9; text-align:center; }
                .print-btn { display: block; margin: 0 auto 20px; padding: 12px 24px; font-size: 16px; cursor: pointer; background: #2e7d32; color: white; border: none; border-radius: 8px; }
                @media print { .print-btn { display: none; } body { padding: 0; } }
            </style>
        </head>
        <body>
            <button class="print-btn" onclick="window.print()">🖨️ Kliknij tutaj, aby wydrukować</button>
            <h2>Lista Zwierząt (Stado)</h2>
            <p style="text-align:center; color:#777; margin-top:0;">Gospodarstwo: ${escHtmlSafe(currentUser?.numer_gospodarstwa || '-')} | Stan na: ${new Date().toLocaleDateString('pl-PL')}</p>
            <table>
                <thead>
                    <tr>
                        <th style="width:4%;">Lp.</th>
                        <th style="width:9%;">Typ</th>
                        <th style="width:18%;">Nr Kolczyka</th>
                        <th style="width:17%;">Nr Siedziby Stada</th>
                        <th style="width:12%;">Data Urodzenia</th>
                        <th style="width:15%;">Lokalizacja</th>
                        <th style="width:25%;">Status</th>
                    </tr>
                </thead>
                <tbody>${rowsHTML}</tbody>
            </table>
        </body>
        </html>
    `);
    printWindow.document.close();
};

// --- 2. ROZSZERZONY IMPORT Z EXCELA (9 KOLUMN Z NR SIEDZIBY STADA) ---

addEmptyRows = function (count = 10) {
    const tbody = document.getElementById('importTableBody');
    if (!tbody) return;
    const defHerd = getDefaultUserHerdNumber();

    for (let i = 0; i < count; i++) {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td><input type="text" class="imp-tag" placeholder="PL..."></td>
            <td><input type="text" class="imp-herd-num" list="herdNumberList" placeholder="${escHtmlSafe(defHerd || 'PL...')}"></td>
            <td><input type="text" class="imp-loc" placeholder="np. Obora 1"></td>
            <td><input type="text" class="imp-mother" placeholder="PL..."></td>
            <td><input type="text" class="imp-type" list="impTypeList" placeholder="krowa"></td>
            <td><input type="text" class="imp-dob" placeholder="DD.MM.RRRR"></td>
            <td><input type="text" class="imp-calv" placeholder="DD.MM.RRRR"></td>
            <td><input type="text" class="imp-insem" placeholder="DD.MM.RRRR"></td>
            <td><input type="text" class="imp-status" list="impStatusList" placeholder="-- automat --" onclick="this.select()"></td>
        `;
        tbody.appendChild(tr);
    }
};

function fillBulkHerdNumberInImport() {
    const val = (document.getElementById('impBulkHerdNumber')?.value || '').trim().toUpperCase();
    if (!val) return alert("Wpisz najpierw numer siedziby stada w polu obok!");
    const rows = document.querySelectorAll('#importTableBody tr');
    let count = 0;
    rows.forEach(r => {
        const tag = r.querySelector('.imp-tag')?.value?.trim();
        const herdInp = r.querySelector('.imp-herd-num');
        if (tag && herdInp) {
            herdInp.value = val;
            count++;
        }
    });
    if (count === 0) {
        alert("Najpierw wpisz lub wklej numery kolczyków w tabeli poniżej.");
    } else {
        showToast(`Wpisano nr siedziby dla ${count} wierszy.`, "success");
    }
}

processHerdImport = async function () {
    const tbody = document.getElementById('importTableBody');
    if (!tbody) return;
    const rows = tbody.querySelectorAll('tr');

    let hasErrors = false;
    const allowedStatuses = ['pusta', 'do usg', 'cielna', 'zasuszona', 'wycielona < 60 dni', 'zacielona', ''];

    for (const row of rows) {
        const tagInp = row.querySelector('.imp-tag');
        if (!tagInp) continue;
        const tag = tagInp.value.trim();
        if (tag.length < 3) continue;

        ['.imp-dob', '.imp-calv', '.imp-insem'].forEach(sel => {
            const inp = row.querySelector(sel);
            if (!inp) return;
            const dVal = inp.value.trim();
            if (dVal && !parseDatePL(dVal)) {
                inp.style.backgroundColor = '#ffcdd2';
                hasErrors = true;
            } else {
                inp.style.backgroundColor = '';
            }
        });

        const statusInp = row.querySelector('.imp-status');
        if (statusInp) {
            const statusVal = statusInp.value.trim().toLowerCase();
            const isStatusValid = allowedStatuses.some(s => s && statusVal.includes(s)) || statusVal === '';
            if (!isStatusValid) {
                statusInp.style.backgroundColor = '#ffcdd2';
                hasErrors = true;
            } else {
                statusInp.style.backgroundColor = '';
            }
        }
    }

    if (hasErrors) {
        alert("❌ Wykryto błędy w danych!\n\nKomórki ze złym formatem daty lub nieprawidłowym statusem zostały zaznaczone na czerwono. Popraw je przed zapisem.");
        return;
    }

    let addedCount = 0;
    let batch = db.batch();
    let opsInBatch = 0;

    for (const row of rows) {
        const tag = (row.querySelector('.imp-tag')?.value || '').trim();
        if (tag.length < 3) continue;

        const herdNum = (row.querySelector('.imp-herd-num')?.value || '').trim().toUpperCase();
        const locRaw = (row.querySelector('.imp-loc')?.value || '').trim();
        const motherRaw = (row.querySelector('.imp-mother')?.value || '').trim();
        const typeRaw = (row.querySelector('.imp-type')?.value || '').trim().toLowerCase();
        const dobRaw = (row.querySelector('.imp-dob')?.value || '').trim();
        const calvRaw = (row.querySelector('.imp-calv')?.value || '').trim();
        const insemRaw = (row.querySelector('.imp-insem')?.value || '').trim();
        const statusRaw = (row.querySelector('.imp-status')?.value || '').trim().toLowerCase();

        let animalType = 'krowa';
        if (typeRaw.includes('jał') || typeRaw.includes('jal')) animalType = 'jalowka';
        else if (typeRaw.includes('byk')) animalType = 'byk';

        const dob = parseDatePL(dobRaw);
        const lastCalving = animalType === 'byk' ? null : parseDatePL(calvRaw);
        const lastInsem = animalType === 'byk' ? null : parseDatePL(insemRaw);

        if (animalType === 'jalowka' && lastCalving) animalType = 'krowa';

        let isPregnant = false;
        let usgStatus = 'negative';
        let isDriedOff = false;

        if (animalType !== 'byk') {
            if (statusRaw.includes('zasusz')) {
                isDriedOff = true; isPregnant = true; usgStatus = 'positive';
            } else if (statusRaw.includes('cieln') || statusRaw.includes('ciąża')) {
                isPregnant = true; usgStatus = 'positive';
            } else if (statusRaw.includes('usg') || statusRaw.includes('badani') || statusRaw.includes('zacielona')) {
                usgStatus = 'pending';
            }

            if (lastInsem && !isPregnant && !isDriedOff && usgStatus === 'negative' && !statusRaw.includes('pust')) {
                const result = calculateDetailedStatusFromDate(lastInsem);
                isDriedOff = result.isDriedOff;
                isPregnant = result.isPregnant;
                usgStatus = result.usgStatus;
            }
        }

        const animalRef = db.collection('animals').doc();
        batch.set(animalRef, {
            ownerUid: currentUser.uid,
            tag: tag,
            herdNumber: herdNum,
            location: locRaw,
            motherTag: motherRaw,
            type: animalType,
            spec: animalType === 'byk' ? 'opas' : 'mleko',
            dob: dob,
            lastCalving: lastCalving,
            lastInsemination: lastInsem,
            isPregnantConfirmed: isPregnant,
            usgStatus: usgStatus,
            isDriedOff: isDriedOff,
            createdAt: firebase.firestore.FieldValue.serverTimestamp(),
            historyInsemination: lastInsem ? [{ date: lastInsem, bull: 'Nieznany', note: 'Import', added: new Date().toISOString() }] : [],
            historyCalving: lastCalving ? [{ date: lastCalving, note: 'Import' }] : [],
            lastActivityDate: new Date().toISOString().split('T')[0]
        });

        addedCount++;
        opsInBatch++;
        if (opsInBatch >= 400) {
            await batch.commit();
            batch = db.batch();
            opsInBatch = 0;
        }
    }

    if (opsInBatch > 0) {
        await batch.commit();
    }

    if (addedCount > 0) {
        alert(`Sukces! Zaimportowano ${addedCount} sztuk.`);
        tbody.innerHTML = '';
        addEmptyRows(20);
        closeModal('importHerdModal');
    } else {
        alert("Brak danych do importu (upewnij się, że wpisałeś numery kolczyków).");
    }
};

// --- 3. SZYBKA EDYCJA CAŁEGO STADA (TABELA WYPEŁNIONA STADEM + EDYCJA + CSV) ---

let quickEditInitialSnapshots = new Map();

function getStatusCodeForQuickEdit(a) {
    if (a.type === 'byk') return 'byk';
    if (a.isDriedOff) return 'dried';
    if (a.isPregnantConfirmed) return 'pregnant';
    if (a.lastInsemination && a.usgStatus !== 'negative') return 'usg';
    return 'empty';
}

function buildQuickEditRowElement(animal, indexNum) {
    const isNew = !animal || !animal.id;
    const typeVal = animal?.type || 'krowa';
    const isBull = (typeVal === 'byk');
    const specVal = animal?.spec || (isBull ? 'opas' : 'mleko');
    const statusCode = isNew ? 'empty' : getStatusCodeForQuickEdit(animal);

    const tr = document.createElement('tr');
    tr.dataset.animalId = isNew ? '' : animal.id;
    tr.dataset.markedDelete = '0';

    tr.innerHTML = `
        <td style="text-align:center; background:#f9f9f9; font-weight:700; color:#666; padding:4px;">${indexNum}</td>
        <td><input type="text" class="qe-tag" value="${escHtmlSafe(animal?.tag || '')}" placeholder="PL..." style="font-weight:700; color:#1b5e20;"></td>
        <td><input type="text" class="qe-herd-num" list="herdNumberList" value="${escHtmlSafe(animal?.herdNumber || '')}" placeholder="PL..."></td>
        <td><input type="text" class="qe-loc" value="${escHtmlSafe(animal?.location || '')}" placeholder="Lokalizacja"></td>
        <td><input type="text" class="qe-breed" list="breedList" value="${escHtmlSafe(animal?.breed || '')}" placeholder="HO"></td>
        <td><input type="text" class="qe-mother" list="tagList" value="${escHtmlSafe(animal?.motherTag || '')}" placeholder="PL..."></td>
        <td><input type="text" class="qe-father" list="semenList" value="${escHtmlSafe(animal?.fatherSemen || '')}" placeholder="Buhaj"></td>
        <td>
            <select class="qe-type" onchange="handleQuickEditRowTypeChange(this)" style="width:100%; height:100%; border:none; padding:7px 4px; background:transparent; font-size:12px; font-weight:700;">
                <option value="krowa" ${typeVal === 'krowa' ? 'selected' : ''}>Krowa</option>
                <option value="jalowka" ${typeVal === 'jalowka' ? 'selected' : ''}>Jałówka</option>
                <option value="byk" ${typeVal === 'byk' ? 'selected' : ''}>Byk</option>
            </select>
        </td>
        <td>
            <select class="qe-spec" style="width:100%; height:100%; border:none; padding:7px 4px; background:transparent; font-size:12px;">
                <option value="mleko" ${specVal === 'mleko' ? 'selected' : ''}>Mleko</option>
                <option value="opas" ${specVal === 'opas' ? 'selected' : ''}>Opas</option>
            </select>
        </td>
        <td><input type="text" class="qe-dob" value="${escHtmlSafe(isoToPLDate(animal?.dob || ''))}" placeholder="DD.MM.RRRR"></td>
        <td><input type="text" class="qe-calv" value="${escHtmlSafe(isBull ? '' : isoToPLDate(animal?.lastCalving || ''))}" placeholder="${isBull ? '---' : 'DD.MM.RRRR'}" ${isBull ? 'disabled style="background:#f2f2f2;"' : ''}></td>
        <td><input type="text" class="qe-insem" value="${escHtmlSafe(isBull ? '' : isoToPLDate(animal?.lastInsemination || ''))}" oninput="handleQuickEditInsemInput(this)" placeholder="${isBull ? '---' : 'DD.MM.RRRR'}" ${isBull ? 'disabled style="background:#f2f2f2;"' : ''}></td>
        <td>
            <select class="qe-status" ${isBull ? 'disabled style="width:100%; border:none; padding:7px 4px; background:#f2f2f2; color:#888; font-size:12px;"' : 'style="width:100%; border:none; padding:7px 4px; background:transparent; font-size:12px; font-weight:700;"'}>
                <option value="empty" ${statusCode === 'empty' ? 'selected' : ''}>⚪ Pusta</option>
                <option value="usg" ${statusCode === 'usg' ? 'selected' : ''}>❓ Zacielona / Do USG</option>
                <option value="pregnant" ${statusCode === 'pregnant' ? 'selected' : ''}>✅ Cielna</option>
                <option value="dried" ${statusCode === 'dried' ? 'selected' : ''}>❄️ Zasuszona</option>
                <option value="byk" ${statusCode === 'byk' ? 'selected' : ''}>🥩 Byk</option>
            </select>
        </td>
        <td style="text-align:center; padding:2px;">
            <button type="button" onclick="toggleQuickEditRowDelete(this)" title="Oznacz do usunięcia / Cofnij" style="background:none; border:none; cursor:pointer; font-size:15px;">🗑️</button>
        </td>
    `;
    return tr;
}

function captureQuickEditRowState(tr) {
    return {
        tag: (tr.querySelector('.qe-tag')?.value || '').trim(),
        herdNumber: (tr.querySelector('.qe-herd-num')?.value || '').trim().toUpperCase(),
        location: (tr.querySelector('.qe-loc')?.value || '').trim(),
        breed: (tr.querySelector('.qe-breed')?.value || '').trim().toUpperCase(),
        motherTag: (tr.querySelector('.qe-mother')?.value || '').trim(),
        fatherSemen: (tr.querySelector('.qe-father')?.value || '').trim(),
        type: tr.querySelector('.qe-type')?.value || 'krowa',
        spec: tr.querySelector('.qe-spec')?.value || 'mleko',
        dob: parseDatePL((tr.querySelector('.qe-dob')?.value || '').trim()) || null,
        lastCalving: parseDatePL((tr.querySelector('.qe-calv')?.value || '').trim()) || null,
        lastInsemination: parseDatePL((tr.querySelector('.qe-insem')?.value || '').trim()) || null,
        statusCode: tr.querySelector('.qe-status')?.value || 'empty',
        markedDelete: tr.dataset.markedDelete === '1'
    };
}

function openQuickEditHerdModal() {
    refreshHerdNumberDatalist();
    const tbody = document.getElementById('quickEditTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';
    quickEditInitialSnapshots.clear();

    const searchInp = document.getElementById('qeSearchInput');
    if (searchInp) searchInp.value = '';

    const bulkInp = document.getElementById('qeBulkHerdInput');
    if (bulkInp && !bulkInp.value) bulkInp.value = getDefaultUserHerdNumber();

    const sortedHerd = [...(myHerd || [])].sort((a, b) => {
        const order = { krowa: 1, jalowka: 2, byk: 3 };
        const oA = order[a.type] || 9;
        const oB = order[b.type] || 9;
        if (oA !== oB) return oA - oB;
        return String(a.tag || '').localeCompare(String(b.tag || ''), 'pl');
    });

    sortedHerd.forEach((animal, idx) => {
        const tr = buildQuickEditRowElement(animal, idx + 1);
        tbody.appendChild(tr);
        quickEditInitialSnapshots.set(animal.id, captureQuickEditRowState(tr));
    });

    const statsEl = document.getElementById('qeStatsLabel');
    if (statsEl) statsEl.textContent = `Załadowano sztuk: ${sortedHerd.length}`;

    document.getElementById('quickEditHerdModal').style.display = 'flex';
}

function handleQuickEditRowTypeChange(selectEl) {
    const tr = selectEl.closest('tr');
    if (!tr) return;
    const isBull = selectEl.value === 'byk';
    const specSel = tr.querySelector('.qe-spec');
    const calvInp = tr.querySelector('.qe-calv');
    const insemInp = tr.querySelector('.qe-insem');
    const statusSel = tr.querySelector('.qe-status');

    if (specSel) specSel.value = isBull ? 'opas' : 'mleko';
    if (calvInp) {
        calvInp.disabled = isBull;
        calvInp.style.background = isBull ? '#f2f2f2' : '';
        if (isBull) calvInp.value = '';
    }
    if (insemInp) {
        insemInp.disabled = isBull;
        insemInp.style.background = isBull ? '#f2f2f2' : '';
        if (isBull) insemInp.value = '';
    }
    if (statusSel) {
        statusSel.disabled = isBull;
        statusSel.style.background = isBull ? '#f2f2f2' : 'transparent';
        statusSel.value = isBull ? 'byk' : 'empty';
    }
}

function handleQuickEditInsemInput(inpEl) {
    const tr = inpEl.closest('tr');
    if (!tr) return;
    const iso = parseDatePL(inpEl.value.trim());
    const statusSel = tr.querySelector('.qe-status');
    if (!iso || !statusSel) return;

    const calc = calculateDetailedStatusFromDate(iso);
    if (calc.isDriedOff) statusSel.value = 'dried';
    else if (calc.isPregnant) statusSel.value = 'pregnant';
    else statusSel.value = 'usg';
}

function toggleQuickEditRowDelete(btnEl) {
    const tr = btnEl.closest('tr');
    if (!tr) return;
    if (!tr.dataset.animalId) {
        tr.remove();
        return;
    }
    const isDel = tr.dataset.markedDelete === '1';
    tr.dataset.markedDelete = isDel ? '0' : '1';
    tr.style.opacity = isDel ? '1' : '0.45';
    tr.style.background = isDel ? '' : '#ffebee';
    btnEl.textContent = isDel ? '🗑️' : '↩️';
}

function addNewRowInQuickEdit() {
    const tbody = document.getElementById('quickEditTableBody');
    if (!tbody) return;
    const nextIdx = tbody.querySelectorAll('tr').length + 1;
    const tr = buildQuickEditRowElement({ herdNumber: getDefaultUserHerdNumber(), type: 'krowa', spec: 'mleko' }, nextIdx);
    tbody.appendChild(tr);
    tr.scrollIntoView({ behavior: 'smooth', block: 'center' });
    tr.querySelector('.qe-tag')?.focus();
}

function filterQuickEditTable() {
    const q = (document.getElementById('qeSearchInput')?.value || '').toLowerCase().trim();
    const rows = document.querySelectorAll('#quickEditTableBody tr');
    rows.forEach(tr => {
        if (!q) {
            tr.style.display = '';
            return;
        }
        const hay = [
            tr.querySelector('.qe-tag')?.value || '',
            tr.querySelector('.qe-herd-num')?.value || '',
            tr.querySelector('.qe-loc')?.value || '',
            tr.querySelector('.qe-mother')?.value || '',
            tr.querySelector('.qe-breed')?.value || ''
        ].join(' ').toLowerCase();
        tr.style.display = hay.includes(q) ? '' : 'none';
    });
}

function applyBulkHerdInQuickEdit(onlyEmpty) {
    const val = (document.getElementById('qeBulkHerdInput')?.value || '').trim().toUpperCase();
    if (!val) return alert("Wpisz najpierw numer siedziby stada (np. PL...) w polu obok!");

    let updated = 0;
    document.querySelectorAll('#quickEditTableBody tr').forEach(tr => {
        if (tr.style.display === 'none' || tr.dataset.markedDelete === '1') return;
        const inp = tr.querySelector('.qe-herd-num');
        if (!inp) return;
        if (onlyEmpty && inp.value.trim() !== '') return;
        inp.value = val;
        updated++;
    });

    showToast(`Ustawiono nr siedziby dla ${updated} szt.`, "success");
}

// Obsługa wklejania z Excela (CTRL+V) bezpośrednio w tabeli Szybkiej Edycji
document.addEventListener('DOMContentLoaded', () => {
    const tbodyImport = document.getElementById('importTableBody');
    if (tbodyImport) {
        tbodyImport.innerHTML = '';
        addEmptyRows(20);
    }

    const qeBody = document.getElementById('quickEditTableBody');
    if (qeBody) {
        qeBody.addEventListener('paste', (e) => {
            const target = e.target;
            if (!target || (target.tagName !== 'INPUT' && target.tagName !== 'SELECT')) return;
            const pasted = (e.clipboardData || window.clipboardData)?.getData('Text') || '';
            if (!pasted.includes('\t') && !pasted.includes('\n')) return; // zwykłe pojedyncze wklejenie zostawiamy przeglądarce

            e.preventDefault();
            let lines = pasted.split(/\r?\n/);
            if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();

            const startCell = target.closest('td');
            const startRow = target.closest('tr');
            const visibleRows = Array.from(qeBody.querySelectorAll('tr')).filter(r => r.style.display !== 'none');
            const startRowIdx = visibleRows.indexOf(startRow);
            const startColIdx = Array.from(startRow.children).indexOf(startCell);
            if (startRowIdx === -1 || startColIdx === -1) return;

            lines.forEach((line, rOffset) => {
                while (startRowIdx + rOffset >= visibleRows.length) {
                    addNewRowInQuickEdit();
                    visibleRows.push(qeBody.lastElementChild);
                }
                const targetRow = visibleRows[startRowIdx + rOffset];
                const cols = line.split('\t');
                cols.forEach((cellVal, cOffset) => {
                    const td = targetRow.children[startColIdx + cOffset];
                    if (!td) return;
                    const ctrl = td.querySelector('input, select');
                    if (ctrl && !ctrl.disabled) {
                        ctrl.value = cellVal.trim();
                        if (ctrl.classList.contains('qe-insem')) handleQuickEditInsemInput(ctrl);
                    }
                });
            });
        });
    }
});

async function saveQuickEditHerdChanges() {
    const tbody = document.getElementById('quickEditTableBody');
    if (!tbody) return;
    const rows = Array.from(tbody.querySelectorAll('tr'));

    let hasDateErrors = false;
    for (const tr of rows) {
        if (tr.dataset.markedDelete === '1') continue;
        const tag = (tr.querySelector('.qe-tag')?.value || '').trim();
        if (!tag && !tr.dataset.animalId) continue;

        if (!tag || tag.length < 2) {
            tr.querySelector('.qe-tag').style.backgroundColor = '#ffcdd2';
            hasDateErrors = true;
        } else {
            tr.querySelector('.qe-tag').style.backgroundColor = '';
        }

        ['.qe-dob', '.qe-calv', '.qe-insem'].forEach(sel => {
            const inp = tr.querySelector(sel);
            if (!inp || inp.disabled) return;
            const raw = inp.value.trim();
            if (raw && !parseDatePL(raw)) {
                inp.style.backgroundColor = '#ffcdd2';
                hasDateErrors = true;
            } else {
                inp.style.backgroundColor = '';
            }
        });
    }

    if (hasDateErrors) {
        alert("❌ Wykryto błędy w tabeli (czerwone pola)!\nSprawdź numery kolczyków oraz poprawny format dat (DD.MM.RRRR lub RRRR-MM-DD).");
        return;
    }

    const toDeleteCount = rows.filter(r => r.dataset.animalId && r.dataset.markedDelete === '1').length;
    if (toDeleteCount > 0) {
        if (!confirm(`⚠️ Oznaczono ${toDeleteCount} szt. do trwałego usunięcia ze stada. Kontynuować zapis?`)) return;
    }

    const saveBtn = document.getElementById('qeSaveBtn');
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '⏳ Zapisywanie...'; }

    try {
        let batch = db.batch();
        let opsInBatch = 0;
        let updatedCount = 0;
        let addedCount = 0;
        let deletedCount = 0;
        const todayISO = new Date().toISOString().split('T')[0];

        const commitIfNeeded = async () => {
            if (opsInBatch >= 400) {
                await batch.commit();
                batch = db.batch();
                opsInBatch = 0;
            }
        };

        for (const tr of rows) {
            const animalId = tr.dataset.animalId || '';
            const state = captureQuickEditRowState(tr);

            // 1. Usunięcie oznaczonej sztuki
            if (animalId && state.markedDelete) {
                batch.delete(db.collection('animals').doc(animalId));
                opsInBatch++;
                deletedCount++;
                await commitIfNeeded();
                continue;
            }

            // 2. Nowo dopisany wiersz w tabeli
            if (!animalId) {
                if (!state.tag) continue;
                let finalType = state.type;
                if (finalType === 'jalowka' && state.lastCalving) finalType = 'krowa';

                let isPreg = false, usgSt = 'negative', isDry = false;
                if (finalType !== 'byk') {
                    if (state.statusCode === 'dried') { isDry = true; isPreg = true; usgSt = 'positive'; }
                    else if (state.statusCode === 'pregnant') { isPreg = true; usgSt = 'positive'; }
                    else if (state.statusCode === 'usg') { usgSt = 'pending'; }
                }

                const newRef = db.collection('animals').doc();
                batch.set(newRef, {
                    ownerUid: currentUser.uid,
                    tag: state.tag,
                    herdNumber: state.herdNumber,
                    location: state.location,
                    breed: state.breed,
                    motherTag: state.motherTag,
                    fatherSemen: state.fatherSemen,
                    type: finalType,
                    spec: state.spec,
                    dob: state.dob,
                    lastCalving: finalType === 'byk' ? null : state.lastCalving,
                    lastInsemination: finalType === 'byk' ? null : state.lastInsemination,
                    isPregnantConfirmed: isPreg,
                    usgStatus: usgSt,
                    isDriedOff: isDry,
                    historyInsemination: state.lastInsemination ? [{ date: state.lastInsemination, bull: 'Nieznany', note: 'Szybka edycja', added: new Date().toISOString() }] : [],
                    historyCalving: state.lastCalving ? [{ date: state.lastCalving, note: 'Szybka edycja' }] : [],
                    createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                    lastActivityDate: todayISO
                });
                opsInBatch++;
                addedCount++;
                await commitIfNeeded();
                continue;
            }

            // 3. Aktualizacja istniejącej sztuki (tylko faktycznie zmienione pola)
            const orig = quickEditInitialSnapshots.get(animalId);
            if (!orig) continue;

            const patch = {};
            if (state.tag !== orig.tag) patch.tag = state.tag;
            if (state.herdNumber !== orig.herdNumber) patch.herdNumber = state.herdNumber;
            if (state.location !== orig.location) patch.location = state.location;
            if (state.breed !== orig.breed) patch.breed = state.breed;
            if (state.motherTag !== orig.motherTag) patch.motherTag = state.motherTag;
            if (state.fatherSemen !== orig.fatherSemen) patch.fatherSemen = state.fatherSemen;

            let effectiveType = state.type;
            if (effectiveType === 'jalowka' && state.lastCalving) effectiveType = 'krowa';
            if (effectiveType !== orig.type) patch.type = effectiveType;
            if (state.spec !== orig.spec) patch.spec = state.spec;
            if (state.dob !== orig.dob) patch.dob = state.dob;

            const existingAnimal = (myHerd || []).find(a => a.id === animalId);

            if (effectiveType === 'byk') {
                if (orig.type !== 'byk') {
                    patch.lastCalving = null;
                    patch.lastInsemination = null;
                    patch.isPregnantConfirmed = false;
                    patch.usgStatus = 'negative';
                    patch.isDriedOff = false;
                }
            } else {
                if (state.lastCalving !== orig.lastCalving) {
                    patch.lastCalving = state.lastCalving;
                    if (state.lastCalving && existingAnimal) {
                        const hc = Array.isArray(existingAnimal.historyCalving) ? existingAnimal.historyCalving.map(x => ({ ...x })) : [];
                        if (!hc.some(x => x.date === state.lastCalving)) {
                            hc.push({ date: state.lastCalving, note: 'Szybka edycja stada' });
                            hc.sort((a, b) => new Date(a.date) - new Date(b.date));
                            patch.historyCalving = hc;
                        }
                    }
                }

                if (state.lastInsemination !== orig.lastInsemination) {
                    patch.lastInsemination = state.lastInsemination;
                    if (state.lastInsemination && existingAnimal) {
                        const hi = Array.isArray(existingAnimal.historyInsemination) ? existingAnimal.historyInsemination.map(x => ({ ...x })) : [];
                        if (!hi.some(x => x.date === state.lastInsemination)) {
                            hi.push({ date: state.lastInsemination, bull: existingAnimal.semen || 'Nieznany', note: 'Szybka edycja stada', added: new Date().toISOString() });
                            hi.sort((a, b) => new Date(a.date) - new Date(b.date));
                            patch.historyInsemination = hi;
                        }
                    }
                }

                if (state.statusCode !== orig.statusCode || state.lastInsemination !== orig.lastInsemination) {
                    if (state.statusCode === 'dried') {
                        patch.isDriedOff = true; patch.isPregnantConfirmed = true; patch.usgStatus = 'positive';
                    } else if (state.statusCode === 'pregnant') {
                        patch.isDriedOff = false; patch.isPregnantConfirmed = true; patch.usgStatus = 'positive';
                    } else if (state.statusCode === 'usg') {
                        patch.isDriedOff = false; patch.isPregnantConfirmed = false; patch.usgStatus = 'pending';
                    } else {
                        patch.isDriedOff = false; patch.isPregnantConfirmed = false; patch.usgStatus = 'negative';
                    }
                }
            }

            if (Object.keys(patch).length > 0) {
                patch.lastActivityDate = todayISO;
                batch.update(db.collection('animals').doc(animalId), patch);
                opsInBatch++;
                updatedCount++;
                await commitIfNeeded();
            }
        }

        if (opsInBatch > 0) {
            await batch.commit();
        }

        closeModal('quickEditHerdModal');
        showToast(`Zapisano! Zmieniono: ${updatedCount}, dodano: ${addedCount}, usunięto: ${deletedCount}.`, "success");
    } catch (err) {
        console.error("Błąd zapisu szybkiej edycji stada:", err);
        alert("Wystąpił błąd podczas zapisu: " + err.message);
    } finally {
        if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = '💾 Zapisz zmiany w bazie'; }
    }
}

function exportQuickEditToCSV() {
    const rows = Array.from(document.querySelectorAll('#quickEditTableBody tr')).filter(r => r.dataset.markedDelete !== '1');
    if (rows.length === 0) return alert("Brak danych do eksportu.");

    const csvCell = (v) => {
        const s = String(v ?? '').replace(/"/g, '""');
        return s.includes(';') || s.includes('"') || s.includes('\n') ? `"${s}"` : s;
    };

    const statusLabels = { empty: 'Pusta', usg: 'Do USG', pregnant: 'Cielna', dried: 'Zasuszona', byk: 'Byk' };
    const lines = [
        ['Nr Kolczyka', 'Nr Siedziby Stada', 'Lokalizacja', 'Rasa', 'Matka (Kolczyk)', 'Ojciec', 'Typ', 'Specyfikacja', 'Data Urodzenia', 'Ost. Wycielenie', 'Ost. Zacielenie', 'Status'].join(';')
    ];

    rows.forEach(tr => {
        const st = captureQuickEditRowState(tr);
        if (!st.tag) return;
        lines.push([
            st.tag,
            st.herdNumber,
            st.location,
            st.breed,
            st.motherTag,
            st.fatherSemen,
            st.type,
            st.spec,
            isoToPLDate(st.dob || ''),
            isoToPLDate(st.lastCalving || ''),
            isoToPLDate(st.lastInsemination || ''),
            statusLabels[st.statusCode] || ''
        ].map(csvCell).join(';'));
    });

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Stado_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// --- 4. GENERATOR PASZPORTU BYDŁA (WZÓR ARiMR + KODY KRESKOWE CODE 128) ---

let cachedKeeperAddressString = null;

async function resolveKeeperFullDetails() {
    if (!currentUser) return '';
    const lsKey = `kl_passport_keeper_${currentUser.uid}`;
    const savedLocal = localStorage.getItem(lsKey);
    if (savedLocal) return savedLocal;

    const fullName = `${currentUser.Imie || ''} ${currentUser.Nazwisko || ''}`.trim();
    if (cachedKeeperAddressString) return cachedKeeperAddressString;

    // Próba automatycznego pobrania adresu posiadacza z bazy klientów powiązanej lecznicy
    if (currentUser['ID lecznicy']) {
        try {
            const snap = await db.collection('klienci').where('idLecznicy', '==', currentUser['ID lecznicy']).get();
            const userEmail = (currentUser.Email || currentUser.email || currentUser['Adres email'] || '').toLowerCase().trim();
            const farmFirst = getDefaultUserHerdNumber();

            for (const doc of snap.docs) {
                const k = doc.data();
                const kEmail = (k.email || '').toLowerCase().trim();
                const kStado = (k.nrStada || '').toUpperCase().trim();
                const kNazwa = (k.nazwa || '').trim();

                const matchByEmail = userEmail && kEmail && userEmail === kEmail;
                const matchByHerd = farmFirst && kStado && kStado.includes(farmFirst);
                const matchByName = fullName && kNazwa.toLowerCase().includes((currentUser.Nazwisko || '___').toLowerCase());

                if (matchByEmail || matchByHerd || matchByName) {
                    cachedKeeperAddressString = [k.nazwa || fullName, k.adres || ''].filter(Boolean).join(', ');
                    return cachedKeeperAddressString;
                }
            }
        } catch (e) {
            console.warn("Nie udało się pobrać adresu z bazy lecznicy:", e);
        }
    }
    return fullName;
}

function detectCountryFromEarTag(tag) {
    const clean = String(tag || '').trim().toUpperCase();
    const map = {
        'PL': 'POLSKA (PL)',
        'DE': 'NIEMCY (DE)',
        'DK': 'DANIA (DK)',
        'NL': 'HOLANDIA (NL)',
        'CZ': 'CZECHY (CZ)',
        'SK': 'SŁOWACJA (SK)',
        'FR': 'FRANCJA (FR)',
        'LT': 'LITWA (LT)',
        'AT': 'AUSTRIA (AT)',
        'BE': 'BELGIA (BE)',
        'IE': 'IRLANDIA (IE)'
    };
    const prefix = clean.slice(0, 2);
    return map[prefix] || 'POLSKA (PL)';
}

function formatEarTagDisplay(rawTag) {
    const clean = String(rawTag || '').replace(/\s+/g, '').toUpperCase();
    if (/^PL\d{12}$/.test(clean)) {
        // Czytelny podział kolczyka ARiMR: PL + 7 cyfr + 4 cyfry robocze + 1 cyfra kontrolna
        return {
            prefix: `PL ${clean.slice(2, 9)}`,
            highlight: `${clean.slice(9, 13)}`,
            checkDigit: `${clean.slice(13)}`
        };
    }
    return { prefix: clean, highlight: '', checkDigit: '' };
}

function renderBarcodeIntoSvg(svgEl, codeValue, heightPx = 38) {
    if (!svgEl) return;
    const cleanCode = String(codeValue || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (!cleanCode) {
        svgEl.innerHTML = '';
        return;
    }
    if (typeof JsBarcode === 'function') {
        try {
            JsBarcode(svgEl, cleanCode, {
                format: 'CODE128',
                lineColor: '#000000',
                width: 1.7,
                height: heightPx,
                displayValue: false,
                margin: 0
            });
            return;
        } catch (e) {
            console.warn("JsBarcode fallback:", e);
        }
    }
    // Awaryjny pasek offline, jeśli JsBarcode nie załadował się bez internetu
    let bars = '';
    let x = 2;
    for (let i = 0; i < cleanCode.length; i++) {
        const code = cleanCode.charCodeAt(i);
        for (let b = 0; b < 6; b++) {
            const w = ((code >> b) & 1) ? 2.2 : 1.1;
            if (b % 2 === 0) bars += `<rect x="${x}" y="0" width="${w}" height="${heightPx}" fill="#000"/>`;
            x += w + 1.2;
        }
    }
    svgEl.setAttribute('viewBox', `0 0 ${Math.ceil(x + 4)} ${heightPx}`);
    svgEl.setAttribute('width', Math.min(260, Math.ceil(x + 4)));
    svgEl.setAttribute('height', heightPx);
    svgEl.innerHTML = bars;
}

async function openCattlePassportModal() {
    if (!currentEditingAnimalId) return;
    const animal = (myHerd || []).find(a => a.id === currentEditingAnimalId);
    if (!animal) return;

    refreshHerdNumberDatalist();

    const herdInp = document.getElementById('passInpHerdNum');
    const breedInp = document.getElementById('passInpBreed');
    const countryInp = document.getElementById('passInpCountry');
    const arrivalInp = document.getElementById('passInpArrivalDate');
    const keeperInp = document.getElementById('passInpKeeperInfo');

    const defaultBreed = animal.breed || ((animal.spec === 'opas' || animal.type === 'byk') ? 'MM' : 'HO');
    if (herdInp) herdInp.value = animal.herdNumber || getDefaultUserHerdNumber();
    if (breedInp) breedInp.value = defaultBreed;
    if (countryInp) countryInp.value = detectCountryFromEarTag(animal.tag);
    if (arrivalInp) arrivalInp.value = animal.dob || '';
    if (keeperInp) keeperInp.value = await resolveKeeperFullDetails();

    refreshCattlePassportPreview();
    document.getElementById('cattlePassportModal').style.display = 'flex';
}

function savePassportExtrasToAnimal() {
    if (!currentEditingAnimalId) return;
    const herdVal = (document.getElementById('passInpHerdNum')?.value || '').trim().toUpperCase();
    const breedVal = (document.getElementById('passInpBreed')?.value || '').trim().toUpperCase();
    const keeperVal = (document.getElementById('passInpKeeperInfo')?.value || '').trim();

    if (currentUser && keeperVal) {
        localStorage.setItem(`kl_passport_keeper_${currentUser.uid}`, keeperVal);
    }

    const animal = (myHerd || []).find(a => a.id === currentEditingAnimalId);
    if (animal) {
        animal.herdNumber = herdVal;
        animal.breed = breedVal;
    }

    db.collection('animals').doc(currentEditingAnimalId).update({
        herdNumber: herdVal,
        breed: breedVal
    }).then(() => {
        const cardHerdEl = document.getElementById('cardHerdNumber');
        if (cardHerdEl) {
            cardHerdEl.textContent = herdVal || 'Brak danych';
            cardHerdEl.style.color = herdVal ? '#1565c0' : '#888';
        }
        const cardBreedEl = document.getElementById('cardBreedBadge');
        if (cardBreedEl) cardBreedEl.textContent = breedVal ? `• Rasa: ${breedVal}` : '';
        showToast("Zapisano nr siedziby stada i rasę w karcie sztuki!", "success");
    }).catch(err => alert("Błąd zapisu: " + err.message));
}

function refreshCattlePassportPreview() {
    if (!currentEditingAnimalId) return;
    const animal = (myHerd || []).find(a => a.id === currentEditingAnimalId);
    const container = document.getElementById('passportSheetContent');
    if (!animal || !container) return;

    const herdNum = (document.getElementById('passInpHerdNum')?.value || '').trim().toUpperCase();
    const breedCode = (document.getElementById('passInpBreed')?.value || '').trim().toUpperCase();
    const countryStr = (document.getElementById('passInpCountry')?.value || 'POLSKA (PL)').trim();
    const arrivalDateStr = isoToPLDate(document.getElementById('passInpArrivalDate')?.value || animal.dob || '');
    const keeperInfo = (document.getElementById('passInpKeeperInfo')?.value || '').trim();

    if (currentUser && keeperInfo) {
        localStorage.setItem(`kl_passport_keeper_${currentUser.uid}`, keeperInfo);
    }

    const sexPL = animal.type === 'byk' ? 'SAMIEC (♂)' : 'SAMICA (♀)';
    const sexEN = animal.type === 'byk' ? 'MALE' : 'FEMALE';
    const dobPL = isoToPLDate(animal.dob) || '---';
    const breedFull = ARIMR_BREED_NAMES[breedCode] || breedCode || '---';
    const motherTag = animal.motherTag || '---';
    const fatherInfo = animal.fatherSemen || '---';
    const tagParts = formatEarTagDisplay(animal.tag);
    const issueDatePL = new Date().toLocaleDateString('pl-PL');

    container.innerHTML = `
        <div class="arimr-passport-doc" style="font-family: Arial, Helvetica, sans-serif; color: #000; font-size: 11px; line-height: 1.3;">
            <!-- NAGŁÓWEK PASZPORTU ARiMR -->
            <div style="border: 2px solid #000; padding: 8px 12px; background: #f4f8f4; display: flex; justify-content: space-between; align-items: center; gap: 10px;">
                <div style="display:flex; align-items:center; gap:10px;">
                    <div style="width:42px; height:42px; border:1.5px solid #000; border-radius:6px; display:flex; flex-direction:column; align-items:center; justify-content:center; font-weight:900; background:#fff; font-size:13px;">
                        <span>PL</span>
                        <span style="font-size:8px; font-weight:700;">UE / EU</span>
                    </div>
                    <div>
                        <div style="font-size:11px; font-weight:900; letter-spacing:0.5px;">RZECZPOSPOLITA POLSKA <span style="font-weight:normal; font-size:9px;">/ REPUBLIC OF POLAND</span></div>
                        <div style="font-size:10px; font-weight:800; color:#1b5e20;">AGENCJA RESTRUKTURYZACJI I MODERNIZACJI ROLNICTWA</div>
                        <div style="font-size:8px; color:#444;">SYSTEM IDENTYFIKACJI I REJESTRACJI ZWIERZĄT (KARTA PASZPORTOWA SZTUKI)</div>
                    </div>
                </div>
                <div style="text-align:right;">
                    <div style="font-size:17px; font-weight:900; letter-spacing:1px;">PASZPORT BYDŁA</div>
                    <div style="font-size:9px; font-weight:700; color:#333;">CATTLE PASSPORT</div>
                    <div style="font-size:8.5px; margin-top:2px;">Data wydruku: <b>${escHtmlSafe(issueDatePL)}</b></div>
                </div>
            </div>

            <!-- CZĘŚĆ I: DANE IDENTYFIKACYJNE ZWIERZĘCIA -->
            <div style="border: 2px solid #000; border-top: none; padding: 10px 12px;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; border-bottom:1.5px solid #000; padding-bottom:8px; margin-bottom:8px;">
                    <div>
                        <div style="font-size:8.5px; color:#333; font-weight:700;">1. Numer identyfikacyjny zwierzęcia / Animal identification number:</div>
                        <div style="margin-top:3px; font-family:'Courier New', monospace; font-weight:900; letter-spacing:1px;">
                            <span style="font-size:18px;">${escHtmlSafe(tagParts.prefix)}</span>
                            ${tagParts.highlight ? `<span style="font-size:25px; background:#f0f0f0; padding:1px 5px; border:1px solid #888; margin-left:3px;">${escHtmlSafe(tagParts.highlight)}</span><span style="font-size:18px; margin-left:3px;">${escHtmlSafe(tagParts.checkDigit)}</span>` : ''}
                        </div>
                    </div>
                    <div style="text-align:right;">
                        <svg id="passportAnimalBarcodeSvg"></svg>
                    </div>
                </div>

                <table style="width:100%; border-collapse:collapse; font-size:10.5px;">
                    <tr>
                        <td style="border:1px solid #000; padding:5px 7px; width:25%;">
                            <div style="font-size:8px; color:#444;">2. Data urodzenia / Date of birth</div>
                            <div style="font-size:13px; font-weight:800; margin-top:2px;">${escHtmlSafe(dobPL)}</div>
                        </td>
                        <td style="border:1px solid #000; padding:5px 7px; width:25%;">
                            <div style="font-size:8px; color:#444;">3. Płeć / Sex</div>
                            <div style="font-size:12.5px; font-weight:800; margin-top:2px;">${escHtmlSafe(sexPL)} <span style="font-size:9px; font-weight:normal;">/ ${sexEN}</span></div>
                        </td>
                        <td style="border:1px solid #000; padding:5px 7px; width:50%;" colspan="2">
                            <div style="font-size:8px; color:#444;">4. Rasa lub typ użytkowy / Breed code</div>
                            <div style="font-size:12px; font-weight:800; margin-top:2px;">${escHtmlSafe(breedFull)}</div>
                        </td>
                    </tr>
                    <tr>
                        <td style="border:1px solid #000; padding:5px 7px;" colspan="2">
                            <div style="font-size:8px; color:#444;">5. Numer identyfikacyjny matki / Dam's identification number</div>
                            <div style="font-size:12.5px; font-weight:800; font-family:'Courier New', monospace; margin-top:2px;">${escHtmlSafe(motherTag)}</div>
                        </td>
                        <td style="border:1px solid #000; padding:5px 7px; width:25%;">
                            <div style="font-size:8px; color:#444;">6. Kraj urodzenia / Country of birth</div>
                            <div style="font-size:11.5px; font-weight:800; margin-top:2px;">${escHtmlSafe(countryStr)}</div>
                        </td>
                        <td style="border:1px solid #000; padding:5px 7px; width:25%;">
                            <div style="font-size:8px; color:#444;">7. Ojciec (Buhaj / Nasienie)</div>
                            <div style="font-size:11px; font-weight:700; margin-top:2px;">${escHtmlSafe(fatherInfo)}</div>
                        </td>
                    </tr>
                </table>
            </div>

            <!-- CZĘŚĆ II: SIEDZIBA STADA I POSIADACZ ZWIERZĘCIA -->
            <div style="border: 2px solid #000; border-top: none; padding: 10px 12px; background: #fcfdfc;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; margin-bottom:6px;">
                    <div>
                        <div style="font-size:8.5px; color:#333; font-weight:700;">8. Numer siedziby stada / Holding identification number:</div>
                        <div style="font-size:17px; font-weight:900; font-family:'Courier New', monospace; letter-spacing:1px; margin-top:2px;">
                            ${herdNum ? escHtmlSafe(herdNum) : '<span style="color:#c0392b; font-size:12px;">--- BRAK WPISANEGO NR SIEDZIBY STADA ---</span>'}
                        </div>
                    </div>
                    <div style="text-align:right;">
                        <svg id="passportHerdBarcodeSvg"></svg>
                    </div>
                </div>
                <div style="border-top:1px solid #aaa; padding-top:5px;">
                    <div style="font-size:8px; color:#444;">9. Imię i nazwisko (nazwa) oraz adres posiadacza zwierzęcia / Keeper's name and address:</div>
                    <div style="font-size:12px; font-weight:800; margin-top:2px; min-height:16px;">
                        ${keeperInfo ? escHtmlSafe(keeperInfo) : '........................................................................................................................'}
                    </div>
                </div>
            </div>

            <!-- CZĘŚĆ III: REJESTR KOLEJNYCH POSIADACZY (PRZEMIESZCZENIA) -->
            <div style="border: 2px solid #000; border-top: none; padding: 8px 12px;">
                <div style="font-size:9.5px; font-weight:900; text-transform:uppercase; margin-bottom:5px;">
                    10. Kolejni posiadacze zwierzęcia / Subsequent keepers (Rejestr przemieszczeń do siedzib stad)
                </div>
                <table style="width:100%; border-collapse:collapse; font-size:9.5px;">
                    <thead>
                        <tr style="background:#eaeaea;">
                            <th style="border:1px solid #000; padding:4px; width:16%; text-align:center;">Data przybycia<br><span style="font-weight:normal; font-size:7.5px;">Date of arrival</span></th>
                            <th style="border:1px solid #000; padding:4px; width:24%; text-align:center;">Numer siedziby stada<br><span style="font-weight:normal; font-size:7.5px;">Holding number</span></th>
                            <th style="border:1px solid #000; padding:4px; width:38%; text-align:left;">Imię, nazwisko (nazwa) i adres posiadacza<br><span style="font-weight:normal; font-size:7.5px;">Name and address of keeper</span></th>
                            <th style="border:1px solid #000; padding:4px; width:22%; text-align:center;">Podpis posiadacza<br><span style="font-weight:normal; font-size:7.5px;">Keeper's signature</span></th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr style="height:34px;">
                            <td style="border:1px solid #000; padding:4px; text-align:center; font-weight:700;">${escHtmlSafe(arrivalDateStr)}</td>
                            <td style="border:1px solid #000; padding:4px; text-align:center; font-family:'Courier New', monospace; font-weight:800;">${escHtmlSafe(herdNum)}</td>
                            <td style="border:1px solid #000; padding:4px;">${escHtmlSafe(keeperInfo)}</td>
                            <td style="border:1px solid #000; padding:4px;"></td>
                        </tr>
                        <tr style="height:34px;"><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td></tr>
                        <tr style="height:34px;"><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td></tr>
                        <tr style="height:34px;"><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td></tr>
                    </tbody>
                </table>
            </div>

            <!-- CZĘŚĆ IV: PODPIS POSIADACZA ORAZ ADNOTACJE O UBOJU / PADNIĘCIU -->
            <div style="border: 2px solid #000; border-top: none; display: grid; grid-template-columns: 1fr 1fr;">
                <div style="padding:8px 10px; border-right:1px solid #000; display:flex; flex-direction:column; justify-content:space-between; min-height:78px;">
                    <div style="font-size:8.5px; font-weight:800;">11. Potwierdzenie zgodności danych przez posiadacza zwierzęcia:</div>
                    <div style="display:flex; justify-content:space-between; font-size:8px; color:#444; border-top:1px dotted #666; padding-top:3px; margin-top:36px;">
                        <span>Miejscowość, data</span>
                        <span>Czytelny podpis posiadacza</span>
                    </div>
                </div>
                <div style="padding:8px 10px; display:flex; flex-direction:column; justify-content:space-between; min-height:78px;">
                    <div style="font-size:8.5px; font-weight:800;">12. Informacja o śmierci lub uboju zwierzęcia / Death or slaughter:</div>
                    <div style="font-size:8px; color:#333; margin-top:4px;">
                        Nr rzeźni / zakładu: ........................................... Data: ...........................
                    </div>
                    <div style="text-align:center; font-size:8px; color:#444; border-top:1px dotted #666; padding-top:3px; margin-top:20px;">
                        Pieczęć i podpis urzędowego lekarza weterynarii
                    </div>
                </div>
            </div>

            <div style="margin-top:6px; font-size:8px; color:#555; display:flex; justify-content:space-between;">
                <span>Karta paszportowa wygenerowana z systemu ewidencji stada KL-Mobile</span>
                <span>*Dokument pomocniczy (w przemieszczeniach wewnątrzunijnych paszport wydaje ARiMR / IRZplus)</span>
            </div>
        </div>
    `;

    renderBarcodeIntoSvg(document.getElementById('passportAnimalBarcodeSvg'), animal.tag, 38);
    if (herdNum) {
        renderBarcodeIntoSvg(document.getElementById('passportHerdBarcodeSvg'), herdNum, 32);
    }
}

function printCattlePassportSheet() {
    const contentEl = document.getElementById('passportSheetContent');
    if (!contentEl) return;

    const animal = (myHerd || []).find(a => a.id === currentEditingAnimalId);
    const titleTag = animal ? animal.tag : 'Bydlo';

    const printWin = window.open('', '_blank', 'width=900,height=820,scrollbars=yes');
    if (!printWin) {
        alert('Zablokowano wyskakujące okno wydruku. Zezwól na pop-upy w przeglądarce.');
        return;
    }

    printWin.document.write(`
        <!DOCTYPE html>
        <html lang="pl">
        <head>
            <meta charset="utf-8">
            <title>Paszport Bydła - ${escHtmlSafe(titleTag)}</title>
            <style>
                body { background: #525659; margin: 0; padding: 0; font-family: Arial, Helvetica, sans-serif; }
                .top-print-bar { position: sticky; top: 0; background: #2c3e50; padding: 10px; text-align: center; z-index: 100; }
                .top-print-bar button { padding: 9px 20px; margin: 0 6px; border: none; border-radius: 6px; font-size: 15px; font-weight: bold; cursor: pointer; color: #fff; }
                .sheet-a4 { background: #fff; width: 210mm; max-width: 100%; margin: 18px auto; padding: 12mm; box-sizing: border-box; box-shadow: 0 4px 16px rgba(0,0,0,0.3); }
                @media print {
                    body { background: #fff; }
                    .top-print-bar { display: none !important; }
                    .sheet-a4 { margin: 0; padding: 0; width: 100%; box-shadow: none; }
                    @page { size: A4 portrait; margin: 10mm; }
                }
            </style>
        </head>
        <body>
            <div class="top-print-bar">
                <button style="background:#27ae60;" onclick="window.print()">🖨️ Drukuj / Zapisz jako PDF</button>
                <button style="background:#c0392b;" onclick="window.close()">❌ Zamknij</button>
            </div>
            <div class="sheet-a4">
                ${contentEl.innerHTML}
            </div>
        </body>
        </html>
    `);
    printWin.document.close();
    printWin.focus();
}
// =========================================================================
// ✅ MODUŁ ARKUSZOWEGO ZAZNACZANIA I KOPIOWANIA W SZYBKIEJ EDYCJI STADA
// Obsługuje: całą kolumnę, cały wiersz, przeciąganie obszaru, Shift+klik i Ctrl+C
// =========================================================================

(function () {
    const DATA_COL_MIN = 1;  // 1 = Nr Kolczyka
    const DATA_COL_MAX = 12; // 12 = Status (0 to Lp., 13 to Usuń)

    let qeSelection = null; // { r1, r2, c1, c2, mode: 'column'|'row'|'range'|'all' }
    let qeAnchor = { row: null, col: null };
    let isMouseDragging = false;
    let dragMode = null; // 'cells' | 'cols' | 'rows'
    let dragStart = { row: 0, col: 1 };
    let dragMovedAcrossCells = false;
    let touchRangeMode = false;
    let touchFirstCorner = null;

    function injectQeSelectionStyles() {
        if (document.getElementById('qeSelectionStyles')) return;
        const style = document.createElement('style');
        style.id = 'qeSelectionStyles';
        style.textContent = `
            #quickEditTable thead th {
                user-select: none;
                -webkit-user-select: none;
                transition: background-color 0.15s, color 0.15s;
            }
            #quickEditTable thead th.qe-selectable-col {
                cursor: pointer;
            }
            #quickEditTable thead th.qe-selectable-col:hover {
                background-color: #c8e6c9 !important;
            }
            #quickEditTable thead th.qe-col-active {
                background-color: #2e7d32 !important;
                color: #ffffff !important;
            }
            #quickEditTable tbody td:first-child {
                cursor: pointer;
                user-select: none;
                -webkit-user-select: none;
                transition: background-color 0.15s, color 0.15s;
            }
            #quickEditTable tbody td:first-child:hover {
                background-color: #dceefb !important;
                color: #0d47a1 !important;
            }
            #quickEditTable tbody td.qe-row-active {
                background-color: #1565c0 !important;
                color: #ffffff !important;
            }
            #quickEditTable tbody td.qe-cell-selected {
                background-color: #dbeafe !important;
                box-shadow: inset 0 0 0 1.5px #1976d2 !important;
            }
            #quickEditTable tbody td.qe-cell-selected input,
            #quickEditTable tbody td.qe-cell-selected select {
                background-color: transparent !important;
            }
            #quickEditTable tbody td.qe-corner-anchor {
                outline: 2px dashed #d35400 !important;
                outline-offset: -2px;
            }
        `;
        document.head.appendChild(style);
    }

    function ensureQeSelectionToolbar() {
        const modal = document.getElementById('quickEditHerdModal');
        const table = document.getElementById('quickEditTable');
        if (!modal || !table || document.getElementById('qeSelectionToolbar')) return;

        const scrollWrap = table.parentElement;
        const bar = document.createElement('div');
        bar.id = 'qeSelectionToolbar';
        bar.style.cssText = 'display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; background:#eef6ff; border:1px solid #bbdefb; border-radius:8px; padding:6px 10px; margin-bottom:8px; font-size:12px;';
        bar.innerHTML = `
            <div id="qeSelectionInfo" style="color:#0d47a1; font-weight:700; flex:1; min-width:200px;">
                💡 Kliknij nagłówek kolumny, nr <b>Lp.</b> wiersza lub przeciągnij myszką po komórkach, aby zaznaczyć i skopiować (Ctrl+C).
            </div>
            <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                <label style="display:flex; align-items:center; gap:4px; font-size:11.5px; color:#333; cursor:pointer; margin-right:4px;" title="Dołącz nazwy kolumn w pierwszym wierszu podczas kopiowania">
                    <input type="checkbox" id="qeCopyWithHeadersCb" style="width:15px; height:15px; cursor:pointer;">
                    Z nagłówkami
                </label>
                <button type="button" id="qeTouchRangeBtn" style="padding:5px 10px; border-radius:6px; border:1px solid #90caf9; background:#fff; color:#1565c0; font-weight:700; font-size:12px; cursor:pointer;" title="Wygodne zaznaczanie prostokąta na telefonie (wskaż 2 rogi)">
                    🎯 Zaznacz zakres
                </button>
                <button type="button" id="qeCopySelectionBtn" style="padding:5px 12px; border-radius:6px; border:none; background:#1976d2; color:#fff; font-weight:800; font-size:12px; cursor:pointer;">
                    📋 Kopiuj
                </button>
                <button type="button" id="qeClearSelectionBtn" style="display:none; padding:5px 9px; border-radius:6px; border:1px solid #ccc; background:#fff; color:#555; font-weight:700; font-size:12px; cursor:pointer;">
                    ✖ Odznacz
                </button>
            </div>
        `;

        scrollWrap.parentNode.insertBefore(bar, scrollWrap);

        document.getElementById('qeCopySelectionBtn')?.addEventListener('click', () => {
            copyActiveQeSelection(true);
        });
        document.getElementById('qeClearSelectionBtn')?.addEventListener('click', () => {
            touchRangeMode = false;
            touchFirstCorner = null;
            updateTouchRangeBtnUI();
            clearQeSelection(true);
        });
        document.getElementById('qeTouchRangeBtn')?.addEventListener('click', () => {
            touchRangeMode = !touchRangeMode;
            touchFirstCorner = null;
            document.querySelectorAll('#quickEditTable .qe-corner-anchor').forEach(el => el.classList.remove('qe-corner-anchor'));
            updateTouchRangeBtnUI();
            updateQeToolbarText();
        });
    }

    function updateTouchRangeBtnUI() {
        const btn = document.getElementById('qeTouchRangeBtn');
        if (!btn) return;
        if (touchRangeMode) {
            btn.style.background = '#d35400';
            btn.style.color = '#fff';
            btn.style.borderColor = '#a04000';
            btn.textContent = '🎯 Tryb zakresu: WŁ.';
        } else {
            btn.style.background = '#fff';
            btn.style.color = '#1565c0';
            btn.style.borderColor = '#90caf9';
            btn.textContent = '🎯 Zaznacz zakres';
        }
    }

    function isQuickEditModalOpen() {
        const m = document.getElementById('quickEditHerdModal');
        return Boolean(m && m.style.display === 'flex');
    }

    function getVisibleQeRows() {
        const tbody = document.getElementById('quickEditTableBody');
        if (!tbody) return [];
        return Array.from(tbody.querySelectorAll('tr')).filter(tr => tr.style.display !== 'none');
    }

    function getColumnHeaderTitle(colIdx) {
        const ths = document.querySelectorAll('#quickEditTable thead th');
        return ths[colIdx] ? ths[colIdx].textContent.trim() : `Kolumna ${colIdx}`;
    }

    function clearQeSelection(resetAnchor = false) {
        qeSelection = null;
        if (resetAnchor) qeAnchor = { row: null, col: null };

        document.querySelectorAll('#quickEditTable .qe-cell-selected').forEach(el => el.classList.remove('qe-cell-selected'));
        document.querySelectorAll('#quickEditTable .qe-col-active').forEach(el => el.classList.remove('qe-col-active'));
        document.querySelectorAll('#quickEditTable .qe-row-active').forEach(el => el.classList.remove('qe-row-active'));
        document.querySelectorAll('#quickEditTable .qe-corner-anchor').forEach(el => el.classList.remove('qe-corner-anchor'));

        updateQeToolbarText();
    }

    function setQeSelection(r1, r2, c1, c2, mode = 'range') {
        const visRows = getVisibleQeRows();
        if (visRows.length === 0) {
            clearQeSelection(false);
            return;
        }

        const minR = Math.max(0, Math.min(r1, r2));
        const maxR = Math.min(visRows.length - 1, Math.max(r1, r2));
        const minC = Math.max(DATA_COL_MIN, Math.min(c1, c2));
        const maxC = Math.min(DATA_COL_MAX, Math.max(c1, c2));

        qeSelection = { r1: minR, r2: maxR, c1: minC, c2: maxC, mode };

        document.querySelectorAll('#quickEditTable .qe-cell-selected').forEach(el => el.classList.remove('qe-cell-selected'));
        document.querySelectorAll('#quickEditTable .qe-col-active').forEach(el => el.classList.remove('qe-col-active'));
        document.querySelectorAll('#quickEditTable .qe-row-active').forEach(el => el.classList.remove('qe-row-active'));

        const ths = document.querySelectorAll('#quickEditTable thead th');
        if (mode === 'column' || mode === 'all') {
            for (let c = minC; c <= maxC; c++) {
                if (ths[c]) ths[c].classList.add('qe-col-active');
            }
        }
        if (mode === 'all' && ths[0]) {
            ths[0].classList.add('qe-col-active');
        }

        for (let r = minR; r <= maxR; r++) {
            const tr = visRows[r];
            if (!tr) continue;
            if ((mode === 'row' || mode === 'all') && tr.children[0]) {
                tr.children[0].classList.add('qe-row-active');
            }
            for (let c = minC; c <= maxC; c++) {
                const td = tr.children[c];
                if (td) td.classList.add('qe-cell-selected');
            }
        }

        updateQeToolbarText();
    }

    function updateQeToolbarText() {
        const infoEl = document.getElementById('qeSelectionInfo');
        const clearBtn = document.getElementById('qeClearSelectionBtn');
        if (!infoEl) return;

        if (touchRangeMode && !touchFirstCorner && !qeSelection) {
            infoEl.innerHTML = '🎯 <b>Tryb zakresu:</b> dotknij pierwszą komórkę (początek), a następnie drugą (koniec obszaru).';
            if (clearBtn) clearBtn.style.display = 'inline-block';
            return;
        }
        if (touchRangeMode && touchFirstCorner) {
            infoEl.innerHTML = '🎯 <b>Wybrano początek!</b> Teraz dotknij komórkę końcową, aby zamknąć zaznaczenie.';
            if (clearBtn) clearBtn.style.display = 'inline-block';
            return;
        }

        if (!qeSelection) {
            infoEl.innerHTML = '💡 Kliknij nagłówek kolumny, nr <b>Lp.</b> wiersza lub przeciągnij myszką po komórkach, aby zaznaczyć i skopiować (Ctrl+C).';
            if (clearBtn) clearBtn.style.display = 'none';
            return;
        }

        if (clearBtn) clearBtn.style.display = 'inline-block';
        const rowsCnt = qeSelection.r2 - qeSelection.r1 + 1;
        const colsCnt = qeSelection.c2 - qeSelection.c1 + 1;

        if (qeSelection.mode === 'column' && colsCnt === 1) {
            infoEl.innerHTML = `✅ Zaznaczono kolumnę: <b>${escHtmlSafe(getColumnHeaderTitle(qeSelection.c1))}</b> (${rowsCnt} wierszy)`;
        } else if (qeSelection.mode === 'column') {
            infoEl.innerHTML = `✅ Zaznaczono <b>${colsCnt} kolumny</b> (${rowsCnt} wierszy)`;
        } else if (qeSelection.mode === 'row' && rowsCnt === 1) {
            infoEl.innerHTML = `✅ Zaznaczono <b>1 cały wiersz</b> (${colsCnt} kolumn)`;
        } else if (qeSelection.mode === 'row') {
            infoEl.innerHTML = `✅ Zaznaczono <b>${rowsCnt} całe wiersze</b> (${colsCnt} kolumn)`;
        } else if (qeSelection.mode === 'all') {
            infoEl.innerHTML = `✅ Zaznaczono <b>całą tabelę</b> (${rowsCnt} wierszy × ${colsCnt} kolumn)`;
        } else {
            infoEl.innerHTML = `✅ Zaznaczony obszar: <b>${rowsCnt} wierszy × ${colsCnt} kol.</b> (${rowsCnt * colsCnt} komórek)`;
        }
    }

    function extractCellTextForCopy(td) {
        if (!td) return '';
        const inp = td.querySelector('input');
        if (inp) return inp.disabled ? '' : String(inp.value || '').trim();

        const sel = td.querySelector('select');
        if (sel) {
            if (sel.disabled && !sel.classList.contains('qe-status')) return '';
            if (sel.classList.contains('qe-status')) {
                const map = { empty: 'Pusta', usg: 'Do USG', pregnant: 'Cielna', dried: 'Zasuszona', byk: 'Byk' };
                return map[sel.value] || '';
            }
            if (sel.classList.contains('qe-type')) {
                const map = { krowa: 'Krowa', jalowka: 'Jałówka', byk: 'Byk' };
                return map[sel.value] || sel.value;
            }
            if (sel.classList.contains('qe-spec')) {
                const map = { mleko: 'Mleko', opas: 'Opas' };
                return map[sel.value] || sel.value;
            }
            return sel.value || '';
        }
        return String(td.textContent || '').trim();
    }

    function buildClipboardStringFromSelection() {
        const visRows = getVisibleQeRows();
        const includeHeaders = Boolean(document.getElementById('qeCopyWithHeadersCb')?.checked);

        // Jeśli nie ma wielokomórkowego zaznaczenia, spróbuj pobrać aktywnie klikniętą komórkę
        if (!qeSelection) {
            const activeTd = document.activeElement?.closest?.('#quickEditTableBody td');
            if (!activeTd) return null;
            const tr = activeTd.parentElement;
            const colIdx = Array.from(tr.children).indexOf(activeTd);
            if (colIdx < DATA_COL_MIN || colIdx > DATA_COL_MAX) return null;
            return {
                text: extractCellTextForCopy(activeTd),
                rowsCount: 1,
                colsCount: 1
            };
        }

        const lines = [];
        if (includeHeaders) {
            const hdrCols = [];
            for (let c = qeSelection.c1; c <= qeSelection.c2; c++) {
                hdrCols.push(getColumnHeaderTitle(c));
            }
            lines.push(hdrCols.join('\t'));
        }

        let exportedRows = 0;
        for (let r = qeSelection.r1; r <= qeSelection.r2; r++) {
            const tr = visRows[r];
            if (!tr || tr.dataset.markedDelete === '1') continue;
            const rowVals = [];
            for (let c = qeSelection.c1; c <= qeSelection.c2; c++) {
                rowVals.push(extractCellTextForCopy(tr.children[c]));
            }
            lines.push(rowVals.join('\t'));
            exportedRows++;
        }

        return {
            text: lines.join('\r\n'),
            rowsCount: exportedRows,
            colsCount: qeSelection.c2 - qeSelection.c1 + 1
        };
    }

    async function writeTextToSystemClipboard(text) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            try {
                await navigator.clipboard.writeText(text);
                return true;
            } catch (_) {}
        }
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed; top:-9999px; left:-9999px; opacity:0;';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        let ok = false;
        try { ok = document.execCommand('copy'); } catch (_) {}
        document.body.removeChild(ta);
        return ok;
    }

    async function copyActiveQeSelection(fromButton = false) {
        const payload = buildClipboardStringFromSelection();
        if (!payload || (!payload.text && payload.rowsCount === 0)) {
            if (fromButton) alert('Najpierw zaznacz kolumnę (klikając jej nagłówek), wiersz (klikając Lp.) lub przeciągnij po komórkach.');
            return;
        }
        await writeTextToSystemClipboard(payload.text);
        if (typeof showToast === 'function') {
            showToast(`📋 Skopiowano (${payload.rowsCount} wierszy × ${payload.colsCount} kol.)!`, 'success');
        }
    }

    function applySmartValueToQeCell(td, rawVal) {
        if (!td) return;
        const ctrl = td.querySelector('input, select');
        if (!ctrl || ctrl.disabled) return;
        const v = String(rawVal ?? '').trim();

        if (ctrl.tagName === 'INPUT') {
            ctrl.value = v;
            if (ctrl.classList.contains('qe-insem') && typeof handleQuickEditInsemInput === 'function') {
                handleQuickEditInsemInput(ctrl);
            }
            return;
        }

        const low = v.toLowerCase();
        if (ctrl.classList.contains('qe-type')) {
            if (low.includes('jał') || low.includes('jal')) ctrl.value = 'jalowka';
            else if (low.includes('byk')) ctrl.value = 'byk';
            else if (low.includes('krow')) ctrl.value = 'krowa';
            if (typeof handleQuickEditRowTypeChange === 'function') handleQuickEditRowTypeChange(ctrl);
        } else if (ctrl.classList.contains('qe-spec')) {
            if (low.includes('opas')) ctrl.value = 'opas';
            else if (low.includes('mlek')) ctrl.value = 'mleko';
        } else if (ctrl.classList.contains('qe-status')) {
            if (low.includes('zasusz') || low === 'dried') ctrl.value = 'dried';
            else if (low.includes('cieln') || low === 'pregnant') ctrl.value = 'pregnant';
            else if (low.includes('usg') || low.includes('zaciel')) ctrl.value = 'usg';
            else if (low.includes('byk')) ctrl.value = 'byk';
            else if (low.includes('pust') || low === 'empty') ctrl.value = 'empty';
        }
    }

    function decorateQuickEditHeaders() {
        const ths = document.querySelectorAll('#quickEditTable thead th');
        ths.forEach((th, idx) => {
            if (idx === 0) {
                th.classList.add('qe-selectable-col');
                th.title = 'Kliknij, aby zaznaczyć całą tabelę';
            } else if (idx >= DATA_COL_MIN && idx <= DATA_COL_MAX) {
                th.classList.add('qe-selectable-col');
                th.title = 'Kliknij, aby zaznaczyć całą kolumnę (Shift+klik lub przeciągnij = kilka kolumn)';
            }
        });
    }

    function initQuickEditSelectionSystem() {
        injectQeSelectionStyles();
        const table = document.getElementById('quickEditTable');
        if (!table || table.dataset.qeSelectionBound === '1') return;
        table.dataset.qeSelectionBound = '1';

        const thead = table.querySelector('thead');
        const tbody = document.getElementById('quickEditTableBody');

        // 1. Kliknięcie i przeciąganie po nagłówkach kolumn (cała kolumna / cała tabela)
        thead?.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            const th = e.target.closest('th');
            if (!th) return;
            const colIdx = Array.from(th.parentElement.children).indexOf(th);
            const visRows = getVisibleQeRows();
            if (visRows.length === 0) return;

            if (colIdx === 0) {
                e.preventDefault();
                document.activeElement?.blur?.();
                qeAnchor = { row: 0, col: DATA_COL_MIN };
                setQeSelection(0, visRows.length - 1, DATA_COL_MIN, DATA_COL_MAX, 'all');
                return;
            }

            if (colIdx >= DATA_COL_MIN && colIdx <= DATA_COL_MAX) {
                e.preventDefault();
                document.activeElement?.blur?.();
                window.getSelection()?.removeAllRanges?.();

                if (e.shiftKey && qeAnchor.col !== null) {
                    setQeSelection(0, visRows.length - 1, qeAnchor.col, colIdx, 'column');
                } else {
                    qeAnchor = { row: 0, col: colIdx };
                    setQeSelection(0, visRows.length - 1, colIdx, colIdx, 'column');
                    isMouseDragging = true;
                    dragMode = 'cols';
                    dragStart = { row: 0, col: colIdx };
                }
            }
        });

        // 2. Kliknięcie w kolumnę Lp. (cały wiersz) oraz przeciąganie po komórkach danych
        tbody?.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            const td = e.target.closest('td');
            const tr = e.target.closest('tr');
            if (!td || !tr) return;

            const visRows = getVisibleQeRows();
            const rowIdx = visRows.indexOf(tr);
            const colIdx = Array.from(tr.children).indexOf(td);
            if (rowIdx === -1) return;

            // Kolumna 0 (Lp.) -> zaznaczenie całego wiersza
            if (colIdx === 0) {
                e.preventDefault();
                document.activeElement?.blur?.();
                window.getSelection()?.removeAllRanges?.();

                if (e.shiftKey && qeAnchor.row !== null) {
                    setQeSelection(qeAnchor.row, rowIdx, DATA_COL_MIN, DATA_COL_MAX, 'row');
                } else {
                    qeAnchor = { row: rowIdx, col: DATA_COL_MIN };
                    setQeSelection(rowIdx, rowIdx, DATA_COL_MIN, DATA_COL_MAX, 'row');
                    isMouseDragging = true;
                    dragMode = 'rows';
                    dragStart = { row: rowIdx, col: DATA_COL_MIN };
                }
                return;
            }

            if (colIdx < DATA_COL_MIN || colIdx > DATA_COL_MAX) return;

            // Tryb dotykowy 2-kliknięć ("🎯 Zaznacz zakres")
            if (touchRangeMode) {
                e.preventDefault();
                document.activeElement?.blur?.();
                if (!touchFirstCorner) {
                    clearQeSelection(false);
                    touchFirstCorner = { row: rowIdx, col: colIdx };
                    td.classList.add('qe-corner-anchor');
                    updateQeToolbarText();
                } else {
                    document.querySelectorAll('#quickEditTable .qe-corner-anchor').forEach(el => el.classList.remove('qe-corner-anchor'));
                    setQeSelection(touchFirstCorner.row, rowIdx, touchFirstCorner.col, colIdx, 'range');
                    touchFirstCorner = null;
                    touchRangeMode = false;
                    updateTouchRangeBtnUI();
                    updateQeToolbarText();
                }
                return;
            }

            // Shift + klik na komórce danych -> prostokąt od kotwicy do klikniętej komórki
            if (e.shiftKey && qeAnchor.row !== null && qeAnchor.col !== null) {
                e.preventDefault();
                document.activeElement?.blur?.();
                window.getSelection()?.removeAllRanges?.();
                setQeSelection(qeAnchor.row, rowIdx, qeAnchor.col, colIdx, 'range');
                return;
            }

            // Zwykłe kliknięcie: zapamiętaj kotwicę; jeśli ruszy myszką na sąsiednią komórkę -> zaznacz obszar
            clearQeSelection(false);
            qeAnchor = { row: rowIdx, col: colIdx };
            isMouseDragging = true;
            dragMode = 'cells';
            dragStart = { row: rowIdx, col: colIdx };
            dragMovedAcrossCells = false;
        });

        // 3. Aktualizacja zaznaczenia podczas przeciągania myszką
        document.addEventListener('mousemove', (e) => {
            if (!isMouseDragging || !isQuickEditModalOpen()) return;
            if ((e.buttons & 1) === 0) {
                isMouseDragging = false;
                dragMode = null;
                return;
            }

            const visRows = getVisibleQeRows();
            if (visRows.length === 0) return;

            if (dragMode === 'cols') {
                const th = e.target.closest('#quickEditTable thead th');
                if (!th) return;
                const cIdx = Array.from(th.parentElement.children).indexOf(th);
                if (cIdx >= DATA_COL_MIN && cIdx <= DATA_COL_MAX) {
                    setQeSelection(0, visRows.length - 1, dragStart.col, cIdx, 'column');
                }
                return;
            }

            const tr = e.target.closest('#quickEditTableBody tr');
            if (!tr) return;
            const rIdx = visRows.indexOf(tr);
            if (rIdx === -1) return;

            if (dragMode === 'rows') {
                setQeSelection(dragStart.row, rIdx, DATA_COL_MIN, DATA_COL_MAX, 'row');
                return;
            }

            if (dragMode === 'cells') {
                const td = e.target.closest('#quickEditTableBody td');
                if (!td) return;
                const rawCol = Array.from(tr.children).indexOf(td);
                const cIdx = Math.max(DATA_COL_MIN, Math.min(DATA_COL_MAX, rawCol));

                if (!dragMovedAcrossCells && (rIdx !== dragStart.row || cIdx !== dragStart.col)) {
                    dragMovedAcrossCells = true;
                    document.activeElement?.blur?.();
                    window.getSelection()?.removeAllRanges?.();
                }

                if (dragMovedAcrossCells) {
                    e.preventDefault();
                    setQeSelection(dragStart.row, rIdx, dragStart.col, cIdx, 'range');
                }
            }
        });

        document.addEventListener('mouseup', () => {
            isMouseDragging = false;
            dragMode = null;
        });

        // 4. Obsługa skrótów klawiszowych: Ctrl+C, Ctrl+A oraz Escape
        document.addEventListener('copy', (e) => {
            if (!isQuickEditModalOpen()) return;

            // Jeśli nie ma zaznaczonego obszaru, a użytkownik zaznaczył fragment tekstu wewnątrz jednego pola <input>, zostaw natywne kopiowanie
            if (!qeSelection) {
                const act = document.activeElement;
                if (act && act.tagName === 'INPUT' && act.selectionStart !== act.selectionEnd) {
                    return;
                }
                if (!act || !act.closest('#quickEditTableBody')) return;
            }

            const payload = buildClipboardStringFromSelection();
            if (!payload) return;

            e.clipboardData.setData('text/plain', payload.text);
            e.preventDefault();
            if (typeof showToast === 'function') {
                showToast(`📋 Skopiowano (${payload.rowsCount} wierszy × ${payload.colsCount} kol.)!`, 'success');
            }
        });

        document.addEventListener('keydown', (e) => {
            if (!isQuickEditModalOpen()) return;

            if (e.key === 'Escape' && (qeSelection || touchRangeMode)) {
                touchRangeMode = false;
                touchFirstCorner = null;
                updateTouchRangeBtnUI();
                clearQeSelection(true);
                return;
            }

            // Ctrl+A zaznacza całą tabelę (gdy nie edytujemy tekstu wewnątrz konkretnego pola lub gdy już mamy zaznaczony obszar)
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
                const act = document.activeElement;
                const isTypingInSearch = act && (act.id === 'qeSearchInput' || act.id === 'qeBulkHerdInput');
                if (isTypingInSearch) return;

                if (qeSelection || !act || act.tagName !== 'INPUT') {
                    const visRows = getVisibleQeRows();
                    if (visRows.length > 0) {
                        e.preventDefault();
                        act?.blur?.();
                        setQeSelection(0, visRows.length - 1, DATA_COL_MIN, DATA_COL_MAX, 'all');
                    }
                }
            }
        });

        // 5. Ulepszone wklejanie (Ctrl+V) na zaznaczoną kolumnę, wiersz lub zakres
        document.addEventListener('paste', (e) => {
            if (!isQuickEditModalOpen()) return;
            const act = document.activeElement;
            if (act && (act.id === 'qeSearchInput' || act.id === 'qeBulkHerdInput')) return;

            const inTableCtrl = act && act.closest('#quickEditTableBody') && (act.tagName === 'INPUT' || act.tagName === 'SELECT');
            if (!qeSelection && !inTableCtrl) return;

            const pasted = (e.clipboardData || window.clipboardData)?.getData('Text') || '';
            if (!pasted) return;

            // Pojedyncze wklejenie tekstu do aktywnego inputa (bez tabulatorów/nowych linii i bez zaznaczonego bloku) zostawiamy przeglądarce
            if (!qeSelection && inTableCtrl && act.tagName === 'INPUT' && !pasted.includes('\t') && !pasted.includes('\n')) {
                return;
            }

            e.preventDefault();
            e.stopImmediatePropagation();

            let lines = pasted.split(/\r?\n/);
            if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
            if (lines.length === 0) return;

            let visRows = getVisibleQeRows();
            let startR = 0, startC = DATA_COL_MIN;

            if (qeSelection) {
                startR = qeSelection.r1;
                startC = qeSelection.c1;

                // Jeśli skopiowano 1 wartość i wklejamy ją na zaznaczony wielokomórkowy obszar -> wypełnij cały zaznaczony obszar!
                const firstCols = lines[0].split('\t');
                if (lines.length === 1 && firstCols.length === 1 && (qeSelection.r2 > qeSelection.r1 || qeSelection.c2 > qeSelection.c1)) {
                    for (let r = qeSelection.r1; r <= qeSelection.r2; r++) {
                        const rowEl = visRows[r];
                        if (!rowEl || rowEl.dataset.markedDelete === '1') continue;
                        for (let c = qeSelection.c1; c <= qeSelection.c2; c++) {
                            applySmartValueToQeCell(rowEl.children[c], firstCols[0]);
                        }
                    }
                    if (typeof showToast === 'function') showToast('📋 Wklejono wartość w zaznaczony obszar!', 'success');
                    return;
                }
            } else if (inTableCtrl) {
                const td = act.closest('td');
                const tr = act.closest('tr');
                startR = visRows.indexOf(tr);
                startC = Array.from(tr.children).indexOf(td);
            }

            if (startR < 0 || startC < DATA_COL_MIN) return;

            lines.forEach((line, rOffset) => {
                while (startR + rOffset >= visRows.length) {
                    if (typeof addNewRowInQuickEdit === 'function') addNewRowInQuickEdit();
                    visRows = getVisibleQeRows();
                }
                const targetRow = visRows[startR + rOffset];
                if (!targetRow || targetRow.dataset.markedDelete === '1') return;
                const cols = line.split('\t');
                cols.forEach((val, cOffset) => {
                    const cIdx = startC + cOffset;
                    if (cIdx > DATA_COL_MAX) return;
                    applySmartValueToQeCell(targetRow.children[cIdx], val);
                });
            });

            if (typeof showToast === 'function') showToast('📋 Wklejono dane do tabeli!', 'success');
        }, true);
    }

    // Podpięcie pod otwieranie i filtrowanie modala Szybkiej Edycji
    if (typeof openQuickEditHerdModal === 'function') {
        const _prevOpenQe = openQuickEditHerdModal;
        openQuickEditHerdModal = function () {
            const res = _prevOpenQe.apply(this, arguments);
            ensureQeSelectionToolbar();
            initQuickEditSelectionSystem();
            decorateQuickEditHeaders();
            touchRangeMode = false;
            touchFirstCorner = null;
            updateTouchRangeBtnUI();
            clearQeSelection(true);
            return res;
        };
    }

    if (typeof filterQuickEditTable === 'function') {
        const _prevFilterQe = filterQuickEditTable;
        filterQuickEditTable = function () {
            const res = _prevFilterQe.apply(this, arguments);
            clearQeSelection(true);
            return res;
        };
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initQuickEditSelectionSystem);
    } else {
        initQuickEditSelectionSystem();
    }
})();
// =========================================================================
// ✅ MODUŁ ZBIORCZEGO GENEROWANIA I DRUKOWANIA PASZPORTÓW BYDŁA
// =========================================================================

let bulkPassportSelectedIds = new Set();

function ensureBulkPassportModalInjected() {
    if (document.getElementById('bulkPassportModal')) return;

    const modal = document.createElement('div');
    modal.id = 'bulkPassportModal';
    modal.className = 'modal';
    modal.style.zIndex = '10090';
    modal.onclick = (e) => { if (e.target === modal) closeModal('bulkPassportModal'); };

    modal.innerHTML = `
        <div class="modal-content" style="max-width: 680px; width: 95%; max-height: 92vh; padding: 18px; display: flex; flex-direction: column;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:10px;">
                <div>
                    <h3 style="margin:0; color:#1a5276; font-size:19px;">🪪 Zbiorcze generowanie paszportów</h3>
                    <small style="color:#666;">Wybierz sztuki ze stada i wydrukuj gotowe paszporty z kodami kreskowymi.</small>
                </div>
                <button type="button" style="background:none; border:none; font-size:26px; cursor:pointer; color:#888;" onclick="closeModal('bulkPassportModal')">✕</button>
            </div>

            <!-- Ustawienia wspólne dla wydruku -->
            <div style="background:#f4f7f9; border:1px solid #d5dfe6; border-radius:10px; padding:10px 12px; margin-bottom:10px; font-size:12.5px;">
                <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap:8px; margin-bottom:8px;">
                    <div>
                        <label style="font-weight:700; display:block; margin-bottom:3px; color:#1a5276;">Domyślny nr siedziby stada (gdy brak w karcie):</label>
                        <input type="text" id="bulkPassHerdInput" list="herdNumberList" placeholder="np. PL035087683001" style="width:100%; padding:7px 9px; border:1px solid #bbb; border-radius:6px; box-sizing:border-box; background:#fff;">
                    </div>
                    <div>
                        <label style="font-weight:700; display:block; margin-bottom:3px; color:#1a5276;">Układ na kartce A4:</label>
                        <select id="bulkPassLayoutSelect" style="width:100%; padding:7px 9px; border:1px solid #bbb; border-radius:6px; box-sizing:border-box; background:#fff; font-weight:700;">
                            <option value="1_per_page">📄 1 paszport na stronę A4 (pełny format)</option>
                            <option value="2_per_page">✂️ 2 paszporty na stronę A4 (kompaktowo)</option>
                        </select>
                    </div>
                </div>

                <div style="margin-bottom:8px;">
                    <label style="font-weight:700; display:block; margin-bottom:3px; color:#333;">Imię i nazwisko (nazwa) oraz adres posiadacza:</label>
                    <input type="text" id="bulkPassKeeperInput" placeholder="np. Jan Kowalski, ul. Wiejska 12, 19-100 Mońki" style="width:100%; padding:7px 9px; border:1px solid #bbb; border-radius:6px; box-sizing:border-box; background:#fff;">
                </div>

                <div style="display:flex; gap:14px; flex-wrap:wrap; padding-top:4px;">
                    <label style="display:flex; align-items:center; gap:6px; cursor:pointer; font-size:12px; color:#333;">
                        <input type="checkbox" id="bulkPassSaveMissingHerdCb" checked style="width:16px; height:16px; accent-color:#2e7d32;">
                        Zapisz ten nr siedziby w kartach wybranych sztuk, którym go brakuje
                    </label>
                    <label style="display:flex; align-items:center; gap:6px; cursor:pointer; font-size:12px; color:#555;">
                        <input type="checkbox" id="bulkPassOverrideAllHerdCb" style="width:16px; height:16px; accent-color:#1a5276;">
                        Użyj powyższego nr siedziby na wydruku dla wszystkich wybranych
                    </label>
                </div>
            </div>

            <!-- Pasek wyboru i wyszukiwania sztuk -->
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:8px;">
                <input type="search" id="bulkPassSearchInput" oninput="filterBulkPassportList()" placeholder="🔍 Szukaj kolczyka, typu, lokalizacji..." style="flex:1; min-width:170px; padding:8px 10px; border:1px solid #ccc; border-radius:8px; font-size:13px;">
                <div style="display:flex; gap:5px; flex-wrap:wrap;">
                    <button type="button" class="btn small" style="width:auto; margin:0; padding:7px 10px; background:#e8f5e9; color:#1b5e20; border:1px solid #a5d6a7; font-size:11.5px;" onclick="selectBulkPassportGroup('all')">🐄 Całe stado</button>
                    <button type="button" class="btn small" style="width:auto; margin:0; padding:7px 10px; background:#e3f2fd; color:#0d47a1; border:1px solid #90caf9; font-size:11.5px;" onclick="selectBulkPassportGroup('visible_herd')">👁️ Z aktywnego filtra</button>
                    <button type="button" class="btn small" style="width:auto; margin:0; padding:7px 10px; background:#eee; color:#444; font-size:11.5px;" onclick="selectBulkPassportGroup('none')">✖ Odznacz</button>
                </div>
            </div>

            <!-- Lista zwierząt z checkboxami -->
            <div id="bulkPassAnimalList" style="flex:1; min-height:180px; overflow-y:auto; border:1px solid #ccc; border-radius:8px; background:#fff;"></div>

            <!-- Stopka akcji -->
            <div style="margin-top:12px; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
                <span id="bulkPassCountInfo" style="font-size:13px; font-weight:800; color:#1a5276;">Wybrano: 0 szt.</span>
                <div style="display:flex; gap:8px;">
                    <button type="button" class="btn small" style="width:auto; margin:0; padding:10px 15px; background:#eee; color:#333;" onclick="closeModal('bulkPassportModal')">Anuluj</button>
                    <button type="button" id="bulkPassPrintBtn" class="btn btn-primary small" style="width:auto; margin:0; padding:10px 18px; background:#1a5276 !important; border-color:#154360 !important; font-size:13.5px;" onclick="generateAndPrintBulkPassports()">
                        🖨️ Generuj i drukuj (0)
                    </button>
                </div>
            </div>
        </div>
    `;

    document.body.appendChild(modal);
}

// Dopięcie skrótu "🪪 Paszporty" również do pływającego paska zaznaczenia na liście stada
if (typeof toggleMassAnimalSelection === 'function') {
    const _prevToggleMassSelection = toggleMassAnimalSelection;
    toggleMassAnimalSelection = function () {
        _prevToggleMassSelection.apply(this, arguments);
        const bar = document.getElementById('massAnimalActionBar');
        if (bar && !document.getElementById('massAnimalPassportBtn')) {
            const passBtn = document.createElement('button');
            passBtn.id = 'massAnimalPassportBtn';
            passBtn.type = 'button';
            passBtn.style.cssText = 'background:#1a5276; color:white; border:1px solid #fff; padding:8px 14px; border-radius:20px; font-weight:bold; cursor:pointer;';
            passBtn.innerHTML = '🪪 Paszporty';
            passBtn.onclick = () => openBulkPassportModal();
            const countSpan = document.getElementById('massAnimalCount');
            if (countSpan && countSpan.nextSibling) {
                bar.insertBefore(passBtn, countSpan.nextSibling);
            } else {
                bar.prepend(passBtn);
            }
        }
    };
}

async function openBulkPassportModal() {
    if (!myHerd || myHerd.length === 0) {
        return alert("Twoje stado jest puste — dodaj najpierw zwierzęta.");
    }

    ensureBulkPassportModalInjected();
    if (typeof refreshHerdNumberDatalist === 'function') refreshHerdNumberDatalist();

    const herdInp = document.getElementById('bulkPassHerdInput');
    const keeperInp = document.getElementById('bulkPassKeeperInput');
    const searchInp = document.getElementById('bulkPassSearchInput');

    if (herdInp && !herdInp.value) herdInp.value = getDefaultUserHerdNumber();
    if (searchInp) searchInp.value = '';

    // Domyślne zaznaczenie: jeśli rolnik zaznaczył sztuki checkboxami na liście stada -> użyj ich; inaczej zaznacz aktualnie widoczne
    bulkPassportSelectedIds.clear();
    const checkedOnList = Array.from(document.querySelectorAll('.mass-animal-cb:checked')).map(cb => cb.value);

    if (checkedOnList.length > 0) {
        checkedOnList.forEach(id => bulkPassportSelectedIds.add(id));
    } else if (Array.isArray(window.currentVisibleHerd) && window.currentVisibleHerd.length > 0) {
        window.currentVisibleHerd.forEach(a => bulkPassportSelectedIds.add(a.id));
    } else {
        myHerd.forEach(a => bulkPassportSelectedIds.add(a.id));
    }

    renderBulkPassportAnimalList();
    document.getElementById('bulkPassportModal').style.display = 'flex';

    if (keeperInp && !keeperInp.value && typeof resolveKeeperFullDetails === 'function') {
        keeperInp.value = await resolveKeeperFullDetails();
    }
}

function renderBulkPassportAnimalList() {
    const listEl = document.getElementById('bulkPassAnimalList');
    if (!listEl) return;
    listEl.innerHTML = '';

    const sorted = [...(myHerd || [])].sort((a, b) => {
        const order = { krowa: 1, jalowka: 2, byk: 3 };
        const diff = (order[a.type] || 9) - (order[b.type] || 9);
        if (diff !== 0) return diff;
        return String(a.tag || '').localeCompare(String(b.tag || ''), 'pl');
    });

    sorted.forEach(a => {
        const isChecked = bulkPassportSelectedIds.has(a.id);
        const typeLabel = (a.type || '').toUpperCase();
        const herdStr = a.herdNumber ? `🏠 ${a.herdNumber}` : '🏠 (użyje domyślnego)';
        const dobStr = a.dob ? isoToPLDate(a.dob) : 'brak daty ur.';
        const locStr = a.location ? ` • 📍 ${a.location}` : '';

        const row = document.createElement('label');
        row.className = 'bulk-pass-item';
        row.dataset.search = `${a.tag || ''} ${a.type || ''} ${a.location || ''} ${a.herdNumber || ''} ${a.breed || ''}`.toLowerCase();
        row.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding:9px 12px; border-bottom:1px solid #f0f0f0; cursor:pointer; gap:10px;';

        row.innerHTML = `
            <div style="flex:1; min-width:0;">
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                    <strong style="font-size:14.5px; color:${getTagColor(a)};">${escHtmlSafe(a.tag)}${getTagIcon(a)}</strong>
                    <span style="font-size:10.5px; background:#eee; color:#333; padding:1px 7px; border-radius:8px; font-weight:700;">${escHtmlSafe(typeLabel)}</span>
                    ${a.breed ? `<span style="font-size:10.5px; background:#e8f5e9; color:#1b5e20; padding:1px 6px; border-radius:6px; font-weight:700;">${escHtmlSafe(a.breed)}</span>` : ''}
                </div>
                <div style="font-size:11.5px; color:#666; margin-top:2px;">
                    📅 Ur.: ${escHtmlSafe(dobStr)} • ${escHtmlSafe(herdStr)}${escHtmlSafe(locStr)}
                </div>
            </div>
            <input type="checkbox" class="bulk-pass-cb" value="${a.id}" ${isChecked ? 'checked' : ''} style="width:22px; height:22px; accent-color:#1a5276; cursor:pointer; flex-shrink:0;">
        `;

        const cb = row.querySelector('.bulk-pass-cb');
        cb.addEventListener('change', () => {
            if (cb.checked) bulkPassportSelectedIds.add(a.id);
            else bulkPassportSelectedIds.delete(a.id);
            updateBulkPassportCounterUI();
        });

        listEl.appendChild(row);
    });

    filterBulkPassportList();
    updateBulkPassportCounterUI();
}

function filterBulkPassportList() {
    const q = (document.getElementById('bulkPassSearchInput')?.value || '').toLowerCase().trim();
    document.querySelectorAll('#bulkPassAnimalList .bulk-pass-item').forEach(row => {
        row.style.display = (!q || row.dataset.search.includes(q)) ? 'flex' : 'none';
    });
}

function selectBulkPassportGroup(mode) {
    if (mode === 'none') {
        bulkPassportSelectedIds.clear();
    } else if (mode === 'all') {
        (myHerd || []).forEach(a => bulkPassportSelectedIds.add(a.id));
    } else if (mode === 'visible_herd') {
        bulkPassportSelectedIds.clear();
        const source = (Array.isArray(window.currentVisibleHerd) && window.currentVisibleHerd.length > 0)
            ? window.currentVisibleHerd
            : (myHerd || []);
        source.forEach(a => bulkPassportSelectedIds.add(a.id));
    }

    document.querySelectorAll('#bulkPassAnimalList .bulk-pass-cb').forEach(cb => {
        cb.checked = bulkPassportSelectedIds.has(cb.value);
    });
    updateBulkPassportCounterUI();
}

function updateBulkPassportCounterUI() {
    const cnt = bulkPassportSelectedIds.size;
    const total = (myHerd || []).length;
    const infoEl = document.getElementById('bulkPassCountInfo');
    const btnEl = document.getElementById('bulkPassPrintBtn');
    if (infoEl) infoEl.textContent = `Wybrano: ${cnt} z ${total} szt.`;
    if (btnEl) {
        btnEl.textContent = `🖨️ Generuj i drukuj (${cnt})`;
        btnEl.disabled = cnt === 0;
        btnEl.style.opacity = cnt === 0 ? '0.5' : '1';
    }
}

function createBarcodeSvgMarkup(codeValue, heightPx) {
    if (!codeValue) return '';
    const tempSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    renderBarcodeIntoSvg(tempSvg, codeValue, heightPx);
    return tempSvg.outerHTML || '';
}

function buildSinglePassportPrintMarkup(animal, options) {
    const isCompact = options.compact === true;
    const herdNum = options.overrideAllHerd
        ? options.defaultHerdNum
        : ((animal.herdNumber && String(animal.herdNumber).trim()) ? String(animal.herdNumber).trim().toUpperCase() : options.defaultHerdNum);

    const breedCode = (animal.breed || ((animal.spec === 'opas' || animal.type === 'byk') ? 'MM' : 'HO')).trim().toUpperCase();
    const breedFull = ARIMR_BREED_NAMES[breedCode] || breedCode || '---';
    const sexPL = animal.type === 'byk' ? 'SAMIEC (♂)' : 'SAMICA (♀)';
    const sexEN = animal.type === 'byk' ? 'MALE' : 'FEMALE';
    const dobPL = isoToPLDate(animal.dob) || '---';
    const arrivalDateStr = dobPL !== '---' ? dobPL : '';
    const countryStr = detectCountryFromEarTag(animal.tag);
    const motherTag = animal.motherTag || '---';
    const fatherInfo = animal.fatherSemen || '---';
    const tagParts = formatEarTagDisplay(animal.tag);
    const keeperInfo = options.keeperInfo || '';

    const animalBarcodeSvg = createBarcodeSvgMarkup(animal.tag, isCompact ? 28 : 38);
    const herdBarcodeSvg = herdNum ? createBarcodeSvgMarkup(herdNum, isCompact ? 24 : 32) : '';

    const padBox = isCompact ? '6px 10px' : '9px 12px';
    const emptyRowsCount = isCompact ? 1 : 3;
    const rowHeightPx = isCompact ? 24 : 34;

    let emptyTransferRows = '';
    for (let i = 0; i < emptyRowsCount; i++) {
        emptyTransferRows += `<tr style="height:${rowHeightPx}px;"><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td><td style="border:1px solid #000;"></td></tr>`;
    }

    return `
        <div class="arimr-passport-doc" style="font-family: Arial, Helvetica, sans-serif; color: #000; font-size: ${isCompact ? '9.5px' : '11px'}; line-height: 1.25;">
            <div style="border: 2px solid #000; padding: ${padBox}; background: #f4f8f4; display: flex; justify-content: space-between; align-items: center; gap: 10px;">
                <div style="display:flex; align-items:center; gap:8px;">
                    <div style="width:${isCompact ? '34px' : '42px'}; height:${isCompact ? '34px' : '42px'}; border:1.5px solid #000; border-radius:5px; display:flex; flex-direction:column; align-items:center; justify-content:center; font-weight:900; background:#fff; font-size:${isCompact ? '11px' : '13px'};">
                        <span>PL</span>
                        <span style="font-size:7px; font-weight:700;">UE / EU</span>
                    </div>
                    <div>
                        <div style="font-size:${isCompact ? '9.5px' : '11px'}; font-weight:900;">RZECZPOSPOLITA POLSKA <span style="font-weight:normal; font-size:8px;">/ REPUBLIC OF POLAND</span></div>
                        <div style="font-size:${isCompact ? '8.5px' : '10px'}; font-weight:800; color:#1b5e20;">AGENCJA RESTRUKTURYZACJI I MODERNIZACJI ROLNICTWA</div>
                        <div style="font-size:7.5px; color:#444;">SYSTEM IDENTYFIKACJI I REJESTRACJI ZWIERZĄT (KARTA PASZPORTOWA SZTUKI)</div>
                    </div>
                </div>
                <div style="text-align:right;">
                    <div style="font-size:${isCompact ? '14px' : '17px'}; font-weight:900; letter-spacing:0.8px;">PASZPORT BYDŁA</div>
                    <div style="font-size:8px; font-weight:700; color:#333;">CATTLE PASSPORT • ${escHtmlSafe(options.issueDatePL)}</div>
                </div>
            </div>

            <div style="border: 2px solid #000; border-top: none; padding: ${padBox};">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; border-bottom:1.5px solid #000; padding-bottom:6px; margin-bottom:6px;">
                    <div>
                        <div style="font-size:8px; color:#333; font-weight:700;">1. Numer identyfikacyjny zwierzęcia / Animal identification number:</div>
                        <div style="margin-top:2px; font-family:'Courier New', monospace; font-weight:900; letter-spacing:1px;">
                            <span style="font-size:${isCompact ? '15px' : '18px'};">${escHtmlSafe(tagParts.prefix)}</span>
                            ${tagParts.highlight ? `<span style="font-size:${isCompact ? '20px' : '24px'}; background:#f0f0f0; padding:1px 5px; border:1px solid #888; margin-left:3px;">${escHtmlSafe(tagParts.highlight)}</span><span style="font-size:${isCompact ? '15px' : '18px'}; margin-left:3px;">${escHtmlSafe(tagParts.checkDigit)}</span>` : ''}
                        </div>
                    </div>
                    <div style="text-align:right;">${animalBarcodeSvg}</div>
                </div>

                <table style="width:100%; border-collapse:collapse; font-size:${isCompact ? '9.5px' : '10.5px'};">
                    <tr>
                        <td style="border:1px solid #000; padding:4px 6px; width:24%;">
                            <div style="font-size:7.5px; color:#444;">2. Data urodzenia / Date of birth</div>
                            <div style="font-size:${isCompact ? '11px' : '12.5px'}; font-weight:800; margin-top:1px;">${escHtmlSafe(dobPL)}</div>
                        </td>
                        <td style="border:1px solid #000; padding:4px 6px; width:26%;">
                            <div style="font-size:7.5px; color:#444;">3. Płeć / Sex</div>
                            <div style="font-size:${isCompact ? '11px' : '12px'}; font-weight:800; margin-top:1px;">${escHtmlSafe(sexPL)} <span style="font-size:8px; font-weight:normal;">/ ${sexEN}</span></div>
                        </td>
                        <td style="border:1px solid #000; padding:4px 6px; width:50%;" colspan="2">
                            <div style="font-size:7.5px; color:#444;">4. Rasa lub typ użytkowy / Breed code</div>
                            <div style="font-size:${isCompact ? '10.5px' : '11.5px'}; font-weight:800; margin-top:1px;">${escHtmlSafe(breedFull)}</div>
                        </td>
                    </tr>
                    <tr>
                        <td style="border:1px solid #000; padding:4px 6px;" colspan="2">
                            <div style="font-size:7.5px; color:#444;">5. Numer identyfikacyjny matki / Dam's ID</div>
                            <div style="font-size:${isCompact ? '11px' : '12px'}; font-weight:800; font-family:'Courier New', monospace; margin-top:1px;">${escHtmlSafe(motherTag)}</div>
                        </td>
                        <td style="border:1px solid #000; padding:4px 6px; width:25%;">
                            <div style="font-size:7.5px; color:#444;">6. Kraj urodzenia / Country</div>
                            <div style="font-size:${isCompact ? '10px' : '11px'}; font-weight:800; margin-top:1px;">${escHtmlSafe(countryStr)}</div>
                        </td>
                        <td style="border:1px solid #000; padding:4px 6px; width:25%;">
                            <div style="font-size:7.5px; color:#444;">7. Ojciec (Buhaj / Nasienie)</div>
                            <div style="font-size:${isCompact ? '10px' : '11px'}; font-weight:700; margin-top:1px;">${escHtmlSafe(fatherInfo)}</div>
                        </td>
                    </tr>
                </table>
            </div>

            <div style="border: 2px solid #000; border-top: none; padding: ${padBox}; background: #fcfdfc;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:4px;">
                    <div>
                        <div style="font-size:8px; color:#333; font-weight:700;">8. Numer siedziby stada / Holding identification number:</div>
                        <div style="font-size:${isCompact ? '14px' : '16.5px'}; font-weight:900; font-family:'Courier New', monospace; letter-spacing:1px; margin-top:1px;">
                            ${herdNum ? escHtmlSafe(herdNum) : '---'}
                        </div>
                    </div>
                    <div style="text-align:right;">${herdBarcodeSvg}</div>
                </div>
                <div style="border-top:1px solid #aaa; padding-top:4px;">
                    <div style="font-size:7.5px; color:#444;">9. Imię i nazwisko (nazwa) oraz adres posiadacza zwierzęcia / Keeper's name and address:</div>
                    <div style="font-size:${isCompact ? '10.5px' : '11.5px'}; font-weight:800; margin-top:1px;">
                        ${keeperInfo ? escHtmlSafe(keeperInfo) : '........................................................................................................................'}
                    </div>
                </div>
            </div>

            <div style="border: 2px solid #000; border-top: none; padding: ${padBox};">
                <div style="font-size:8.5px; font-weight:900; text-transform:uppercase; margin-bottom:4px;">
                    10. Kolejni posiadacze zwierzęcia / Subsequent keepers
                </div>
                <table style="width:100%; border-collapse:collapse; font-size:${isCompact ? '8.5px' : '9.5px'};">
                    <thead>
                        <tr style="background:#eaeaea;">
                            <th style="border:1px solid #000; padding:3px; width:16%; text-align:center;">Data przybycia</th>
                            <th style="border:1px solid #000; padding:3px; width:24%; text-align:center;">Numer siedziby stada</th>
                            <th style="border:1px solid #000; padding:3px; width:38%; text-align:left;">Imię, nazwisko (nazwa) i adres posiadacza</th>
                            <th style="border:1px solid #000; padding:3px; width:22%; text-align:center;">Podpis posiadacza</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr style="height:${rowHeightPx}px;">
                            <td style="border:1px solid #000; padding:3px; text-align:center; font-weight:700;">${escHtmlSafe(arrivalDateStr)}</td>
                            <td style="border:1px solid #000; padding:3px; text-align:center; font-family:'Courier New', monospace; font-weight:800;">${escHtmlSafe(herdNum)}</td>
                            <td style="border:1px solid #000; padding:3px;">${escHtmlSafe(keeperInfo)}</td>
                            <td style="border:1px solid #000; padding:3px;"></td>
                        </tr>
                        ${emptyTransferRows}
                    </tbody>
                </table>
            </div>

            <div style="border: 2px solid #000; border-top: none; display: grid; grid-template-columns: 1fr 1fr;">
                <div style="padding:6px 10px; border-right:1px solid #000; display:flex; flex-direction:column; justify-content:space-between; min-height:${isCompact ? '48px' : '72px'};">
                    <div style="font-size:8px; font-weight:800;">11. Potwierdzenie zgodności danych przez posiadacza:</div>
                    <div style="display:flex; justify-content:space-between; font-size:7.5px; color:#444; border-top:1px dotted #666; padding-top:2px; margin-top:${isCompact ? '18px' : '32px'};">
                        <span>Miejscowość, data</span>
                        <span>Czytelny podpis posiadacza</span>
                    </div>
                </div>
                <div style="padding:6px 10px; display:flex; flex-direction:column; justify-content:space-between; min-height:${isCompact ? '48px' : '72px'};">
                    <div style="font-size:8px; font-weight:800;">12. Informacja o śmierci lub uboju zwierzęcia:</div>
                    <div style="font-size:7.5px; color:#333; margin-top:2px;">Nr rzeźni / zakładu: ................................. Data: ....................</div>
                    <div style="text-align:center; font-size:7.5px; color:#444; border-top:1px dotted #666; padding-top:2px; margin-top:${isCompact ? '10px' : '18px'};">
                        Pieczęć i podpis urzędowego lekarza weterynarii
                    </div>
                </div>
            </div>
        </div>
    `;
}

function generateAndPrintBulkPassports() {
    if (bulkPassportSelectedIds.size === 0) {
        return alert("Zaznacz przynajmniej jedną sztukę do wydruku.");
    }

    const defaultHerdNum = (document.getElementById('bulkPassHerdInput')?.value || '').trim().toUpperCase();
    const keeperInfo = (document.getElementById('bulkPassKeeperInput')?.value || '').trim();
    const layoutMode = document.getElementById('bulkPassLayoutSelect')?.value || '1_per_page';
    const saveMissingHerd = Boolean(document.getElementById('bulkPassSaveMissingHerdCb')?.checked);
    const overrideAllHerd = Boolean(document.getElementById('bulkPassOverrideAllHerdCb')?.checked);

    if (currentUser && keeperInfo) {
        localStorage.setItem(`kl_passport_keeper_${currentUser.uid}`, keeperInfo);
    }

    // Zachowujemy kolejność sztuk widoczną na liście w modalu
    const orderedIds = Array.from(document.querySelectorAll('#bulkPassAnimalList .bulk-pass-cb:checked')).map(cb => cb.value);
    const selectedAnimals = orderedIds
        .map(id => (myHerd || []).find(a => a.id === id))
        .filter(Boolean);

    if (selectedAnimals.length === 0) return;

    // Otwieramy okno synchronicznie (odporne na blokady pop-upów na telefonach)
    const printWin = window.open('', '_blank', 'width=940,height=840,scrollbars=yes');
    if (!printWin) {
        return alert('Zablokowano okienko wydruku. Zezwól na wyskakujące okienka w przeglądarce.');
    }

    // Opcjonalny zapis brakującego nr siedziby stada w tle do Firebase
    if (saveMissingHerd && defaultHerdNum) {
        const missingAnimals = selectedAnimals.filter(a => !a.herdNumber || !String(a.herdNumber).trim());
        if (missingAnimals.length > 0) {
            let batch = db.batch();
            let ops = 0;
            missingAnimals.forEach(a => {
                a.herdNumber = defaultHerdNum;
                if (ops < 450) {
                    batch.update(db.collection('animals').doc(a.id), { herdNumber: defaultHerdNum });
                    ops++;
                }
            });
            if (ops > 0) batch.commit().catch(err => console.warn("Zapis nr siedziby w tle:", err));
        }
    }

    const issueDatePL = new Date().toLocaleDateString('pl-PL');
    const isTwoPerPage = (layoutMode === '2_per_page');
    let sheetsHtml = '';

    if (!isTwoPerPage) {
        sheetsHtml = selectedAnimals.map(animal => `
            <div class="passport-page-sheet">
                ${buildSinglePassportPrintMarkup(animal, {
                    compact: false,
                    defaultHerdNum,
                    overrideAllHerd,
                    keeperInfo,
                    issueDatePL
                })}
                <div style="margin-top:5px; font-size:7.5px; color:#555; display:flex; justify-content:space-between;">
                    <span>Karta paszportowa wygenerowana z systemu ewidencji stada KL-Mobile</span>
                    <span>*Dokument pomocniczy (w obrocie urzędowym paszport wydaje ARiMR / IRZplus)</span>
                </div>
            </div>
        `).join('');
    } else {
        for (let i = 0; i < selectedAnimals.length; i += 2) {
            const first = selectedAnimals[i];
            const second = selectedAnimals[i + 1];
            sheetsHtml += `
                <div class="passport-page-sheet">
                    ${buildSinglePassportPrintMarkup(first, {
                        compact: true,
                        defaultHerdNum,
                        overrideAllHerd,
                        keeperInfo,
                        issueDatePL
                    })}
                    ${second ? `
                        <div style="border-top: 1.5px dashed #888; margin: 9mm 0; text-align: center; font-size: 9px; color: #666; line-height: 0;">
                            <span style="background:#fff; padding:0 8px;">✂️ linia cięcia</span>
                        </div>
                        ${buildSinglePassportPrintMarkup(second, {
                            compact: true,
                            defaultHerdNum,
                            overrideAllHerd,
                            keeperInfo,
                            issueDatePL
                        })}
                    ` : ''}
                </div>
            `;
        }
    }

    printWin.document.write(`
        <!DOCTYPE html>
        <html lang="pl">
        <head>
            <meta charset="utf-8">
            <title>Paszporty Bydła (${selectedAnimals.length} szt.)</title>
            <style>
                body { background: #525659; margin: 0; padding: 0; font-family: Arial, Helvetica, sans-serif; }
                .top-print-bar { position: sticky; top: 0; background: #1a5276; color: #fff; padding: 10px 16px; display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; z-index: 100; box-shadow: 0 2px 8px rgba(0,0,0,0.3); }
                .top-print-bar button { padding: 9px 18px; border: none; border-radius: 6px; font-size: 14px; font-weight: bold; cursor: pointer; color: #fff; }
                .passport-page-sheet {
                    background: #fff;
                    width: 210mm;
                    max-width: 100%;
                    margin: 16px auto;
                    padding: 10mm 12mm;
                    box-sizing: border-box;
                    box-shadow: 0 4px 16px rgba(0,0,0,0.3);
                }
                @media print {
                    body { background: #fff; margin: 0; padding: 0; }
                    .top-print-bar { display: none !important; }
                    .passport-page-sheet {
                        width: 100%;
                        margin: 0;
                        padding: 0;
                        box-shadow: none;
                        page-break-inside: avoid;
                        break-inside: avoid;
                        page-break-after: always;
                        break-after: page;
                    }
                    .passport-page-sheet:last-child {
                        page-break-after: auto;
                        break-after: auto;
                    }
                    @page { size: A4 portrait; margin: 9mm 10mm; }
                }
            </style>
        </head>
        <body>
            <div class="top-print-bar">
                <span style="font-weight:bold; font-size:14px;">🪪 Wygenerowano paszporty: ${selectedAnimals.length} szt.</span>
                <div style="display:flex; gap:8px;">
                    <button style="background:#27ae60;" onclick="window.print()">🖨️ Drukuj / Zapisz jako PDF</button>
                    <button style="background:#c0392b;" onclick="window.close()">❌ Zamknij</button>
                </div>
            </div>
            ${sheetsHtml}
        </body>
        </html>
    `);
    printWin.document.close();
    printWin.focus();
    closeModal('bulkPassportModal');
}
// =========================================================================
// ✅ MODUŁ SYNCHRONIZACJI STADA Z PDF IRZplus + POPRAWKA PASZPORTU (v5)
// =========================================================================

(function () {
    // --- 1. NAPRAWA POSIADACZA W PASZPORCIE BYDŁA (CZYSZCZENIE BŁĘDNEGO CACHE) ---
    try {
        Object.keys(localStorage).forEach(k => {
            if (k.startsWith('kl_passport_keeper_') && !k.startsWith('kl_passport_keeper_v5_')) {
                localStorage.removeItem(k);
            }
        });
    } catch (_) {}

    if (typeof cachedKeeperAddressString !== 'undefined') {
        cachedKeeperAddressString = null;
    }

    // Pobiera dane wyłącznie z konta zalogowanego hodowcy (nigdy z obcych klientów lecznicy)
    window.resolveKeeperFullDetails = async function () {
        if (!currentUser) return '';
        const lsKey = `kl_passport_keeper_v5_${currentUser.uid}`;
        try {
            const savedManual = localStorage.getItem(lsKey);
            if (savedManual && savedManual.trim()) return savedManual.trim();
        } catch (_) {}

        if (currentUser.posiadaczDanePaszport && String(currentUser.posiadaczDanePaszport).trim()) {
            return String(currentUser.posiadaczDanePaszport).trim();
        }

        const fullName = `${currentUser.Imie || ''} ${currentUser.Nazwisko || ''}`.trim();
        const ownAddr = String(currentUser.Adres || currentUser.adres || '').trim();
        return [fullName, ownAddr].filter(Boolean).join(', ');
    };

    // Zapisuje ręcznie wpisany adres posiadacza dopiero wtedy, gdy użytkownik sam go zmieni w polu
    document.addEventListener('input', (e) => {
        if (!currentUser || !e.target) return;
        if (e.target.id === 'passInpKeeperInfo' || e.target.id === 'bulkPassKeeperInput') {
            const val = e.target.value.trim();
            try {
                if (val) localStorage.setItem(`kl_passport_keeper_v5_${currentUser.uid}`, val);
                else localStorage.removeItem(`kl_passport_keeper_v5_${currentUser.uid}`);
            } catch (_) {}
        }
    });

    if (typeof savePassportExtrasToAnimal === 'function') {
        const _origSavePassExtras = savePassportExtrasToAnimal;
        window.savePassportExtrasToAnimal = function () {
            const keeperVal = (document.getElementById('passInpKeeperInfo')?.value || '').trim();
            if (currentUser && currentUser.id) {
                try {
                    if (keeperVal) localStorage.setItem(`kl_passport_keeper_v5_${currentUser.uid}`, keeperVal);
                    else localStorage.removeItem(`kl_passport_keeper_v5_${currentUser.uid}`);
                } catch (_) {}
                currentUser.posiadaczDanePaszport = keeperVal;
                db.collection('konfiguracja').doc(currentUser.id).update({
                    posiadaczDanePaszport: keeperVal
                }).catch(() => {});
            }
            return _origSavePassExtras.apply(this, arguments);
        };
    }

    if (typeof openBulkPassportModal === 'function') {
        const _origOpenBulkPass = openBulkPassportModal;
        window.openBulkPassportModal = async function () {
            const keeperInp = document.getElementById('bulkPassKeeperInput');
            if (keeperInp) keeperInp.value = '';
            return _origOpenBulkPass.apply(this, arguments);
        };
    }

    // --- 2. SYNCHRONIZACJA STADA Z PLIKAMI PDF IRZplus (WERSJA v5) ---
    const PDFJS_CDN_MAIN = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
    const PDFJS_CDN_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

    let irzLoadedFiles = [];
    let irzMergedAnimals = new Map();
    let irzUploadedHoldings = new Set();
    let irzActiveTab = 'new';

    let irzNewItems = [];
    let irzUpdateItems = [];
    let irzMissingItems = [];

    const esc = (v) => String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    function normEarTag(tag) {
        return String(tag || '').replace(/[\s\-]/g, '').toUpperCase();
    }

    // Wyciąga numer działalności z PDF WYŁĄCZNIE z formatu z myślnikiem: 9 cyfr - 3 cyfry (np. 070421595-001 -> PL070421595001)
    function extractHoldingFromPdfText(text) {
        if (!text) return '';
        const m = String(text).match(/(?:^|[^A-Z0-9])(?:PL\s*)?(\d{9})\s*-\s*(\d{3})(?!\d)/i);
        return m ? `PL${m[1]}${m[2]}` : '';
    }

    function normalizeIrzHoldingNumber(raw) {
        const clean = String(raw || '').trim().toUpperCase();
        if (!clean) return '';
        const fromDash = extractHoldingFromPdfText(clean);
        if (fromDash) return fromDash;
        const stripped = clean.replace(/[\s\-]/g, '');
        if (/^\d{12}$/.test(stripped)) return `PL${stripped}`;
        if (/^PL\d{12}$/.test(stripped)) return stripped;
        return stripped;
    }

    // Sprawdza, czy kod jest prawdziwym numerem siedziby, a nie kolczykiem zwierzęcia
    function isValidHoldingCode(code, knownEarTagsSet) {
        const norm = normalizeIrzHoldingNumber(code);
        if (!/^PL\d{12}$/.test(norm)) return false;
        if (knownEarTagsSet && knownEarTagsSet.has(norm)) return false;
        return true;
    }

    function isOneEditAway(s1, s2) {
        if (!s1 || !s2 || s1 === s2) return false;
        const len1 = s1.length, len2 = s2.length;
        if (Math.abs(len1 - len2) > 1) return false;
        let i = 0, j = 0, edits = 0;
        while (i < len1 && j < len2) {
            if (s1[i] === s2[j]) {
                i++; j++;
            } else {
                edits++;
                if (edits > 1) return false;
                if (len1 > len2) i++;
                else if (len2 > len1) j++;
                else { i++; j++; }
            }
        }
        if (i < len1 || j < len2) edits++;
        return edits === 1;
    }

    function dmyToIso(dmyStr) {
        if (!dmyStr) return '';
        const m = String(dmyStr).trim().match(/^(\d{2})[.\-/](\d{2})[.\-/](\d{4})$/);
        if (m) return `${m[3]}-${m[2]}-${m[1]}`;
        if (/^\d{4}-\d{2}-\d{2}$/.test(dmyStr)) return dmyStr;
        return '';
    }

    function isoToPL(isoStr) {
        if (!isoStr) return '---';
        const m = String(isoStr).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
        return m ? `${m[3]}.${m[2]}.${m[1]}` : isoStr;
    }

    function mapPolishBreedToArimrCode(rawBreed) {
        const b = String(rawBreed || '').toLowerCase().replace(/\s+/g, ' ').trim();
        if (!b) return '';
        if (/^[a-z]{2,3}$/i.test(b)) return b.toUpperCase();
        if (b.includes('holszty') || b.includes('fryzyj')) return b.includes('czerwon') ? 'RW' : 'HO';
        if (b.includes('krzyżówka') || b.includes('krzyzowka') || b.includes('mieszaniec') || b.includes('mieszance')) {
            return (b.includes('mięsn') || b.includes('miesn')) ? 'MM' : 'MS';
        }
        if (b.includes('simental') || b.includes('simmental')) return 'SM';
        if (b.includes('limousin')) return 'LM';
        if (b.includes('charolais')) return 'CH';
        if (b.includes('hereford')) return 'HH';
        if (b.includes('angus')) return b.includes('czerwon') ? 'AR' : 'AN';
        if (b.includes('belgijsk')) return 'BB';
        if (b.includes('blonde')) return 'BD';
        if (b.includes('piemont')) return 'PI';
        if (b.includes('salers')) return 'SL';
        if (b.includes('montbeliard')) return 'MO';
        if (b.includes('jersey')) return 'JE';
        if (b.includes('brown swiss') || b.includes('szwyck')) return 'BS';
        if (b.includes('norwesk')) return 'NR';
        if (b.includes('białogrzbiet') || b.includes('bialogrzbiet')) return 'BG';
        if (b.includes('polska czerwona')) return 'RP';
        if (b.includes('polska czarno')) return 'ZB';
        if (b.includes('polska czerwono')) return 'ZR';
        return '';
    }

    async function ensurePdfJsReady() {
        if (typeof window.pdfjsLib === 'undefined') {
            await new Promise((resolve, reject) => {
                const s = document.createElement('script');
                s.src = PDFJS_CDN_MAIN;
                s.onload = resolve;
                s.onerror = () => reject(new Error('Nie udało się pobrać biblioteki czytnika PDF.'));
                document.head.appendChild(s);
            });
        }
        if (window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions) {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_CDN_WORKER;
        }
    }

    function normalizePageItems(rawItems) {
        const clean = [];
        for (const it of rawItems) {
            if (!it.str || !it.str.trim()) continue;
            clean.push({
                str: it.str.trim(),
                x: it.transform[4],
                y: it.transform[5],
                w: it.width || 0
            });
        }
        clean.sort((a, b) => {
            if (Math.abs(b.y - a.y) > 2.5) return b.y - a.y;
            return a.x - b.x;
        });

        const merged = [];
        for (const item of clean) {
            const prev = merged[merged.length - 1];
            if (prev && Math.abs(prev.y - item.y) <= 2.2) {
                const gap = item.x - (prev.x + prev.w);
                if (gap >= -1.5 && gap <= 2.8) {
                    prev.str += item.str;
                    prev.w = (item.x + item.w) - prev.x;
                    continue;
                }
            }
            merged.push({ ...item });
        }
        return merged;
    }

    function isPageHeaderOrFooterText(lineStr) {
        const s = lineStr.trim();
        if (!s) return true;
        if (/^ARIMR$/i.test(s)) return true;
        if (/Agencja Restrukturyzacji i Modernizacji Rolnictwa/i.test(s)) return true;
        if (/Lista zwierząt znakowanych indywidualnie/i.test(s)) return true;
        if (/Eksport danych z IRZplus/i.test(s)) return true;
        if (/www\.gov\.pl\/web\/arimr/i.test(s)) return true;
        if (/info@arimr\.gov\.pl/i.test(s)) return true;
        if (/infolinia:\s*800/i.test(s)) return true;
        if (/^Strona\s+\d+\s+z\s+\d+$/i.test(s)) return true;
        return false;
    }

    function groupItemsIntoLines(items, yTolerance = 4.5) {
        const sorted = [...items].sort((a, b) => {
            if (Math.abs(b.y - a.y) > yTolerance) return b.y - a.y;
            return a.x - b.x;
        });
        const lines = [];
        for (const it of sorted) {
            let targetLine = null;
            for (let i = lines.length - 1; i >= 0; i--) {
                if (Math.abs(lines[i].y - it.y) <= yTolerance) {
                    targetLine = lines[i];
                    break;
                }
            }
            if (targetLine) targetLine.items.push(it);
            else lines.push({ y: it.y, items: [it] });
        }
        lines.forEach(l => {
            l.items.sort((a, b) => a.x - b.x);
            l.text = l.items.map(x => x.str).join(' ');
        });
        return lines;
    }

    function detectRestrictiveSearchFiltersOnPage1(pageItems, lines, W) {
        const filters = [];
        const row1Hdr = lines.find(l => /Numer dzia[łl]alno[śs]ci/i.test(l.text) && /Podgatunek/i.test(l.text));
        const row2Hdr = lines.find(l => /P[łl]e[ćc]/i.test(l.text) && /Kierunek u[żz]ytkowania/i.test(l.text));
        const row3Hdr = lines.find(l => /Stan danych na dzie[ńn]/i.test(l.text));

        if (!row1Hdr || !row2Hdr) return filters;

        const podgatunekHdrItem = row1Hdr.items.find(it => /Podgatunek/i.test(it.str));
        const gatunekHdrItem = row1Hdr.items.find(it => /^Gatunek$/i.test(it.str));
        const nrIdHdrItem = row1Hdr.items.find(it => /identyfikacyjny/i.test(it.str));

        const podgatunekMinX = podgatunekHdrItem ? (podgatunekHdrItem.x - 12) : (W * 0.72);
        const gatunekMinX = gatunekHdrItem ? (gatunekHdrItem.x - 12) : (W * 0.50);
        const nrIdMinX = nrIdHdrItem ? (nrIdHdrItem.x - 12) : (W * 0.27);

        const row1ValItems = pageItems.filter(it => it.y < (row1Hdr.y - 3) && it.y > (row2Hdr.y + 3));

        const podgatunekVal = row1ValItems
            .filter(it => it.x >= podgatunekMinX)
            .map(it => it.str)
            .join(' ')
            .trim();

        const row1FullText = row1ValItems.map(it => it.str).join(' ');
        const doubleBydloMatch = (row1FullText.match(/byd[łl]o/gi) || []).length >= 2;

        if (podgatunekVal) {
            filters.push({ type: 'podgatunek', label: `Podgatunek: ${podgatunekVal.replace(/^1\.\s*/, '')}` });
        } else if (doubleBydloMatch) {
            filters.push({ type: 'podgatunek', label: 'Podgatunek: Bydło' });
        }

        const singleTagVal = row1ValItems
            .filter(it => it.x >= nrIdMinX && it.x < gatunekMinX)
            .map(it => it.str)
            .join(' ')
            .trim();

        if (singleTagVal) {
            filters.push({ type: 'single_tag', label: `Filtr pojedynczego kolczyka (${singleTagVal.replace(/^1\.\s*/, '')})` });
        }

        if (row3Hdr) {
            const row2ValItems = pageItems.filter(it => it.y < (row2Hdr.y - 3) && it.y > (row3Hdr.y + 3));
            const row2Text = row2ValItems.map(it => it.str).join(' ').trim();
            if (row2Text) {
                filters.push({ type: 'other_narrowing', label: `Zawężenie Płeć/Rasa/Typ (${row2Text})` });
            }
        }

        return filters;
    }

    async function parseSingleIrzPdfFile(file, progressCb) {
        await ensurePdfJsReady();
        const arrayBuf = await file.arrayBuffer();
        const pdf = await window.pdfjsLib.getDocument({ data: arrayBuf }).promise;

        const animalsMap = new Map();
        const detectedHoldings = new Set();
        let restrictiveFilters = [];
        let exportDateISO = '';
        let reachedDetailsSection = false;
        const detailLinesStream = [];

        const EAR_TAG_REGEX = /\b([A-Z]{2}\d{8,14})\b/;

        const getOrCreateRecord = (rawTag) => {
            const cleanTag = rawTag.replace(/\s+/g, '').toUpperCase();
            const key = normEarTag(cleanTag);
            if (!animalsMap.has(key)) {
                animalsMap.set(key, {
                    tag: cleanTag,
                    herdNumber: '',
                    dob: '',
                    arrivalDate: '',
                    sex: '',
                    rawBreed: '',
                    breed: '',
                    usageType: '',
                    usageDir: '',
                    status: '',
                    motherTag: ''
                });
            }
            return animalsMap.get(key);
        };

        for (let p = 1; p <= pdf.numPages; p++) {
            if (progressCb) progressCb(p, pdf.numPages);
            const page = await pdf.getPage(p);
            const viewport = page.getViewport({ scale: 1.0 });
            const W = viewport.width || 595.28;
            const rawContent = await page.getTextContent();
            const pageItems = normalizePageItems(rawContent.items || []);
            const lines = groupItemsIntoLines(pageItems, 4.5);

            if (p === 1) {
                restrictiveFilters = detectRestrictiveSearchFiltersOnPage1(pageItems, lines, W);
            }

            for (const ln of lines) {
                const expMatch = ln.text.match(/stanu na dzie[ńn]\s*(\d{2}-\d{2}-\d{4})/i);
                if (expMatch && !exportDateISO) {
                    exportDateISO = dmyToIso(expMatch[1]);
                }
                if (p === 1) {
                    const nh = extractHoldingFromPdfText(ln.text);
                    if (nh) detectedHoldings.add(nh);
                }
            }

            let detailsStartY = -Infinity;
            if (reachedDetailsSection) {
                detailsStartY = Infinity;
            } else {
                for (const ln of lines) {
                    const isDetailsHeading = /DANE\s+SZCZEG[ÓO][ŁL]OWE\s+ZWIERZ[ĄA]T/i.test(ln.text);
                    const hasDetailRow1Header = /Data urodzenia/i.test(ln.text) && /Numer dzia[łl]alno[śs]ci/i.test(ln.text) && !/Typ u[żz]ytkowy/i.test(ln.text);
                    if (isDetailsHeading || hasDetailRow1Header) {
                        detailsStartY = Math.max(detailsStartY, ln.y + 4);
                        reachedDetailsSection = true;
                        break;
                    }
                }
            }

            const summaryItems = pageItems.filter(it => {
                if (reachedDetailsSection && detailsStartY === Infinity) return false;
                if (detailsStartY > -Infinity && it.y <= detailsStartY) return false;
                return true;
            });

            if (summaryItems.length > 0) {
                const summaryLines = groupItemsIntoLines(summaryItems, 4.2)
                    .filter(ln => !isPageHeaderOrFooterText(ln.text));

                const tagAnchors = [];
                for (const ln of summaryLines) {
                    if (/Numer identyfikacyjny|PARAMETRY WYSZUKIWANIA|Stan danych/i.test(ln.text)) continue;
                    const tagItem = ln.items.find(it => it.x < W * 0.28 && EAR_TAG_REGEX.test(it.str));
                    if (tagItem) {
                        const m = tagItem.str.match(EAR_TAG_REGEX);
                        if (m) tagAnchors.push({ tag: m[1], y: ln.y });
                    }
                }

                for (let idx = 0; idx < tagAnchors.length; idx++) {
                    const topY = tagAnchors[idx].y + 6;
                    const bottomY = (idx + 1 < tagAnchors.length) ? (tagAnchors[idx + 1].y + 6) : -Infinity;
                    const rowItems = summaryItems.filter(it => it.y <= topY && it.y > bottomY && !isPageHeaderOrFooterText(it.str));

                    const rec = getOrCreateRecord(tagAnchors[idx].tag);

                    const holdingColText = rowItems
                        .filter(it => it.x >= W * 0.24 && it.x <= W * 0.37 && !/\b\d{2}-\d{2}-\d{4}\b/.test(it.str) && !/byd[łl]o/i.test(it.str))
                        .sort((a, b) => b.y - a.y || a.x - b.x)
                        .map(it => it.str)
                        .join(' ');
                    const normH = extractHoldingFromPdfText(holdingColText);
                    if (normH && normEarTag(normH) !== normEarTag(rec.tag)) {
                        rec.herdNumber = normH;
                        detectedHoldings.add(normH);
                    }

                    const dateTokens = [];
                    rowItems.forEach(it => {
                        const dm = it.str.match(/\b(\d{2}-\d{2}-\d{4})\b/);
                        if (dm) dateTokens.push({ dmy: dm[1], x: it.x });
                    });
                    dateTokens.sort((a, b) => a.x - b.x);
                    if (dateTokens.length >= 2) {
                        rec.arrivalDate = dmyToIso(dateTokens[0].dmy) || rec.arrivalDate;
                        rec.dob = dmyToIso(dateTokens[dateTokens.length - 1].dmy) || rec.dob;
                    } else if (dateTokens.length === 1) {
                        if (dateTokens[0].x > W * 0.62) rec.dob = dmyToIso(dateTokens[0].dmy) || rec.dob;
                        else rec.arrivalDate = dmyToIso(dateTokens[0].dmy) || rec.arrivalDate;
                    }

                    const fullRowText = rowItems.map(x => x.str).join(' ');
                    if (/Samiec/i.test(fullRowText)) rec.sex = 'M';
                    else if (/Samica/i.test(fullRowText)) rec.sex = 'F';

                    if (/Żyje|Zyje/i.test(fullRowText)) rec.status = 'ALIVE';
                    else if (/Pad[łl]|Ubit|Ub[óo]j|Wywiez|Zlikwid/i.test(fullRowText)) rec.status = 'INACTIVE';

                    const usageBandText = rowItems
                        .filter(it => it.x >= W * 0.52 && it.x <= W * 0.74 && !/^(Samiec|Samica)$/i.test(it.str) && !/\b\d{2}-\d{2}-\d{4}\b/.test(it.str))
                        .sort((a, b) => b.y - a.y || a.x - b.x)
                        .map(it => it.str)
                        .join(' ');
                    if (usageBandText) rec.usageDir = usageBandText;

                    const breedTokens = rowItems
                        .filter(it => it.x >= W * 0.38 && it.x <= W * 0.54 && !/\d{2}-\d{2}-\d{4}/.test(it.str) && !/^(Mleczny|Mi[ęe]sny|Kombinowany|byd[łl]o)$/i.test(it.str))
                        .sort((a, b) => b.y - a.y || a.x - b.x)
                        .map(it => it.str);
                    if (breedTokens.length > 0) {
                        rec.rawBreed = breedTokens.join(' ').replace(/-\s+/g, '-');
                        rec.breed = mapPolishBreedToArimrCode(rec.rawBreed) || rec.breed;
                    }
                }
            }

            if (reachedDetailsSection) {
                const detItems = (detailsStartY === Infinity)
                    ? pageItems
                    : pageItems.filter(it => it.y <= detailsStartY);

                const detLines = groupItemsIntoLines(detItems, 4.5)
                    .filter(ln => !isPageHeaderOrFooterText(ln.text));

                detLines.forEach(ln => detailLinesStream.push({ ...ln, pageWidth: W }));
            }
        }

        let currentDetailRec = null;
        for (const ln of detailLinesStream) {
            const W = ln.pageWidth || 595.28;
            const txt = ln.text;

            if (/DANE\s+SZCZEG[ÓO][ŁL]OWE/i.test(txt)) continue;
            if (/Numer identyfikacyjny zwierz|Historia zdarze[ńn] zwierz|Numer identyfikacyjny dawczyni/i.test(txt)) continue;
            if (/^Gatunek\b.*Status zwierz/i.test(txt)) continue;

            const leftTagItem = ln.items.find(it => it.x >= W * 0.05 && it.x <= W * 0.38 && EAR_TAG_REGEX.test(it.str));
            const detailHolding = extractHoldingFromPdfText(txt);
            const hasDateOnLine = /\b\d{2}-\d{2}-\d{4}\b/.test(txt);

            if (leftTagItem && (hasDateOnLine || detailHolding)) {
                const mTag = leftTagItem.str.match(EAR_TAG_REGEX);
                if (mTag) {
                    currentDetailRec = getOrCreateRecord(mTag[1]);

                    const dItems = [];
                    ln.items.forEach(it => {
                        const dm = it.str.match(/\b(\d{2}-\d{2}-\d{4})\b/);
                        if (dm) dItems.push({ dmy: dm[1], x: it.x });
                    });
                    dItems.sort((a, b) => a.x - b.x);
                    if (dItems.length >= 1) currentDetailRec.dob = currentDetailRec.dob || dmyToIso(dItems[0].dmy);
                    if (dItems.length >= 2) currentDetailRec.arrivalDate = currentDetailRec.arrivalDate || dmyToIso(dItems[1].dmy);

                    if (detailHolding && normEarTag(detailHolding) !== normEarTag(currentDetailRec.tag)) {
                        currentDetailRec.herdNumber = detailHolding;
                        detectedHoldings.add(detailHolding);
                    }
                    continue;
                }
            }

            if (!currentDetailRec) continue;

            if (!currentDetailRec.sex) {
                if (/Samiec/i.test(txt)) currentDetailRec.sex = 'M';
                else if (/Samica/i.test(txt)) currentDetailRec.sex = 'F';
            }
            if (!currentDetailRec.status) {
                if (/Żyje|Zyje/i.test(txt)) currentDetailRec.status = 'ALIVE';
                else if (/Pad[łl]|Ubit|Ub[óo]j|Wywiez/i.test(txt)) currentDetailRec.status = 'INACTIVE';
            }
            if (!currentDetailRec.breed && /byd[łl]o/i.test(txt)) {
                const bParts = ln.items
                    .filter(it => it.x >= W * 0.30 && it.x <= W * 0.65 && !/^(byd[łl]o|Samiec|Samica|Żyje|Zyje)$/i.test(it.str))
                    .map(it => it.str);
                if (bParts.length > 0) {
                    currentDetailRec.rawBreed = bParts.join(' ');
                    currentDetailRec.breed = mapPolishBreedToArimrCode(currentDetailRec.rawBreed);
                }
            }

            const rightMotherItem = ln.items.find(it => it.x >= W * 0.70 && EAR_TAG_REGEX.test(it.str));
            if (rightMotherItem) {
                const mm = rightMotherItem.str.match(EAR_TAG_REGEX);
                if (mm && normEarTag(mm[1]) !== normEarTag(currentDetailRec.tag)) {
                    currentDetailRec.motherTag = mm[1].toUpperCase();
                }
            }
        }

        const allParsedTags = new Set();
        animalsMap.forEach((v, k) => {
            allParsedTags.add(k);
            if (v.motherTag) allParsedTags.add(normEarTag(v.motherTag));
        });

        const cleanHoldings = new Set();
        detectedHoldings.forEach(h => {
            if (isValidHoldingCode(h, allParsedTags)) cleanHoldings.add(h);
        });

        const livingAnimals = new Map();
        animalsMap.forEach((val, key) => {
            if (val.status === 'INACTIVE') return;
            if (!isValidHoldingCode(val.herdNumber, allParsedTags)) {
                val.herdNumber = cleanHoldings.size === 1 ? Array.from(cleanHoldings)[0] : '';
            }
            livingAnimals.set(key, val);
        });

        return {
            id: 'irz_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
            fileName: file.name,
            exportDateISO: exportDateISO || new Date().toISOString().split('T')[0],
            holdings: cleanHoldings,
            restrictiveFilters,
            animals: livingAnimals
        };
    }

    function getAllKnownEarTagsSet() {
        const set = new Set();
        irzMergedAnimals.forEach((rec, normKey) => {
            set.add(normKey);
            if (rec.motherTag) set.add(normEarTag(rec.motherTag));
        });
        (myHerd || []).forEach(a => {
            if (a.tag) set.add(normEarTag(a.tag));
            if (a.motherTag) set.add(normEarTag(a.motherTag));
        });
        return set;
    }

    function hasAnyRestrictiveFilterLoaded() {
        return irzLoadedFiles.some(f => Array.isArray(f.restrictiveFilters) && f.restrictiveFilters.length > 0);
    }

    function rebuildIrzComparisonState() {
        irzMergedAnimals.clear();
        irzUploadedHoldings.clear();

        const sortedFiles = [...irzLoadedFiles].sort((a, b) => String(a.exportDateISO).localeCompare(String(b.exportDateISO)));
        const filteredHoldingsSet = new Set();

        sortedFiles.forEach(f => {
            f.animals.forEach((rec, normKey) => {
                const prev = irzMergedAnimals.get(normKey);
                if (!prev) {
                    irzMergedAnimals.set(normKey, { ...rec });
                } else {
                    irzMergedAnimals.set(normKey, {
                        ...prev,
                        ...rec,
                        motherTag: rec.motherTag || prev.motherTag,
                        breed: rec.breed || prev.breed,
                        herdNumber: rec.herdNumber || prev.herdNumber,
                        dob: rec.dob || prev.dob
                    });
                }
            });
        });

        const knownEarTagsSet = getAllKnownEarTagsSet();

        sortedFiles.forEach(f => {
            const fileIsFiltered = Array.isArray(f.restrictiveFilters) && f.restrictiveFilters.length > 0;
            f.holdings.forEach(h => {
                if (isValidHoldingCode(h, knownEarTagsSet)) {
                    irzUploadedHoldings.add(h);
                    if (fileIsFiltered) filteredHoldingsSet.add(h);
                }
            });
            f.animals.forEach((rec) => {
                if (isValidHoldingCode(rec.herdNumber, knownEarTagsSet)) {
                    irzUploadedHoldings.add(rec.herdNumber);
                    if (fileIsFiltered) filteredHoldingsSet.add(rec.herdNumber);
                }
            });
        });

        const hasRestrictiveFilter = hasAnyRestrictiveFilterLoaded();

        const allPdfOfficialTags = new Map();
        irzMergedAnimals.forEach((rec, normKey) => {
            allPdfOfficialTags.set(normKey, { displayTag: rec.tag, isMainAnimal: true, holding: rec.herdNumber || '' });
        });

        const motherOfPdfCalfMap = new Map();
        irzMergedAnimals.forEach((rec) => {
            if (rec.motherTag) {
                const mNorm = normEarTag(rec.motherTag);
                if (!allPdfOfficialTags.has(mNorm)) {
                    allPdfOfficialTags.set(mNorm, { displayTag: rec.motherTag, isMainAnimal: false, holding: rec.herdNumber || '' });
                }
                const prevM = motherOfPdfCalfMap.get(mNorm);
                if (!prevM || String(rec.dob) > String(prevM.calfDob)) {
                    motherOfPdfCalfMap.set(mNorm, {
                        motherTag: rec.motherTag,
                        calfTag: rec.tag,
                        calfDob: rec.dob || '',
                        calfHolding: rec.herdNumber || ''
                    });
                }
            }
        });

        const motherCalvingDatesMap = new Map();
        const registerOffspringDob = (motherTagRaw, calfDobIso) => {
            if (!motherTagRaw || !calfDobIso) return;
            const mKey = normEarTag(motherTagRaw);
            if (!mKey) return;
            if (!motherCalvingDatesMap.has(mKey)) motherCalvingDatesMap.set(mKey, new Set());
            motherCalvingDatesMap.get(mKey).add(calfDobIso);
        };

        irzMergedAnimals.forEach(rec => registerOffspringDob(rec.motherTag, rec.dob));
        (myHerd || []).forEach(a => registerOffspringDob(a.motherTag, a.dob));

        const existingByNormTag = new Map();
        (myHerd || []).forEach(a => {
            if (a.tag) existingByNormTag.set(normEarTag(a.tag), a);
        });

        irzNewItems = [];
        irzUpdateItems = [];
        irzMissingItems = [];

        const today = new Date();

        irzMergedAnimals.forEach((rec, normKey) => {
            const safePdfHerd = isValidHoldingCode(rec.herdNumber, knownEarTagsSet) ? rec.herdNumber : '';

            const rawOffspringDates = motherCalvingDatesMap.has(normKey)
                ? Array.from(motherCalvingDatesMap.get(normKey)).sort()
                : [];

            const validCalvingDates = rawOffspringDates.filter(cDate => {
                if (!rec.dob) return true;
                const diffMonths = (new Date(cDate) - new Date(rec.dob)) / (1000 * 60 * 60 * 24 * 30.44);
                return diffMonths >= 14;
            });
            const latestInferredCalving = validCalvingDates.length > 0 ? validCalvingDates[validCalvingDates.length - 1] : '';

            const dirText = `${rec.usageDir || ''} ${rec.usageType || ''}`.toLowerCase();
            let inferredSpec = 'mleko';
            if (dirText.includes('mięsn') || dirText.includes('miesn') || dirText.includes('opas')) inferredSpec = 'opas';
            else if (rec.sex === 'M' && !dirText.includes('mlecz')) inferredSpec = 'opas';

            let inferredType = 'krowa';
            if (rec.sex === 'M') {
                inferredType = 'byk';
            } else if (validCalvingDates.length > 0) {
                inferredType = 'krowa';
            } else if (rec.dob) {
                const ageMonths = (today - new Date(rec.dob)) / (1000 * 60 * 60 * 24 * 30.44);
                inferredType = ageMonths >= 26 ? 'krowa' : 'jalowka';
            }

            const defaultBreed = rec.breed || (inferredSpec === 'opas' ? 'MM' : 'HO');

            if (!existingByNormTag.has(normKey)) {
                irzNewItems.push({
                    normKey,
                    selected: true,
                    tag: rec.tag,
                    herdNumber: safePdfHerd,
                    dob: rec.dob || '',
                    breed: defaultBreed,
                    rawBreed: rec.rawBreed || '',
                    motherTag: rec.motherTag || '',
                    type: inferredType,
                    spec: inferredSpec,
                    location: '',
                    inferredCalvings: validCalvingDates,
                    latestInferredCalving
                });
            } else {
                const ex = existingByNormTag.get(normKey);
                const changes = [];
                const patch = {};

                if (!ex.dob && rec.dob) {
                    patch.dob = rec.dob;
                    changes.push(`📅 Data ur.: <b>${isoToPL(rec.dob)}</b>`);
                }

                const exHerdNorm = normalizeIrzHoldingNumber(ex.herdNumber || '');
                const exHerdIsValid = isValidHoldingCode(exHerdNorm, knownEarTagsSet);

                if (safePdfHerd && exHerdNorm !== safePdfHerd) {
                    patch.herdNumber = safePdfHerd;
                    if (!exHerdIsValid) {
                        changes.push(`🏠 Ustawienie właściwej siedziby: <b>${esc(safePdfHerd)}</b>`);
                    } else {
                        changes.push(`<span style="color:#1565c0;">🔄 Zmiana siedziby: ${esc(exHerdNorm)} ➔ <b>${esc(safePdfHerd)}</b></span>`);
                    }
                }

                if (!ex.breed && defaultBreed) {
                    patch.breed = defaultBreed;
                    changes.push(`🧬 Rasa: <b>${esc(defaultBreed)}</b>`);
                }

                if (!ex.motherTag && rec.motherTag) {
                    patch.motherTag = rec.motherTag;
                    changes.push(`🐮 Matka: <b>${esc(rec.motherTag)}</b>`);
                }

                if (ex.type !== 'byk' && !ex.lastCalving && latestInferredCalving) {
                    patch._inferredLastCalving = latestInferredCalving;
                    patch._inferredCalvingList = validCalvingDates;
                    changes.push(`🍼 Wykryte wycielenie (z cielęcia): <b>${isoToPL(latestInferredCalving)}</b>`);
                }

                if (changes.length > 0) {
                    irzUpdateItems.push({
                        animalId: ex.id,
                        tag: ex.tag,
                        existingType: ex.type,
                        selected: true,
                        patch,
                        changesHtml: changes.join(' &nbsp;•&nbsp; ')
                    });
                }
            }
        });

        const tOrder = { krowa: 1, jalowka: 2, byk: 3 };
        irzNewItems.sort((a, b) => (tOrder[a.type] || 9) - (tOrder[b.type] || 9) || String(a.dob).localeCompare(String(b.dob)));

        if (irzLoadedFiles.length > 0) {
            (myHerd || []).forEach(a => {
                const nTag = normEarTag(a.tag);
                if (!nTag || irzMergedAnimals.has(nTag)) return;

                const rawHoldingNorm = normalizeIrzHoldingNumber(a.herdNumber || '');
                const validHoldingNorm = isValidHoldingCode(rawHoldingNorm, knownEarTagsSet) ? rawHoldingNorm : '';

                const isFromOtherUnloadedHolding = Boolean(
                    validHoldingNorm &&
                    irzUploadedHoldings.size > 0 &&
                    !irzUploadedHoldings.has(validHoldingNorm)
                );

                let suggestedTypoFixTag = '';
                for (const [pdfNorm, pdfInfo] of allPdfOfficialTags.entries()) {
                    if (existingByNormTag.has(pdfNorm)) continue;
                    if (isOneEditAway(nTag, pdfNorm)) {
                        suggestedTypoFixTag = pdfInfo.displayTag;
                        break;
                    }
                }
                const hasInvalidPlLength = nTag.startsWith('PL') && nTag.length !== 14;
                const motherProof = motherOfPdfCalfMap.get(nTag) || null;

                const protectedByFilter = Boolean(
                    hasRestrictiveFilter && (
                        a.type === 'krowa' ||
                        (validHoldingNorm && filteredHoldingsSet.has(validHoldingNorm)) ||
                        Boolean(motherProof)
                    )
                );

                const shouldAutoSelectForDelete = !isFromOtherUnloadedHolding && !protectedByFilter && !suggestedTypoFixTag && !hasInvalidPlLength;

                irzMissingItems.push({
                    animalId: a.id,
                    tag: a.tag,
                    type: a.type || 'krowa',
                    location: a.location || '',
                    herdNumber: validHoldingNorm,
                    isOtherHolding: isFromOtherUnloadedHolding,
                    protectedByFilter,
                    motherProof,
                    suggestedTypoFixTag,
                    hasInvalidPlLength,
                    selected: shouldAutoSelectForDelete
                });
            });
        }
    }

    function ensureIrzModalV5() {
        // Usuwamy ewentualny stary modal z wcześniejszych wersji
        document.getElementById('irzPdfSyncModal')?.remove();
        if (document.getElementById('irzPdfSyncModalV5')) return;

        const modal = document.createElement('div');
        modal.id = 'irzPdfSyncModalV5';
        modal.className = 'modal';
        modal.style.zIndex = '10100';
        modal.onclick = (e) => { if (e.target === modal) closeModal('irzPdfSyncModalV5'); };

        modal.innerHTML = `
            <div class="modal-content" style="max-width: 880px; width: 96%; height: 92vh; padding: 18px; display: flex; flex-direction: column;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; margin-bottom:10px;">
                    <div>
                        <h3 style="margin:0; color:#1b5e20; font-size:19px; display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                            <span>📄 Synchronizacja Stada z PDF (IRZplus)</span>
                            <span style="font-size:11px; background:#2e7d32; color:#fff; padding:2px 8px; border-radius:10px; font-weight:800;">v5</span>
                        </h3>
                        <small style="color:#666;">Wgraj jeden lub kilka plików PDF <i>„Lista zwierząt znakowanych indywidualnie”</i> z różnych siedzib stada.</small>
                    </div>
                    <button type="button" style="background:none; border:none; font-size:26px; cursor:pointer; color:#888; line-height:1;" onclick="closeModal('irzPdfSyncModalV5')">✕</button>
                </div>

                <div style="background:#f1f8f2; border:1.5px dashed #81c784; border-radius:12px; padding:12px; margin-bottom:10px;">
                    <input type="file" id="irzPdfInputElV5" accept=".pdf,application/pdf" multiple style="display:none;">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                        <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
                            <button type="button" id="irzPickFilesBtnV5" class="btn small" style="width:auto; margin:0; padding:9px 15px; background:#2e7d32; color:#fff; font-size:13px;">
                                📂 Wybierz plik(i) PDF z IRZplus
                            </button>
                            <button type="button" id="irzClearFilesBtnV5" class="btn small" style="display:none; width:auto; margin:0; padding:8px 12px; background:#fff; color:#c0392b; border:1px solid #ef9a9a; font-size:12px;">
                                🗑️ Wyczyść pliki
                            </button>
                        </div>
                        <span id="irzParseStatusTextV5" style="font-size:12.5px; font-weight:700; color:#1b5e20;"></span>
                    </div>

                    <div id="irzFilesBadgesAreaV5" style="display:none; margin-top:8px; gap:6px; flex-wrap:wrap;"></div>
                    <div id="irzFilterWarningBoxV5" style="display:none; margin-top:8px; padding:9px 12px; border-radius:8px; background:#fff3e0; border:1.5px solid #f39c12; color:#8d4000; font-size:12px; line-height:1.45;"></div>

                    <div id="irzHoldingsSyncRowV5" style="display:none; margin-top:8px; padding-top:8px; border-top:1px solid #c8e6c9; font-size:12px; color:#1b5e20;">
                        <label style="display:flex; align-items:center; gap:7px; cursor:pointer; font-weight:700;">
                            <input type="checkbox" id="irzSyncAccountFarmNumsCbV5" checked style="width:16px; height:16px; accent-color:#2e7d32;">
                            <span id="irzHoldingsSyncLabelV5">Zapisz wykryte numery siedzib stada w ustawieniach mojego konta</span>
                        </label>
                    </div>
                </div>

                <div id="irzTabsBarV5" style="display:none; gap:6px; margin-bottom:10px; background:#e8ecef; padding:4px; border-radius:10px;">
                    <button type="button" id="irzTabBtnNewV5" onclick="switchIrzSyncTab('new')" style="flex:1; padding:8px 6px; border:none; border-radius:8px; font-weight:800; font-size:12.5px; cursor:pointer; background:#2e7d32; color:#fff;">
                        ➕ Nowe sztuki (<span id="irzCountNewV5">0</span>)
                    </button>
                    <button type="button" id="irzTabBtnUpdateV5" onclick="switchIrzSyncTab('update')" style="flex:1; padding:8px 6px; border:none; border-radius:8px; font-weight:800; font-size:12.5px; cursor:pointer; background:transparent; color:#444;">
                        🔧 Uzupełnij obecne (<span id="irzCountUpdateV5">0</span>)
                    </button>
                    <button type="button" id="irzTabBtnMissingV5" onclick="switchIrzSyncTab('missing')" style="flex:1; padding:8px 6px; border:none; border-radius:8px; font-weight:800; font-size:12.5px; cursor:pointer; background:transparent; color:#444;">
                        🗑️ Ubyłe / Brak w IRZ (<span id="irzCountMissingV5">0</span>)
                    </button>
                </div>

                <div style="flex:1; min-height:180px; display:flex; flex-direction:column; overflow:hidden; border:1px solid #ddd; border-radius:10px; background:#fff;">
                    <div id="irzEmptyStateBoxV5" style="flex:1; display:flex; flex-direction:column; justify-content:center; align-items:center; text-align:center; padding:24px; color:#777;">
                        <div style="font-size:42px; margin-bottom:8px;">🐄📄</div>
                        <strong style="color:#333; font-size:15px; margin-bottom:6px;">Wskaż wykaz stada PDF pobrany z portalu IRZplus</strong>
                        <span style="font-size:12.5px; max-width:480px; line-height:1.5;">
                            Masz kilka numerów siedzib stada? Zaznacz wszystkie pliki PDF naraz lub dodawaj je po kolei.<br>
                            <small style="color:#b76e00; font-weight:700;">Wskazówka: pobierając wykaz w IRZplus ustaw tylko „Numer działalności” oraz „Status: Żyje” (pole „Podgatunek” zostaw puste).</small>
                        </span>
                    </div>

                    <div id="irzSubToolbarV5" style="display:none; padding:8px 10px; background:#f8f9fa; border-bottom:1px solid #e0e0e0; gap:8px; flex-wrap:wrap; align-items:center; font-size:12px;"></div>
                    <div id="irzItemsListScrollV5" style="display:none; flex:1; overflow-y:auto; padding:0;"></div>
                </div>

                <div style="margin-top:12px; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
                    <span id="irzFooterSummaryV5" style="font-size:12.5px; font-weight:700; color:#555;"></span>
                    <div style="display:flex; gap:8px;">
                        <button type="button" class="btn small" style="width:auto; margin:0; padding:10px 16px; background:#eee; color:#333;" onclick="closeModal('irzPdfSyncModalV5')">Zamknij</button>
                        <button type="button" id="irzPrimaryActionBtnV5" class="btn btn-primary small" style="display:none; width:auto; margin:0; padding:10px 20px; font-size:13.5px;" onclick="executeActiveIrzTabAction()">
                            ✅ Wykonaj
                        </button>
                    </div>
                </div>
            </div>
        `;

        document.body.appendChild(modal);

        const fileInp = document.getElementById('irzPdfInputElV5');
        document.getElementById('irzPickFilesBtnV5')?.addEventListener('click', () => {
            fileInp.value = '';
            fileInp.click();
        });
        document.getElementById('irzClearFilesBtnV5')?.addEventListener('click', () => {
            irzLoadedFiles = [];
            rebuildIrzComparisonState();
            renderIrzModalUI();
        });
        fileInp?.addEventListener('change', async (e) => {
            const files = Array.from(e.target.files || []);
            if (files.length === 0) return;
            await handleIrzFilesUpload(files);
        });
    }

    async function handleIrzFilesUpload(files) {
        const statusEl = document.getElementById('irzParseStatusTextV5');
        const pickBtn = document.getElementById('irzPickFilesBtnV5');
        if (pickBtn) pickBtn.disabled = true;

        try {
            for (let i = 0; i < files.length; i++) {
                const f = files[i];
                if (statusEl) statusEl.textContent = `⏳ Odczytywanie pliku ${i + 1}/${files.length}: ${f.name}...`;

                irzLoadedFiles = irzLoadedFiles.filter(x => x.fileName !== f.name);

                const parsed = await parseSingleIrzPdfFile(f, (page, total) => {
                    if (statusEl) statusEl.textContent = `⏳ Analiza ${f.name} (strona ${page} z ${total})...`;
                });

                if (parsed.animals.size === 0 && parsed.holdings.size === 0) {
                    alert(`⚠️ W pliku „${f.name}” nie wykryto kolczyków bydła z IRZplus.`);
                    continue;
                }
                irzLoadedFiles.push(parsed);
            }

            rebuildIrzComparisonState();

            if (irzNewItems.length > 0) irzActiveTab = 'new';
            else if (irzUpdateItems.length > 0) irzActiveTab = 'update';
            else if (irzMissingItems.filter(m => !m.isOtherHolding).length > 0) irzActiveTab = 'missing';
            else irzActiveTab = 'new';

            if (statusEl) {
                statusEl.textContent = `✅ W plikach PDF: ${irzMergedAnimals.size} żywych szt. • Wykryte siedziby: ${irzUploadedHoldings.size}`;
            }
            renderIrzModalUI();
        } catch (err) {
            console.error('Błąd odczytu PDF z IRZplus:', err);
            alert('Błąd podczas czytania pliku PDF: ' + (err.message || err));
            if (statusEl) statusEl.textContent = '❌ Błąd odczytu PDF';
        } finally {
            if (pickBtn) pickBtn.disabled = false;
        }
    }

    window.removeLoadedIrzFile = function (fileId) {
        irzLoadedFiles = irzLoadedFiles.filter(f => f.id !== fileId);
        rebuildIrzComparisonState();
        renderIrzModalUI();
    };

    window.switchIrzSyncTab = function (tabName) {
        irzActiveTab = tabName;
        renderIrzModalUI();
    };

    window.fixAnimalTagTypoFromIrz = async function (animalId, newCorrectTag) {
        if (!animalId || !newCorrectTag) return;
        const animal = (myHerd || []).find(a => a.id === animalId);
        const oldTag = animal ? animal.tag : '';
        if (!confirm(`Poprawić numer kolczyka tej sztuki z „${oldTag}” na „${newCorrectTag}”?`)) return;

        try {
            if (animal) animal.tag = newCorrectTag;
            await db.collection('animals').doc(animalId).update({ tag: newCorrectTag });
            if (typeof showToast === 'function') showToast(`✅ Poprawiono kolczyk na ${newCorrectTag}!`, 'success');
            rebuildIrzComparisonState();
            renderIrzModalUI();
        } catch (err) {
            alert('Błąd zapisu poprawionego kolczyka: ' + err.message);
        }
    };

    function renderIrzModalUI() {
        const pickBtn = document.getElementById('irzPickFilesBtnV5');
        const clearBtn = document.getElementById('irzClearFilesBtnV5');
        const badgesArea = document.getElementById('irzFilesBadgesAreaV5');
        const filterWarnBox = document.getElementById('irzFilterWarningBoxV5');
        const holdingsSyncRow = document.getElementById('irzHoldingsSyncRowV5');
        const holdingsSyncLabel = document.getElementById('irzHoldingsSyncLabelV5');
        const tabsBar = document.getElementById('irzTabsBarV5');
        const emptyBox = document.getElementById('irzEmptyStateBoxV5');
        const subToolbar = document.getElementById('irzSubToolbarV5');
        const listScroll = document.getElementById('irzItemsListScrollV5');
        const actionBtn = document.getElementById('irzPrimaryActionBtnV5');
        const footerSummary = document.getElementById('irzFooterSummaryV5');
        const statusEl = document.getElementById('irzParseStatusTextV5');

        if (irzLoadedFiles.length === 0) {
            if (pickBtn) pickBtn.innerHTML = '📂 Wybierz plik(i) PDF z IRZplus';
            if (clearBtn) clearBtn.style.display = 'none';
            if (badgesArea) { badgesArea.style.display = 'none'; badgesArea.innerHTML = ''; }
            if (filterWarnBox) { filterWarnBox.style.display = 'none'; filterWarnBox.innerHTML = ''; }
            if (holdingsSyncRow) holdingsSyncRow.style.display = 'none';
            if (tabsBar) tabsBar.style.display = 'none';
            if (emptyBox) emptyBox.style.display = 'flex';
            if (subToolbar) subToolbar.style.display = 'none';
            if (listScroll) listScroll.style.display = 'none';
            if (actionBtn) actionBtn.style.display = 'none';
            if (footerSummary) footerSummary.textContent = '';
            if (statusEl) statusEl.textContent = '';
            return;
        }

        if (pickBtn) pickBtn.innerHTML = '➕ Dołącz kolejny plik PDF (inna siedziba)';
        if (clearBtn) clearBtn.style.display = 'inline-block';
        if (emptyBox) emptyBox.style.display = 'none';
        if (tabsBar) tabsBar.style.display = 'flex';
        if (subToolbar) subToolbar.style.display = 'flex';
        if (listScroll) listScroll.style.display = 'block';

        if (badgesArea) {
            badgesArea.style.display = 'flex';
            badgesArea.innerHTML = irzLoadedFiles.map(f => {
                const hList = Array.from(f.holdings).join(', ') || 'brak nr siedziby';
                const hasWarn = Array.isArray(f.restrictiveFilters) && f.restrictiveFilters.length > 0;
                const borderCol = hasWarn ? '#f39c12' : '#a5d6a7';
                const bgCol = hasWarn ? '#fff8e1' : '#fff';
                return `
                    <div style="display:inline-flex; align-items:center; gap:6px; background:${bgCol}; border:1.5px solid ${borderCol}; border-radius:20px; padding:4px 10px; font-size:11.5px; color:#1b5e20; font-weight:700;">
                        <span>${hasWarn ? '⚠️' : '📄'} ${esc(f.fileName)} (<b>${f.animals.size} szt.</b> • 🏠 ${esc(hList)})</span>
                        <button type="button" onclick="removeLoadedIrzFile('${f.id}')" style="background:none; border:none; color:#c0392b; font-weight:900; cursor:pointer; padding:0 2px; font-size:13px;" title="Usuń ten plik z zestawienia">✕</button>
                    </div>
                `;
            }).join('');
        }

        const filesWithFilters = irzLoadedFiles.filter(f => Array.isArray(f.restrictiveFilters) && f.restrictiveFilters.length > 0);
        if (filterWarnBox) {
            if (filesWithFilters.length > 0) {
                const detailsHtml = filesWithFilters.map(f => {
                    const hStr = Array.from(f.holdings).join(', ') || f.fileName;
                    const fLabels = f.restrictiveFilters.map(rf => esc(rf.label)).join(', ');
                    return `<li>Siedziba <b>${esc(hStr)}</b> — włączony filtr: <b>${fLabels}</b></li>`;
                }).join('');

                filterWarnBox.style.display = 'block';
                filterWarnBox.innerHTML = `
                    <div style="font-weight:800; color:#b7410e; margin-bottom:3px;">
                        ⚠️ Wykryto niepełny wykaz z IRZplus (włączony filtr zawężający na 1. stronie PDF):
                    </div>
                    <ul style="margin:3px 0 6px 18px; padding:0;">${detailsHtml}</ul>
                    <div>
                        Zaznaczenie w IRZplus filtra <b>„Podgatunek: Bydło”</b> ukrywa starsze krowy! Dla bezpieczeństwa odznaczono usuwanie krów w zakładce „Ubyłe”.
                    </div>
                `;
            } else {
                filterWarnBox.style.display = 'none';
                filterWarnBox.innerHTML = '';
            }
        }

        if (holdingsSyncRow && holdingsSyncLabel) {
            if (irzUploadedHoldings.size > 0) {
                const allH = Array.from(irzUploadedHoldings).join(', ');
                holdingsSyncRow.style.display = 'block';
                holdingsSyncLabel.innerHTML = `Zapisz wykryte numery siedzib (<b>${esc(allH)}</b>) w ustawieniach mojego konta (Karty Leczenia)`;
            } else {
                holdingsSyncRow.style.display = 'none';
            }
        }

        document.getElementById('irzCountNewV5').textContent = irzNewItems.length;
        document.getElementById('irzCountUpdateV5').textContent = irzUpdateItems.length;
        const defaultScopedMissingCount = irzMissingItems.filter(m => !m.isOtherHolding).length;
        document.getElementById('irzCountMissingV5').textContent = defaultScopedMissingCount;

        const tabConfigs = [
            { id: 'irzTabBtnNewV5', key: 'new', bg: '#2e7d32' },
            { id: 'irzTabBtnUpdateV5', key: 'update', bg: '#1565c0' },
            { id: 'irzTabBtnMissingV5', key: 'missing', bg: '#c0392b' }
        ];
        tabConfigs.forEach(tc => {
            const btn = document.getElementById(tc.id);
            if (!btn) return;
            if (irzActiveTab === tc.key) {
                btn.style.background = tc.bg;
                btn.style.color = '#fff';
            } else {
                btn.style.background = 'transparent';
                btn.style.color = '#444';
            }
        });

        if (irzActiveTab === 'new') renderIrzNewTab();
        else if (irzActiveTab === 'update') renderIrzUpdateTab();
        else renderIrzMissingTab();
    }

    function renderIrzNewTab() {
        const subToolbar = document.getElementById('irzSubToolbarV5');
        const listScroll = document.getElementById('irzItemsListScrollV5');
        const holdingsArr = Array.from(irzUploadedHoldings);

        const holdingOptions = `<option value="ALL">Wszystkie siedziby (${irzNewItems.length})</option>` +
            holdingsArr.map(h => `<option value="${esc(h)}">${esc(h)}</option>`).join('');

        subToolbar.innerHTML = `
            <select id="irzNewHoldingFilterV5" onchange="filterIrzNewRowsUI()" style="padding:6px 8px; border:1px solid #ccc; border-radius:6px; font-size:12px; background:#fff; font-weight:700;">
                ${holdingOptions}
            </select>
            <input type="search" id="irzNewSearchInpV5" oninput="filterIrzNewRowsUI()" placeholder="🔍 Kolczyk..." style="padding:6px 8px; border:1px solid #ccc; border-radius:6px; font-size:12px; width:130px; background:#fff;">
            <div style="display:flex; gap:4px; align-items:center;">
                <input type="text" id="irzNewBulkLocInpV5" placeholder="📍 Lokalizacja dla widocznych..." style="padding:6px 8px; border:1px solid #90caf9; border-radius:6px; font-size:12px; width:165px; background:#fff;">
                <button type="button" onclick="applyBulkLocToIrzNew()" style="padding:6px 9px; border-radius:6px; border:1px solid #90caf9; background:#e3f2fd; color:#0d47a1; font-weight:700; cursor:pointer; font-size:11.5px;">Ustaw</button>
            </div>
            <label style="display:flex; align-items:center; gap:5px; cursor:pointer; margin-left:auto; font-weight:700; color:#1b5e20;">
                <input type="checkbox" id="irzApplyInferredCalvingCbV5" checked style="width:15px; height:15px; accent-color:#2e7d32;">
                Wpisz daty wycieleń z cieląt
            </label>
            <button type="button" onclick="toggleAllIrzNewVisible(true)" style="padding:5px 8px; border-radius:6px; border:1px solid #ccc; background:#fff; cursor:pointer; font-size:11px; font-weight:700;">Zaznacz</button>
            <button type="button" onclick="toggleAllIrzNewVisible(false)" style="padding:5px 8px; border-radius:6px; border:1px solid #ccc; background:#fff; cursor:pointer; font-size:11px;">Odznacz</button>
        `;

        if (irzNewItems.length === 0) {
            listScroll.innerHTML = `<div style="padding:35px 20px; text-align:center; color:#2e7d32; font-weight:700;">🎉 Wszystkie żywe sztuki (${irzMergedAnimals.size} szt.) z wgranych plików PDF znajdują się już w Twoim stadzie!</div>`;
            updateIrzActionFooter();
            return;
        }

        listScroll.innerHTML = irzNewItems.map((it, idx) => {
            const calvHint = it.latestInferredCalving
                ? `<span style="color:#d35400; font-weight:700;"> • 🍼 Wykryte wycielenie: ${isoToPL(it.latestInferredCalving)}</span>`
                : '';

            return `
                <div class="irz-new-row" data-idx="${idx}" data-holding="${esc(it.herdNumber)}" data-tag="${esc(it.tag.toLowerCase())}" style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:9px 12px; border-bottom:1px solid #f0f0f0; flex-wrap:wrap;">
                    <div style="display:flex; align-items:center; gap:10px; flex:1; min-width:210px;">
                        <input type="checkbox" class="irz-new-cb" data-idx="${idx}" ${it.selected ? 'checked' : ''} onchange="onIrzNewRowCheck(${idx}, this.checked)" style="width:20px; height:20px; accent-color:#2e7d32; cursor:pointer; flex-shrink:0;">
                        <div>
                            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                                <strong style="font-size:14.5px; color:#1b5e20;">${esc(it.tag)}</strong>
                                ${it.herdNumber ? `<span style="font-size:10.5px; background:#e3f2fd; color:#0d47a1; padding:1px 6px; border-radius:6px; font-weight:700;">🏠 ${esc(it.herdNumber)}</span>` : ''}
                                ${it.breed ? `<span style="font-size:10.5px; background:#f1f8e9; color:#33691e; padding:1px 6px; border-radius:6px; font-weight:700;" title="${esc(it.rawBreed)}">${esc(it.breed)}</span>` : ''}
                            </div>
                            <div style="font-size:11.5px; color:#666; margin-top:2px;">
                                📅 Ur.: <b>${isoToPL(it.dob)}</b>${it.motherTag ? ` • 🐮 Matka: <b>${esc(it.motherTag)}</b>` : ''}${calvHint}
                            </div>
                        </div>
                    </div>
                    <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                        <select onchange="onIrzNewTypeChange(${idx}, this.value)" style="padding:5px 6px; border:1px solid #ccc; border-radius:6px; font-size:12px; font-weight:700; background:#fff;">
                            <option value="krowa" ${it.type === 'krowa' ? 'selected' : ''}>Krowa</option>
                            <option value="jalowka" ${it.type === 'jalowka' ? 'selected' : ''}>Jałówka</option>
                            <option value="byk" ${it.type === 'byk' ? 'selected' : ''}>Byk</option>
                        </select>
                        <select onchange="onIrzNewSpecChange(${idx}, this.value)" style="padding:5px 6px; border:1px solid #ccc; border-radius:6px; font-size:12px; background:#fff;">
                            <option value="mleko" ${it.spec === 'mleko' ? 'selected' : ''}>Mleko</option>
                            <option value="opas" ${it.spec === 'opas' ? 'selected' : ''}>Opas</option>
                        </select>
                        <input type="text" value="${esc(it.location)}" oninput="onIrzNewLocChange(${idx}, this.value)" placeholder="📍 Lokalizacja" style="padding:5px 7px; border:1px solid #ccc; border-radius:6px; font-size:12px; width:105px;">
                    </div>
                </div>
            `;
        }).join('');

        updateIrzActionFooter();
    }

    window.filterIrzNewRowsUI = function () {
        const hFilter = document.getElementById('irzNewHoldingFilterV5')?.value || 'ALL';
        const q = (document.getElementById('irzNewSearchInpV5')?.value || '').toLowerCase().trim();
        document.querySelectorAll('#irzItemsListScrollV5 .irz-new-row').forEach(row => {
            const matchH = (hFilter === 'ALL' || row.dataset.holding === hFilter);
            const matchQ = (!q || row.dataset.tag.includes(q));
            row.style.display = (matchH && matchQ) ? 'flex' : 'none';
        });
    };

    window.onIrzNewRowCheck = function (idx, checked) {
        if (irzNewItems[idx]) irzNewItems[idx].selected = checked;
        updateIrzActionFooter();
    };
    window.onIrzNewTypeChange = function (idx, val) {
        if (irzNewItems[idx]) irzNewItems[idx].type = val;
    };
    window.onIrzNewSpecChange = function (idx, val) {
        if (irzNewItems[idx]) irzNewItems[idx].spec = val;
    };
    window.onIrzNewLocChange = function (idx, val) {
        if (irzNewItems[idx]) irzNewItems[idx].location = val.trim();
    };
    window.toggleAllIrzNewVisible = function (state) {
        document.querySelectorAll('#irzItemsListScrollV5 .irz-new-row').forEach(row => {
            if (row.style.display === 'none') return;
            const idx = parseInt(row.dataset.idx, 10);
            if (irzNewItems[idx]) irzNewItems[idx].selected = state;
            const cb = row.querySelector('.irz-new-cb');
            if (cb) cb.checked = state;
        });
        updateIrzActionFooter();
    };
    window.applyBulkLocToIrzNew = function () {
        const loc = (document.getElementById('irzNewBulkLocInpV5')?.value || '').trim();
        let cnt = 0;
        document.querySelectorAll('#irzItemsListScrollV5 .irz-new-row').forEach(row => {
            if (row.style.display === 'none') return;
            const idx = parseInt(row.dataset.idx, 10);
            if (irzNewItems[idx] && irzNewItems[idx].selected) {
                irzNewItems[idx].location = loc;
                const inp = row.querySelector('input[type="text"]');
                if (inp) inp.value = loc;
                cnt++;
            }
        });
        if (typeof showToast === 'function') showToast(`Ustawiono lokalizację dla ${cnt} szt.`, 'success');
    };

    function renderIrzUpdateTab() {
        const subToolbar = document.getElementById('irzSubToolbarV5');
        const listScroll = document.getElementById('irzItemsListScrollV5');

        subToolbar.innerHTML = `
            <span style="color:#0d47a1; font-weight:700;">🛡️ Bezpieczna aktualizacja: nie zmienia inseminacji, cielności, zasuszeń ani lokalizacji.</span>
            <button type="button" style="margin-left:auto; padding:5px 9px; border-radius:6px; border:1px solid #ccc; background:#fff; cursor:pointer; font-size:11px; font-weight:700;" onclick="toggleAllIrzUpdates(true)">Zaznacz wszystkie</button>
            <button type="button" style="padding:5px 9px; border-radius:6px; border:1px solid #ccc; background:#fff; cursor:pointer; font-size:11px;" onclick="toggleAllIrzUpdates(false)">Odznacz</button>
        `;

        if (irzUpdateItems.length === 0) {
            listScroll.innerHTML = `<div style="padding:35px 20px; text-align:center; color:#2e7d32; font-weight:700;">✅ Wszystkie obecne w aplikacji sztuki mają już kompletne i poprawne dane z IRZplus!</div>`;
            updateIrzActionFooter();
            return;
        }

        listScroll.innerHTML = irzUpdateItems.map((it, idx) => `
            <label style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:10px 12px; border-bottom:1px solid #f0f0f0; cursor:pointer;">
                <div style="flex:1;">
                    <strong style="font-size:14.5px; color:#1565c0;">${esc(it.tag)}</strong>
                    <span style="font-size:10.5px; background:#eee; padding:1px 6px; border-radius:6px; margin-left:6px;">${esc((it.existingType || '').toUpperCase())}</span>
                    <div style="font-size:12px; color:#333; margin-top:3px;">${it.changesHtml}</div>
                </div>
                <input type="checkbox" class="irz-upd-cb" ${it.selected ? 'checked' : ''} onchange="onIrzUpdateCheck(${idx}, this.checked)" style="width:20px; height:20px; accent-color:#1565c0; cursor:pointer;">
            </label>
        `).join('');

        updateIrzActionFooter();
    }

    window.onIrzUpdateCheck = function (idx, checked) {
        if (irzUpdateItems[idx]) irzUpdateItems[idx].selected = checked;
        updateIrzActionFooter();
    };
    window.toggleAllIrzUpdates = function (state) {
        irzUpdateItems.forEach(it => { it.selected = state; });
        document.querySelectorAll('#irzItemsListScrollV5 .irz-upd-cb').forEach(cb => { cb.checked = state; });
        updateIrzActionFooter();
    };

    function renderIrzMissingTab(showOtherHoldings = false) {
        const subToolbar = document.getElementById('irzSubToolbarV5');
        const listScroll = document.getElementById('irzItemsListScrollV5');

        const hiddenOtherCount = irzMissingItems.filter(m => m.isOtherHolding).length;
        const uploadedHoldingsBadges = Array.from(irzUploadedHoldings)
            .map(h => `<span style="display:inline-block; background:#e3f2fd; color:#0d47a1; padding:1px 7px; border-radius:6px; margin:0 2px;">🏠 ${esc(h)}</span>`)
            .join(' ') || 'brak';
        const filterActive = hasAnyRestrictiveFilterLoaded();

        const visibleItems = irzMissingItems
            .map((item, idx) => ({ item, idx }))
            .filter(({ item }) => showOtherHoldings || !item.isOtherHolding);

        subToolbar.innerHTML = `
            <div style="flex:1; min-width:220px; color:#333; font-weight:700; line-height:1.5;">
                Wgrane siedziby stada: ${uploadedHoldingsBadges}
                ${filterActive ? `<br><span style="color:#b7410e;">🛡️ Ochrona aktywna: odznaczono krowy z powodu filtra zawężającego w pliku PDF!</span>` : ''}
                ${hiddenOtherCount > 0 && !showOtherHoldings ? `<br><span style="color:#d35400;">🛡️ Ukryto ${hiddenOtherCount} szt. przypisanych do innych siedzib (nie wgrano ich pliku PDF).</span>` : ''}
            </div>
            ${hiddenOtherCount > 0 ? `
                <label style="display:flex; align-items:center; gap:5px; cursor:pointer; font-weight:700; color:#d35400;">
                    <input type="checkbox" id="irzShowOtherHoldingsCbV5" ${showOtherHoldings ? 'checked' : ''} onchange="renderIrzMissingScopeToggle(this.checked)">
                    Pokaż z innych siedzib (${hiddenOtherCount})
                </label>
            ` : ''}
        `;

        if (visibleItems.length === 0) {
            listScroll.innerHTML = `
                <div style="padding:35px 20px; text-align:center; color:#2e7d32; font-weight:700; line-height:1.5;">
                    ✅ Pełna zgodność stada (0 ubytków)!<br>
                    <span style="font-weight:normal; color:#555; font-size:12.5px;">Wszystkie zwierzęta z wgranych siedzib znajdują się w wykazie żywego bydła IRZplus.</span>
                </div>
            `;
            updateIrzActionFooter();
            return;
        }

        listScroll.innerHTML = visibleItems.map(({ item, idx }) => {
            const isProtectedRow = item.isOtherHolding || item.protectedByFilter || Boolean(item.suggestedTypoFixTag) || item.hasInvalidPlLength;
            let badgesExtra = '';

            if (item.suggestedTypoFixTag) {
                badgesExtra += `
                    <div style="margin-top:4px; padding:5px 8px; background:#e3f2fd; border:1px solid #90caf9; border-radius:6px; font-size:11.5px; color:#0d47a1; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                        <span>🔎 Prawdopodobna literówka! W pliku IRZplus występuje zbliżony numer: <b>${esc(item.suggestedTypoFixTag)}</b></span>
                        <button type="button" onclick="event.preventDefault(); event.stopPropagation(); fixAnimalTagTypoFromIrz('${item.animalId}', '${esc(item.suggestedTypoFixTag)}')" style="padding:4px 9px; border-radius:5px; border:none; background:#1565c0; color:#fff; font-weight:800; font-size:11px; cursor:pointer;">
                            🔧 Popraw kolczyk na ${esc(item.suggestedTypoFixTag)}
                        </button>
                    </div>
                `;
            } else if (item.hasInvalidPlLength) {
                badgesExtra += `<div style="font-size:11px; color:#0d47a1; font-weight:700; margin-top:3px;">🔎 Nietypowa długość kolczyka PL (sprawdź, czy nie brakuje cyfry).</div>`;
            }

            if (item.motherProof) {
                badgesExtra += `<div style="font-size:11px; color:#1b5e20; font-weight:700; margin-top:3px;">🐮 Widnieje w PDF jako matka cielęcia ${esc(item.motherProof.calfTag)}${item.motherProof.calfHolding ? ` (siedziba ${esc(item.motherProof.calfHolding)})` : ''}.</div>`;
            }

            if (item.protectedByFilter && !item.motherProof && !item.suggestedTypoFixTag) {
                badgesExtra += `<div style="font-size:11px; color:#b7410e; font-weight:700; margin-top:3px;">🛡️ Odznaczono ochronnie (plik PDF był eksportowany z filtrem zawężającym).</div>`;
            }

            if (item.isOtherHolding) {
                badgesExtra += `<div style="font-size:11px; color:#b76e00; font-weight:700; margin-top:3px;">⚠️ Sztuka należy do innej siedziby, której pliku PDF nie wgrano!</div>`;
            }

            return `
                <label style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:10px 12px; border-bottom:1px solid #f0f0f0; cursor:pointer; background:${isProtectedRow ? '#fffdf5' : '#fff'};">
                    <div style="flex:1;">
                        <strong style="font-size:14.5px; color:${isProtectedRow ? '#b7410e' : '#c0392b'};">${esc(item.tag)}</strong>
                        <span style="font-size:10.5px; background:#eee; padding:1px 6px; border-radius:6px; margin-left:6px;">${esc(item.type.toUpperCase())}</span>
                        ${item.herdNumber ? `<span style="font-size:10.5px; background:${item.isOtherHolding ? '#ffe082' : '#fdecea'}; color:${item.isOtherHolding ? '#8d5800' : '#922b21'}; padding:1px 6px; border-radius:6px; margin-left:5px; font-weight:700;">🏠 ${esc(item.herdNumber)}</span>` : ''}
                        ${item.location ? `<span style="font-size:11.5px; color:#555; margin-left:6px;">📍 Lok.: <b>${esc(item.location)}</b></span>` : ''}
                        ${badgesExtra}
                    </div>
                    <input type="checkbox" ${item.selected ? 'checked' : ''} onchange="onIrzMissingCheck(${idx}, this.checked)" style="width:20px; height:20px; accent-color:#c0392b; cursor:pointer; flex-shrink:0;">
                </label>
            `;
        }).join('');

        updateIrzActionFooter();
    }

    window.renderIrzMissingScopeToggle = function (checked) {
        renderIrzMissingTab(checked);
    };
    window.onIrzMissingCheck = function (idx, checked) {
        if (irzMissingItems[idx]) irzMissingItems[idx].selected = checked;
        updateIrzActionFooter();
    };

    function updateIrzActionFooter() {
        const btn = document.getElementById('irzPrimaryActionBtnV5');
        const summary = document.getElementById('irzFooterSummaryV5');
        if (!btn || !summary) return;

        if (irzActiveTab === 'new') {
            const sel = irzNewItems.filter(x => x.selected).length;
            summary.textContent = `Zaznaczono do dodania: ${sel} z ${irzNewItems.length} nowych szt.`;
            btn.style.display = irzNewItems.length > 0 ? 'inline-block' : 'none';
            btn.style.background = '#2e7d32';
            btn.disabled = sel === 0;
            btn.textContent = `➕ Dodaj zaznaczone do stada (${sel})`;
        } else if (irzActiveTab === 'update') {
            const sel = irzUpdateItems.filter(x => x.selected).length;
            summary.textContent = `Zaznaczono do uzupełnienia / korekty: ${sel} z ${irzUpdateItems.length} szt.`;
            btn.style.display = irzUpdateItems.length > 0 ? 'inline-block' : 'none';
            btn.style.background = '#1565c0';
            btn.disabled = sel === 0;
            btn.textContent = `💾 Uzupełnij dane u wybranych (${sel})`;
        } else {
            const sel = irzMissingItems.filter(x => x.selected).length;
            summary.textContent = sel > 0 ? `Zaznaczono do usunięcia ze stada: ${sel} szt.` : 'Brak zaznaczonych sztuk do usunięcia.';
            btn.style.display = sel > 0 ? 'inline-block' : 'none';
            btn.style.background = '#c0392b';
            btn.disabled = sel === 0;
            btn.textContent = `🗑️ Usuń zaznaczone ze stada (${sel})`;
        }
    }

    async function syncDetectedHoldingsToUserProfileIfChecked() {
        const syncCb = document.getElementById('irzSyncAccountFarmNumsCbV5');
        if (!syncCb || !syncCb.checked || irzUploadedHoldings.size === 0 || !currentUser || !currentUser.id) return;

        const knownEarTagsSet = getAllKnownEarTagsSet();
        const existingCleanParts = String(currentUser.numer_gospodarstwa || '')
            .split(',')
            .map(s => normalizeIrzHoldingNumber(s))
            .filter(code => isValidHoldingCode(code, knownEarTagsSet));

        const mergedSet = new Set(existingCleanParts);
        irzUploadedHoldings.forEach(h => {
            if (isValidHoldingCode(h, knownEarTagsSet) && mergedSet.size < 10) {
                mergedSet.add(h);
            }
        });

        const newFarmStr = Array.from(mergedSet).join(', ');
        if (newFarmStr !== (currentUser.numer_gospodarstwa || '')) {
            currentUser.numer_gospodarstwa = newFarmStr;
            const farmInp = document.getElementById('cfgFarmNumber');
            if (farmInp) farmInp.value = newFarmStr;
            try {
                await db.collection('konfiguracja').doc(currentUser.id).update({
                    numer_gospodarstwa: newFarmStr
                });
            } catch (e) {
                console.warn('Nie udało się zaktualizować nr siedziby w konfiguracji:', e);
            }
        }
    }

    window.executeActiveIrzTabAction = async function () {
        const btn = document.getElementById('irzPrimaryActionBtnV5');
        if (!btn || !currentUser) return;

        const todayISO = new Date().toISOString().split('T')[0];

        if (irzActiveTab === 'new') {
            const toAdd = irzNewItems.filter(x => x.selected);
            if (toAdd.length === 0) return;

            const applyCalvings = Boolean(document.getElementById('irzApplyInferredCalvingCbV5')?.checked);
            btn.disabled = true;
            btn.textContent = '⏳ Zapisywanie...';

            try {
                await syncDetectedHoldingsToUserProfileIfChecked();

                let batch = db.batch();
                let ops = 0;

                for (const it of toAdd) {
                    const isBull = (it.type === 'byk');
                    const useCalv = (!isBull && applyCalvings && it.latestInferredCalving) ? it.latestInferredCalving : null;
                    const histCalv = (!isBull && applyCalvings && it.inferredCalvings.length > 0)
                        ? it.inferredCalvings.map(d => ({ date: d, note: 'Wykryto z IRZplus (data ur. cielęcia)' }))
                        : [];

                    const finalType = (it.type === 'jalowka' && useCalv) ? 'krowa' : it.type;

                    const docRef = db.collection('animals').doc();
                    batch.set(docRef, {
                        ownerUid: currentUser.uid,
                        tag: it.tag,
                        herdNumber: it.herdNumber || '',
                        breed: it.breed || '',
                        dob: it.dob || null,
                        type: finalType,
                        spec: it.spec,
                        location: it.location || '',
                        motherTag: it.motherTag || '',
                        fatherSemen: '',
                        lastCalving: useCalv,
                        lastInsemination: null,
                        semen: null,
                        isPregnantConfirmed: false,
                        usgStatus: 'negative',
                        isDriedOff: false,
                        historyInsemination: [],
                        historyCalving: histCalv,
                        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                        lastActivityDate: todayISO
                    });

                    ops++;
                    if (ops >= 400) {
                        await batch.commit();
                        batch = db.batch();
                        ops = 0;
                    }
                }

                if (ops > 0) await batch.commit();

                if (typeof refreshHerdNumberDatalist === 'function') setTimeout(refreshHerdNumberDatalist, 400);
                if (typeof showToast === 'function') showToast(`✅ Dodano ${toAdd.length} nowych sztuk z IRZplus!`, 'success');
                setTimeout(() => {
                    rebuildIrzComparisonState();
                    renderIrzModalUI();
                }, 350);
            } catch (err) {
                alert('Błąd zapisu nowych sztuk: ' + err.message);
            } finally {
                btn.disabled = false;
            }
            return;
        }

        if (irzActiveTab === 'update') {
            const toUpd = irzUpdateItems.filter(x => x.selected);
            if (toUpd.length === 0) return;

            btn.disabled = true;
            btn.textContent = '⏳ Aktualizowanie...';

            try {
                await syncDetectedHoldingsToUserProfileIfChecked();

                let batch = db.batch();
                let ops = 0;

                for (const it of toUpd) {
                    const cleanPatch = { ...it.patch };
                    if (cleanPatch._inferredLastCalving) {
                        cleanPatch.lastCalving = cleanPatch._inferredLastCalving;
                        cleanPatch.type = 'krowa';
                        cleanPatch.historyCalving = (cleanPatch._inferredCalvingList || []).map(d => ({
                            date: d,
                            note: 'Wykryto z IRZplus (data ur. cielęcia)'
                        }));
                    }
                    delete cleanPatch._inferredLastCalving;
                    delete cleanPatch._inferredCalvingList;

                    const localAnimal = (myHerd || []).find(a => a.id === it.animalId);
                    if (localAnimal) Object.assign(localAnimal, cleanPatch);

                    batch.update(db.collection('animals').doc(it.animalId), cleanPatch);
                    ops++;
                    if (ops >= 400) {
                        await batch.commit();
                        batch = db.batch();
                        ops = 0;
                    }
                }

                if (ops > 0) await batch.commit();

                if (typeof refreshHerdNumberDatalist === 'function') refreshHerdNumberDatalist();
                if (typeof showToast === 'function') showToast(`💾 Zaktualizowano dane u ${toUpd.length} sztuk!`, 'success');
                setTimeout(() => {
                    rebuildIrzComparisonState();
                    renderIrzModalUI();
                }, 350);
            } catch (err) {
                alert('Błąd aktualizacji sztuk: ' + err.message);
            } finally {
                btn.disabled = false;
            }
            return;
        }

        if (irzActiveTab === 'missing') {
            const toDel = irzMissingItems.filter(x => x.selected);
            if (toDel.length === 0) return;

            const warnings = [];
            if (toDel.some(x => x.isOtherHolding)) {
                warnings.push('⚠️ Wśród zaznaczonych są sztuki z INNEJ siedziby stada, której pliku PDF nie wgrano!');
            }
            if (toDel.some(x => x.protectedByFilter)) {
                warnings.push('⚠️ Jeden z plików PDF był wyeksportowany z filtrem zawężającym (np. Podgatunek: Bydło)!');
            }
            const warnExtra = warnings.length > 0 ? `\n\n${warnings.join('\n')}` : '';

            if (!confirm(`Czy na pewno chcesz TRWALE usunąć ze stada ${toDel.length} zaznaczonych sztuk (brak ich w wykazie IRZplus)?${warnExtra}`)) {
                return;
            }

            btn.disabled = true;
            btn.textContent = '⏳ Usuwanie...';

            try {
                let batch = db.batch();
                let ops = 0;

                for (const it of toDel) {
                    batch.delete(db.collection('animals').doc(it.animalId));
                    db.collection('animal_photos').doc(it.animalId).delete().catch(() => {});
                    ops++;
                    if (ops >= 400) {
                        await batch.commit();
                        batch = db.batch();
                        ops = 0;
                    }
                }

                if (ops > 0) await batch.commit();

                if (typeof showToast === 'function') showToast(`🗑️ Usunięto ${toDel.length} ubyłych sztuk ze stada.`, 'success');
                setTimeout(() => {
                    rebuildIrzComparisonState();
                    renderIrzModalUI();
                }, 350);
            } catch (err) {
                alert('Błąd usuwania sztuk: ' + err.message);
            } finally {
                btn.disabled = false;
            }
        }
    };

    window.openIrzPdfSyncModal = function () {
        ensureIrzModalV5();
        rebuildIrzComparisonState();
        renderIrzModalUI();
        document.getElementById('irzPdfSyncModalV5').style.display = 'flex';
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', ensureIrzModalV5);
    } else {
        ensureIrzModalV5();
    }
})();
