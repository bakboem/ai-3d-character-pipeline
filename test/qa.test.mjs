import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { inspectGlbSync } from '../lib/glb-inspect.mjs';
import { parseQaArgs, runQa } from '../lib/qa.mjs';
import { REPO_ROOT } from '../lib/config.mjs';

const SAMPLE = resolve(REPO_ROOT, 'examples/sample-character/sample_ranger.glb');

describe('official sample GLB QA', () => {
  it('inspectGlbSync passes with sockets as extra joints', () => {
    const res = inspectGlbSync(SAMPLE);
    assert.equal(res.pass, true, res.reasons?.join('; '));
    assert.equal(res.main_bones_missing.length, 0);
    assert.equal(res.mixamorig_prefix, true);
    assert.ok(res.sockets.some((s) => s.startsWith('socket_')));
    assert.ok(res.extra_joints.some((s) => s.startsWith('socket_')));
    assert.equal(res.animations, 0);
    assert.ok(res.triangles > 10000 && res.triangles < 40000);
    assert.equal(res.baseColorTexture, true);
  });

  it('charpipe qa exits 0 and prints JSON', () => {
    const r = spawnSync(process.execPath, [resolve(REPO_ROOT, 'bin/charpipe.mjs'), 'qa', SAMPLE], {
      encoding: 'utf8',
    });
    assert.equal(r.status, 0, r.stderr);
    const json = JSON.parse(r.stdout);
    assert.equal(json.pass, true);
    assert.equal(json.file, SAMPLE);
  });

  it('python check_glb.py matches the same pass on the official sample', () => {
    const r = spawnSync('python3', [resolve(REPO_ROOT, 'stage2-tripo/check_glb.py'), SAMPLE], {
      encoding: 'utf8',
    });
    assert.equal(r.status, 0, r.stderr + r.stdout);
    const json = JSON.parse(r.stdout);
    assert.equal(json.pass, true);
    assert.ok(Array.isArray(json.extra_joints));
    assert.ok(json.extra_joints.some((s) => String(s).startsWith('socket_')));
  });

  it('parseQaArgs handles flags', () => {
    const { files, opts } = parseQaArgs(['--expect-anims', '--max-tris', '1000', 'a.glb']);
    assert.deepEqual(files, ['a.glb']);
    assert.equal(opts.expectAnims, true);
    assert.equal(opts.maxTris, 1000);
  });

  it('qa --help exits 0', () => {
    const code = runQa(['--help']);
    assert.equal(code, 0);
  });
});
