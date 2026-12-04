#!/usr/bin/env python3
"""Stage 3 End-to-End Orchestrator: Raw Tripo Rigged GLB -> Production Game Character GLB.

Executes the complete proven refinement chain:
  1. Delivery check (`check_glb.py`): verify 22 Mixamo bones, triangle budget, baseColorTexture, 0 anims
  2. [Optional] `texture_grain.py`: add subtle micro-grain to flat dark cloth textures
  3. `face_rig.py`: reposition Neck/Head bones to match mesh anatomy, isolate head/face weights
  4. `refine_body.py`: fix +Z orientation, weld UV seams, smooth & normalize 4-bone weights, add sockets
  5. `torso_weights.py`: strip clavicle/upper-arm weight bleed from neck & chest center
  6. [Optional] `arm_weights.py`: shoulder/pauldron arm-raise weight cleanup
  7. `face_rig.py --check`: enforce head weight purity (< 20 face vertices below 0.9 Head weight)
  8. `process.ts --mode body`: optional unlit, simplify, KTX2/WebP texture compression, quantize + meshopt
  9. `align_feet.ts`: align Foot/ToeBase bind poses to flat-ground standard
 10. [Optional, when --base is given] `align_bones.ts` + `set_hand_sockets.ts --fist-offset`:
     align outfit/variant skeleton & hand sockets to a base character GLB
 11. `add_root.ts`: inject Armature -> Root (-90° X) -> Hips layer for Mixamo animation compatibility

Usage:
    python3 stage3-refine/refine_pipeline.py \
      --in workspace/tripo/hero_01/output/hero_01_rig.glb \
      --out workspace/models/hero_01.glb \
      [--work-dir workspace/tripo/hero_01/refined] \
      [--base workspace/models/base_hero.glb] \
      [--simplify 39000] [--texture-px 2048] [--no-ktx2] [--pbr] \
      [--grain] [--arm-weights]
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent
CHECK_GLB = REPO / "stage2-tripo" / "check_glb.py"
BLENDER_DIR = HERE / "blender"
GLB_DIR = HERE / "glb"


def find_blender() -> str:
    candidates = [
        os.environ.get("BLENDER_BIN"),
        "/Applications/Blender.app/Contents/MacOS/Blender",
    ]
    win_root = Path("C:/Program Files/Blender Foundation")
    if win_root.is_dir():
        for d in sorted(win_root.glob("Blender*"), reverse=True):
            candidates.append(str(d / "blender.exe"))
    candidates.append(shutil.which("blender"))
    for c in candidates:
        if c and Path(c).exists():
            return c
    raise SystemExit("Blender not found. Set BLENDER_BIN (macOS/Linux/Windows) or install Blender in PATH.")


def run(cmd: list[str], label: str) -> None:
    print(f"\n==> [{label}] {' '.join(cmd)}", flush=True)
    res = subprocess.run(cmd)
    if res.returncode != 0:
        raise SystemExit(f"Step failed: {label} (exit {res.returncode})")


def main() -> None:
    ap = argparse.ArgumentParser(description="Run full Stage 3 Blender refinement & GLB optimization pipeline")
    ap.add_argument("--in", dest="src", required=True, help="Input rigged GLB from Stage 2 (Tripo)")
    ap.add_argument("--out", required=True, help="Output production GLB path")
    ap.add_argument("--work-dir", help="Intermediate files directory (default: <out>.work/)")
    ap.add_argument("--base", help="Optional base character GLB (enables align_bones + set_hand_sockets)")
    ap.add_argument("--max-raw-tris", type=int, default=22000, help="Raw delivery triangle check limit")
    ap.add_argument("--simplify", type=int, default=0, help="Target triangle limit in process.ts (0 = keep)")
    ap.add_argument("--texture-px", type=int, default=2048, help="Output baseColor texture size (default: 2048)")
    ap.add_argument("--pbr", action="store_true", help="Keep PBR materials (default: unlit)")
    ap.add_argument("--no-ktx2", action="store_true", help="Use WebP instead of KTX2/BasisU")
    ap.add_argument("--grain", action="store_true", help="Run optional texture_grain.py step")
    ap.add_argument("--arm-weights", action="store_true", help="Run optional arm_weights.py step")
    ap.add_argument("--skip-check", action="store_true", help="Skip raw check_glb.py gate")
    args = ap.parse_args()

    blender = find_blender()
    src = Path(args.src).resolve()
    out = Path(args.out).resolve()
    work = Path(args.work_dir).resolve() if args.work_dir else out.with_suffix(".work")
    work.mkdir(parents=True, exist_ok=True)
    out.parent.mkdir(parents=True, exist_ok=True)

    def bcmd(script: str, extra: list[str]) -> list[str]:
        return [blender, "-b", "--factory-startup", "-P", str(BLENDER_DIR / script), "--", *extra]

    if not args.skip_check:
        run([sys.executable, str(CHECK_GLB), "--max-tris", str(args.max_raw_tris), str(src)], "1/9 check_glb")

    cur = src
    if args.grain:
        grained = work / "00_grained.glb"
        run(bcmd("texture_grain.py", ["--in", str(cur), "--out", str(grained)]), "opt texture_grain")
        cur = grained

    faced = work / "01_face_rig.glb"
    run(bcmd("face_rig.py", ["--in", str(cur), "--out", str(faced), "--render", str(work / "01_face_weights.png")]), "2/9 face_rig")

    refined = work / "02_refined.glb"
    run(bcmd("refine_body.py", ["--in", str(faced), "--out", str(refined), "--report", str(work / "02_refine_report.json")]), "3/9 refine_body")

    torso = work / "03_torso_weights.glb"
    run(bcmd("torso_weights.py", ["--in", str(refined), "--out", str(torso)]), "4/9 torso_weights")
    cur = torso

    if args.arm_weights:
        armed = work / "03b_arm_weights.glb"
        run(bcmd("arm_weights.py", ["--in", str(cur), "--out", str(armed)]), "opt arm_weights")
        cur = armed

    run(bcmd("face_rig.py", ["--check", "--in", str(cur)]), "5/9 face_rig --check")

    proc_cmd = [
        "node", str(GLB_DIR / "process.ts"),
        "--mode", "body",
        "--in", str(cur),
        "--out", str(out),
        "--no-animations",
        "--texture-px", str(args.texture_px),
        "--report", str(work / "04_process_report.json"),
    ]
    if args.simplify > 0:
        proc_cmd += ["--simplify", str(args.simplify)]
    if args.pbr:
        proc_cmd.append("--pbr")
    if args.no_ktx2:
        proc_cmd.append("--no-ktx2")
    run(proc_cmd, "6/9 process.ts")

    run(["node", str(GLB_DIR / "align_feet.ts"), str(out)], "7/9 align_feet")

    if args.base:
        base_glb = str(Path(args.base).resolve())
        run(["node", str(GLB_DIR / "align_bones.ts"), "--base", base_glb, str(out)], "8a/9 align_bones")
        run(["node", str(GLB_DIR / "set_hand_sockets.ts"), "--base", base_glb, "--fist-offset", str(out)], "8b/9 set_hand_sockets")
        run(["node", str(GLB_DIR / "add_root.ts"), "--base", base_glb, str(out)], "9/9 add_root")
    else:
        run(["node", str(GLB_DIR / "add_root.ts"), str(out)], "9/9 add_root")

    print(f"\n[DONE] Stage 3 complete -> {out}")


if __name__ == "__main__":
    main()
