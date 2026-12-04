// 用法：node stage5-motion-repair/clip_reverse.mjs <动作库 GLB> <原动作> <新动作>
// 把库里每段 <原动作>__<模型> 倒放，存成 <新动作>__<模型>（原段不动；新段已存在时替换）。
// 倒放：整段时长 T 取所有轨道的最晚时刻；每条轨道的关键帧 (t, v) 变成 (T − t, v) 并按时间重排（合并时去掉了多余关键帧，各轨道时刻不均匀），根位移随之反向。
// 常见用途：将收武器动作倒放生成拔武器动作。
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune, dedup } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const [file, src, dst] = process.argv.slice(2);
if (!file || !src || !dst) throw new Error('用法：node stage5-motion-repair/clip_reverse.mjs <动作库 GLB> <原动作> <新动作>');
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(file);
const root = doc.getRoot();
const buf = root.listBuffers()[0];
let n = 0;
for (const a of root.listAnimations()) {
  const [name, model] = a.getName().split('__');
  if (name !== src || !model) continue;
  root.listAnimations().find((x) => x.getName() === `${dst}__${model}`)?.dispose();
  const na = doc.createAnimation(`${dst}__${model}`);
  const T = Math.max(...a.listChannels().map((ch) => { const inp = ch.getSampler().getInput(); return inp.getScalar(inp.getCount() - 1); }));
  for (const ch of a.listChannels()) {
    const s = ch.getSampler(); const inp = s.getInput(); const o = s.getOutput(); const k = o.getElementSize(); const cnt = o.getCount();
    const times = new Float32Array(cnt); const rev = new Float32Array(cnt * k); const e = [];   // getElement / getScalar 按浮点取值（读回的轨道可能是量化整数）
    for (let i = 0; i < cnt; i++) { const src_i = cnt - 1 - i; times[i] = T - inp.getScalar(src_i); o.getElement(src_i, e); for (let j = 0; j < k; j++) rev[i * k + j] = e[j]; }
    const smp = doc.createAnimationSampler()
      .setInput(doc.createAccessor().setType('SCALAR').setArray(times).setBuffer(buf))
      .setOutput(doc.createAccessor().setType(o.getType()).setArray(rev).setBuffer(buf))
      .setInterpolation(s.getInterpolation());
    na.addSampler(smp).addChannel(doc.createAnimationChannel().setTargetNode(ch.getTargetNode()).setTargetPath(ch.getTargetPath()).setSampler(smp));
  }
  n++;
}
if (!n) throw new Error(`库里没有 ${src}__<模型>`);
await doc.transform(prune(), dedup());
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });   // 同 mixamo_char_merge.mjs
await io.write(file, doc);
console.log(`reversed ${src} → ${dst} × ${n}`);
