"""把烘焙后动作里陷进地面的身体和手抬到地面以上（Blender，怪物倒地、起身、踉跄用）。

    Blender -b --factory-startup -P stage5-motion-repair/body_ground.py -- \
        --in <mixamo_char_bake.py 输出 GLB> --out <输出 GLB> [--clips <动作,...>] [--tol 0.005] [--smooth 3] [--loop <动作,...>] [--hands-only <动作,...>] [--ground-from <动作>]

怪物身子矮、胳膊长，Mixamo 的倒地、起身动作套上去，躺地时身体陷进地面、撑地时手插进地里（Mixamo 原始文件里就这样）。
地面取 --ground-from 那段动作（站着起步）首帧的最低点，不给就取静止姿势的最低点。逐帧两步：
1. 身体（主权重骨骼不在胳膊上的顶点）最低点低于地面 --tol 以上，就把髋部整体往上抬（躺着时整个身体贴地，站着时不动）；
2. 抬完后，每只手（主权重为 Hand 及手指的顶点）还低于地面，就按两节反向动力学把手腕往上抬，上臂、前臂跟着弯，手的世界朝向不变。
--hands-only 列出的动作（站着的动作，抬髋部会让脚离地）跳过第 1 步。
抬高量先逐帧求出，再前后各 --smooth 帧取最大值并平滑，避免一帧一跳。--loop 列出的循环动作平滑时首尾相接。
输出给 mixamo_char_merge.mjs 用，和 mixamo_char_bake.py 的输出同格式。
"""

from __future__ import annotations

import argparse
import sys

import bpy
from mathutils import Matrix, Vector

HIPS = "mixamorig:Hips"
ARMS = {"L": ("mixamorig:LeftArm", "mixamorig:LeftForeArm", "mixamorig:LeftHand"),
        "R": ("mixamorig:RightArm", "mixamorig:RightForeArm", "mixamorig:RightHand")}


def parse() -> argparse.Namespace:
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="src", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--clips", default="")
    ap.add_argument("--tol", type=float, default=0.005)
    ap.add_argument("--smooth", type=int, default=3)
    ap.add_argument("--loop", default="")
    ap.add_argument("--hands-only", default="")
    ap.add_argument("--ground-from", default="")
    return ap.parse_args(sys.argv[sys.argv.index("--") + 1:])


def groups(mesh) -> dict:
    """顶点按主权重骨骼分组：身体（不在胳膊上）、左手、右手"""
    names = {g.index: g.name for g in mesh.vertex_groups}
    out = {"body": [], "L": [], "R": []}
    for v in mesh.data.vertices:
        if not v.groups:
            continue
        n = names.get(max(v.groups, key=lambda x: x.weight).group, "")
        if n.startswith("mixamorig:LeftHand"):
            out["L"].append(v.index)
        elif n.startswith("mixamorig:RightHand"):
            out["R"].append(v.index)
        elif not any(k in n for k in ("Arm", "Hand")):
            out["body"].append(v.index)
    return out


def lowest(mesh, idx: dict) -> dict:
    ev = mesh.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = ev.to_mesh()
    mw = mesh.matrix_world
    r = {k: min((mw @ me.vertices[i].co).z for i in ids) for k, ids in idx.items()}
    ev.to_mesh_clear()
    return r


def about(p, q, m):
    return Matrix.Translation(p) @ q.to_matrix().to_4x4() @ Matrix.Translation(-p) @ m


def raise_hips(rig, base: Matrix, dz: float) -> None:
    """髋部从这一帧原来的位置（base，骨架空间）往上抬 dz。
    烘焙结果里髋部可能没有位移轨道，插第一个关键帧后后面的帧会沿用它，所以不能在当前姿势上加"""
    hp = rig.pose.bones[HIPS]
    m = base.copy()
    m.translation = m.translation + rig.matrix_world.inverted().to_3x3() @ Vector((0, 0, dz))
    hp.matrix = m
    bpy.context.view_layer.update()


def reach(rig, side: str, dz: float) -> None:
    """两节反向动力学：腕关节在世界里抬高 dz，肘留在肩–肘–腕平面里，手的朝向不变（同 foot_ground.py 的 lift）"""
    up, lo, hd = (rig.pose.bones[n] for n in ARMS[side])
    inv = rig.matrix_world.inverted()
    hand_m = hd.matrix.copy()
    h, k, a = up.head.copy(), lo.head.copy(), hd.head.copy()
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
    up.matrix = about(h, (k - h).rotation_difference(k2 - h), up.matrix)
    bpy.context.view_layer.update()
    kn, an = lo.head.copy(), hd.head.copy()
    lo.matrix = about(kn, (an - kn).rotation_difference(t2 - kn), lo.matrix)
    bpy.context.view_layer.update()
    hand_m.translation = hd.head
    hd.matrix = hand_m
    bpy.context.view_layer.update()


def smooth(v: list, w: int, loop: bool) -> list:
    if loop:
        # 循环：末帧与首帧相同，只在前 n-1 帧上首尾相接地取窗口，末帧照抄首帧
        m = len(v) - 1
        win = lambda x, i: [x[(i + d) % m] for d in range(-w, w + 1)]
        s = [max(win(v, i)) for i in range(m)]
        s = [sum(win(s, i)) / (2 * w + 1) for i in range(m)]
        return s + [s[0]]
    s = [max(v[max(0, i - w):i + w + 1]) for i in range(len(v))]
    return [sum(s[max(0, i - w):i + w + 1]) / len(s[max(0, i - w):i + w + 1]) for i in range(len(s))]


def main() -> None:
    a = parse()
    ground = None
    for step in ("ground", "fix"):
        # 量地面和修动作各自重新导入：同一次导入里先设过别的动作，后面的动作会算错（实测起身的手偏 1.5 米）
        bpy.ops.wm.read_factory_settings(use_empty=True)
        scn = bpy.context.scene
        scn.render.fps = 30
        bpy.ops.import_scene.gltf(filepath=a.src)
        rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
        mesh = next(o for o in bpy.data.objects if o.type == "MESH" and any(m.type == "ARMATURE" for m in o.modifiers))
        idx = groups(mesh)
        tracks = list(rig.animation_data.nla_tracks)
        for tr in tracks:
            tr.mute = True
        if step == "fix":
            break
        rig.animation_data.action = None
        bpy.context.view_layer.update()
        ground = min(lowest(mesh, idx).values())
        if a.ground_from:
            # 取一段站着起步的动作首帧的最低点：Mixamo 动作站立时脚底比静止姿势略低
            rig.animation_data.action = next(tr.strips[0].action for tr in tracks if tr.name == a.ground_from or tr.strips[0].action.name.split("|")[0] == a.ground_from)
            scn.frame_set(int(rig.animation_data.action.frame_range[0]))
            ground = lowest(mesh, {"body": idx["body"]})["body"]
    want = set(filter(None, a.clips.split(",")))
    loops = set(filter(None, a.loop.split(",")))
    print("GROUND 地面 %.3f" % ground)
    hands_only = set(filter(None, a.hands_only.split(",")))
    for tr in tracks:
        act = tr.strips[0].action
        name = act.name.split("|")[0] if "|" in act.name else tr.name
        if want and name not in want:
            continue
        rig.animation_data.action = act
        f0, f1 = map(int, act.frame_range)
        frames = range(f0, f1 + 1)
        need, base = [], []
        for f in frames:
            scn.frame_set(f)
            base.append(rig.pose.bones[HIPS].matrix.copy())
            z = lowest(mesh, {"body": idx["body"]})["body"]
            need.append(ground - z if z < ground - a.tol and name not in hands_only else 0.0)
        body = smooth(need, a.smooth, name in loops)
        for i, f in enumerate(frames):
            scn.frame_set(f)
            raise_hips(rig, base[i], body[i])
            rig.pose.bones[HIPS].keyframe_insert("location", frame=f)
        # 手在抬过髋部之后再量
        hand = {s: [] for s in ARMS}
        for f in frames:
            scn.frame_set(f)
            lo = lowest(mesh, {s: idx[s] for s in ARMS})
            for s in ARMS:
                hand[s].append(ground - lo[s] if lo[s] < ground - a.tol else 0.0)
        hand = {s: smooth(v, a.smooth, name in loops) for s, v in hand.items()}
        for i, f in enumerate(frames):
            if not any(hand[s][i] > 1e-4 for s in ARMS):
                continue
            scn.frame_set(f)
            for s in ARMS:
                if hand[s][i] > 1e-4:
                    reach(rig, s, hand[s][i])
                    for n in ARMS[s]:
                        pb = rig.pose.bones[n]
                        pb.keyframe_insert("rotation_quaternion", frame=f)
                        pb.keyframe_insert("location", frame=f)
        print("FIX", name, "帧", len(frames), "身体最大抬高 %.3f" % max(body),
              "手最大抬高 L %.3f R %.3f" % (max(hand["L"]), max(hand["R"])))
        rig.animation_data.action = None
    for tr in tracks:
        tr.mute = False
    bpy.ops.export_scene.gltf(filepath=a.out, export_format="GLB", export_animations=True,
                              export_animation_mode="NLA_TRACKS", export_force_sampling=True,
                              export_frame_step=1, export_materials="NONE", export_image_format="NONE")
    print("OUT", a.out)


main()
