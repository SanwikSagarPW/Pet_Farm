/* Offline-first cache. The build fills in FILES (path -> content hash), so this worker knows exactly
   which files belong to its version:
   - the game's code and 3D foods are stored on install (straight from the browser's own cache, as the page
     just loaded them), so the very next visit is instant and works offline;
   - everything else is stored the first time it is used and never downloaded again while unchanged;
   - files that changed or are gone in a new version are removed, so old versions don't pile up. */
const FILES = {};
const PREFIX = 'feed-and-learn-';
const CACHE = `${PREFIX}v3:${self.registration.scope}`;
const LIST = new URL('__files', self.registration.scope).href;
// Needed by everyone. The 3D decoders, extra alphabets and old font format are only stored if they are used.
const SHELL = /^(index\.html|icon\.svg|assets\/(?!draco|DRACO|KTX2|basis|meshopt)[^/]+\.(js|css)|assets\/[^/]*-latin-\d[^/]*\.woff2|assets\/(ui|icons)\/.*|models\/food\/.*)$/;
const BIG = /\.(wasm|task|tflite)$|vision_wasm/;
const pathOf = (url) => decodeURIComponent(new URL(url).pathname.slice(new URL(self.registration.scope).pathname.length));

const downloads = new Map();
/**
 * Stores a file, downloading it only once however many ask at the same moment (the hand tracker is
 * often wanted by the game while it is still being stored ahead of time).
 */
function store(cache, request) {
  const url = typeof request === 'string' ? request : request.url;
  let job = downloads.get(url);
  if (!job) {
    job = fetch(request)
      .then((res) => (res.ok ? cache.put(url, res) : undefined))
      .catch(() => undefined)
      .finally(() => downloads.delete(url));
    downloads.set(url, job);
  }
  return job;
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      const known = await knownFiles(cache);
      const wanted = Object.keys(FILES).filter((f) => SHELL.test(f));
      // One missing file must not stop the rest from being stored.
      await Promise.all(
        wanted.map(async (f) => {
          const url = new URL(f, self.registration.scope).href;
          if (known[f] === FILES[f] && (await cache.match(url))) return;
          // Names in assets/ contain a hash. Others may have changed under the same name, so ask the server.
          const res = await fetch(url, /-[\w-]{8}\.\w+$/.test(f) ? {} : { cache: 'no-cache' }).catch(() => null);
          if (res && res.ok) await cache.put(url, res);
        }),
      );
    }),
  );
});

async function knownFiles(cache) {
  const res = await cache.match(LIST);
  return res ? res.json() : {};
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      const cache = await caches.open(CACHE);
      const listed = await cache.match(LIST);
      const known = listed ? await listed.json() : null;
      if (Object.keys(FILES).length) {
        for (const req of await cache.keys()) {
          const f = pathOf(req.url);
          if (req.url === LIST || f === '') continue;
          // Files stored before there was a list: keep the big ones, they haven't changed.
          const same = known ? known[f] === FILES[f] : BIG.test(f) || SHELL.test(f);
          if (!(f in FILES) || !(same || SHELL.test(f))) await cache.delete(req);
        }
        await cache.put(LIST, new Response(JSON.stringify(FILES)));
      }
      // Earlier versions of this game. Other sites on the same github.io address keep their caches.
      await caches.delete(`${PREFIX}v1`);
      await caches.delete(`${PREFIX}v2`);
      await self.clients.claim();
    })(),
  );
});

/** The page itself: the newest version, or the stored one if the connection is slow or gone. */
async function page(event, cache) {
  const home = new URL('index.html', self.registration.scope).href;
  const network = Promise.resolve(event.preloadResponse)
    .then((r) => r || fetch(event.request))
    .then((res) => {
      if (res.ok) event.waitUntil(cache.put(home, res.clone()));
      return res;
    });
  const stored = await cache.match(home);
  if (!stored) return network;
  const slow = new Promise((r) => setTimeout(r, 2500, stored));
  return Promise.race([network.catch(() => stored), slow]);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || req.headers.has('range') || !url.href.startsWith(self.registration.scope)) return;

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      if (req.mode === 'navigate') return page(event, cache);
      // The files are the same for every kind of request, so headers like "Vary: Origin" don't matter.
      const cached = await cache.match(req, { ignoreSearch: true, ignoreVary: true });
      if (cached) return cached;
      if (BIG.test(url.pathname)) {
        // Cloning a response keeps whatever one side hasn't read yet in memory: 20-50 MB for the hand
        // tracker. So these go to storage first and are read back from there.
        await store(cache, req);
        return (await cache.match(req, { ignoreVary: true })) || fetch(req);
      }
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') event.waitUntil(cache.put(req, res.clone()));
      return res;
    }),
  );
});

// The page can ask for files to be stored ahead of time (e.g. the hand tracker), when the connection is good.
self.addEventListener('message', (event) => {
  const urls = event.data && event.data.type === 'warm' ? event.data.urls : null;
  if (!Array.isArray(urls)) return;
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      Promise.all(
        urls.map(async (u) => {
          if (await cache.match(u, { ignoreVary: true })) return;
          await store(cache, u);
        }),
      ),
    ),
  );
});
