/* Offline-first cache.
   - Big or versioned files (hashed bundles, models, the vision runtime, audio, 3D files, icons):
     cache-first, never re-downloaded once stored – kind to slow and metered connections.
   - Navigations use the latest HTML so they don't refer to bundles removed on the next push. */
const CACHE = `feed-and-learn-v3:${self.registration.scope}`;
const IMMUTABLE = /\/(assets|models|mediapipe|audio|icons|ui)\/|\.(wasm|task|tflite|glb|gltf|ktx2|mp3|ogg|png|webp|svg|woff2?)$/;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || req.headers.has('range')) return;

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: IMMUTABLE.test(url.pathname) });
      if (cached && IMMUTABLE.test(url.pathname)) return cached;
      const network = fetch(req)
        .then((res) => {
          if (res.ok && res.type === 'basic') cache.put(req, res.clone());
          return res;
        })
        .catch(() => cached ?? Response.error());
      return req.mode === 'navigate' ? network : cached ?? network;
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
          if (await cache.match(u)) return;
          const res = await fetch(u).catch(() => null);
          if (res && res.ok) await cache.put(u, res);
        }),
      ),
    ),
  );
});