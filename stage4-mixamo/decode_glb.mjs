/**
 * Decode a meshopt / quantized / KTX2-compressed GLB into a plain Blender-importable GLB
 * (strips textures & compression extensions while preserving geometry, skinning, and skeleton).
 *
 * Usage:
 *   node stage4-mixamo/decode_glb.mjs <in.glb> <out.glb>
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';

const [src, dst] = process.argv.slice(2);
if (!src || !dst) {
  console.error('Usage: node stage4-mixamo/decode_glb.mjs <in.glb> <out.glb>');
  process.exit(2);
}

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(src);
await doc.transform(dequantize());
doc.getRoot().listTextures().forEach((t) => t.dispose());
for (const name of ['EXT_meshopt_compression', 'KHR_mesh_quantization', 'KHR_texture_basisu']) {
  doc.getRoot().listExtensionsUsed().find((e) => e.extensionName === name)?.dispose();
}
await io.write(dst, doc);
console.log(`[OK] Decoded ${src} -> ${dst}`);
