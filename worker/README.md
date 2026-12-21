# Licznik pobrań – Cloudflare Worker

Darmowe konto Cloudflare wystarczy.

1. `npm i -g wrangler` oraz `wrangler login`
2. `cd worker` i `wrangler kv namespace create COUNTS` – skopiuj `id` do `wrangler.toml`
3. `wrangler secret put SALT` – wpisz dowolny losowy tekst (sól do hashy)
4. `wrangler deploy` – dostaniesz adres `https://projektlublin-counter.<konto>.workers.dev`
5. Ten adres wpisz w `js/features/mods.js` (stała `API`) i w `index.html` (CSP, `connect-src`)

Stare liczniki z Abacus są przepisywane automatycznie przy pierwszym odczycie danego moda.
Nowy mod w `json/mods.json` działa od razu, bez zmian w workerze.
