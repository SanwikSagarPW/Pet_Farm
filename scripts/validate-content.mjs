// Checks that all game content is complete and consistent. Runs before every build
// (`npm run validate`) so a missing feeding rule or broken reference is caught early.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (f) => JSON.parse(fs.readFileSync(path.join(root, 'src/data', f), 'utf8'));

const { animals } = load('animals.json');
const { foods } = load('foods.json');
const { rules, sources, classes } = load('feedingRules.json');
const { questions } = load('challenges.json');

const errors = [];
const err = (m) => errors.push(m);

const unique = (list, what) => {
  const seen = new Set();
  for (const x of list) {
    if (!x.id) err(`${what} without an id`);
    if (seen.has(x.id)) err(`Duplicate ${what} id "${x.id}"`);
    seen.add(x.id);
  }
  return seen;
};
const animalIds = unique(animals, 'animal');
const foodIds = unique(foods, 'food');
unique(questions, 'question');

const checkModel = (model, owner) => {
  if (!model || (!model.glb && !model.procedural)) return err(`${owner}: needs model.glb or model.procedural`);
  if (model.glb && !fs.existsSync(path.join(root, 'public', model.glb))) err(`${owner}: GLB not found at public${model.glb}`);
};

for (const a of animals) {
  for (const k of ['name', 'species', 'intro', 'dietTip', 'realHeightM']) if (a[k] == null) err(`animal ${a.id}: missing ${k}`);
  checkModel(a.model, `animal ${a.id}`);
  if (a.home && !['hutch', 'barn', 'coop', 'cathouse', 'kennel'].includes(a.home)) err(`animal ${a.id}: home must be hutch, barn, coop, cathouse or kennel`);
  if (!rules[a.id]) { err(`animal ${a.id}: no feeding rules`); continue; }
  if (!Object.values(rules[a.id]).some((r) => r.class === 'STAPLE')) err(`animal ${a.id}: has no STAPLE food`);
}

for (const f of foods) {
  for (const k of ['name', 'category', 'kidFact', 'fact', 'serving', 'nutrition']) if (!f[k]) err(`food ${f.id}: missing ${k}`);
  checkModel(f.model, `food ${f.id}`);
  const src = f.nutrition?.source?.id;
  if (!src || !sources[src]) err(`food ${f.id}: nutrition source "${src}" not in feedingRules.json sources`);
  if (f.serving?.source && !sources[f.serving.source]) err(`food ${f.id}: serving source "${f.serving.source}" unknown`);
  for (const [k, v] of Object.entries(f.nutrition?.values ?? {})) if (typeof v !== 'number' || v < 0) err(`food ${f.id}: bad value ${k}=${v}`);
  for (const a of animals) if (!rules[a.id]?.[f.id]) err(`missing feeding rule: ${a.id} + ${f.id}`);
}

for (const [animalId, byFood] of Object.entries(rules)) {
  if (!animalIds.has(animalId)) err(`rules for unknown animal "${animalId}"`);
  for (const [foodId, r] of Object.entries(byFood)) {
    if (!foodIds.has(foodId)) err(`rule ${animalId}+${foodId}: unknown food`);
    if (!classes[r.class]) err(`rule ${animalId}+${foodId}: bad class "${r.class}"`);
    if (!r.say || !r.why) err(`rule ${animalId}+${foodId}: needs "say" and "why"`);
    if (!r.sources?.length) err(`rule ${animalId}+${foodId}: needs at least one source`);
    for (const s of r.sources ?? []) if (!sources[s]) err(`rule ${animalId}+${foodId}: unknown source "${s}"`);
  }
}

for (const q of questions) {
  if (!q.options?.[q.answer]) err(`question ${q.id}: answer index out of range`);
  for (const o of q.options ?? []) if (o.foodId && !foodIds.has(o.foodId)) err(`question ${q.id}: unknown food "${o.foodId}"`);
}

if (errors.length) {
  console.error(`\n✖ Content check failed (${errors.length}):\n  - ${errors.join('\n  - ')}\n`);
  process.exit(1);
}
console.log(`✔ Content OK: ${animals.length} animals, ${foods.length} foods, ${questions.length} questions, ${animals.length * foods.length} feeding rules.`);
