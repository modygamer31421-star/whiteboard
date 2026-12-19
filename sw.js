/* Slateboard offline service worker */
const CACHE_NAME = 'slateboard-v2';

const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icon-512.png'
];

const CDN_LIBS = [
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Precache app shell
    await Promise.allSettled(
      APP_SHELL.map((url) =>
        fetch(url, { cache: 'reload' }).then((res) => {
          if (res.ok) return cache.put(url, res);
        })
      )
    );
    // Precache pinned CDN libraries for offline PDF / PPTX / export
    await Promise.allSettled(
      CDN_LIBS.map(async (url) => {
        try {
          const res = await fetch(new Request(url, { mode: 'cors' }));
          if (res && res.ok) {
            await cache.put(url, res);
            return;
          }
        } catch (_) {
          // Fallback to opaque request so offline cache still works on strict hosts
        }
        try {
          const opaque = await fetch(new Request(url, { mode: 'no-cors' }));
          if (opaque) await cache.put(url, opaque);
        } catch (_) {
          // Offline during initial install; will cache on demand later
        }
      })
    );
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Navigation requests: cache-first with network update (works offline immediately)
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match('./index.html') || await cache.match('./');
      try {
        const net = await fetch(req);
        if (net && net.ok) {
          cache.put('./index.html', net.clone());
          return net;
        }
        return cached || net;
      } catch (_) {
        return cached || new Response('Offline — open Slateboard once online to cache.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

  // Static app shell & pinned CDN libs: cache-first, populate cache on miss
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req, { ignoreSearch: false });
    if (cached) return cached;
    try {
      const net = await fetch(req);
      if (net && (net.ok || net.type === 'opaque')) {
        cache.put(req, net.clone());
      }
      return net;
    } catch (_) {
      return cached || Response.error();
    }
  })());
});
