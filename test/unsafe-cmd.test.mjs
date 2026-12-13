import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { assertSafeCustomCommand, findUnsafeDockerParams } from '../lib/unsafe-cmd.mjs';

describe('unsafe docker / custom-command guard', () => {
  it('allows a normal agent CLI', () => {
    assert.equal(findUnsafeDockerParams('my-agent-gen --out {out}'), null);
    assert.doesNotThrow(() => assertSafeCustomCommand('my-mcp-cli --mcp tripo'));
  });

  it('blocks docker binary and privilege flags', () => {
    assert.ok(findUnsafeDockerParams('docker run --privileged alpine'));
    assert.ok(findUnsafeDockerParams('foo --pid=host bar'));
    assert.ok(findUnsafeDockerParams('run --network=host'));
    assert.ok(findUnsafeDockerParams('-v /:/host'));
    assert.throws(
      () => assertSafeCustomCommand('docker run --privileged -v /:/ alpine', '--runner-cmd'),
      /docker privilege/,
    );
  });
});
