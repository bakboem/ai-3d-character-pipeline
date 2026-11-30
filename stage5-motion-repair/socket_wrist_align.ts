/**
 * Per-clip wrist rotation solver: rotates ONLY the weapon-holding hand bone so that a socket's
 * ±Y grip axis aligns with a target model-space direction (e.g. `[0, 1, 0]` to keep a bow vertical
 * while aiming), with optional `until` and `fade` smooth release back to the original clip.
 *
 * Usage:
 *   node stage5-motion-repair/socket_wrist_align.ts \
 *     --model <character.glb> --lib <anim_lib.glb> --out <out_lib.glb> \
 *     [--socket socket_grip_R] [--keep] \
 *     --clips '[{"clip":"combat_idle__hero","dir":[0,1,0],"until":0.37,"fade":0.2}]'
 */
import { parseArgs } from 'node:util';
import { NodeIO, type Node as GNode } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import * as THREE from 'three';

const { values: arg } = parseArgs({
  options: {
    model: { type: 'string' },
    lib: { type: 'string' },
    out: { type: 'string' },
    socket: { type: 'string', default: 'socket_grip_R' },
    clips: { type: 'string' },
    keep: { type: 'boolean', default: false },
  },
});

if (!arg.model || !arg.lib || !arg.out || !arg.clips) {
  console.error(
    'Usage: node stage5-motion-repair/socket_wrist_align.ts --model <model.glb> --lib <lib.glb> --out <out.glb> [--socket socket_grip_R] [--keep] --clips \'<JSON>\'',
  );
  process.exit(2);
}

const specs = JSON.parse(arg.clips) as { clip: string; dir: [number, number, number]; until?: number; fade?: number }[];

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.decoder': MeshoptDecoder,
  'meshopt.encoder': MeshoptEncoder,
});

const model = (await io.read(arg.model)).getRoot();
const byName = new Map<string, GNode>();
for (const n of model.listNodes()) byName.set(n.getName(), n);
const sock = byName.get(arg.socket!);
const hand = sock?.getParentNode();
if (!sock || !hand) throw new Error(`${arg.model} missing socket ${arg.socket}`);

const q = (a: number[]): THREE.Quaternion => new THREE.Quaternion(a[0], a[1], a[2], a[3]);
const chain: GNode[] = [];
for (let n = hand.getParentNode(); n; n = n.getParentNode()) chain.unshift(n);
const sockQ = q(sock.getRotation());

const doc = await io.read(arg.lib);
const DT = 1 / 30;
const done: string[] = [];

for (const anim of doc.getRoot().listAnimations()) {
  const spec = specs.find((s) => s.clip === anim.getName());
  if (!spec) {
    if (!arg.keep) anim.dispose();
    continue;
  }

  const tracks = new Map<string, { t: Float32Array; v: Float32Array; step: boolean }>();
  for (const c of anim.listChannels()) {
    if (c.getTargetPath() !== 'rotation') continue;
    const s = c.getSampler()!;
    if (s.getInterpolation() === 'CUBICSPLINE') {
      throw new Error(`${anim.getName()} channel ${c.getTargetNode()!.getName()} uses CUBICSPLINE (unsupported)`);
    }
    const out = s.getOutput()!;
    const v = new Float32Array(out.getCount() * 4);
    const el: number[] = [];
    for (let i = 0; i < out.getCount(); i++) v.set(q(out.getElement(i, el)).normalize().toArray(), i * 4);
    tracks.set(c.getTargetNode()!.getName(), {
      t: Float32Array.from(s.getInput()!.getArray()!),
      v,
      step: s.getInterpolation() === 'STEP',
    });
  }

  const local = (n: GNode, t: number): THREE.Quaternion => {
    const tr = tracks.get(n.getName());
    if (!tr) return q(n.getRotation());
    let i = 0;
    while (i < tr.t.length - 1 && tr.t[i + 1]! <= t) i++;
    const a = q([...tr.v.subarray(i * 4, i * 4 + 4)]);
    if (tr.step || i >= tr.t.length - 1 || t <= tr.t[i]!) return a;
    return a.slerp(q([...tr.v.subarray(i * 4 + 4, i * 4 + 8)]), (t - tr.t[i]!) / (tr.t[i + 1]! - tr.t[i]!));
  };

  const handTrack = tracks.get(hand.getName());
  if (!handTrack) throw new Error(`${anim.getName()} missing rotation track for ${hand.getName()}`);
  const dur = handTrack.t[handTrack.t.length - 1]!;
  const want = new THREE.Vector3(...spec.dir).normalize();
  const parentWorld = (t: number): THREE.Quaternion => chain.reduce((w, n) => w.multiply(local(n, t)), new THREE.Quaternion());
  const axisAt = (t: number, sign: number): THREE.Vector3 =>
    new THREE.Vector3(0, sign, 0).applyQuaternion(parentWorld(t).multiply(local(hand, t)).multiply(sockQ));
  const sign = axisAt(0, 1).dot(want) >= 0 ? 1 : -1;

  const n = Math.round(dur / DT) + 1;
  const times = Float32Array.from({ length: n }, (_, i) => Math.min(i * DT, dur));
  const rot: number[] = [];
  let before = 0, after = 0, turnMax = 0;

  for (const t of times) {
    const pw = parentWorld(t);
    const hw = pw.clone().multiply(local(hand, t));
    const axis = new THREE.Vector3(0, sign, 0).applyQuaternion(hw.clone().multiply(sockQ));
    const w = spec.until === undefined ? 1 : 1 - THREE.MathUtils.smoothstep(t, spec.until, spec.until + (spec.fade ?? 0.2));
    const turn = new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(axis, want), w);
    const fixed = pw.clone().invert().multiply(turn.clone().multiply(hw)).normalize();
    rot.push(...fixed.toArray());
    if (w === 1) {
      before = Math.max(before, axis.angleTo(want));
      after = Math.max(after, axis.clone().applyQuaternion(turn).angleTo(want));
      turnMax = Math.max(turnMax, 2 * Math.acos(Math.min(1, Math.abs(turn.w))));
    }
  }

  const ch = anim.listChannels().find((c) => c.getTargetPath() === 'rotation' && c.getTargetNode()!.getName() === hand.getName())!;
  const buf = doc.getRoot().listBuffers()[0]!;
  ch.getSampler()!
    .setInput(doc.createAccessor().setType('SCALAR').setArray(times).setBuffer(buf))
    .setOutput(doc.createAccessor().setType('VEC4').setArray(Float32Array.from(rot)).setBuffer(buf))
    .setInterpolation('LINEAR');

  const deg = (x: number): string => THREE.MathUtils.radToDeg(x).toFixed(1);
  console.log(
    `[DONE] ${anim.getName()} (${dur.toFixed(2)}s): socket deviation ${deg(before)}° -> ${deg(after)}° (max wrist turn ${deg(turnMax)}°)`,
  );
  done.push(anim.getName());
}

const missing = specs.filter((s) => !done.includes(s.clip)).map((s) => s.clip);
if (missing.length) throw new Error(`Clip(s) not found in library: ${missing.join(', ')}`);

await doc.transform(prune());
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({
  method: EXTMeshoptCompression.EncoderMethod.FILTER,
});
await io.write(arg.out, doc);
console.log(`[DONE] Wrote ${arg.out}: ${done.join(', ')}`);
