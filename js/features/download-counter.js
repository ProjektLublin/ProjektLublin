/* =====================================================================
   features/download-counter.js – licznik pobrań modów
   ---------------------------------------------------------------------
   – Każde kliknięcie w link pobierania moda (karta lub okno moda)
     zwiększa licznik tego moda o 1.
   – Licznik jest wspólny dla wszystkich odwiedzających (strona jest
     statyczna na GitHub Pages, więc liczby trzyma darmowe API Abacus).
   – Licznik jest pokazywany na kartach modów i w oknie moda.
   – Działa bez zmian w js/features/mods.js: mod jest rozpoznawany po
     adresie linku (kliknięcie) i po tytule karty (wyświetlanie),
     na podstawie json/mods.json.
   Ładowany osobno w index.html (<script type="module">) – sam się uruchamia.
   Wymaga w CSP: connect-src … https://abacus.jasoncameron.dev
   ===================================================================== */
import { $, $$, esc } from '../core/dom.js';
import { currentLang, onLangChange } from '../core/i18n.js';

const API = 'https://abacus.jasoncameron.dev';
const NS = 'projektlublin-omsi2';            // przestrzeń nazw liczników (nie zmieniaj, bo liczniki się wyzerują)
const SPAM_MS = 8000;                          // ten sam mod liczony najwyżej raz na 8 s (podwójne kliknięcia)

const TXT = {
  label: { pl: 'Pobrania', en: 'Downloads' },
  title: { pl: 'Liczba pobrań', en: 'Download count' }
};
const tx = (k) => TXT[k][currentLang === 'en' ? 'en' : 'pl'];

const byUrl = new Map();      // znormalizowany adres pobierania -> id moda
const byTitle = new Map();    // tytuł (PL i EN, małe litery) -> id moda
const ids = new Set();        // wszystkie id modów
const counts = new Map();     // id -> liczba (albo undefined, gdy brak danych)
const pending = new Map();    // id -> Promise (jedno zapytanie na mod)
const lastHit = new Map();    // id -> czas ostatniego zliczenia

// klucz licznika: tylko [a-z0-9_-], bez spacji (id w JSON-ie bywają z „ogonkami")
const keyOf = (id) => String(id).toLowerCase().trim()
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'mod';

const normUrl = (u) => { try { return new URL(u, location.href).href; } catch (e) { return ''; } };
const normTitle = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
const fmtNum = (n) => new Intl.NumberFormat(currentLang === 'en' ? 'en-US' : 'pl-PL').format(n);

/* ---------- dane modów ---------- */
async function loadMods() {
  const res = await fetch('json/mods.json', { cache: 'no-cache', credentials: 'omit' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  for (const m of (data.mods || [])) {
    if (!m || !m.id) continue;
    ids.add(m.id);
    [m.title, m.title_en].forEach(t => { if (t) byTitle.set(normTitle(t), m.id); });
    for (const v of (m.versions || [])) {
      for (const d of (v.downloads || [])) {
        const u = normUrl(d && d.url);
        if (u) byUrl.set(u, m.id);
      }
    }
  }
}

/* ---------- API ---------- */
async function apiCall(kind, id) {
  const res = await fetch(`${API}/${kind}/${NS}/${keyOf(id)}`, { credentials: 'omit', cache: 'no-store', keepalive: kind === 'hit' });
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

  // od razu pokaż +1 (optymistycznie), potem podmień na wartość z serwera
  const cur = counts.get(id);
  if (Number.isFinite(cur)) { counts.set(id, cur + 1); paintAll(); }

  apiCall('hit', id)
    .then(v => { counts.set(id, Math.max(v, counts.get(id) || 0)); paintAll(); })
    .catch(err => console.warn('licznik pobrań (hit):', err));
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
  if (el._html !== html) { el._html = html; el.innerHTML = html; }   // bez zbędnych zmian DOM (MutationObserver)
}

function paintAll() {
  $$('.dl-count[data-mod]').forEach(el => paintBadge(el, el.dataset.mod));
}

// karta moda (.mod) lub nagłówek okna moda (.mm-head) -> id
function modIdOf(box) {
  if (box.dataset.id && ids.has(box.dataset.id)) return box.dataset.id;   // jeśli mods.js nadaje data-id
  const h = box.querySelector('h3');
  return h ? byTitle.get(normTitle(h.textContent)) : undefined;
}

function attach(box, place) {
  const id = modIdOf(box);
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
async function init() {
  try { await loadMods(); } catch (e) { console.error('licznik pobrań – json/mods.json:', e); return; }

  document.addEventListener('click', onActivate, true);
  document.addEventListener('auxclick', onActivate, true);

  // mods.js przerysowuje listę (filtry, sortowanie, strony, język) – dopinamy liczniki po każdej zmianie
  let raf = 0;
  const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; decorate(); }); };
  const mo = new MutationObserver(schedule);
  ['#modsList', '#modModalBody'].forEach(s => { const el = $(s); if (el) mo.observe(el, { childList: true, subtree: true }); });

  onLangChange(() => { schedule(); });
  decorate();
}

init();
