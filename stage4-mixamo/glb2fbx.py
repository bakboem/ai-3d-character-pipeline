"""Convert a decoded character GLB into a clean Mixamo-uploadable FBX via headless Blender.

Drops non-skinned helper meshes (e.g. glTF importer Icosphere bone proxies) and exports
the skinned mesh + armature without leaf bones or animations.

Usage:
    blender -b --factory-startup -P stage4-mixamo/glb2fbx.py -- <in.glb> <out.fbx>
"""
import os
import sys
import bpy

argv = sys.argv[sys.argv.index("--") + 1 :]
if len(argv) < 2:
    raise SystemExit("Usage: blender -b --factory-startup -P stage4-mixamo/glb2fbx.py -- <in.glb> <out.fbx>")
src, dst = argv[0], argv[1]
if not os.path.isfile(src):
    raise SystemExit(
        f"Error: input GLB not found: {src}\n"
        "Run Stage 2 (Tripo MCP --yes) and Stage 3 (Refine) first, or point to an existing decoded .glb file."
    )
out_dir = os.path.dirname(os.path.abspath(dst))
if out_dir:
    os.makedirs(out_dir, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)

for o in list(bpy.data.objects):
    if o.type == "MESH" and not any(m.type == "ARMATURE" for m in o.modifiers):
        print("DROP", o.name, "parent", o.parent and o.parent.name, o.parent_bone)
        bpy.data.objects.remove(o)

arms = [o for o in bpy.data.objects if o.type == "ARMATURE"]
if arms:
    print("BONES", len(arms[0].data.bones))
bpy.ops.export_scene.fbx(filepath=dst, add_leaf_bones=False, bake_anim=False)
print("EXPORTED", dst)
