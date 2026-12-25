// Offline support: network first, cached copy when offline. Only files of the page are cached, never the records.
// GitHub Pages lets browsers reuse files for 10 minutes, so every request here asks the server again (no-cache / reload).
const PREFIX = 'ledger-', CACHE = PREFIX + 'v4';
const FILES = ['./', './index.html', './theme.js', './ledger.js', './app.js', './manifest.json', './icon-180.png', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil((async () => {
  const old = (await caches.keys()).filter(k => k.startsWith(PREFIX) && k !== CACHE);   // other pages share this origin: only our own
  await Promise.all(old.map(k => caches.delete(k)));
  await self.clients.claim();
  // Versions 1-3 could not reload themselves, so reopen those pages once.
  if (old.some(k => /-v[123]$/.test(k))) for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url).catch(() => {});
})()));
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(fetch(req.mode === 'navigate' ? req.url : req, { cache: 'no-cache' }).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => caches.open(CACHE).then(c => c.match(req, { ignoreSearch: true }).then(r => r || c.match('./index.html')))));
});
