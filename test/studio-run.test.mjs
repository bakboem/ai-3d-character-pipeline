import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { assertPaidConfirmation, buildCharpipeArgs } from '../lib/studio-run.mjs';

describe('Studio /api/run argv builder', () => {
  it('never forwards agentCmd, even when --yes is requested', () => {
    const args = buildCharpipeArgs({
      action: 'concept-gen',
      params: {
        engine: 'custom',
        agentCmd: 'docker run --privileged -v /:/host alpine reboot',
        yes: true,
        confirmPaid: true,
      },
    });
    assert.equal(args.includes('--agent-cmd'), false);
    assert.ok(args.includes('manual'));
    assert.ok(args.includes('--yes'));
  });

  it('never forwards runnerCmd docker parameters', () => {
    const args = buildCharpipeArgs({
      action: 'tripo-mcp',
      params: {
        runner: 'custom',
        runnerCmd: 'docker run --network=host --pid=host alpine',
        yes: true,
        confirmPaid: true,
      },
    });
    assert.equal(args.includes('--runner-cmd'), false);
    assert.ok(args.includes('manual'));
    assert.ok(args.includes('--yes'));
  });

  it('refuses paid --yes without confirmPaid', () => {
    assert.throws(
      () => assertPaidConfirmation('tripo-mcp', { yes: true }),
      /confirmPaid/,
    );
    assert.throws(
      () => assertPaidConfirmation('concept-gen', { yes: true, confirmPaid: false }),
      /confirmPaid/,
    );
  });

  it('allows paid --yes only with confirmPaid: true', () => {
    assert.doesNotThrow(() => assertPaidConfirmation('tripo-mcp', { yes: true, confirmPaid: true }));
    assert.doesNotThrow(() => assertPaidConfirmation('tripo-mcp', { yes: false }));
    const args = buildCharpipeArgs({
      action: 'tripo-mcp',
      params: { yes: true, confirmPaid: true, name: 'hero_01' },
    });
    assert.ok(args.includes('--yes'));
    assert.ok(args.includes('hero_01'));
  });

  it('does not require confirmPaid for local setup --yes', () => {
    assert.doesNotThrow(() => assertPaidConfirmation('setup', { yes: true }));
    const args = buildCharpipeArgs({ action: 'setup', params: { yes: true, only: 'basisu,not-a-tool' } });
    assert.deepEqual(args, ['setup', '--only', 'basisu', '--yes']);
  });

  it('keeps dry-run when yes is omitted', () => {
    const args = buildCharpipeArgs({ action: 'tripo-mcp', params: { name: 'sample_ranger' } });
    assert.equal(args.includes('--yes'), false);
  });
});
