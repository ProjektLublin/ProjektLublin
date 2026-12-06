/* =====================================================================
   ui/snow.js – padający śnieg (Canvas), niezależny od wyboru motywu
   – 3 warstwy głębi (daleka / środkowa / bliska), różne rozmiary, prędkości,
     przezroczystość, lekkie kołysanie i powiewy wiatru,
   – płatki to gotowe, miękkie sprite'y (drawImage) – bardzo tanie w rysowaniu,
   – pauza przy ukrytej karcie, liczba płatków zależna od ekranu (mniej na telefonach),
   – prefers-reduced-motion: tylko statyczny, delikatny obraz (bez ruchu),
   – canvas leży POD treścią (z-index 0) i ma pointer-events:none.
   API: initSnow(), setSnow(on, persist = true), isSnowOn()
   Ustawienie zapamiętane w localStorage: pl-snow = "on" | "off" (domyślnie włączony)
   ===================================================================== */
import { root, reducedMotion } from '../core/dom.js';

const KEY = 'pl-snow';
const FADE_MS = 900;                 // musi odpowiadać transition w css/christmas.css

// share = udział w liczbie płatków, r = promień, vy = prędkość opadania (px/s),
// a = przezroczystość, sway = amplituda kołysania (px), wind = wpływ wiatru
const LAYERS = [
  { share: 0.50, r: [0.8, 1.4], vy: [16, 28], a: [0.45, 0.70], sway: [4, 10],  wind: 0.5 },
  { share: 0.33, r: [1.4, 2.3], vy: [28, 48], a: [0.60, 0.85], sway: [8, 18],  wind: 0.8 },
  { share: 0.17, r: [2.4, 3.8], vy: [48, 80], a: [0.75, 0.95], sway: [14, 28], wind: 1.2 }
];
// lodowa biel z lekkim chłodnym odcieniem (jak szron na stronie openOMSI); na jasnym tle ciemniejszy błękit
const TONE = { dark: '226,238,245', light: '96,140,196' };

let canvas = null, ctx = null, sprites = [];
let on = false, raf = 0, last = 0, stopTimer = 0, resizeRaf = 0;
let W = 0, H = 0, flakes = [];

const rand = (a, b) => a + Math.random() * (b - a);
const range = (r) => rand(r[0], r[1]);

/* ---------- sprite'y ---------- */
// ostry krążek: pełne krycie do krawędzi, tylko ~1 px wygładzenia (bez rozmycia)
function makeSprite(rgb) {
  const s = 64, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0, `rgba(${rgb},1)`);
  grad.addColorStop(0.86, `rgba(${rgb},1)`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  return c;
}

function buildSprites() {
  const rgb = root.dataset.theme === 'light' ? TONE.light : TONE.dark;
  sprites = LAYERS.map(() => makeSprite(rgb));
}

/* ---------- płatki ---------- */
function targetCount() {
  const coarse = W < 700 || matchMedia('(pointer: coarse)').matches;
  const n = Math.round((W * H) / (coarse ? 16000 : 11000));
  return Math.max(34, Math.min(coarse ? 68 : 130, n));
}

function makeFlake(l, anywhere) {
  const L = LAYERS[l];
  return {
    l, x: rand(0, W), y: anywhere ? rand(0, H) : -rand(5, 40),
    r: range(L.r), vy: range(L.vy), a: range(L.a),
    amp: range(L.sway), f: rand(0.4, 1.1), p: rand(0, Math.PI * 2)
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
  ctx.clearRect(0, 0, W, H);
  for (const f of flakes) {
    const sx = f.x + Math.sin(t * f.f + f.p) * f.amp;
    const edge = Math.min(1, (f.y + 12) / 60, (H + 12 - f.y) / 50);   // miękkie wejście i zanik
    if (edge <= 0) continue;
    ctx.globalAlpha = f.a * edge;
    const d = f.r * 2;
    ctx.drawImage(sprites[f.l], sx - d / 2, f.y - d / 2, d, d);
  }
  ctx.globalAlpha = 1;
}

function step(dt, t) {
  const gust = Math.sin(t * 0.23) * 10 + Math.sin(t * 0.61 + 1.3) * 5 + 2;   // px/s, powolne powiewy
  for (const f of flakes) {
    f.y += f.vy * dt;
    f.x += gust * LAYERS[f.l].wind * dt;
    if (f.y > H + 12) { f.y = -rand(5, 30); f.x = rand(0, W); }
    if (f.x < -30) f.x += W + 60; else if (f.x > W + 30) f.x -= W + 60;
  }
  draw(t);
}

function frame(now) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000) || 0.016;
  last = now;
  step(dt, now / 1000);
}

const startLoop = () => { if (raf) return; last = performance.now(); raf = requestAnimationFrame(frame); };
const stopLoop = () => { cancelAnimationFrame(raf); raf = 0; };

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
  const dpr = Math.min(devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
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
  if (persist) { try { localStorage.setItem(KEY, next ? 'on' : 'off'); } catch (e) {} }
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
  try { if (localStorage.getItem(KEY) === 'off') saved = 'off'; } catch (e) {}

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
