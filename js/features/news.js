/* =====================================================================
   features/news.js – zakładka „Co nowego" (#nowosci), dane: json/nowosci.json
   Pola wpisu: autor, data (RRRR-MM-DD), tytul, opis
   Opcjonalnie po angielsku: tytul_en, opis_en
   Plik jest pobierany dopiero przy pierwszym wejściu w zakładkę.
   ===================================================================== */
import { $, esc, fmt, str, fmtDate, postTime, currentLang, onLangChange } from '../core/core.js';
import { onRoute } from '../ui/ui.js';

const TXT = {
  empty: { pl: 'Brak wpisów – wkrótce coś dodamy.', en: 'No entries yet – coming soon.' },
  error: { pl: 'Nie udało się wczytać wpisów. Odśwież stronę.', en: 'Could not load entries. Refresh the page.' }
};
const tx = (k) => TXT[k][currentLang === 'en' ? 'en' : 'pl'];
const pick = (o, f) => (currentLang === 'en' && o[`${f}_en`]) || o[f];

let entries = null, failed = false, requested = false;

function render() {
  const list = $('#newsList');
  if (!list || (!entries && !failed)) return;
  if (failed || !entries.length) {
    list.innerHTML = `<div class="mod-empty">${esc(tx(failed ? 'error' : 'empty'))}</div>`;
    return;
  }
  list.innerHTML = entries.map((n) => `
    <article class="news-item">
      <div class="news-date"><svg class="icon"><use href="#i-cal"/></svg>${esc(fmtDate(n.data))}</div>
      <div class="card news-card">
        <h2>${esc(str(pick(n, 'tytul'), 200))}</h2>
        <div class="news-author"><svg class="icon"><use href="#i-user"/></svg>${esc(str(n.autor, 80) || '—')}</div>
        <p>${fmt(str(pick(n, 'opis'), 4000))}</p>
      </div>
    </article>`).join('');
}

async function load() {
  requested = true;
  try {
    const res = await fetch('json/nowosci.json', { cache: 'no-cache', credentials: 'omit' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const arr = Array.isArray(data) ? data : data.wpisy;
    if (!Array.isArray(arr)) throw new Error('Invalid JSON');
    entries = arr.filter((n) => n && typeof n.tytul === 'string')
      .sort((a, b) => postTime(b.data) - postTime(a.data));
    failed = false;
  } catch (e) {
    console.error('json/nowosci.json:', e);
    failed = true;
    requested = false;   // ponowna próba przy kolejnym wejściu
  }
  render();
}

export function initNews() {
  onRoute((page) => { if (page.id === 'page-nowosci' && !requested) load(); });
  onLangChange(render);
}