/**
 * Stage 3 — Standalone GLB Optimizer & Asset Packager.
 *
 * Modes:
 *   --mode body          Skinned character/monster GLB: optional unlit strip, UV-seam-preserving meshopt
 *                        simplify, KTX2/BasisU ETC1S texture compression, animation resample, quantize + meshopt.
 *   --mode prop          Static prop GLB: Y-axis rotation, height normalization (feet/base grounded at y=0),
 *                        simplify, optional unlit strip, KTX2/BasisU, quantize + meshopt.
 *   --mode weapon        Weapon/shield GLB: orient front (+Z), auto or manual grip origin placement,
 *                        simplify, optional unlit strip, KTX2/BasisU, quantize + meshopt.
 *   --mode anim-library  Strip meshes/skins/textures and socket channels; keep non-socket bone rotations
 *                        and Hips translation; resample + meshopt filter compression.
 *
 * Usage:
 *   node stage3-refine/glb/process.ts --mode body --in refined.glb --out hero.glb \
 *     [--simplify 39000] [--texture-px 2048] [--no-animations] [--pbr] [--no-ktx2]
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { NodeIO, type Document, type Scene } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMaterialsUnlit, KHRTextureBasisu } from '@gltf-transform/extensions';
import { dedup, getBounds, prune, quantize, reorder, resample, simplify, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const SIMPLIFY_ERRORS = [0.01, 0.03, 0.1, 0.3];
const DEFAULT_BASISU_ARGS = ['-etc1s', '-comp_level', '2', '-q', '255'];

function triangleCount(doc: Document): number {
  let total = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const indices = prim.getIndices();
      const count = indices ? indices.getCount() : (prim.getAttribute('POSITION')?.getCount() ?? 0);
      total += Math.floor(count / 3);
    }
  }
  return total;
}

function stripToUnlitColor(doc: Document): void {
  const unlit = doc.createExtension(KHRMaterialsUnlit);
  for (const material of doc.getRoot().listMaterials()) {
    material.setMetallicRoughnessTexture(null);
    material.setNormalTexture(null);
    material.setExtension('KHR_materials_volume', null);
    material.setExtension('KHR_materials_unlit', unlit.createUnlit());
  }
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) prim.setAttribute('NORMAL', null);
  }
  for (const ext of doc.getRoot().listExtensionsUsed()) {
    if (ext.extensionName === 'KHR_materials_volume') ext.dispose();
  }
}

async function simplifyDoc(doc: Document, targetTris: number): Promise<number | null> {
  if (targetTris <= 0 || triangleCount(doc) <= targetTris) return null;
  await doc.transform(weld());
  for (const error of SIMPLIFY_ERRORS) {
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, targetTris / triangleCount(doc)), error }));
    if (triangleCount(doc) <= targetTris) return error;
  }
  throw new Error(`Could not simplify below ${targetTris} triangles even at error=${SIMPLIFY_ERRORS.at(-1)} (got ${triangleCount(doc)})`);
}

function faceFront(doc: Document, front: '+x' | '+z'): void {
  if (front === '+z') return;
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  if (!scene) throw new Error('GLB has no scene');
  const s = Math.SQRT1_2;
  const [qx, qy, qz, qw] = [0, -s, 0, s];
  for (const node of scene.listChildren()) {
    const [x, y, z, w] = node.getRotation();
    node.setRotation([
      qw * x + qx * w + qy * z - qz * y,
      qw * y - qx * z + qy * w + qz * x,
      qw * z + qx * y - qy * x + qz * w,
      qw * w - qx * x - qy * y - qz * z,
    ]);
  }
}

function sectionCenter(scene: Scene, y: number, band: number): [number, number] {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  scene.traverse((node) => {
    const mesh = node.getMesh();
    if (!mesh) return;
    const [m0, m1, m2, , m4, m5, m6, , m8, m9, m10, , m12, m13, m14] = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const v: [number, number, number] = [0, 0, 0];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        const [vx, vy, vz] = v;
        if (Math.abs(m1 * vx + m5 * vy + m9 * vz + m13 - y) > band) continue;
        const wx = m0 * vx + m4 * vy + m8 * vz + m12;
        const wz = m2 * vx + m6 * vy + m10 * vz + m14;
        x0 = Math.min(x0, wx); x1 = Math.max(x1, wx);
        z0 = Math.min(z0, wz); z1 = Math.max(z1, wz);
      }
    }
  });
  if (!Number.isFinite(x0)) throw new Error('No vertices near grip height to compute handle center');
  return [(x0 + x1) / 2, (z0 + z1) / 2];
}

function backAt(scene: Scene, x: number, y: number, r: number): number {
  let back = Infinity;
  scene.traverse((node) => {
    const mesh = node.getMesh();
    if (!mesh) return;
    const [m0, m1, m2, , m4, m5, m6, , m8, m9, m10, , m12, m13, m14] = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const v: [number, number, number] = [0, 0, 0];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        const [vx, vy, vz] = v;
        const wx = m0 * vx + m4 * vy + m8 * vz + m12;
        const wy = m1 * vx + m5 * vy + m9 * vz + m13;
        const wz = m2 * vx + m6 * vy + m10 * vz + m14;
        if (Math.abs(wx - x) <= r && Math.abs(wy - y) <= r) back = Math.min(back, wz);
      }
    }
  });
  if (!Number.isFinite(back)) throw new Error('No vertices near grip point to locate back face');
  return back;
}

function detectGrip(doc: Document): number {
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  if (!scene) throw new Error('GLB has no scene');
  const { min, max } = getBounds(scene);
  const H = max[1] - min[1], N = 100;
  const lo = new Array<number>(N).fill(Infinity), hi = new Array<number>(N).fill(-Infinity);
  const lz = new Array<number>(N).fill(Infinity), hz = new Array<number>(N).fill(-Infinity);
  scene.traverse((node) => {
    const mesh = node.getMesh();
    if (!mesh) return;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const v = [0, 0, 0];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        const x = m[0]! * v[0]! + m[4]! * v[1]! + m[8]! * v[2]! + m[12]!;
        const y = m[1]! * v[0]! + m[5]! * v[1]! + m[9]! * v[2]! + m[13]!;
        const z = m[2]! * v[0]! + m[6]! * v[1]! + m[10]! * v[2]! + m[14]!;
        const k = Math.min(N - 1, Math.max(0, Math.floor(((y - min[1]) / H) * N)));
        lo[k] = Math.min(lo[k]!, x); hi[k] = Math.max(hi[k]!, x);
        lz[k] = Math.min(lz[k]!, z); hz[k] = Math.max(hz[k]!, z);
      }
    }
  });
  const w = lo.map((l, k) => (Number.isFinite(l) ? Math.max(hi[k]! - l, hz[k]! - lz[k]!) : Infinity));
  const half = w.slice(0, N / 2);
  const narrow = Math.min(...half);
  let best: [number, number] = [0, 0], start = -1;
  for (let k = 0; k <= N / 2; k++) {
    const ok = k < N / 2 && w[k]! <= narrow * 1.6;
    if (ok && start < 0) start = k;
    if (!ok && start >= 0) {
      if (k - start > best[1] - best[0]) best = [start, k];
      start = -1;
    }
  }
  if (best[1] - best[0] < 3) throw new Error('Could not auto-detect handle in lower half of weapon');
  return (best[0] + best[1]) / 2 / N;
}

function moveOriginToGrip(doc: Document, grip: number, gripFace: 'center' | 'back'): void {
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  if (!scene) throw new Error('GLB has no scene');
  const { min, max } = getBounds(scene);
  const gy = min[1] + (max[1] - min[1]) * grip;
  const sec = gripFace === 'back' ? null : sectionCenter(scene, gy, (max[1] - min[1]) * 0.01);
  const offset: [number, number, number] = [
    -(sec ? sec[0] : (min[0] + max[0]) / 2),
    -gy,
    gripFace === 'back' ? -backAt(scene, (min[0] + max[0]) / 2, gy, (max[0] - min[0]) * 0.1) : -sec![1],
  ];
  for (const node of scene.listChildren()) {
    const [x, y, z] = node.getTranslation();
    node.setTranslation([x + offset[0], y + offset[1], z + offset[2]]);
  }
}

function prepProp(doc: Document, rotDeg: number, height: number): void {
  const scene = doc.getRoot().listScenes()[0]!;
  const b = getBounds(scene);
  const h0 = b.max[1] - b.min[1];
  if (!(h0 > 0)) throw new Error('Model height is 0');
  const k = height / h0;
  const a = (rotDeg * Math.PI) / 180;
  const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
  const rx = Math.cos(a) * cx + Math.sin(a) * cz;
  const rz = -Math.sin(a) * cx + Math.cos(a) * cz;
  const wrap = doc
    .createNode('prep')
    .setRotation([0, Math.sin(a / 2), 0, Math.cos(a / 2)])
    .setScale([k, k, k])
    .setTranslation([-k * rx, -k * b.min[1], -k * rz]);
  for (const child of scene.listChildren()) {
    scene.removeChild(child);
    wrap.addChild(child);
  }
  scene.addChild(wrap);
}

async function processTextures(doc: Document, px: number, useKtx2: boolean, workDir: string): Promise<void> {
  const textures = new Set(doc.getRoot().listMaterials().map((m) => m.getBaseColorTexture()).filter((t) => t !== null));
  if (textures.size === 0) return;
  let index = 0;
  for (const texture of textures) {
    const image = texture.getImage();
    if (!image) continue;
    const png = join(workDir, `basecolor_${index}.png`);
    const ktx2 = join(workDir, `basecolor_${index}.ktx2`);
    index += 1;
    await sharp(image).resize(px, px, { fit: 'fill', kernel: 'lanczos3' }).png().toFile(png);
    if (useKtx2) {
      execFileSync('basisu', ['-ktx2', '-mipmap', '-srgb', ...DEFAULT_BASISU_ARGS, png, '-output_file', ktx2], { stdio: 'ignore' });
      texture.setImage(new Uint8Array(readFileSync(ktx2))).setMimeType('image/ktx2');
    } else {
      const webp = await sharp(png).webp({ quality: 90 }).toBuffer();
      texture.setImage(new Uint8Array(webp)).setMimeType('image/webp');
    }
  }
  if (useKtx2) doc.createExtension(KHRTextureBasisu).setRequired(true);
}

async function compressGeometry(doc: Document, keepEmpties = false): Promise<void> {
  await doc.transform(
    reorder({ encoder: MeshoptEncoder }),
    quantize(),
    prune(keepEmpties ? { keepLeaves: true, keepExtras: true } : {}),
  );
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({
    method: EXTMeshoptCompression.EncoderMethod.FILTER,
  });
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      mode: { type: 'string', default: 'body' },
      in: { type: 'string' },
      out: { type: 'string' },
      simplify: { type: 'string', default: '0' },
      'texture-px': { type: 'string', default: '2048' },
      'no-animations': { type: 'boolean', default: false },
      pbr: { type: 'boolean', default: false },
      'no-ktx2': { type: 'boolean', default: false },
      'keep-empties': { type: 'boolean', default: false },
      actions: { type: 'string' },
      height: { type: 'string' },
      rot: { type: 'string', default: '0' },
      front: { type: 'string', default: '+z' },
      grip: { type: 'string', default: 'auto' },
      'grip-face': { type: 'string', default: 'center' },
      report: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  if (values.help || !values.in || !values.out) {
    console.log(`Usage:
  node stage3-refine/glb/process.ts --mode body|prop|weapon|anim-library --in <in.glb> --out <out.glb> [options]

Options:
  --simplify <tris>     Target triangle count via meshoptimizer (0 = keep original)
  --texture-px <px>     Resize baseColor texture square resolution (default: 2048)
  --pbr                 Keep PBR materials & normals (default: convert to KHR_materials_unlit)
  --no-ktx2             Encode textures as WebP instead of KTX2/BasisU (no basisu CLI needed)
  --no-animations       Strip embedded animations (for static character meshes)
  --keep-empties        Preserve empty anchor nodes and extras
  --height <meters>     Target prop height (prop mode)
  --rot <deg>           Y-axis rotation in degrees (prop mode, default: 0)
  --front +x|+z         Source weapon front axis (weapon mode, default: +z)
  --grip <0..1|auto>    Grip height ratio (weapon mode, default: auto)
  --grip-face center|back  Grip anchor face (weapon mode; use back for shields)
  --actions a,b,c       Subset of animation clip names (anim-library mode)
  --report <file.json>  Optional JSON metrics output`);
    return values.help ? 0 : 2;
  }

  await MeshoptDecoder.ready;
  await MeshoptEncoder.ready;
  await MeshoptSimplifier.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  });

  const inPath = resolve(values.in);
  const outPath = resolve(values.out);
  const srcBytes = new Uint8Array(readFileSync(inPath));
  const doc = await io.readBinary(srcBytes);
  const mode = values.mode!;
  const targetTris = Number(values.simplify ?? 0);
  const texPx = Number(values['texture-px'] ?? 2048);
  const useKtx2 = !values['no-ktx2'];
  let simplifyError: number | null = null;

  if (mode === 'anim-library') {
    const keepActions = values.actions ? values.actions.split(',').map((s) => s.trim()).filter(Boolean) : null;
    const root = doc.getRoot();
    for (const anim of root.listAnimations()) {
      if (keepActions && !keepActions.includes(anim.getName())) {
        anim.dispose();
        continue;
      }
      for (const ch of anim.listChannels()) {
        const node = ch.getTargetNode()?.getName() ?? '';
        const path = ch.getTargetPath();
        const keep = !node.startsWith('socket_') && (path === 'rotation' || (path === 'translation' && node === 'mixamorig:Hips'));
        if (!keep) {
          ch.getSampler()?.dispose();
          ch.dispose();
        }
      }
    }
    for (const node of root.listNodes()) {
      node.setMesh(null);
      node.setSkin(null);
    }
    for (const mesh of root.listMeshes()) mesh.dispose();
    for (const skin of root.listSkins()) skin.dispose();
    await doc.transform(resample(), prune(), dedup());
    doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({
      method: EXTMeshoptCompression.EncoderMethod.FILTER,
    });
  } else {
    if (mode === 'body' && doc.getRoot().listSkins().length === 0) {
      throw new Error(`${inPath} has no skin (not a rigged character mesh)`);
    }
    if (values['no-animations']) {
      for (const a of doc.getRoot().listAnimations()) a.dispose();
    }
    if (mode === 'prop') {
      const h = Number(values.height);
      if (!(h > 0)) throw new Error('--mode prop requires --height <meters>');
      prepProp(doc, Number(values.rot ?? 0), h);
    }
    if (mode === 'weapon') {
      faceFront(doc, (values.front === '+x' ? '+x' : '+z'));
      const grip = values.grip === 'auto' ? detectGrip(doc) : Number(values.grip);
      moveOriginToGrip(doc, grip, values['grip-face'] === 'back' ? 'back' : 'center');
    }
    if (!values.pbr) stripToUnlitColor(doc);
    simplifyError = await simplifyDoc(doc, targetTris);

    const workDir = mkdtempSync(join(tmpdir(), 'charpipe-proc-'));
    try {
      await processTextures(doc, texPx, useKtx2, workDir);
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
    await doc.transform(resample(), prune(values['keep-empties'] ? { keepLeaves: true, keepExtras: true } : {}), dedup());
    await compressGeometry(doc, Boolean(values['keep-empties']));
  }

  const outBytes = await io.writeBinary(doc);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, outBytes);

  const tris = triangleCount(doc);
  const joints = doc.getRoot().listSkins()[0]?.listJoints().map((j) => j.getName()) ?? [];
  const report = {
    mode,
    input: inPath,
    input_sha256: createHash('sha256').update(srcBytes).digest('hex'),
    output: outPath,
    output_bytes: outBytes.byteLength,
    triangles: tris,
    joints: joints.length,
    sockets: joints.filter((j) => j.startsWith('socket_')),
    animations: doc.getRoot().listAnimations().map((a) => a.getName()),
    simplify_error: simplifyError,
    texture_px: mode === 'anim-library' ? null : texPx,
    ktx2: mode === 'anim-library' ? null : useKtx2,
    unlit: mode === 'anim-library' ? null : !values.pbr,
  };
  if (values.report) {
    mkdirSync(dirname(resolve(values.report)), { recursive: true });
    writeFileSync(resolve(values.report), `${JSON.stringify(report, null, 2)}\n`);
  }
  console.log(
    `[OK] ${mode} -> ${outPath} (${tris} tris, ${joints.length} joints, ${(outBytes.byteLength / 1e6).toFixed(2)} MB)`,
  );
  return 0;
}

process.exitCode = await main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  return 1;
});
