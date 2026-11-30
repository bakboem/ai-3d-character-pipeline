// 用法：node stage5-motion-repair/twist_clamp.mjs <模型.glb> <动作库.glb> <最大度数> [骨骼名 ...]（默认两只手骨）
// 把手骨相对模型静止姿势绕骨轴（本地 +Y）的拧转限制在 ±<最大度数> 内，摆动（弯手腕）不动，原地改写。
// 配合 wrist_twist.mjs：线性蒙皮下手腕拧过头会塌细（60° 以内粗细还剩 87% 以上）。
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const [modelFile, lib, maxDeg, ...rest] = process.argv.slice(2);
const bones = rest.length ? rest : ['mixamorig:LeftHand', 'mixamorig:RightHand'];
const model = await io.read(modelFile), doc = await io.read(lib);
const mul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const lim = (Number(maxDeg) * Math.PI) / 180;
let n = 0, changed = 0;
for (const bone of bones) {
  const r = model.getRoot().listNodes().find((x) => x.getName() === bone).getRotation(), inv = [-r[0], -r[1], -r[2], r[3]];
  for (const a of doc.getRoot().listAnimations()) for (const ch of a.listChannels()) {
    if (ch.getTargetNode()?.getName() !== bone || ch.getTargetPath() !== 'rotation') continue;
    // 用 getElement 取还原后的值（旋转可能是压缩整数），写回前归一化；见 hand_twist.mjs 的说明。
    const out = ch.getSampler().getOutput(), arr = new Float32Array(out.getCount() * 4);
    for (let k = 0; k < out.getCount(); k++) { const e = out.getElement(k, []), l = Math.hypot(...e) || 1; for (let j = 0; j < 4; j++) arr[k * 4 + j] = e[j] / l; }
    for (let i = 0; i < arr.length; i += 4) {
      const q = mul(inv, [arr[i], arr[i + 1], arr[i + 2], arr[i + 3]]);
      let ang = 2 * Math.atan2(q[1], q[3]); if (ang > Math.PI) ang -= 2 * Math.PI; if (ang < -Math.PI) ang += 2 * Math.PI;
      if (Math.abs(ang) <= lim) continue;
      const tw = [0, Math.sin(ang / 2), 0, Math.cos(ang / 2)], swing = mul(q, [0, -tw[1], 0, tw[3]]);
      const c = Math.sign(ang) * lim, q2 = mul(r, mul(swing, [0, Math.sin(c / 2), 0, Math.cos(c / 2)]));
      const l2 = Math.hypot(...q2) || 1; arr[i] = q2[0] / l2; arr[i + 1] = q2[1] / l2; arr[i + 2] = q2[2] / l2; arr[i + 3] = q2[3] / l2; changed++;
    }
    out.setArray(arr).setNormalized(false); n++;
  }
}
await io.write(lib, doc);
console.log(`${lib}：${n} 条轨道，${changed} 帧拧转超过 ${maxDeg}°，已限制`);
