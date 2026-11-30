/**
 * Align Foot & ToeBase bind-pose orientations to standard Mixamo planted-flat ground orientation.
 *
 * When playing shared Mixamo animations using local bone rotations, Tripo auto-rigged Foot/ToeBase
 * bones often tilt 24°-35° relative to the animation's flat-ground pose, making boots clip or hover.
 * This tool applies the minimal rotation to Foot/ToeBase bind poses and recomputes Inverse Bind
 * Matrices (IBM' = W'^-1 * W * IBM) so the rest-pose mesh stays visually identical while animations
 * plant feet flat on the ground. Patches GLB JSON+BIN directly without recompressing mesh/textures.
 *
 * Usage:
 *   node stage3-refine/glb/align_feet.ts [--check] <model.glb> [...]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { NodeIO, type Node } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three';

const LEG = /^mixamorig:(Left|Right)(Foot|ToeBase)$/;
const TOLERANCE_DEG = 0.05;

const args = process.argv.slice(2);
const check = args.includes('--check');
const files = args.filter((a) => !a.startsWith('--'));
if (!files.length) {
  console.error('Usage: node stage3-refine/glb/align_feet.ts [--check] <model.glb> [...]');
  process.exit(2);
}

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

const local = (n: Node): THREE.Matrix4 =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(...n.getTranslation()),
    new THREE.Quaternion(...n.getRotation()),
    new THREE.Vector3(...n.getScale()),
  );

function worlds(nodes: readonly Node[], roots: readonly Node[]): Map<Node, THREE.Matrix4> {
  const out = new Map<Node, THREE.Matrix4>();
  const visit = (n: Node, parent: THREE.Matrix4): void => {
    const w = parent.clone().multiply(local(n));
    out.set(n, w);
    for (const c of n.listChildren()) visit(c, w);
  };
  for (const r of roots) visit(r, new THREE.Matrix4());
  for (const n of nodes) if (!out.has(n)) throw new Error(`Node ${n.getName()} is detached from scene`);
  return out;
}

const sceneRoots = (doc: Awaited<ReturnType<NodeIO['read']>>): Node[] => doc.getRoot().listScenes().flatMap((s) => s.listChildren());
const rot = (m: THREE.Matrix4): THREE.Quaternion => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(m));

// Standard Mixamo planted-flat local up-vectors measured across neutral idle clips on biped_skeleton
const UP = new THREE.Vector3(0, 1, 0);
const plantedUp = new Map<string, THREE.Vector3>([
  ['mixamorig:LeftToeBase', new THREE.Vector3(0.18411236140922602, -0.5872010032862064, 0.7882243463101044)],
  ['mixamorig:LeftFoot', new THREE.Vector3(0.2161764003079226, -0.6009457973156237, 0.7695010803362125)],
  ['mixamorig:RightToeBase', new THREE.Vector3(-0.2070359836912272, -0.5811941958809784, 0.7869875527168577)],
  ['mixamorig:RightFoot', new THREE.Vector3(-0.1410421431706677, -0.5910308305587154, 0.7942226836214764)],
]);

let bad = 0;
for (const file of files) {
  const doc = await io.read(file);
  const nodes = doc.getRoot().listNodes();
  const W = worlds(nodes, sceneRoots(doc));
  const legs = nodes.filter((n) => LEG.test(n.getName()) && plantedUp.has(n.getName()));
  const fix = new Map(
    legs.map((n) => [
      n,
      new THREE.Quaternion().setFromUnitVectors(
        plantedUp.get(n.getName())!.clone().applyQuaternion(rot(W.get(n)!)).normalize(),
        UP,
      ),
    ]),
  );
  const diff = legs.map((n) => THREE.MathUtils.radToDeg(2 * Math.acos(Math.min(1, Math.abs(fix.get(n)!.w)))));
  const worst = Math.max(...diff);
  const name = basename(file);
  if (worst < TOLERANCE_DEG) {
    console.log(`[OK  ] ${name} feet already aligned`);
    continue;
  }
  if (check) {
    console.log(`[TODO] ${name} max foot tilt ${worst.toFixed(1)} deg`);
    bad++;
    continue;
  }

  const W2 = new Map<Node, THREE.Matrix4>();
  for (const n of nodes) {
    const m = W.get(n)!;
    if (!legs.includes(n)) {
      W2.set(n, m.clone());
      continue;
    }
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    m.decompose(p, q, s);
    W2.set(n, new THREE.Matrix4().compose(p, fix.get(n)!.clone().multiply(q), s));
  }
  const touched = nodes.filter((n) => legs.includes(n) || nodes.some((p) => legs.includes(p) && p.listChildren().includes(n)));
  const parentOf = (n: Node): Node | undefined => nodes.find((p) => p.listChildren().includes(n));

  const glb = readFileSync(file);
  const jsonLen = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jsonLen).toString('utf-8'));
  const binHeader = 20 + jsonLen;
  const binLen = glb.readUInt32LE(binHeader);
  if (glb.readUInt32LE(binHeader + 4) !== 0x004e4942) throw new Error(`${name}: second GLB chunk is not BIN`);
  const bin = glb.subarray(binHeader + 8, binHeader + 8 + binLen);

  for (const n of touched) {
    const idx = nodes.indexOf(n);
    const parent = parentOf(n);
    const pw = parent ? W2.get(parent)! : new THREE.Matrix4();
    const l = pw.clone().invert().multiply(W2.get(n)!);
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    l.decompose(p, q, s);
    json.nodes[idx].translation = p.toArray();
    json.nodes[idx].rotation = q.toArray();
  }

  const extra: Buffer[] = [];
  let offset = binLen;
  const binBuffer = json.buffers.findIndex((b: { uri?: string }) => b.uri === undefined);
  for (const [si, skin] of doc.getRoot().listSkins().entries()) {
    const joints = skin.listJoints();
    const ibm = skin.getInverseBindMatrices();
    if (!ibm) throw new Error(`${name}: skin has no inverseBindMatrices`);
    const out = new Float32Array(joints.length * 16);
    joints.forEach((j, i) => {
      const old = new THREE.Matrix4().fromArray(ibm.getElement(i, new Array(16).fill(0)));
      const m = legs.includes(j) ? W2.get(j)!.clone().invert().multiply(W.get(j)!).multiply(old) : old;
      out.set(m.elements, i * 16);
    });
    const bytes = Buffer.from(out.buffer);
    json.bufferViews.push({ buffer: binBuffer, byteOffset: offset, byteLength: bytes.length });
    json.accessors.push({ bufferView: json.bufferViews.length - 1, componentType: 5126, count: joints.length, type: 'MAT4' });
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
  writeFileSync(file, outBuf);
  console.log(`[DONE] ${name} aligned feet (tilted ${diff.map((d) => d.toFixed(1)).join(' / ')} deg)`);
}
process.exitCode = bad ? 1 : 0;
