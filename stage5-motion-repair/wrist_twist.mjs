// 用法：node stage5-motion-repair/wrist_twist.mjs <模型.glb> <动作库.glb> [...更多动作库]
// 量每段动作里手骨相对前臂绕骨轴（本地 +Y）拧了多少度（相对模型静止姿势）。
// 线性蒙皮下，手腕那一圈顶点一半跟前臂、一半跟手；手拧 θ 度，这一圈的粗细缩到 cos(θ/2)：
// 90° 剩 71%，120° 剩 50%，150° 剩 26%，180° 缩成一个点——看上去像手腕被细线勒断。
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const [modelFile, ...libs] = process.argv.slice(2);
const model = await io.read(modelFile);
const rest = {};
for (const side of ['Left', 'Right']) rest[side] = model.getRoot().listNodes().find((n) => n.getName() === `mixamorig:${side}Hand`).getRotation();
const mul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
for (const lib of libs) {
  const doc = await io.read(lib);
  for (const a of doc.getRoot().listAnimations()) {
    const out = [];
    for (const side of ['Left', 'Right']) {
      const ch = a.listChannels().find((c) => c.getTargetNode()?.getName() === `mixamorig:${side}Hand` && c.getTargetPath() === 'rotation');
      if (!ch) { out.push(`${side[0]} 无轨道`); continue; }
      const r = rest[side], inv = [-r[0], -r[1], -r[2], r[3]], o = ch.getSampler().getOutput();
      let max = 0; const all = [];
      for (let i = 0; i < o.getCount(); i++) { const q = mul(inv, o.getElement(i, [])); let t = (2 * Math.atan2(q[1], q[3]) * 180) / Math.PI; t = ((t + 540) % 360) - 180; max = Math.max(max, Math.abs(t)); all.push(t); }
      all.sort((x, y) => x - y); const med = all[Math.floor(all.length / 2)];
      out.push(`${side === 'Left' ? '左' : '右'}手最多拧 ${max.toFixed(0)}°，中位 ${med.toFixed(0)}°（手腕剩 ${(Math.abs(Math.cos((max * Math.PI) / 360)) * 100).toFixed(0)}% 粗）`);
    }
    console.log(a.getName().padEnd(34), out.join('；'));
  }
}
