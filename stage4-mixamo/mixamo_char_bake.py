"""把 Mixamo 按角色适配的动作烘焙到游戏模型自己的骨骼上（Blender）。

    Blender -b --factory-startup -P stage5-motion-repair/mixamo_char_bake.py -- \
        --model <解压后的游戏模型 GLB> --out <输出 GLB> [--trim <起>:<止>] <动作 FBX> [<动作 FBX> ...]

Mixamo 返回的动作是 T 字静止姿势，游戏模型是 A 字静止姿势，直接拷旋转值手臂会歪。
这里逐帧让游戏骨骼在世界空间里跟住同名的 Mixamo 骨骼（COPY_TRANSFORMS + 可视烘焙），
每个动作导出成一段与 FBX 同名（去扩展名、空格换下划线、小写）的动画；骨骼静止姿势与网格不变。
身体的升降、平移多半烘焙在 Root 骨骼上，合并时要保留 Root 的位移（见 mixamo_char_merge.mjs）。
--trim 只烘焙每段动作的 起–止 秒（按 30 帧每秒），烘焙结果平移到从动作原起点开始。
输出只给 mixamo_char_merge.mjs 取动画轨道用，不直接进游戏。
"""

from __future__ import annotations

import argparse
import os
import sys

import bpy


def parse() -> argparse.Namespace:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--trim", help="起:止（秒），只烘焙这一段")
    ap.add_argument("clips", nargs="+")
    return ap.parse_args(sys.argv[sys.argv.index("--") + 1:])


def clip_name(path: str) -> str:
    return os.path.splitext(os.path.basename(path))[0].strip().lower().replace(" ", "_")


def armature_of(objs) -> bpy.types.Object:
    return next(o for o in objs if o.type == "ARMATURE")


def fcurves(act: bpy.types.Action) -> list:
    """动作的全部曲线（Blender 5 分层动作在 layers → strips → channelbags 里）"""
    if getattr(act, "layers", None):
        return [fc for layer in act.layers for strip in layer.strips for bag in strip.channelbags for fc in bag.fcurves]
    return list(act.fcurves)


def follow(rig, src) -> None:
    for pb in rig.pose.bones:
        if pb.name in src.pose.bones:
            c = pb.constraints.new("COPY_TRANSFORMS")
            c.target, c.subtarget = src, pb.name


def main() -> None:
    a = parse()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scn = bpy.context.scene
    scn.render.fps = 30
    bpy.ops.import_scene.gltf(filepath=a.model)
    rig = armature_of(bpy.data.objects)
    rig.animation_data_create()
    for o in [o for o in bpy.data.objects if o.type == "MESH" and not any(m.type == "ARMATURE" for m in o.modifiers)]:
        bpy.data.objects.remove(o)   # 导入器生成的骨骼显示用 Icosphere
    actions = []
    for path in a.clips:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.fbx(filepath=path)
        new = set(bpy.data.objects) - before
        src = armature_of(new)
        act = src.animation_data.action
        f0, f1 = map(int, act.frame_range)
        b0, b1 = f0, f1
        if a.trim:
            t0, t1 = map(float, a.trim.split(":"))
            b0, b1 = f0 + round(t0 * 30), min(f0 + round(t1 * 30), f1)
        for o in bpy.context.selected_objects:
            o.select_set(False)
        rig.select_set(True)
        bpy.context.view_layer.objects.active = rig
        follow(rig, src)
        bpy.ops.object.mode_set(mode="POSE")
        bpy.ops.pose.select_all(action="SELECT")
        bpy.ops.nla.bake(frame_start=b0, frame_end=b1, only_selected=True, visual_keying=True,
                         clear_constraints=True, use_current_action=False, bake_types={"POSE"})
        bpy.ops.object.mode_set(mode="OBJECT")
        baked = rig.animation_data.action
        baked.name = clip_name(path)
        if b0 != f0:  # 截取段平移回动作原起点
            for fc in fcurves(baked):
                for kp in fc.keyframe_points:
                    kp.co.x -= b0 - f0
                    kp.handle_left.x -= b0 - f0
                    kp.handle_right.x -= b0 - f0
        baked.use_fake_user = True
        actions.append(baked)
        rig.animation_data.action = None
        for o in new:
            bpy.data.objects.remove(o)
        bpy.data.actions.remove(act)
        print("BAKED", baked.name, b1 - b0 + 1)
    # 每段动作放一条 NLA 轨道，导出时各成一段动画
    for act in actions:
        tr = rig.animation_data.nla_tracks.new()
        tr.name = act.name
        tr.strips.new(act.name, int(act.frame_range[0]), act)
    bpy.ops.export_scene.gltf(filepath=a.out, export_format="GLB", export_animations=True,
                              export_animation_mode="NLA_TRACKS", export_force_sampling=True,
                              export_frame_step=1, export_materials="NONE", export_image_format="NONE")
    print("OUT", a.out, len(actions))


main()
