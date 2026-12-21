/* =====================================================================
   features/mods.js – zakładka MODY: dane, okno moda, lista, gest „wstecz", licznik pobrań
   ===================================================================== */
import { $, $$, esc, fmt, str, safeUrl, safeMedia, fmtDate, toTime, t, tn, pick, currentLang, onLangChange } from '../core/core.js';
import { onRoute, mediaHtml, pageButtons, scrollToElement, isLightboxOpen } from '../ui/ui.js';

const MOD_ID_RE = /^[a-z0-9_-]{1,32}$/i;
const VIDEO_EXT_RE = /\.(mp4|webm)$/i;
const DIACRITICS_RE = /[\u0300-\u036f]/g;
const NON_KEY_RE = /[^a-z0-9_-]+/g;
const TRIM_DASH_RE = /^-+|-+$/g;

// klucz licznika: tylko [a-z0-9_-], bez spacji (id w JSON-ie bywają z „ogonkami")
const keyOf = (id) => String(id).toLowerCase().trim()
  .normalize('NFD').replace(DIACRITICS_RE, '')
  .replace(NON_KEY_RE, '-').replace(TRIM_DASH_RE, '').slice(0, 64) || 'mod';

let counterHooks = { setMods: () => {}, decorate: () => {} };

/* ---------- dane modów ---------- */
export const { catById, catName, verDesc, dlLabel, tagsHtml, fetchMods } = (() => {
/* =====================================================================
   features/mods-data.js – wczytywanie i czyszczenie json/mods.json
   + małe pomocniki HTML wspólne dla listy modów i okna moda.
   Każdy mod ma tablicę "versions" (stary format z jedną wersją też działa).
   ===================================================================== */

const catById = {};      // id kategorii -> { id, label, label_en }
let validCats = new Set();

/* ---------- Pomocniki widoku ---------- */
const catName = (id) => (catById[id] ? pick(catById[id], 'label') : id);
const verDesc = (v) => fmt(pick(v, 'description'));
const dlLabel = (d) => d.label ? fmt(pick(d, 'label')) : esc(t('common.download'));
const tagsHtml = (mod) => (mod.categories || []).map(id =>
  `<span class="tag-chip">${esc(catName(id))}</span>`
).join('');

/* ---------- Czyszczenie danych ---------- */
const sanitizeCats = (arr) => (Array.isArray(arr) ? arr : []).slice(0, 30)
  .map(c => c && typeof c === 'object' ? { id: str(c.id, 32), label: str(c.label, 60), label_en: str(c.label_en, 60) } : null)
  .filter(c => c && MOD_ID_RE.test(c.id) && c.label);

// media: pojedynczy obiekt, tablica obiektów lub tablica ścieżek ("image/a.png")
const sanitizeMedia = (mt) => {
  const arr = Array.isArray(mt) ? mt : (mt ? [mt] : []);
  return arr.slice(0, 40).map(x => {
    if (typeof x === 'string') x = { src: x };
    if (!x || typeof x !== 'object') return null;
    const src = safeMedia(x.src);
    if (!src) return null;
    return { type: (x.type === 'video' || VIDEO_EXT_RE.test(src)) ? 'video' : 'image', src, alt: str(x.alt, 160) };
  }).filter(Boolean);
};

const sanitizeDl = (d) => d && typeof d === 'object'
  ? { label: str(d.label, 80), label_en: str(d.label_en, 80), url: safeUrl(d.url), date: str(d.date, 10) }
  : null;

const sanitizeVersion = (v, i) => {
  if (!v || typeof v !== 'object') return null;
  const downloads = (Array.isArray(v.downloads) ? v.downloads : []).slice(0, 30)
    .map(sanitizeDl).filter(d => d && d.url);
  const date = str(v.date, 10) || downloads.find(d => d.date)?.date || '';
  return {
    _i: i,
    version: str(v.version, 60),
    version_en: str(v.version_en, 60),
    date,
    _time: toTime(date),
    description: str(v.description, 2000),
    description_en: str(v.description_en, 2000),
    media: sanitizeMedia(v.media ?? v.images),
    downloads
  };
};

const sanitizeMod = (m) => {
  if (!m || typeof m !== 'object') return null;
  const id = str(m.id, 80), title = str(m.title, 120);
  if (!id || !title) return null;

  // wartości zapasowe z poziomu moda (gdy wersja nie ma własnego zdjęcia/opisu/daty)
  const baseMedia = sanitizeMedia(m.media ?? m.images);
  const baseDate = str(m.date, 10);
  const baseTime = toTime(baseDate);
  const baseDesc = str(m.description, 2000);
  const baseDescEn = str(m.description_en, 2000);

  // nowy format: "versions": [...]  |  stary format (jedna wersja na poziomie moda) nadal działa
  const raw = (Array.isArray(m.versions) && m.versions.length)
    ? m.versions.slice(0, 50)
    : [{ version: m.version, version_en: m.version_en, date: m.date, description: m.description, description_en: m.description_en, media: m.media ?? m.images, downloads: m.downloads }];

  const versions = raw.map(sanitizeVersion).filter(Boolean).map(v => {
    const date = v.date || baseDate;
    return {
      ...v,
      date,
      _time: v.date ? v._time : baseTime,
      description: v.description || baseDesc,
      description_en: v.description_en || baseDescEn,
      media: (v.media && v.media.length) ? v.media : baseMedia
    };
  });
  if (!versions.length) return null;

  // najnowsza wersja pierwsza; przy tej samej dacie decyduje kolejność w JSON
  versions.sort((a, b) => (b._time - a._time) || (a._i - b._i));

  const title_en = str(m.title_en, 120);
  const author = str(m.author, 80);
  const categories = (Array.isArray(m.categories) ? m.categories : []).map(c => str(c, 32)).filter(c => validCats.has(c)).slice(0, 6);
  const _search = [
    title, title_en, author,
    ...versions.flatMap(v => [v.version, v.version_en, v.description, v.description_en]),
    ...categories.flatMap(c => [catById[c]?.label || c, catById[c]?.label_en || ''])
  ].join(' ').toLowerCase();

  return {
    id, title, title_en,
    author,
    date: versions[0].date,
    _time: versions[0]._time,
    _search,
    categories,
    versions
  };
};

// zwraca { categories, mods } albo rzuca wyjątek (obsługuje go mods.js)
async function fetchMods() {
  const res = await fetch('json/mods.json', { cache: 'no-cache', credentials: 'omit' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  if (!data || !Array.isArray(data.mods)) throw new Error('Invalid JSON');
  const cats = sanitizeCats(data.categories);
  validCats = new Set(cats.map(c => c.id));
  cats.forEach(c => { catById[c.id] = c; });
  return {
    categories: cats,
    mods: data.mods.slice(0, 500).map(sanitizeMod).filter(Boolean).map((m, i) => ({ ...m, _i: i }))
  };
}

  return { catById, catName, verDesc, dlLabel, tagsHtml, fetchMods };
})();

/* ---------- okno moda ---------- */
export const { getOpenModId, refreshModal, openMod, closeMod, initModModal } = (() => {
/* =====================================================================
   features/mod-modal.js – okno moda: najnowsza wersja na górze, niżej starsze
   ===================================================================== */

const modal = $('#modModal');
const modalBody = $('#modModalBody');
let openModId = null, lastFocus = null;

const getOpenModId = () => openModId;

// jeden blok wersji: zdjęcia (karuzela), nazwa wersji, data, opis, pliki do pobrania
function versionBlock(v, i, total) {
  const dls = v.downloads.map(d => `<a class="mm-item" href="${esc(d.url)}" target="_blank" rel="noopener noreferrer">
      <svg class="icon"><use href="#i-download"/></svg>
      <span class="lbl">${dlLabel(d)}</span>
    </a>`).join('');
  const badge = i === 0
    ? (total > 1 ? `<span class="tag-chip new">${esc(t('common.latest'))}</span>` : '')
    : `<span class="tag-chip">${esc(t('common.archived'))}</span>`;
  return `<section class="mm-ver${i === 0 ? ' latest' : ''}">
    <div class="media">${mediaHtml(v.media)}</div>
    <div class="mm-ver-body">
      <div class="mm-ver-top">
        ${pick(v, 'version') ? `<h4>${esc(pick(v, 'version'))}</h4>` : ''}
        ${badge}
      </div>
      <div class="date-meta"><svg class="icon"><use href="#i-cal"/></svg>${esc(fmtDate(v.date))}</div>
      <p>${verDesc(v)}</p>
      <div class="mm-files">
        <div class="mm-label">${esc(t('mods.filesToDownload'))}</div>
        ${dls ? `<div class="mm-list">${dls}</div>` : `<p class="mm-empty">${esc(t('mods.noFiles'))}</p>`}
      </div>
    </div>
  </section>`;
}

function renderModal(mod) {
  const n = mod.versions.length;
  const latest = versionBlock(mod.versions[0], 0, n);
  const older = mod.versions.slice(1).map((v, k) => versionBlock(v, k + 1, n)).join('');
  modalBody.innerHTML = `<div class="mm-content">
    <div class="mm-head" data-id="${esc(mod.id)}">
      <h3 id="modModalTitle">${esc(pick(mod, 'title'))}</h3>
      <div class="meta"><svg class="icon"><use href="#i-user"/></svg>${esc(t('common.author'))} ${esc(mod.author)}</div>
      <div class="tags">${tagsHtml(mod)}</div>
    </div>
    ${latest}
    ${n > 1 ? `<h4 class="mm-sep">${esc(t('mods.previousVersions'))}</h4>${older}` : ''}
  </div>`;
  counterHooks.decorate();
}

// ponowne wyrenderowanie (np. po zmianie języka) z zachowaniem pozycji przewinięcia
function refreshModal(mod) {
  const st = modalBody.scrollTop;
  renderModal(mod);
  modalBody.scrollTop = st;
}

function openMod(mod) {
  if (!mod) return;
  lastFocus = document.activeElement;
  openModId = mod.id;
  renderModal(mod);
  modal.classList.add('open');
  document.body.classList.add('modal-open');
  modalBody.scrollTop = 0;
  $('.mod-modal-close', modal)?.focus();
}

function closeMod() {
  if (!modal || !modal.classList.contains('open')) return;
  modal.classList.remove('open');
  document.body.classList.remove('modal-open');
  openModId = null;
  modalBody.innerHTML = '';
  if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) {} }
  lastFocus = null;
}

function initModModal() {
  if (!modal) return;
  modal.addEventListener('click', (e) => { if (e.target === modal) closeMod(); });
  $('.mod-modal-close', modal)?.addEventListener('click', closeMod);
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || isLightboxOpen()) return;
    closeMod();
  });
  onRoute(closeMod);
}

  return { getOpenModId, refreshModal, openMod, closeMod, initModModal };
})();

/* ---------- lista modów ---------- */
export const { loadMods, initMods } = (() => {
/* =====================================================================
   features/mods.js – zakładka MODY: lista, wyszukiwarka, filtry, sortowanie, paginacja
   Dane: mods-data.js | okno szczegółów: mod-modal.js | karuzela: ui/carousel.js
   ===================================================================== */

const MODS_PER_PAGE = 4;
let modsData = { categories: [], mods: [] };
let modsById = new Map();
let modsFiltered = [];
let modsPage = 1;
let modsFailed = false;

function buildFilters() {
  const box = $('#modFilters');
  if (!box) return;
  const checked = new Set($$('#modFilters input:checked').map(i => i.value));   // zachowaj zaznaczenie przy zmianie języka
  const frag = document.createDocumentFragment();
  modsData.categories.forEach(c => {
    const lab = document.createElement('label');
    lab.innerHTML = `<input type="checkbox" value="${esc(c.id)}"><span>${esc(pick(c, 'label'))}</span>`;
    const input = lab.querySelector('input');
    input.checked = checked.has(c.id);
    lab.classList.toggle('active', input.checked);
    lab.addEventListener('change', () => {
      lab.classList.toggle('active', input.checked);
      applyModsFilter();
    });
    frag.append(lab);
  });
  box.innerHTML = '';
  box.append(frag);
}

function renderModsPage() {
  const list = $('#modsList');
  const pager = $('#modsPager');
  const countEl = $('#modCount');
  if (!list) return;

  if (modsFailed) {
    list.innerHTML = `<div class="mod-empty">${esc(t('mods.loadError'))}</div>`;
    if (pager) pager.innerHTML = '';
    if (countEl) countEl.textContent = '';
    return;
  }

  const total = modsFiltered.length;
  const pages = Math.max(1, Math.ceil(total / MODS_PER_PAGE));
  modsPage = Math.min(Math.max(1, modsPage), pages);
  const start = (modsPage - 1) * MODS_PER_PAGE;
  const slice = modsFiltered.slice(start, start + MODS_PER_PAGE);

  if (countEl) {
    countEl.textContent = total
      ? tn('mods.shown', total, { shown: slice.length, total })
      : t('mods.noResults');
  }

  if (!slice.length) {
    list.innerHTML = `<div class="mod-empty">${esc(t('mods.empty'))}</div>`;
    if (pager) pager.innerHTML = '';
    return;
  }

  // karta na liście = NAJNOWSZA wersja moda
  list.innerHTML = slice.map(mod => {
    const v = mod.versions[0];
    const n = mod.versions.length;
    const verLabel = pick(v, 'version') ? ` · ${esc(pick(v, 'version'))}` : '';
    const countChip = n > 1 ? `<span class="tag-chip">${esc(tn('common.versions', n))}</span>` : '';
    return `<article class="card mod" data-id="${esc(mod.id)}" tabindex="0" role="button" aria-haspopup="dialog">
      <div class="media">${mediaHtml(v.media)}</div>
      <div class="body">
        <div class="date-meta"><svg class="icon"><use href="#i-cal"/></svg>${esc(fmtDate(v.date))}${verLabel}</div>
        <h3>${esc(pick(mod, 'title'))}</h3>
        <p>${verDesc(v)}</p>
        <div class="tags">${tagsHtml(mod)}${countChip}</div>
        <div class="row">
          <div class="meta"><svg class="icon"><use href="#i-user"/></svg>${esc(t('common.author'))} ${esc(mod.author)}</div>
          <span class="btn ghost mod-open"><svg class="icon"><use href="#i-download"/></svg>${esc(t('common.download'))}</span>
        </div>
      </div>
    </article>`;
  }).join('');

  if (pager) pageButtons(pager, pages, modsPage, (n) => {
    modsPage = n;
    renderModsPage();
    scrollToElement(list);
  });
  counterHooks.decorate();
}

function applyModsFilter(keepPage = false) {
  const q = ($('#modSearch')?.value || '').trim().toLowerCase();
  const checked = $$('#modFilters input:checked').map(i => i.value);
  const sort = $('#modSort')?.value || 'date-desc';

  modsFiltered = modsData.mods.filter(m => {
    if (checked.length) {
      const cats = m.categories || [];
      if (!checked.some(c => cats.includes(c))) return false;
    }
    return !q || m._search.includes(q);
  });

  const byTitle = (a, b) => (pick(a, 'title') || '').localeCompare(pick(b, 'title') || '', currentLang);
  const byIndex = (a, b) => a._i - b._i;

  modsFiltered.sort((a, b) => {
    switch (sort) {
      case 'date-desc':  return (b._time - a._time) || byIndex(a, b);
      case 'date-asc':   return (a._time - b._time) || byIndex(a, b);
      case 'title-asc':  return byTitle(a, b) || byIndex(a, b);
      case 'title-desc': return byTitle(b, a) || byIndex(a, b);
      case 'author-asc': return (a.author || '').localeCompare(b.author || '', currentLang) || byIndex(a, b);
      default:           return byIndex(a, b);
    }
  });

  if (!keepPage) modsPage = 1;
  renderModsPage();
}

async function loadMods() {
  try {
    modsData = await fetchMods();
    modsById = new Map(modsData.mods.map(m => [m.id, m]));
    counterHooks.setMods(modsData.mods);
    buildFilters();
    applyModsFilter();
  } catch (err) {
    console.error('json/mods.json:', err);
    modsFailed = true;
    renderModsPage();
  }
}

function initMods() {
  const listEl = $('#modsList');
  const findMod = (id) => modsById.get(id);

  listEl?.addEventListener('click', (e) => {
    if (e.target.closest('.car-btn, .car-dot, .car-count')) return;
    const c = e.target.closest('.mod');
    if (c) openMod(findMod(c.dataset.id));
  });
  listEl?.addEventListener('keydown', (e) => {
    if (e.target.closest('.car-btn, .car-dot')) return;
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const c = e.target.closest('.mod');
    if (c) { e.preventDefault(); openMod(findMod(c.dataset.id)); }
  });

  $('#modSearch')?.addEventListener('input', () => applyModsFilter());
  $('#modSort')?.addEventListener('change', () => applyModsFilter());

  // zmiana języka: filtry, lista i (jeśli otwarte) okno moda
  onLangChange(() => {
    if (modsFailed) { renderModsPage(); return; }
    if (!modsData.mods.length) return;
    buildFilters();
    applyModsFilter(true);
    const id = getOpenModId();
    const mod = id && findMod(id);
    if (mod) refreshModal(mod);
  });
}

  return { loadMods, initMods };
})();

/* ---------- zamykanie okna (Esc, „wstecz") ---------- */
export const { initModModalNav } = (() => {
  /* =====================================================================
     features/mod-modal-nav.js – zamykanie okna moda (#modModal)
     ---------------------------------------------------------------------
     – Esc zamyka tylko okno moda, a strona zostaje w zakładce „MODY".
     – Telefon: gest „wstecz" (przesunięcie od krawędzi ekranu) albo
       systemowy przycisk wstecz zamyka tylko okno moda, a nie całą zakładkę.
       Działa to tak: przy otwarciu okna dodajemy wpis do historii
       (ten sam adres, więc router nie zmienia strony), a „wstecz" go
       zdejmuje i zamyka okno.
     – Gdy okno zamkniesz krzyżykiem lub kliknięciem w tło, ten wpis
       jest usuwany z historii, więc kolejne „wstecz" działa normalnie.
     Działa bez zmian w js/features/mods.js (obserwuje klasę .open).
     Ładowany osobno w index.html (<script type="module">) – sam się uruchamia.
     ===================================================================== */

  const modal = $('#modModal');
  const KEY = 'plModModal';

  let ignorePop = false;    // popstate wywołany przez nasze history.back()

  const isOpen = () => !!modal && modal.classList.contains('open');
  const ourEntryOnTop = () => !!(history.state && history.state[KEY]);

  // zamknij okno tak, jak zrobiłby to mods.js (klik w ×), a w razie czego ręcznie
  function closeModal() {
    if (!isOpen()) return;
    modal.querySelector('.mod-modal-close')?.click();
    if (isOpen()) {
      modal.classList.remove('open');
      document.body.classList.remove('modal-open');
    }
  }

  function initModModalNav() {
    if (modal) {
      // po odświeżeniu strony nie zostawiaj „starego" wpisu okna w historii
      if (ourEntryOnTop()) {
        const st = { ...history.state }; delete st[KEY];
        history.replaceState(st, '', location.href);
      }

      // otwarcie / zamknięcie okna (niezależnie od tego, kto je zmienił)
      let wasOpen = isOpen();
      new MutationObserver(() => {
        const open = isOpen();
        if (open === wasOpen) return;
        wasOpen = open;

        if (open) {
          // nowy wpis w historii (ten sam adres – nie ma hashchange, zakładka się nie zmienia)
          if (!ourEntryOnTop()) history.pushState({ ...(history.state || {}), [KEY]: true }, '', location.href);
        } else if (ourEntryOnTop()) {
          // zamknięte krzyżykiem / tłem / Esc – zdejmij nasz wpis
          ignorePop = true;
          history.back();
        }
      }).observe(modal, { attributes: true, attributeFilter: ['class'] });

      // „wstecz" (gest na telefonie, przycisk w przeglądarce) przy otwartym oknie
      addEventListener('popstate', () => {
        if (ignorePop) { ignorePop = false; return; }
        if (isOpen()) closeModal();
      });
    }
  }

  return { initModModalNav };
})();

/* ---------- licznik pobrań ---------- */
export const { initDownloadCounter } = (() => {
/* =====================================================================
   features/download-counter.js – licznik pobrań modów
   ---------------------------------------------------------------------
   – Każde kliknięcie w link pobierania moda (karta lub okno moda)
     zwiększa licznik tego moda o 1.
   – Licznik jest wspólny dla wszystkich odwiedzających (strona jest
     statyczna na GitHub Pages, więc liczby trzyma własny Cloudflare Worker
     z katalogu worker/ – patrz worker/README.md).
   – Jedna przeglądarka/komputer (flaga w localStorage) liczy się
     tylko raz na dany mod; reszty pilnuje worker (jedno IP = jedno zliczenie moda).
   – Licznik jest pokazywany na kartach modów i w oknie moda.
   – Działa bez zmian w js/features/mods.js: mod jest rozpoznawany po
     adresie linku (kliknięcie) i po tytule karty (wyświetlanie),
     na podstawie json/mods.json.
   Ładowany osobno w index.html (<script type="module">) – sam się uruchamia.
   Wymaga w CSP: connect-src … https://summer-poetry-1477.diaxik12.workers.dev
   ===================================================================== */

const API = 'https://summer-poetry-1477.diaxik12.workers.dev';   // adres workera
const SPAM_MS = 8000;                          // ten sam mod liczony najwyżej raz na 8 s (podwójne kliknięcia)
const SEEN_PREFIX = 'pl_dl_';                  // flaga w localStorage: ten mod już policzono w tej przeglądarce
const FP_KEY = 'pl_fp';

const TXT = {
  label: { pl: 'Pobrania', en: 'Downloads' },
  title: { pl: 'Liczba pobrań', en: 'Download count' }
};
const tx = (k) => TXT[k][currentLang === 'en' ? 'en' : 'pl'];

const byUrl = new Map();      // znormalizowany adres pobierania -> id moda
const ids = new Set();        // wszystkie id modów
const counts = new Map();     // id -> liczba (albo undefined, gdy brak danych)
const pending = new Map();    // id -> Promise (jedno zapytanie na mod)
const lastHit = new Map();    // id -> czas ostatniego zliczenia
const numFormatters = {};

const normUrl = (u) => { try { return new URL(u, location.href).href; } catch (e) { return ''; } };
const fmtNum = (n) => {
  const loc = currentLang === 'en' ? 'en-US' : 'pl-PL';
  return (numFormatters[loc] || (numFormatters[loc] = new Intl.NumberFormat(loc))).format(n);
};

function getClientId() {
  try {
    const saved = localStorage.getItem(FP_KEY);
    if (saved && /^[a-f0-9]{64}$/.test(saved)) return saved;
  } catch (e) {}
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  try { localStorage.setItem(FP_KEY, hex); } catch (e) {}
  return hex;
}

function setMods(mods) {
  byUrl.clear();
  ids.clear();
  for (const m of (mods || [])) {
    if (!m || !m.id) continue;
    ids.add(m.id);
    for (const v of (m.versions || [])) {
      for (const d of (v.downloads || [])) {
        const u = normUrl(d && d.url);
        if (u) byUrl.set(u, m.id);
      }
    }
  }
}

/* ---------- API ---------- */
const seenKey = (id) => SEEN_PREFIX + keyOf(id);
const wasCounted = (id) => { try { return localStorage.getItem(seenKey(id)) === '1'; } catch (e) { return false; } };
const markCounted = (id, on) => { try { on ? localStorage.setItem(seenKey(id), '1') : localStorage.removeItem(seenKey(id)); } catch (e) {} };

async function apiCall(kind, id) {
  let res;
  if (kind === 'hit') {
    res = await fetch(`${API}/hit`, {
      method: 'POST', credentials: 'omit', cache: 'no-store', keepalive: true,
      headers: { 'Content-Type': 'text/plain' },                       // bez preflight
      body: JSON.stringify({ mod: keyOf(id), fp: getClientId() })
    });
  } else {
    res = await fetch(`${API}/get/${keyOf(id)}`, { credentials: 'omit', cache: 'no-store' });
  }
  if (res.status === 404) return 0;                       // licznik jeszcze nie istnieje = 0 pobrań
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const j = await res.json();
  return Number.isFinite(+j.value) ? +j.value : 0;
}

function getCount(id) {
  if (counts.has(id)) return Promise.resolve(counts.get(id));
  if (!pending.has(id)) {
    pending.set(id, apiCall('get', id)
      .then(v => { counts.set(id, v); return v; })
      .catch(err => { console.warn('licznik pobrań:', err); counts.set(id, undefined); })
      .finally(() => pending.delete(id)));
  }
  return pending.get(id);
}

function hit(id) {
  const now = Date.now();
  if (now - (lastHit.get(id) || 0) < SPAM_MS) return;
  lastHit.set(id, now);
  if (wasCounted(id)) return;            // ta przeglądarka już pobierała ten mod – nie liczymy ponownie
  markCounted(id, true);

  // od razu pokaż +1 (optymistycznie), potem podmień na wartość z serwera
  const cur = counts.get(id);
  if (Number.isFinite(cur)) { counts.set(id, cur + 1); paintAll(); }

  apiCall('hit', id)
    .then(v => { counts.set(id, Math.max(v, counts.get(id) || 0)); paintAll(); })
    .catch(err => { markCounted(id, false); console.warn('licznik pobrań (hit):', err); });   // błąd sieci – pozwól spróbować ponownie
}

/* ---------- wyświetlanie ---------- */
const badgeHtml = (id) => {
  const v = counts.get(id);
  const num = Number.isFinite(v) ? fmtNum(v) : '…';
  return `<svg class="icon"><use href="#i-download"/></svg><span class="dl-count-lbl">${esc(tx('label'))}:</span> <b>${num}</b>`;
};

function paintBadge(el, id) {
  if (counts.has(id) && counts.get(id) === undefined) { el.hidden = true; return; }   // API nie działa – schowaj
  el.hidden = false;
  el.title = tx('title');
  const html = badgeHtml(id);
  if (el._html !== html) { el._html = html; el.innerHTML = html; }
}

function paintAll() {
  $$('.dl-count[data-mod]').forEach(el => paintBadge(el, el.dataset.mod));
}

function attach(box, place) {
  const id = box.dataset.id && ids.has(box.dataset.id) ? box.dataset.id : undefined;
  let el = box.querySelector(':scope .dl-count');
  if (!id) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement('span');
    el.className = 'dl-count';
    place(el);
  }
  el.dataset.mod = id;
  paintBadge(el, id);
  getCount(id).then(() => paintBadge(el, id));
}

function decorate() {
  if (!ids.size) return;
  // karty na liście modów
  $$('#modsList .mod').forEach(card => attach(card, (el) => {
    const row = card.querySelector('.row');
    const date = row && row.querySelector('.date-meta');
    if (date) date.after(el);
    else if (row) row.prepend(el);
    else (card.querySelector('.body') || card).append(el);
  }));
  // okno moda
  const head = $('#modModalBody .mm-head');
  if (head) attach(head, (el) => {
    const meta = head.querySelector('.meta');
    if (meta) meta.after(el); else head.append(el);
  });
}

/* ---------- kliknięcia w „Pobierz" ---------- */
function onActivate(e) {
  if (e.type === 'auxclick' && e.button !== 1) return;     // tylko środkowy przycisk (nowa karta)
  const a = e.target.closest && e.target.closest('a[href]');
  if (!a || !a.closest('#page-mod, #modModal')) return;
  const id = byUrl.get(normUrl(a.getAttribute('href')));
  if (id) hit(id);
}

/* ---------- start ---------- */
let counterReady = false;
function init() {
  if (counterReady) return;
  counterReady = true;
  counterHooks = { setMods, decorate };

  document.addEventListener('click', onActivate, true);
  document.addEventListener('auxclick', onActivate, true);
  onLangChange(paintAll);
  decorate();
}

const initDownloadCounter = init;

  return { initDownloadCounter };
})();
