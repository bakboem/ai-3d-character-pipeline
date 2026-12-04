# 用法：blender -b <packs_compare.py 存的 .blend> -P render_clips.py -- <帧目录> [<片段> ...]
# 每段动作放两遍、逐帧出 960×640 灰底亮图，左下角写 LABEL 环境变量（如 "Left: HeroA    Right: HeroB"）加动作名。
# 不给片段就按时间轴标记全部出。CX（并排中心 x，米，默认 0.4）、OSCALE（正交画幅，默认 2.4）按人数调。
import bpy, sys, mathutils, os
a = sys.argv[sys.argv.index('--')+1:]
outdir, clips = a[0], a[1:]
label = os.environ.get('LABEL', '')
cx = float(os.environ.get('CX', '0.4')); oscale = float(os.environ.get('OSCALE', '2.4'))
if not clips: clips = [m.name for m in sorted(bpy.context.scene.timeline_markers, key=lambda m: m.frame)]
os.makedirs(outdir, exist_ok=True)
scn = bpy.context.scene
scn.render.engine = 'BLENDER_WORKBENCH'; sh = scn.display.shading
sh.light = 'STUDIO'; sh.color_type = 'SINGLE'; sh.single_color = (0.9, 0.85, 0.78)
sh.background_type = 'VIEWPORT'; sh.background_color = (0.6, 0.62, 0.65)
scn.render.resolution_x, scn.render.resolution_y = 960, 640
scn.render.use_stamp = True; scn.render.use_stamp_note = True
for k in ('date','time','render_time','frame','frame_range','memory','hostname','camera','lens','scene','marker','filename','sequencer_strip'):
    setattr(scn.render, 'use_stamp_' + k, False)
scn.render.stamp_font_size = 28
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scn.collection.objects.link(cam); scn.camera = cam
cam.data.type = 'ORTHO'; cam.data.ortho_scale = oscale
mk = {m.name: m.frame for m in scn.timeline_markers}; order = sorted(mk.values())
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
for c in clips:
    s = mk[c]; e = min([f for f in order if f > s] or [scn.frame_end]) - 10
    scn.render.stamp_note_text = (label + '    ' if label else '') + '动作: ' + c
    i = 0
    for rep in range(2):
        for fr in range(s, e + 1):
            scn.frame_set(fr)
            dg = bpy.context.evaluated_depsgraph_get()
            ys = [(o.evaluated_get(dg).matrix_world @ mathutils.Vector(v)).y for o in meshes for v in o.evaluated_get(dg).bound_box]
            cy = (min(ys) + max(ys)) / 2
            cam.location = (cx + 2.2, cy - 3.2, 0.75); cam.rotation_euler = (mathutils.Vector((cx, cy, 0.45)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
            scn.render.filepath = f'{outdir}/{c}/f{i:05d}.png'; bpy.ops.render.render(write_still=True); i += 1
print('DONE', len(clips))
