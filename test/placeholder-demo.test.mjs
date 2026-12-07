import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { writePlaceholderIdle } from '../lib/placeholder-anim.mjs';
import { inspectGlbSync } from '../lib/glb-inspect.mjs';
import { pickDemoMotion, SAMPLE_MOTION_REL } from '../lib/demo.mjs';
import { REPO_ROOT } from '../lib/config.mjs';

describe('procedural placeholder idle', () => {
  it('writes an original clip that is not Mixamo content', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'charpipe-idle-'));
    const out = join(dir, 'idle.glb');
    const info = await writePlaceholderIdle(resolve(REPO_ROOT, 'examples/sample-character/sample_ranger.glb'), out);
    assert.equal(info.clip, 'placeholder_idle');
    assert.ok(info.bytes > 100);
    const bytes = readFileSync(out);
    assert.equal(bytes.readUInt32LE(0), 0x46546c67);
    const inspect = inspectGlbSync(out, { allowUnrigged: true, maxTris: 1 });
    assert.equal(inspect.animations, 1);
    assert.equal(inspect.clips[0].name, 'placeholder_idle');
  });
});

describe('bundled sample motion library', () => {
  const motion = resolve(REPO_ROOT, SAMPLE_MOTION_REL);

  it('ships a Mixamo-baked GLB with animation tracks', () => {
    assert.equal(existsSync(motion), true, `${SAMPLE_MOTION_REL} should be present`);
    const bytes = readFileSync(motion);
    assert.equal(bytes.readUInt32LE(0), 0x46546c67);
    const inspect = inspectGlbSync(motion, { expectAnims: true, allowUnrigged: true, maxTris: 1_000_000 });
    assert.ok(inspect.animations > 0, 'sample motion library must contain clips');
  });

  it('pickDemoMotion prefers the bundled file then placeholder idle', () => {
    const bundled = { name: SAMPLE_MOTION_REL };
    const placeholder = { name: 'workspace/demo/placeholder_idle.glb' };
    const extra = { name: 'workspace/animations/combat.glb' };
    assert.equal(pickDemoMotion([placeholder, extra, bundled]), bundled);
    assert.equal(pickDemoMotion([extra, placeholder]), placeholder);
    assert.equal(pickDemoMotion([extra]), extra);
    assert.equal(pickDemoMotion([]), null);
  });
});
