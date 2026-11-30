// 用法：node stage5-motion-repair/strip_fingers.mjs <动作库 GLB> [...]
// 去掉手指骨（mixamorig:*Hand(Thumb|Index|Middle|Ring|Pinky)*）的动画轨道，原地改写。
// 拿武器的怪的拳头是按「空心拳」建的模，握柄穿在拳孔里、盾把贴在拳心；Mixamo 动作会让手指张合，拳孔跟着变形，
// 手指顶点就会挤进握柄或盾板（去掉手指轨道后手指保持建模时的拳头形状，避免穿入握柄或盾牌）。手指保持建模时的形状。
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const FINGER = /Hand(Thumb|Index|Middle|Ring|Pinky)/;
for (const file of process.argv.slice(2)) {
  const doc = await io.read(file);
  let n = 0;
  for (const a of doc.getRoot().listAnimations()) for (const ch of a.listChannels()) {
    if (FINGER.test(ch.getTargetNode()?.getName() ?? '')) { const s = ch.getSampler(); ch.dispose(); if (s && !s.listParents().some((p) => p.propertyType === 'AnimationChannel')) s.dispose(); n++; }
  }
  await doc.transform(prune());
  await io.write(file, doc);
  console.log(`${file}：去掉 ${n} 条手指轨道`);
}
