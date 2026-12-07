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
import { root, reducedMotion } from '../core/dom.js';

const KEY = 'pl-snow';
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
let on = false, raf = 0, last = 0, stopTimer = 0, resizeRaf = 0;
let W = 0, H = 0, flakes = [];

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
  const s = 128, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  g.translate(s / 2, s / 2);
  g.strokeStyle = `rgb(${rgb})`;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.lineWidth = lw;
  const R = s / 2 - lw * 1.3 - 2;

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
  const coarse = W < 700 || matchMedia('(pointer: coarse)').matches;
  const n = Math.round((W * H) / (coarse ? 20000 : 14000));
  return Math.max(28, Math.min(coarse ? 55 : 100, n));
}

function makeFlake(l, anywhere) {
  const L = LAYERS[l];
  return {
    l, v: Math.floor(Math.random() * VARIANTS),
    x: rand(0, W), y: anywhere ? rand(0, H) : -rand(5, 40),
    r: range(L.r), vy: range(L.vy), a: range(L.a),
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
  ctx.clearRect(0, 0, W, H);
  for (const f of flakes) {
    const sx = f.x + Math.sin(t * f.f + f.p) * f.amp;
    const edge = Math.min(1, (f.y + 12) / 60, (H + 12 - f.y) / 50);   // miękkie wejście i zanik
    if (edge <= 0) continue;
    ctx.globalAlpha = f.a * edge;
    const d = f.r * 2;
    ctx.save();
    ctx.translate(sx, f.y);
    ctx.rotate(f.rot);
    ctx.drawImage(sprites[f.l][f.v], -d / 2, -d / 2, d, d);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

function step(dt, t) {
  const gust = Math.sin(t * 0.23) * 10 + Math.sin(t * 0.61 + 1.3) * 5 + 2;   // px/s, powolne powiewy
  for (const f of flakes) {
    f.y += f.vy * dt;
    f.x += gust * LAYERS[f.l].wind * dt;
    f.rot += f.spin * dt;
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
