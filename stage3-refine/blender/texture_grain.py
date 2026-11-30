"""给贴图里缺质感的深色布面补毛毡细纹。在 Blender 中无界面运行：

    blender -b --factory-startup \\
        -P stage3-refine/blender/texture_grain.py -- --in <画布绑骨 GLB> --out <输出 GLB> \\
        [--above 0.06] [--above-back 0.025] [--radius 0.16] [--dark-max 0.5] [--sat-max 0.6] [--preview]

为什么：Tripo 画布的贴图生成把原图里的磨毛厚毡画成了平滑一片。重跑贴图节点不一定改得过来，补细纹不花积分。

做法：
  1. 区域：Head 节点以上 --above（脸前半边；后半边 --above-back）、离头轴 --radius 以内的面，按 UV 栅格化成遮罩，
     再与「低饱和深色」像素（线性亮度最大分量 < --dark-max、饱和度 < --sat-max）取交集——只动炭黑布面，
     橙色衬边、黄铜饰件、皮肤不动；
  2. 底色：亮度乘 1 + 0.10 × 细纹 + 0.07 × 斑驳（细纹 4 px 级，按游戏 2048 压缩后仍看得见）；
  3. 法线：同一细纹的梯度扰动；
  4. --preview 把遮罩涂成纯红，用来先核对区域。
参数按模型写进画布目录 record.json 的 texture_grain（canvas_models.py 读它；没有就不做这一步）。
Head 节点用画布原始绑骨的位置（本步在 face_rig.py 挪节点之前）。只使用 Blender 自带的 Python、numpy 与 glTF 插件。
"""

from __future__ import annotations

import argparse
import math
import sys

import bpy
import numpy as np
from numpy.lib.stride_tricks import sliding_window_view


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser()
    p.add_argument("--in", dest="src", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--above", type=float, default=0.06)
    p.add_argument("--above-back", type=float, default=0.025)
    p.add_argument("--radius", type=float, default=0.16)
    p.add_argument("--dark-max", type=float, default=0.5)
    p.add_argument("--sat-max", type=float, default=0.6)
    p.add_argument("--preview", action="store_true")
    return p.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])


def image_of(sock):
    n = sock.links[0].from_node
    while n.type != "TEX_IMAGE":
        n = next(i for i in n.inputs if i.links).links[0].from_node
    return n.image


def blur(z: np.ndarray, r: float) -> np.ndarray:
    k = np.exp(-0.5 * (np.arange(-3 * r, 3 * r + 1) / r) ** 2)
    k /= k.sum()
    z = np.apply_along_axis(lambda v: np.convolve(v, k, "same"), 0, z)
    return np.apply_along_axis(lambda v: np.convolve(v, k, "same"), 1, z)


def main() -> None:
    a = parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=a.src)
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    H = arm.matrix_world @ next(b for b in arm.data.bones if b.name.endswith("Head")).head_local
    o = max((o for o in bpy.data.objects if o.type == "MESH"), key=lambda o: len(o.data.vertices))
    me = o.data
    bsdf = next(n for n in me.materials[0].node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bc, nm = image_of(bsdf.inputs["Base Color"]), image_of(bsdf.inputs["Normal"])
    W, Hh = bc.size
    px = np.array(bc.pixels[:], dtype=np.float32).reshape(Hh, W, 4)
    uv = me.uv_layers.active.data
    mask = np.zeros((Hh, W), bool)
    faces = 0
    for p in me.polygons:
        c = o.matrix_world @ p.center
        if c.z < H.z + (a.above if c.y < H.y - 0.03 else a.above_back) or math.hypot(c.x - H.x, c.y - H.y) > a.radius:
            continue
        faces += 1
        us = np.array([uv[li].uv for li in p.loop_indices])
        for k in range(1, len(us) - 1):
            t = np.array([us[0], us[k], us[k + 1]]) * [W, Hh]
            x0, y0 = np.maximum(np.floor(t.min(0)).astype(int), 0)
            x1, y1 = np.minimum(np.ceil(t.max(0)).astype(int), [W - 1, Hh - 1])
            if x1 < x0 or y1 < y0:
                continue
            X, Y = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
            (ax, ay), (bx, by), (cx, cy) = t
            d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
            if abs(d) < 1e-9:
                continue
            l1 = ((by - cy) * (X - cx) + (cx - bx) * (Y - cy)) / d
            l2 = ((cy - ay) * (X - cx) + (ax - cx) * (Y - cy)) / d
            mask[y0:y1 + 1, x0:x1 + 1] |= (l1 >= -0.02) & (l2 >= -0.02) & (1 - l1 - l2 >= -0.02)
    mask = sliding_window_view(np.pad(mask, 3), (7, 7)).max(axis=(2, 3))   # 盖住 UV 接缝
    rgb = px[..., :3]
    mx, mn = rgb.max(-1), rgb.min(-1)
    felt = mask & (mx < a.dark_max) & ((mx - mn) / (mx + 1e-6) < a.sat_max)
    print(f"TEXTURE_GRAIN 面 {faces}，区域 {int(mask.sum())} px，布面 {int(felt.sum())} px", flush=True)
    if a.preview:
        px[felt, :3] = (1, 0, 0)
    else:
        rng = np.random.default_rng(7)
        fine = blur(rng.standard_normal((Hh // 4, W // 4)).astype(np.float32), 0.7)
        fine = np.kron(fine / fine.std(), np.ones((4, 4), np.float32))
        fine = np.kron(blur(fine[::2, ::2], 0.6), np.ones((2, 2), np.float32))[:Hh, :W]
        fine /= fine.std()
        mott = blur(rng.standard_normal((Hh // 16, W // 16)).astype(np.float32), 1.5)
        mott = np.kron(mott / mott.std(), np.ones((16, 16), np.float32))[:Hh, :W]
        soft = np.kron(blur(felt.astype(np.float32)[::4, ::4], 1.0), np.ones((4, 4), np.float32))[:Hh, :W] * felt
        g = 0.10 * fine + 0.07 * mott
        px[..., :3] = rgb * (1 + g * soft)[..., None]
        nw, nh = nm.size
        npx = np.array(nm.pixels[:], dtype=np.float32).reshape(nh, nw, 4)
        f2, s2 = fine[:: Hh // nh, :: W // nw][:nh, :nw], soft[:: Hh // nh, :: W // nw][:nh, :nw]
        n = npx[..., :3] * 2 - 1
        n[..., 0] -= np.gradient(f2, axis=1) * 0.25 * s2
        n[..., 1] -= np.gradient(f2, axis=0) * 0.25 * s2
        n /= np.linalg.norm(n, axis=-1, keepdims=True)
        npx[..., :3] = (n + 1) / 2
        nm.pixels[:] = npx.ravel()
        nm.update()
    bc.pixels[:] = px.ravel()
    bc.update()
    for im in (bc, nm):
        im.pack()
    bpy.ops.export_scene.gltf(filepath=a.out, export_format="GLB", export_animations=False, export_skins=True, export_image_format="AUTO")


main()
