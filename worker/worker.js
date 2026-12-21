/* Licznik pobrań Projekt Lublin – Cloudflare Worker + KV
   GET  /get/<mod>            -> { value }
   POST /hit  {mod, fp}       -> { value }   (liczy raz na odcisk + mod)
   Ochrona: odcisk (fp) raz na mod, limit nowych zliczeń na IP/godzinę,
   tylko mody z json/mods.json, tylko żądania ze strony. */

const ORIGIN = 'https://projektlublin.github.io';
const MODS_URL = ORIGIN + '/ProjektLublin/json/mods.json';
const OLD_API = 'https://abacus.jasoncameron.dev';   // jednorazowe przejęcie starych liczników
const OLD_NS = 'projektlublin-omsi2';
const IP_LIMIT = 15;                                  // maks. nowych zliczeń z jednego IP na godzinę
const MODS_CACHE_MS = 300_000;

const encoder = new TextEncoder();
const DIACRITICS_RE = /[\u0300-\u036f]/g;
const NON_KEY_RE = /[^a-z0-9_-]+/g;
const TRIM_DASH_RE = /^-+|-+$/g;
const GET_PATH_RE = /^\/get\/([a-z0-9_-]{1,64})$/;
const FP_RE = /^[a-f0-9]{64}$/;

let cachedMods = null;
let cachedModsAt = 0;
let modsInFlight = null;

const keyOf = (id) => String(id).toLowerCase().trim()
  .normalize('NFD').replace(DIACRITICS_RE, '')
  .replace(NON_KEY_RE, '-').replace(TRIM_DASH_RE, '').slice(0, 64) || 'mod';

const cors = {
  'Access-Control-Allow-Origin': ORIGIN,
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
  'Vary': 'Origin'
};
const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
});

async function sha256(text) {
  const buf = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
  let hex = '';
  for (let i = 0; i < buf.length; i++) hex += buf[i].toString(16).padStart(2, '0');
  return hex;
}

async function validMods() {
  const now = Date.now();
  if (cachedMods && now - cachedModsAt < MODS_CACHE_MS) return cachedMods;
  if (!modsInFlight) {
    modsInFlight = fetch(MODS_URL, { cf: { cacheTtl: 300, cacheEverything: true } })
      .then(res => {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(data => {
        const set = new Set((data.mods || []).map(m => keyOf(m.id)));
        cachedMods = set;
        cachedModsAt = Date.now();
        return set;
      })
      .finally(() => { modsInFlight = null; });
  }
  return modsInFlight;
}

async function readCount(env, mod) {
  const key = 'count:' + mod;
  const v = await env.COUNTS.get(key);
  if (v !== null) return parseInt(v, 10) || 0;
  let seed = 0;                                       // pierwszy raz: przepisz wartość ze starego Abacusa
  try {
    const r = await fetch(`${OLD_API}/get/${OLD_NS}/${mod}`);
    if (r.ok) seed = Math.max(0, parseInt((await r.json()).value, 10) || 0);
  } catch (e) {}
  await env.COUNTS.put(key, String(seed));
  return seed;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const get = url.pathname.match(GET_PATH_RE);
    if (request.method === 'GET' && get) {
      if (!(await validMods()).has(get[1])) return json({ error: 'unknown mod' }, 404);
      return json({ value: await readCount(env, get[1]) });
    }

    if (request.method === 'POST' && url.pathname === '/hit') {
      if (request.headers.get('Origin') !== ORIGIN) return json({ error: 'forbidden' }, 403);
      const raw = await request.text();
      if (raw.length > 1024) return json({ error: 'payload too large' }, 413);
      let body;
      try { body = JSON.parse(raw); } catch (e) { return json({ error: 'bad json' }, 400); }
      const mod = keyOf(body && body.mod);
      const fp = String((body && body.fp) || '');
      if (!FP_RE.test(fp)) return json({ error: 'bad fingerprint' }, 400);
      if (!(await validMods()).has(mod)) return json({ error: 'unknown mod' }, 404);

      const salt = env.SALT || 'zmien-mnie';
      const ip = request.headers.get('CF-Connecting-IP') || 'x';
      const hour = Math.floor(Date.now() / 3600000);
      const [fpHash, ipHash] = await Promise.all([sha256(salt + fp), sha256(salt + ip)]);
      const seenKey = 'seen:' + mod + ':' + fpHash;
      const ipKey = 'ip:' + ipHash + ':' + hour;

      const [count, seen, ipUsedRaw] = await Promise.all([
        readCount(env, mod),
        env.COUNTS.get(seenKey),
        env.COUNTS.get(ipKey)
      ]);
      if (seen) return json({ value: count });                                   // ten odcisk już liczony

      const used = parseInt(ipUsedRaw || '0', 10) || 0;
      if (used >= IP_LIMIT) return json({ value: count });                       // za dużo z jednego IP

      const nextCount = count + 1;
      await Promise.all([
        env.COUNTS.put(seenKey, '1'),                                            // bezterminowo
        env.COUNTS.put(ipKey, String(used + 1), { expirationTtl: 7200 }),
        env.COUNTS.put('count:' + mod, String(nextCount))
      ]);
      return json({ value: nextCount });
    }

    return json({ error: 'not found' }, 404);
  }
};
