"""基础身体精修。在 Blender 中无界面运行：

    blender -b --factory-startup \\
        -P stage3-refine/blender/refine_body.py -- --in <绑骨骼后的 GLB> --out <输出 GLB> [--target-tris 36000] [--report <json>]

步骤（每步打印报告，可单独调整参数后重跑）：
  1. 导入 Tripo 绑骨骼后的 GLB（Mixamo 命名骨骼 + 蒙皮）；
  2. 正面统一朝 +z；
  3. 焊接贴图接缝处的重合顶点；减面（Blender Decimate，默认不减，交给 process.ts --simplify）；
  4. 权重整理：平滑、每顶点最多 4 个影响、归一化（glTF / Three.js 的蒙皮上限为 4）；
  5. 添加挂点骨骼（不参与蒙皮）：右手武器、左手副手、头部、左右肩、后背（只用于 Mixamo 命名的人形骨骼）；
  6. 导出 GLB（含骨骼与蒙皮；输入为 Tripo 预设动作产物时一并导出动作）。
只使用 Blender 自带的 Python 与 glTF 插件。
"""

from __future__ import annotations

import argparse
import json
import math
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

MIXAMO = "mixamorig:"
# 挂点：名称 → (父骨骼, 定位方式)。定位方式见 socket_position()
SOCKETS = {
    "socket_hand_R": ("RightHand", "fist"),
    "socket_hand_L": ("LeftHand", "fist"),
    "socket_head": ("Head", "head_base"),
    "socket_shoulder_R": ("RightArm", "shoulder_top"),
    "socket_shoulder_L": ("LeftArm", "shoulder_top"),
    "socket_back": ("Spine2", "back"),
}


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--in", dest="src", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--target-tris", type=int, default=0, help="Blender 减面目标；0 为不减面（交给 process.ts --simplify）")
    p.add_argument("--smooth-repeat", type=int, default=2)
    p.add_argument("--fill-hair-underside", metavar="饱和度上限,明度下限", help="整块长发的角色：发块底面改为头发颜色（见 fill_hair_underside），参数为识别头发的颜色，白发用 0.08,0.55")
    p.add_argument("--weld", type=float, default=1e-7, help="焊接重合顶点的距离（身高的比例）；0 为不焊接。只焊完全重合的接缝顶点：0.05% 身高会把贴着后背、手臂的长发焊到衣服上，动作中撕开")
    p.add_argument("--actions", help="只保留这些动作（逗号分隔，如 idle）；不指定时保留输入中的全部动作")
    p.add_argument("--extra-anim", action="append", default=[], help="同一绑骨骼任务的其他预设动作产物，只取其中的动作（可重复）")
    p.add_argument("--report")
    return p.parse_args(argv)


def log(step: str, **info) -> None:
    print(f"[refine] {step}: " + ", ".join(f"{k}={v}" for k, v in info.items()), flush=True)


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_glb(path: str) -> tuple[bpy.types.Object, bpy.types.Object]:
    bpy.ops.import_scene.gltf(filepath=path)
    arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
    # 蒙皮网格带 Armature 修改器；其余网格（如导入器生成的骨骼显示用 Icosphere）删除
    skinned = [o for o in bpy.context.scene.objects if o.type == "MESH" and any(m.type == "ARMATURE" for m in o.modifiers)]
    if len(skinned) != 1:
        raise RuntimeError(f"期望 1 个蒙皮网格，实际 {len(skinned)}")
    for o in [o for o in bpy.context.scene.objects if o.type == "MESH" and o not in skinned]:
        bpy.data.objects.remove(o, do_unlink=True)
    return arm, skinned[0]


def import_actions(path: str) -> list[str]:
    """导入另一份预设动作产物，只保留其中的动作（骨骼命名相同即可用于主骨架），其余对象删除。"""
    before_objs, before_actions = set(bpy.context.scene.objects), set(bpy.data.actions)
    bpy.ops.import_scene.gltf(filepath=path)
    for o in [o for o in bpy.context.scene.objects if o not in before_objs]:
        bpy.data.objects.remove(o, do_unlink=True)
    added = [a for a in bpy.data.actions if a not in before_actions]
    for a in added:
        a.use_fake_user = True  # 导入的骨架已删除，保住动作不被清理
    return [a.name for a in added]


def triangles(mesh_obj: bpy.types.Object) -> int:
    return sum(len(p.vertices) - 2 for p in mesh_obj.data.polygons)


def select_only(*objs: bpy.types.Object) -> None:
    bpy.ops.object.mode_set(mode="OBJECT") if bpy.context.object and bpy.context.object.mode != "OBJECT" else None
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def front_of(arm: bpy.types.Object) -> str:
    """按左手相对髋部的方向判断正面：Tripo 接口产物朝 glTF +x（左手在 Blender +y），
    画布产物已朝 +z（左手在 Blender +x）。没有 Mixamo 左手（四足、飞行等）时按接口产物处理。"""
    bones = arm.data.bones
    if MIXAMO + "LeftHand" not in bones or MIXAMO + "Hips" not in bones:
        return "+x"
    d = arm.matrix_world @ bones[MIXAMO + "LeftHand"].head_local - arm.matrix_world @ bones[MIXAMO + "Hips"].head_local
    if abs(d.y) > abs(d.x) and d.y > 0:
        return "+x"
    if abs(d.x) > abs(d.y) and d.x > 0:
        return "+z"
    raise RuntimeError(f"认不出正面朝向：左手相对髋部 ({d.x:.3f}, {d.y:.3f})")


def face_front(arm: bpy.types.Object, mesh: bpy.types.Object, turn: bool = True) -> None:
    """glTF 正面 +x → +z，即 Blender 中 +x → -y：绕 Blender z 轴旋转 -90°，并应用到骨架与网格。
    turn=False（已朝 +z）只应用：骨架、网格自带的旋转缩放也要落到数据里，导出的 Armature 节点才不带旋转
    （动作库的 Root 轨道按不带旋转的 Armature 记，带着旋转播动作会整个人转向）。"""
    # 网格的父级可能是骨架；旋转最顶层对象后对整棵树应用变换
    top = arm if mesh.parent == arm or mesh.parent is None else mesh.parent
    if turn:
        top.rotation_mode = "XYZ"
        top.rotation_euler.rotate_axis("Z", math.radians(-90))
    select_only(*(o for o in bpy.context.scene.objects if o.type in {"ARMATURE", "MESH", "EMPTY"}))
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)


def weld(mesh: bpy.types.Object, ratio: float) -> tuple[int, int]:
    """焊接重合顶点（距离阈值为身高的比例）。Tripo 网格在贴图接缝处每个顶点有两份、互不相连
    （F2 冷面精灵：6.5 万条开口边，焊接 1e-7 身高——即完全重合的点——后剩 68 条）。阈值不能大：0.05% 身高时
    长发与贴着的后背、手臂顶点也被焊在一起，头发随头、衣服随脊椎，动作中互相拉扯撕开。不焊接时接缝两侧的蒙皮权重各自平滑、
    减面各自收缩，播放动作时缝被拉开，透出背景（头发、脸上的"裂纹"）。UV 按面角存储，焊接不影响贴图接缝。"""
    before = len(mesh.data.vertices)
    bm = bmesh.new()
    bm.from_mesh(mesh.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=ratio * mesh.dimensions.z)
    bm.to_mesh(mesh.data)
    bm.free()
    return before, len(mesh.data.vertices)


def decimate(mesh: bpy.types.Object, target: int) -> tuple[int, int]:
    """Blender Decimate（collapse）。不识别贴图接缝：接缝处顶点的 UV 会插值到相邻贴图块，脸上、头发上出现细裂纹。
    角色与怪物改为 target 0（不在此减面），由 process.ts --simplify 用 meshoptimizer 减面（保留接缝）。"""
    before = triangles(mesh)
    if target <= 0 or before <= target:
        return before, before
    select_only(mesh)
    mod = mesh.modifiers.new("decimate", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = target / before
    mod.use_collapse_triangulate = True
    # 修改器堆栈中 Decimate 必须在 Armature 之前
    while mesh.modifiers.find("decimate") > 0:
        bpy.ops.object.modifier_move_up(modifier="decimate")
    bpy.ops.object.modifier_apply(modifier="decimate")
    return before, triangles(mesh)


def fill_hair_underside(mesh: bpy.types.Object, hair_color: tuple[float, float]) -> dict:
    """整块长发的底面（Tripo 把发块下端封成一块平面，四视角图看不到，贴图被猜成短裤的深棕色，
    仰视时头发里出现一团深色）：发块下端附近、朝下、在身体后方、颜色不是头发的面，UV 改指到
    同一个偏暗的头发颜色像素上（头发像素中明度第 15 百分位），仰视时看起来是头发内侧的阴影。
    （试过每个点取最近发梢的 UV：相邻点落在不同贴图块上，三角形被拉伸、带进块边缘，出现杂乱条纹，不用。）
    hair_color：识别头发的（饱和度上限, 明度下限）。"""
    import numpy as np
    me = mesh.data
    mat = mesh.material_slots[0].material
    image = next(n.image for n in mat.node_tree.nodes if n.type == "TEX_IMAGE" and n.image and n.outputs[0].links
                 and any(l.to_socket.name == "Base Color" for l in n.outputs[0].links))
    w, h = image.size
    px = np.empty(w * h * 4, dtype=np.float32)
    image.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)[:, :, :3]
    uv = np.empty(len(me.loops) * 2, dtype=np.float32)
    me.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    x = np.clip((uv[:, 0] % 1) * (w - 1), 0, w - 1).astype(np.int32)
    y = np.clip((uv[:, 1] % 1) * (h - 1), 0, h - 1).astype(np.int32)
    col = px[y, x]
    vmax, vmin = col.max(axis=1), col.min(axis=1)
    hair_loop = ((vmax - vmin) / (vmax + 1e-6) < hair_color[0]) & (vmax > hair_color[1])
    height = mesh.dimensions.z
    mw = mesh.matrix_world
    # 发块下端：身体后方（+Y 为后）头发顶点的最低高度
    centre_y = sum((mw @ v.co).y for v in me.vertices) / len(me.vertices)
    hair_z = [(mw @ me.vertices[me.loops[i].vertex_index].co).z for i in np.nonzero(hair_loop)[0][::7]
              if (mw @ me.vertices[me.loops[i].vertex_index].co).y > centre_y + 0.03 * height]
    if not hair_z:
        return {"faces": 0}
    bottom = min(hair_z)
    # 偏暗的头发颜色：头发像素中明度第 15 百分位的那个 UV
    hair_idx = np.nonzero(hair_loop)[0]
    target = uv[hair_idx[np.argsort(vmax[hair_idx])[len(hair_idx) * 15 // 100]]].copy()
    rot = mw.to_3x3()
    faces = 0
    for poly in me.polygons:
        c = mw @ poly.center
        n = (rot @ poly.normal).normalized()
        # 发块底面近乎水平（法线几乎正朝下），且紧贴发块下端；臀部、拳头的下表面是曲面，不会选中
        if n.z > -0.85 or c.y < centre_y + 0.03 * height or not (bottom - 0.01 * height <= c.z <= bottom + 0.06 * height):
            continue
        loops = list(poly.loop_indices)
        if hair_loop[loops].mean() > 0.5:
            continue
        uv[loops] = target
        faces += 1
    me.uv_layers.active.data.foreach_set("uv", uv.ravel())
    return {"faces": faces, "hair_bottom": round(bottom / height, 3)}


def tidy_weights(mesh: bpy.types.Object, repeat: int) -> dict:
    select_only(mesh)
    bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
    bpy.ops.object.vertex_group_smooth(group_select_mode="ALL", factor=0.5, repeat=repeat, expand=0.0)
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    influences = [sum(1 for g in v.groups if g.weight > 1e-4) for v in mesh.data.vertices]
    unweighted = sum(1 for n in influences if n == 0)
    return {"max_influences": max(influences), "unweighted_vertices": unweighted}


def weighted_centroid(mesh: bpy.types.Object, group: str, threshold: float = 0.5) -> Vector | None:
    vg = mesh.vertex_groups.get(group)
    if vg is None:
        return None
    acc, n = Vector((0, 0, 0)), 0
    for v in mesh.data.vertices:
        for g in v.groups:
            if g.group == vg.index and g.weight >= threshold:
                acc += mesh.matrix_world @ v.co
                n += 1
    return acc / n if n else None


def socket_position(arm: bpy.types.Object, mesh: bpy.types.Object, parent: str, how: str) -> tuple[Vector, Vector]:
    """返回挂点骨骼的 head 与 tail（世界坐标）。

    挂点约定（静止 A 字姿势下）：骨骼方向（本地 +Y）竖直向上，本地 +Z 指向角色正前方（Blender -Y）。
    这样任何"原点在握持点、竖直朝上"的装备挂上去都不需要额外旋转，随后跟随父骨骼运动。

    手部例外：角色双手为空心拳，握孔从拇指一侧（朝前）贯穿到小指一侧，与前臂垂直。
    挂点在拳心，本地 +Y 沿握孔方向（正前方去掉沿前臂的分量），本地 +Z 垂直于前臂与握孔所在平面
    （大致指向角色右侧），本地 +X 即前臂方向（指向手指）。装备的握柄沿 +Y 穿过拳头；绕 +Z 转动 tilt 度后，
    握柄与前臂的夹角为 90° + tilt（items.json 的 equip.tilt）。
    """
    bone = arm.data.bones[MIXAMO + parent]
    head = arm.matrix_world @ bone.head_local
    tail = arm.matrix_world @ bone.tail_local
    up = Vector((0, 0, max((tail - head).length * 0.5, 0.02)))
    length = up.length
    if how == "fist":
        centre = weighted_centroid(mesh, MIXAMO + parent) or tail
        forearm = arm.matrix_world @ arm.data.bones[MIXAMO + parent.replace("Hand", "ForeArm")].head_local
        along = (centre - forearm).normalized()
        front = Vector((0, -1, 0))
        grip = (front - along * front.dot(along)).normalized()
        return centre, centre + grip * length
    if how == "head_base":
        return head, head + Vector((0, 0, length))
    if how == "shoulder_top":
        return head + Vector((0, 0, length * 0.3)), head + Vector((0, 0, length * 1.3))
    if how == "back":
        centre = weighted_centroid(mesh, MIXAMO + parent, 0.3) or head
        return centre + Vector((0, length * 0.8, 0)), centre + Vector((0, length * 0.8, length))
    raise ValueError(how)


def add_sockets(arm: bpy.types.Object, mesh: bpy.types.Object) -> dict:
    positions = {name: socket_position(arm, mesh, parent, how) for name, (parent, how) in SOCKETS.items()}
    select_only(arm)
    bpy.ops.object.mode_set(mode="EDIT")
    inv = arm.matrix_world.inverted()
    edit = arm.data.edit_bones
    for name, (parent, _) in SOCKETS.items():
        head, tail = positions[name]
        eb = edit.get(name) or edit.new(name)
        eb.head, eb.tail = inv @ head, inv @ tail
        eb.parent = edit[MIXAMO + parent]
        eb.use_deform = False
        if SOCKETS[name][1] == "fist":  # 本地 +Z = 前臂方向 × 握孔方向（大致指向角色右侧），本地 +X 即前臂方向
            forearm = (head - arm.matrix_world @ arm.data.bones[MIXAMO + parent.replace("Hand", "ForeArm")].head_local).normalized()
            eb.align_roll(forearm.cross((tail - head).normalized()))
        else:
            eb.align_roll(Vector((0, -1, 0)))  # 本地 +Z 指向角色正前方
    bpy.ops.object.mode_set(mode="OBJECT")
    return {name: [round(c, 4) for c in positions[name][0]] for name in SOCKETS}


def export_glb(path: str) -> list[str]:
    """导出 GLB；输入带动作（Tripo 预设动作产物）时一并导出，每个动作一个 glTF animation。"""
    select_only(*(o for o in bpy.context.scene.objects if o.type in {"ARMATURE", "MESH"}))
    actions = [a.name for a in bpy.data.actions]
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_skins=True,
        export_def_bones=False,
        export_animations=bool(actions),
        export_animation_mode="ACTIONS",
        export_apply=False,
    )
    return actions


def main() -> None:
    args = parse_args()
    report: dict = {"input": args.src, "output": args.out}
    reset_scene()
    arm, mesh = import_glb(args.src)
    report["bones"] = len(arm.data.bones)
    log("import", bones=report["bones"], tris=triangles(mesh), vertex_groups=len(mesh.vertex_groups))
    for extra in args.extra_anim:
        log("extra_anim", path=extra, actions=",".join(import_actions(extra)))
    report["front"] = front_of(arm)
    face_front(arm, mesh, turn=report["front"] == "+x")
    log("face_front", note="+x → +z" if report["front"] == "+x" else "已朝 +z，不转，只应用自带的旋转缩放")
    if args.weld > 0:
        report["weld"] = dict(zip(("before", "after"), weld(mesh, args.weld)))
        log("weld", **report["weld"])
    before, after = decimate(mesh, args.target_tris)
    report["triangles"] = {"before": before, "after": after}
    log("decimate", before=before, after=after)
    if args.fill_hair_underside:
        report["hair_underside"] = fill_hair_underside(mesh, tuple(float(x) for x in args.fill_hair_underside.split(",")))
        log("hair_underside", **report["hair_underside"])
    report["weights"] = tidy_weights(mesh, args.smooth_repeat)
    log("weights", **report["weights"])
    # 挂点只用于 Mixamo 命名的人形骨骼（角色、人形怪物）；其他体型（Tripo 命名，四足、飞行等）不加
    if MIXAMO + "Hips" in arm.data.bones:
        report["sockets"] = add_sockets(arm, mesh)
    else:
        report["sockets"] = {}
    log("sockets", count=len(report["sockets"]))
    if args.actions:
        keep = {a.strip() for a in args.actions.split(",")}
        missing = keep - {a.name for a in bpy.data.actions}
        if missing:
            raise RuntimeError(f"输入中没有动作 {', '.join(sorted(missing))}")
        for action in [a for a in bpy.data.actions if a.name not in keep]:
            bpy.data.actions.remove(action)
    report["animations"] = export_glb(args.out)
    log("export", path=args.out, animations=",".join(report["animations"]) or "无")
    if args.report:
        with open(args.report, "w", encoding="utf-8") as fh:
            json.dump(report, fh, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    main()
