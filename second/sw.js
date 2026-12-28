// Keeps the app working with no signal. Tries the network first so updates arrive on the next open.
const CACHE = 'my-rhythm-second-v1';
const FILES = ['./', 'index.html', 'styles.css', 'manifest.webmanifest', 'js/app.js', 'js/store.js', 'js/dates.js',
  'js/insights.js', 'js/charts.js', 'js/sample.js', 'js/health.js', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  const cached = () => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html'));
  const fresh = fetch(req, { cache: 'no-cache' }).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  });
  const slow = new Promise(resolve => setTimeout(resolve, 3000)).then(cached);
  e.respondWith(Promise.race([fresh.catch(cached), slow.then(r => r || fresh)]));
});
