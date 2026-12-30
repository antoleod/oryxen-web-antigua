// Template: vite.config.ts fills in the version and file list at build time.
const CACHE = 'numbersnipe-e258938b7f66';
const FILES = [
  "./",
  "assets/casalu-70bNS4lL.webp",
  "assets/de-B62eVRGC.js",
  "assets/es-D_5CLrao.js",
  "assets/flowlyne-Cacf8cZg.webp",
  "assets/fr-wGEMBqry.js",
  "assets/index-ArLAJPV0.js",
  "assets/index-XYEI8cE5.css",
  "assets/lenaland-Z7oouHgK.webp",
  "assets/nl-C_VBmywz.js",
  "assets/recreo-C_iVTUuK.webp",
  "icons/apple-touch-icon.png",
  "icons/numbersnipe-192.png",
  "icons/numbersnipe-512.png",
  "icons/numbersnipe-maskable-512.png",
  "icons/numbersnipe.svg",
  "manifest.webmanifest",
  "privacy.html"
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith('numbersnipe-') && key !== CACHE).map((key) => caches.delete(key)))));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  // The realtime server lives on another origin and is never cached.
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  if (request.mode === 'navigate') {
    // Online visitors always get the newest page; the cached one is for offline play.
    event.respondWith(fetch(request).catch(() => caches.match('./', { cacheName: CACHE })));
    return;
  }
  event.respondWith(caches.match(request, { cacheName: CACHE }).then((hit) => hit ?? fetch(request)));
});
