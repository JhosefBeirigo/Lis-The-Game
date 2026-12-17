const CACHE_NAME = 'lis-the-game-v11';

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './style.css',
  './manifest.json',
  './assets/jho.png',
  './assets/lis.png',
  './assets/lis_glasses.png',
  './assets/lis_purple.png',
  './assets/lis_gold.png',
  './assets/kiss.png',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/apple-touch-icon.png',
  './src/constants.js',
  './src/input.js',
  './src/soundtrack.js',
  './src/audio.js',
  './src/levels.js',
  './src/entities.js',
  './src/physics.js',
  './src/sprites.js',
  './src/tileset.js',
  './src/renderer.js',
  './src/main.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  // Let browser handle HTTP Range requests & large MP3 audio natively without bloating SW cache
  if (event.request.headers.has('range')) return;

  const reqUrl = new URL(event.request.url);
  if (reqUrl.origin !== self.location.origin) return;
  if (
    event.request.destination === 'audio' ||
    reqUrl.pathname.includes('/Musicas/') ||
    reqUrl.pathname.toLowerCase().endsWith('.mp3') ||
    reqUrl.pathname.toLowerCase().endsWith('.m4a')
  ) {
    return;
  }

  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cached) => {
      const networkPromise = fetch(event.request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => {
          if (cached) return cached;
          if (event.request.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return Response.error();
        });

      if (cached) {
        event.waitUntil(networkPromise.catch(() => {}));
        return cached;
      }
      return networkPromise;
    })
  );
});
