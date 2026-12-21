// Changer la révision à chaque publication de nouveaux fichiers de l’application.
const revision = '16-payments';
const scope = self.registration.scope;
const cachePrefix = 'a-deux:static:' + encodeURIComponent(scope) + ':';
const cacheName = cachePrefix + revision;
const shellPaths = [
  'index.html',
  'manifest.webmanifest',
  'app.js',
  'food.js',
  'food.css',
  'firebase.js',
  'motion.js',
  'app-maintenance.js',
  'assets/installer-a-deux.png',
  'assets/installer-a-deux.svg',
  'opening.js',
  'opening.css',
  'elven.css',
  'widget-android.html',
  'start.css',
  'workspace.css',
  'vendor/gsap.min.js',
  'assets/bricolage.woff2',
  'assets/dm-sans.woff2',
  'assets/elven-grove.svg',
  'assets/icon.svg',
  'assets/icon-rings-180.png',
  'assets/icon-rings-192.png',
  'assets/icon-rings-512.png',
  'assets/icon-rings-maskable-512.png'
];
const staticURLs = new Set(shellPaths.map(path => new URL(path, scope).href));
const indexURL = new URL('index.html', scope).href;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    // addAll est atomique : une ressource absente conserve la version active.
    await cache.addAll([...staticURLs].map(url => new Request(url, { cache: 'reload', redirect: 'error' })));
    // New navigations get the new shell; an already open form is never reloaded.
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const previous = (await caches.keys()).filter(name => name.startsWith(cachePrefix) && name !== cacheName);
    await Promise.all(previous.map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('authorization') || request.headers.has('range')) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  let resource = url.href;
  if (request.mode === 'navigate') {
    const entry = url.origin + url.pathname;
    if (entry === scope || entry === indexURL) {
      if ([...url.searchParams.keys()].some(key => key !== 'local' && key !== 'saisie' && key !== 'installer')) return;
      resource = indexURL;
    }
  }
  if (!staticURLs.has(resource)) return;

  // Seule la copie installée peut être servie hors ligne ; aucune réponse à une
  // requête de l’utilisateur n’est ajoutée au cache, même en cas d’absence.
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return (await cache.match(resource)) || fetch(request);
  })());
});

// Metadata describes this downloaded shell, never a remembered browser flag.
self.addEventListener('message', event => {
  if (event.data?.type === 'A_DEUX_GET_RELEASE' && event.ports[0]) {
    event.ports[0].postMessage({ type: 'A_DEUX_RELEASE', version: '1.3.1', revision });
  }
});
