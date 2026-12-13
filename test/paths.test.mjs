import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { isInside, safeJoin } from '../lib/paths.mjs';

describe('safeJoin', () => {
  const base = resolve('/tmp/charpipe-root');

  it('allows a nested relative file', () => {
    assert.equal(
      safeJoin(base, 'examples/sample-character/front.png'),
      resolve(base, 'examples/sample-character/front.png'),
    );
  });

  it('rejects parent-directory escape', () => {
    assert.equal(safeJoin(base, '../etc/passwd'), null);
    assert.equal(safeJoin(base, 'examples/../../etc/passwd'), null);
  });

  it('rejects prefix spoofing that startsWith would allow', () => {
    const examples = resolve(base, 'examples');
    assert.equal(safeJoin(examples, '../examples-secret/x'), null);
  });

  it('rejects absolute and encoded escapes', () => {
    assert.equal(safeJoin(base, '/etc/passwd'), null);
    assert.equal(safeJoin(base, '%2e%2e/%2e%2e/etc/passwd'), null);
  });

  it('isInside matches containment', () => {
    assert.equal(isInside(base, resolve(base, 'a/b')), true);
    assert.equal(isInside(base, resolve(base, '../outside')), false);
  });
});
