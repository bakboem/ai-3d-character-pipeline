/**
 * Detect hollow fist through-holes on unrigged A-pose character meshes (e.g. raw Tripo output).
 *
 * Isolates triangles near the outermost +-X hands, projects across spherical view directions,
 * and measures the largest enclosed open bore (radius and enclosure percentage).
 *
 * Default search is coarse (cone 40° / step 12°) with progress + timeout because the previous
 * 90°/6° sweep rasterized ~600 directions per hand and sat silent for 100s+ on ~19k-tri samples.
 *
 * Usage:
 *   node stage3-refine/glb/hole_check.ts [--timeout-ms 25000] [--cone 40] [--step 12]
 *        [--precise] [--json] <model.glb> [...]
 */
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three';

const CELL = 0.0015, MIN_R = 0.004, REACH = 0.06, ENCLOSED = 0.8, RAYS = 32;
type Tri = [THREE.Vector3, THREE.Vector3, THREE.Vector3];
interface Hole { r: number; c: THREE.Vector3; u: THREE.Vector3; enclosed: number }

const { values: arg, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    help: { type: 'boolean', short: 'h', default: false },
    json: { type: 'boolean', default: false },
    precise: { type: 'boolean', default: false },
    'timeout-ms': { type: 'string', default: '25000' },
    cone: { type: 'string' },
    step: { type: 'string' },
  },
});

if (arg.help) {
  console.log(`Usage: node stage3-refine/glb/hole_check.ts [options] <model.glb> [...]

Options:
  --timeout-ms <n>  Abort each file after N ms (default 25000; 0 = no timeout)
  --cone <deg>      Search cone around +Z (default 40; --precise = 90)
  --step <deg>      Direction step (default 12; --precise = 6)
  --precise         Restore the original dense 90°/6° search (slow)
  --json            Print one JSON object per file
  --help            This message

Exit codes: 0 ok, 1 timeout or I/O error, 2 usage
`);
  process.exit(0);
}

const files = positionals.filter((a) => !a.startsWith('--'));
if (!files.length) {
  console.error('Usage: node stage3-refine/glb/hole_check.ts [--timeout-ms 25000] [--json] <model.glb> [...]');
  process.exit(2);
}

const coneDeg = arg.precise ? 90 : Number(arg.cone ?? 40);
const stepDeg = arg.precise ? 6 : Number(arg.step ?? 12);
const timeoutMs = Number(arg['timeout-ms'] ?? 25000);

function holeAlong(tris: Tri[], u: THREE.Vector3, scratch?: { grid?: Uint8Array; dist?: Float32Array }): Hole | null {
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
  if (W < 4 || H < 4 || W * H > 2_000_000) return null;
  const nCell = W * H;
  const grid = scratch?.grid && scratch.grid.length >= nCell ? scratch.grid : new Uint8Array(nCell);
  const dist = scratch?.dist && scratch.dist.length >= nCell ? scratch.dist : new Float32Array(nCell);
  if (scratch) { scratch.grid = grid; scratch.dist = dist; }
  grid.fill(0, 0, nCell);
  dist.fill(1e6, 0, nCell);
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
  for (let i = 0; i < nCell; i++) if (grid[i]) dist[i] = 0;
  const pass = (x0p: number, x1p: number, xd: number, y0p: number, y1p: number, yd: number, nb: [number, number, number][]): void => {
    for (let y = y0p; y !== y1p + yd; y += yd) {
      for (let x = x0p; x !== x1p + xd; x += xd) {
        const i = y * W + x;
        for (const [dx, dy, c] of nb) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const v = dist[ny * W + nx]! + c;
          if (v < dist[i]!) dist[i] = v;
        }
      }
    }
  };
  pass(0, W - 1, 1, 0, H - 1, 1, [[-1, 0, 1], [0, -1, 1], [-1, -1, 1.414], [1, -1, 1.414]]);
  pass(W - 1, 0, -1, H - 1, 0, -1, [[1, 0, 1], [0, 1, 1], [1, 1, 1.414], [-1, 1, 1.414]]);
  const cand: number[] = [];
  for (let i = 0; i < nCell; i++) if (!grid[i] && dist[i]! * CELL >= MIN_R && dist[i]! < 1e5) cand.push(i);
  cand.sort((p, q) => dist[q]! - dist[p]!);
  const reach = Math.ceil(REACH / CELL);
  const maxCand = Math.min(cand.length, 400);
  for (let ci = 0; ci < maxCand; ci++) {
    const i = cand[ci]!;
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

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const dirs = directions(new THREE.Vector3(0, 0, 1), coneDeg, stepDeg);
let failed = false;

for (const file of files) {
  const started = Date.now();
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
  const report: {
    file: string;
    triangles: number;
    height: number;
    timeout?: boolean;
    hands: Record<string, { tris: number; hole: null | { r_cm: number; enclosed: number }; dirs_scanned: number }>;
  } = { file, triangles: tris.length, height: +h.toFixed(3), hands: {} };

  if (!arg.json) {
    console.log(`${basename(file)}: ${tris.length} tris, height=${h.toFixed(3)} (cone=${coneDeg}° step=${stepDeg}° dirs=${dirs.length} timeout=${timeoutMs}ms)`);
  }

  const scratch: { grid?: Uint8Array; dist?: Float32Array } = {};
  let timedOut = false;
  for (const side of [1, -1]) {
    if (timedOut) break;
    const xEdge = side > 0 ? box.max.x : box.min.x;
    const label = side > 0 ? '+x' : '-x';
    const hand = tris
      .filter((t) => t.every((p) => Math.abs(p.x - xEdge) < h * 0.09))
      .map((t) => t.map((p) => p.clone().multiplyScalar(1 / h)) as Tri);
    let best: Hole | null = null;
    let scanned = 0;
    for (const u of dirs) {
      if (timeoutMs > 0 && Date.now() - started > timeoutMs) {
        timedOut = true;
        break;
      }
      scanned++;
      const hh = holeAlong(hand, u, scratch);
      if (hh && (!best || hh.r > best.r)) best = hh;
      if (scanned === 1 || scanned % 15 === 0 || scanned === dirs.length) {
        if (!arg.json) {
          const bestTxt = best ? `best r=${(best.r * 100).toFixed(2)}cm` : 'no hole yet';
          console.log(`  ${label} hand progress ${scanned}/${dirs.length} dirs (${hand.length} tris, ${bestTxt})`);
        }
      }
      if (best && best.enclosed >= ENCLOSED && best.r >= MIN_R * 1.5) break;
    }
    report.hands[label] = {
      tris: hand.length,
      hole: best ? { r_cm: +(best.r * 100).toFixed(2), enclosed: +best.enclosed.toFixed(3) } : null,
      dirs_scanned: scanned,
    };
    if (!arg.json) {
      console.log(
        `  ${label} hand (${hand.length} tris): ${
          best ? `OPEN HOLE r=${(best.r * 100).toFixed(2)} cm (1m norm), enclosed ${(best.enclosed * 100).toFixed(0)}%` : 'no enclosed hole found'
        }${timedOut ? '  [TIMEOUT]' : ''}`,
      );
    }
  }
  report.timeout = timedOut;
  if (arg.json) console.log(JSON.stringify(report));
  if (timedOut) {
    console.error(`${basename(file)}: hole-check timed out after ${timeoutMs}ms (pass --timeout-ms 0 or --precise)`);
    failed = true;
  }
}

process.exit(failed ? 1 : 0);
