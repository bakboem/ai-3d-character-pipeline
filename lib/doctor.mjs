/**
 * `charpipe doctor` presentation + exit-code policy.
 *
 * Default: exit 1 when any required core tool (node, python3, blender) is missing.
 * `--ci`: only zero-cost local deps (node + python3) — for GitHub Actions without Blender.
 * `--json`: machine-readable inspectEnvironment() payload.
 */
import { resolveBlender } from './config.mjs';
import { inspectEnvironment } from './env.mjs';

export function parseDoctorArgs(argv) {
  const opts = { json: false, ci: false, help: false };
  for (const a of argv) {
    if (!a) continue;
    if (a === '--json') opts.json = true;
    else if (a === '--ci' || a === '--lite' || a === '--zero-cost') opts.ci = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(`Unknown doctor flag: ${a}`);
  }
  return opts;
}

export function doctorHelp() {
  return `charpipe doctor — Check local tools and detected AI agents

Usage:
  charpipe doctor [--json] [--ci]

  --json   Print inspectEnvironment() JSON (includes coreReady / missingCoreCount)
  --ci     Only require zero-cost deps (Node.js + Python 3). Blender/basisu/agents
           are reported but do not fail the process. Alias: --lite, --zero-cost

Exit codes:
  0  required tools present
  1  required tools missing (default requires Blender; --ci does not)
  2  usage error
`;
}

export function doctorRequiredMissing(env, { ci }) {
  if (ci) {
    return env.checks.filter((c) => ['node', 'python3'].includes(c.id) && !c.ok);
  }
  return env.checks.filter((c) => c.group === 'core' && !c.optional && !c.ok);
}

export function printDoctorText(env, config) {
  console.log(`Platform: ${env.platform}`);
  console.log(`Config:   ${env.configPath ?? '(using defaults; run "charpipe init" to customize)'}`);
  console.log(
    `Core:     ${env.coreOkCount}/${env.coreTotalCount} ready  |  Detected Agent CLIs: ${
      env.detectedAgents.length ? env.detectedAgents.join(', ') : 'none (manual/IDE agent mode supported)'
    }\n`,
  );
  console.log('Core Pipeline Dependencies:');
  for (const c of env.checks.filter((x) => x.group === 'core')) {
    const tag = c.ok ? 'OK  ' : c.optional ? 'OPT ' : 'MISS';
    console.log(`  [${tag}] ${c.id.padEnd(13)} ${c.output}`);
  }
  console.log('\nAI Agent & MCP Backends (Any Agent Compatible — Codex & Claude are Recommended Presets):');
  for (const c of env.checks.filter((x) => x.group === 'agent')) {
    const tag = c.ok ? 'OK  ' : c.recommended ? 'REC ' : 'OPT ';
    console.log(`  [${tag}] ${c.id.padEnd(13)} ${c.output}`);
  }
  if (env.missingCount > 0) {
    console.log('\nQuick setup:');
    console.log('  Preview install commands:  node bin/charpipe.mjs setup');
    if (env.autoFixableCount > 0) {
      console.log('  Auto-install missing:      node bin/charpipe.mjs setup --yes');
      console.log('  Core tools only (no CLI):  node bin/charpipe.mjs setup --yes --core-only');
    }
  }
  if (!resolveBlender(config)) {
    console.log('\nTip (Blender override):');
    console.log('  macOS:   export BLENDER_BIN=/Applications/Blender.app/Contents/MacOS/Blender');
    console.log('  Windows: $env:BLENDER_BIN="C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe"');
    console.log('  Linux:   export BLENDER_BIN=/usr/bin/blender');
    console.log('  CI:      node bin/charpipe.mjs doctor --ci   # skip Blender requirement');
  }
}

export function runDoctor({ config, configPath, argv }) {
  let opts;
  try {
    opts = parseDoctorArgs(argv);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 2;
  }
  if (opts.help) {
    process.stdout.write(doctorHelp());
    return 0;
  }
  const env = inspectEnvironment(config, configPath);
  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          ...env,
          mode: opts.ci ? 'ci' : 'full',
          requiredMissing: doctorRequiredMissing(env, opts).map((c) => c.id),
        },
        null,
        2,
      ),
    );
  } else {
    printDoctorText(env, config);
  }
  const missing = doctorRequiredMissing(env, opts);
  return missing.length > 0 ? 1 : 0;
}
