/* =====================================================================
   core/core.js – narzędzia DOM, sanityzacja, daty i tłumaczenia
   ===================================================================== */

/* =====================================================================
   core/dom.js – małe narzędzia bez zależności: selektory, escapowanie,
   sanityzacja danych z JSON-ów, daty.
   ===================================================================== */
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const root = document.documentElement;

// jedno zapytanie na stałe (MediaQueryList jest „żywy" – zawsze czytaj .matches)
export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/* ---------- Tekst / HTML ---------- */
const ESC_RE = /[&<>"']/;
const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const BOLD_RE = /\*\*(.+?)\*\*/g;
const STRIKE_RE = /~~(.+?)~~/g;
const CTRL_RE = /[\u0000-\u0009\u000b-\u001f\u007f]/g;
const SAFE_MEDIA_RE = /^[\w\-./ ()]+\.(png|jpe?g|webp|avif|gif|mp4|webm)$/i;
const ISO_DATE_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})/;
const PL_DATE_RE = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/;
const POST_TIME_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/;
const FILL_RE = /\{(\w+)\}/g;

export const esc = (s) => {
  const v = String(s ?? '');
  return ESC_RE.test(v) ? v.replace(/[&<>"']/g, (ch) => ESC_MAP[ch]) : v;
};

// **pogrubienie** i ~~przekreślenie~~ w opisach z JSON-ów (reszta jest escapowana)
export const fmt = (s) => {
  const v = esc(s);
  return (v.includes('**') || v.includes('~~'))
    ? v.replace(BOLD_RE, '<strong>$1</strong>').replace(STRIKE_RE, '<s>$1</s>')
    : v;
};

/* ---------- Sanityzacja wartości z JSON-ów ---------- */
export const str = (v, max) => (typeof v === 'string' ? v : '').replace(CTRL_RE, ' ').trim().slice(0, max);

export const num = (v, d = 0) => (v !== '' && v !== null && isFinite(+v) ? +v : d);
export const pct = (v) => Math.max(0, Math.min(100, num(v)));

export const safeUrl = (u) => {
  try { const x = new URL(String(u), location.href); return x.protocol === 'https:' ? x.href : ''; }
  catch (e) { return ''; }
};

export const safeMedia = (u) => {
  u = String(u || '').trim();
  if (u.length > 200 || u.includes('..') || u.includes(':') || u.startsWith('/') || u.startsWith('\\')) return '';
  return SAFE_MEDIA_RE.test(u) ? u : '';
};

/* ---------- Daty ---------- */
export const toTime = (s) => {
  if (!s) return 0;
  s = String(s).trim();
  let m = s.match(ISO_DATE_RE);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
  m = s.match(PL_DATE_RE);
  if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1]);
  return 0;
};

const pad2 = (n) => (n < 10 ? '0' + n : String(n));

export const fmtDate = (s) => {
  const t = toTime(s);
  if (!t) return '—';
  const d = new Date(t);
  return `${pad2(d.getUTCDate())}.${pad2(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`;
};

// data wpisu z opcjonalną godziną (YYYY-MM-DD HH:MM)
export const postTime = (s) => {
  if (!s) return 0;
  const m = String(s).match(POST_TIME_RE);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)) : toTime(s);
};

/* =====================================================================
   core/i18n.js – tłumaczenia (json/pl.json, json/en.json)
   Statyczny HTML: data-i18n="sekcja.klucz"  |  data-i18n-attr="atrybut:sekcja.klucz;atrybut2:klucz2"
   Dynamiczny JS:  t('sekcja.klucz', { param })  |  tn('klucz.liczbaMnoga', n)
   Dane z JSON-ów (posts/mods/progress): pole *_en, a gdy go brak – polski oryginał (pick)
   Moduły odświeżają swoje treści po zmianie języka przez onLangChange(fn).
   ===================================================================== */

export const LANGS = ['pl', 'en'];
export const DEFAULT_LANG = 'pl';
const LANG_KEY = 'pl-lang';
const FLAGS = { pl: '#i-flag-pl', en: '#i-flag-gb' };   // przycisk pokazuje flagę języka, NA KTÓRY przełączy
const bundles = {};      // lang -> wczytany JSON
const loading = {};      // lang -> Promise (jedno żądanie na język)
const pluralRules = {};
const resolveCache = {};
const listeners = [];
let langSeq = 0;         // ignoruje spóźnione odpowiedzi przy szybkim klikaniu

export let currentLang = DEFAULT_LANG;   // „żywy" import – zawsze aktualny język

export const onLangChange = (fn) => { listeners.push(fn); };

function clearResolveCache() {
  for (const k in resolveCache) delete resolveCache[k];
}

function loadLanguage(lang) {
  if (!loading[lang]) {
    loading[lang] = fetch(`json/${lang}.json`, { cache: 'no-cache', credentials: 'omit' })
      .then(res => { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
      .then(data => { bundles[lang] = data; clearResolveCache(); return data; })
      .catch(err => { console.error(`json/${lang}.json:`, err); delete loading[lang]; return null; });
  }
  return loading[lang];
}

function lookup(bundle, key) {
  if (!bundle) return undefined;
  let cur = bundle, start = 0;
  while (start < key.length) {
    const dot = key.indexOf('.', start);
    const part = dot === -1 ? key.slice(start) : key.slice(start, dot);
    cur = cur && typeof cur === 'object' ? cur[part] : undefined;
    if (cur === undefined || dot === -1) return cur;
    start = dot + 1;
  }
  return cur;
}

// bieżący język -> PL -> (w t/tn) sam klucz
function resolve(key) {
  const ck = `${currentLang}:${key}`;
  if (ck in resolveCache) return resolveCache[ck];
  const val = lookup(bundles[currentLang], key) ?? lookup(bundles[DEFAULT_LANG], key);
  resolveCache[ck] = val;
  return val;
}

const fill = (s, params) => (params && s.includes('{'))
  ? s.replace(FILL_RE, (m, k) => (params[k] != null ? params[k] : m))
  : s;

export function t(key, params) {
  const v = resolve(key);
  return typeof v === 'string' ? fill(v, params) : key;
}

// liczba mnoga według reguł języka (PL: one/few/many/other, EN: one/other); {n} = liczba
export function tn(key, n, params) {
  const forms = resolve(key);
  if (!forms || typeof forms !== 'object') return key;
  const pr = pluralRules[currentLang] || (pluralRules[currentLang] = new Intl.PluralRules(currentLang));
  const form = forms[pr.select(n)] ?? forms.other;
  return typeof form === 'string' ? fill(form, { n, ...params }) : key;
}

// pole z danych w bieżącym języku (title_en, text_en…) albo polski oryginał
export const pick = (obj, field) => (currentLang !== DEFAULT_LANG && obj[`${field}_${currentLang}`]) || obj[field];

export function applyTranslations(scope = document) {
  scope.querySelectorAll('[data-i18n]').forEach(el => {
    const next = t(el.dataset.i18n, el.dataset);
    if (el.textContent !== next) el.textContent = next;
  });
  scope.querySelectorAll('[data-i18n-attr]').forEach(el => {
    const pairs = el.dataset.i18nAttr.split(';');
    for (let k = 0; k < pairs.length; k++) {
      const pair = pairs[k];
      const i = pair.indexOf(':');
      if (i <= 0) continue;
      const attr = pair.slice(0, i).trim();
      const next = t(pair.slice(i + 1).trim(), el.dataset);
      if (el.getAttribute(attr) !== next) el.setAttribute(attr, next);
    }
  });
}

export async function setLang(lang) {
  if (!LANGS.includes(lang)) lang = DEFAULT_LANG;
  const seq = ++langSeq;
  const [bundle] = await Promise.all([loadLanguage(lang), loadLanguage(DEFAULT_LANG)]);
  if (seq !== langSeq || !bundle) return;   // nowsze kliknięcie wygrało / brak pliku -> zostaje poprzedni język

  currentLang = lang;
  root.lang = lang;
  document.title = t('meta.title');
  $('meta[name="description"]')?.setAttribute('content', t('meta.description'));

  const next = LANGS[(LANGS.indexOf(lang) + 1) % LANGS.length];
  $$('.lang-label').forEach(el => { el.textContent = next.toUpperCase(); });
  $$('.lang-flag use').forEach(u => u.setAttribute('href', FLAGS[next]));

  applyTranslations();
  listeners.forEach(fn => fn(lang));
  try { localStorage.setItem(LANG_KEY, lang); } catch (e) {}
}

// desktop (#langBtn w menu „more") ORAZ mobile ([data-act="lang"] w .nav-extra hamburgera)
const toggleLang = () => setLang(LANGS[(LANGS.indexOf(currentLang) + 1) % LANGS.length]);

export async function initI18n() {
  $$('#langBtn, [data-act="lang"]').forEach(b => b.addEventListener('click', toggleLang));
  let saved = DEFAULT_LANG;
  try { const v = localStorage.getItem(LANG_KEY); if (LANGS.includes(v)) saved = v; } catch (e) {}
  await setLang(saved);
}
