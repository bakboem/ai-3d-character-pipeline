/**
 * `charpipe run --name <char> --from <stage> --to <stage>`
 *
 * Default is dry-run. Paid steps (Stage 1 --yes / Stage 2 Tripo credits) never
 * auto-execute; Mixamo upload/download is always a HUMAN_GATE.
 */
import { mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { REPO_ROOT } from './config.mjs';
import { inspectEnvironment } from './env.mjs';
import { buildMixamoGate, printHumanGate } from './human-gate.mjs';
import { normalizeStage, readStatus, setStage, stageRange, writeStatus } from './status.mjs';

const PAID_STAGES = new Set(['concept', 'tripo']);

function parseRunArgs(argv) {
  const opts = {
    name: '',
    from: 'concept',
    to: 'motion',
    yes: false,
    confirmPaid: false,
    json: false,
    help: false,
    engine: 'manual',
    runner: 'manual',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--yes' || a === '-y') opts.yes = true;
    else if (a === '--confirm-paid') opts.confirmPaid = true;
    else if (a === '--name' && argv[i + 1]) opts.name = next();
    else if (a.startsWith('--name=')) opts.name = a.slice('--name='.length);
    else if (a === '--from' && argv[i + 1]) opts.from = next();
    else if (a.startsWith('--from=')) opts.from = a.slice('--from='.length);
    else if (a === '--to' && argv[i + 1]) opts.to = next();
    else if (a.startsWith('--to=')) opts.to = a.slice('--to='.length);
    else if (a === '--engine' && argv[i + 1]) opts.engine = next();
    else if (a === '--runner' && argv[i + 1]) opts.runner = next();
    else if (a.startsWith('-')) throw new Error(`Unknown run flag: ${a}`);
    else if (!opts.name) opts.name = a;
  }
  return opts;
}

export function runHelp() {
  return `charpipe run — Orchestrate stages for one character (default: dry-run)

Usage:
  charpipe run --name <character> [--from concept] [--to motion] [--json]
               [--yes --confirm-paid]

Stages: concept → tripo → refine → mixamo → motion

Safety:
  - Default is dry-run (prints the plan, writes workspace/<name>/status.json).
  - Paid stages (concept --yes, tripo MCP) NEVER auto-execute unless you pass
    BOTH --yes AND --confirm-paid. Agents must not add these flags on their own.
  - Stage 4 Mixamo upload / Auto-Rigger / download is a HUMAN_GATE. The runner
    stops and writes machine-readable status; resume after the human finishes.

Examples:
  charpipe run --name hero_01
  charpipe run --name hero_01 --from refine --to refine
  charpipe run --name hero_01 --from concept --to tripo --json
`;
}

function planLines(name, stage) {
  const conceptDir = `workspace/concepts/${name}`;
  const tripoDir = `workspace/tripo/${name}`;
  const model = `workspace/models/${name}.glb`;
  const fbx = `workspace/mixamo/upload/${name}.fbx`;
  switch (stage) {
    case 'concept':
      return {
        paid: true,
        outputs: [`${conceptDir}/front.png`, `${conceptDir}/left.png`, `${conceptDir}/back.png`, `${conceptDir}/right.png`],
        commands: [
          `node bin/charpipe.mjs concept gen --engine manual --prompt prompts/multiview/character_front.md --out ${conceptDir}/front.png`,
          `node bin/charpipe.mjs concept mask-arms (after front.png exists; requires Blender)`,
          `node bin/charpipe.mjs concept gen --engine manual --prompt prompts/multiview/character_left.md --out ${conceptDir}/left.png`,
          `node bin/charpipe.mjs concept gen --engine manual --prompt prompts/multiview/character_back.md --out ${conceptDir}/back.png`,
          `node bin/charpipe.mjs concept gen --engine manual --prompt prompts/multiview/character_right.md --out ${conceptDir}/right.png`,
        ],
        notes: 'HUMAN review of 4 views. Do not pass --yes unless the user explicitly approved a paid/quota generation.',
      };
    case 'tripo':
      return {
        paid: true,
        outputs: [`${tripoDir}/output/${name}_rig.glb`],
        commands: [
          `node bin/charpipe.mjs tripo mcp --runner manual --name ${name} --input-dir ${conceptDir} --out-dir ${tripoDir}`,
        ],
        notes: '~130 Tripo credits if executed. Dry-run / --runner manual prints the MCP handoff. Never add --yes silently.',
      };
    case 'refine':
      return {
        paid: false,
        outputs: [model],
        commands: [
          `node bin/charpipe.mjs refine all --in ${tripoDir}/output/${name}_rig.glb --out ${model}`,
        ],
        notes: 'Local & free. Requires Blender. Then: charpipe qa workspace/models/<name>.glb',
      };
    case 'mixamo':
      return {
        paid: false,
        outputs: [fbx, `workspace/animations/${name}.glb`],
        commands: [
          `node bin/charpipe.mjs mixamo decode ${model} workspace/mixamo/upload/${name}_dec.glb`,
          `node bin/charpipe.mjs mixamo to-fbx workspace/mixamo/upload/${name}_dec.glb ${fbx}`,
          `node bin/charpipe.mjs mixamo gate --name ${name}`,
        ],
        notes: 'HUMAN_GATE: upload FBX on mixamo.com, Auto-Rigger, manual download into workspace/mixamo/_inbox. Do not batch-download via unofficial APIs unless the user accepts the ToS risk.',
      };
    case 'motion':
      return {
        paid: false,
        outputs: [`workspace/animations/${name}.glb`],
        commands: [
          `node bin/charpipe.mjs motion --help`,
          `node bin/charpipe.mjs qa --expect-anims workspace/animations/${name}.glb`,
        ],
        notes: 'Local repair tools. Run only on locally baked libraries, never on redistributed Mixamo files.',
      };
    default:
      return { paid: false, outputs: [], commands: [], notes: '' };
  }
}

function dryExecute(stage, plan) {
  for (const cmd of plan.commands) {
    // Only run built-in dry-run CLIs that print a plan with no side effects.
    if (stage === 'concept' && cmd.includes('concept gen')) {
      const parts = cmd.split(' ').filter(Boolean);
      const idx = parts.indexOf('bin/charpipe.mjs');
      const args = parts.slice(idx + 1);
      spawnSync(process.execPath, [resolve(REPO_ROOT, 'bin/charpipe.mjs'), ...args], { stdio: 'inherit' });
    }
    if (stage === 'tripo' && cmd.includes('tripo mcp')) {
      const parts = cmd.split(' ').filter(Boolean);
      const idx = parts.indexOf('bin/charpipe.mjs');
      const args = parts.slice(idx + 1);
      spawnSync(process.execPath, [resolve(REPO_ROOT, 'bin/charpipe.mjs'), ...args], { stdio: 'inherit' });
    }
  }
}

export function runPipeline({ config, configPath, argv }) {
  let opts;
  try {
    opts = parseRunArgs(argv);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 2;
  }
  if (opts.help || !opts.name) {
    process.stdout.write(runHelp());
    return opts.help ? 0 : 2;
  }

  const from = normalizeStage(opts.from);
  const to = normalizeStage(opts.to);
  const stages = stageRange(from, to);
  const workspaceRoot = resolve(REPO_ROOT, 'workspace');
  mkdirSync(resolve(workspaceRoot, opts.name), { recursive: true });

  const status = readStatus(opts.name, workspaceRoot);
  status.from = from;
  status.to = to;
  status.dry_run = !(opts.yes && opts.confirmPaid);
  status.name = opts.name;

  const env = inspectEnvironment(config, configPath);
  const blenderOk = env.checks.find((c) => c.id === 'blender')?.ok;

  console.log(`=== charpipe run — ${opts.name}  [${from} → ${to}] ===`);
  console.log(`Mode: ${status.dry_run ? 'DRY-RUN (default; paid steps will not execute)' : 'EXECUTE (user confirmed paid steps)'}`);
  console.log(`Status: workspace/${opts.name}/status.json\n`);

  let blocked = false;
  let exitCode = 0;

  for (const id of stages) {
    const plan = planLines(opts.name, id);
    const wantsPaid = PAID_STAGES.has(id);
    let state = 'planned';
    let error = null;

    if (blocked) {
      state = 'skipped';
    } else if (id === 'mixamo') {
      state = 'HUMAN_GATE';
    } else if ((id === 'refine' || id === 'mixamo') && !blenderOk) {
      state = 'blocked';
      error = 'Blender not found (required for this stage)';
    } else if (wantsPaid && !(opts.yes && opts.confirmPaid)) {
      state = 'dry-run';
    } else if (wantsPaid && opts.yes && opts.confirmPaid) {
      state = 'blocked';
      error = 'Refusing to auto-spend credits from charpipe run. Run the stage command yourself after the user confirms.';
    }

    const gate = id === 'mixamo' ? buildMixamoGate(opts.name) : null;
    setStage(status, id, {
      state,
      paid: plan.paid,
      outputs: plan.outputs,
      notes: plan.notes,
      commands: plan.commands,
      error,
      human_gate: gate,
    });

    console.log(`-- Stage ${id} [${state}]${plan.paid ? ' PAID' : ''}`);
    for (const cmd of plan.commands) console.log(`   $ ${cmd}`);
    if (plan.notes) console.log(`   note: ${plan.notes}`);
    if (error) console.log(`   error: ${error}`);

    if (id === 'mixamo' && gate) {
      printHumanGate(gate);
      blocked = true;
    }

    if (state === 'dry-run') {
      dryExecute(id, plan);
    }
    if (state === 'blocked') exitCode = 1;
  }

  const file = writeStatus(status, workspaceRoot);
  if (opts.json) {
    console.log(JSON.stringify({ status_file: file, status }, null, 2));
  } else {
    console.log(`\nWrote ${file}`);
  }
  return exitCode;
}

export { parseRunArgs };
