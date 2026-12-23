/**
 * Rounds the low-poly food GLBs ahead of time, so phones don't have to do it on every visit.
 * Rewrites public/models/food/*.glb in place and marks them, so running it again changes nothing.
 * Normals are left out (one per triangle corner, most of the file); the game works them out in no time.
 * Then every food is packed: positions, texture coordinates and normals become small whole numbers
 * (KHR_mesh_quantization, which needs no decoder), and tangents, which the game never uses, are dropped.
 * Run `npm run smooth-foods` after adding a food GLB. (The game still smooths unmarked ones itself.)
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { BufferAttribute, BufferGeometry } from 'three';
import { LoopSubdivision } from 'three-subdivide';

const DIR = new URL('../public/models/food/', import.meta.url);
const KEEP_CORNERS = /carton|can\.glb/; // boxy packaging, same rule as smoothShading() in src/three/models.ts
const TYPES = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const ATTRIBUTES = { POSITION: 'position', NORMAL: 'normal', TEXCOORD_0: 'uv' };

function readAccessor(json, bin, i) {
  const a = json.accessors[i], view = json.bufferViews[a.bufferView];
  const T = TYPES[a.componentType], n = WIDTH[a.type];
  if (!T || a.sparse || (view.byteStride && view.byteStride !== n * T.BYTES_PER_ELEMENT)) throw new Error('unsupported accessor layout');
  const from = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  return new BufferAttribute(new T(bin.slice(from, from + a.count * n * T.BYTES_PER_ELEMENT)), n);
}

/** Shares points that are exactly the same, without moving anything. */
function weld(g) {
  const names = Object.keys(g.attributes), count = g.attributes.position.count;
  const seen = new Map(), index = [], data = Object.fromEntries(names.map((n) => [n, []]));
  for (let i = 0; i < count; i++) {
    const values = names.map((n) => Array.from(g.attributes[n].array.subarray(i * g.attributes[n].itemSize, (i + 1) * g.attributes[n].itemSize)));
    const key = values.join('|');
    let at = seen.get(key);
    if (at === undefined) {
      seen.set(key, (at = seen.size));
      names.forEach((n, k) => data[n].push(...values[k]));
    }
    index.push(at);
  }
  return { count: seen.size, index: seen.size < 65536 ? new Uint16Array(index) : new Uint32Array(index), data };
}

const COMPONENT = new Map([[Int8Array, 5120], [Uint8Array, 5121], [Int16Array, 5122], [Uint16Array, 5123], [Uint32Array, 5125], [Float32Array, 5126]]);

function readGlb(file) {
  const glb = readFileSync(new URL(file, DIR));
  const jsonLength = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString());
  const start = 20 + jsonLength + 8;
  const primitives = json.meshes.flatMap((m) => m.primitives);
  return {
    size: glb.length,
    json,
    primitives,
    bin: glb.buffer.slice(glb.byteOffset + start, glb.byteOffset + glb.length),
    plain: !json.images?.some((i) => i.bufferView !== undefined) && !json.animations && !json.skins && !primitives.some((p) => p.targets),
  };
}

/** Collects the binary data of a new GLB. `width` = numbers per item, including padding. */
function glbWriter() {
  const chunks = [], views = [], accessors = [];
  let offset = 0;
  return {
    add(array, type, target, extra = {}, width = WIDTH[type]) {
      const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
      const pad = (4 - (bytes.length % 4)) % 4;
      views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, ...(width !== WIDTH[type] && { byteStride: width * array.BYTES_PER_ELEMENT }), target });
      chunks.push(bytes, Buffer.alloc(pad));
      offset += bytes.length + pad;
      accessors.push({ bufferView: views.length - 1, componentType: COMPONENT.get(array.constructor), count: array.length / width, type, ...extra });
      return accessors.length - 1;
    },
    save(file, json) {
      json.accessors = accessors;
      json.bufferViews = views;
      json.buffers = [{ byteLength: offset }];
      const text = Buffer.from(JSON.stringify(json));
      const jsonChunk = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
      const head = Buffer.alloc(20), binHead = Buffer.alloc(8);
      head.writeUInt32LE(0x46546c67, 0);
      head.writeUInt32LE(2, 4);
      head.writeUInt32LE(28 + jsonChunk.length + offset, 8);
      head.writeUInt32LE(jsonChunk.length, 12);
      head.writeUInt32LE(0x4e4f534a, 16);
      binHead.writeUInt32LE(offset, 0);
      binHead.writeUInt32LE(0x004e4942, 4);
      const out = Buffer.concat([head, jsonChunk, binHead, ...chunks]);
      writeFileSync(new URL(file, DIR), out);
      return out.length;
    },
  };
}

function smooth(file) {
  if (KEEP_CORNERS.test(file)) return;
  const { size, json, primitives, bin, plain } = readGlb(file);
  if (primitives.every((p) => p.extras?.smoothed)) return;
  if (!plain) {
    console.warn(`- ${file}: has embedded pictures or animation, left for the game to smooth`);
    return;
  }
  const { add, save } = glbWriter();

  let before = 0, after = 0;
  for (const p of primitives) {
    const g = new BufferGeometry();
    for (const [key, name] of Object.entries(ATTRIBUTES)) if (p.attributes[key] !== undefined) g.setAttribute(name, readAccessor(json, bin, p.attributes[key]));
    if (p.indices !== undefined) g.setIndex(readAccessor(json, bin, p.indices));
    before += (g.index ?? g.attributes.position).count / 3;
    // Same settings as smoothShading() in src/three/models.ts.
    const smooth = LoopSubdivision.modify(g, 1, { split: true, uvSmooth: false, preserveEdges: false, maxTriangles: 12000 });
    smooth.deleteAttribute('normal');
    const { index, data } = weld(smooth);
    after += index.length / 3;
    p.attributes = {};
    for (const [key, name] of Object.entries(ATTRIBUTES)) {
      if (!data[name]) continue;
      const array = new Float32Array(data[name]);
      const bounds = key === 'POSITION' ? { min: [0, 1, 2].map((c) => array.reduce((m, v, i) => (i % 3 === c ? Math.min(m, v) : m), Infinity)), max: [0, 1, 2].map((c) => array.reduce((m, v, i) => (i % 3 === c ? Math.max(m, v) : m), -Infinity)) } : {};
      p.attributes[key] = add(array, key === 'TEXCOORD_0' ? 'VEC2' : 'VEC3', 34962, bounds);
    }
    p.indices = add(index, 'SCALAR', 34963);
    p.extras = { ...p.extras, smoothed: true };
  }

  const out = save(file, json);
  console.log(`✔ ${file}: ${before} → ${after} triangles, ${(size / 1024).toFixed(0)} → ${(out / 1024).toFixed(0)} kB`);
}

/** Vertex data must start on 4-byte boundaries, so three numbers are padded to four. */
function packVec3(array, Type, scale) {
  const out = new Type((array.length / 3) * 4);
  for (let i = 0; i < array.length; i++) out[Math.floor(i / 3) * 4 + (i % 3)] = Math.round(array[i] * scale);
  return out;
}

function pack(file) {
  const { size, json, primitives, bin, plain } = readGlb(file);
  if (json.extensionsUsed?.includes('KHR_mesh_quantization')) return;
  const known = (p) => p.indices !== undefined && !p.extensions && Object.keys(p.attributes).every((k) => k in ATTRIBUTES || k === 'TANGENT');
  const usesTangents = json.materials?.some((m) => m.normalTexture);
  const meshNodes = json.nodes.filter((n) => n.mesh !== undefined);
  if (!plain || usesTangents || !primitives.every(known) || meshNodes.some((n) => n.children || n.matrix)) {
    console.warn(`- ${file}: unusual layout, not packed`);
    return;
  }
  const read = (i) => readAccessor(json, bin, i).array;
  const uvs = primitives.flatMap((p) => (p.attributes.TEXCOORD_0 === undefined ? [] : [read(p.attributes.TEXCOORD_0)]));
  if (uvs.some((uv) => uv.some((v) => v < 0 || v > 1))) {
    console.warn(`- ${file}: repeats its texture, not packed`);
    return;
  }

  const { add, save } = glbWriter();
  const packed = json.meshes.map((mesh) => {
    // One scale for all axes and no shift, so the food's colour noise (based on position) looks the same.
    const range = mesh.primitives.reduce((m, p) => read(p.attributes.POSITION).reduce((a, v) => Math.max(a, Math.abs(v)), m), 0) || 1;
    const list = mesh.primitives.map((p) => {
      const attributes = {};
      const position = packVec3(read(p.attributes.POSITION), Int16Array, 32767 / range);
      const axis = (c) => position.filter((_, i) => i % 4 === c);
      const bounds = (pick) => [0, 1, 2].map((c) => axis(c).reduce((a, v) => pick(a, v)));
      attributes.POSITION = add(position, 'VEC3', 34962, { normalized: true, min: bounds(Math.min), max: bounds(Math.max) }, 4);
      if (p.attributes.NORMAL !== undefined) attributes.NORMAL = add(packVec3(read(p.attributes.NORMAL), Int8Array, 127), 'VEC3', 34962, { normalized: true }, 4);
      if (p.attributes.TEXCOORD_0 !== undefined) attributes.TEXCOORD_0 = add(Uint16Array.from(read(p.attributes.TEXCOORD_0), (v) => Math.round(v * 65535)), 'VEC2', 34962, { normalized: true });
      return { ...p, attributes, indices: add(read(p.indices), 'SCALAR', 34963) };
    });
    return { range, list };
  });
  json.meshes.forEach((mesh, i) => (mesh.primitives = packed[i].list));
  for (const n of meshNodes) n.scale = (n.scale ?? [1, 1, 1]).map((v) => v * packed[n.mesh].range);
  json.extensionsUsed = [...(json.extensionsUsed ?? []), 'KHR_mesh_quantization'];
  json.extensionsRequired = [...(json.extensionsRequired ?? []), 'KHR_mesh_quantization'];
  const out = save(file, json);
  console.log(`✔ ${file}: packed, ${(size / 1024).toFixed(1)} → ${(out / 1024).toFixed(1)} kB`);
}

for (const file of readdirSync(DIR).filter((f) => f.endsWith('.glb'))) {
  smooth(file);
  pack(file);
}
