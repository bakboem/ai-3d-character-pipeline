"""Auto-mask both arms (including fists) on an A-pose front view before using it as a back-view reference.

Why: Image models copy front-facing hands/thumbs directly into back views if arms remain visible in the
reference image. In an A-pose orthographic sheet, arms sit outside the hip width separated by background
pixels. This Blender script detects those outer foreground segments and fills them with background color.

Usage:
    blender -b --factory-startup -P stage1-concept/mask_arms.py -- \
        <front.png> <out.png> [top_ratio=0.33] [bottom_ratio=0.64]
"""
import sys
import bpy
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1 :]
src, out = argv[0], argv[1]
top = float(argv[2]) if len(argv) > 2 else 0.33
bottom = float(argv[3]) if len(argv) > 3 else 0.64

im = bpy.data.images.load(src)
W, H = im.size
p = np.array(im.pixels[:]).reshape(H, W, 4)  # Blender stores rows bottom-to-top
bg = p[H - 3, 3, :3].copy()
fg = np.abs(p[:, :, :3] - bg).max(axis=2) > 0.06
mask = np.zeros((H, W), bool)

# Estimate hip span from widest single-segment row below waist (keeps legs untouched)
hip_l, hip_r = W, 0
for r in range(H):
    y = H - 1 - r
    if y < 0.52 * H or y > bottom * H:
        continue
    d = np.diff(np.r_[0, fg[r].astype(int), 0])
    s = np.where(d == 1)[0]
    e = np.where(d == -1)[0]
    if len(s) == 1 and e[0] - s[0] > hip_r - hip_l:
        hip_l, hip_r = s[0], e[0]

for r in range(H):
    y = H - 1 - r
    if y < top * H or y > bottom * H:
        continue
    row = fg[r]
    d = np.diff(np.r_[0, row.astype(int), 0])
    s = np.where(d == 1)[0]
    e = np.where(d == -1)[0]
    keep = (e - s) > 12  # ignore tiny anti-aliasing / shadow specks
    s, e = s[keep], e[keep]
    if len(s) >= 3:
        for i in (0, len(s) - 1):
            c = (s[i] + e[i]) / 2
            if c < hip_l or c > hip_r:
                mask[r, s[i] : e[i]] = True

# Dilate mask by 6px to cover anti-aliased silhouettes
k = 6
dilated = mask.copy()
for dy in range(-k, k + 1):
    for dx in range(-k, k + 1):
        dilated |= np.roll(np.roll(mask, dy, 0), dx, 1)

p[dilated, :3] = bg
o = bpy.data.images.new("masked", W, H)
o.pixels = p.ravel().tolist()
o.filepath_raw = out
o.file_format = "PNG"
o.save()
print("MASKED", int(dilated.sum()), "px ->", out)
