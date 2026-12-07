/**
 * Finished-product GLB QA (`charpipe qa`).
 *
 * Validates triangle budget, Mixamo core bones (extra sockets allowed),
 * base-color texture, and optional animation tracks. Prints JSON and uses
 * exit code 0/1.
 */
import { existsSync } from 'node:fs';
import { inspectGlbSync } from './glb-inspect.mjs';
import { loadConfig } from './config.mjs';

export function parseQaArgs(argv) {
  const files = [];
  const opts = {
    json: true,
    maxTris: null,
    expectAnims: false,
    allowUnrigged: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--text') opts.json = false;
    else if (a === '--expect-anims') opts.expectAnims = true;
    else if (a === '--allow-unrigged') opts.allowUnrigged = true;
    else if (a === '--max-tris' && argv[i + 1]) opts.maxTris = Number(argv[++i]);
    else if (a.startsWith('--max-tris=')) opts.maxTris = Number(a.slice('--max-tris='.length));
    else if (a.startsWith('-')) throw new Error(`Unknown qa flag: ${a}`);
    else files.push(a);
  }
  return { files, opts };
}

export function qaHelp() {
  return `charpipe qa — Validate a finished character or animation-library GLB

Usage:
  charpipe qa [--json|--text] [--max-tris N] [--expect-anims] [--allow-unrigged] <model.glb> [...]

Checks:
  - Triangle count within budget (default: pipeline.config budgets.characterTriangles, else 40000)
  - 22 core Mixamo bones present with mixamorig: prefix
  - Extra joints (socket_*, Root, Armature) are allowed
  - baseColorTexture present
  - Animation tracks reported (required only with --expect-anims)

Exit codes: 0 all pass, 1 any fail, 2 usage error
`;
}

export function runQa(argv = process.argv.slice(2)) {
  let files;
  let opts;
  try {
    ({ files, opts } = parseQaArgs(argv));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 2;
  }
  if (opts.help || files.length === 0) {
    process.stdout.write(qaHelp());
    return opts.help ? 0 : 2;
  }
  const { config } = loadConfig();
  const maxTris = opts.maxTris ?? config.budgets?.characterTriangles ?? 40000;
  const results = [];
  let failed = false;
  for (const file of files) {
    if (!existsSync(file)) {
      results.push({ file, pass: false, reasons: ['file not found'] });
      failed = true;
      continue;
    }
    try {
      const res = inspectGlbSync(file, {
        maxTris,
        expectAnims: opts.expectAnims,
        allowUnrigged: opts.allowUnrigged,
      });
      results.push(res);
      if (!res.pass) failed = true;
    } catch (err) {
      results.push({ file, pass: false, reasons: [err instanceof Error ? err.message : String(err)] });
      failed = true;
    }
  }
  const payload = results.length === 1 ? results[0] : { files: results, pass: !failed };
  if (opts.json) {
    console.log(JSON.stringify(payload, null, 2));
  } else {
    for (const r of results) {
      const tag = r.pass ? 'PASS' : 'FAIL';
      console.log(`[${tag}] ${r.file}  tris=${r.triangles ?? '?'} bones=${r.bones ?? '?'} anims=${r.animations ?? 0}`);
      if (!r.pass && r.reasons) for (const reason of r.reasons) console.log(`         ${reason}`);
    }
  }
  return failed ? 1 : 0;
}
