"""穿装模型躯干权重整理：脖子、胸口中央去掉肩（锁骨）与上臂的影响。在 Blender 中无界面运行：

    blender -b --factory-startup \\
        -P stage3-refine/blender/torso_weights.py -- --in <refine_body.py 精修后的 GLB> --out <输出 GLB>

为什么：Tripo 整身穿装模型是一整块网格，自动绑定把脖子、下巴、头盔下沿和胸甲中央分给了锁骨甚至上臂
（锁骨骨骼起点在身体中线上）。攻击时手臂抬起、锁骨后收，胸口中间、脖子、头跟着被拉扯。

做法（Spine1 骨骼起点以上）：
  1. 按顶点离脊柱的左右距离算保留系数 f（smoothstep）：胸口 4–10 cm、脖子 5.5–9 cm，
     两段在脖子根下 2 cm 到上 1 cm 之间连续过渡；Spine1→Spine2 之间逐渐生效；
  2. 肩与上臂权重乘 f，移出的部分按高度给竖直骨骼：Spine1/Spine2 之间线性分配，
     脖子根上下 5 cm 内由 Spine2 渐变到 Neck/Head；
  3. 每顶点最多 4 个影响、归一化。肩甲（离脊柱 10 cm 以外）不变。
骨骼与挂点不改（导出后静止姿势与输入一致）。只使用 Blender 自带的 Python 与 glTF 插件。
"""

from __future__ import annotations

import argparse
import sys

import bpy

MIXAMO = "mixamorig:"
CHEST = (0.04, 0.10)  # 胸口：离脊柱左右距离从 4 cm 起逐渐保留肩的影响，10 cm 起完全保留
# 后背（--back）：肩胛随上臂转得多，过渡带太陡会在背上撕开、鼓包；后背单独用更宽的过渡带，胸前不变
NECK = (0.055, 0.09)  # 脖子与头


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser()
    p.add_argument("--in", dest="src", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--chest", default=None, help="胸口的过渡带（米），如 0.10,0.12；不给时为 4–10 cm。穿装模型的胸甲与护肩分界：窄而陡的过渡带放在两者之间的缝上，胸甲整块随上身、护肩整块随上臂")
    p.add_argument("--back", default=None, help="后背的过渡带（米），如 0.04,0.18；不给时与胸口相同")
    p.add_argument("--back-blur", type=float, default=0.0, help="后背上半部权重在（左右, 高低）平面上的高斯模糊半径（米），0 为不做")
    return p.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])


def smooth(e0: float, e1: float, x: float) -> float:
    t = min(1.0, max(0.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def ramp(z: float, za: float, zb: float) -> float:
    return min(1.0, max(0.0, (z - za) / (zb - za)))


def blur_back(mesh, heads, sigma: float) -> None:
    """后背上半部（Spine1 以上、脖子根以上 4 cm 以下、两侧上臂起点以内）的权重模糊：Tripo 自动绑定在肩胛处留下一条竖直的硬边，
    上臂大角度转动（双手持械左臂横过身体）时沿这条边撕开、鼓包。把这片背面投影到（左右 x, 高低 z）平面上，
    在 1 cm 网格上对每个骨骼的权重做高斯模糊再写回；区域边缘 4 cm 内渐变回原权重，上臂本身不动。"""
    import numpy as np
    vg = mesh.vertex_groups
    world = mesh.matrix_world
    cx, cy = heads["Neck"].x, heads["Spine2"].y
    z1, zn = heads["Spine1"].z, heads["Neck"].z + 0.04   # 肩顶在脖子根以上
    xl = abs(heads["LeftArm"].x - cx) - 0.01
    cell = 0.01
    pts, idx = [], []
    for v in mesh.data.vertices:
        co = world @ v.co
        if co.y > cy and z1 <= co.z <= zn and abs(co.x - cx) <= xl:
            pts.append((co.x - cx, co.z)); idx.append(v.index)
    if not idx:
        return
    P = np.array(pts); n = len(idx)
    gx = ((P[:, 0] + xl) / cell).astype(int); gz = ((P[:, 1] - z1) / cell).astype(int)
    NX, NZ = gx.max() + 1, gz.max() + 1
    groups = sorted({g.group for i in idx for g in mesh.data.vertices[i].groups})
    col = {gi: k for k, gi in enumerate(groups)}
    W = np.zeros((n, len(groups)))
    for r, i in enumerate(idx):
        for g in mesh.data.vertices[i].groups:
            W[r, col[g.group]] = g.weight
    r = max(1, int(round(2.5 * sigma / cell))); ker = np.exp(-0.5 * (np.arange(-r, r + 1) * cell / sigma) ** 2); ker /= ker.sum()
    def conv(a, axis):
        return np.apply_along_axis(lambda m: np.convolve(m, ker, mode="same"), axis, a)
    cnt = np.zeros((NX, NZ)); np.add.at(cnt, (gx, gz), 1); cntb = conv(conv(cnt, 0), 1)
    edge = np.minimum.reduce([P[:, 1] - z1, zn - P[:, 1], xl - np.abs(P[:, 0])]) / 0.04
    m = np.clip(edge, 0, 1)
    out = np.empty_like(W)
    for k in range(len(groups)):
        g = np.zeros((NX, NZ)); np.add.at(g, (gx, gz), W[:, k]); gb = conv(conv(g, 0), 1)
        out[:, k] = gb[gx, gz] / np.maximum(cntb[gx, gz], 1e-9)
    out = (1 - m[:, None]) * W + m[:, None] * out
    for r_, i in enumerate(idx):
        top = np.argsort(-out[r_])[:4]; tot = out[r_, top].sum()
        for g in [g.group for g in mesh.data.vertices[i].groups]:
            vg[g].remove([i])
        for k in top:
            if out[r_, k] > 1e-4:
                vg[groups[k]].add([i], float(out[r_, k] / tot), "REPLACE")
    print(f"[torso_weights] back_blur sigma={sigma} verts={n}")


def main() -> None:
    args = parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args.src)
    arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
    mesh = next(o for o in bpy.context.scene.objects if o.type == "MESH" and o.vertex_groups)
    heads = {b.name[len(MIXAMO):]: arm.matrix_world @ b.head_local for b in arm.data.bones if b.name.startswith(MIXAMO)}
    vg = mesh.vertex_groups
    index = {g.name[len(MIXAMO):]: g.index for g in vg if g.name.startswith(MIXAMO)}
    name_of = {i: n for n, i in index.items()}
    limb = {n for n in index if "Shoulder" in n or n.endswith("Arm")}
    cx = heads["Neck"].x
    chest = tuple(float(x) for x in args.chest.split(",")) if args.chest else CHEST
    back = tuple(float(x) for x in args.back.split(",")) if args.back else chest
    cy = heads["Spine2"].y   # glTF 导入后角色正面朝 -Y，脊柱以后（+Y）为后背
    z1, z2, zn, zh = heads["Spine1"].z, heads["Spine2"].z, heads["Neck"].z, heads["Head"].z
    world = mesh.matrix_world
    changed = 0
    for v in mesh.data.vertices:
        co = world @ v.co
        if co.z < z1:
            continue
        k = ramp(co.z, zn - 0.02, zn + 0.01)
        band = back if co.y > cy else chest
        f = smooth(band[0] + (NECK[0] - band[0]) * k, band[1] + (NECK[1] - band[1]) * k, abs(co.x - cx))
        f = max(f, 1 - ramp(co.z, z1, z2))
        if f >= 1:
            continue
        w = {name_of[g.group]: g.weight for g in v.groups if g.group in name_of}
        moved = sum(x for n, x in w.items() if n in limb) * (1 - f)
        if moved <= 1e-4:
            continue
        for n in limb & w.keys():
            w[n] *= f
        if co.z < z2:
            target = {"Spine1": 1 - ramp(co.z, z1, z2), "Spine2": ramp(co.z, z1, z2)}
        else:
            t, h = ramp(co.z, zn - 0.03, zn + 0.02), ramp(co.z, zn, zh)
            target = {"Spine2": 1 - t, "Neck": t * (1 - h), "Head": t * h}
        for n, x in target.items():
            w[n] = w.get(n, 0.0) + moved * x
        top = sorted(w.items(), key=lambda item: -item[1])[:4]
        total = sum(x for _, x in top)
        for gi in [g.group for g in v.groups if g.group in name_of]:
            vg[gi].remove([v.index])
        for n, x in top:
            if x > 1e-4:
                vg[index[n]].add([v.index], x / total, "REPLACE")
        changed += 1
    print(f"[torso_weights] changed={changed} verts={len(mesh.data.vertices)} arm_x={abs(heads['LeftArm'].x - cx):.3f} shoulder_x={abs(heads['LeftShoulder'].x - cx):.3f}")
    if args.back_blur > 0:
        blur_back(mesh, heads, args.back_blur)
    for o in [o for o in bpy.context.scene.objects if o not in (arm, mesh)]:
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.export_scene.gltf(filepath=args.out, export_format="GLB", export_yup=True, export_skins=True,
                              export_def_bones=False, export_animations=False, export_apply=False)


main()
