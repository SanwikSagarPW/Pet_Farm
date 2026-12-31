# Feed & Learn

A light, free, cross-platform **WebAR** game for children aged 6–12. Pick a pet, learn what is
in each food, drag food into the bowl, see how the pet reacts and answer a quick question.

- **4 pets:** Coco the rabbit, Mimi the cat, Buddy the puppy and Chick the baby chicken – each with its own home (hutch, cat house, kennel, coop).
- **18 foods** with real nutrition values (USDA FoodData Central, Feedipedia, NRC, AAFCO).
- **Animal-specific feeding rules** (Staple / Good extra / Treat / Not safe) with vet-reference sources.
- **Made for young kids:** big golden buttons, colour + icon badges, a mood bar, levels and awards, tap-the-bowl shortcut.
- **No backend, no accounts, no paid services.** Progress is stored on the device (localStorage).

## Quick start

Requires Node.js 20+.

```bash
npm install
npm run dev -- --host      # https://localhost:5173 (and your Wi-Fi IP for phones)
```

The dev server uses HTTPS (a self-signed certificate) because phones only allow the camera,
motion sensors and WebXR on secure pages. On a phone, open the `Network` address shown in the
terminal and accept the certificate warning.

```bash
npm run build     # validates content, type-checks, builds to docs/
npm run preview   # serve the production build
npm test          # unit tests (feeding rules, learning, progress, hand controls, AR maths)
npm run validate  # check all JSON content only
npm run fit-check    # opens every screen at 14 sizes; fails if anything scrolls, is cut off, covered or too small
npm run playthrough  # plays every pet in Edge/Chrome with a fake camera; fails on errors or too many draw calls
```

Deploy `docs/` to any static HTTPS host (GitHub Pages, Netlify, Cloudflare Pages, …). The build
uses relative paths, so it also works from a sub-folder.

### GitHub Pages from main (no custom Actions workflow)

One-time setup: **Settings → Pages → Build and deployment → Source: Deploy from a branch**.
Choose **main** and **/docs**, then **Save**. Open `https://sanwiksagarpw.github.io/Pet_Farm/` on the phone.

For each release run `npm test`, `npm run playthrough` and `npm run build` locally, then commit the source changes
and the entire regenerated `docs/` folder together (including deleted bundles) and push to `main`.
Pages serves those files directly; it does not compile the TypeScript. Do not edit `docs/` by hand.

## How to play

The game teaches this itself: an animated picture guide (`src/scenes/TutorialScene.tsx`) opens the first time, and later from **Help** on the home screen.
Its pictures use the real pets, foods and badges, so new content appears there too. The 3D hands come from `scripts/render-hands.mjs` (`npm run hands`): a new pose is a few joint angles there.
The game shows no emoji: use `HandIcon` for hand signs and `Icon` for the rest.

1. **Pick a pet** with the arrows or the cards, press **Play**, then tap foods to learn about them or go straight to the pet.
2. **Hand play:** aim the ring at a basket card. When it has a blue outline, pinch thumb and index
   finger together and open them again to put the food down, then pinch anywhere to feed. Or keep them
   together, carry the food to the bowl and let go.
3. **Touch:** the first tap on a food puts it down, the next tap anywhere feeds it. You can also swipe food up and drop it in the ring.
   Swipe sideways or use the arrows to turn to the next page of foods. The gear opens the pet controls and trick tips.
4. Watch the pet react, answer a quick question and collect up to **3 stars**. Every 5 stars is a new level; **Awards** on the home screen shows what is left to do (`src/game/awards.ts`).

## AR modes (all free, no printed marker needed)

| Mode | Where | What it does |
|---|---|---|
| **Real AR** | Android Chrome (ARCore) | WebXR hit-test finds any flat surface (floor, table, rug); the pet area is held by several anchors and stays put as you walk around. |
| **Floor AR** | iPhone/iPad Safari and any phone with motion sensors | Point at the floor or a table and place the pet. The gyroscope follows turns, and up to 40 floor points followed in the camera picture tell how the phone moves, so the pet also stays put when you walk. Needs a floor with some pattern; on a plain one only turning is followed. Choose **Floor** or **Table** for the right size. |
| **Camera Play** | Any device with a camera | Pet shown over the camera picture, moved with buttons. Clearly labelled as not world-tracked. |

Phones start in Floor AR, even when they have Real AR: Chrome gives Real AR a fixed focus that web pages can't change,
so hands close to the camera are blurry there. Real AR is used when Floor AR isn't available. The order is set in `src/ar/capabilities.ts`.

The game picks only modes the device supports and falls back automatically (e.g. no motion
sensors → Camera Play). In every AR mode the pet gets its own **pet area**: grass patch, fence,
home, water dish, hay/seeds, bushes and flowers.

## Adding content (no code changes)

All content lives in `src/data/`. `npm run validate` (also run by `npm run build`) tells you
exactly what is missing.

### Add a food
1. Add an entry to `src/data/foods.json` (id, name, category, kid fact, fact, serving and
   nutrition values per 100 g with a source).
2. Add one rule **per animal** in `src/data/feedingRules.json` → `rules.<animalId>.<foodId>`
   with `class` (`STAPLE` | `SUITABLE` | `LIMITED` | `UNSAFE`), `say` (pet's words), `why` and `sources`.
3. Model: put a `.glb` in `public/models/foods/` and set `"model": { "glb": "/models/foods/banana.glb" }`.
   Run `npm run smooth-foods` once to round it ahead of time (otherwise phones do it while loading).
   Without a GLB the food gets a coloured placeholder shape automatically.
   Pets leave bite marks in every food by themselves (`src/three/edible.ts`). Optional: `"inside": "#FFF2CF"` sets the colour under the skin, and `SERVED` in `src/three/foods.ts` pours a food from a tin or bag into the bowl.

"Super powers" (nutrients the food is rich in) are calculated from the numbers – nothing to curate.

### Add an animal
1. Add an entry to `src/data/animals.json` (`realHeightM` = real height in metres for AR scale,
   `home` = `hutch` | `barn` | `coop` | `cathouse` | `kennel`).
2. Add a full rule set for it in `feedingRules.json` (at least one `STAPLE`).
3. Model: `"model": { "glb": "/models/animals/goat.glb", "clips": { "idle": "Idle", "eat": "Eat", "happy": "Jump", "walk": "Walk" } }`.
   GLBs may use Draco, meshopt and KTX2 compression; decoders load only when needed.

### Add a quiz question
Add to `src/data/challenges.json`. `tags` decide when it is asked: `food:<id>`,
`nutrient:<key>` (e.g. `nutrient:fiber_g`), `animal:<id>`, `class:LIMITED`, `safety`.

### Compress models
Run `npm run smooth-foods` after adding a food GLB: it rounds the shape and packs the numbers
(`KHR_mesh_quantization`), which needs no decoder on the phone. For big animal models with their own textures:
```bash
npx @gltf-transform/cli optimize in.glb out.glb --compress draco --texture-compress ktx2
```

### Screens never scroll
Everything fits on every screen, from 280 px wide phones to desktops. Wrap long content in `<BottomPanel>` or `<Fit>` (`src/components/Fit.tsx`): what is too tall is shown smaller. The food grid picks its own columns and sizes (`src/utils/fitGrid.ts`), and the food basket turns pages. Run `npm run fit-check` after changing a screen or adding longer texts.

### Images and sound
- **Backdrops:** each pet's home behind the menus is a picture of a 3D set, in a tall and a wide shape (`public/assets/scenes`). The sets are in `scripts/backdrops`; run `npm run backdrops` after changing one (add `-- meadow --draft` for a quick look). `src/components/Backdrop.tsx` picks one by the animal's `home`. Colours, panels, tiles and buttons are defined in `src/styles/index.css`.
- **Icons** are 64×64 white PNGs with 16 levels of transparency; the game tints them.
- **Food colours** come from one shared 64×64 palette, `public/models/food/Textures/colormap.png`. If you copy in the
  original 512×512 Kenney file again, shrink it by averaging 8×8 blocks so neighbouring colours don't mix.
- **Music** is 32 kbps mono MP3 at 22.05 kHz, the rate the game plays it at. GitHub Pages doesn't compress MP3s, so keep it small.

## Project structure

```
src/
  app/        App shell, screen switching, audio unlock
  scenes/     The 4 screens: PetSelection, FoodSelection, Feeding, Results
  components/ UI (cards, badges, panels, quiz, tray, sheets)
  game/       Pure logic: content registry, FeedingSystem, LearningSystem, nutrition, progress, store
  ar/         capabilities, WebXR session, camera, motion sensors, floor finding, vision, hand input, AR state
  three/      3D: procedural pets/foods, pet area, feeding stage, AR rigs, thumbnails
  audio/      CC0 music + sound effects played with Web Audio (files in public/audio, credits in CREDITS.txt)
  data/       animals.json, foods.json, feedingRules.json, challenges.json
scripts/      validate-content.mjs, smooth-foods.mjs
```

## Performance notes

Phones come first: all workload settings live in `src/quality.ts`. Add `?stats` to the address to see frame rate, slowest frame, draw calls, quality step, vision timings and the graphics chip on any device.

- **Idle:** in Camera Play the 3D picture is drawn at half rate while nothing is going on (`three/pace.ts`); a touch, a hand or any action brings back the full rate. Other AR modes follow the phone, so they never slow down.
- **Reduce motion:** with the system setting on, 3D cards hold still, and the waiting food, bowl wobble and butterfly calm down.

- **Device tiers:** `low`, `mid` and `high` set pixel ratio, mesh detail, fur layers, camera size and vision rate. Phones and tablets never get `high`, whatever their specs say, and budget phones are recognised by their graphics chip. `low` runs at a steady 30 fps, and its 3D cards are drawn once and then hold still, so menus use no GPU at all. Add `?quality=low` (or `mid`, `high`) to the address to test a tier.
- **Governor** (`src/three/PerfGovernor.tsx`): if frames keep arriving late, it lowers resolution, then fur layers and edge sharpening, then settles on a steady 30 fps. It never steps back up, so the picture doesn't flicker between settings.
- **One loop** (`src/frameLoop.ts`): vision, gestures, cursor, 3D and cards share a single `requestAnimationFrame` loop in a fixed order, capped at 60 fps. In WebXR the AR clock drives it.
- **Pets:** meshes are built side by side in up to 3 Web Workers (`petBake.worker.ts`), depending on the phone's cores, and packed into small vertex formats there (40 bytes per point instead of 92). The workers close again when they are done. Colour noise is baked into the vertices, and touches test a simple egg shape instead of every triangle. Fur is one instanced draw call with the outer layers first; bare triangles are sorted to the end of the list so the fur skips them. Eyes, nose, whiskers and other small parts are one more skinned mesh, so a whole pet is at most four draw calls.
- **Scenery:** a whole world is two draw calls (`flatten` in `environments/index.ts`): everything that never moves is one mesh, and everything that does (props, butterfly) is one skinned mesh that the GPU puts in place. Animations still just turn and move groups. Props are tapped through one invisible box each.
- **Particles** (`src/three/particles.ts`): crumbs, sparkles, hearts, water drops and hint dots fly along formulas in two small shaders. The page only sets the time. They only appear as feedback and cost nothing in between.
- **Foods:** the GLBs are smoothed ahead of time (`npm run smooth-foods`), share one picture on the GPU, and load only the decoders they need (currently none). They have no normals: the GPU works those out per triangle, which takes a fifth of the memory. Built-in foods are merged once and every copy shares the result.
- **Shapes and noise** (`src/three/toon.ts`): merged points are 28 bytes, flat lids only have points on their outline and are filled with big triangles (slivers are slow to draw), and colour noise is one read from a 32 kB 3D texture instead of eight hashes per pixel.
- **No stalls:** shaders compile in the background before a model is first shown, WebXR camera pictures are copied out asynchronously, and element positions are cached (`utils/screenRect.ts`) so drawing never forces a page layout.
- **Memory:** the vision models are the biggest item. They stay loaded between rounds, but are unloaded 20 seconds after the game goes to the background outside AR, or after 3 minutes without AR. Music is decoded at half rate.
- **Cards** (`src/three/liveViews.ts`): a few load at once. Each 3D card has its own small canvas, loads only when visible and is redrawn only when it moves. During AR on phones the cards hold still.
- **Vision:** the hand tracker only glances a few times a second until a hand appears, the person mask almost stops when nobody is in view, and on phones the two models never run on the same camera frame. Hands, people and floor are each checked on a steady beat of whole camera pictures (`src/ar/beat.ts`, rates in `src/quality.ts`): no bursts, and missed checks are dropped. A hand that moves or pinches is checked 20 times a second on `low` and 40 on `mid` and `high` (`activeMs`), a resting one less often. 40 needs a camera that delivers more than 30 pictures a second, so `mid` and `high` ask for 60; cameras that can't do that, and phones too slow for the hand model, get as many checks as they can manage. A slow or warm phone gets a slower beat, not an uneven one. Phones follow one hand, so the clap gesture is for computers.
- **Also:** no real-time shadows (soft blob shadows instead) and no post-processing; repeated parts use `InstancedMesh`; screens and GLB loaders are code-split; the camera, sensors and XR sessions always stop when leaving AR. Foods are CC0 Kenney Food Kit GLBs with built-in fallbacks.

## Browser support

Works in every browser with **WebGL 2**: Chrome/Edge 87+, Firefox 78+, Safari & iOS/iPadOS 15+,
Samsung Internet 14+, Opera 73+. The build transpiles JS and lowers/prefixes CSS for these
targets (`vite.config.ts`). Tested end-to-end in Chromium (Edge), Firefox and WebKit (Safari's engine).

- Browsers without WebGL 2 get a friendly “please update your browser” screen instead of a crash.
- If the phone drops the 3D canvas (common when switching apps on iOS), it rebuilds automatically.
- Sound unlocks on the first tap on every browser, including older iOS.
- The game is AR-only: the best mode for the device is picked and started automatically (Floor AR, then WebXR, then Camera Play); devices with no camera see an explanation instead.

## Pet animations

Every pet has a full set of procedural animations (no download, smooth on low-end phones):
idle breathing and blinking, random fidgets (sniffing, hops, grooming, paw licks, stretches, meows, play bows, barks, tail wags,
pecking, wing flaps), watching the food while it is dragged, excitement as it reaches the bowl,
then **walk → sniff → bites (bite marks show the inside of the food, piles lose grains, crumbs fly, bowl wobbles, “Nom!”) → chew with full cheeks, crumbs falling → gulp, “Yum!” → happy hop with hearts and sparkles**.
Unsafe food: sniff → polite “no thanks” (lean back, head shake), the food is nudged out → “?”.
Tap a pet at any time to make it giggle.

## Data sources

- Nutrition: USDA FoodData Central (SR Legacy, FDC IDs in `foods.json`); Feedipedia (timothy hay); NRC (1994) Nutrient Requirements of Poultry (chick starter); AAFCO nutrient profiles (cat and puppy food minimums).
- Feeding rules: House Rabbit Society, RSPCA, Cornell Feline Health Center, ASPCA Poison Control, WSAVA, AAFCO, Merck Veterinary Manual (links in `feedingRules.json`).

**This is a learning game, not veterinary advice.** Always ask a vet before changing a real animal's diet.

## Pet worlds

Each pet has its own themed world in `src/three/environments` (meadow, living room, backyard, farmyard). Tap the props to play with them (carrot patch, yarn ball, sprinkler, pond...), and watch for the golden star that floats up now and then. Every world also has a friendly butterfly.

## Offline and slow connections

A service worker (`public/sw.js`) stores the game on the first visit, so it also works offline from then on. The build gives it a list of every file with its content hash (`vite.config.ts`): changed or removed files are cleaned up after an update, and unchanged ones are never downloaded again. If the connection is slow, the stored page opens after 2.5 seconds. Heavy files (music) are skipped on data-saver / 2G connections, and three.js, React and the app code are split into separate cached chunks.

## People, hands and the pet

All vision runs on the device using MediaPipe (Apache-2.0): a selfie segmenter and a hand landmarker (21 points per hand). Nothing is recorded or sent anywhere.

- **Works everywhere:** the models (`public/models`) and the WASM runtime (copied from `node_modules` into `mediapipe/` at build time) come from the game's own site, with the CDN as a backup. The service worker keeps them, so hands work offline and behind CDN blocks. On good connections they are stored in the background once a child has picked a pet (about 10 MB to download; never on mobile data where the browser says so). Hands start loading on the food screen, so they are usually ready when AR opens. On slow connections and the weakest phones they load when AR starts ("Getting hand magic ready…", touch works meanwhile), and loading retries when the connection comes back.
- **Every device:** the models run in a Web Worker (`vision.worker.ts`). On browsers without module workers the same code (`visionCore.ts`) runs on the main thread at a gentler rate. How hard they work depends on the device tier (see Performance notes); the weakest devices skip the person mask but keep hands. GPU is used when possible, with CPU fallback per model.

- **Occlusion and edges** (`src/three/cutout.ts`, all on the GPU):
  - *People:* each new mask is sharpened once against the colours of the picture it was made from. Per screen frame only the thin band along the outline is worked on: the mask's gradient is a vector pointing into the person, which gives the person and background colours on both sides, and the live camera pixel is placed between them. That keeps the cut on the real edge even if the person moved since the mask was made.
  - *Hands:* tapered capsules between the 21 tracked points, drawn as shapes at full screen resolution, moved to where the picture changes from the finger's skin to what is right beside it. Where both look alike (wood, the next finger) the plain shape is used. Finger thickness comes from the 3D hand, so a hand seen from the side keeps its thick fingers, and the shape fades when the hand hasn't been found for 0.3 seconds.
  - The person model works on 256×256 pictures. MediaPipe scales its mask up to whatever size it is given, so bigger pictures only cost time (`PERSON_SIZE`).
- **Lining up with the picture on screen** (`src/ar/motion.ts`): every result remembers when its camera picture was taken and where the phone pointed. Hands are followed as one movement vector plus a smoothed shape, projected ahead to the picture on screen, and turns of the phone are taken out of hands and masks exactly.
- **Play with real hands** (`src/ar/handInput.ts`): the ring reaches screen edges before the fingers leave the camera frame. Pinch to grab a food immediately or press buttons, props and quiz answers. Wave an open hand over the pet to pet it.
- **Little hands:** a loose pinch is enough, and a food just pointed at is still caught as the fingers close. The first tap (or short pinch) on a food puts it down in front of the pet; the next one, anywhere in the picture or on the same card, feeds it. A quick double tap counts as one. A food the pet has just refused is only offered again by tapping the bowl, its card or the Feed button. A carried food can be let go anywhere (only bringing it back to the basket puts it away). The pet, bowl and food are drawn in front of their world (`three/layers.ts`).
- **Tracking:** each hand has its own position filter, and the cursor keeps gliding with the hand between two looks of the model. Fingertips are smoothed less than the rest of the hand, so they stay on the real fingers. All five get a marker (`HandCursor.tsx`); a thread joins thumb and index as they close, gold when nearly together. While holding, only the green ring stays, so the food can be seen. The cursor stays with the same track during a drag. A pinch is measured in the picture and scaled by the 3D hand (`pinchGap`), with separate close/open limits: two camera frames to grab, 0.14 seconds to let go (less when spread wide, more while the hand moves fast and is blurred). When the fingers were seen closing, one picture is enough. A new hand must be seen twice before it counts, a wrong find elsewhere doesn't take away the real hand, and fingertips outside the picture change nothing. The finger pads count as well as the tips, so crossed or badly placed tips are still a pinch. Hand shapes are decided by votes from several pictures (`ShapeVote`), so one wrong reading changes nothing. A reading that can't be true (a hand twice as big as a moment ago) is skipped (`HandCheck`), and a held food waits 0.4 seconds at the screen edge before it is let go. The fingers must really move together, so a relaxed hand doesn't grab; a hand first seen already pinching has to hold for about half a second. Losing tracking cancels the drag instead of feeding. Open the hand and pinch again, or keep pinching for about half a second.
- **Hand tricks** (`src/ar/gestures.ts` recognises the hand shape, `handInput.ts` the motion):
  - Hold a flat open hand still: the pet hops onto your palm and rides along. Close your hand or take it away and it hops back down.
  - Wave: the pet waves back. (Stroking back and forth on the pet itself is petting.)
  - Thumbs up: a happy twirl. Peace sign: the pet sits up and begs.
  - Point: the pet watches your finger and the world's butterfly flies over to it.
  - Clap: every prop in the world plays at once. Fist: nap time (tap or pet it to wake it up).
- **WebXR phones:** the game asks for `camera-access` so hands and people work in full AR too. If it isn't granted, use touch or choose **Use hand play** to switch to Camera Play when available.

## Camera

`src/ar/camera.ts` asks for a size the camera chip delivers directly (`resizeMode: 'none'`), so the browser doesn't rescale frames on the processor, and leaves focus, exposure and white balance on automatic. It reopens the camera if another app took it away. `picture` says which camera picture is on screen and when it was taken.

**Hand focus** (`src/ar/focus.ts`): in Floor AR and Camera Play on Android Chrome, the chip's continuous autofocus (and exposure) is pointed at the palm. It is only told again after a real move and once the hand rests, so the lens doesn't hunt or blur a moving hand, and goes back to the middle 2.5 seconds after the hand is gone. If the browser picked a back lens that can't focus, the main back camera is opened instead. iPhones and Firefox don't let web pages choose a focus spot and keep their own autofocus; in Real AR, ARCore controls the camera.

Every phone needs a different time from sensor to screen. In Floor AR `src/ar/delay.ts` measures it from the first few turns of the phone, by matching how the picture shifts with what the motion sensors said. The pet is then drawn where the phone pointed when the picture was taken, so it sticks to the floor.

## Floor detection

In WebXR (`src/ar/floor.ts`), 9 hit-test rays fan out around the screen centre. They are read 15 times a second. Floor points that disagree with the median height are rejected, the floor height is smoothed over time, and a spot only counts as found once several rays agree for a few frames. The scan dots are shown around the reticle. After placing, the pet is tied to the detected surface by up to 4 anchors around it (one that moves differently from the others is outvoted) and the rays stop, which leaves ARCore more time for tracking. Without anchors the rays keep refining the floor height, ignoring other surfaces such as a table in view. Depth sensing is only requested when the phone can keep it on the GPU, because three.js can't use it otherwise.

In Floor AR (`src/ar/floorTracker.ts`, in its own worker), up to 40 small patches of floor spread over the picture are followed 15 times a second in a tiny grey copy of it (160 or 224 px). The motion sensors say where the phone points, so each patch gives a line to a fixed spot on the floor, and all of them together give the phone's position and height. Hands are left out, and points that don't move with the floor are ignored. The picture is compared with the same older one until the view has really moved, so standing still doesn't drift. After a blur or a jump, the shift of the whole picture tells where to look for the same points again. When too few points agree, the position is held. `src/ar/floorPose.ts` moves the result on to the picture on screen. It also remembers up to 6 views of the floor: if the phone moves while the floor can't be seen, the pet is off by that much at first, and goes back to its exact place once one of those views is recognised (from about the same direction). **Move pet** always works too. A worker that crashes or hangs is replaced, up to 3 times.
