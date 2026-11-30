// 用法：node stage5-motion-repair/clip_concat.mjs <动作库 GLB> <输出 GLB> <新名>=<前段>+<后段>[@过渡秒[/后段倍速]] [...]
// 把动作库里的两段首尾相接成一段（例：被击倒 = 倒下 + 起身）。名字不带 __<模型> 后缀，库里每个模型各接一份：
//   hero_knock=hero_knock_fall+hero_knock_getup@0.2 → hero_knock__char_a、hero_knock__char_d……
// 后段倍速 < 1 是把后段放慢（例 /0.85：起身放慢到 0.85 倍）。
// 后段整体往后挪到前段结尾，再提前「过渡秒」重叠；重叠里后段从前段最后一帧的姿势渐变过来（旋转球面插值，位移线性）。
// Root 的位移是根运动：后段整段水平平移，让它的第一帧在水平方向接上前段的最后一帧，人不会瞬移回原点；
// 高度不平移——两段原始动作躺倒的高度可能一段放在髋部、一段放在 Root 上，对齐 Root 高度会把人整体抬离地面（被击倒那段实测抬了 30 厘米）。
// 接完删掉前段、后段，库里只留接好的那段。
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const [input, out, ...specs] = process.argv.slice(2);
const doc = await io.read(input);
const root = doc.getRoot();
const buf = root.listBuffers()[0];
const FPS = 30;

/** 通道在时刻 t 的值（线性 / 四元数球面插值，超出两端取端点） */
function sample(ch, t) {
  const s = ch.getSampler(), times = s.getInput().getArray(), o = s.getOutput(), n = times.length, e = [];
  if (t <= times[0]) return o.getElement(0, e).slice();
  if (t >= times[n - 1]) return o.getElement(n - 1, e).slice();
  let i = 1; while (times[i] < t) i++;
  const k = (t - times[i - 1]) / (times[i] - times[i - 1]);
  return mix(o.getElement(i - 1, []).slice(), o.getElement(i, []).slice(), k, ch.getTargetPath() === 'rotation');
}
function mix(a, b, k, quat) {
  if (!quat) return a.map((x, i) => x + (b[i] - x) * k);
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) { b = b.map((x) => -x); d = -d; }
  if (d > 0.9995) { const r = a.map((x, i) => x + (b[i] - x) * k), l = Math.hypot(...r); return r.map((x) => x / l); }
  const th = Math.acos(d), s = Math.sin(th), wa = Math.sin((1 - k) * th) / s, wb = Math.sin(k * th) / s;
  return a.map((x, i) => x * wa + b[i] * wb);
}
const end = (a) => Math.max(...a.listChannels().map((c) => { const t = c.getSampler().getInput().getArray(); return t[t.length - 1]; }));

// 世界向上换到 Root 本地（Root 的父节点是转过的：FBX 转来时 Z 朝上）
function upInRoot() {
  const rootNode = root.listNodes().find((n) => n.getName() === 'Root');
  const parent = rootNode && root.listNodes().find((n) => n.listChildren().includes(rootNode));
  if (!parent) return [0, 1, 0];
  const m = parent.getWorldMatrix();
  // 3×3 部分的逆转置作用在 (0,1,0) 上 = 求解 M·u = (0,1,0)
  const a = [[m[0], m[4], m[8]], [m[1], m[5], m[9]], [m[2], m[6], m[10]]];
  const det = (q) => q[0][0] * (q[1][1] * q[2][2] - q[1][2] * q[2][1]) - q[0][1] * (q[1][0] * q[2][2] - q[1][2] * q[2][0]) + q[0][2] * (q[1][0] * q[2][1] - q[1][1] * q[2][0]);
  const D = det(a), b = [0, 1, 0];
  const u = [0, 1, 2].map((c) => det(a.map((row, r) => row.map((x, k) => (k === c ? b[r] : x)))) / D);
  const l = Math.hypot(...u); return u.map((x) => x / l);
}
const UP = upInRoot();
const anims = new Map(root.listAnimations().map((a) => [a.getName(), a]));
for (const spec of specs) {
  const [name, rest] = spec.split('='); const [pair, tail = '0.2'] = rest.split('@'); const [ov, rt = '1'] = tail.split('/'); const rate = Number(rt); const [aName, bName] = pair.split('+');
  const overlap = Number(ov);
  const models = [...anims.keys()].filter((n) => n.startsWith(`${aName}__`)).map((n) => n.slice(aName.length + 2));
  if (!models.length) throw new Error(`库里没有 ${aName}__*`);
  for (const m of models) {
    const A = anims.get(`${aName}__${m}`), B = anims.get(`${bName}__${m}`);
    if (!B) throw new Error(`库里没有 ${bName}__${m}`);
    const ta = end(A), tb = end(B) / rate, start = ta - overlap, total = start + tb;
    const na = doc.createAnimation(`${name}__${m}`);
    const key = (c) => `${c.getTargetNode().getName()}|${c.getTargetPath()}`;
    const bCh = new Map(B.listChannels().map((c) => [key(c), c]));
    for (const ca of A.listChannels()) {
      const cb = bCh.get(key(ca)); if (!cb) continue;
      const path = ca.getTargetPath(), quat = path === 'rotation', isRoot = ca.getTargetNode().getName() === 'Root' && path === 'translation';
      const aEnd = sample(ca, ta), b0 = sample(cb, 0), sb = (t) => sample(cb, t * rate);
      const times = [], values = [];
      for (let f = 0; f <= Math.round(total * FPS); f++) {
        const t = f / FPS; let v;
        if (t <= start) v = sample(ca, t);
        else {
          let bv = sb(t - start);
          if (isRoot) {
            const d = aEnd.map((x, i) => x - b0[i]), dv = d[0] * UP[0] + d[1] * UP[1] + d[2] * UP[2];
            bv = bv.map((x, i) => x + d[i] - dv * UP[i]);
          }
          const k = Math.min(1, (t - start) / overlap);
          v = k < 1 ? mix(sample(ca, Math.min(t, ta)), bv, k * k * (3 - 2 * k), quat) : bv;
        }
        times.push(t); values.push(...v);
      }
      const smp = doc.createAnimationSampler()
        .setInput(doc.createAccessor().setType('SCALAR').setArray(new Float32Array(times)).setBuffer(buf))
        .setOutput(doc.createAccessor().setType(quat ? 'VEC4' : 'VEC3').setArray(new Float32Array(values)).setBuffer(buf))
        .setInterpolation('LINEAR');
      na.addSampler(smp).addChannel(doc.createAnimationChannel().setTargetNode(ca.getTargetNode()).setTargetPath(path).setSampler(smp));
    }
    console.log(`${name}__${m}: ${ta.toFixed(2)} + ${tb.toFixed(2)}（后段 ${rate} 倍速）− ${overlap} = ${total.toFixed(2)} 秒`);
    A.dispose(); B.dispose();
  }
}
await io.write(out, doc);
