"""Render orthographic front, back, left, and right inspection images of a GLB in headless Blender.

Usage:
    blender -b --factory-startup -P stage2-tripo/render_views.py -- <model.glb> <out_prefix> [head]

Outputs:
    <out_prefix>_front.png, <out_prefix>_back.png, <out_prefix>_left.png, <out_prefix>_right.png
Pass `head` as the third argument to render tight head/face close-ups for texture inspection.
"""
import sys
import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
src, out = argv[0], argv[1]
head = len(argv) > 2 and argv[2] == "head"

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
dg = bpy.context.evaluated_depsgraph_get()
pts = []
for o in meshes:
    eo = o.evaluated_get(dg)
    me = eo.to_mesh()
    pts += [eo.matrix_world @ v.co for v in me.vertices]
    eo.to_mesh_clear()

mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
ctr = (mn + mx) / 2
h = mx.z - mn.z

sc = bpy.context.scene
engines = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
sc.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in engines else "BLENDER_EEVEE"
sc.render.resolution_x = 1024 if head else 768
sc.render.resolution_y = 1024
sc.render.film_transparent = False

world = bpy.data.worlds.new("w")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.8, 0.8, 0.8, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 1.0
sc.world = world
sc.view_settings.view_transform = "Standard"

cam_data = bpy.data.cameras.new("cam")
cam_data.type = "ORTHO"
cam_data.ortho_scale = h * (0.35 if head else 1.1)
if head:
    ctr.z = mx.z - h * 0.17
cam = bpy.data.objects.new("cam", cam_data)
sc.collection.objects.link(cam)
sc.camera = cam

sun = bpy.data.lights.new("sun", "SUN")
sun.energy = 2.0
so = bpy.data.objects.new("sun", sun)
sc.collection.objects.link(so)

# After glTF import into Blender, glTF +Z (front) maps to Blender -Y
views = (
    ("front", Vector((0, -1, 0))),
    ("back", Vector((0, 1, 0))),
    ("left", Vector((1, 0, 0))),
    ("right", Vector((-1, 0, 0))),
)
for name, direction in views:
    cam.location = ctr + direction * h * 3
    cam.rotation_euler = (direction * -1).to_track_quat("-Z", "Y").to_euler()
    so.rotation_euler = cam.rotation_euler
    sc.render.filepath = f"{out}_{name}.png"
    bpy.ops.render.render(write_still=True)
