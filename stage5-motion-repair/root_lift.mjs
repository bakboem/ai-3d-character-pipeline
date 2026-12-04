// 用法：node stage5-motion-repair/root_lift.mjs <动作库 GLB> <抬高数据 JSON>
// 动作陷进地面时（Q 版大头翻滚时头会顶进地里）把整个人往上抬：给 Root 位移逐关键帧加上「世界向上 × 抬高量」。
// 抬高数据由游戏里逐帧量身体最低点算出（{ <模型> 或 <完整片段名>: { times, lift, up } }，up 是世界向上换到 Root 本地的向量；
// 一个库里有多段动作时按完整片段名给），
// 片段名 <动作>__<模型>；关键帧时刻对不上就报错，不猜。
import { readFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const [file, data] = process.argv.slice(2);
const lifts = JSON.parse(readFileSync(data, 'utf8'));
const doc = await io.read(file);
for (const anim of doc.getRoot().listAnimations()) {
  const model = anim.getName().split('__')[1];
  const L = lifts[anim.getName()] ?? lifts[model];
  if (!L) continue;
  const ch = anim.listChannels().find((c) => c.getTargetNode().getName() === 'Root' && c.getTargetPath() === 'translation');
  if (!ch) throw new Error(`${anim.getName()} 没有 Root 位移`);
  const s = ch.getSampler(), times = s.getInput().getArray(), out = s.getOutput(), v = out.getArray().slice();
  if (times.length !== L.times.length || times.some((t, i) => Math.abs(t - L.times[i]) > 1e-4)) throw new Error(`${anim.getName()} 关键帧时刻和抬高数据对不上`);
  for (let i = 0; i < times.length; i++) for (let k = 0; k < 3; k++) v[i * 3 + k] += L.up[k] * L.lift[i];
  out.setArray(v);
  console.log(anim.getName(), '最多抬', (Math.max(...L.lift) * 100).toFixed(1), 'cm');
}
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
await io.write(file, doc);
