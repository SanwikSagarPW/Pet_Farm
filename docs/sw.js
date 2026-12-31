/* Offline-first cache. The build fills in FILES (path -> content hash), so this worker knows exactly
   which files belong to its version:
   - the game's code and 3D foods are stored on install (straight from the browser's own cache, as the page
     just loaded them), so the very next visit is instant and works offline;
   - everything else is stored the first time it is used and never downloaded again while unchanged;
   - files that changed or are gone in a new version are removed, so old versions don't pile up. */
const FILES = {"assets/ClassBadge-BImC-28V.js":"d01e4942","assets/DRACOLoader-Bj-QuDk4.js":"89909e5d","assets/FeedingScene-DebVQ1YS.js":"f30fd793","assets/Fit-buZ8RkSn.js":"24ea49cf","assets/FoodSelectionScene-BuDwXL3e.js":"63aa2ce6","assets/GLTFLoader-oq-a-hla.js":"43acba99","assets/KTX2Loader-CY4wpQC9.js":"47bceb6b","assets/LICENSE-kenney.txt":"aac944f1","assets/ResultsScene-kRMwWdPs.js":"0a75e904","assets/SkeletonUtils-CG5akqME.js":"a5018364","assets/TutorialScene-PVAtIccD.js":"45c096ba","assets/basis_transcoder-VXdx5NbI.wasm":"6cf17dc8","assets/basis_transcoder-o4Hde_L7.js":"8478b5b6","assets/draco_decoder-C32yEggz.wasm":"c55a594e","assets/draco_decoder-Z1_iN-Ht.wasm":"a680d927","assets/draco_decoder-fzg4nYZr.js":"30e4d486","assets/draco_wasm_wrapper-DxJM36Ib.js":"e8049906","assets/draco_wasm_wrapper-fZCQGLGb.js":"8bb2952d","assets/floor.worker-piK8TnFc.js":"45b61735","assets/hands/child.webp":"db46c00d","assets/hands/pinch.webp":"fb08c72a","assets/hands/point.webp":"664fb909","assets/icons/arrowUp.png":"ce44a6f8","assets/icons/audioOn.png":"eea1d465","assets/icons/checkmark.png":"9f993552","assets/icons/cross.png":"c7c23511","assets/icons/exclamation.png":"88065f76","assets/icons/gear.png":"049cd543","assets/icons/information.png":"c55a9ca8","assets/icons/left.png":"5f793b05","assets/icons/medal1.png":"29c696d0","assets/icons/minus.png":"2309a1d0","assets/icons/plus.png":"6bbfb4e6","assets/icons/pointer.png":"d5880b5a","assets/icons/return.png":"504e355b","assets/icons/star.png":"7b15c33c","assets/icons/target.png":"d6a6aeb9","assets/icons/video.png":"ae152b1f","assets/icons/zoomDefault.png":"d18da221","assets/index-KaCAB_yr.css":"8f9073bb","assets/index-uQQRm93f.js":"83469129","assets/meshopt_decoder.module-CdCkxjyB.js":"3c3656c9","assets/nunito-latin-700-normal-Dort48En.woff2":"fa89300b","assets/nunito-latin-700-normal-OcDqTBcA.woff":"ce9107dc","assets/nunito-latin-800-normal-D-J0wlBY.woff":"0ca02785","assets/nunito-latin-800-normal-Dz8SOQK_.woff2":"2363d3ed","assets/nunito-latin-900-normal-BVB1fGs6.woff2":"9ca32f5d","assets/nunito-latin-900-normal-CVn49sIn.woff":"001c1d9c","assets/nunito-sans-latin-400-normal-AkRraKH2.woff2":"d9976dd1","assets/nunito-sans-latin-400-normal-DY9yCUyQ.woff":"978bf505","assets/nunito-sans-latin-600-normal-BtVRvDNj.woff2":"e03e312b","assets/nunito-sans-latin-600-normal-DLks-Kj1.woff":"590feff6","assets/nunito-sans-latin-700-normal-CICRJDmU.woff2":"cb84238e","assets/nunito-sans-latin-700-normal-CLVG92B9.woff":"fe7ef3a1","assets/petBake.worker-DJLdhwnz.js":"b4f93bfc","assets/react-BCk-3vpL.js":"b44d27a5","assets/rolldown-runtime-BLXQ4ufn.js":"a48dc314","assets/scenes/backyard-tall.webp":"74ceda55","assets/scenes/backyard-wide.webp":"67a00e79","assets/scenes/farmyard-tall.webp":"2c628940","assets/scenes/farmyard-wide.webp":"a488c0d6","assets/scenes/livingRoom-tall.webp":"7cb60509","assets/scenes/livingRoom-wide.webp":"5215e042","assets/scenes/meadow-tall.webp":"de186a22","assets/scenes/meadow-wide.webp":"28137037","assets/src-aTZy4lJr.js":"021c69d5","assets/three-BsouvXSW.js":"bc57ba47","assets/ui/Blue_button_rectangle_depth_gradient.png":"5cb0ab21","assets/ui/Green_button_rectangle_depth_gradient.png":"93318e40","assets/ui/Grey_button_rectangle_depth_gradient.png":"7a4c6cd0","assets/ui/Grey_star.png":"c618f610","assets/ui/Red_button_rectangle_depth_gradient.png":"82bd1e09","assets/ui/Yellow_button_rectangle_depth_gradient.png":"3576d646","assets/ui/Yellow_star.png":"3b985be7","assets/vision-D8i1Bcwe.js":"5f568a7d","assets/vision.worker-CG-sbkZ2.js":"71e30e27","assets/visionCore-DVdLj15n.js":"1fec8cc3","audio/CREDITS.txt":"dc321718","audio/music/ukulele.mp3":"27fb74f4","audio/pets/cat.mp3":"7384613e","audio/pets/chick.mp3":"aca1b340","audio/pets/dog.mp3":"ae8da9d0","audio/pets/rabbit.mp3":"0a4ce560","audio/sfx/bite.mp3":"0aa5a85a","audio/sfx/cheer.mp3":"0846da4b","audio/sfx/correct.mp3":"c3ad4219","audio/sfx/crunch1.mp3":"95048565","audio/sfx/crunch2.mp3":"5c11a8c2","audio/sfx/crunch3.mp3":"db39920f","audio/sfx/crunch4.mp3":"e544d96e","audio/sfx/crunch5.mp3":"de146151","audio/sfx/crunch6.mp3":"ca1f07ed","audio/sfx/drop.mp3":"4dd912af","audio/sfx/giggle.mp3":"fc6ac1cb","audio/sfx/munch.mp3":"a003ab8d","audio/sfx/pickup.mp3":"f9f47e63","audio/sfx/pop.mp3":"283da091","audio/sfx/reward.mp3":"4eeb1b3a","audio/sfx/select.mp3":"c6c168e2","audio/sfx/sniff.mp3":"512624f6","audio/sfx/star.mp3":"d73c773f","audio/sfx/tap.mp3":"d2e279c2","audio/sfx/warning.mp3":"1ea3f54c","audio/sfx/whoosh.mp3":"b7c403c4","audio/sfx/wrong.mp3":"0d11c4d2","icon.svg":"cdd37df4","index.html":"33750256","mediapipe/vision_wasm_internal.js":"67b4ad67","mediapipe/vision_wasm_internal.wasm":"19a52123","models/food/Textures/colormap.png":"fc116790","models/food/apple.glb":"25016755","models/food/banana.glb":"65c92125","models/food/broccoli.glb":"9150cab7","models/food/cabbage.glb":"0d05867f","models/food/can.glb":"5c775d28","models/food/carrot.glb":"92bfe897","models/food/carton.glb":"56f7f62f","models/food/chocolate.glb":"ac34fe44","models/food/corn.glb":"80d1679a","models/food/egg.glb":"dd537e34","models/hand_landmarker.task":"fbc2a300","models/selfie_segmenter.tflite":"191ac952"};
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
