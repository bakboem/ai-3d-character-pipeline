/**
 * Apply a local Euler rotation (and optional local translation) to an existing socket node in a GLB.
 *
 * Patches only the GLB JSON chunk without altering mesh/texture binary buffers.
 *
 * Usage:
 *   node stage3-refine/glb/socket_turn.ts --model <model.glb> --socket <socket_name> \
 *     --euler=rx,ry,rz [--move=tx,ty,tz] [--from=qx,qy,qz,qw] [--check]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import * as THREE from 'three';

const { values: arg } = parseArgs({
  options: {
    model: { type: 'string' },
    socket: { type: 'string' },
    euler: { type: 'string' },
    move: { type: 'string' },
    from: { type: 'string' },
    check: { type: 'boolean', default: false },
  },
});

if (!arg.model || !arg.socket || !arg.euler) {
  console.error('Usage: node stage3-refine/glb/socket_turn.ts --model <model.glb> --socket <name> --euler=rx,ry,rz [--move=tx,ty,tz] [--from=qx,qy,qz,qw] [--check]');
  process.exit(2);
}

const file = arg.model;
const glb = readFileSync(file);
const jsonLen = glb.readUInt32LE(12);
const json = JSON.parse(glb.subarray(20, 20 + jsonLen).toString('utf-8')) as {
  nodes: { name?: string; rotation?: number[]; translation?: number[]; scale?: number[]; children?: number[] }[];
};
const node = json.nodes.find((n) => n.name === arg.socket);
if (!node) throw new Error(`${file} missing socket ${arg.socket}`);

const old = new THREE.Quaternion(...((node.rotation ?? [0, 0, 0, 1]) as [number, number, number, number]));
const [rx, ry, rz] = arg.euler.split(',').map((x) => THREE.MathUtils.degToRad(Number(x))) as [number, number, number];
const delta = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
const want = old.clone().multiply(delta);

if (arg.from) {
  const f = new THREE.Quaternion(...(arg.from.split(',').map(Number) as [number, number, number, number]));
  if (Math.abs(Math.abs(f.dot(old)) - 1) > 1e-5) {
    if (Math.abs(Math.abs(f.clone().multiply(delta).dot(old)) - 1) < 1e-5) {
      console.log(`[OK  ] ${file} ${arg.socket} already rotated`);
      process.exit(0);
    }
    throw new Error(`${file} ${arg.socket} current rotation ${old.toArray().map((x) => x.toFixed(5))} does not match --from`);
  }
}

if (arg.check) {
  console.log(`[TODO] ${file} ${arg.socket} ${old.toArray().map((x) => x.toFixed(5))} -> ${want.toArray().map((x) => x.toFixed(5))}`);
  process.exit(0);
}

node.rotation = want.toArray();
if (arg.move) {
  let ws = node.scale?.[0] ?? 1;
  let i = json.nodes.indexOf(node);
  for (;;) {
    const p = json.nodes.findIndex((n) => n.children?.includes(i));
    if (p < 0) break;
    ws *= json.nodes[p]!.scale?.[0] ?? 1;
    i = p;
  }
  const t = new THREE.Vector3(...(arg.move.split(',').map(Number) as [number, number, number])).divideScalar(ws).applyQuaternion(old);
  node.translation = new THREE.Vector3(...((node.translation ?? [0, 0, 0]) as [number, number, number])).add(t).toArray();
  console.log(`  moved ${arg.move} (socket world scale ${ws.toFixed(4)})`);
}

let text = JSON.stringify(json);
while (Buffer.byteLength(text) % 4) text += ' ';
const head = Buffer.from(text, 'utf-8');
const rest = glb.subarray(20 + jsonLen);
const out = Buffer.alloc(20 + head.length + rest.length);
glb.copy(out, 0, 0, 12);
out.writeUInt32LE(out.length, 8);
out.writeUInt32LE(head.length, 12);
out.writeUInt32LE(0x4e4f534a, 16);
head.copy(out, 20);
rest.copy(out, 20 + head.length);
writeFileSync(file, out);
console.log(`[DONE] ${file} ${arg.socket} updated`);
