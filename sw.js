// Quincenas · service worker: permite instalarla como app y abrirla sin conexión.
// Lo de este sitio va primero a la red (así cada publicación nueva se ve enseguida) y, si no hay conexión, usa lo guardado.
// Firebase y Google van siempre directo a la red: los datos sin conexión los maneja Firestore.
const VERSION = 'quincenas-20261129-0041';
const SHELL = ['./', './index.html', './fb.js', './firebase-config.js', './vendor/firebase.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const keep = res => { if (res && res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); } return res; };
  if (url.origin === self.location.origin) {
    e.respondWith(fetch(req).then(keep).catch(() => caches.match(req).then(m => m || caches.match('./index.html'))));
  } else if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.match(req).then(m => m || fetch(req).then(keep)));
  }
});
