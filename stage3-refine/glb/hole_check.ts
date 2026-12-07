/**
 * Detect hollow fist through-holes on unrigged A-pose character meshes (e.g. raw Tripo output).
 *
 * Isolates triangles near the outermost +-X hands, projects across spherical view directions,
 * and measures the largest enclosed open bore (radius and enclosure percentage).
 *
 * Usage:
 *   node stage3-refine/glb/hole_check.ts <model.glb> [...]
 */
import { basename } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three';

const CELL = 0.0015, MIN_R = 0.004, REACH = 0.06, ENCLOSED = 0.8, RAYS = 32;
type Tri = [THREE.Vector3, THREE.Vector3, THREE.Vector3];
interface Hole { r: number; c: THREE.Vector3; u: THREE.Vector3; enclosed: number }

function holeAlong(tris: Tri[], u: THREE.Vector3): Hole | null {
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
    return { r: dist[i]! * CELL, c: e1.clone().multiplyScalar(a).addScaledVector(e2, b), u: u.clone(), enclosed: hit / RAYS };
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

const files = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!files.length) {
  console.error('Usage: node stage3-refine/glb/hole_check.ts <model.glb> [...]');
  process.exit(2);
}

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
for (const file of files) {
  const doc = await io.read(file);
  const tris: Tri[] = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = new THREE.Matrix4().fromArray(node.getWorldMatrix() as number[]);
    for (const prim of mesh.listPrimitives()) {
      const P = prim.getAttribute('POSITION')!, I = prim.getIndices();
      const n = I ? I.getCount() : P.getCount();
      const at = (v: number): THREE.Vector3 => new THREE.Vector3().fromArray(P.getElement(v, []) as number[]).applyMatrix4(m);
      for (let k = 0; k < n; k += 3) {
        const [a, b, c] = [0, 1, 2].map((q) => (I ? I.getScalar(k + q) : k + q)) as [number, number, number];
        tris.push([at(a), at(b), at(c)]);
      }
    }
  }
  const box = new THREE.Box3();
  for (const t of tris) for (const p of t) box.expandByPoint(p);
  const h = box.max.y - box.min.y;
  console.log(`${basename(file)}: ${tris.length} tris, height=${h.toFixed(3)}`);
  for (const side of [1, -1]) {
    const xEdge = side > 0 ? box.max.x : box.min.x;
    const hand = tris
      .filter((t) => t.every((p) => Math.abs(p.x - xEdge) < h * 0.09))
      .map((t) => t.map((p) => p.clone().multiplyScalar(1 / h)) as Tri);
    let best: Hole | null = null;
    for (const u of directions(new THREE.Vector3(0, 0, 1), 90, 6)) {
      const hh = holeAlong(hand, u);
      if (hh && (!best || hh.r > best.r)) best = hh;
    }
    console.log(
      `  ${side > 0 ? '+x' : '-x'} hand (${hand.length} tris): ${
        best ? `OPEN HOLE r=${(best.r * 100).toFixed(2)} cm (1m norm), enclosed ${(best.enclosed * 100).toFixed(0)}%` : 'no enclosed hole found'
      }`,
    );
  }
}
