"""把一段动作左右镜像：原来右手做的，镜像以后是左手做（Blender）。

    Blender -b -t 1 --factory-startup -P stage5-motion-repair/clip_mirror.py -- \
        --in <mixamo_char_bake.py 的输出 GLB> --out <输出 GLB> --clip <片段名> [--clip ...]

做法：每一帧，每根骨头去看它左右对称的那一根（名字里 Left ↔ Right；中间的骨头看自己）「比静止姿势偏了多少」，
把这个偏转对着身体正中的竖直面照镜子，再加到自己的静止姿势上；胯和 Root 的左右位置取反。
这样不要求左右骨头的轴向一致，只要求模型的静止姿势左右对称。
顺带量每一段里左手（拿盾的手）最低的那一刻——那就是砸下去的时刻。
只输出点了名的片段；输出给 mixamo_char_merge.mjs 取动画轨道用，不直接进游戏。
"""

from __future__ import annotations

import argparse
import sys

import bpy
from mathutils import Matrix

MOVED = {"Root", "mixamorig:Hips"}   # 身体的平移在这两根骨头上
MIRROR = Matrix(((-1, 0, 0), (0, 1, 0), (0, 0, 1)))
SHIELD_HAND = "mixamorig:LeftHand"


def parse() -> argparse.Namespace:
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="src", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--clip", action="append", required=True)
    return ap.parse_args(sys.argv[sys.argv.index("--") + 1:])


def partner(name: str, names: set[str]) -> str:
    for a, b in (("Left", "Right"), ("Right", "Left")):
        if a in name:
            other = name.replace(a, b)
            if other in names:
                return other
    return name


def use(rig, act) -> None:
    rig.animation_data.action = act
    slots = getattr(act, "slots", None)
    if slots and hasattr(rig.animation_data, "action_slot"):
        rig.animation_data.action_slot = slots[0]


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
    bones = list(rig.pose.bones)   # 父骨头排在子骨头前面
    names = {b.name for b in bones}
    rest = {b.name: b.bone.matrix_local.to_3x3() for b in bones}
    other = {b.name: partner(b.name, names) for b in bones}
    pairs = sum(1 for k, v in other.items() if k != v)
    done = []
    for name in a.clip:
        act = bpy.data.actions.get(name) or next((x for x in bpy.data.actions if x.name.startswith(name)), None)
        if act is None:
            raise SystemExit(f"STOP 没有这一段：{name}（有：{[x.name for x in bpy.data.actions]}）")
        act.name = name
        use(rig, act)
        f0, f1 = map(int, act.frame_range)
        low, low_f = 1e9, f0
        for f in range(f0, f1 + 1):
            scn.frame_set(f)
            bpy.context.view_layer.update()
            before = {b.name: b.matrix.copy() for b in bones}
            for b in bones:
                src = before[other[b.name]]
                delta = src.to_3x3() @ rest[other[b.name]].inverted()
                rot = (MIRROR @ delta @ MIRROR) @ rest[b.name]
                bpy.context.view_layer.update()
                if b.name in MOVED:
                    t = src.translation.copy()
                    t.x = -t.x
                else:
                    t = b.matrix.translation.copy()   # 跟着父骨头走，自己不挪
                b.matrix = Matrix.Translation(t) @ rot.to_4x4()
                b.keyframe_insert("rotation_quaternion", frame=f)
                if b.name in MOVED:
                    b.keyframe_insert("location", frame=f)
            bpy.context.view_layer.update()
            z = (rig.matrix_world @ rig.pose.bones[SHIELD_HAND].matrix).translation.z
            if z < low:
                low, low_f = z, f
        print(f"MIRROR {name}：{f1 - f0 + 1} 帧，左右成对的骨头 {pairs} 根；左手最低在第 {low_f - f0} 帧（{(low_f - f0) / 30:.2f} 秒），离地 {low:.2f} 米")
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
