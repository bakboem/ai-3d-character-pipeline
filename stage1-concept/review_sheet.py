#!/usr/bin/env python3
"""Stitch multiple concept images (e.g. front/left/back/right) into a review contact sheet PNG.

Uses Pillow (PIL) when available; otherwise delegates to Blender's built-in image API.

Usage:
    python3 stage1-concept/review_sheet.py --out review.png [--cols 4] [--cell-width 384] img1.png img2.png ...
"""
from __future__ import annotations

import argparse
import math
import os
import shutil
import subprocess
import sys
from pathlib import Path


def stitch_pil(images: list[Path], out: Path, cols: int, cell_w: int) -> None:
    from PIL import Image

    cell_h = cell_w * 3 // 2
    rows = math.ceil(len(images) / cols)
    canvas = Image.new("RGBA", (cols * cell_w, rows * cell_h), (200, 200, 200, 255))
    for idx, img_path in enumerate(images):
        im = Image.open(img_path).convert("RGBA")
        im.thumbnail((cell_w, cell_h), Image.Resampling.LANCZOS)
        r, c = divmod(idx, cols)
        ox = c * cell_w + (cell_w - im.width) // 2
        oy = r * cell_h + (cell_h - im.height) // 2
        canvas.paste(im, (ox, oy), im)
    out.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out)
    print(f"REVIEW {out} ({len(images)} images, {cols}x{rows})")


def stitch_blender(images: list[Path], out: Path, cols: int, cell_w: int) -> None:
    blender = (
        os.environ.get("BLENDER_BIN")
        or ("/Applications/Blender.app/Contents/MacOS/Blender" if Path("/Applications/Blender.app/Contents/MacOS/Blender").exists() else None)
        or shutil.which("blender")
    )
    if not blender:
        raise SystemExit("Neither Pillow (pip install pillow) nor Blender was found.")
    code = """
import bpy, sys, math
args = sys.argv[sys.argv.index('--') + 1:]
out, cols, W = args[0], int(args[1]), int(args[2])
files = args[3:]
H = W * 3 // 2
rows = math.ceil(len(files) / cols)
img = bpy.data.images.new('review', W * cols, H * rows)
px = [0.78] * (W * cols * H * rows * 4)
for idx, f in enumerate(files):
    im = bpy.data.images.load(f)
    im.scale(W, H)
    p = list(im.pixels)
    ri, ci = divmod(idx, cols)
    r = rows - 1 - ri
    for y in range(H):
        o = ((r * H + y) * W * cols + ci * W) * 4
        px[o:o + W * 4] = p[y * W * 4:(y + 1) * W * 4]
img.pixels = px
img.filepath_raw = out
img.file_format = 'PNG'
img.save()
print('REVIEW', out, len(files))
"""
    out.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [blender, "-b", "--factory-startup", "--python-expr", code, "--", str(out), str(cols), str(cell_w), *[str(p) for p in images]],
        check=True,
    )


def main() -> None:
    ap = argparse.ArgumentParser(description="Create a contact sheet from concept view images")
    ap.add_argument("--out", required=True, help="Output review PNG path")
    ap.add_argument("--cols", type=int, default=4, help="Columns per row (default: 4)")
    ap.add_argument("--cell-width", type=int, default=384, help="Width of each cell in px (default: 384)")
    ap.add_argument("images", nargs="+", help="Input PNG paths")
    args = ap.parse_args()

    imgs = [Path(p).resolve() for p in args.images]
    missing = [p for p in imgs if not p.exists()]
    if missing:
        raise SystemExit(f"Missing image(s): {', '.join(str(p) for p in missing)}")

    out = Path(args.out).resolve()
    try:
        import PIL  # noqa: F401
        stitch_pil(imgs, out, args.cols, args.cell_width)
    except ImportError:
        stitch_blender(imgs, out, args.cols, args.cell_width)


if __name__ == "__main__":
    main()
