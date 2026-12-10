/* =====================================================================
   features/guides.js – zakładka „Poradniki" (#poradniki)
   ---------------------------------------------------------------------
   Lista poradników z json/poradniki.json: tytuł, autor, krótki opis
   (+ opcjonalny link). Pola *_en są używane w wersji angielskiej.
   Teksty interfejsu ([data-g]) są tutaj, więc nie trzeba ruszać
   json/pl.json ani json/en.json.
   Ładowany osobno w index.html (<script type="module">) – sam się uruchamia.
   ===================================================================== */
import { $, $$, esc, fmt, str, safeUrl, fmtDate, toTime } from '../core/dom.js';
import { currentLang, onLangChange } from '../core/i18n.js';

const TXT = {
  menu:    { pl: 'Poradniki', en: 'Guides' },
  eyebrow: { pl: 'Wiedza', en: 'Knowledge' },
  title:   { pl: 'Poradniki', en: 'Guides' },
  lead:    { pl: 'Poradniki od społeczności – instalacja, mody i praca w edytorze.', en: 'Community guides – installation, mods and working in the editor.' },
  author:  { pl: 'Autor', en: 'Author' },
  open:    { pl: 'Otwórz poradnik', en: 'Open guide' },
  empty:   { pl: 'Brak poradników – wkrótce coś dodamy!', en: 'No guides yet – coming soon!' },
  error:   { pl: 'Nie udało się wczytać poradników.', en: 'Could not load the guides.' }
};
const tx = (k) => TXT[k][currentLang === 'en' ? 'en' : 'pl'];
const pickF = (o, f) => (currentLang === 'en' && o[`${f}_en`]) || o[f];

let guides = null;      // null = jeszcze się wczytuje, [] = pusto
let failed = false;

function render() {
  $$('[data-g]').forEach(el => { if (TXT[el.dataset.g]) el.textContent = tx(el.dataset.g); });

  const list = $('#guidesList');
  if (!list || guides === null && !failed) return;
  if (failed) { list.innerHTML = `<div class="mod-empty">${esc(tx('error'))}</div>`; return; }
  if (!guides.length) { list.innerHTML = `<div class="mod-empty">${esc(tx('empty'))}</div>`; return; }

  list.innerHTML = guides.map(g => {
    const title = str(pickF(g, 'title'), 140);
    const desc = str(pickF(g, 'description'), 600);
    const author = str(g.author, 80);
    const url = safeUrl(g.url || '');
    const date = g.date ? `<span class="guide-date"><svg class="icon"><use href="#i-cal"/></svg>${esc(fmtDate(g.date))}</span>` : '';
    const inner = `
      <div class="guide-ic"><svg class="icon"><use href="#i-book"/></svg></div>
      <div class="guide-body">
        <h3>${esc(title)}</h3>
        <div class="meta"><svg class="icon"><use href="#i-user"/></svg><span>${esc(tx('author'))}: <b>${esc(author || '—')}</b></span>${date}</div>
        <p>${fmt(desc)}</p>
        ${url ? `<span class="btn ghost guide-open"><svg class="icon"><use href="#i-link"/></svg><span>${esc(tx('open'))}</span></span>` : ''}
      </div>`;
    // cały box jest linkiem (otwiera poradnik w nowej karcie); bez linku – zwykła karta
    return url
      ? `<a class="card guide is-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(title)} – ${esc(tx('open'))}">${inner}</a>`
      : `<article class="card guide">${inner}</article>`;
  }).join('');
}

async function load() {
  try {
    const res = await fetch('json/poradniki.json', { cache: 'no-cache', credentials: 'omit' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const arr = Array.isArray(data) ? data : (Array.isArray(data.guides) ? data.guides : []);
    guides = arr
      .filter(g => g && typeof g.title === 'string')
      .sort((a, b) => toTime(b.date) - toTime(a.date));   // najnowsze na górze
  } catch (e) {
    console.error('json/poradniki.json:', e);
    failed = true;
  }
  render();
}

render();                 // od razu podmień etykiety menu na właściwy język
onLangChange(render);
load();
