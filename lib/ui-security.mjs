/**
 * Local Web Studio request guards: loopback Host, same-origin, session token.
 */
import { timingSafeEqual, randomBytes } from 'node:crypto';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export function newSessionToken() {
  return randomBytes(24).toString('hex');
}

export function parseHost(hostHeader, fallbackPort) {
  const raw = String(hostHeader || '').trim().toLowerCase();
  if (!raw) return null;
  if (raw.startsWith('[')) {
    const end = raw.indexOf(']');
    if (end < 0) return null;
    const host = raw.slice(0, end + 1);
    const rest = raw.slice(end + 1);
    const port = rest.startsWith(':') ? Number(rest.slice(1)) : fallbackPort;
    return { host, port };
  }
  const idx = raw.lastIndexOf(':');
  if (idx > -1 && /^\d+$/.test(raw.slice(idx + 1))) {
    return { host: raw.slice(0, idx), port: Number(raw.slice(idx + 1)) };
  }
  return { host: raw, port: fallbackPort };
}

export function isLoopbackHost(host) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
  return LOOPBACK_HOSTS.has(h) || LOOPBACK_HOSTS.has(String(host || '').toLowerCase());
}

/**
 * True when the request is allowed to hit this loopback server.
 * Missing Origin is allowed for same-machine curl / EventSource, but Host must
 * still be loopback on the listening port (blocks DNS rebinding).
 */
export function checkRequestOrigin(req, { host, port }) {
  const parsed = parseHost(req.headers.host, port);
  if (!parsed || !isLoopbackHost(parsed.host) || Number(parsed.port) !== Number(port)) {
    return { ok: false, reason: 'invalid_host' };
  }
  const origin = req.headers.origin;
  if (origin) {
    let url;
    try {
      url = new URL(origin);
    } catch {
      return { ok: false, reason: 'invalid_origin' };
    }
    const originHost = url.hostname.toLowerCase();
    const originPort = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;
    if (!isLoopbackHost(originHost) || originPort !== Number(port) || url.protocol !== 'http:') {
      return { ok: false, reason: 'origin_mismatch' };
    }
  }
  return { ok: true, expected: `http://${host}:${port}` };
}

export function extractSessionToken(req, url) {
  const header = req.headers['x-charpipe-token'];
  if (typeof header === 'string' && header) return header;
  if (Array.isArray(header) && header[0]) return header[0];
  const q = url?.searchParams?.get('token');
  return q || '';
}

export function tokenMatches(provided, expected) {
  const left = Buffer.from(String(provided || ''));
  const right = Buffer.from(String(expected || ''));
  if (left.length !== right.length || left.length === 0) return false;
  return timingSafeEqual(left, right);
}

export const MUTATING_API = /^\/api\/(run|kill)\b/;
export const TOKEN_API = /^\/api\//;
