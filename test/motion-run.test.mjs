import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MOTION_TOOLS, motionHelp, splitMotionFlags } from '../lib/motion-tools.mjs';
import { REPO_ROOT } from '../lib/config.mjs';

describe('Stage 5 wrapper + orchestrator', () => {
  it('catalogs 19 motion tools', () => {
    assert.equal(Object.keys(MOTION_TOOLS).length, 19);
  });

  it('charpipe motion --help lists tools', () => {
    const r = spawnSync(process.execPath, [resolve(REPO_ROOT, 'bin/charpipe.mjs'), 'motion', '--help'], {
      encoding: 'utf8',
    });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /in-place/);
    assert.match(r.stdout, /foot-ground/);
    assert.match(motionHelp('in-place'), /Strip horizontal/);
  });

  it('charpipe motion in-place --help does not require a GLB', () => {
    const r = spawnSync(process.execPath, [resolve(REPO_ROOT, 'bin/charpipe.mjs'), 'motion', 'in-place', '--help'], {
      encoding: 'utf8',
    });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /in-place/);
  });

  it('splitMotionFlags peels wrapper flags', () => {
    const { passthrough, flags } = splitMotionFlags(['lib.glb', 'idle', '--json', '--dry']);
    assert.equal(flags.json, true);
    assert.deepEqual(passthrough, ['lib.glb', 'idle', '--dry']);
  });

  it('charpipe run dry-run writes HUMAN_GATE status.json', () => {
    const r = spawnSync(
      process.execPath,
      [resolve(REPO_ROOT, 'bin/charpipe.mjs'), 'run', '--name', 'ci_dry', '--from', 'mixamo', '--to', 'mixamo', '--json'],
      { encoding: 'utf8' },
    );
    assert.equal(r.status, 0, r.stderr + r.stdout);
    const statusFile = resolve(REPO_ROOT, 'workspace/ci_dry/status.json');
    assert.equal(existsSync(statusFile), true);
    const status = JSON.parse(readFileSync(statusFile, 'utf8'));
    assert.equal(status.stages.mixamo.state, 'HUMAN_GATE');
    assert.equal(status.stages.mixamo.human_gate.id, 'mixamo_upload_download');
    assert.match(r.stdout, /HUMAN_GATE id=mixamo_upload_download/);
  });

  it('mixamo gate --json is machine readable', () => {
    const r = spawnSync(
      process.execPath,
      [resolve(REPO_ROOT, 'bin/charpipe.mjs'), 'mixamo', 'gate', '--name', 'ci_dry', '--json'],
      { encoding: 'utf8' },
    );
    assert.equal(r.status, 0, r.stderr);
    const json = JSON.parse(r.stdout);
    assert.equal(json.gate.id, 'mixamo_upload_download');
    assert.equal(json.gate.status, 'waiting');
  });
});
