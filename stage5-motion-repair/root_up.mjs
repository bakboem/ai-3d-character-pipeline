// 用法：node stage5-motion-repair/root_up.mjs <动作库 GLB> <动作名>[,<动作名>…]
// 让动作的身体高低照 Root 的上下位移走（倒立、跳起这类整个人离开原来高度的动作）：
// 烘焙时整个人的抬高放在 Root 的位移上，游戏原地播放（clips.ts inPlace）会把 Root 位移整个去掉，人就陷进地里（2026-11-24 旋踢「钻地里去了」）。
// 这里把这些片段（<动作名>__<模型>，库里每个模型各一份）的 Root 位移前后左右改回 Root 的静止位置、只留上下，
// 再在片段上写 extras.root_up = true；clips.ts 见到它就保留 Root 位移（原地仍然原地，高低照动作）。原地写回。
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const [file, list] = process.argv.slice(2);
const moves = list.split(',');
const doc = await io.read(file);
const root = doc.getRoot().listNodes().find((n) => n.getName() === 'Root');
if (!root) throw new Error(`${file} 里没有 Root 骨`);
const [rx, , rz] = root.getTranslation();
let done = 0;
for (const anim of doc.getRoot().listAnimations()) {
  if (!moves.includes(anim.getName().split('__')[0])) continue;
  const ch = anim.listChannels().find((c) => c.getTargetNode() === root && c.getTargetPath() === 'translation');
  if (!ch) throw new Error(`${anim.getName()} 没有 Root 位移`);
  const out = ch.getSampler().getOutput();
  const v = out.getArray().slice();
  for (let i = 0; i < v.length; i += 3) { v[i] = rx; v[i + 2] = rz; }
  out.setArray(v);
  anim.setExtras({ ...anim.getExtras(), root_up: true });
  done++;
  console.log('root_up', anim.getName());
}
if (!done) throw new Error(`没找到 ${list} 的片段`);
await io.write(file, doc);
