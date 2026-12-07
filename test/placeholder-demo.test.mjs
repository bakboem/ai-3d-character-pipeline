import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { writePlaceholderIdle } from '../lib/placeholder-anim.mjs';
import { inspectGlbSync } from '../lib/glb-inspect.mjs';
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
