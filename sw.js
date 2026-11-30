// Service worker: guarda el juego en el teléfono/PC para que abra rápido y funcione sin internet.
// Primero intenta la red (para recibir siempre la versión nueva) y si no hay conexión usa la copia guardada.
const CACHE = 'plastic-army-v32';
const FILES = ['./', 'index.html', 'css/style.css', 'js/game.js', 'lib/babylon.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'img/modo-equipos.jpg', 'img/mapa-plaza.jpg', 'img/mapa-casa.jpg', 'img/mapa-barrio.jpg', 'img/modo-pvp.jpg', 'lib/peerjs.min.js', 'audio/dybau.mp3'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    // cache: 'no-cache' = siempre pregunta al servidor si hay versión nueva (así la compu no se queda con la vieja)
    fetch(e.request, { cache: 'no-cache' }).then((res) => {
      if (!res.ok) return res;
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
