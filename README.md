# Feed & Learn 🥕🐰

A light, free, cross-platform **WebAR** game for children aged 6–12. Pick a pet, learn what is
in each food, drag food into the bowl, see how the pet reacts and answer a quick question.

- **4 pets:** Coco the rabbit, Mimi the cat, Buddy the puppy and Chick the baby chicken – each with its own home (hutch, cat house, kennel, coop).
- **18 foods** with real nutrition values (USDA FoodData Central, Feedipedia, NRC, AAFCO).
- **Animal-specific feeding rules** (Staple / Good extra / Treat / Not safe) with vet-reference sources.
- **Made for young kids:** big buttons, colour + icon badges, chunky Kenney buttons, tap-the-bowl shortcut.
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
npm run build     # validates content, type-checks, builds to dist/
npm run preview   # serve the production build
npm test          # unit tests (feeding rules, learning, progress)
npm run validate  # check all JSON content only
```

Deploy `dist/` to any static HTTPS host (GitHub Pages, Netlify, Cloudflare Pages, …). The build
uses relative paths, so it also works from a sub-folder.

### GitHub Pages (automatic)

`.github/workflows/deploy.yml` tests, builds and deploys on every push to `main`.
One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
The game is then live at `https://<user>.github.io/<repo>/` (HTTPS, so camera and AR work).

## How to play

1. **Pick a pet** → 2. **Tap foods** to learn about them → 3. **Drag** a food from the basket
(swipe it up) or from the scene into the bowl – or just tap the bowl → 4. Watch the pet react and
hear why → 5. Answer one quick question → 6. Collect up to **3 stars**.

## AR modes (all free, no printed marker needed)

| Mode | Where | What it does |
|---|---|---|
| **Real AR** | Android Chrome (ARCore) | WebXR hit-test finds any flat surface (floor, table, rug); the pet area is anchored and stays put as you walk around. |
| **Floor AR** | iPhone/iPad Safari and any phone with motion sensors | Point at the floor or a table and place the pet. Uses the gyroscope, so the pet stays put when you turn the phone; walking around is not tracked (iOS gives web pages no surface detection). Choose **Floor** or **Table** for the right size. |
| **Camera Play** | Any device with a camera | Pet shown over the camera picture, moved with buttons. Clearly labelled as not world-tracked. |
| **3D mode** | Everywhere | Full game without camera. Always available. |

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
   Without a GLB the food gets a coloured placeholder shape automatically.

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
```bash
npx @gltf-transform/cli optimize in.glb out.glb --compress draco --texture-compress ktx2
```

## Project structure

```
src/
  app/        App shell, screen switching, audio unlock
  scenes/     The 4 screens: PetSelection, FoodSelection, Feeding, Results
  components/ UI (cards, badges, panels, quiz, tray, sheets)
  game/       Pure logic: content registry, FeedingSystem, LearningSystem, nutrition, progress, store
  ar/         capabilities, WebXR session, motion-sensor tracking, camera, AR state
  three/      3D: procedural pets/foods, pet area, feeding stage, AR rigs, thumbnails
  audio/      CC0 music + sound effects played with Web Audio (files in public/audio, credits in CREDITS.txt)
  data/       animals.json, foods.json, feedingRules.json, challenges.json
scripts/      validate-content.mjs
```

## Performance notes

Phones come first: all workload settings live in `src/quality.ts`.

- **Device tiers:** `low`, `mid` and `high` set pixel ratio, mesh detail, fur layers, camera size and vision rate. Phones and tablets never get `high`, whatever their specs say, and budget phones are recognised by their graphics chip. `low` runs at a steady 30 fps, and its 3D cards are drawn once and then hold still, so menus use no GPU at all. Add `?quality=low` (or `mid`, `high`) to the address to test a tier.
- **Governor** (`src/three/PerfGovernor.tsx`): if frames keep arriving late, it lowers resolution, then fur layers and edge sharpening, then settles on a steady 30 fps. It never steps back up, so the picture doesn't flicker between settings.
- **One loop** (`src/frameLoop.ts`): vision, gestures, cursor, 3D and cards share a single `requestAnimationFrame` loop in a fixed order, capped at 60 fps. In WebXR the AR clock drives it.
- **Pets:** meshes are built in a Web Worker (`petBake.worker.ts`). Colour noise is baked into the vertices, fur is one instanced draw call with the outer layers first, and touches test a simple egg shape instead of every triangle.
- **Scenery:** everything in a world that never moves is one mesh and one draw call (`flatten` in `environments/index.ts`). There are no decorative particles; crumbs, sparkles and hearts only appear as feedback and cost nothing in between.
- **Cards** (`src/three/liveViews.ts`): each 3D card has its own small canvas, loads only when visible and is redrawn only when it moves. During AR on phones the cards hold still.
- **Vision:** the hand tracker only glances a few times a second until a hand appears, the person mask almost stops when nobody is in view, and on phones the two models never run on the same camera frame. Phones follow one hand, so the clap gesture is for computers.
- **Also:** no real-time shadows (soft blob shadows instead) and no post-processing; repeated parts use `InstancedMesh`; screens and GLB loaders are code-split; the camera, sensors and XR sessions always stop when leaving AR. Foods are CC0 Kenney Food Kit GLBs with built-in fallbacks.

## Browser support

Works in every browser with **WebGL 2**: Chrome/Edge 87+, Firefox 78+, Safari & iOS/iPadOS 15+,
Samsung Internet 14+, Opera 73+. The build transpiles JS and lowers/prefixes CSS for these
targets (`vite.config.ts`). Tested end-to-end in Chromium (Edge), Firefox and WebKit (Safari's engine).

- Browsers without WebGL 2 get a friendly “please update your browser” screen instead of a crash.
- If the phone drops the 3D canvas (common when switching apps on iOS), it rebuilds automatically.
- Sound unlocks on the first tap on every browser, including older iOS.
- The game is AR-only: the best mode for the device is picked and started automatically (WebXR, then Floor AR, then Camera Play); devices with no camera see an explanation instead.

## Pet animations

Every pet has a full set of procedural animations (no download, smooth on low-end phones):
idle breathing and blinking, random fidgets (sniffing, hops, grooming, paw licks, stretches, meows, play bows, barks, tail wags,
pecking, wing flaps), watching the food while it is dragged, excitement as it reaches the bowl,
then **walk → sniff → bites (crumbs fly, food shrinks, bowl wobbles) → chew → “yum” → happy hop with hearts and sparkles**.
Unsafe food: sniff → polite “no thanks” (lean back, head shake), the food is nudged out → “?”.
Tap a pet at any time to make it giggle.

## Data sources

- Nutrition: USDA FoodData Central (SR Legacy, FDC IDs in `foods.json`); Feedipedia (timothy hay); NRC (1994) Nutrient Requirements of Poultry (chick starter); AAFCO nutrient profiles (cat and puppy food minimums).
- Feeding rules: House Rabbit Society, RSPCA, Cornell Feline Health Center, ASPCA Poison Control, WSAVA, AAFCO, Merck Veterinary Manual (links in `feedingRules.json`).

**This is a learning game, not veterinary advice.** Always ask a vet before changing a real animal's diet.

## Pet worlds

Each pet has its own themed world in `src/three/environments` (meadow, living room, backyard, farmyard). Tap the props to play with them (carrot patch, yarn ball, sprinkler, pond...), and watch for the golden star that floats up now and then. Every world also has a friendly butterfly.

## Offline and slow connections

A service worker (`public/sw.js`) caches the game after the first visit. Heavy files (music) are skipped on data-saver / 2G connections, and three.js, React and the app code are split into separate cached chunks.

## People, hands and the pet

All vision runs on the device using MediaPipe (Apache-2.0): a selfie segmenter and a hand landmarker (21 points per hand). Nothing is recorded or sent anywhere.

- **Works everywhere:** the models (`public/models`) and the WASM runtime (copied from `node_modules` into `mediapipe/` at build time) come from the game's own site, with the CDN as a backup. The service worker keeps them, so hands work offline and behind CDN blocks. On good connections they are stored in the background after the first visit. On slow ones they load when AR starts ("Getting hand magic ready…", touch works meanwhile), and loading retries when the connection comes back.
- **Every device:** the models run in a Web Worker (`vision.worker.ts`). On browsers without module workers the same code (`visionCore.ts`) runs on the main thread at a gentler rate. How hard they work depends on the device tier (see Performance notes); the weakest devices skip the person mask but keep hands. GPU is used when possible, with CPU fallback per model.

- **Occlusion and edges:** the person mask is smoothed over time (and follows fast moves without trails), then combined with an exact hand shape drawn from the hand landmarks. It is applied inside the 3D render (`src/three/Occluder.tsx`) with joint bilateral upsampling guided by the full-resolution camera picture, so the cut-out snaps to the real outline of hair, shoulders and fingers. Pixels away from any edge skip the filter.
- **Play with real hands** (`src/ar/handInput.ts`): pinch your thumb and index finger to press. Pinch a food in the basket, move it to the bowl and let go to feed. Pinch-tap props, buttons and quiz answers. Wave an open hand over the pet to pet it. An on-screen ring follows your fingertips.
- **Accurate fingers:** the hand model sees frames up to 640 px (480 px on phones). Each hand keeps its own track and smoothing filter, matched by position and left/right, so two hands never swap. A One Euro filter is tuned to stay still without jitter and keep up with fast moves without lag. Pinch and finger shapes use MediaPipe's 3D world landmarks: joint angles and true 3D distances, so tilting or turning the hand doesn't change them. Pinch thresholds were tuned on real hands (pinched ≈ 0.1–0.15, open ≥ 0.5).
- **Hand tricks** (`src/ar/gestures.ts` recognises the hand shape, `handInput.ts` the motion):
  - Hold a flat open hand still: the pet hops onto your palm and rides along. Close your hand or take it away and it hops back down.
  - Wave: the pet waves back. (Stroking back and forth on the pet itself is petting.)
  - Thumbs up: a happy twirl. Peace sign: the pet sits up and begs.
  - Point: the pet watches your finger and the world's butterfly flies over to it.
  - Clap: every prop in the world plays at once. Fist: nap time (tap or pet it to wake it up).
- **WebXR phones:** the game asks for `camera-access` so hands and people work in full AR too; if the phone doesn't grant it, touch is used.

## Floor detection

In WebXR, 9 hit-test rays fan out around the screen centre. Floor points that disagree with the median height are rejected, the floor height is smoothed over time, and a spot only counts as found once several rays agree for a few frames. The scan dots are shown around the reticle. After placing, the pet stays on an anchor, or the floor height keeps refining if anchors aren't supported.