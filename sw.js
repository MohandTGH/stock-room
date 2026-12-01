// Keeps the app on the phone so it opens at once and works with no internet.
// Pages are shown from the phone first and refreshed in the background, so an update
// you upload to GitHub shows the next time the app is opened. Change VERSION to force it.
const VERSION = 'sr-v1';
const SHELL = ['./', 'index.html', 'tap.html', 'api.js', 'config.js', 'manifest.webmanifest',
  'logo.png', 'banner.webp', 'icon-192.png', 'icon-512.png', 'icon-180.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;                  // the API (POST) always goes to the server
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    // index.html?box=… and tap.html?box=… use the same saved page.
    e.respondWith(caches.open(VERSION).then(async c => {
      const hit = await c.match(req, { ignoreSearch: true });
      const net = fetch(req).then(res => { if (res.ok) c.put(new Request(url.origin + url.pathname), res.clone()); return res; });
      if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
      return net;
    }));
    return;
  }
  // Fonts and the QR libraries: keep the first copy.
  if (/(^|\.)(jsdelivr\.net|googleapis\.com|gstatic\.com)$/.test(url.hostname)) {
    e.respondWith(caches.open(VERSION).then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok || res.type === 'opaque') c.put(req, res.clone());
      return res;
    }));
  }
});
