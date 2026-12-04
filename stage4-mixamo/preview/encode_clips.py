# usage: blender -b --factory-startup -P encode_clips.py -- <frames_root> <video_dir>
import bpy, sys, os
a = sys.argv[sys.argv.index('--')+1:]
root, vdir = a[0], a[1]
os.makedirs(vdir, exist_ok=True)
s = bpy.context.scene; s.render.fps = 30
s.render.resolution_x, s.render.resolution_y = 960, 640
s.render.image_settings.media_type = 'VIDEO'; s.render.image_settings.file_format = 'FFMPEG'; s.render.ffmpeg.format = 'MPEG4'; s.render.ffmpeg.codec = 'H264'; s.render.ffmpeg.constant_rate_factor = 'HIGH'
s.render.use_file_extension = False
se = s.sequence_editor_create()
n = 0
for clip in sorted(os.listdir(root)):
    d = os.path.join(root, clip)
    fr = sorted(f for f in os.listdir(d) if f.endswith('.png')) if os.path.isdir(d) else []
    if not fr: continue
    for st in list(se.strips): se.strips.remove(st)
    st = se.strips.new_image('v', os.path.join(d, fr[0]), 1, 1)
    for f in fr[1:]: st.elements.append(f)
    s.frame_start, s.frame_end = 1, len(fr)
    s.render.filepath = os.path.join(vdir, clip + '.mp4')
    bpy.ops.render.render(animation=True); n += 1
print('VIDEOS', n)
