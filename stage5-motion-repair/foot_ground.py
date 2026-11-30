"""把烘焙后动作里陷进地面的脚抬到地面以上（Blender）。

    Blender -b --factory-startup -P stage5-motion-repair/foot_ground.py -- \
        --in <mixamo_char_bake.py 输出 GLB> --out <输出 GLB> [--clips <动作,...>] [--clear 0] [--tol 0.005] [--smooth 2] [--loop <动作,...>]

逐帧求左右脚（主权重为 Foot、ToeBase 的顶点）的最低点，比 --clear（米，地面 y=0）低 --tol 以上就把那只脚往上抬到 --clear
（站立贴地的几毫米误差不动）：
大腿、小腿按两节反向动力学转动（膝盖留在原来的腿平面里），脚的世界朝向不变，其余骨骼不动。
抬高量先逐帧求出，再前后各 --smooth 帧取最大值并平滑，避免一帧一跳。不给 --clips 就处理全部动作。
--loop 列出的循环动作（首帧与末帧相同，如跑步）平滑时首尾相接，末帧抬高量取首帧的，循环处不会跳。
输出给 mixamo_char_merge.mjs 用，和 mixamo_char_bake.py 的输出同格式。
"""

from __future__ import annotations

import argparse
import sys

import bpy
from mathutils import Matrix, Vector

SIDES = {"L": ("mixamorig:LeftUpLeg", "mixamorig:LeftLeg", "mixamorig:LeftFoot", "mixamorig:LeftToeBase"),
         "R": ("mixamorig:RightUpLeg", "mixamorig:RightLeg", "mixamorig:RightFoot", "mixamorig:RightToeBase")}


def parse() -> argparse.Namespace:
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="src", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--clips", default="")
    ap.add_argument("--clear", type=float, default=0.0)
    ap.add_argument("--tol", type=float, default=0.005)
    ap.add_argument("--smooth", type=int, default=2)
    ap.add_argument("--loop", default="")
    return ap.parse_args(sys.argv[sys.argv.index("--") + 1:])


def foot_verts(mesh) -> dict:
    """每只脚：主权重骨骼为 Foot 或 ToeBase 的顶点下标"""
    names = {g.index: g.name for g in mesh.vertex_groups}
    out = {s: [] for s in SIDES}
    for v in mesh.data.vertices:
        if not v.groups:
            continue
        g = max(v.groups, key=lambda x: x.weight)
        for s, bones in SIDES.items():
            if names.get(g.group) in bones[2:]:
                out[s].append(v.index)
    return out


def lowest(mesh, idx: dict) -> dict:
    ev = mesh.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = ev.to_mesh()
    mw = mesh.matrix_world
    r = {s: min((mw @ me.vertices[i].co).z for i in ids) for s, ids in idx.items()}
    ev.to_mesh_clear()
    return r


def lift(rig, side: str, dz: float) -> None:
    """两节反向动力学：踝关节在世界里抬高 dz，膝盖留在髋–膝–踝平面里，脚的朝向不变。
    全部在骨架空间里算（骨架物体可能带缩放），绕关节转用 T(p)·Q·T(-p)·M"""
    up, lo, ft, _ = (rig.pose.bones[n] for n in SIDES[side])
    inv = rig.matrix_world.inverted()
    foot_m = ft.matrix.copy()
    h, k, a = up.head.copy(), lo.head.copy(), ft.head.copy()
    t = a + inv.to_3x3() @ Vector((0, 0, dz))
    l1, l2 = (k - h).length, (a - k).length
    d = min((t - h).length, l1 + l2 - 1e-5)
    n = (k - h).cross(a - h)
    if n.length < 1e-9:
        return
    n.normalize()
    ht = (t - h).normalized()
    cos1 = max(-1.0, min(1.0, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)))
    side_dir = n.cross(ht).normalized()
    if side_dir.dot(k - h) < 0:
        side_dir = -side_dir
    k2 = h + ht * (l1 * cos1) + side_dir * (l1 * (1 - cos1 * cos1) ** 0.5)
    t2 = h + ht * d

    def about(p, q, m):
        return Matrix.Translation(p) @ q.to_matrix().to_4x4() @ Matrix.Translation(-p) @ m

    up.matrix = about(h, (k - h).rotation_difference(k2 - h), up.matrix)
    bpy.context.view_layer.update()
    kn, an = lo.head.copy(), ft.head.copy()
    lo.matrix = about(kn, (an - kn).rotation_difference(t2 - kn), lo.matrix)
    bpy.context.view_layer.update()
    foot_m.translation = ft.head
    ft.matrix = foot_m
    bpy.context.view_layer.update()


def main() -> None:
    a = parse()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scn = bpy.context.scene
    scn.render.fps = 30
    bpy.ops.import_scene.gltf(filepath=a.src)
    rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    mesh = next(o for o in bpy.data.objects if o.type == "MESH" and any(m.type == "ARMATURE" for m in o.modifiers))
    idx = foot_verts(mesh)
    want = set(filter(None, a.clips.split(",")))
    tracks = list(rig.animation_data.nla_tracks)
    for tr in tracks:
        tr.mute = True
    for tr in tracks:
        act = tr.strips[0].action
        name = act.name.split("|")[0] if "|" in act.name else tr.name
        if want and name not in want:
            continue
        rig.animation_data.action = act
        f0, f1 = map(int, act.frame_range)
        need = {s: [] for s in SIDES}
        for f in range(f0, f1 + 1):
            scn.frame_set(f)
            lo = lowest(mesh, idx)
            for s in SIDES:
                need[s].append(a.clear - lo[s] if lo[s] < a.clear - a.tol else 0.0)
        w = a.smooth
        if name in set(filter(None, a.loop.split(","))):
            # 循环：末帧与首帧相同，只在前 n-1 帧上首尾相接地取窗口，末帧照抄首帧
            def win(v, i):
                m = len(v) - 1
                return [v[(i + d) % m] for d in range(-w, w + 1)]
            sm = {s: [max(win(v, i)) for i in range(len(v) - 1)] for s, v in need.items()}
            sm = {s: [sum(win(v + [v[0]], i)) / (2 * w + 1) for i in range(len(v))] for s, v in sm.items()}
            sm = {s: v + [v[0]] for s, v in sm.items()}
        else:
            sm = {s: [max(v[max(0, i - w):i + w + 1]) for i in range(len(v))] for s, v in need.items()}
            sm = {s: [sum(v[max(0, i - w):i + w + 1]) / len(v[max(0, i - w):i + w + 1]) for i in range(len(v))] for s, v in sm.items()}
        fixed = 0
        for i, f in enumerate(range(f0, f1 + 1)):
            if not any(sm[s][i] > 1e-4 for s in SIDES):
                continue
            scn.frame_set(f)
            for s in SIDES:
                if sm[s][i] > 1e-4:
                    lift(rig, s, sm[s][i])
                    for n in SIDES[s][:3]:
                        pb = rig.pose.bones[n]
                        pb.keyframe_insert("rotation_quaternion", frame=f)
                        pb.keyframe_insert("location", frame=f)
            fixed += 1
        print("FIX", name, "帧", f1 - f0 + 1, "改动", fixed, "最大抬高 L %.3f R %.3f" % (max(sm["L"]), max(sm["R"])))
        rig.animation_data.action = None
    for tr in tracks:
        tr.mute = False
    bpy.ops.export_scene.gltf(filepath=a.out, export_format="GLB", export_animations=True,
                              export_animation_mode="NLA_TRACKS", export_force_sampling=True,
                              export_frame_step=1, export_materials="NONE", export_image_format="NONE")
    print("OUT", a.out)


main()
