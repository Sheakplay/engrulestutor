/*
 * sw.js — offline support for English Grammar Academy (PWA).
 * Install: precaches the app shell, then reads data/curriculum.json and
 * precaches every lesson theory file (EN + RU), exercise bank and extras,
 * so the whole course works offline after the first visit.
 * Fetch: same-origin GET → stale-while-revalidate (instant from cache,
 * refreshed in the background). Bump CACHE_VERSION on every release.
 */
const CACHE_VERSION = 'ega-v10';

const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css?v=10',
  './css/widgets.css?v=10',
  './js/markdown.js?v=10',
  './js/speech.js?v=10',
  './js/irregular-verbs.js?v=10',
  './js/exercises.js?v=10',
  './js/features.js?v=10',
  './js/views.js?v=10',
  './js/app.js?v=10',
  './data/curriculum.json',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

async function collectContentUrls() {
  const res = await fetch('./data/curriculum.json', { cache: 'no-cache' });
  const cur = await res.json();
  const urls = new Set();
  (cur.modules || []).forEach(function (m) {
    if (m.exerciseFile) urls.add('./' + m.exerciseFile);
    (m.lessons || []).forEach(function (l) {
      if (!l.ruleFile) return;
      urls.add('./' + l.ruleFile);
      urls.add('./' + l.ruleFile.replace(/^rules\//, 'rules/ru/'));
    });
  });
  Object.values(cur.extras || {}).forEach(function (p) {
    if (typeof p === 'string') urls.add('./' + p);
  });
  return Array.from(urls);
}

self.addEventListener('install', function (event) {
  event.waitUntil((async function () {
    const cache = await caches.open(CACHE_VERSION);
    await cache.addAll(SHELL);
    try {
      const content = await collectContentUrls();
      // Add one by one so a single missing file doesn't abort the install.
      await Promise.all(content.map(function (u) {
        return cache.add(u).catch(function () {});
      }));
    } catch (_) { /* offline during install: shell only */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    const keys = await caches.keys();
    await Promise.all(keys.filter(function (k) { return k.startsWith('ega-') && k !== CACHE_VERSION; })
      .map(function (k) { return caches.delete(k); }));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Navigations: serve the cached shell when offline.
  if (req.mode === 'navigate') {
    // Revalidate index.html with the server so a new release (new ?v=N) is picked up immediately.
    event.respondWith(fetch(req, { cache: 'no-cache' }).catch(function () {
      return caches.match('./index.html');
    }));
    return;
  }

  event.respondWith((async function () {
    const cache = await caches.open(CACHE_VERSION);
    // App fetches data with cache:'no-cache'; match ignoring that and the query for data/rules.
    const ignoreSearch = /\/(data|rules)\//.test(url.pathname);
    const cached = await cache.match(req, { ignoreSearch: ignoreSearch });
    const network = fetch(req).then(function (res) {
      if (res && res.ok) cache.put(req, res.clone());
      return res;
    }).catch(function () { return null; });
    if (cached) {
      event.waitUntil(network);
      return cached;
    }
    const res = await network;
    return res || new Response('Offline', { status: 503, statusText: 'Offline' });
  })());
});
