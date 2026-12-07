import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { checkRequestOrigin, isLoopbackHost, parseHost, tokenMatches } from '../lib/ui-security.mjs';

function req(headers) {
  return { headers };
}

describe('Studio request guards', () => {
  it('accepts loopback Host on the listening port', () => {
    const r = checkRequestOrigin(req({ host: '127.0.0.1:4173' }), { host: '127.0.0.1', port: 4173 });
    assert.equal(r.ok, true);
  });

  it('rejects a public Host (DNS rebinding)', () => {
    const r = checkRequestOrigin(req({ host: 'evil.example:4173' }), { host: '127.0.0.1', port: 4173 });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'invalid_host');
  });

  it('rejects a mismatched Origin', () => {
    const r = checkRequestOrigin(
      req({ host: '127.0.0.1:4173', origin: 'https://evil.example' }),
      { host: '127.0.0.1', port: 4173 },
    );
    assert.equal(r.ok, false);
  });

  it('accepts same-origin http://127.0.0.1:port', () => {
    const r = checkRequestOrigin(
      req({ host: '127.0.0.1:4173', origin: 'http://127.0.0.1:4173' }),
      { host: '127.0.0.1', port: 4173 },
    );
    assert.equal(r.ok, true);
  });

  it('tokenMatches is length-strict', () => {
    assert.equal(tokenMatches('abc', 'abc'), true);
    assert.equal(tokenMatches('abc', 'abd'), false);
    assert.equal(tokenMatches('', ''), false);
  });

  it('parseHost and isLoopbackHost', () => {
    assert.deepEqual(parseHost('127.0.0.1:4173', 80), { host: '127.0.0.1', port: 4173 });
    assert.equal(isLoopbackHost('localhost'), true);
    assert.equal(isLoopbackHost('example.com'), false);
  });
});
