/**
 * Path containment helpers. `String.startsWith` is not a valid containment
 * check (`/tmp/foo` matches `/tmp/foobar`); use `path.relative` instead.
 */
import { isAbsolute, relative, resolve, normalize, sep } from 'node:path';

const WIN_ABS = /^[a-zA-Z]:[\\/]/;

/**
 * Resolve `subPath` under `baseDir`. Returns the absolute path, or `null` if
 * the result would escape `baseDir` (including absolute / drive-letter inputs
 * and `..` segments after normalization).
 */
export function safeJoin(baseDir, subPath) {
  if (typeof subPath !== 'string' || subPath.length === 0) return null;
  if (subPath.includes('\0')) return null;
  let decoded = subPath;
  try {
    decoded = decodeURIComponent(subPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const cleaned = normalize(decoded);
  if (isAbsolute(cleaned) || WIN_ABS.test(cleaned)) return null;
  const base = resolve(baseDir);
  const full = resolve(base, cleaned);
  const rel = relative(base, full);
  if (!rel || rel === '') return null;
  const first = rel.split(/[/\\]/)[0];
  if (first === '..' || isAbsolute(rel) || WIN_ABS.test(rel)) return null;
  // Reject sneak-outs that survive relative() on some platforms.
  if (`${full}${sep}`.startsWith(`${base}${sep}`) === false && full !== base) return null;
  return full;
}

export function isInside(baseDir, fullPath) {
  const base = resolve(baseDir);
  const full = resolve(fullPath);
  const rel = relative(base, full);
  if (rel === '') return true;
  const first = rel.split(/[/\\]/)[0];
  return first !== '..' && !isAbsolute(rel) && !WIN_ABS.test(rel);
}
