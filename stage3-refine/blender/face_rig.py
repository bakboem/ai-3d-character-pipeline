"""Tripo 绑骨模型的脖子、头部关节与脸部权重，按本模型自己的网格重摆。在 Blender 中无界面运行：

    blender -b --factory-startup \\
        -P stage3-refine/blender/face_rig.py -- --in <画布绑骨 GLB> --out <输出 GLB> [--render <png 前缀>]
    blender -b --factory-startup \\
        -P stage3-refine/blender/face_rig.py -- --in <精修后的 GLB> --check

为什么（任务 20261104_head_weights_verify）：画布人形绑骨把 Neck 放在下巴底下、Head 放在鼻子高度，下半张脸跟 Neck 走，
动作里脖子、头转角不同，脸被撕开。本体与接口路线模型的规律：Neck 关节与上臂关节同高（脖子根部），
Head 关节在下巴底面上下 1 cm，下巴以上整张脸、头盔全归 Head。
已废弃的做法：只把 Head 压到 Neck 上方 1.2 cm、Neck 不动（下巴底面仍跟 Neck，「像纸片被挤压」）；
按本模型自身网格自动定位颈部与头部骨骼并整理权重，适用于任意人形绑骨模型。

做法：
  1. 量：Neck 高度 = 左右上臂关节（LeftArm / RightArm）的平均高度（画布锁骨关节常偏高 3–4 cm，不用）；
     下巴底面 = 沿头轴中线从正前方打射线，从脖子往上第一次前缘比脖子最凹处向前突出 --chin-jump 的高度；Head 高度 = 下巴底面。
     关节的前后左右位置不变（原 Neck、Head 的水平位置）。量不到下巴（脸被盖住等）时报错停下，不猜。
  2. 骨骼：Neck、Head 节点挪到上述高度（Neck 尾端接 Head，Spine2 尾端接 Neck）；朝向由后面的 align_bones.ts 对齐本体。
  3. 权重：只改 Neck 高度以上、原本 Head + Neck 份额过半，或在脖子柱（离头轴 --neck-r）内，或在下巴以上、离头轴左右 --face-half 内
     （脸宽；自动绑骨有时会把前突的下颌错误挂在 Spine2 与锁骨上）的顶点（两侧的护肩、领口不动）：
     Head 高度 + --ramp-above 以上全归 Head；以下 Head 份额 = smoothstep(Head 高度 − --ramp-below → Head 高度 + --ramp-above)，
     其余按原比例（原本给 Head 的部分改给 Neck）。
  4. 每顶点最多 4 个影响、归一化。
--render：另出头部近景权重上色图（红 Head、绿 Neck、蓝其他；正面、侧面），G3 逐个核对。
--check：入库检查（canvas_models.py 在 torso_weights 之后自动跑）：Head 节点以上 1–12 cm、头轴左右 7 cm 内、脸前半边的顶点，
  Head 份额 < 0.9 的不超过 --max-low 个（refine_body 的权重平滑把下巴底面的交界抹开 2–3 cm，那里残留 0.01–0.2 的 Neck 不算）；Neck 节点与上臂关节高度差不超过 1 cm。不过就退出码 1。
长度参数都按身高 1.8 m 换算。只使用 Blender 自带的 Python 与 glTF 插件。
"""

from __future__ import annotations

import argparse
import math
import sys

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser()
    p.add_argument("--in", dest="src", required=True)
    p.add_argument("--out", default="")
    p.add_argument("--render", default="")
    p.add_argument("--check", action="store_true")
    p.add_argument("--max-low", type=int, default=20, help="--check 时允许 Head 份额 < 0.9 的脸部顶点数")
    p.add_argument("--chin-jump", type=float, default=0.04, help="下巴前缘比脖子前缘向前突出多少算下巴（米，身高 1.8）")
    p.add_argument("--ramp-below", type=float, default=0.035)
    p.add_argument("--ramp-above", type=float, default=0.01)
    p.add_argument("--neck-r", type=float, default=0.08, help="脖子柱半径（米，身高 1.8）")
    p.add_argument("--face-half", type=float, default=0.10, help="下巴以上离头轴左右多远内算脸（米，身高 1.8）")
    p.add_argument("--own", type=float, default=0.5)
    return p.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])


def smooth(a: float, b: float, x: float) -> float:
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def shares(v, gname) -> dict[str, float]:
    ws = {gname[g.group]: g.weight for g in v.groups if g.weight > 0 and g.group in gname}
    s = sum(ws.values()) or 1
    return {k: x / s for k, x in ws.items()}


def render(mesh, arm, prefix: str, H: float) -> None:
    gname = {g.index: g.name.split(":")[-1] for g in mesh.vertex_groups}
    col = mesh.data.color_attributes.new("w", "FLOAT_COLOR", "POINT")
    for v in mesh.data.vertices:
        ws = shares(v, gname)
        h, n = ws.get("Head", 0.0), ws.get("Neck", 0.0)
        col.data[v.index].color = (h, n, max(0, 1 - h - n), 1)
    mesh.data.color_attributes.active_color = col
    W = arm.matrix_world
    J = {b.name.split(":")[-1]: W @ b.head_local for b in arm.data.bones}
    balls = []
    for k, c in (("Neck", (0, 1, 0, 1)), ("Head", (1, 0, 0, 1))):
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.006 * H, location=J[k])
        s = bpy.context.object; mat = bpy.data.materials.new(k); mat.diffuse_color = c; s.data.materials.append(mat); s.show_in_front = True
        balls.append(s)
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "FLAT"; sc.display.shading.color_type = "VERTEX"
    sc.render.resolution_x = sc.render.resolution_y = 600
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = "ORTHO"; cam.data.ortho_scale = 0.22 * H
    c = Vector((J["Head"].x, J["Head"].y, J["Neck"].z + 0.05 * H))
    for tag, d, rz in (("front", Vector((0, -1, 0)), 0), ("side", Vector((1, 0, 0)), math.pi / 2)):
        cam.location = c + d * 2 * H
        cam.rotation_euler = (math.pi / 2, 0, rz)
        sc.render.filepath = f"{prefix}_{tag}.png"
        bpy.ops.render.render(write_still=True)
    for s in balls:
        bpy.data.objects.remove(s)
    bpy.data.objects.remove(cam)
    mesh.data.color_attributes.remove(col)


def main() -> None:
    a = parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=a.src)
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    mesh = next(o for o in bpy.data.objects if o.type == "MESH" and any(g.name.endswith("Head") for g in o.vertex_groups))
    M = mesh.matrix_world
    P = [M @ v.co for v in mesh.data.vertices]
    zmin = min(p.z for p in P); H = max(p.z for p in P) - zmin
    u = H / 1.8   # 身高 1.8 m 下的 1 米
    W = arm.matrix_world
    J = {b.name.split(":")[-1]: W @ b.head_local for b in arm.data.bones}
    cm = lambda z: (z - zmin) / u * 100  # noqa: E731
    gname = {g.index: g.name.split(":")[-1] for g in mesh.vertex_groups}
    arm_z = (J["LeftArm"].z + J["RightArm"].z) / 2   # 本体、接口路线 Neck 与上臂同高；画布锁骨关节偏高，不用

    def face_low(head_z: float, ax: Vector) -> tuple[int, int]:
        tot = low = 0
        for v, p in zip(mesh.data.vertices, P):
            if head_z + 0.01 * u <= p.z <= head_z + 0.12 * u and abs(p.x - ax.x) < 0.07 * u and p.y < ax.y:
                tot += 1
                low += shares(v, gname).get("Head", 0.0) < 0.9
        return tot, low

    if a.check:
        tot, low = face_low(J["Head"].z, J["Head"])
        gap = abs(J["Neck"].z - arm_z) / u * 100
        ok = low <= a.max_low and gap <= 1.0
        print(f"FACE_RIG check：脸部顶点 {tot}，Head 份额 < 0.9 的 {low}（上限 {a.max_low}）；Neck 与上臂高度差 {gap:.1f} cm（上限 1）"
              f"{'' if ok else ' —— 不通过'}", flush=True)
        sys.exit(0 if ok else 1)

    # 1. 量
    neck_z = arm_z
    ax = J["Neck"]
    bvh = BVHTree.FromPolygons(P, [list(p.vertices) for p in mesh.data.polygons])
    far = 2 * H

    def front(z: float) -> float | None:
        hit = bvh.ray_cast(Vector((ax.x, ax.y - far, z)), Vector((0, 1, 0)), 2 * far)
        return hit[0].y if hit[0] is not None else None

    step = 0.0025 * u
    z, neck_front, chin_z = neck_z, None, None
    while z < J["Head"].z + 0.10 * u:
        f = front(z)
        if f is not None:
            neck_front = f if neck_front is None else max(neck_front, f)   # 前方为 -Y：脖子前缘最凹处 y 最大
            if neck_front - f > a.chin_jump * u:
                chin_z = z
                break
        z += step
    if chin_z is None:
        print("FACE_RIG 没找到下巴（中线前缘没有明显突出），停下", flush=True)
        sys.exit(1)
    head_z = chin_z
    print(f"FACE_RIG 身高 {H:.3f}（按 1.8 m 换算）：Neck {cm(J['Neck'].z):.1f} → {cm(neck_z):.1f} cm（上臂高度），"
          f"Head {cm(J['Head'].z):.1f} → {cm(head_z):.1f} cm（下巴底面）", flush=True)
    if head_z - neck_z < 0.03 * u:
        print(f"FACE_RIG 脖子只有 {(head_z - neck_z) / u * 100:.1f} cm（< 3 cm），下巴量得不对，停下", flush=True)
        sys.exit(1)

    # 2. 骨骼
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm.data.edit_bones
    inv = W.inverted()
    hb = next(b for b in eb if b.name.endswith(":Head")); nb = next(b for b in eb if b.name.endswith(":Neck")); s2 = next(b for b in eb if b.name.endswith(":Spine2"))
    connected = (s2.tail - nb.head).length < 1e-4
    hb.head = inv @ Vector((J["Head"].x, J["Head"].y, head_z))
    nb.head = inv @ Vector((J["Neck"].x, J["Neck"].y, neck_z))
    nb.tail = hb.head.copy()
    if connected:
        s2.tail = nb.head.copy()
    bpy.ops.object.mode_set(mode="OBJECT")

    # 3. 权重
    groups = {g.name.split(":")[-1]: g for g in mesh.vertex_groups}
    changed = 0
    for v, p in zip(mesh.data.vertices, P):
        if p.z < neck_z:
            continue
        ws = shares(v, gname)
        own = ws.get("Head", 0) + ws.get("Neck", 0)
        r = math.hypot(p.x - ax.x, p.y - ax.y)
        in_neck = p.z < head_z and r < a.neck_r * u
        in_face = p.z >= head_z and abs(p.x - ax.x) < a.face_half * u
        if own < a.own and not (in_neck or in_face):
            continue
        if p.z >= head_z + a.ramp_above * u:
            new = {"Head": 1.0}
        else:
            # 脖子段：Head 份额按高度，其余按原比例（原本给 Head 的部分改给 Neck）
            h = smooth(head_z - a.ramp_below * u, head_z + a.ramp_above * u, p.z)
            new = {k: x * (1 - h) for k, x in ws.items() if k not in ("Head", "Neck")}
            new["Neck"] = (1 - h) * own
            new["Head"] = h
        new = dict(sorted(((k, x) for k, x in new.items() if x > 1e-4), key=lambda kv: -kv[1])[:4])
        t = sum(new.values())
        for gi in [g.group for g in v.groups]:   # 先记组号再删：边遍历 v.groups 边删会错位，只删掉第一个
            mesh.vertex_groups[gi].remove([v.index])
        for k, x in new.items():
            groups[k].add([v.index], x / t, "REPLACE")
        changed += 1
    tot, low = face_low(head_z, Vector((J["Head"].x, J["Head"].y, head_z)))
    print(f"FACE_RIG 改权重 {changed} 个顶点；脸部顶点 {tot}，Head 份额 < 0.9 的 {low}", flush=True)
    if a.render:
        render(mesh, arm, a.render, H)
    bpy.ops.export_scene.gltf(filepath=a.out, export_format="GLB", export_animations=False, export_skins=True, export_image_format="AUTO")


main()
