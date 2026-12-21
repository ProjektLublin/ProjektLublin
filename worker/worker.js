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

const keyOf = (id) => String(id).toLowerCase().trim()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'mod';

const cors = {
  'Access-Control-Allow-Origin': ORIGIN,
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Vary': 'Origin'
};
const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
});

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function validMods() {
  const res = await fetch(MODS_URL, { cf: { cacheTtl: 300, cacheEverything: true } });
  const data = await res.json();
  return new Set((data.mods || []).map(m => keyOf(m.id)));
}

async function readCount(env, mod) {
  const v = await env.COUNTS.get('count:' + mod);
  if (v !== null) return parseInt(v, 10) || 0;
  let seed = 0;                                       // pierwszy raz: przepisz wartość ze starego Abacusa
  try {
    const r = await fetch(`${OLD_API}/get/${OLD_NS}/${mod}`);
    if (r.ok) seed = Math.max(0, parseInt((await r.json()).value, 10) || 0);
  } catch (e) {}
  await env.COUNTS.put('count:' + mod, String(seed));
  return seed;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const get = url.pathname.match(/^\/get\/([a-z0-9_-]{1,64})$/);
    if (request.method === 'GET' && get) {
      if (!(await validMods()).has(get[1])) return json({ error: 'unknown mod' }, 404);
      return json({ value: await readCount(env, get[1]) });
    }

    if (request.method === 'POST' && url.pathname === '/hit') {
      if (request.headers.get('Origin') !== ORIGIN) return json({ error: 'forbidden' }, 403);
      let body;
      try { body = JSON.parse(await request.text()); } catch (e) { return json({ error: 'bad json' }, 400); }
      const mod = keyOf(body && body.mod);
      const fp = String((body && body.fp) || '');
      if (!/^[a-f0-9]{64}$/.test(fp)) return json({ error: 'bad fingerprint' }, 400);
      if (!(await validMods()).has(mod)) return json({ error: 'unknown mod' }, 404);

      const count = await readCount(env, mod);
      const salt = env.SALT || 'zmien-mnie';
      const seenKey = 'seen:' + mod + ':' + await sha256(salt + fp);
      if (await env.COUNTS.get(seenKey)) return json({ value: count });          // ten odcisk już liczony

      const ip = request.headers.get('CF-Connecting-IP') || 'x';
      const ipKey = 'ip:' + await sha256(salt + ip) + ':' + Math.floor(Date.now() / 3600000);
      const used = parseInt(await env.COUNTS.get(ipKey) || '0', 10);
      if (used >= IP_LIMIT) return json({ value: count });                       // za dużo z jednego IP

      await env.COUNTS.put(seenKey, '1');                                        // bezterminowo
      await env.COUNTS.put(ipKey, String(used + 1), { expirationTtl: 7200 });
      await env.COUNTS.put('count:' + mod, String(count + 1));
      return json({ value: count + 1 });
    }

    return json({ error: 'not found' }, 404);
  }
};
