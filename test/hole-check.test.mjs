import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { REPO_ROOT } from '../lib/config.mjs';

describe('hole-check timeout and progress', () => {
  it('finishes the official sample well under the old 100s hang', () => {
    const r = spawnSync(
      process.execPath,
      [
        resolve(REPO_ROOT, 'stage3-refine/glb/hole_check.ts'),
        '--timeout-ms',
        '20000',
        '--json',
        resolve(REPO_ROOT, 'examples/sample-character/sample_ranger.glb'),
      ],
      { encoding: 'utf8', timeout: 25000 },
    );
    assert.ok(r.status === 0 || r.status === 1, r.stderr);
    const line = r.stdout.trim().split('\n').pop();
    const json = JSON.parse(line);
    assert.equal(json.triangles > 10000, true);
    assert.ok(json.height > 1);
    assert.ok('hands' in json);
  });

  it('prints --help', () => {
    const r = spawnSync(process.execPath, [resolve(REPO_ROOT, 'stage3-refine/glb/hole_check.ts'), '--help'], {
      encoding: 'utf8',
    });
    assert.equal(r.status, 0);
    assert.match(r.stdout, /timeout-ms/);
  });
});
