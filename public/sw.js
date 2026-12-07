// PVSR Music — Service Worker (PWA).
// Cache do APP SHELL (html/css/js/manifest/ícones). NÃO cacheia áudio
// nem respostas de /api/* (o áudio e os dados são sempre frescos).
// v3: o carregamento da IFrame API agora tem retry automático — o app.js
// antigo (que desistia na primeira falha) NÃO pode continuar em cache.
const CACHE = 'pvsr-music-v3';
const SHELL = [
  '/',
 '/index.html',
  '/styles.css',
  '/app.js',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-512-maskable.png',
  '/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // Só o app shell (mesma origem). Capas (ytimg) e áudio (googlevideo)
  // passam direto pelo navegador — o SW nunca deve interceptá-los.
  if (url.origin !== self.location.origin) return;
  // API: sempre rede, nunca cache.
  if (url.pathname.startsWith('/api/')) return;
  // App shell: cache-first, com fallback de rede.
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((res) => {
        if (event.request.method === 'GET' && res.ok && url.origin === self.location.origin) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        }
        return res;
      });
    })
  );
});
