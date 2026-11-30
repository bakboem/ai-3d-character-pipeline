/**
 * Validate weapon handle geometry:
 *   1. Cross-section roundness near grip origin (y=0): minWidth / maxWidth >= 0.8 (rejects flat handles).
 *   2. Handle length along +Y (for two-handed melee weapons, ensures >= 19 cm at target scale).
 *   3. Handle centerline alignment to +Y axis (rejects off-center handles > 5 mm).
 *
 * Usage:
 *   node stage3-refine/glb/handle_check.ts [--scale 1.0] [--two-hand] [--hole-radius <meters>] <weapon.glb> [...]
 */
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const SLICE = 0.02, FLAT = 0.8, TWO_HAND_M = 0.19, THICK = 1.5, OFF_M = 0.005;

const { values: opt, positionals: files } = parseArgs({
  allowPositionals: true,
  options: {
    scale: { type: 'string', default: '1.0' },
    'two-hand': { type: 'boolean', default: false },
    'hole-radius': { type: 'string' },
  },
});

if (!files.length) {
  console.error('Usage: node stage3-refine/glb/handle_check.ts [--scale 1.0] [--two-hand] [--hole-radius <m>] <weapon.glb> [...]');
  process.exit(2);
}

const scale = Number(opt.scale);
const twoHand = Boolean(opt['two-hand']);
const holeRadius = opt['hole-radius'] ? Number(opt['hole-radius']) : null;

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

function hull(pts: Array<[number, number]>): Array<[number, number]> {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]): number =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: Array<[number, number]> = [], hi: Array<[number, number]> = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2]!, lo[lo.length - 1]!, q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (hi.length >= 2 && cross(hi[hi.length - 2]!, hi[hi.length - 1]!, q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}

function widths(h: Array<[number, number]>): [number, number] {
  let min = Infinity, max = 0;
  for (let k = 0; k < 180; k++) {
    const a = (k * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    let lo = Infinity, hi = -Infinity;
    for (const [x, y] of h) { const d = x * c + y * s; lo = Math.min(lo, d); hi = Math.max(hi, d); }
    min = Math.min(min, hi - lo);
    max = Math.max(max, hi - lo);
  }
  return [min, max];
}

let failed = 0;
for (const file of files) {
  const doc = await io.read(file);
  const pts: Array<[number, number]> = [];
  const all: number[][] = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const P = prim.getAttribute('POSITION')!;
      for (let i = 0; i < P.getCount(); i++) {
        const v = P.getElement(i, []) as number[];
        const x = m[0]! * v[0]! + m[4]! * v[1]! + m[8]! * v[2]! + m[12]!;
        const y = m[1]! * v[0]! + m[5]! * v[1]! + m[9]! * v[2]! + m[13]!;
        const z = m[2]! * v[0]! + m[6]! * v[1]! + m[10]! * v[2]! + m[14]!;
        all.push([x, y, z]);
        if (Math.abs(y) < SLICE) pts.push([x, z]);
      }
    }
  }
  if (pts.length < 6) {
    console.log(`[SKIP] ${basename(file)}: too few vertices near grip y=0`);
    continue;
  }
  const ys = all.map((p) => p[1]!), y0 = Math.min(...ys), y1 = Math.max(...ys), step = (y1 - y0) / 200;
  const widthAt = (y: number): number => {
    let lo = Infinity, hi = -Infinity, lz = Infinity, hz = -Infinity;
    for (const p of all) if (Math.abs(p[1]! - y) < step) {
      lo = Math.min(lo, p[0]!); hi = Math.max(hi, p[0]!);
      lz = Math.min(lz, p[2]!); hz = Math.max(hz, p[2]!);
    }
    return Number.isFinite(lo) ? Math.max(hi - lo, hz - lz) : Infinity;
  };
  const near = [-3, -2, -1, 0, 1, 2, 3].map((k) => widthAt(k * step)).filter(Number.isFinite).sort((p, q) => p - q);
  const w0g = near[Math.floor(near.length / 2)] ?? widthAt(0);
  let up = 0, down = 0;
  while (up + step < y1 && widthAt(up + step) <= w0g * 1.4) up += step;
  while (-(down + step) > y0 && widthAt(-(down + step)) <= w0g * 1.4) down += step;

  const lengthM = (up + down) * scale;
  const [w0, w1] = widths(hull(pts));
  const ratio = w0 / w1;
  const badFlat = ratio < FLAT;
  const badShort = twoHand && lengthM < TWO_HAND_M;
  const badThick = holeRadius !== null && w1 * scale > 2 * holeRadius * THICK;

  const centerAt = (y: number): number => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of all) if (Math.abs(p[1]! - y) < step) {
      x0 = Math.min(x0, p[0]!); x1 = Math.max(x1, p[0]!);
      z0 = Math.min(z0, p[2]!); z1 = Math.max(z1, p[2]!);
    }
    return Number.isFinite(x0) ? Math.hypot((x0 + x1) / 2, (z0 + z1) / 2) : 0;
  };
  const offs = [0, 1, 2, 3, 4, 5, 6].map((k) => centerAt((-0.8 * down * k) / 6)).sort((p, q) => p - q);
  const offM = offs[3]! * scale;
  const badOff = offM > OFF_M;

  if (badFlat || badShort || badThick || badOff) failed++;
  const tag = badFlat ? '[FLAT]' : badShort ? '[SHRT]' : badThick ? '[THCK]' : badOff ? '[OFFC]' : '[OK  ]';
  console.log(
    `${tag} ${basename(file)}: roundness=${ratio.toFixed(2)} (>=${FLAT}), gripLen=${(lengthM * 100).toFixed(1)} cm, offAxis=${(offM * 1000).toFixed(1)} mm`,
  );
}
if (failed) process.exitCode = 1;
