/**
 * Generate a tiny original idle clip from a character skeleton.
 * This is NOT Mixamo content — a 2s sine-wave hip bob / spine sway so the
 * Studio viewer can preview a bind-pose character without redistributing
 * Adobe Mixamo animation files.
 */
import { writeFileSync } from 'node:fs';
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

function findNode(doc, names) {
  const want = new Set(names);
  return doc.getRoot().listNodes().find((n) => want.has(n.getName()));
}

export async function writePlaceholderIdle(characterGlb, outPath) {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
  });
  const src = await io.read(characterGlb);
  const hips = findNode(src, ['mixamorig:Hips', 'Hips']);
  const spine = findNode(src, ['mixamorig:Spine', 'Spine']);
  if (!hips) {
    throw new Error(`No Mixamo Hips node in ${characterGlb}; cannot build placeholder idle`);
  }

  const doc = new Document();
  const buf = doc.createBuffer();
  const anim = doc.createAnimation('placeholder_idle');

  const copyNode = (srcNode) => {
    const node = doc.createNode(srcNode.getName()).setTranslation(srcNode.getTranslation()).setRotation(srcNode.getRotation()).setScale(srcNode.getScale());
    return node;
  };

  const scene = doc.createScene('placeholder');
  const hipsNode = copyNode(hips);
  scene.addChild(hipsNode);
  const times = new Float32Array([0, 1, 2]);
  const y0 = hips.getTranslation()[1];
  const hipPos = new Float32Array([
    ...hips.getTranslation(),
    hips.getTranslation()[0],
    y0 + 0.012,
    hips.getTranslation()[2],
    ...hips.getTranslation(),
  ]);
  const tAcc = doc.createAccessor('idle_t').setType('SCALAR').setArray(times).setBuffer(buf);
  const pAcc = doc.createAccessor('idle_hips_t').setType('VEC3').setArray(hipPos).setBuffer(buf);
  const hipSamp = doc.createAnimationSampler().setInput(tAcc).setOutput(pAcc).setInterpolation('LINEAR');
  anim.addSampler(hipSamp).addChannel(
    doc.createAnimationChannel().setTargetNode(hipsNode).setTargetPath('translation').setSampler(hipSamp),
  );

  if (spine) {
    const spineNode = copyNode(spine);
    hipsNode.addChild(spineNode);
    const q0 = spine.getRotation();
    const sway = new Float32Array([...q0, ...q0, ...q0]);
    const sAcc = doc.createAccessor('idle_spine_r').setType('VEC4').setArray(sway).setBuffer(buf);
    const spineSamp = doc.createAnimationSampler().setInput(tAcc).setOutput(sAcc).setInterpolation('LINEAR');
    anim.addSampler(spineSamp).addChannel(
      doc.createAnimationChannel().setTargetNode(spineNode).setTargetPath('rotation').setSampler(spineSamp),
    );
  }

  doc.getRoot().setExtras({
    generator: 'charpipe placeholder-idle',
    note: 'Procedural preview clip — not Mixamo content. Bake Mixamo locally for production.',
  });

  const bytes = await io.writeBinary(doc);
  writeFileSync(outPath, bytes);
  return { out: outPath, bytes: bytes.byteLength, clip: 'placeholder_idle', duration: 2 };
}
