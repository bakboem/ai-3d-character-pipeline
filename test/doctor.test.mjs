import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { doctorRequiredMissing, parseDoctorArgs } from '../lib/doctor.mjs';
import { REPO_ROOT } from '../lib/config.mjs';

describe('charpipe doctor', () => {
  it('parses --json and --ci', () => {
    assert.deepEqual(parseDoctorArgs(['--json', '--ci']), { json: true, ci: true, help: false });
  });

  it('--ci JSON exits 0 without requiring Blender', () => {
    const r = spawnSync(process.execPath, [resolve(REPO_ROOT, 'bin/charpipe.mjs'), 'doctor', '--ci', '--json'], {
      encoding: 'utf8',
    });
    assert.equal(r.status, 0, r.stderr);
    const json = JSON.parse(r.stdout);
    assert.equal(json.mode, 'ci');
    assert.ok(json.checks.some((c) => c.id === 'node' && c.ok));
    assert.ok(json.checks.some((c) => c.id === 'python3' && c.ok));
  });

  it('full doctor JSON reports blender and exits 1 when it is missing', () => {
    const r = spawnSync(process.execPath, [resolve(REPO_ROOT, 'bin/charpipe.mjs'), 'doctor', '--json'], {
      encoding: 'utf8',
      env: { ...process.env, BLENDER_BIN: '/nonexistent/blender' },
    });
    const json = JSON.parse(r.stdout);
    const blender = json.checks.find((c) => c.id === 'blender');
    if (blender && !blender.ok) {
      assert.equal(r.status, 1);
      assert.ok(json.requiredMissing.includes('blender'));
    } else {
      assert.equal(r.status, 0);
    }
  });

  it('doctorRequiredMissing --ci ignores blender', () => {
    const env = {
      checks: [
        { id: 'node', group: 'core', optional: false, ok: true },
        { id: 'python3', group: 'core', optional: false, ok: true },
        { id: 'blender', group: 'core', optional: false, ok: false },
      ],
    };
    assert.deepEqual(doctorRequiredMissing(env, { ci: true }), []);
    assert.equal(doctorRequiredMissing(env, { ci: false }).map((c) => c.id).join(), 'blender');
  });
});
