/**
 * Copy hand sockets (`socket_hand_R`, `socket_hand_L`, `socket_grip_L`) from a base character GLB
 * onto one or more outfit/variant GLBs, with optional fist-center cross-section offset (`--fist-offset`).
 *
 * Run AFTER `align_bones.ts` so both models share identical hand-bone orientations.
 * Patches only the GLB JSON chunk (mesh/texture bytes stay untouched).
 *
 * Usage:
 *   node stage3-refine/glb/set_hand_sockets.ts --base <base.glb> [--fist-offset] [--check] <variant.glb> [...]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three';

const SOCKETS = ['socket_hand_R', 'socket_hand_L', 'socket_grip_L'];
const FIST: Record<string, [string, 'Right' | 'Left']> = {
  socket_hand_R: ['socket_hand_R', 'Right'],
  socket_hand_L: ['socket_grip_L', 'Left'],
  socket_grip_L: ['socket_grip_L', 'Left'],
};
const SLAB = 0.025;

const { values: opt, positionals: targets } = parseArgs({
  allowPositionals: true,
  options: {
    base: { type: 'string' },
    'fist-offset': { type: 'boolean', default: false },
    check: { type: 'boolean', default: false },
  },
});

if (!opt.base || !targets.length) {
  console.error('Usage: node stage3-refine/glb/set_hand_sockets.ts --base <base.glb> [--fist-offset] [--check] <variant.glb> [...]');
  process.exit(2);
}

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

async function fistCentre(file: string, side: 'Right' | 'Left', t: number[], q: number[]): Promise<THREE.Vector3> {
  const root = (await io.read(file)).getRoot();
  const hand = root.listNodes().find((n) => n.getName() === `mixamorig:${side}Hand`);
  const meshNode = root.listNodes().find((n) => n.getSkin());
  if (!hand || !meshNode) throw new Error(`${file} missing mixamorig:${side}Hand or skinned mesh`);
  const skin = meshNode.getSkin()!, joints = skin.listJoints(), names = joints.map((j) => j.getName());
  if (!joints.includes(hand)) throw new Error(`${file}: ${side}Hand not in skin joints`);
  const toHand = new THREE.Matrix4().fromArray(skin.getInverseBindMatrices()!.getElement(joints.indexOf(hand), []) as number[]);
  const st = new THREE.Vector3(...t);
  const u = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(...q));
  const e1 = new THREE.Vector3().crossVectors(u, Math.abs(u.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1)).normalize();
  const e2 = new THREE.Vector3().crossVectors(u, e1);
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity], p = new THREE.Vector3();
  for (const prim of meshNode.getMesh()!.listPrimitives()) {
    const P = prim.getAttribute('POSITION')!, J = prim.getAttribute('JOINTS_0')!, W = prim.getAttribute('WEIGHTS_0')!;
    for (let i = 0; i < P.getCount(); i++) {
      const j = J.getElement(i, []) as number[], w = W.getElement(i, []) as number[];
      if (!names[j[w.indexOf(Math.max(...w))]!]!.startsWith(`mixamorig:${side}Hand`)) continue;
      p.fromArray(P.getElement(i, []) as number[]).applyMatrix4(toHand).sub(st);
      if (Math.abs(p.dot(u)) >= SLAB) continue;
      const a = p.dot(e1), b = p.dot(e2);
      lo[0] = Math.min(lo[0]!, a); hi[0] = Math.max(hi[0]!, a);
      lo[1] = Math.min(lo[1]!, b); hi[1] = Math.max(hi[1]!, b);
    }
  }
  if (!(hi[0]! > lo[0]!)) throw new Error(`${file} has no ${side}Hand vertices near grip axis`);
  return e1.multiplyScalar((lo[0]! + hi[0]!) / 2).addScaledVector(e2, (lo[1]! + hi[1]!) / 2);
}

interface GltfNode { name?: string; translation?: number[]; rotation?: number[]; scale?: number[]; matrix?: number[]; children?: number[] }
interface Glb { file: string; bin: Buffer; jsonLen: number; json: { nodes: GltfNode[] } }

function readGlb(file: string): Glb {
  const bin = readFileSync(file);
  const jsonLen = bin.readUInt32LE(12);
  return { file, bin, jsonLen, json: JSON.parse(bin.subarray(20, 20 + jsonLen).toString('utf-8')) as { nodes: GltfNode[] } };
}
const parentOf = (nodes: GltfNode[], i: number): number => nodes.findIndex((n) => n.children?.includes(i));
const same = (a: number[] | undefined, b: number[] | undefined, d: number[]): boolean =>
  (a ?? d).every((v, i) => Math.abs(v - (b ?? d)[i]!) < 1e-6);
const angle = (a: number[] = [0, 0, 0, 1], b: number[] = [0, 0, 0, 1]): number =>
  (2 * Math.acos(Math.min(1, Math.abs(a.reduce((s, v, i) => s + v * b[i]!, 0)))) * 180) / Math.PI;

const base = readGlb(opt.base);
let bad = 0;

for (const file of targets) {
  const name = basename(file);
  const g = readGlb(file);
  const nodes = g.json.nodes;
  const shift = new Map<string, THREE.Vector3>();
  if (opt['fist-offset']) {
    for (const [ref, side] of [['socket_hand_R', 'Right'], ['socket_grip_L', 'Left']] as const) {
      const src = base.json.nodes.find((n) => n.name === ref);
      if (!src) continue;
      const t = src.translation ?? [0, 0, 0], q = src.rotation ?? [0, 0, 0, 1];
      const d = (await fistCentre(g.file, side, t, q)).sub(await fistCentre(base.file, side, t, q));
      shift.set(ref, d);
      console.log(`[INFO] ${name}: ${side} fist-center offset ${(d.length() * 100).toFixed(2)} cm`);
    }
  }

  let changed = false;
  for (const sock of SOCKETS) {
    const bi = base.json.nodes.findIndex((n) => n.name === sock);
    if (bi < 0) continue;
    const src = base.json.nodes[bi]!;
    const parent = base.json.nodes[parentOf(base.json.nodes, bi)]!.name!;
    const pi = nodes.findIndex((n) => n.name === parent);
    if (pi < 0) throw new Error(`${name} missing parent bone ${parent}`);
    if (src.matrix) throw new Error(`Base ${sock} uses matrix transform; expected TRS`);
    const d = shift.get(FIST[sock]![0]);
    const translation = d ? new THREE.Vector3(...(src.translation ?? [0, 0, 0])).add(d).toArray() : src.translation;
    const want: GltfNode = { name: sock, translation, rotation: src.rotation, scale: src.scale };
    const at = nodes.findIndex((n) => n.name === sock);
    const cur = at >= 0 ? nodes[at]! : undefined;
    const ok =
      !!cur &&
      !cur.matrix &&
      parentOf(nodes, at) === pi &&
      same(cur.translation, want.translation, [0, 0, 0]) &&
      same(cur.rotation, want.rotation, [0, 0, 0, 1]) &&
      same(cur.scale, want.scale, [1, 1, 1]);
    if (ok) {
      console.log(`[OK  ] ${name} ${sock}`);
      continue;
    }
    const was = cur ? `was ${angle(cur.rotation, want.rotation).toFixed(1)} deg off` : 'was missing';
    if (opt.check) {
      console.log(`[FAIL] ${name} ${sock} differs from base (${was})`);
      bad++;
      continue;
    }
    const fresh: GltfNode = Object.fromEntries(Object.entries(want).filter(([, v]) => v !== undefined));
    if (cur) {
      nodes[at] = { ...fresh, ...(cur.children ? { children: cur.children } : {}) };
      const op = parentOf(nodes, at);
      if (op !== pi) {
        nodes[op]!.children = nodes[op]!.children!.filter((c) => c !== at);
        nodes[pi]!.children = [...(nodes[pi]!.children ?? []), at];
      }
    } else {
      nodes.push(fresh);
      nodes[pi]!.children = [...(nodes[pi]!.children ?? []), nodes.length - 1];
    }
    changed = true;
    console.log(`[DONE] ${name} ${sock} copied from base (${was})`);
  }

  if (!changed) continue;
  let text = JSON.stringify(g.json);
  while (Buffer.byteLength(text) % 4) text += ' ';
  const head = Buffer.from(text, 'utf-8');
  const rest = g.bin.subarray(20 + g.jsonLen);
  const out = Buffer.alloc(20 + head.length + rest.length);
  g.bin.copy(out, 0, 0, 12);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(head.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  head.copy(out, 20);
  rest.copy(out, 20 + head.length);
  writeFileSync(g.file, out);
}
process.exitCode = bad ? 1 : 0;
