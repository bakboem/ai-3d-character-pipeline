"""角色模型举臂权重（试验）：护肩整块跟肩、上衣去掉上臂影响。在 Blender 中无界面运行：

    blender -b --factory-startup \\
        -P stage3-refine/blender/arm_weights.py -- --in <torso_weights.py 之后的 GLB> --out <输出 GLB> [--cap-bone Shoulder]

为什么：Tripo 把护肩、上衣、手臂建成一整张皮，自动绑骨让护肩、上衣侧面一半跟肩一半跟上臂，
举臂时护肩被挤成一团、上衣侧面从腋下到腰带被拖成斜片（任务 20261104_canvas_arm_raise_fix；
接口路线同样如此，32 对同输入模型对比接口更重）。只改权重、按位置判断的几种试法都修不掉。

做法：Tripo 贴图按部件分 UV 岛（护肩每层板、上衣、手臂皮肤各一块），按岛分类：
  1. 护肩岛（主权重在某侧肩 + 上臂、不延伸到肘、在锁骨中点以外、中心不低于上臂中段）：
     整岛只跟一根骨骼（默认肩），刚性。两根骨骼按比例混合会在大角度下被线性蒙皮压扁，所以不混。
  2. 躯干衣物岛（主权重在脊柱，带有上臂/前臂权重）：上臂、前臂权重按高度移给 Spine1/Spine2。
     与手臂岛的接缝处，过渡放在手臂一侧（--arm-rings 圈渐变，藏在腋下）。
  3. 手臂岛不动；与护肩相接的其他点按 --rings 圈渐变到护肩的权重。
  4. 贴图接缝两侧各有一份重合顶点（未焊接），两侧必须同权重，否则动作里接缝裂开；最后逐组统一。
骨骼与挂点不改。只使用 Blender 自带的 Python 与 glTF 插件。
"""

from __future__ import annotations

import argparse
import collections
import sys

import bmesh
import bpy
from mathutils import Vector, kdtree


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser()
    p.add_argument("--in", dest="src", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--cap-bone", default="Shoulder", choices=["Shoulder", "Arm"], help="护肩整块跟哪根骨骼")
    p.add_argument("--rings", type=int, default=3, help="护肩接缝外的渐变圈数")
    p.add_argument("--arm-rings", type=int, default=8, help="上衣与手臂接缝处、手臂一侧的渐变圈数")
    return p.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])


def main() -> None:
    args = parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args.src)
    arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
    mesh = next(o for o in bpy.context.scene.objects if o.type == "MESH" and o.vertex_groups)
    W, M = arm.matrix_world, mesh.matrix_world
    H = lambda n: W @ arm.data.bones["mixamorig:" + n].head_local  # noqa: E731
    vg = {g.name.replace("mixamorig:", ""): g.index for g in mesh.vertex_groups}
    gname = {i: n for n, i in vg.items()}

    bm = bmesh.new(); bm.from_mesh(mesh.data)
    bm.faces.ensure_lookup_table(); bm.verts.ensure_lookup_table()
    uv = bm.loops.layers.uv.active
    dl = bm.verts.layers.deform.active
    NV = len(bm.verts)

    # UV 岛：相邻两面在共享边两端的 UV 相同即同岛
    def same_uv(f1, f2, e) -> bool:
        for v in e.verts:
            a = next(lp for lp in f1.loops if lp.vert is v)[uv].uv
            b = next(lp for lp in f2.loops if lp.vert is v)[uv].uv
            if (a - b).length > 1e-5:
                return False
        return True
    isl = [-1] * len(bm.faces); n = 0
    for f0 in bm.faces:
        if isl[f0.index] >= 0:
            continue
        st = [f0]; isl[f0.index] = n
        while st:
            f1 = st.pop()
            for e in f1.edges:
                for f2 in e.link_faces:
                    if f2 is not f1 and isl[f2.index] < 0 and same_uv(f1, f2, e):
                        isl[f2.index] = n; st.append(f2)
        n += 1
    info: dict[int, dict] = {}
    for f in bm.faces:
        d = info.setdefault(isl[f.index], {"faces": [], "verts": set(), "w": collections.Counter()})
        d["faces"].append(f.index); d["verts"].update(v.index for v in f.verts)
    for d in info.values():
        d["pts"] = [M @ bm.verts[i].co for i in d["verts"]]
        d["c"] = sum(d["pts"], Vector()) / len(d["pts"])
        for i in d["verts"]:
            for g, w in bm.verts[i][dl].items():
                d["w"][gname.get(g, "?")] += w
        tot = sum(d["w"].values()) or 1
        d["frac"] = {g: w / tot for g, w in d["w"].items()}

    # 分类
    cx = H("Spine2").x
    kind: dict[int, tuple[str, str | None]] = {}
    for k, d in info.items():
        fr = d["frac"]
        for side, sgn in (("Right", -1), ("Left", 1)):
            A, E, S = H(side + "Arm"), H(side + "ForeArm"), H(side + "Shoulder")
            L = (E - A).length; u = (E - A) / L
            if fr.get(side + "Shoulder", 0) + fr.get(side + "Arm", 0) < 0.5:
                continue
            tmax = max((p - A).dot(u) / L for p in d["pts"])
            lower = fr.get(side + "ForeArm", 0) + fr.get(side + "Hand", 0)
            lat = (d["c"].x - cx) * sgn
            cap = (tmax < 0.8 and lower < 0.1 and lat > ((S.x + A.x) / 2 - cx) * sgn
                   and d["c"].z > A.z - L * 0.5 and fr.get(side + "Shoulder", 0) > 0.05)
            kind[k] = ("cap" if cap else "arm", side)
    for k, d in info.items():
        if k in kind:
            continue
        fr = d["frac"]
        spine = sum(fr.get(g, 0) for g in ("Hips", "Spine", "Spine1", "Spine2", "Neck"))
        armw = sum(fr.get(s + g, 0) for s in ("Right", "Left") for g in ("Arm", "ForeArm"))
        if spine > 0.5 and armw > 0.005:
            kind[k] = ("torso", None)
    vkind = ["x"] * NV
    for k, (t, _) in kind.items():
        for i in info[k]["verts"]:
            vkind[i] = t

    # 重合顶点（贴图接缝两侧）当作相连
    kd = kdtree.KDTree(NV)
    for v in bm.verts:
        kd.insert(v.co, v.index)
    kd.balance()
    coinc = [[i for _, i, _ in kd.find_range(v.co, 1e-5) if i != v.index] for v in bm.verts]
    edge_nb = [[e.other_vert(v).index for e in v.link_edges] for v in bm.verts]

    def bfs(seeds, allowed, N):
        d: dict[int, int] = {}
        def add(i, k, lst):
            st = [i]
            while st:
                a = st.pop()
                if a in d or a not in allowed:
                    continue
                d[a] = k; lst.append(a); st += coinc[a]
        front: list[int] = []
        for i in seeds:
            add(i, 0, front)
        k = 0
        while front and k < N:
            k += 1; nxt: list[int] = []
            for i in front:
                for j in edge_nb[i]:
                    add(j, k, nxt)
            front = nxt
        return d

    W0 = [dict(v[dl].items()) for v in bm.verts]
    Wn = [dict(w) for w in W0]

    # 1. 护肩
    cap_all = {i for k, (t, _) in kind.items() if t == "cap" for i in info[k]["verts"]}
    caps = 0
    for k, (t, side) in kind.items():
        if t != "cap":
            continue
        caps += 1
        vs = info[k]["verts"]
        cw = {vg[side + args.cap_bone]: 1.0}
        for i in vs:
            Wn[i] = dict(cw)
        seeds = {j for i in vs for j in coinc[i] if j not in cap_all}
        for i, r in bfs(seeds, set(range(NV)) - cap_all, args.rings).items():
            a = 1 - r / (args.rings + 1)
            Wn[i] = {g: Wn[i].get(g, 0) * (1 - a) + cw.get(g, 0) * a for g in set(Wn[i]) | set(cw)}

    # 2. 躯干衣物
    z1, z2 = H("Spine1").z, H("Spine2").z
    armg = [vg[s + g] for s in ("Right", "Left") for g in ("Arm", "ForeArm")]

    def strip(w: dict, i: int) -> dict:
        w = dict(w)
        take = sum(w.get(g, 0) for g in armg)
        if take < 1e-5:
            return w
        for g in armg:
            w.pop(g, None)
        f = max(0.0, min(1.0, ((M @ bm.verts[i].co).z - z1) / (z2 - z1)))
        w[vg["Spine2"]] = w.get(vg["Spine2"], 0) + take * f
        w[vg["Spine1"]] = w.get(vg["Spine1"], 0) + take * (1 - f)
        return w
    torso_v = [i for i in range(NV) if vkind[i] == "torso"]
    for i in torso_v:
        Wn[i] = strip(Wn[i], i)
    arm_v = {i for i in range(NV) if vkind[i] == "arm"}
    seeds = {i for i in arm_v if any(vkind[j] == "torso" for j in coinc[i])}
    for i, r in bfs(seeds, arm_v, args.arm_rings).items():
        a = 1 - r / (args.arm_rings + 1)
        st = strip(Wn[i], i)
        Wn[i] = {g: st.get(g, 0) * a + Wn[i].get(g, 0) * (1 - a) for g in set(st) | set(Wn[i])}

    # 3. 接缝收口：每组重合点同权重（护肩 > 躯干 > 其他）
    done: set[int] = set(); unified = 0
    for i in range(NV):
        if i in done or not coinc[i]:
            continue
        grp = [i] + coinc[i]; done.update(grp)
        src = max(grp, key=lambda j: (vkind[j] == "cap", vkind[j] == "torso"))
        for j in grp:
            if Wn[j] != Wn[src]:
                Wn[j] = dict(Wn[src]); unified += 1

    # 写回：每顶点最多 4 个、归一化
    for i, v in enumerate(bm.verts):
        dv = v[dl]
        for g in list(dv.keys()):
            del dv[g]
        top = sorted(Wn[i].items(), key=lambda x: -x[1])[:4]
        tot = sum(w for _, w in top) or 1
        for g, w in top:
            if w > 0:
                dv[g] = w / tot
    bm.to_mesh(mesh.data); mesh.data.update()
    print(f"ARM_WEIGHTS 护肩岛 {caps}（跟 {args.cap_bone}）、躯干衣物 {len(torso_v)} 点、腋下渐变种子 {len(seeds)}、接缝统一 {unified}")
    for o in [o for o in bpy.context.scene.objects if o not in (arm, mesh)]:
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.export_scene.gltf(filepath=args.out, export_format="GLB", export_yup=True, export_skins=True,
                              export_def_bones=False, export_animations=False, export_apply=False)


main()
