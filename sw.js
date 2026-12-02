/**
 * Sau Yul-Tech - Service Worker (PWA Offline & Asset Caching)
 * Versión 4: Caché optimizado y resolución directa de imágenes Google Drive
 */

const CACHE_NAME = 'sauyultech-pwa-v2026-v36-demo-unan';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/styles.css',
  '/script.js',
  '/manifest.json',
  '/logo.png',
  '/demo-unan.css',
  '/demo-unan.js',
  '/bovinos-core.js',
  '/data/bovinos_unan.ejemplo.json'
];
// Archivo opcional: se precarga solo si ya existe en el servidor
const OPTIONAL_ASSETS = ['/data/bovinos_unan.json'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      // Precarga individual: un archivo faltante no cancela el resto
      return Promise.all(STATIC_ASSETS.concat(OPTIONAL_ASSETS).map(u =>
        cache.add(u).catch(err => console.warn('[PWA] No se pudo precargar', u, err && err.message))
      ));
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => {
      return Promise.all(
        keys.map(key => {
          if (key !== CACHE_NAME) {
            console.log('[PWA] Eliminando caché antigua:', key);
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  const reqUrl = event.request.url;
  const url = new URL(reqUrl);

  // 1. Ignorar llamadas de API backend
  if (url.pathname.startsWith('/api/')) {
    return;
  }

  // 2. Interceptar Google Drive uc?export=view y servir vía Google CDN lh3
  if (reqUrl.includes('drive.google.com/uc') && reqUrl.includes('id=')) {
    const match = reqUrl.match(/[?&]id=([a-zA-Z0-9_\-]+)/);
    if (match) {
      event.respondWith(
        fetch('https://lh3.googleusercontent.com/d/' + match[1], { mode: 'cors' })
          .catch(() => fetch(event.request))
      );
      return;
    }
  }

  // 3. Activos estáticos locales: Network First para garantizar frescura
  if (url.origin === location.origin) {
    event.respondWith(
      fetch(event.request).then(networkResponse => {
        if (networkResponse && networkResponse.status === 200) {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
        }
        return networkResponse;
      }).catch(() =>
        // Sin red: buscar en caché ignorando ?v=… y, para navegaciones, servir index.html
        caches.match(event.request, { ignoreSearch: true }).then(r =>
          r || (event.request.mode === 'navigate' ? caches.match('/index.html') : undefined)
        )
      )
    );
    return;
  }

  // 4. CDNs externos: Cache First con fallback a red
  event.respondWith(
    caches.match(event.request).then(cached => {
      if (cached) return cached;
      return fetch(event.request).then(networkResponse => {
        if (networkResponse && (networkResponse.status === 200 || networkResponse.type === 'opaque')) {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
        }
        return networkResponse;
      });
    })
  );
});
