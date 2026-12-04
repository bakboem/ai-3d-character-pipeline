/**
 * Detect a character/creature's hollow fist through-hole and automatically align
 * `socket_hand_<R|L>` and `socket_grip_<R|L>` onto the bore centerline.
 *
 * Patches GLB JSON chunk directly without touching mesh/texture binary buffers.
 *
 * Usage:
 *   node stage3-refine/glb/fist_socket.ts [--write] [--side R|L] [--keep-axis] [--art] <model.glb> [...]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three';

const write = process.argv.includes('--write');
const keepAxis = process.argv.includes('--keep-axis');
const art = process.argv.includes('--art');
const sideArg = process.argv.indexOf('--side');
const SIDE = sideArg > 0 ? process.argv[sideArg + 1]! : 'R';
const files = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--side');
if (!files.length || !['R', 'L'].includes(SIDE)) {
  console.error('Usage: node stage3-refine/glb/fist_socket.ts [--write] [--side R|L] [--keep-axis] [--art] <model.glb> [...]');
  process.exit(2);
}

const HAND = `mixamorig:${SIDE === 'R' ? 'Right' : 'Left'}Hand`;
const CELL = 0.0015, MIN_R = 0.004, REACH = 0.06, ENCLOSED = 0.8, RAYS = 32;

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

type Tri = [THREE.Vector3, THREE.Vector3, THREE.Vector3];
interface Hole { r: number; c: THREE.Vector3; u: THREE.Vector3; enclosed: number; pic?: string }

function holeAlong(tris: Tri[], u: THREE.Vector3, wantPic = false): Hole | null {
  const e1 = new THREE.Vector3().crossVectors(u, Math.abs(u.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1)).normalize();
  const e2 = new THREE.Vector3().crossVectors(u, e1);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const flat = tris.map((t) =>
    t.map((p) => {
      const a = p.dot(e1), b = p.dot(e2);
      x0 = Math.min(x0, a); x1 = Math.max(x1, a);
      y0 = Math.min(y0, b); y1 = Math.max(y1, b);
      return [a, b] as [number, number];
    }),
  );
  const pad = 3, W = Math.ceil((x1 - x0) / CELL) + pad * 2, H = Math.ceil((y1 - y0) / CELL) + pad * 2;
  const grid = new Uint8Array(W * H);
  for (const t of flat) {
    const [a, b, d] = t.map(([x, y]) => [(x - x0) / CELL + pad, (y - y0) / CELL + pad]) as [number[], number[], number[]];
    const area = (b[0]! - a[0]!) * (d[1]! - a[1]!) - (b[1]! - a[1]!) * (d[0]! - a[0]!);
    if (Math.abs(area) < 1e-9) continue;
    const mx0 = Math.max(0, Math.floor(Math.min(a[0]!, b[0]!, d[0]!))), mx1 = Math.min(W - 1, Math.ceil(Math.max(a[0]!, b[0]!, d[0]!)));
    const my0 = Math.max(0, Math.floor(Math.min(a[1]!, b[1]!, d[1]!))), my1 = Math.min(H - 1, Math.ceil(Math.max(a[1]!, b[1]!, d[1]!)));
    for (let y = my0; y <= my1; y++) {
      for (let x = mx0; x <= mx1; x++) {
        const px = x + 0.5, py = y + 0.5;
        const w0 = ((b[0]! - px) * (d[1]! - py) - (b[1]! - py) * (d[0]! - px)) / area;
        const w1 = ((d[0]! - px) * (a[1]! - py) - (d[1]! - py) * (a[0]! - px)) / area;
        if (w0 >= -0.02 && w1 >= -0.02 && 1 - w0 - w1 >= -0.02) grid[y * W + x] = 1;
      }
    }
  }
  const dist = new Float32Array(W * H).fill(1e6);
  for (let i = 0; i < W * H; i++) if (grid[i]) dist[i] = 0;
  const pass = (xs: number[], ys: number[], nb: [number, number, number][]): void => {
    for (const y of ys) for (const x of xs) {
      const i = y * W + x;
      for (const [dx, dy, c] of nb) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const v = dist[ny * W + nx]! + c;
        if (v < dist[i]!) dist[i] = v;
      }
    }
  };
  const xs = [...Array(W).keys()], ys = [...Array(H).keys()];
  pass(xs, ys, [[-1, 0, 1], [0, -1, 1], [-1, -1, 1.414], [1, -1, 1.414]]);
  pass([...xs].reverse(), [...ys].reverse(), [[1, 0, 1], [0, 1, 1], [1, 1, 1.414], [-1, 1, 1.414]]);
  const cand: number[] = [];
  for (let i = 0; i < W * H; i++) if (!grid[i] && dist[i]! * CELL >= MIN_R && dist[i]! < 1e5) cand.push(i);
  cand.sort((p, q) => dist[q]! - dist[p]!);
  const reach = Math.ceil(REACH / CELL);
  for (const i of cand) {
    const cx = i % W, cy = (i - cx) / W;
    let hit = 0;
    for (let k = 0; k < RAYS; k++) {
      const a = (k / RAYS) * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
      for (let s = 1; s <= reach; s++) {
        const x = Math.round(cx + dx * s), y = Math.round(cy + dy * s);
        if (x < 0 || y < 0 || x >= W || y >= H) break;
        if (grid[y * W + x]) { hit++; break; }
      }
    }
    if (hit / RAYS < ENCLOSED) continue;
    const a = (cx + 0.5 - pad) * CELL + x0, b = (cy + 0.5 - pad) * CELL + y0;
    let pic: string | undefined;
    if (wantPic) {
      pic = '';
      for (let y = 0; y < H; y += 2) {
        let line = '';
        for (let x = 0; x < W; x++) line += x === cx && Math.abs(y - cy) < 2 ? '+' : grid[y * W + x] ? '#' : ' ';
        pic += `${line}\n`;
      }
    }
    return { r: dist[i]! * CELL, c: e1.clone().multiplyScalar(a).addScaledVector(e2, b), u: u.clone(), enclosed: hit / RAYS, pic };
  }
  return null;
}

function directions(around: THREE.Vector3, cone: number, step: number): THREE.Vector3[] {
  const out: THREE.Vector3[] = [around.clone()];
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), around);
  for (let t = step; t <= cone + 1e-6; t += step) {
    const n = Math.max(6, Math.round((2 * Math.PI * Math.sin(THREE.MathUtils.degToRad(t))) / THREE.MathUtils.degToRad(step)));
    for (let k = 0; k < n; k++) {
      out.push(
        new THREE.Vector3()
          .setFromSphericalCoords(1, THREE.MathUtils.degToRad(t), (k / n) * Math.PI * 2)
          .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)))
          .applyQuaternion(q),
      );
    }
  }
  return out;
}

interface GltfNode { name?: string; translation?: number[]; rotation?: number[]; scale?: number[]; matrix?: number[]; children?: number[] }

for (const file of files) {
  const root = (await io.read(file)).getRoot();
  const hand = root.listNodes().find((n) => n.getName() === HAND);
  const meshNode = root.listNodes().find((n) => n.getSkin());
  if (!hand || !meshNode) throw new Error(`${file} missing ${HAND} or skinned mesh`);
  const skin = meshNode.getSkin()!, joints = skin.listJoints(), names = joints.map((j) => j.getName());
  const toHand = new THREE.Matrix4().fromArray(skin.getInverseBindMatrices()!.getElement(joints.indexOf(hand), []) as number[]);
  const unit = hand.getWorldScale()[0]!;

  const tris: Tri[] = [];
  for (const prim of meshNode.getMesh()!.listPrimitives()) {
    const P = prim.getAttribute('POSITION')!, J = prim.getAttribute('JOINTS_0')!, Wt = prim.getAttribute('WEIGHTS_0')!, I = prim.getIndices();
    const isHand = (v: number): boolean => {
      const j = J.getElement(v, []) as number[], w = Wt.getElement(v, []) as number[];
      return names[j[w.indexOf(Math.max(...w))]!]!.startsWith(HAND);
    };
    const at = (v: number): THREE.Vector3 => new THREE.Vector3().fromArray(P.getElement(v, []) as number[]).applyMatrix4(toHand).multiplyScalar(unit);
    const n = I ? I.getCount() : P.getCount();
    for (let i = 0; i < n; i += 3) {
      const [a, b, d] = [0, 1, 2].map((k) => (I ? I.getScalar(i + k) : i + k)) as [number, number, number];
      if (isHand(a) && isHand(b) && isHand(d)) tris.push([at(a), at(b), at(d)]);
    }
  }
  if (!tris.length) throw new Error(`${file} has no triangles skinned to ${HAND}`);

  const glb = readFileSync(file);
  const jsonLen = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jsonLen).toString('utf-8')) as { nodes: GltfNode[] };
  const nodes = json.nodes, handIdx = nodes.findIndex((n) => n.name === HAND);
  const sockName = `socket_hand_${SIDE}`, gripName = `socket_grip_${SIDE}`;
  const sock = nodes.find((n) => n.name === sockName);
  if (!sock) throw new Error(`${file} missing ${sockName}`);
  const oldT = new THREE.Vector3(...(sock.translation ?? [0, 0, 0])).multiplyScalar(unit);
  const oldQ = new THREE.Quaternion(...((sock.rotation ?? [0, 0, 0, 1]) as [number, number, number, number]));
  const oldY = new THREE.Vector3(0, 1, 0).applyQuaternion(oldQ);

  let best: Hole | null = null;
  const tryAll = (dirs: THREE.Vector3[]): void => {
    for (const u of dirs) {
      const h = holeAlong(tris, u);
      if (h && (!best || h.r > best.r)) best = h;
    }
  };
  tryAll(directions(new THREE.Vector3(0, 1, 0), 90, 6));
  if (!best) {
    console.log(`[FAIL] ${file} ${SIDE} hand: no enclosed hole found (solid fist?)`);
    process.exitCode = 1;
    continue;
  }
  tryAll(directions((best as Hole).u, 8, 2));
  tryAll(directions((best as Hole).u, 2, 0.5));
  const hole = holeAlong(tris, (best as Hole).u, art)!;
  const u = hole.u.clone();
  if (u.dot(oldY) < 0) u.negate();

  let lo = Infinity, hi = -Infinity;
  for (const t of tris) {
    for (const p of t) {
      const along = p.dot(u);
      const radial = p.clone().addScaledVector(u, -along).distanceTo(hole.c);
      if (radial <= hole.r + 0.015) {
        lo = Math.min(lo, along);
        hi = Math.max(hi, along);
      }
    }
  }
  const centre = hole.c.clone().addScaledVector(u, (lo + hi) / 2);
  const off = oldT.clone().sub(centre);
  const offAlong = off.dot(u);
  const offPlane = off.clone().addScaledVector(u, -offAlong).length();
  const cm = (v: number): string => (v * 100).toFixed(2);
  console.log(`[INFO] ${file} ${SIDE}: hole r=${cm(hole.r)} cm, enclosed=${(hole.enclosed * 100).toFixed(0)}%, length=${cm(hi - lo)} cm`);
  console.log(`       current ${sockName}: off-axis=${cm(offPlane)} cm, along=${cm(offAlong)} cm, angle=${THREE.MathUtils.radToDeg(oldY.angleTo(u)).toFixed(1)} deg`);
  if (hole.pic) console.log(hole.pic);
  if (!write) continue;

  const turn = keepAxis ? new THREE.Quaternion() : new THREE.Quaternion().setFromUnitVectors(oldY, u);
  const newQ = turn.multiply(oldQ).normalize();
  const newT = (keepAxis ? oldT.clone().sub(off.clone().addScaledVector(u, -offAlong)) : centre).divideScalar(unit);
  sock.translation = newT.toArray();
  sock.rotation = newQ.toArray();
  const gripQ = newQ.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));
  const grip: GltfNode = { name: gripName, translation: newT.toArray(), rotation: gripQ.toArray(), ...(sock.scale ? { scale: sock.scale } : {}) };
  const gi = nodes.findIndex((n) => n.name === gripName);
  if (gi >= 0) nodes[gi] = { ...grip, ...(nodes[gi]!.children ? { children: nodes[gi]!.children } : {}) };
  else {
    nodes.push(grip);
    nodes[handIdx]!.children = [...(nodes[handIdx]!.children ?? []), nodes.length - 1];
  }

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
  writeFileSync(file, out);
  console.log(`[DONE] ${file} aligned ${sockName} & ${gripName}${keepAxis ? ' (position only)' : ''}`);
}
