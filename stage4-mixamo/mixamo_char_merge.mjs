/**
 * Merge per-character baked GLBs (from mixamo_char_bake.py) into a single skeleton-only
 * meshopt-compressed animation library GLB (`<clip>__<character>`).
 *
 * Keeps bone rotations plus Root & mixamorig:Hips translations (scales Hips translation into
 * the canonical skeleton space so runtime playback adapts cleanly across character heights).
 *
 * Usage:
 *   node stage4-mixamo/mixamo_char_merge.mjs <biped_skeleton.glb> <out_lib.glb> <char>=<baked.glb> [...]
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, resample } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const HIPS = 'mixamorig:Hips';
const ROOT = 'Root';

const [skeleton, out, ...pairs] = process.argv.slice(2);
if (!skeleton || !out || !pairs.length) {
  console.error('Usage: node stage4-mixamo/mixamo_char_merge.mjs <biped_skeleton.glb> <out_lib.glb> <char>=<baked.glb> [...]');
  process.exit(2);
}

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.decoder': MeshoptDecoder,
  'meshopt.encoder': MeshoptEncoder,
});

const doc = await io.read(skeleton);
const buf = doc.getRoot().listBuffers()[0] ?? doc.createBuffer();
for (const a of doc.getRoot().listAnimations()) a.dispose();
const nodes = new Map(doc.getRoot().listNodes().map((n) => [n.getName(), n]));
const srcRest = nodes.get(HIPS).getTranslation();
const len = (v) => Math.hypot(...v);

for (const pair of pairs) {
  const [model, file] = pair.split('=');
  if (!model || !file) throw new Error(`Expected <char>=<baked.glb>, got: ${pair}`);
  const src = await io.read(file);
  const dstRest = src.getRoot().listNodes().find((n) => n.getName() === HIPS).getTranslation();
  const ratio = len(dstRest) / len(srcRest);

  for (const sa of src.getRoot().listAnimations()) {
    const na = doc.createAnimation(`${sa.getName()}__${model}`);
    for (const ch of sa.listChannels()) {
      const name = ch.getTargetNode().getName();
      const path = ch.getTargetPath();
      const tgt = nodes.get(name);
      if (!tgt || path === 'scale' || (path === 'translation' && name !== HIPS && name !== ROOT)) continue;
      const s = ch.getSampler();
      const o = s.getOutput();
      const e = [];
      const values = [];
      for (let i = 0; i < o.getCount(); i++) {
        const v = o.getElement(i, e);
        values.push(
          ...(path === 'translation' && name === HIPS ? v.map((x, k) => srcRest[k] + (x - dstRest[k]) / ratio) : v),
        );
      }
      const smp = doc
        .createAnimationSampler()
        .setInput(doc.createAccessor().setType('SCALAR').setArray(new Float32Array(s.getInput().getArray())).setBuffer(buf))
        .setOutput(doc.createAccessor().setType(o.getType()).setArray(new Float32Array(values)).setBuffer(buf))
        .setInterpolation(s.getInterpolation());
      na.addSampler(smp);
      na.addChannel(doc.createAnimationChannel().setTargetNode(tgt).setTargetPath(path).setSampler(smp));
    }
    console.log('added', na.getName(), na.listChannels().length);
  }
}

await doc.transform(resample(), prune(), dedup());
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({
  method: EXTMeshoptCompression.EncoderMethod.FILTER,
});
await io.write(out, doc);
console.log('[OK] Merged ->', out);
