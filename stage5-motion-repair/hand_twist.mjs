// 用法：node stage5-motion-repair/hand_twist.mjs <动作库 GLB> <骨骼名> <度数>
// 把某根骨骼的旋转轨道每一帧都绕它自己的骨轴（本地 +Y）再转 <度数>，原地改写。
// 用途：Mixamo 给个别角色重定向时会把手腕整个拧 180°（锈锚打手 2026-11-11：四段单手斧动作里右手骨相对裂蹄魔卒同一段都绕骨轴差 180°，
// 左手、前臂、静止姿势都一致；武器跟着手，锤头就朝后了）。拧回来之后再量、再看图。出处记录里要写明。
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const [file, bone, deg] = process.argv.slice(2);
const half = (Number(deg) * Math.PI) / 360, ty = Math.sin(half), tw = Math.cos(half);
const doc = await io.read(file);
let n = 0;
for (const a of doc.getRoot().listAnimations()) for (const ch of a.listChannels()) {
  if (ch.getTargetNode()?.getName() !== bone || ch.getTargetPath() !== 'rotation') continue;
  // 动作库的旋转是压缩过的整数（normalized int16）：必须用 getElement 取还原后的值，不能直接拿 getArray 的原始整数
  //（2026-11-11：直接拿原始整数写回，四元数长度成了 32767，播放时手部顶点炸开）。写回前逐个归一化。
  const out = ch.getSampler().getOutput(), arr = new Float32Array(out.getCount() * 4);
  for (let k = 0; k < out.getCount(); k++) {
    const [x, y, z, w] = out.getElement(k, []), i = k * 4;
    // q · (0, ty, 0, tw)：在骨骼本地再转
    const q = [x * tw - z * ty, y * tw + w * ty, z * tw + x * ty, w * tw - y * ty], l = Math.hypot(...q) || 1;
    arr[i] = q[0] / l; arr[i + 1] = q[1] / l; arr[i + 2] = q[2] / l; arr[i + 3] = q[3] / l;
  }
  out.setArray(arr).setNormalized(false); n++;
}
await io.write(file, doc);
console.log(`${file}：${bone} 的 ${n} 条旋转轨道绕骨轴转了 ${deg}°`);
