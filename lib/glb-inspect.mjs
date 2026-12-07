/**
 * Shared GLB inspection used by `charpipe qa` and regression tests.
 *
 * Mixamo core bones must be present with a `mixamorig:` prefix. Extra joints
 * that Stage 3 injects (weapon sockets, Root, Armature) are allowed and must
 * not fail the prefix check — this is why the official sample_ranger.glb
 * previously failed `check_glb.py`.
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

export const MAIN_BONES = [
  'Hips',
  'Spine',
  'Spine1',
  'Spine2',
  'Neck',
  'Head',
  ...['Left', 'Right'].flatMap((side) =>
    ['Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot', 'ToeBase'].map((b) => `${side}${b}`),
  ),
];

const EXTRA_JOINT_RE = /^(socket_|tripo_node)/i;
const EXTRA_JOINT_NAMES = new Set(['Root', 'Armature']);

export function isAllowedExtraJoint(name) {
  const n = String(name || '');
  return EXTRA_JOINT_NAMES.has(n) || EXTRA_JOINT_RE.test(n);
}

export function isMixamoJoint(name) {
  return String(name || '').startsWith('mixamorig');
}

export function loadGlbJson(path) {
  const data = readFileSync(path);
  if (data.length < 20) throw new Error(`Not a valid GLB file: ${path}`);
  const magic = data.readUInt32LE(0);
  if (magic !== 0x46546c67) throw new Error(`Not a valid GLB file: ${path}`);
  const jsonLen = data.readUInt32LE(12);
  const json = JSON.parse(data.subarray(20, 20 + jsonLen).toString('utf8'));
  const sha256 = createHash('sha256').update(data).digest('hex');
  return { json, sha256, bytes: data.length };
}

export function inspectGlbSync(path, options = {}) {
  const maxTris = options.maxTris ?? 40000;
  const expectAnims = options.expectAnims ?? false;
  const allowUnrigged = options.allowUnrigged ?? false;
  const { json: g, sha256, bytes } = loadGlbJson(path);
  const names = (g.nodes ?? []).map((n) => n.name ?? '');
  const bones = new Set();
  for (const sk of g.skins ?? []) {
    for (const j of sk.joints ?? []) bones.add(names[j]);
  }
  const boneList = [...bones];
  const mixamoJoints = boneList.filter((b) => !isAllowedExtraJoint(b));
  const extraJoints = boneList.filter((b) => isAllowedExtraJoint(b));
  const short = new Set(boneList.map((b) => b.split(':').pop()));
  const missing = MAIN_BONES.filter((b) => !short.has(b));
  const mixamorigPrefix = mixamoJoints.length > 0 && mixamoJoints.every((b) => isMixamoJoint(b));
  const sockets = names.filter((n) => /^socket_/i.test(n));

  let tris = 0;
  for (const m of g.meshes ?? []) {
    for (const p of m.primitives ?? []) {
      const mode = p.mode ?? 4;
      const n = p.indices != null
        ? g.accessors[p.indices].count
        : g.accessors[p.attributes.POSITION].count;
      if (mode === 4) tris += Math.floor(n / 3);
    }
  }

  const materials = g.materials ?? [];
  const baseColorTexture = materials.some((m) => m.pbrMetallicRoughness?.baseColorTexture);
  const normalTexture = materials.some((m) => m.normalTexture);
  const animations = (g.animations ?? []).map((a) => ({
    name: a.name ?? '',
    channels: (a.channels ?? []).length,
    samplers: (a.samplers ?? []).length,
  }));

  const rigOk = allowUnrigged ? true : missing.length === 0 && mixamorigPrefix;
  const trisOk = tris <= maxTris;
  const texOk = baseColorTexture;
  const animOk = expectAnims ? animations.length > 0 : true;
  const passed = rigOk && trisOk && texOk && animOk;

  const reasons = [];
  if (!rigOk) {
    if (missing.length) reasons.push(`missing Mixamo bones: ${missing.join(', ')}`);
    if (!mixamorigPrefix) reasons.push('Mixamo joints missing mixamorig: prefix');
  }
  if (!trisOk) reasons.push(`triangles ${tris} > max ${maxTris}`);
  if (!texOk) reasons.push('no baseColorTexture');
  if (!animOk) reasons.push('expected animation tracks but found none');

  return {
    file: path,
    sha256,
    bytes,
    meshes: (g.meshes ?? []).length,
    nodes: names.length,
    bones: boneList.length,
    mixamo_joints: mixamoJoints.length,
    extra_joints: extraJoints.sort(),
    sockets,
    mixamorig_prefix: mixamorigPrefix,
    main_bones_missing: missing,
    triangles: tris,
    max_triangles: maxTris,
    baseColorTexture,
    normalTexture,
    animations: animations.length,
    clips: animations,
    images: (g.images ?? []).length,
    pass: passed,
    reasons,
  };
}
