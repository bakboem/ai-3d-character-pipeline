// 用法：node stage5-motion-repair/hips_shift.mjs <动作库 GLB> <片段前缀> <JSON：{模型: 竖直平移(动作库单位)}>
// 把 <片段前缀>__<模型> 的髋部位移沿动作库的竖直轴（Z，FBX 转来时 Z 朝上）整体平移。按游戏里量的脚底离地值换算后修正悬空 / 陷地。原地写回。
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const [libPath, prefix, json] = process.argv.slice(2);
const dz = JSON.parse(json), doc = await io.read(libPath);
for (const a of doc.getRoot().listAnimations()) {
  const model = a.getName().slice(prefix.length + 2);
  if (!a.getName().startsWith(`${prefix}__`) || !(model in dz)) continue;
  const c = a.listChannels().find((x) => x.getTargetNode().getName() === 'mixamorig:Hips' && x.getTargetPath() === 'translation');
  const out = c.getSampler().getOutput(), arr = out.getArray().slice();
  for (let i = 2; i < arr.length; i += 3) arr[i] += dz[model];
  out.setArray(arr);
}
await io.write(libPath, doc);
console.log('平移', Object.keys(dz).length, '只');
