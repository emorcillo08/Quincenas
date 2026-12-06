/* Quincenas · service worker.
   - Abre la app sin conexión con la última versión que se descargó.
   - Con conexión, la app y fb.js siempre se piden primero a Netlify: al abrirla se actualiza sola.
   - Al tocar un aviso de pago, abre la app (o la trae al frente). */
const VERSION = 'quincenas-20261206-0154';
const CORE = ['./', 'index.html', 'fb.js', 'firebase-config.js', 'vendor/firebase.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/badge-96.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION && k.startsWith('quincenas-')) await caches.delete(k);
    await self.clients.claim();
  })());
});

const okRes = r => r && (r.ok || r.type === 'opaque');
// Primero la red (con tiempo límite); si no hay, lo guardado.
async function networkFirst(req, ms) {
  const cache = await caches.open(VERSION);
  const net = fetch(req).then(res => { if (okRes(res)) cache.put(req, res.clone()); return res; });
  net.catch(() => {});
  const timer = new Promise(r => setTimeout(r, ms, null));
  try {
    const res = await Promise.race([net, timer]);
    if (res) return res;
  } catch {}
  const hit = await cache.match(req, {ignoreSearch: true}) || (req.mode === 'navigate' ? await cache.match('index.html') || await cache.match('./') : null);
  return hit || net;
}
// Primero lo guardado, y se actualiza por detrás (librería, íconos, letra Poppins).
async function cacheFirst(req) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(req);
  const net = fetch(req).then(res => { if (okRes(res)) cache.put(req, res.clone()); return res; });
  if (hit) { net.catch(() => {}); return hit; }
  return net;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (url.pathname.endsWith('/sw.js')) return;
    const fixed = /\/(vendor|icons)\//.test(url.pathname);
    e.respondWith(fixed ? cacheFirst(req) : networkFirst(req, 3500));
  } else if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(cacheFirst(req));
  }
  // Firebase (cuentas y datos) va directo: Firestore tiene su propia copia sin conexión.
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    const mine = wins.find(c => new URL(c.url).origin === self.location.origin);
    if (mine) return mine.focus();
    return self.clients.openWindow('./');
  })());
});
