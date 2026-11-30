// 用法：node stage5-motion-repair/clip_wrist_turn.mjs <动作库 GLB> <片段名，如 attack_spin__char_a> <骨骼名> <qx,qy,qz,qw>
// 转手腕：把这一段里这根骨头每一帧的本地旋转都左乘同一个四元数（整段转同样的角度）。
// 四元数用验收页量：gripcheck 的 __grip.uprightFix(动作, 秒) —— 让主手武器竖直朝上的最小转动。
// 改的是还没验收的新库（库文件一变，库里的片段都要重新登记 pending）。
// 用于微调单个动作片段里的手腕局部朝向（例如让武器握柄保持竖直）。
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const [file, clip, bone, qs] = process.argv.slice(2);
if (!file || !clip || !bone || !qs) { console.error('用法见文件开头'); process.exit(2); }
const [ax, ay, az, aw] = qs.split(',').map(Number);
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(file);
let n = 0;
for (const a of doc.getRoot().listAnimations()) {
  if (a.getName() !== clip) continue;
  for (const c of a.listChannels()) {
    if (c.getTargetPath() !== 'rotation' || c.getTargetNode().getName() !== bone) continue;
    // 库里的旋转可能是压成整数存的：用 getElement 取出换算好的小数，写回时存成小数并归一
    const out = c.getSampler().getOutput(), v = new Float32Array(out.getCount() * 4), e = [];
    for (let k = 0; k < out.getCount(); k++) { out.getElement(k, e); v.set(e, k * 4); }
    for (let i = 0; i < v.length; i += 4) {
      const bx = v[i], by = v[i + 1], bz = v[i + 2], bw = v[i + 3];
      // a × b
      v[i] = aw * bx + ax * bw + ay * bz - az * by;
      v[i + 1] = aw * by - ax * bz + ay * bw + az * bx;
      v[i + 2] = aw * bz + ax * by - ay * bx + az * bw;
      v[i + 3] = aw * bw - ax * bx - ay * by - az * bz;
      const len = Math.hypot(v[i], v[i + 1], v[i + 2], v[i + 3]) || 1;
      for (let k = 0; k < 4; k++) v[i + k] /= len;
    }
    c.getSampler().setOutput(doc.createAccessor().setType('VEC4').setArray(v).setBuffer(out.getBuffer()));
    n += v.length / 4;
  }
}
if (!n) { console.error(`STOP 没找到 ${clip} 里 ${bone} 的旋转轨道`); process.exit(1); }
await io.write(file, doc);
console.log(`${clip} 的 ${bone}：${n} 帧各转了同一个角度 → ${file}`);
