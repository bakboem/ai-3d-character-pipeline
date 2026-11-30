/**
 * Inject a `Root` node (rotated -90° around X by default, or copied from `--base <base.glb>`)
 * between `Armature` and `mixamorig:Hips`.
 *
 * Why: Mixamo animation libraries store Root/Hips tracks expecting a `Root` layer (-90° X) between
 * Armature and Hips. Models exported from Tripo Studio MCP/Canvas omit this layer, causing the
 * character to tip 90° flat when animations play. This tool inserts `Root` and converts Hips' local
 * transform into Root space so the world transform, rest pose, and inverse bind matrices stay intact.
 *
 * Usage:
 *   node stage3-refine/glb/add_root.ts [--base <base.glb>] [--check] <model.glb> [...]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import * as THREE from 'three';

const { values: opt, positionals: models } = parseArgs({
  allowPositionals: true,
  options: {
    base: { type: 'string' },
    check: { type: 'boolean', default: false },
  },
});

if (!models.length) {
  console.error('Usage: node stage3-refine/glb/add_root.ts [--base <base.glb>] [--check] <model.glb> [...]');
  process.exit(2);
}

interface GltfNode {
  name?: string;
  translation?: number[];
  rotation?: number[];
  scale?: number[];
  matrix?: number[];
  children?: number[];
}
interface Gltf {
  nodes: GltfNode[];
  scenes: { nodes: number[] }[];
}

function readGlb(path: string): { glb: Buffer; json: Gltf; jsonLen: number } {
  const glb = readFileSync(path);
  const jsonLen = glb.readUInt32LE(12);
  return { glb, jsonLen, json: JSON.parse(glb.subarray(20, 20 + jsonLen).toString('utf-8')) as Gltf };
}

const localMat = (n: GltfNode): THREE.Matrix4 =>
  n.matrix
    ? new THREE.Matrix4().fromArray(n.matrix)
    : new THREE.Matrix4().compose(
        new THREE.Vector3(...(n.translation ?? [0, 0, 0])),
        new THREE.Quaternion(...(n.rotation ?? [0, 0, 0, 1])),
        new THREE.Vector3(...(n.scale ?? [1, 1, 1])),
      );

// Default Root node: -90° rotation around X (standard Mixamo/Blender glTF Root transform)
let baseRoot: GltfNode = {
  name: 'Root',
  translation: [0, 0, 0],
  rotation: [-Math.SQRT1_2, 0, 0, Math.SQRT1_2],
  scale: [1, 1, 1],
};
if (opt.base) {
  const found = readGlb(opt.base).json.nodes.find((n) => n.name === 'Root');
  if (!found) throw new Error(`Base model ${opt.base} does not contain a Root node`);
  baseRoot = found;
}
const rootLocal = localMat(baseRoot);

let bad = 0;
for (const path of models) {
  const name = basename(path);
  const { glb, json, jsonLen } = readGlb(path);
  if (json.nodes.some((n) => n.name === 'Root')) {
    console.log(`[OK  ] ${name} already has Root`);
    continue;
  }
  const hips = json.nodes.findIndex((n) => n.name === 'mixamorig:Hips');
  if (hips < 0) throw new Error(`${name}: missing mixamorig:Hips`);
  if (opt.check) {
    console.log(`[TODO] ${name} is missing Root`);
    bad++;
    continue;
  }

  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  rootLocal.clone().invert().multiply(localMat(json.nodes[hips]!)).decompose(p, q, s);
  const h = json.nodes[hips]!;
  delete h.matrix;
  h.translation = p.toArray();
  h.rotation = q.toArray();
  h.scale = s.toArray();

  const rootIdx = json.nodes.length;
  json.nodes.push({
    name: 'Root',
    ...(baseRoot.matrix
      ? { matrix: baseRoot.matrix }
      : { translation: baseRoot.translation, rotation: baseRoot.rotation, scale: baseRoot.scale }),
    children: [hips],
  });
  const parent = json.nodes.find((n) => n.children?.includes(hips) && n !== json.nodes[rootIdx]);
  const siblings = parent ? parent.children! : json.scenes.find((sc) => sc.nodes.includes(hips))?.nodes;
  if (!siblings) throw new Error(`${name}: could not find parent of mixamorig:Hips`);
  siblings[siblings.indexOf(hips)] = rootIdx;

  let text = JSON.stringify(json);
  while (Buffer.byteLength(text) % 4) text += ' ';
  const head = Buffer.from(text, 'utf-8');
  const rest = glb.subarray(20 + jsonLen);
  const out = Buffer.alloc(20 + head.length + rest.length);
  glb.copy(out, 0, 0, 12);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(head.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  head.copy(out, 20);
  rest.copy(out, 20 + head.length);
  writeFileSync(path, out);
  console.log(`[DONE] ${name} injected Root above mixamorig:Hips`);
}
if (opt.check && bad) process.exitCode = 1;
