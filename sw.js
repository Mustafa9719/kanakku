// Keeps a copy of the app on the device so it opens with no internet.
// When you change ANY app file, raise VERSION by one. Devices then download the new version.
const VERSION = 7;
const CACHE = 'kanakku-' + VERSION;
const FILES = ['./', 'index.html', 'config.js', 'manifest.webmanifest', 'css/app.css', 'icons/k-192.png', 'icons/k-512.png',
  ...['main', 'ui', 'forms', 'screens', 'store', 'sync', 'logic', 'defaults', 'importer', 'icons', 'lock', 'data', 'analysis', 'invest', 'history', 'charts', 'insights'].map(f => `js/${f}.js`),
  ...['preact.js', 'dexie.mjs', 'supabase.js', 'sql-wasm.js', 'sql-wasm.wasm', 'anek-latin.woff2', 'anek-rupee.woff2'].map(f => 'vendor/' + f)];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('kanakku-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', e => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;      // Supabase calls go straight to the internet
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(e.request.mode === 'navigate' ? 'index.html' : e.request, { ignoreSearch: true });
    return hit || fetch(e.request);
  })());
});
