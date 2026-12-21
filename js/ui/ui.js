/* =====================================================================
   ui/ui.js – cały interfejs w jednym module
   Sekcje: lightbox, płynne przewijanie, śnieg, karuzela, paginacja,
           galeria, nagłówek (motyw, menu, hamburger), router (#hash)
   ===================================================================== */
import { $, $$, root, reducedMotion, esc, t, currentLang, onLangChange } from '../core/core.js';

/* =====================================================================
   ui/lightbox.js – powiększanie zdjęć (używa galeria)
   ===================================================================== */

const lb = $('#lightbox');
const lbImg = lb.querySelector('img');

export const isLightboxOpen = () => lb.classList.contains('open');
export const closeLightbox = () => lb.classList.remove('open');

export function openLightbox(img, title) {
  lbImg.src = img.src;
  lbImg.alt = title || '';
  lb.classList.add('open');
}

export function initLightbox() {
  lb.addEventListener('click', closeLightbox);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') closeLightbox(); });
}

/* =====================================================================
   ui/smooth-scroll.js – płynne przewijanie całej strony kółkiem myszy
   Własne, lekkie rozwiązanie (bez bibliotek): kółko przesuwa „cel", a strona
   dojeżdża do niego z wygaszaniem (lerp). Dotyk i klawiatura zostają natywne.
   Nie przechwytuje: Ctrl+kółko (zoom), gestów poziomych, zdarzeń już obsłużonych
   (galeria), przewijanych elementów (okno moda, menu), otwartego modala/lightboxa.
   API: scrollToElement(el), scrollToY(y), jumpTo(y)
   ===================================================================== */

const EASE = 0.085;            // 0–1: mniej = bardziej „miękko" i dłużej (na klatkę 60 fps)
const LINE_PX = 40;            // 1 „linia" kółka (deltaMode 1) w pikselach
const SCROLL_Y_RE = /(auto|scroll)/;

let enabled = false;
let target = 0, current = 0, lastSet = 0, scrollLast = 0, scrollRaf = 0;

const maxY = () => Math.max(0, root.scrollHeight - innerHeight);
const clamp = (v) => Math.max(0, Math.min(maxY(), v));
const setY = (y) => { lastSet = y; scrollTo({ top: y, behavior: 'instant' }); };

function scrollFrame(now) {
  const dt = Math.min(50, now - scrollLast) || 16.67;
  scrollLast = now;
  current += (target - current) * (1 - Math.pow(1 - EASE, dt / 16.67));
  if (Math.abs(target - current) < 0.5) current = target;
  setY(current);
  scrollRaf = current === target ? 0 : requestAnimationFrame(scrollFrame);
}

function start() {
  if (scrollRaf) return;
  scrollLast = performance.now();
  scrollRaf = requestAnimationFrame(scrollFrame);
}

// czy pod kursorem jest element, który sam może się jeszcze przewinąć w tym kierunku
function canScrollInside(el, dy) {
  for (; el && el !== document.body && el !== root; el = el.parentElement) {
    if (el.scrollHeight <= el.clientHeight + 1) continue;
    if (!SCROLL_Y_RE.test(getComputedStyle(el).overflowY)) continue;
    if (dy < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1) return true;
  }
  return false;
}

function onWheel(e) {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey) return;
  if (!e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  if (document.body.classList.contains('modal-open') || isLightboxOpen()) return;
  if (canScrollInside(e.target, e.deltaY)) return;

  e.preventDefault();
  const unit = e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? innerHeight : 1;
  if (!scrollRaf) target = current = scrollY;                 // start od realnej pozycji
  target = clamp(target + e.deltaY * unit);
  start();
}

// przewinięcie z zewnątrz (pasek, klawiatura, kotwica, dotyk) – zsynchronizuj i przerwij animację
function onScroll() {
  if (Math.abs(scrollY - lastSet) <= 2) return;         // to nasz własny ruch
  cancelAnimationFrame(scrollRaf); scrollRaf = 0;
  target = current = lastSet = scrollY;
}

/* ---------- API ---------- */
export function scrollToY(y) {
  if (!enabled) { scrollTo({ top: Math.max(0, y), behavior: 'smooth' }); return; }
  if (!scrollRaf) current = scrollY;
  target = clamp(y);
  start();
}

// przewija tak, by element był tuż pod przyklejonym nagłówkiem
export function scrollToElement(el, offset = 88) {
  if (!el) return;
  scrollToY(el.getBoundingClientRect().top + scrollY - offset);
}

export function jumpTo(y = 0) {
  cancelAnimationFrame(scrollRaf); scrollRaf = 0;
  target = current = y;
  setY(y);
}

export function initSmoothScroll() {
  if (reducedMotion.matches) return;                    // szanujemy ustawienie systemu
  enabled = true;
  root.classList.add('js-smooth');                      // wyłącza natywne scroll-behavior (kolidowałoby z lerp)
  target = current = lastSet = scrollY;
  addEventListener('wheel', onWheel, { passive: false });
  addEventListener('scroll', onScroll, { passive: true });
}

/* =====================================================================
   ui/snow.js – padający śnieg (Canvas), niezależny od wyboru motywu
   – 3 warstwy głębi (daleka / środkowa / bliska), różne rozmiary, prędkości,
     przezroczystość, lekkie kołysanie i powiewy wiatru,
   – płatki to sześcioramienne gwiazdki (3 warianty kształtu), wolno się obracają,
   – gotowe sprite'y (drawImage) – tanie w rysowaniu,
   – pauza przy ukrytej karcie, liczba płatków zależna od ekranu (mniej na telefonach),
   – prefers-reduced-motion: tylko statyczny, delikatny obraz (bez ruchu),
   – canvas leży POD treścią (z-index 0) i ma pointer-events:none.
   API: initSnow(), setSnow(on, persist = true), isSnowOn()
   Ustawienie zapamiętane w localStorage: pl-snow = "on" | "off" (domyślnie włączony)
   ===================================================================== */

const SNOW_KEY = 'pl-snow';
const FADE_MS = 900;                 // musi odpowiadać transition w css/christmas.css

// share = udział w liczbie płatków, r = „promień" (pół rozmiaru), vy = prędkość opadania (px/s),
// a = przezroczystość, sway = amplituda kołysania (px), wind = wpływ wiatru,
// lw = grubość linii w sprite'cie (im mniejszy płatek, tym grubsza, żeby ramiona były widoczne),
// spin = maks. prędkość obrotu (rad/s)
const LAYERS = [
  { share: 0.50, r: [2.6, 3.8], vy: [16, 28], a: [0.50, 0.75], sway: [4, 10],  wind: 0.5, lw: 11, spin: 0.5 },
  { share: 0.33, r: [3.8, 5.5], vy: [28, 48], a: [0.65, 0.88], sway: [8, 18],  wind: 0.8, lw: 8,  spin: 0.7 },
  { share: 0.17, r: [5.5, 8.0], vy: [48, 80], a: [0.78, 0.96], sway: [14, 28], wind: 1.2, lw: 6,  spin: 0.9 }
];
const VARIANTS = 3;
// lodowa biel z lekkim chłodnym odcieniem; na jasnym tle ciemniejszy błękit
const TONE = { dark: '226,238,245', light: '96,140,196' };

let canvas = null, ctx = null, sprites = [];
let on = false, snowRaf = 0, snowLast = 0, stopTimer = 0, resizeRaf = 0;
let W = 0, H = 0, dpr = 1, flakes = [];
const coarsePointer = matchMedia('(pointer: coarse)');

const rand = (a, b) => a + Math.random() * (b - a);
const range = (r) => rand(r[0], r[1]);

/* ---------- sprite'y: gwiazdka śniegu ---------- */
const A60 = Math.PI / 3;
const COS = Math.cos(A60), SIN = Math.sin(A60);

// jedno ramię rysowane wzdłuż osi X; boczne gałązki odchodzą pod kątem 60°
function branch(g, p, len) {
  g.moveTo(p, 0); g.lineTo(p + len * COS,  len * SIN);
  g.moveTo(p, 0); g.lineTo(p + len * COS, -len * SIN);
}

function makeSprite(rgb, variant, lw) {
  const s = 64, scale = s / 128, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  g.translate(s / 2, s / 2);
  g.scale(scale, scale);
  g.strokeStyle = `rgb(${rgb})`;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.lineWidth = lw;
  const R = 64 - lw * 1.3 - 2;

  for (let i = 0; i < 6; i++) {
    g.save();
    g.rotate(i * A60);
    g.beginPath();
    g.moveTo(0, 0); g.lineTo(R, 0);
    if (variant === 0) {                 // klasyczna: dwie pary gałązek
      branch(g, R * 0.40, R * 0.30);
      branch(g, R * 0.68, R * 0.22);
    } else if (variant === 1) {          // jedna duża para + widełki na końcu
      branch(g, R * 0.50, R * 0.38);
      branch(g, R * 0.86, R * 0.20);
    } else {                             // krótka para przy środku + długa dalej
      branch(g, R * 0.30, R * 0.20);
      branch(g, R * 0.62, R * 0.32);
    }
    g.stroke();
    g.restore();
  }
  if (variant === 2) {                   // mała kropka w środku
    g.beginPath();
    g.arc(0, 0, lw * 0.9, 0, Math.PI * 2);
    g.fillStyle = `rgb(${rgb})`;
    g.fill();
  }
  return c;
}

function buildSprites() {
  const rgb = root.dataset.theme === 'light' ? TONE.light : TONE.dark;
  sprites = LAYERS.map((L) => Array.from({ length: VARIANTS }, (_, v) => makeSprite(rgb, v, L.lw)));
}

/* ---------- płatki ---------- */
function targetCount() {
  const coarse = W < 700 || coarsePointer.matches;
  const n = Math.round((W * H) / (coarse ? 20000 : 14000));
  return Math.max(28, Math.min(coarse ? 55 : 100, n));
}

function makeFlake(l, anywhere) {
  const L = LAYERS[l];
  const r = range(L.r);
  return {
    l, v: Math.floor(Math.random() * VARIANTS),
    x: rand(0, W), y: anywhere ? rand(0, H) : -rand(5, 40),
    r, d: r * 2, wind: L.wind, vy: range(L.vy), a: range(L.a),
    amp: range(L.sway), f: rand(0.4, 1.1), p: rand(0, Math.PI * 2),
    rot: rand(0, Math.PI * 2), spin: rand(-L.spin, L.spin)
  };
}

function buildFlakes() {
  const total = targetCount();
  flakes = [];
  LAYERS.forEach((L, l) => {
    const n = Math.round(total * L.share);
    for (let i = 0; i < n; i++) flakes.push(makeFlake(l, true));
  });                                                    // kolejność = od warstwy dalekiej do bliskiej
}

/* ---------- rysowanie ---------- */
function draw(t) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  for (let i = 0, len = flakes.length; i < len; i++) {
    const f = flakes[i];
    const edge = Math.min(1, (f.y + 12) / 60, (H + 12 - f.y) / 50);   // miękkie wejście i zanik
    if (edge <= 0) continue;
    const sx = f.x + Math.sin(t * f.f + f.p) * f.amp;
    const c = Math.cos(f.rot) * dpr, s = Math.sin(f.rot) * dpr;
    ctx.globalAlpha = f.a * edge;
    ctx.setTransform(c, s, -s, c, sx * dpr, f.y * dpr);
    ctx.drawImage(sprites[f.l][f.v], -f.r, -f.r, f.d, f.d);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalAlpha = 1;
}

function step(dt, t) {
  const gust = Math.sin(t * 0.23) * 10 + Math.sin(t * 0.61 + 1.3) * 5 + 2;   // px/s, powolne powiewy
  const maxYEdge = H + 12, maxXEdge = W + 30, wrapW = W + 60;
  for (let i = 0, len = flakes.length; i < len; i++) {
    const f = flakes[i];
    f.y += f.vy * dt;
    f.x += gust * f.wind * dt;
    f.rot += f.spin * dt;
    if (f.y > maxYEdge) { f.y = -rand(5, 30); f.x = rand(0, W); }
    if (f.x < -30) f.x += wrapW; else if (f.x > maxXEdge) f.x -= wrapW;
  }
  draw(t);
}

function snowFrame(now) {
  snowRaf = requestAnimationFrame(snowFrame);
  const dt = Math.min(0.05, (now - snowLast) / 1000) || 0.016;
  snowLast = now;
  step(dt, now / 1000);
}

const startLoop = () => { if (snowRaf) return; snowLast = performance.now(); snowRaf = requestAnimationFrame(snowFrame); };
const stopLoop = () => { cancelAnimationFrame(snowRaf); snowRaf = 0; };

// jedna, nieruchoma klatka (prefers-reduced-motion)
const drawStatic = () => { stopLoop(); draw(0); };

function run() {
  if (!on || !canvas) return;
  if (reducedMotion.matches) drawStatic();
  else if (!document.hidden) startLoop();
}

/* ---------- canvas i rozmiar ---------- */
function ensureCanvas() {
  if (canvas) return;
  canvas = document.createElement('canvas');
  canvas.id = 'snowCanvas';
  canvas.setAttribute('aria-hidden', 'true');
  ctx = canvas.getContext('2d');
  document.body.insertBefore(canvas, document.body.firstChild);
  buildSprites();
}

function resize() {
  if (!canvas) return;
  const w = root.clientWidth || innerWidth, h = innerHeight;
  dpr = Math.min(devicePixelRatio || 1, 2);
  const cw = Math.round(w * dpr), ch = Math.round(h * dpr);
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw;
    canvas.height = ch;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  W = w; H = h;
  const want = targetCount();
  if (!flakes.length || Math.abs(want - flakes.length) > flakes.length * 0.25) buildFlakes();
  if (reducedMotion.matches && on) draw(0);
}

const onResize = () => {
  if (resizeRaf) return;
  resizeRaf = requestAnimationFrame(() => { resizeRaf = 0; resize(); });
};

/* ---------- API ---------- */
export const isSnowOn = () => on;

export function setSnow(next, persist = true) {
  next = !!next;
  if (persist) { try { localStorage.setItem(SNOW_KEY, next ? 'on' : 'off'); } catch (e) {} }
  if (next === on) return;
  on = next;
  clearTimeout(stopTimer);
  if (on) {
    ensureCanvas();
    resize();
    run();
    requestAnimationFrame(() => canvas.classList.add('on'));
  } else if (canvas) {
    canvas.classList.remove('on');
    stopTimer = setTimeout(() => { if (!on) { stopLoop(); ctx.clearRect(0, 0, W, H); } }, FADE_MS);
  }
}

export function initSnow() {
  let saved = 'on';
  try { if (localStorage.getItem(SNOW_KEY) === 'off') saved = 'off'; } catch (e) {}

  addEventListener('resize', onResize, { passive: true });
  document.addEventListener('visibilitychange', () => { document.hidden ? stopLoop() : run(); });
  reducedMotion.addEventListener?.('change', run);
  // zmiana ciemny/jasny → inny odcień płatków
  new MutationObserver(() => {
    if (!canvas) return;
    buildSprites();
    if (reducedMotion.matches && on) draw(0);
  }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });

  setSnow(saved === 'on', false);
}

/* =====================================================================
   ui/carousel.js – karuzela zdjęć/wideo w kartach modów i w oknie moda
   mediaHtml(list) zwraca HTML; initCarousels() podpina globalne zdarzenia
   (strzałki, kropki, przeciąganie myszą, klawisze ←/→) – działa też na treści dodanej później.
   ===================================================================== */

const slideHtml = (m) => m.type === 'video'
  ? `<video src="${esc(m.src)}" preload="metadata" autoplay loop muted playsinline></video>`
  : `<img loading="lazy" decoding="async" draggable="false" src="${esc(m.src)}" alt="${esc(m.alt || '')}">`;

export function mediaHtml(list) {
  const items = Array.isArray(list) ? list : (list ? [list] : []);
  if (!items.length) return `<div class="ph"><svg class="icon"><use href="#i-image"/></svg>${esc(t('common.noPreview'))}</div>`;
  const n = items.length;
  const slides = items.map(m => `<div class="car-slide">${slideHtml(m)}</div>`).join('');
  if (n === 1) return `<div class="car single"><div class="car-track">${slides}</div></div>`;
  const dots = items.map((_, i) => `<button type="button" class="car-dot${i ? '' : ' on'}" data-i="${i}" aria-label="${esc(t('common.photoNumber', { n: i + 1 }))}"></button>`).join('');
  return `<div class="car"><div class="car-track">${slides}</div>
    <button type="button" class="car-btn prev" aria-label="${esc(t('common.prevSlide'))}"><svg class="icon"><use href="#i-left"/></svg></button>
    <button type="button" class="car-btn next" aria-label="${esc(t('common.nextSlide'))}"><svg class="icon"><use href="#i-right"/></svg></button>
    <span class="car-count">1 / ${n}</span><div class="car-dots">${dots}</div></div>`;
}

const carIdx = (tr) => Math.round(tr.scrollLeft / (tr.clientWidth || 1));

function carGo(car, i) {
  const tr = car?.querySelector('.car-track');
  const n = tr?.children.length || 0;
  if (!tr || !n) return;
  tr.scrollTo({ left: ((i + n) % n) * tr.clientWidth, behavior: 'smooth' });
}

function carSync(tr) {
  const car = tr.parentElement;
  if (!car) return;
  const i = carIdx(tr);
  car.querySelectorAll('.car-dot').forEach((d, k) => d.classList.toggle('on', k === i));
  const c = car.querySelector('.car-count');
  if (c) c.textContent = `${i + 1} / ${tr.children.length}`;
}

export function initCarousels() {
  const pendingTracks = new Set();
  let scrollRaf = 0;
  document.addEventListener('scroll', (e) => {
    const el = e.target;
    if (!el.classList || !el.classList.contains('car-track')) return;
    pendingTracks.add(el);
    if (!scrollRaf) {
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = 0;
        pendingTracks.forEach(carSync);
        pendingTracks.clear();
      });
    }
  }, true);

  document.addEventListener('click', (e) => {
    const b = e.target.closest('.car-btn, .car-dot'); if (!b) return;
    const car = b.closest('.car'), tr = car?.querySelector('.car-track');
    if (!car || !tr) return;
    if (b.classList.contains('car-dot')) carGo(car, +b.dataset.i);
    else carGo(car, carIdx(tr) + (b.classList.contains('next') ? 1 : -1));
  });

  addEventListener('keydown', (e) => {
    if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || !e.target.closest) return;
    const car = e.target.closest('.car'); if (!car || car.classList.contains('single')) return;
    e.preventDefault();
    carGo(car, carIdx(car.querySelector('.car-track')) + (e.key === 'ArrowRight' ? 1 : -1));
  });

  // przeciąganie myszą (na dotyku działa natywny swipe)
  let drag = null, noClick = false;
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || !e.target.closest) return;
    const tr = e.target.closest('.car-track');
    if (!tr || tr.parentElement.classList.contains('single')) return;
    clearTimeout(tr._dragTimer);
    drag = { tr, x: e.clientX, s: tr.scrollLeft, moved: false };
  }, { passive: true });
  document.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 6) return;
    drag.moved = true; drag.tr.classList.add('drag');
    drag.tr.scrollLeft = drag.s - dx;
  }, { passive: true });
  const endDrag = (e) => {
    if (!drag) return;
    const { tr, moved, x, s } = drag; drag = null;
    if (!moved) return;
    noClick = true; setTimeout(() => { noClick = false; }, 60);
    const w = tr.clientWidth || 1, dx = e.clientX - x;
    let i = Math.round(s / w) + (Math.abs(dx) > w * 0.15 ? (dx < 0 ? 1 : -1) : 0);
    i = Math.max(0, Math.min(tr.children.length - 1, i));
    tr.scrollTo({ left: i * w, behavior: 'smooth' });
    tr._dragTimer = setTimeout(() => tr.classList.remove('drag'), 450);
  };
  document.addEventListener('pointerup', endDrag, { passive: true });
  document.addEventListener('pointercancel', endDrag, { passive: true });
  document.addEventListener('click', (e) => { if (noClick) { e.stopPropagation(); e.preventDefault(); } }, true);
}

/* =====================================================================
   ui/pager.js – przyciski paginacji (aktualności, mody)
   ===================================================================== */

export function pageButtons(pager, pagesCount, cur, go) {
  pager.innerHTML = '';
  if (pagesCount <= 1) return;
  const mk = (html, page, o = {}) => {
    const b = document.createElement('button');
    b.innerHTML = html; b.disabled = !!o.disabled;
    if (o.on) b.classList.add('on');
    if (o.label) b.setAttribute('aria-label', o.label);
    b.addEventListener('click', () => go(page));
    return b;
  };
  pager.append(mk('<svg class="icon"><use href="#i-left"/></svg>', cur - 1, { disabled: cur === 1, label: t('common.prevPage') }));
  for (let i = 1; i <= pagesCount; i++) pager.append(mk(String(i), i, { on: i === cur }));
  pager.append(mk('<svg class="icon"><use href="#i-right"/></svg>', cur + 1, { disabled: cur === pagesCount, label: t('common.nextPage') }));
}

/* =====================================================================
   ui/gallery.js – zakładka „Galeria": mozaika (duże zdjęcie + siatka)
   losowa kolejność, roving tabindex + nawigacja strzałkami po siatce,
   lightbox, placeholder dla brakujących plików, subtelne pojawianie się kart
   ---------------------------------------------------------------------
   Układ robi CSS (css/gallery.css). JS dba tylko o:
   – losowanie kolejności (Fisher–Yates),
   – dopasowanie ostatniego rzędu, żeby nie zostawały „dziury",
   – dostępność (jeden Tab = cała galeria, strzałki przesuwają fokus),
   – lightbox i obsługę brakujących zdjęć.
   ===================================================================== */

let opener = null;           // karta, z której otwarto lightbox (wspólna dla wszystkich galerii)
let lbWatching = false;

// po zamknięciu lightboxa fokus wraca na kartę, z której go otwarto (jeden obserwator na stronę)
function watchLightbox() {
  if (lbWatching) return;
  const lbEl = $('#lightbox');
  if (!lbEl || !('MutationObserver' in window)) return;
  lbWatching = true;
  new MutationObserver(() => {
    if (opener && !isLightboxOpen()) {
      const c = opener;
      opener = null;
      if (c.isConnected) c.focus({ preventScroll: true });
    }
  }).observe(lbEl, { attributes: true, attributeFilter: ['class'] });
}

// zakładka „Galeria": losowa kolejność
export function initGallery() {
  const hg = $('#hgal');
  if (hg) initGalleryGrid(hg, { shuffle: true });
}

// dowolna mozaika .hgal (używana też w zakładce Rozwój – tam bez losowania, kolejność z JSON-a)
export function initGalleryGrid(hg, { shuffle = true } = {}) {
  if (!hg) return;
  const grid = $('.hgal-grid', hg);
  if (!grid) return;

  let cards = $$('.hgal-card', grid);
  if (!cards.length) return;
  const n = cards.length;

  /* ---------- losowa kolejność (Fisher–Yates), jedno wstawienie do DOM ---------- */
  if (shuffle) {
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    const frag = document.createDocumentFragment();
    cards.forEach(c => frag.appendChild(c));
    grid.appendChild(frag);
  }

  /* ---------- roving tabindex: jeden Tab wchodzi w galerię, drugi z niej wychodzi ---------- */
  let current = cards[0];
  const setCurrent = (card) => {
    current = card;
    for (const c of cards) c.tabIndex = c === card ? 0 : -1;
  };
  setCurrent(current);
  grid.addEventListener('focusin', (e) => {
    const card = e.target.closest('.hgal-card');
    if (card && card !== current) setCurrent(card);
  });

  /* ---------- układ: wyróżnione zdjęcie + wyrównanie ostatniego rzędu ----------
     CSS ustawia --cols (4 / 3 / 2 / 1 kolumny) na siatce 12-kolumnowej.
     Pierwsza karta jest „featured" (2×2). Jeśli ostatni rząd jest niepełny,
     jego karty rozciągamy tak, aby wypełniły całą szerokość (12 / liczba kart). */
  let lastCols = 0;

  // ile kart ląduje w ostatnim, niepełnym rzędzie
  const tail = (cols, featured) => {
    const used = featured ? 1 + 2 * (cols - 2) : 0;   // featured + dwa rzędy obok niego
    const rest = n - used;
    return rest > 0 ? rest % cols : 0;
  };

  const layout = () => {
    const cols = parseInt(getComputedStyle(grid).getPropertyValue('--cols'), 10) || 1;
    if (cols === lastCols) return;                      // układ się nie zmienił – nic nie rób
    lastCols = cols;

    for (const c of cards) { c.style.removeProperty('--span'); c.style.removeProperty('--rspan'); }

    let featured = cols > 1 && n >= 5;
    let r = tail(cols, featured);
    // pojedyncza karta w ostatnim rzędzie wygląda jak baner – wolimy wtedy zrezygnować z featured
    if (featured && r === 1 && cols > 2 && tail(cols, false) !== 1) {
      featured = false;
      r = tail(cols, false);
    }
    grid.classList.toggle('no-feature', !featured);

    if (r > 0) {
      const span = String(12 / r);                      // r ∈ {1,2,3} → 12, 6, 4
      for (let k = 0; k < r; k++) {
        const card = cards[n - 1 - k];
        card.style.setProperty('--span', span);
        if (r === 1) card.style.setProperty('--rspan', '2');   // samotna karta: pełna szerokość, ale 2 rzędy wysokości
      }
    }
  };

  layout();
  if ('ResizeObserver' in window) new ResizeObserver(layout).observe(grid);   // też przy wejściu na zakładkę
  else addEventListener('resize', layout);

  /* ---------- brakujący plik: usuń <img> (pokaże się .ph) i zepchnij kartę na koniec ----------
     Dzięki temu duże zdjęcie zawsze jest prawdziwym zdjęciem, a nie placeholderem. */
  const demote = (card) => {
    card.setAttribute('aria-disabled', 'true');
    cards = cards.filter(c => c !== card);
    cards.push(card);
    grid.appendChild(card);
    if (current === card) setCurrent(cards[0]);
    lastCols = 0;
    layout();
  };
  grid.addEventListener('error', (e) => {
    const img = e.target;
    if (!img || img.tagName !== 'IMG') return;
    const card = img.closest('.hgal-card');
    img.remove();
    if (card && card.getAttribute('aria-disabled') !== 'true') demote(card);
  }, true);

  // obrazki, które zdążyły się zepsuć, zanim podpięliśmy nasłuch
  for (const card of [...cards]) {
    const img = card.querySelector('.media img');
    if (img && img.complete && img.naturalWidth === 0 && img.getAttribute('src')) {
      img.remove();
      demote(card);
    }
  }

  /* ---------- lightbox: klik / Enter / Spacja ---------- */
  const openCard = (card) => {
    const img = card.querySelector('.media img');
    if (!img) return;                                   // brak pliku – nie ma co powiększać
    opener = card;
    openLightbox(img, card.querySelector('h3')?.textContent.trim());
  };
  grid.addEventListener('click', (e) => {
    const card = e.target.closest('.hgal-card');
    if (card) openCard(card);
  });

  watchLightbox();

  /* ---------- klawiatura: strzałki poruszają się po siatce zgodnie z jej wyglądem ---------- */
  const neighbor = (from, key) => {
    const ax = from.offsetLeft, ay = from.offsetTop, aw = from.offsetWidth, ah = from.offsetHeight;
    const acx = ax + aw / 2, acy = ay + ah / 2;
    let best = null, bestScore = Infinity;
    for (const c of cards) {
      if (c === from) continue;
      const bx = c.offsetLeft, by = c.offsetTop, bw = c.offsetWidth, bh = c.offsetHeight;
      let main, cross;
      if (key === 'ArrowRight')      { main = bx - (ax + aw); cross = Math.abs(by + bh / 2 - acy); }
      else if (key === 'ArrowLeft')  { main = ax - (bx + bw); cross = Math.abs(by + bh / 2 - acy); }
      else if (key === 'ArrowDown')  { main = by - (ay + ah); cross = Math.abs(bx + bw / 2 - acx); }
      else                           { main = ay - (by + bh); cross = Math.abs(bx + bw / 2 - acx); }
      if (main < -2) continue;                          // karta nie leży w tym kierunku
      const score = main + cross * 2;
      if (score < bestScore) { bestScore = score; best = c; }
    }
    return best;
  };

  grid.addEventListener('keydown', (e) => {
    const card = e.target.closest('.hgal-card');
    if (!card || e.target !== card) return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;

    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openCard(card);
      return;
    }

    let target = null;
    if (e.key === 'Home') target = cards[0];
    else if (e.key === 'End') target = cards[n - 1];
    else if (e.key.startsWith('Arrow')) {
      target = neighbor(card, e.key);
      if (!target) {                                    // koniec rzędu: przejdź do poprzedniej / następnej karty
        const i = cards.indexOf(card);
        if (e.key === 'ArrowRight') target = cards[i + 1] || null;
        else if (e.key === 'ArrowLeft') target = cards[i - 1] || null;
      }
    }
    if (target) { e.preventDefault(); target.focus(); }  // brak celu (góra/dół na krańcu) – strona przewija się normalnie
  });

  /* ---------- subtelne pojawianie się kart (tylko gdy ruch jest dozwolony) ---------- */
  if ('IntersectionObserver' in window && !reducedMotion.matches) {
    grid.classList.add('is-reveal');
    const io = new IntersectionObserver((entries) => {
      let k = 0;
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        en.target.style.setProperty('--d', Math.min(k++, 6) * 70 + 'ms');   // lekkie opóźnienie kaskadowe
        en.target.classList.add('in');
        io.unobserve(en.target);
      }
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.08 });
    cards.forEach(c => io.observe(c));
  }
}

/* =====================================================================
   ui/header.js – motyw (ciemny/jasny + skórka świąteczna), śnieg,
   menu „więcej" (język/motyw/śnieg) i hamburger na mobile
   ---------------------------------------------------------------------
   Dwie niezależne osie:
     data-theme = dark | light          (dotychczasowy system, klucz pl-theme)
     data-skin  = winter | normal       (motyw świąteczny / normalny, klucz pl-skin)
   Śnieg (ui/snow.js) jest osobną funkcją – klucz pl-snow.
   Domyślnie (pierwsza wizyta): winter + śnieg włączony.
   ===================================================================== */

const SKIN_KEY = 'pl-skin';
const SKINS = ['winter', 'normal'];

// teksty nowych kontrolek (PL/EN) – niezależne od json/*.json
const TXT = {
  toLight:   { pl: 'Tryb jasny',       en: 'Light mode' },
  toDark:    { pl: 'Tryb ciemny',      en: 'Dark mode' },
  skinLabel: { pl: 'Motyw',            en: 'Theme' },
  winter:    { pl: 'Świąteczny',       en: 'Festive' },
  normal:    { pl: 'Normalny',         en: 'Normal' },
  snow:      { pl: 'Padający śnieg',   en: 'Falling snow' },
  on:        { pl: 'Wł.',              en: 'On' },
  off:       { pl: 'Wył.',             en: 'Off' }
};
Object.assign(TXT, {
  about:       { pl: 'O nas',        en: 'About us' },
  guides:      { pl: 'Poradniki',    en: 'Guides' },
  news:        { pl: 'Co nowego',    en: "What's new" },
  newsEyebrow: { pl: 'Aktualizacje', en: 'Updates' },
  newsLead:    { pl: 'Zmiany i ogłoszenia od twórców projektu.', en: 'Changes and announcements from the team.' }
});
const tx = (k) => TXT[k][currentLang === 'en' ? 'en' : 'pl'];

// kolor paska przeglądarki (mobile): normalny = jak dotąd (#000), świąteczny = granat / lodowy
const META_COLOR = { winter: { dark: '#070d1a', light: '#eef3fa' }, normal: { dark: '#000000', light: '#000000' } };

/* ---------- Animacja przełączania motywów ----------
   Na czas zmiany <html> dostaje klasę .theme-anim (css/christmas.css) – wszystkie kolory
   przechodzą płynnie ~0,55 s. Bez animacji przy prefers-reduced-motion. */
let animTimer = 0;
function animateChange(apply) {
  if (reducedMotion.matches) { apply(); return; }
  clearTimeout(animTimer);
  root.classList.add('theme-anim');
  void root.offsetWidth;                  // najpierw zastosuj style przejścia, dopiero potem zmień wartości
  apply();
  animTimer = setTimeout(() => root.classList.remove('theme-anim'), 700);
}

const currentSkin = () => (root.dataset.skin === 'normal' ? 'normal' : 'winter');

function applyMeta() {
  const m = $('meta[name="theme-color"]');
  if (m) m.setAttribute('content', META_COLOR[currentSkin()][root.dataset.theme === 'light' ? 'light' : 'dark']);
}

/* ---------- Synchronizacja etykiet i stanów kontrolek (desktop + mobile) ---------- */
function syncUi() {
  const snow = isSnowOn(), skin = currentSkin();
  $$('[data-theme-label]').forEach(el => { el.textContent = tx(root.dataset.theme === 'dark' ? 'toLight' : 'toDark'); });
  $$('[data-lbl]').forEach(el => { el.textContent = tx(el.dataset.lbl); });
  $$('[data-alabel]').forEach(el => el.setAttribute('aria-label', tx(el.dataset.alabel)));
  $$('[data-skin-set]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.skinSet === skin)));
  $$('[data-act="snow"]').forEach(b => b.setAttribute('aria-checked', String(snow)));
  $$('.sw-state').forEach(el => { el.textContent = tx(snow ? 'on' : 'off'); });
}

export function initHeader() {
  /* ---------- Motyw (ciemny / jasny) ---------- */
  try { const saved = localStorage.getItem('pl-theme'); if (saved === 'dark' || saved === 'light') root.dataset.theme = saved; } catch (e) {}

  /* ---------- Skórka (świąteczna / normalna) – domyślnie świąteczna ---------- */
  let skin = 'winter';
  try { const s = localStorage.getItem(SKIN_KEY); if (SKINS.includes(s)) skin = s; } catch (e) {}
  root.dataset.skin = skin;
  applyMeta();

  const toggleTheme = () => {
    animateChange(() => { root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark'; applyMeta(); });
    try { localStorage.setItem('pl-theme', root.dataset.theme); } catch (e) {}
    syncUi();
  };
  $$('#themeBtn, [data-act="theme"]').forEach(b => b.addEventListener('click', toggleTheme));

  const setSkin = (next) => {
    if (!SKINS.includes(next) || next === currentSkin()) return;
    animateChange(() => { root.dataset.skin = next; applyMeta(); });
    try { localStorage.setItem(SKIN_KEY, next); } catch (e) {}
    syncUi();
  };
  $$('[data-skin-set]').forEach(b => b.addEventListener('click', () => setSkin(b.dataset.skinSet)));

  /* ---------- Śnieg (niezależny od skórki) ---------- */
  $$('[data-act="snow"]').forEach(b => b.addEventListener('click', () => { setSnow(!isSnowOn()); syncUi(); }));

  syncUi();
  onLangChange(syncUi);

  /* ---------- Jedno menu: język + motyw + śnieg ---------- */
  const moreBtn = $('#moreBtn'), morePanel = $('#morePanel');
  const setMore = (open) => {
    morePanel.classList.toggle('open', open);
    moreBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  };
  moreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setMore(!morePanel.classList.contains('open'));
  });
  // przełączniki z data-keep (śnieg) zostawiają menu otwarte, żeby było widać efekt
  morePanel.addEventListener('click', (e) => { if (e.target.closest('.more-item:not([data-keep])')) setMore(false); });

  /* ---------- Menu mobilne (hamburger) ---------- */
  const nav = $('#nav'), menuBtn = $('#menuBtn');
  const menuIcon = (open) => menuBtn.querySelector('use').setAttribute('href', open ? '#i-x' : '#i-menu');
  menuBtn.addEventListener('click', () => {
    nav.classList.toggle('open');
    menuIcon(nav.classList.contains('open'));
  });

  /* ---------- Rozwijane menu: Download, Info ---------- */
  const dds = $$('.dd');
  const setDd = (dd, open) => {
    dd.classList.toggle('open', open);
    $('.dd-btn', dd).setAttribute('aria-expanded', String(open));
  };
  const closeDds = (except) => dds.forEach(d => { if (d !== except) setDd(d, false); });
  dds.forEach(dd => $('.dd-btn', dd).addEventListener('click', () => {
    closeDds(dd);
    setDd(dd, !dd.classList.contains('open'));
  }));

  document.addEventListener('click', (e) => {
    if (!e.target.closest('#moreMenu')) setMore(false);
    const inside = e.target.closest('.dd');
    closeDds(e.target.closest('.dd-panel a') ? null : inside);
  });
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || isLightboxOpen()) return;
    if (morePanel.classList.contains('open')) setMore(false);
    const open = $('.dd.open');
    if (open) { closeDds(); $('.dd-btn', open).focus(); }
  });

  // po każdej zmianie strony zamknij wszystkie menu
  onRoute(() => {
    closeDds();
    nav.classList.remove('open');
    menuIcon(false);
    setMore(false);
  });
}

export const { onRoute, route, initRouter } = (() => {
  /* =====================================================================
     core/router.js – strony po #hash
     Inne moduły podpinają się przez onRoute(fn) – fn(pageElement) leci przy każdej zmianie strony.
     ===================================================================== */

  const pages = $$('.page');
  const pageById = new Map(pages.map(p => [p.id.slice(5), p]));
  const defaultPage = pageById.get('glowna') || pages[0];
  const navLinks = $$('.nav a');
  const dds = $$('.dd');
  const hooks = [];

  const onRoute = (fn) => { hooks.push(fn); };

  function route() {
    const id = (location.hash || '#glowna').slice(1);
    const target = pageById.get(id) || defaultPage;
    const activeHref = '#' + target.id.slice(5);
    for (let i = 0; i < pages.length; i++) pages[i].classList.toggle('show', pages[i] === target);
    for (let i = 0; i < navLinks.length; i++) navLinks[i].classList.toggle('active', navLinks[i].getAttribute('href') === activeHref);
    for (let i = 0; i < dds.length; i++) dds[i].classList.toggle('current', !!dds[i].querySelector('a.active'));
    for (let i = 0; i < hooks.length; i++) hooks[i](target);
    jumpTo(0);   // zmiana zakładki = od razu na górę (bez animacji)
  }

  function initRouter() {
    addEventListener('hashchange', route);
    route();
  }

  return { onRoute, route, initRouter };
})();