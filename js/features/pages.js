/* =====================================================================
   features/pages.js – Aktualności, Rozwój, Poradniki, Współpraca
   ===================================================================== */
import { $, $$, esc, fmt, pct, num, str, safeUrl, safeMedia, fmtDate, toTime, postTime, reducedMotion,
         t, pick, currentLang, DEFAULT_LANG, onLangChange } from '../core/core.js';
import { onRoute, pageButtons, scrollToElement, initGalleryGrid } from '../ui/ui.js';

/* ---------- aktualności ---------- */
export const { loadPosts, initPosts } = (() => {
/* =====================================================================
   features/posts.js – Aktualności z json/posts.json (najnowsze na górze)
   ===================================================================== */

const POSTS_PER_PAGE = 4;
let postsData = [], postsPage = 1, postsFailed = false;

function renderPosts() {
  const list = $('#postsList'), pager = $('#postsPager');
  if (!list) return;
  if (postsFailed) {
    list.innerHTML = `<div class="mod-empty">${esc(t('home.loadError'))}</div>`;
    if (pager) pager.innerHTML = '';
    return;
  }
  const pagesCount = Math.max(1, Math.ceil(postsData.length / POSTS_PER_PAGE));
  postsPage = Math.min(Math.max(1, postsPage), pagesCount);
  const slice = postsData.slice((postsPage - 1) * POSTS_PER_PAGE, postsPage * POSTS_PER_PAGE);
  list.innerHTML = slice.map((p, i) => {
    const lazy = i > 1 ? ' loading="lazy"' : '';
    const img = p.image ? `<div class="media pm"><img${lazy} decoding="async" src="${esc(p.image)}" alt="${esc(t('common.postThumbnail'))}"></div>` : '';
    const body = `${img}<div class="body"><div class="meta"><svg class="icon"><use href="#i-cal"/></svg>${esc(fmtDate(p.date))}</div><h3>${fmt(pick(p, 'title'))}</h3><p>${fmt(pick(p, 'text'))}</p></div>`;
    return p.url
      ? `<a class="card post" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${body}</a>`
      : `<article class="card post">${body}</article>`;
  }).join('');
  if (pager) pageButtons(pager, pagesCount, postsPage, (n) => { postsPage = n; renderPosts(); scrollToElement(list); });
}

const sanitizePost = (p, i) => {
  if (!p || typeof p !== 'object') return null;
  const title = str(p.title, 200); if (!title) return null;
  const date = str(p.date, 16);
  return { _i: i, _time: postTime(date), date, title, title_en: str(p.title_en, 200), text: str(p.text, 4000), text_en: str(p.text_en, 4000), url: safeUrl(p.url), image: safeMedia(p.image) };
};

async function loadPosts() {
  try {
    const res = await fetch('json/posts.json', { cache: 'no-cache', credentials: 'omit' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const arr = Array.isArray(data) ? data : data.posts;
    if (!Array.isArray(arr)) throw new Error('Invalid JSON');
    postsData = arr.slice(0, 500).map(sanitizePost).filter(Boolean)
      .sort((a, b) => (b._time - a._time) || (a._i - b._i));
    renderPosts();
  } catch (err) {
    console.error('json/posts.json:', err);
    postsFailed = true;
    renderPosts();
  }
}

function initPosts() {
  onLangChange(renderPosts);
}

  return { loadPosts, initPosts };
})();

/* ---------- rozwój: dane ---------- */
export const { fetchProgress } = (() => {
/* =====================================================================
   features/progress-data.js – wczytywanie i czyszczenie json/progress.json
   Format: jedna linia  { line, route, legend, gallery?, done, todo }
           albo wiele   { legend (wspólna, opcjonalna), lines: [ { line, route, legend?, done, todo }, … ] }
   Teksty: pole + wersja *_en (line.name/name_en, legend.completed/completed_en…),
           a elementy list done/todo to { pl, en } (lub zwykły tekst).
   Trasa:  route.path (SVG), route.points (przystanki), route.progressRed/Orange/Green (0–100)
   ===================================================================== */

const SVG_PATH_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9\s.,eE+-]{1,12000}$/;

// element listy: { pl, en } albo zwykły tekst
const sanitizeItem = (x) => {
  if (typeof x === 'string') x = { pl: x };
  if (!x || typeof x !== 'object') return null;
  const pl = str(x.pl ?? x.text, 300);
  return pl ? { pl, en: str(x.en ?? x.text_en, 300) } : null;
};

const sanitizePoint = (p) => {
  if (!p || typeof p !== 'object') return null;
  const lb = p.label && typeof p.label === 'object' ? p.label : {};
  const text = str(typeof p.label === 'string' ? p.label : p.text, 40);
  const x = num(p.x), y = num(p.y);
  const lw = num(lb.width, text.length * 13 + 26);
  const lx = num(lb.x, x + 16);
  return {
    x, y, text, lx, lw,
    ly: num(lb.y, y - 18),
    tx: num(lb.textX, lx + 14),
    ty: num(lb.textY, y + 7),
    tl: num(lb.textLength, lw - 26)
  };
};

// zdjęcie galerii: { src, alt, alt_en, title, title_en } albo sam adres
const sanitizePhoto = (x) => {
  if (typeof x === 'string') x = { src: x };
  if (!x || typeof x !== 'object') return null;
  const src = safeMedia(x.src);
  if (!src) return null;
  return {
    src,
    alt: str(x.alt, 200), alt_en: str(x.alt_en, 200),
    title: str(x.title, 80), title_en: str(x.title_en, 80)
  };
};

const sanitizeLine = (d, shared) => {
  if (!d || typeof d !== 'object') return null;
  const ln = d.line && typeof d.line === 'object' ? d.line : {};
  const rt = d.route && typeof d.route === 'object' ? d.route : {};
  const lg = (d.legend && typeof d.legend === 'object' ? d.legend : shared && shared.legend) || {};
  const list = (a) => (Array.isArray(a) ? a : []).slice(0, 100).map(sanitizeItem).filter(Boolean);
  const legend = {};
  ['completed', 'renovation', 'streets'].forEach(k => {
    legend[k] = str(lg[k], 80);
    legend[`${k}_en`] = str(lg[`${k}_en`], 80);
  });
  const path = typeof rt.path === 'string' ? rt.path.trim() : '';
  return {
    number: str(ln.number, 8),
    name: str(ln.name, 80), name_en: str(ln.name_en, 80),
    completionLabel: str(ln.completionLabel, 80), completionLabel_en: str(ln.completionLabel_en, 80),
    legend,
    route: {
      image: safeMedia(rt.image),
      imageAlt: str(rt.imageAlt, 200), imageAlt_en: str(rt.imageAlt_en, 200),
      width: Math.max(1, num(rt.width, 1376)), height: Math.max(1, num(rt.height, 752)),
      path: SVG_PATH_RE.test(path) ? path : '',
      points: (Array.isArray(rt.points) ? rt.points : []).slice(0, 50).map(sanitizePoint).filter(Boolean),
      progress: { red: pct(rt.progressRed), orange: pct(rt.progressOrange), green: pct(rt.progressGreen) }
    },
    gallery: (Array.isArray(d.gallery) ? d.gallery : []).slice(0, 24).map(sanitizePhoto).filter(Boolean),
    done: list(d.done),
    todo: list(d.todo)
  };
};

// zwraca tablicę linii albo rzuca wyjątek (obsługuje go progress.js)
async function fetchProgress() {
  const res = await fetch('json/progress.json', { cache: 'no-cache', credentials: 'omit' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  if (!data || typeof data !== 'object') throw new Error('Invalid JSON');
  const raw = Array.isArray(data.lines) ? data.lines : [data];
  const lines = raw.slice(0, 20).map(d => sanitizeLine(d, data)).filter(Boolean);
  if (!lines.length) throw new Error('Invalid JSON');
  return lines;
}

  return { fetchProgress };
})();

/* ---------- rozwój: widok ---------- */
export const { loadProgress, initProgress } = (() => {
/* =====================================================================
   features/progress.js – zakładka ROZWÓJ: render + animacje liczników i trasy
   Dane i sanityzacja: progress-data.js (json/progress.json)
   ===================================================================== */

const PROGRESS_COLORS = ['red', 'orange', 'green'];                         // kolejność rysowania (zielona na wierzchu)
const PROGRESS_STROKE = { red: '#ef2b2b', orange: '#ff7a1a', green: '#22c55e' };
const COUNT_MS = 1400;
let progressData = [], progressFailed = false;

/* ---------- Animacje: liczniki i linie trasy ---------- */
// odliczanie od 0 do wartości docelowej (ease-out)
function countTo(el, to, animate) {
  cancelAnimationFrame(el._raf);
  if (!animate || reducedMotion.matches || to <= 0) { el.textContent = to; return; }
  el.textContent = 0;
  const t0 = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - t0) / COUNT_MS);
    el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3)));
    if (p < 1) el._raf = requestAnimationFrame(step);
  };
  el._raf = requestAnimationFrame(step);
}

function updateRoute(animate = true) {
  const run = animate && !reducedMotion.matches;
  const updates = [];
  $$('.route-card').forEach(card => {
    PROGRESS_COLORS.forEach(color => {
      const fill = $(`.route-line.${color}`, card); if (!fill) return;
      const p = pct(card.dataset[`progress${color[0].toUpperCase()}${color.slice(1)}`]);
      fill.style.transition = 'none';
      fill.style.strokeDashoffset = run ? 100 : 100 - p;
      if (run) updates.push([fill, 100 - p]);
    });
  });
  if (!updates.length) return;
  updates[0][0].getBoundingClientRect();
  requestAnimationFrame(() => {
    for (let i = 0; i < updates.length; i++) {
      const [fill, offset] = updates[i];
      fill.style.transition = 'stroke-dashoffset 1.4s var(--ease)';
      fill.style.strokeDashoffset = offset;
    }
  });
}

// wywoływane przy wejściu na zakładkę #rozwoj – animacja powtarza się za każdym razem
function updateProgress(animate = true) {
  $$('.pg-count').forEach(el => countTo(el, +el.dataset.to || 0, animate));
  updateRoute(animate);
}

const isProgressVisible = () => !!$('#page-rozwoj')?.classList.contains('show');

/* ---------- Renderowanie ---------- */
const itemText = (it) => (currentLang !== DEFAULT_LANG && it[currentLang]) || it.pl;

const pointSvg = (p) => `<g class="route-point">${p.text
  ? `<rect x="${p.lx}" y="${p.ly}" width="${p.lw}" height="36" rx="18" fill="#050505"/><text x="${p.tx}" y="${p.ty}" textLength="${p.tl}" lengthAdjust="spacingAndGlyphs">${esc(p.text)}</text>`
  : ''}<circle cx="${p.x}" cy="${p.y}" r="12" fill="#000" stroke="#fff" stroke-width="5"/></g>`;

function progressLineHtml(ln, i) {
  const sfx = i ? `-${i}` : '';   // pierwsza linia zachowuje id: cDone, cTodo, hDone, hTodo
  const rt = ln.route, lg = ln.legend;

  const legend = [['green', 'completed'], ['orange', 'renovation'], ['red', 'streets']].map(([color, key]) =>
    `<div class="item"><span class="swatch ${color}"></span><span>${fmt(pick(lg, key) || t(`progress.legend.${key}`))}</span></div>`
  ).join('');

  const route = rt.image ? `<div class="card route-card" data-progress-red="${rt.progress.red}" data-progress-orange="${rt.progress.orange}" data-progress-green="${rt.progress.green}">
    <div class="route-stage">
      <img loading="lazy" decoding="async" fetchpriority="low" src="${esc(rt.image)}" alt="${esc(pick(rt, 'imageAlt') || t('progress.routeAlt'))}" width="${rt.width}" height="${rt.height}">
      ${rt.path ? `<svg viewBox="0 0 ${rt.width} ${rt.height}" preserveAspectRatio="none" aria-hidden="true">
        ${PROGRESS_COLORS.map(c => `<path class="route-line ${c}" pathLength="100" fill="none" stroke="${PROGRESS_STROKE[c]}" stroke-width="5" stroke-linecap="butt" stroke-linejoin="round" d="${esc(rt.path)}"/>`).join('')}
        ${rt.points.map(pointSvg).join('')}
      </svg>` : ''}
    </div>
  </div>` : '';

  // galeria pod zdjęciem trasy – ta sama mozaika co w zakładce „Galeria"; pierwsze zdjęcie = duże
  const gallery = ln.gallery.length ? `<div class="hgal progress-gallery"><div class="hgal-grid" role="group" aria-label="${esc(t('gallery.title'))}">${ln.gallery.map(ph => {
    const title = pick(ph, 'title');
    return `<figure class="card hgal-card" tabindex="0" role="button">
      <div class="media">
        <img loading="lazy" decoding="async" draggable="false" src="${esc(ph.src)}" alt="${esc(pick(ph, 'alt') || title)}">
        <div class="ph"><svg class="icon"><use href="#i-image"/></svg><span>${esc(t('common.noPreview'))}</span></div>
      </div>
      ${title ? `<figcaption class="body"><h3>${esc(title)}</h3></figcaption>` : ''}
    </figure>`;
  }).join('')}</div></div>` : '';

  const items = (arr) => arr.map(it => `<li>${fmt(itemText(it))}</li>`).join('');

  return `<div class="progress-line">
    <div class="card progress-card">
      <div class="progress-top">
        <div class="line-tag">
          ${ln.number ? `<span class="line-num">${esc(ln.number)}</span>` : ''}
          <div><h2>${esc(pick(ln, 'name') || t('progress.line'))}</h2><small>${esc(pick(ln, 'completionLabel') || t('progress.completion'))}</small></div>
        </div>
      </div>
      <div class="progress-info">
        <span><span>${esc(t('progress.done'))}</span> <b class="pg-count" id="cDone${sfx}" data-to="${ln.done.length}">0</b></span>
        <span><span>${esc(t('progress.todo'))}</span> <b class="pg-count" id="cTodo${sfx}" data-to="${ln.todo.length}">0</b></span>
      </div>
      <div class="route-legend">${legend}</div>
    </div>
    ${route}
    <div class="tasks">
      <div class="card">
        <h3><svg class="icon ok"><use href="#i-check"/></svg><span>${esc(t('progress.doneHeading'))}</span> <span class="count pg-count" id="hDone${sfx}" data-to="${ln.done.length}">0</span></h3>
        <ul class="task-list done-list">${items(ln.done)}</ul>
      </div>
      <div class="card">
        <h3><svg class="icon no"><use href="#i-clock"/></svg><span>${esc(t('progress.todoHeading'))}</span> <span class="count pg-count" id="hTodo${sfx}" data-to="${ln.todo.length}">0</span></h3>
        <ul class="task-list todo-list">${items(ln.todo)}</ul>
      </div>
    </div>
    ${gallery}
  </div>`;
}

// animate = true tylko przy pierwszym wczytaniu na otwartej zakładce; po zmianie języka wartości od razu końcowe
function renderProgress(animate = false) {
  const box = $('#progressRoot'); if (!box) return;
  if (progressFailed) {
    const msg = t('progress.loadError');
    box.innerHTML = `<div class="mod-empty">${esc(msg === 'progress.loadError' ? t('mods.loadError') : msg)}</div>`;
    return;
  }
  box.innerHTML = progressData.map(progressLineHtml).join('');
  $$('.progress-gallery', box).forEach(hg => initGalleryGrid(hg, { shuffle: false }));
  if (isProgressVisible()) updateProgress(animate);
}

async function loadProgress() {
  try {
    progressData = await fetchProgress();
    progressFailed = false;
  } catch (err) {
    console.error('json/progress.json:', err);
    progressFailed = true;
  }
  renderProgress(true);
}

function initProgress() {
  onLangChange(() => renderProgress(false));                          // po zmianie języka bez ponownej animacji
  onRoute((page) => { if (page.id === 'page-rozwoj') updateProgress(); });
}

  return { loadProgress, initProgress };
})();

/* ---------- poradniki ---------- */
export const { initGuides } = (() => {
/* =====================================================================
   features/guides.js – zakładka „Poradniki" (#poradniki)
   ---------------------------------------------------------------------
   Lista poradników z json/poradniki.json: tytuł, autor, krótki opis
   (+ opcjonalny link). Pola *_en są używane w wersji angielskiej.
   Teksty interfejsu ([data-g]) są tutaj, więc nie trzeba ruszać
   json/pl.json ani json/en.json.
   Ładowany osobno w index.html (<script type="module">) – sam się uruchamia.
   ===================================================================== */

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
let requested = false;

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
  requested = true;
  try {
    const res = await fetch('json/poradniki.json', { cache: 'no-cache', credentials: 'omit' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const arr = Array.isArray(data) ? data : (Array.isArray(data.guides) ? data.guides : []);
    guides = arr
      .filter(g => g && typeof g.title === 'string')
      .map(g => ({ ...g, _time: toTime(g.date) }))
      .sort((a, b) => b._time - a._time);   // najnowsze na górze
    failed = false;
  } catch (e) {
    console.error('json/poradniki.json:', e);
    failed = true;
    requested = false;
  }
  render();
}

function initGuides() {
  render();                 // od razu podmień etykiety menu na właściwy język
  onLangChange(render);
  if ($('#page-poradniki')?.classList.contains('show')) load();
  onRoute((page) => { if (page.id === 'page-poradniki' && !requested) load(); });
}

  return { initGuides };
})();

/* ---------- współpraca ---------- */
export const { initCoop } = (() => {
  /* =====================================================================
     features/coop.js – zakładka WSPÓŁPRACA: animacje wejścia/wyjścia sekcji „Wymagania"
     Fade/slide-in przy wjeździe w viewport (scroll w dół),
     fade/slide-out przy wyjeździe w górę (scroll w górę).
     Tilt/depth (data-tilt) działa niezależnie przez translate (CSS), więc nie koliduje.
     ===================================================================== */
  function initCoop() {
    const items = document.querySelectorAll('.req-item');
    if (!items.length) return;

    // Fallback dla starszych przeglądarek – wszystko widoczne od razu
    if (!('IntersectionObserver' in window)) {
      items.forEach(i => i.classList.add('in'));
      return;
    }

    let lastY = window.scrollY, goingUp = false, active = !!$('#page-wspolpraca')?.classList.contains('show');
    onRoute((page) => {
      active = page.id === 'page-wspolpraca';
      if (active) { lastY = window.scrollY; goingUp = false; }
    });
    window.addEventListener('scroll', () => {
      if (!active) return;
      const y = window.scrollY;
      goingUp = y < lastY - 2;
      lastY = y;
    }, { passive: true });

    const io = new IntersectionObserver((entries) => {
      entries.forEach(e => {
        if (e.isIntersecting) {
          e.target.classList.add('in');          // wjazd w viewport → zawsze fade-in
        } else if (goingUp) {
          e.target.classList.remove('in');       // wyjazd w górę → fade-out (re-trigger)
        }
        // Wyjazd w dół (przewinięcie obok) → zostawiamy „in" — element ma pozostać wizualnie obecny
      });
    }, {
      rootMargin: '-6% 0px -6% 0px',
      threshold: 0.12
    });

    items.forEach(i => io.observe(i));
  }

  return { initCoop };
})();
