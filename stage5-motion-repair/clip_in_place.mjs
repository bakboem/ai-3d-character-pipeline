// 用法：node stage5-motion-repair/clip_in_place.mjs <动作库 GLB> <动作>[,<动作>…] [--dry]
// 原地化：把这几个动作（每个主角的 <动作>__<主角>）里骨骼的水平位移去掉，只留原地的动作（竖直方向和旋转不动）。
// 改的是还没验收的新库（库文件一变，库里的片段都要重新登记 pending）。--dry 只打印每条位移轨道走了多远，不写文件。
// 某些 Mixamo 动作没有原生原地版，这里在本地把水平位移去掉。
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const [file, list, flag] = process.argv.slice(2);
if (!file || !list) { console.error('用法见文件开头'); process.exit(2); }
const want = new Set(list.split(','));
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(file);
let n = 0;
for (const a of doc.getRoot().listAnimations()) {
  if (!want.has(a.getName().split('__')[0])) continue;
  for (const c of a.listChannels()) {
    if (c.getTargetPath() !== 'translation') continue;
    const out = c.getSampler().getOutput(), v = out.getArray().slice(), k = v.length / 3;
    const span = [0, 1, 2].map((ax) => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < k; i++) { lo = Math.min(lo, v[i * 3 + ax]); hi = Math.max(hi, v[i * 3 + ax]); } return +(hi - lo).toFixed(3); });
    const node = c.getTargetNode().getName();
    if (Math.max(span[0], span[2]) < 0.02) continue;
    console.log(`${a.getName()} ${node} 位移范围 x ${span[0]} y ${span[1]} z ${span[2]}`);
    if (flag === '--dry') continue;
    // 水平两个轴（x、z）钉在第一帧的位置；y（竖直）不动
    for (let i = 0; i < k; i++) { v[i * 3] = v[0]; v[i * 3 + 2] = v[2]; }
    // 采样器可能和别的通道共用同一份数据，换成自己的一份再写
    const acc = doc.createAccessor().setType('VEC3').setArray(v).setBuffer(out.getBuffer());
    c.getSampler().setOutput(acc);
    n++;
  }
}
if (flag !== '--dry') { await io.write(file, doc); console.log(`原地化 ${n} 条位移轨道 → ${file}`); }
