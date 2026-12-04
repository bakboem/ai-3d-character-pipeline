// 用法：node stage5-motion-repair/clip_take.mjs <源动作库 GLB> <新动作库 GLB> <动作>[,<动作>…]
// 领用：从一个动作库（比如备用库 assets/animations/spare/*.glb）里把这几个动作的片段（每个主角各一份，<动作>__<主角>）原样取出来，
// 存成一个新的动作库。片段内容不改；源库不动。新动作一律放新库（20 动作 第一节第 9 条）：新库已存在就停。
import { existsSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const [src, dst, list] = process.argv.slice(2);
if (!src || !dst || !list) { console.error('用法见文件开头'); process.exit(2); }
if (existsSync(dst)) { console.error(`STOP ${dst} 已经存在：新动作放新库，换个库名`); process.exit(1); }
const want = new Set(list.split(',').filter(Boolean));
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(src);
const kept = [];
for (const a of doc.getRoot().listAnimations()) {
  if (want.has(a.getName().split('__')[0])) kept.push(a.getName());
  else { for (const c of a.listChannels()) c.dispose(); for (const s of a.listSamplers()) s.dispose(); a.dispose(); }
}
const missing = [...want].filter((m) => !kept.some((k) => k.split('__')[0] === m));
if (missing.length) { console.error(`STOP 源库里没有：${missing.join('、')}`); process.exit(1); }
await doc.transform(prune());
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER }); // 同 mixamo_char_merge.mjs
await io.write(dst, doc);
console.log(`领用 ${kept.length} 段：${kept.join('、')}`);
