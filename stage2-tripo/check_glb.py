#!/usr/bin/env python3
"""Validate a Tripo GLB delivery before entering Stage 3 Blender refinement.

Checks:
  - 22 core Mixamo humanoid bones present (`mixamorig:*` prefix)
  - Triangle count within budget (default: 22,000 for Nexus v2 smart_mesh)
  - Base color texture present
  - Zero embedded animations (character meshes must be static bind-pose)

Usage:
    python3 stage2-tripo/check_glb.py [--max-tris 22000] [--allow-unrigged] <model.glb> [...]
"""
from __future__ import annotations

import argparse
import hashlib
import json
import struct
import sys

MAIN_BONES = ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head"]
for _side in ("Left", "Right"):
    MAIN_BONES += [_side + b for b in ("Shoulder", "Arm", "ForeArm", "Hand", "UpLeg", "Leg", "Foot", "ToeBase")]

# Stage 3 injects weapon sockets / Root / Armature into the skin joint list.
# Those extras must not fail the mixamorig: prefix check (official sample_ranger.glb).
_EXTRA_JOINT_NAMES = {"Root", "Armature"}


def is_allowed_extra_joint(name: str) -> bool:
    n = name or ""
    return n in _EXTRA_JOINT_NAMES or n.startswith("socket_") or n.startswith("tripo_node")


def is_mixamo_joint(name: str) -> bool:
    return (name or "").startswith("mixamorig")


def load_glb(path: str) -> tuple[dict, str]:
    with open(path, "rb") as f:
        data = f.read()
    magic, _ver, _length = struct.unpack_from("<III", data, 0)
    if magic != 0x46546C67:
        raise ValueError(f"Not a valid GLB file: {path}")
    clen, _ctype = struct.unpack_from("<II", data, 12)
    gltf = json.loads(data[20 : 20 + clen])
    return gltf, hashlib.sha256(data).hexdigest()


def check_glb(path: str, max_tris: int = 22000, allow_unrigged: bool = False) -> dict:
    g, sha = load_glb(path)
    names = [n.get("name", "") for n in g.get("nodes", [])]
    bones = set()
    for sk in g.get("skins", []):
        for j in sk["joints"]:
            bones.add(names[j])
    short = {b.split(":")[-1] for b in bones}
    missing = [b for b in MAIN_BONES if b not in short]
    mixamo_joints = [b for b in bones if not is_allowed_extra_joint(b)]
    extra_joints = sorted(b for b in bones if is_allowed_extra_joint(b))
    prefixed = all(is_mixamo_joint(b) for b in mixamo_joints) if mixamo_joints else False
    tris = 0
    for m in g.get("meshes", []):
        for p in m["primitives"]:
            mode = p.get("mode", 4)
            n = g["accessors"][p["indices"]]["count"] if "indices" in p else g["accessors"][p["attributes"]["POSITION"]]["count"]
            if mode == 4:
                tris += n // 3
    basecolor = any("baseColorTexture" in m.get("pbrMetallicRoughness", {}) for m in g.get("materials", []))
    normal = any("normalTexture" in m for m in g.get("materials", []))
    anims = len(g.get("animations", []))

    rig_ok = True if allow_unrigged else ((not missing) and prefixed)
    passed = rig_ok and tris <= max_tris and basecolor and anims == 0
    return {
        "file": path,
        "sha256": sha,
        "meshes": len(g.get("meshes", [])),
        "bones": len(bones),
        "mixamo_joints": len(mixamo_joints),
        "extra_joints": extra_joints,
        "mixamorig_prefix": prefixed,
        "main_bones_missing": missing,
        "triangles": tris,
        "max_triangles": max_tris,
        "baseColorTexture": basecolor,
        "normalTexture": normal,
        "animations": anims,
        "images": len(g.get("images", [])),
        "pass": passed,
    }


def main() -> None:
    ap = argparse.ArgumentParser(description="Validate raw Tripo GLB output")
    ap.add_argument("--max-tris", type=int, default=22000, help="Maximum allowed triangle count (default: 22000)")
    ap.add_argument("--allow-unrigged", action="store_true", help="Skip Mixamo bone check (for props)")
    ap.add_argument("files", nargs="+", help="GLB files to inspect")
    args = ap.parse_args()

    any_fail = False
    for p in args.files:
        res = check_glb(p, max_tris=args.max_tris, allow_unrigged=args.allow_unrigged)
        print(json.dumps(res, ensure_ascii=False, indent=2))
        if not res["pass"]:
            any_fail = True
    if any_fail:
        sys.exit(1)


if __name__ == "__main__":
    main()
