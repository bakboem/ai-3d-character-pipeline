"""Fill arbitrary polygon regions with background color (sampled near top-left corner).

Useful for erasing exposed fingers/thumbs on reference sheets before generating a back view.

Usage:
    blender -b --factory-startup -P stage1-concept/mask_poly.py -- \
        <src.png> <out.png> "x1,y1 x2,y2 x3,y3 ..." ["x1,y1 ..."]

Coordinates are in image pixels with origin at top-left (y increases downward).
"""
import sys
import bpy
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1 :]
src, out, polys = argv[0], argv[1], argv[2:]
im = bpy.data.images.load(src)
W, H = im.size
p = np.array(im.pixels[:]).reshape(H, W, 4)
bg = p[H - 5, 5].copy()
yy, xx = np.mgrid[0:H, 0:W]
ytop = H - 1 - yy

for spec in polys:
    pts = [tuple(map(float, tok.split(","))) for tok in spec.split()]
    inside = np.zeros((H, W), bool)
    for i in range(len(pts)):
        (x1, y1), (x2, y2) = pts[i], pts[i - 1]
        cross = ((y1 > ytop) != (y2 > ytop)) & (xx < (x2 - x1) * (ytop - y1) / ((y2 - y1) + 1e-9) + x1)
        inside ^= cross
    p[inside] = bg

o = bpy.data.images.new("masked_poly", W, H)
o.pixels = p.ravel().tolist()
o.filepath_raw = out
o.file_format = "PNG"
o.save()
print("MASKED_POLY ->", out)
