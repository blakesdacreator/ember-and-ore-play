/* Phone/tablet offline cache + updates for the browser version. The build number below is filled in by prepare-game.js,
   so every new game build is a new service worker: the browser installs it in the background, then pwa.js
   asks the player to restart. Files that did not change are copied from the old cache, not downloaded again. */
const BUILD = '1796577658', CACHE = 'eo-' + BUILD;
self.addEventListener('install', e => e.waitUntil((async () => {
  const m = await (await fetch('manifest.json?t=' + Date.now(), { cache: 'no-store' })).json();
  const c = await caches.open(CACHE), olds = (await caches.keys()).filter(k => k !== CACHE);
  let prev = null; for (const k of olds) { const r = await (await caches.open(k)).match('manifest.json'); if (r) { prev = { cache: await caches.open(k), m: await r.json() }; break; } }
  for (const [rel, f] of Object.entries(m.files)) {
    if (rel === 'sw.js') continue;
    const same = prev && prev.m.files[rel] && prev.m.files[rel].sha256 === f.sha256 && await prev.cache.match(rel);
    await c.put(rel, same || await fetch(rel + '?h=' + f.sha256.slice(0, 12), { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error(rel); return r; }));
  }
  await c.put('manifest.json', new Response(JSON.stringify(m), { headers: { 'content-type': 'application/json' } }));
})()));
self.addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k); await self.clients.claim(); })()));
self.addEventListener('message', e => { if (e.data === 'apply-update') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
