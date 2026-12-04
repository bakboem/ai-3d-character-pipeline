#!/usr/bin/env python3
"""Generic 4-view character/outfit batch generator using Stage 1 concept.ts + arm masking.

Workflow:
  1. Generate `front.png` (or use an existing approved front view via `--front`).
  2. Automatically create `front_noarms.png` via `mask_arms.py` (when Blender is available)
     so the back-view reference does not leak front-facing thumbs.
  3. Generate `left.png`, `back.png`, and `right.png` referencing the approved front view
     (and optional fist back reference `--back-fist-ref`).

Usage:
    python3 stage1-concept/batch_views.py \
      --out-dir workspace/concepts/hero_01 \
      --front-prompt prompts/multiview/character_front.md \
      --back-prompt prompts/multiview/character_back.md \
      --left-prompt prompts/multiview/character_left.md \
      --right-prompt prompts/multiview/character_right.md \
      [--style-ref path/to/style.png] \
      [--front path/to/approved_front.png] \
      [--back-fist-ref path/to/back_fists.png] \
      [--views front,left,back,right] \
      [--yes]
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
CONCEPT_TS = HERE / "concept.ts"
MASK_ARMS = HERE / "mask_arms.py"


def find_blender() -> str | None:
    candidates = [
        os.environ.get("BLENDER_BIN"),
        "/Applications/Blender.app/Contents/MacOS/Blender",
    ]
    win_root = Path("C:/Program Files/Blender Foundation")
    if win_root.is_dir():
        for d in sorted(win_root.glob("Blender*"), reverse=True):
            candidates.append(str(d / "blender.exe"))
    candidates.append(shutil.which("blender"))
    for candidate in candidates:
        if candidate and Path(candidate).exists():
            return candidate
    return None


def run(cmd: list[str]) -> None:
    print("+", " ".join(cmd), flush=True)
    res = subprocess.run(cmd)
    if res.returncode != 0:
        raise SystemExit(res.returncode)


def main() -> None:
    ap = argparse.ArgumentParser(description="Generate orthographic 4-view character images via Codex CLI")
    ap.add_argument("--out-dir", required=True, help="Output directory for front/left/back/right.png")
    ap.add_argument("--front-prompt", required=True)
    ap.add_argument("--back-prompt", required=True)
    ap.add_argument("--left-prompt", required=True)
    ap.add_argument("--right-prompt", required=True)
    ap.add_argument("--style-ref", action="append", default=[], help="Style reference image(s) for front view")
    ap.add_argument("--front", help="Existing approved front.png (skips generating front if provided)")
    ap.add_argument("--back-fist-ref", help="Optional reference crop of approved back-view fists")
    ap.add_argument("--views", default="front,left,back,right", help="Comma-separated subset of views to generate")
    ap.add_argument("--engine", default="codex", choices=["codex", "openai"])
    ap.add_argument("--yes", action="store_true", help="Actually execute generation (default: dry-run)")
    ap.add_argument("--allow-paid", action="store_true")
    ap.add_argument("--skip-quota-check", action="store_true")
    ap.add_argument("--no-mask-arms", action="store_true", help="Skip auto-masking arms on front view for back ref")
    args = ap.parse_args()

    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    views = [v.strip() for v in args.views.split(",") if v.strip()]

    def gen(prompt: str, out_file: Path, refs: list[str]) -> None:
        cmd = ["node", str(CONCEPT_TS), "--prompt", prompt, "--out", str(out_file), "--engine", args.engine]
        for r in refs:
            cmd += ["--ref", r]
        if args.yes:
            cmd.append("--yes")
        if args.allow_paid:
            cmd.append("--allow-paid")
        if args.skip_quota_check:
            cmd.append("--skip-quota-check")
        run(cmd)

    front_path = Path(args.front).resolve() if args.front else out_dir / "front.png"
    if "front" in views and not args.front:
        gen(args.front_prompt, front_path, args.style_ref)

    if any(v in views for v in ("left", "back", "right")) and not front_path.exists():
        if args.yes:
            raise SystemExit(f"Approved front view not found: {front_path}")
        print(f"[dry-run] Subsequent views will reference {front_path}")

    back_ref = str(front_path)
    if "back" in views and not args.no_mask_arms:
        masked = out_dir / "front_noarms.png"
        blender = find_blender()
        if args.yes and front_path.exists():
            if not blender:
                print("[warn] Blender not found; skipping mask_arms.py and using raw front view as back reference.")
            else:
                run([blender, "-b", "--factory-startup", "-P", str(MASK_ARMS), "--", str(front_path), str(masked)])
                back_ref = str(masked)
        else:
            print(f"[dry-run] Would mask arms: {front_path} -> {masked}")
            back_ref = str(masked)

    if "left" in views:
        gen(args.left_prompt, out_dir / "left.png", [str(front_path)])
    if "back" in views:
        refs = [back_ref]
        if args.back_fist_ref:
            refs.append(str(Path(args.back_fist_ref).resolve()))
        gen(args.back_prompt, out_dir / "back.png", refs)
    if "right" in views:
        gen(args.right_prompt, out_dir / "right.png", [str(front_path)])


if __name__ == "__main__":
    main()
