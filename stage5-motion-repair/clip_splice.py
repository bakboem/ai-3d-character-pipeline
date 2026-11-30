"""把一段动作里某几根骨骼的转动，按时间对齐后拼到另一段动作上（Blender）。

    Blender -b --factory-startup -P stage5-motion-repair/clip_splice.py -- \
        --in <mixamo_char_bake.py 输出 GLB> --base <底子动作> --donor <取骨骼的动作> --out-name <新动作> --out <输出 GLB> \
        [--bones <骨骼名正则>] [--base-t <秒>] [--donor-t <秒>] [--hold-start] [--hold-end] [--keep <动作,...>]

--base 可写成 a+b：底子为 a 接着 b（b 去掉首帧接在 a 末帧之后，用于 Mixamo 拆成两段的拔剑、收剑）。
新动作逐帧取底子动作的全部轨道，再把 --bones 匹配的骨骼的转动换成取骨骼动作在 (t − base_t + donor_t) 时刻的转动
（两段的对齐点：底子动作的 base_t 对上取骨骼动作的 donor_t；超出取骨骼动作首尾时取首帧或末帧）。
--hold-start / --hold-end：取骨骼动作对齐后比底子动作开始得早 / 结束得晚时，把新动作往前 / 往后延长到取骨骼动作的首 / 末帧，
延长部分底子动作停在首帧 / 末帧。新动作的帧号从底子动作的起始帧重新排起。
--keep：输出只留新动作和列出的动作（其余轨道删掉，免得合并时把素材也放进库）；不给就全留。
只换转动；位移（髋部、Root）都来自底子动作。用于剑盾拔剑：右手拔剑为底子，左臂取自镜像的过肩取物，
右手碰剑柄与左手碰盾对在同一时刻。
"""

from __future__ import annotations

import argparse
import re
import sys

import bpy

LEFT_ARM = r"mixamorig:Left(Shoulder|Arm|ForeArm|Hand.*)"


def parse() -> argparse.Namespace:
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="src", required=True)
    ap.add_argument("--base", required=True)
    ap.add_argument("--donor", required=True)
    ap.add_argument("--out-name", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--bones", default=LEFT_ARM)
    ap.add_argument("--base-t", type=float, default=0.0)
    ap.add_argument("--donor-t", type=float, default=0.0)
    ap.add_argument("--hold-start", action="store_true")
    ap.add_argument("--hold-end", action="store_true")
    ap.add_argument("--keep")
    return ap.parse_args(sys.argv[sys.argv.index("--") + 1:])


def main() -> None:
    a = parse()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scn = bpy.context.scene
    scn.render.fps = 30
    bpy.ops.import_scene.gltf(filepath=a.src)
    rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    tracks = {t.name: t for t in rig.animation_data.nla_tracks}
    acts = {t.name: t.strips[0].action for t in tracks.values()}
    donor = acts[a.donor]
    seq = []   # 底子动作的逐帧来源 (动作, 帧)
    for i, n in enumerate(a.base.split("+")):
        act = acts[n]
        f0, f1 = map(int, act.frame_range)
        seq += [(act, f) for f in range(f0 + (1 if i else 0), f1 + 1)]
    for t in tracks.values():
        t.mute = True
    pat = re.compile(a.bones)
    swap = [pb for pb in rig.pose.bones if pat.fullmatch(pb.name)]
    if not swap:
        raise SystemExit(f"--bones {a.bones} 没有匹配的骨骼")
    b0, b1 = 1, len(seq)
    d0, d1 = map(int, donor.frame_range)
    shift = round((a.donor_t - a.base_t) * scn.render.fps)   # 底子第 f 帧 ↔ 取骨骼第 f + shift 帧
    end = max(b1, d1 - shift) if a.hold_end else b1
    start = min(b0, d0 - shift) if a.hold_start else b0
    # 先逐帧记下取骨骼动作里这些骨骼的转动
    rig.animation_data.action = donor
    rig.animation_data.action_slot = donor.slots[0]
    got = {}
    for f in range(start, end + 1):
        scn.frame_set(min(max(f + shift, d0), d1))
        got[f] = {pb.name: pb.rotation_quaternion.copy() for pb in swap}
    # 新动作：底子动作逐帧采样全部骨骼，再覆盖这些骨骼的转动
    out = bpy.data.actions.new(a.out_name)
    out.use_fake_user = True
    poses = {}
    for f in range(start, end + 1):
        act, af = seq[min(max(f, b0), b1) - 1]
        rig.animation_data.action = act
        rig.animation_data.action_slot = act.slots[0]
        scn.frame_set(af)
        poses[f] = {pb.name: (pb.location.copy(), pb.rotation_quaternion.copy(), pb.scale.copy()) for pb in rig.pose.bones}
    rig.animation_data.action = out
    for f in range(start, end + 1):
        k = f - start + b0   # 新动作的帧号
        for pb in rig.pose.bones:
            loc, rot, sc = poses[f][pb.name]
            pb.location, pb.rotation_quaternion, pb.scale = loc, got[f].get(pb.name, rot), sc
            pb.keyframe_insert("location", frame=k)
            pb.keyframe_insert("rotation_quaternion", frame=k)
            pb.keyframe_insert("scale", frame=k)
    rig.animation_data.action = None
    tr = rig.animation_data.nla_tracks.new()
    tr.name = a.out_name
    tr.strips.new(a.out_name, b0, out)
    for t in tracks.values():
        t.mute = False
    if a.keep is not None:
        keep = set(filter(None, a.keep.split(","))) | {a.out_name}
        for t in list(rig.animation_data.nla_tracks):
            if t.name not in keep:
                rig.animation_data.nla_tracks.remove(t)
    print("SPLICE", a.out_name, "帧", end - start + 1, "换骨骼", len(swap), "对齐偏移", shift, "帧", "开头延长", b0 - start, "帧", "底子在新动作里从第", b0 - start, "帧开始")
    bpy.ops.export_scene.gltf(filepath=a.out, export_format="GLB", export_animations=True,
                              export_animation_mode="NLA_TRACKS", export_force_sampling=True,
                              export_frame_step=1, export_materials="NONE", export_image_format="NONE")
    print("OUT", a.out)


main()
