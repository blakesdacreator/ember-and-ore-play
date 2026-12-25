/* Phone/tablet offline cache + updates for the browser version. The build number below is filled in by prepare-game.js,
   so every new game build is a new service worker.
   (1.1.10) Phones kept running an old build until the player cleared the site's data. The old worker had to download the
   whole game (about 650 MB of art) before an update could start, and kept the old copy until then; on a phone that
   download or the storage for two copies failed, so the old build stayed forever. Now:
   - an update only downloads the small game files (page + code, about 5 MB) and switches over at once;
   - the page itself is always checked online first, so a new release shows up on the next launch, offline uses the copy;
   - art packs are kept as you load them (each pack's address carries its content hash, so a changed pack is a new
     address) and the replaced version of a pack is deleted, so the cache never holds two copies of the game. */
const BUILD = '1798222755', SHELL = 'eo-shell-' + BUILD, ART = 'eo-art';
const isArt = u => /\/(pak|art)\//.test(u.pathname);
const scopePath = () => new URL(self.registration.scope).pathname;

self.addEventListener('install', e => e.waitUntil((async () => {
  // the page and every file it loads, with the exact addresses (and ?v= hashes) this build's page asks for
  const c = await caches.open(SHELL);
  const html = await (await fetch('index.html', { cache: 'no-store' })).text();
  const want = new Set(['index.html', 'app.webmanifest', 'favicon.ico', 'icon-192.png', 'icon-180.png']);
  for (const m of html.matchAll(/<script src="([^"]+)"/g)) if (!/^(https?:)?\/\//.test(m[1])) want.add(m[1]);
  // (1.1.31) game.js is no longer a plain script tag: a small loader adds it after the loading screen is painted (s.src='game.js?v=...')
  for (const m of html.matchAll(/\.src='([^':]+\.js\?v=[^']+)'/g)) want.add(m[1]);
  await c.put('index.html', new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
  want.delete('index.html');
  // (next run) a file with a content hash in its address (game.js?v=...) is taken from the browser's cache when the page
  // already has it: 'no-store' here downloaded the 7.7 MB game.js a second time on every first visit and every update
  await Promise.all([...want].map(async rel => { try { const r = await fetch(rel, { cache: /[?&]v=/.test(rel) ? 'default' : 'no-cache' }); if (r.ok) await c.put(rel, r); } catch (err) { } }));
  await self.skipWaiting();   // nothing to wait for: the page decides when to reload (pwa.js)
})()));

self.addEventListener('activate', e => e.waitUntil((async () => {
  // drop older builds' page caches and the pre-1.1.10 full copies (eo-<build>), keep the art packs
  for (const k of await caches.keys()) if (k !== SHELL && k !== ART) await caches.delete(k);
  await self.clients.claim();
  // (next run) packs this build no longer has (the art was regrouped, or a pack was renamed) are dropped from the art cache,
  // so it never keeps old packs nobody asks for. The build's manifest.json lists every file it has.
  try {
    const m = await (await fetch('manifest.json', { cache: 'no-store' })).json(), have = new Set(Object.keys(m.files || {}));
    if (have.size) { const c = await caches.open(ART); for (const k of await c.keys()) { const p = new URL(k.url).pathname.slice(scopePath().length); if (/^pak\//.test(p) && !have.has(p)) await c.delete(k); } }
  } catch (err) { }
})()));

self.addEventListener('message', e => {
  if (e.data === 'apply-update') self.skipWaiting();   // pages from before 1.1.10 still send this
  if (e.data === 'build?' && e.source) e.source.postMessage({ eoBuild: BUILD });   // pwa.js compares it with its own build
  // (next run) packs the page fetched before this worker was in charge (the very first visit) go into the art cache too,
  // straight from the browser's own cache, so the next visit needs no download for them
  if (e.data && Array.isArray(e.data.eoKeep)) e.waitUntil((async () => {
    const c = await caches.open(ART);
    for (const u of e.data.eoKeep.slice(0, 400)) { try { const r = new Request(u), p = new URL(r.url); if (p.origin !== location.origin || !isArt(p) || await c.match(r)) continue; const res = await fetch(r, { cache: 'force-cache' }); if (res.ok && res.type === 'basic') await c.put(r, res); } catch (err) { } }
  })());
});

async function fromNet(req, cacheName, key) {
  const r = await fetch(req, { cache: 'no-cache' });
  if (r.ok && r.type === 'basic') { const c = await caches.open(cacheName); await c.put(key || req, r.clone()); }
  return r;
}
async function artPack(req) {
  const c = await caches.open(ART), hit = await c.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok && r.type === 'basic') {
    const u = new URL(req.url), copy = r.clone();
    (async () => {   // keep only the newest version of this pack
      for (const k of await c.keys()) { const ku = new URL(k.url); if (ku.pathname === u.pathname && ku.search !== u.search) await c.delete(k); }
      await c.put(req, copy);
    })().catch(() => { });
  }
  return r;
}
self.addEventListener('fetch', e => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith(scopePath())) return;
  const rel = u.pathname.slice(scopePath().length) || 'index.html';
  if (rel === 'sw.js' || rel === 'manifest.json') return;   // always straight from the site
  if (req.mode === 'navigate' || rel === 'index.html') {
    // the page: online first (a new release shows at once), the saved copy when offline or the network is too slow
    e.respondWith((async () => {
      const net = fromNet(new Request(u.origin + scopePath() + 'index.html' + u.search), SHELL, 'index.html');
      net.catch(() => { });
      const slow = new Promise(res => setTimeout(res, 6000));
      try { const r = await Promise.race([net, slow]); if (r && r.ok) return r; } catch (err) { }
      return (await caches.match('index.html', { cacheName: SHELL })) || net;
    })());
    return;
  }
  if (isArt(u)) { e.respondWith(artPack(req)); return; }
  if (u.searchParams.has('v')) {
    // code files with a content hash in the address: the saved copy is always right
    e.respondWith((async () => (await caches.match(req, { cacheName: SHELL })) || fromNet(req, SHELL))());
    return;
  }
  // everything else (pwa.js, icons): online first, saved copy offline
  e.respondWith(fromNet(req, SHELL).catch(async () => (await caches.match(req, { cacheName: SHELL })) || Response.error()));
});
