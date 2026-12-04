"""把一段射击动作的上半身整段抬高一个角度（仰射），腿和胯不动（Blender）。

    Blender -b -t 1 --factory-startup -P stage5-motion-repair/aim_pitch.py -- \
        --in <mixamo_char_bake.py 的输出 GLB> --out <输出 GLB> --clip <片段名>:<度> [--clip ...]

做法：每一帧把脊柱的三节（Spine、Spine1、Spine2）各绕同一根水平轴转 角度 ÷ 3，三节加起来正好是要的角度；
手臂、弓、头长在最上面那一节上，跟着一起抬。转轴取「和瞄准方向垂直的水平线」——瞄准方向按这一段中间那一帧
拉弦的手指向握弓的手来量（射箭是侧身站的，不能直接用模型的左右方向）。
只输出点了名的片段；输出给 mixamo_char_merge.mjs 取动画轨道用，不直接进游戏。
"""

from __future__ import annotations

import argparse
import math
import sys

import bpy
from mathutils import Matrix, Vector

SPINE = ["mixamorig:Spine", "mixamorig:Spine1", "mixamorig:Spine2"]
BOW_HAND, STRING_HAND = "mixamorig:LeftHand", "mixamorig:RightHand"


def parse() -> argparse.Namespace:
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="src", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--clip", action="append", required=True, help="片段名:度")
    return ap.parse_args(sys.argv[sys.argv.index("--") + 1:])


def use(rig, act) -> None:
    rig.animation_data.action = act
    slots = getattr(act, "slots", None)
    if slots and hasattr(rig.animation_data, "action_slot"):
        rig.animation_data.action_slot = slots[0]


def world(rig, name: str) -> Matrix:
    return rig.matrix_world @ rig.pose.bones[name].matrix


def aim_pitch_deg(rig) -> float:
    """现在这一帧瞄得有多高：拉弦的手指向握弓的手，和水平面的夹角（度）。"""
    d = world(rig, BOW_HAND).translation - world(rig, STRING_HAND).translation
    return math.degrees(math.atan2(d.z, math.hypot(d.x, d.y)))


def main() -> None:
    a = parse()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scn = bpy.context.scene
    scn.render.fps = 30
    bpy.ops.import_scene.gltf(filepath=a.src)
    rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    rig.animation_data_create()
    for tr in list(rig.animation_data.nla_tracks):
        rig.animation_data.nla_tracks.remove(tr)
    done = []
    for spec in a.clip:
        name, deg = spec.rsplit(":", 1)
        act = bpy.data.actions.get(name) or next((x for x in bpy.data.actions if x.name.startswith(name)), None)
        if act is None:
            raise SystemExit(f"STOP 没有这一段：{name}（有：{[x.name for x in bpy.data.actions]}）")
        act.name = name
        use(rig, act)
        f0, f1 = map(int, act.frame_range)
        # 瞄准方向：中间那一帧，拉弦的手 → 握弓的手，压到水平面上
        scn.frame_set((f0 + f1) // 2)
        bpy.context.view_layer.update()
        d = world(rig, BOW_HAND).translation - world(rig, STRING_HAND).translation
        aim = Vector((d.x, d.y, 0)).normalized()
        axis = aim.cross(Vector((0, 0, 1))).normalized()   # 绕它正转，瞄准方向往上抬
        before = aim_pitch_deg(rig)
        step = math.radians(float(deg)) / len(SPINE)
        inv = rig.matrix_world.inverted()
        for f in range(f0, f1 + 1):
            scn.frame_set(f)
            for bone in SPINE:   # 从下往上：下面一节转过以后，上面一节已经跟着转了，再转自己的那一份
                bpy.context.view_layer.update()
                pb = rig.pose.bones[bone]
                m = rig.matrix_world @ pb.matrix
                pivot = Matrix.Translation(m.translation)
                pb.matrix = inv @ (pivot @ Matrix.Rotation(step, 4, axis) @ pivot.inverted() @ m)
                pb.keyframe_insert("rotation_quaternion", frame=f)
        scn.frame_set((f0 + f1) // 2)
        bpy.context.view_layer.update()
        after = aim_pitch_deg(rig)
        print(f"PITCH {name} 要 {deg} 度；中间一帧瞄准方向和水平面的夹角 {before:.1f} → {after:.1f} 度；瞄准方向（水平）{aim.x:.2f},{aim.y:.2f}；{f1 - f0 + 1} 帧")
        act.use_fake_user = True
        done.append(act)
        rig.animation_data.action = None
    for act in done:
        tr = rig.animation_data.nla_tracks.new()
        tr.name = act.name
        tr.strips.new(act.name, int(act.frame_range[0]), act)
    for act in [x for x in bpy.data.actions if x not in done]:
        bpy.data.actions.remove(act)
    bpy.ops.export_scene.gltf(filepath=a.out, export_format="GLB", export_animations=True,
                              export_animation_mode="NLA_TRACKS", export_force_sampling=True,
                              export_frame_step=1, export_materials="NONE", export_image_format="NONE")
    print("OUT", a.out, len(done))


main()
