# usage: blender -b -P packs_compare.py -- <out.blend> <pack_dir>::<char.fbx>::<x> [...]
import bpy, sys, os
a = sys.argv[sys.argv.index('--')+1:]
out, groups = a[0], [g.split('::') for g in a[1:]]
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene; scn.render.fps = 30
rigs = []
for pack, charfile, x in groups:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=os.path.join(pack, charfile))
    arm = [o for o in set(bpy.data.objects) - before if o.type == 'ARMATURE'][0]
    tag = os.path.splitext(charfile)[0]; arm.name = tag + '_rig'
    if arm.animation_data and arm.animation_data.action: bpy.data.actions.remove(arm.animation_data.action)
    arm.location.x = 0.0
    clips = {}
    for f in sorted(f for f in os.listdir(pack) if f.endswith('.fbx') and f != charfile):
        b2 = set(bpy.data.objects)
        bpy.ops.import_scene.fbx(filepath=os.path.join(pack, f))
        src = [o for o in set(bpy.data.objects) - b2 if o.type == 'ARMATURE'][0]
        act = src.animation_data.action; f0, f1 = map(int, act.frame_range)
        for o in bpy.context.selected_objects: o.select_set(False)
        arm.select_set(True); bpy.context.view_layer.objects.active = arm
        for pb in arm.pose.bones:
            if pb.name in src.pose.bones:
                c = pb.constraints.new('COPY_TRANSFORMS'); c.target = src; c.subtarget = pb.name
        bpy.ops.object.mode_set(mode='POSE'); bpy.ops.pose.select_all(action='SELECT')
        bpy.ops.nla.bake(frame_start=f0, frame_end=f1, only_selected=True, visual_keying=True,
                         clear_constraints=True, use_current_action=False, bake_types={'POSE'})
        bpy.ops.object.mode_set(mode='OBJECT')
        baked = arm.animation_data.action; name = os.path.splitext(f)[0]
        baked.name = tag + ' | ' + name; baked.use_fake_user = True
        clips[name] = (baked, f0, f1)
        for o in set(bpy.data.objects) - b2: bpy.data.objects.remove(o)
        bpy.data.actions.remove(act)
    rigs.append((arm, tag, clips, float(x)))
# one timeline: every clip back to back, same frames for both characters, a marker per clip
names = sorted(set.intersection(*[set(r[2]) for r in rigs]))
starts, cur = {}, 1
for n in names:
    starts[n] = cur; cur += max(r[2][n][2] - r[2][n][1] for r in rigs) + 10
for n in names: scn.timeline_markers.new(n, frame=starts[n])
for arm, tag, clips, x in rigs:
    arm.location.x = x
    allact = bpy.data.actions.new(tag + ' | ALL'); allact.use_fake_user = True
    slot = allact.slots.new(id_type='OBJECT', name=arm.name)
    cb = allact.layers.new('L').strips.new(type='KEYFRAME').channelbags.new(slot)
    for n in names:
        act, f0, f1 = clips[n]; off = starts[n] - f0
        src = act.layers[0].strips[0].channelbag(act.slots[0])
        for fc in src.fcurves:
            dst = cb.fcurves.find(fc.data_path, index=fc.array_index) or cb.fcurves.new(fc.data_path, index=fc.array_index)
            for kp in fc.keyframe_points:
                k = dst.keyframe_points.insert(kp.co[0] + off, kp.co[1], options={'FAST'}); k.interpolation = 'LINEAR'
    arm.animation_data.action = allact
    arm.animation_data.action_slot = slot
scn.frame_start, scn.frame_end = 1, cur
print('CLIPS', len(names), 'FRAMES', cur)
bpy.ops.wm.save_as_mainfile(filepath=out)
