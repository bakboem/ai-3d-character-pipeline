// 用法：node stage5-motion-repair/hips_align.mjs <动作库 GLB> <参照动作库目录> <片段前缀> <参照片段前缀>
// 同一段动作烘焙到别的体型上时（例：罐雷小贩的受击烘到所有怪），髋部高度是原角色的，换体型后身体整体偏低或偏高。
// 把 <片段前缀>__<模型> 的髋部位移整体平移，让第一帧等于该模型参照库里 <参照片段前缀>__<模型> 的第一帧（已验收的站姿），动作里的起伏保留。
// 参照库：<参照动作库目录>/<模型>.glb。原地写回。
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const [libPath, refDir, prefix, refPrefix] = process.argv.slice(2);
const doc = await io.read(libPath);
const hipsT = (a) => a.listChannels().find((c) => c.getTargetNode().getName() === 'mixamorig:Hips' && c.getTargetPath() === 'translation');
for (const a of doc.getRoot().listAnimations()) {
  if (!a.getName().startsWith(`${prefix}__`)) continue;
  const model = a.getName().slice(prefix.length + 2);
  const ref = await io.read(`${refDir}/${model}.glb`);
  const ra = ref.getRoot().listAnimations().find((x) => x.getName() === `${refPrefix}__${model}`);
  const rc = ra && hipsT(ra), c = hipsT(a);
  if (!rc || !c) { console.log(model, '缺髋部位移，跳过'); continue; }
  const r0 = rc.getSampler().getOutput().getElement(0, []), out = c.getSampler().getOutput(), a0 = out.getElement(0, []);
  const d = r0.map((x, i) => x - a0[i]);
  const arr = out.getArray().slice(); for (let i = 0; i < arr.length; i += 3) { arr[i] += d[0]; arr[i + 1] += d[1]; arr[i + 2] += d[2]; }
  out.setArray(arr);
  console.log(model, '髋部平移', d.map((x) => x.toFixed(3)).join(', '));
}
await io.write(libPath, doc);
