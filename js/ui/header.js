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
import { $, $$, root, reducedMotion } from '../core/dom.js';
import { onRoute } from '../core/router.js';
import { currentLang, onLangChange } from '../core/i18n.js';
import { isSnowOn, setSnow } from './snow.js';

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
  document.addEventListener('click', (e) => { if (!e.target.closest('#moreMenu')) setMore(false); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') setMore(false); });

  /* ---------- Menu mobilne (hamburger) ---------- */
  const nav = $('#nav'), menuBtn = $('#menuBtn');
  const menuIcon = (open) => menuBtn.querySelector('use').setAttribute('href', open ? '#i-x' : '#i-menu');
  menuBtn.addEventListener('click', () => {
    nav.classList.toggle('open');
    menuIcon(nav.classList.contains('open'));
  });

  // po każdej zmianie strony zamknij oba menu
  onRoute(() => {
    nav.classList.remove('open');
    menuIcon(false);
    setMore(false);
  });
}
