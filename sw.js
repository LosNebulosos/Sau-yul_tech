/**
 * Sau Yul-Tech - Service Worker (PWA Offline & Asset Caching)
 * Versión 4: Caché optimizado y resolución directa de imágenes Google Drive
 */

const CACHE_NAME = 'sauyultech-pwa-v2026-v43-pecuario';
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
  '/supabase-config.js',
  '/supabase-sync.js',
  '/supabase-auth.js',
  '/demo-datos.js',
  '/demo-alertas.js',
  '/demo-motor.js',
  '/demo-panel.js',
  '/demo-panel.css',
  '/sau-tema.css',
  '/sau-animaciones.js',
  '/img/logo-claro.png',
  '/img/menu-paisaje.webp',
  '/img/encabezado-bovino.webp',
  '/data/bovinos_unan.ejemplo.json'
];
// Opcionales: el archivo oficial (si ya existe) y la librería de Supabase (CDN) para uso sin conexión
const OPTIONAL_ASSETS = [
  '/data/bovinos_unan.json',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js'
];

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
          if (key.startsWith('sauyultech-pwa-') && key !== CACHE_NAME) {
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

  // 1. Ignorar llamadas de API: backend propio, Supabase (datos en vivo) y cualquier método distinto de GET
  if (event.request.method !== 'GET' || url.pathname.startsWith('/api/') ||
      /\.supabase\.(co|in)$/.test(url.hostname)) {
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
        caches.open(CACHE_NAME).then(cache => cache.match(event.request, { ignoreSearch: true })).then(r =>
          r || (event.request.mode === 'navigate'
            ? caches.open(CACHE_NAME).then(cache => cache.match('/index.html')).then(page => page || Response.error())
            : Response.error())
        )
      )
    );
    return;
  }

  // 4. Mosaicos del mapa e imágenes externas: solo red. Sus respuestas son "opacas" y el
  //    navegador contabiliza cada una con varios MB de relleno; guardarlas inflaba la caché.
  if (/arcgisonline\.com$|tile\.openstreetmap\.org$|googleusercontent\.com$/.test(url.hostname)) {
    return;
  }

  // 5. Librerías y fuentes de CDN (pocas y pequeñas): Cache First con respaldo a red
  const CDN_PERMITIDOS = /(^|\.)(cdnjs\.cloudflare\.com|unpkg\.com|cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)$/;
  if (!CDN_PERMITIDOS.test(url.hostname)) return;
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
