/**
 * Align variant/outfit skeleton bind-pose world orientations to match a base character GLB.
 *
 * Why: Every independently auto-rigged outfit/variant gets different local bone axes (often 20°-150° off
 * at shoulders/clavicles/arms). Playing the base character's shared animation clips directly on the outfit
 * causes severe shoulder collapse or twisted arms. This tool reorients every shared `mixamorig:*` bone's
 * world rotation to match the base character while keeping bone positions, non-bone sockets, and the
 * rest-pose mesh completely unchanged (recomputes IBM' = W'^-1 * W * IBM).
 *
 * Usage:
 *   node stage3-refine/glb/align_bones.ts --base <base.glb> [--tol 0.5] [--check] <variant.glb> [...]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { NodeIO, type Node } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three';

const { values: opt, positionals: targets } = parseArgs({
  allowPositionals: true,
  options: {
    base: { type: 'string' },
    tol: { type: 'string', default: '0.5' },
    check: { type: 'boolean', default: false },
  },
});

if (!opt.base || !targets.length) {
  console.error('Usage: node stage3-refine/glb/align_bones.ts --base <base.glb> [--tol 0.5] [--check] <variant.glb> [...]');
  process.exit(2);
}
const TOL = Number(opt.tol);

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

const local = (n: Node): THREE.Matrix4 =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(...n.getTranslation()),
    new THREE.Quaternion(...n.getRotation()),
    new THREE.Vector3(...n.getScale()),
  );
const sceneRoots = (doc: Awaited<ReturnType<NodeIO['read']>>): Node[] => doc.getRoot().listScenes().flatMap((s) => s.listChildren());
function worlds(doc: Awaited<ReturnType<NodeIO['read']>>): Map<Node, THREE.Matrix4> {
  const out = new Map<Node, THREE.Matrix4>();
  const visit = (n: Node, parent: THREE.Matrix4): void => {
    const w = parent.clone().multiply(local(n));
    out.set(n, w);
    for (const c of n.listChildren()) visit(c, w);
  };
  for (const r of sceneRoots(doc)) visit(r, new THREE.Matrix4());
  return out;
}
const decompose = (m: THREE.Matrix4): [THREE.Vector3, THREE.Quaternion, THREE.Vector3] => {
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  m.decompose(p, q, s);
  return [p, q, s];
};
const deg = (q: THREE.Quaternion): number => THREE.MathUtils.radToDeg(2 * Math.acos(Math.min(1, Math.abs(q.w))));

const baseDoc = await io.read(opt.base);
const baseW = worlds(baseDoc);
const baseRot = new Map<string, THREE.Quaternion>();
for (const j of baseDoc.getRoot().listSkins()[0]!.listJoints()) {
  baseRot.set(j.getName(), decompose(baseW.get(j)!)[1]);
}

let bad = 0;
for (const path of targets) {
  const name = basename(path);
  const doc = await io.read(path);
  const nodes = doc.getRoot().listNodes();
  const W = worlds(doc);
  const joints = new Set(doc.getRoot().listSkins().flatMap((s) => s.listJoints()));
  const bones = [...joints].filter((j) => j.getName().startsWith('mixamorig:'));
  const aligned = bones.filter((j) => baseRot.has(j.getName()));
  const missing = bones.filter((j) => !baseRot.has(j.getName())).map((j) => j.getName());
  if (missing.length) {
    console.log(`[INFO] ${name}: keeping ${missing.length} extra bone(s) not in base (${missing.slice(0, 4).join(', ')}...)`);
  }

  const diff = aligned.map((j) => [
    j.getName().replace('mixamorig:', ''),
    deg(decompose(W.get(j)!)[1].clone().invert().multiply(baseRot.get(j.getName())!)),
  ] as const);
  const worst = diff.filter(([, d]) => d > TOL).sort((a, b) => b[1] - a[1]);
  if (!worst.length) {
    console.log(`[OK  ] ${name} bone orientations match base (tol ${TOL} deg)`);
    continue;
  }
  const report = worst.slice(0, 8).map(([n, d]) => `${n} ${d.toFixed(1)}°`).join(', ');
  if (opt.check) {
    console.log(`[FAIL] ${name} has ${worst.length} misaligned bones: ${report}`);
    bad++;
    continue;
  }

  const W2 = new Map<Node, THREE.Matrix4>();
  for (const n of nodes) {
    const m = W.get(n);
    if (!m) continue;
    if (!aligned.includes(n)) {
      W2.set(n, m.clone());
      continue;
    }
    const [p, , s] = decompose(m);
    W2.set(n, new THREE.Matrix4().compose(p, baseRot.get(n.getName())!.clone(), s));
  }
  const parentOf = (n: Node): Node | undefined => nodes.find((p) => p.listChildren().includes(n));
  const touched = nodes.filter((n) => W2.has(n) && (aligned.includes(n) || aligned.includes(parentOf(n)!)));

  const glb = readFileSync(path);
  const jsonLen = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jsonLen).toString('utf-8'));
  const binHeader = 20 + jsonLen;
  const binLen = glb.readUInt32LE(binHeader);
  if (glb.readUInt32LE(binHeader + 4) !== 0x004e4942) throw new Error(`${name}: second chunk is not BIN`);
  const bin = glb.subarray(binHeader + 8, binHeader + 8 + binLen);

  for (const n of touched) {
    const parent = parentOf(n);
    const l = (parent ? W2.get(parent)! : new THREE.Matrix4()).clone().invert().multiply(W2.get(n)!);
    const [p, q] = decompose(l);
    const node = json.nodes[nodes.indexOf(n)];
    node.translation = p.toArray();
    node.rotation = q.toArray();
  }

  const extra: Buffer[] = [];
  let offset = binLen;
  const binBuffer = json.buffers.findIndex((b: { uri?: string }) => b.uri === undefined);
  for (const [si, skin] of doc.getRoot().listSkins().entries()) {
    const js = skin.listJoints();
    const ibm = skin.getInverseBindMatrices();
    if (!ibm) throw new Error(`${name}: skin has no inverseBindMatrices`);
    const out = new Float32Array(js.length * 16);
    js.forEach((j, i) => {
      const old = new THREE.Matrix4().fromArray(ibm.getElement(i, new Array(16).fill(0)));
      out.set((aligned.includes(j) ? W2.get(j)!.clone().invert().multiply(W.get(j)!).multiply(old) : old).elements, i * 16);
    });
    const bytes = Buffer.from(out.buffer);
    json.bufferViews.push({ buffer: binBuffer, byteOffset: offset, byteLength: bytes.length });
    json.accessors.push({ bufferView: json.bufferViews.length - 1, componentType: 5126, count: js.length, type: 'MAT4' });
    json.skins[si].inverseBindMatrices = json.accessors.length - 1;
    extra.push(bytes);
    offset += bytes.length;
  }

  const newBin = Buffer.concat([bin, ...extra]);
  const binOut = Buffer.concat([newBin, Buffer.alloc((4 - (newBin.length % 4)) % 4)]);
  json.buffers[binBuffer].byteLength = binOut.length;

  let text = JSON.stringify(json);
  while (Buffer.byteLength(text) % 4) text += ' ';
  const head = Buffer.from(text, 'utf-8');
  const total = 12 + 8 + head.length + 8 + binOut.length;
  const outBuf = Buffer.alloc(total);
  glb.copy(outBuf, 0, 0, 12);
  outBuf.writeUInt32LE(total, 8);
  outBuf.writeUInt32LE(head.length, 12);
  outBuf.writeUInt32LE(0x4e4f534a, 16);
  head.copy(outBuf, 20);
  outBuf.writeUInt32LE(binOut.length, 20 + head.length);
  outBuf.writeUInt32LE(0x004e4942, 24 + head.length);
  binOut.copy(outBuf, 28 + head.length);
  writeFileSync(path, outBuf);
  console.log(`[DONE] ${name} aligned ${worst.length} bone(s) to ${basename(opt.base)}: ${report}`);
}
process.exitCode = bad ? 1 : 0;
