/**
 * Public wrapper for Stage 5 motion-repair tools.
 *
 * Existing scripts keep their original CLIs. This catalog adds unified
 * `--help`, `--json` summaries, and exit codes (0 ok, 1 fail, 2 usage)
 * via `charpipe motion <tool>`.
 */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { REPO_ROOT } from './config.mjs';

export const MOTION_TOOLS = {
  'foot-ground': {
    runtime: 'blender',
    script: 'stage5-motion-repair/foot_ground.py',
    usage: 'charpipe motion foot-ground --in <bake.glb> --out <out.glb> [--clips a,b] [--clear 0] [--tol 0.005]',
    summary: 'Lift sunken feet above ground (Blender IK).',
  },
  'body-ground': {
    runtime: 'blender',
    script: 'stage5-motion-repair/body_ground.py',
    usage: 'charpipe motion body-ground --in <bake.glb> --out <out.glb> [blender args]',
    summary: 'Lift sunken body/hands above ground (Blender).',
  },
  'in-place': {
    runtime: 'node',
    script: 'stage5-motion-repair/clip_in_place.mjs',
    usage: 'charpipe motion in-place <lib.glb> <clip>[,<clip>…] [--dry]',
    summary: 'Strip horizontal XZ displacement for in-place clips.',
  },
  mirror: {
    runtime: 'blender',
    script: 'stage5-motion-repair/clip_mirror.py',
    usage: 'charpipe motion mirror --in <glb> --out <glb>',
    summary: 'Mirror clip left↔right (Blender).',
  },
  concat: {
    runtime: 'node',
    script: 'stage5-motion-repair/clip_concat.mjs',
    usage: 'charpipe motion concat <lib.glb> <out.glb> <new>=<a>+<b>[@overlap[/rate]]',
    summary: 'Concatenate two clips with crossfade & speed control.',
  },
  take: {
    runtime: 'node',
    script: 'stage5-motion-repair/clip_take.mjs',
    usage: 'charpipe motion take <src.glb> <dst.glb> <clip,clip>',
    summary: 'Extract selected clips into a new library GLB.',
  },
  splice: {
    runtime: 'blender',
    script: 'stage5-motion-repair/clip_splice.py',
    usage: 'charpipe motion splice --in <glb> --out <glb> [blender args]',
    summary: 'Splice selected bone tracks from one clip onto another (Blender).',
  },
  reverse: {
    runtime: 'node',
    script: 'stage5-motion-repair/clip_reverse.mjs',
    usage: 'charpipe motion reverse <lib.glb> <src> <dst>',
    summary: 'Reverse a clip in a library GLB.',
  },
  'hips-align': {
    runtime: 'node',
    script: 'stage5-motion-repair/hips_align.mjs',
    usage: 'charpipe motion hips-align <lib.glb> <refDir> <prefix> <refPrefix>',
    summary: 'Align hips height against a reference clip.',
  },
  'hips-shift': {
    runtime: 'node',
    script: 'stage5-motion-repair/hips_shift.mjs',
    usage: 'charpipe motion hips-shift <lib.glb> <prefix> <json>',
    summary: 'Shift hips vertical offset per prefix.',
  },
  'root-lift': {
    runtime: 'node',
    script: 'stage5-motion-repair/root_lift.mjs',
    usage: 'charpipe motion root-lift <lib.glb> <json>',
    summary: 'Apply vertical root lift offsets from JSON.',
  },
  'root-up': {
    runtime: 'node',
    script: 'stage5-motion-repair/root_up.mjs',
    usage: 'charpipe motion root-up <lib.glb> <clips>',
    summary: 'Re-zero root vertical floor.',
  },
  'strip-fingers': {
    runtime: 'node',
    script: 'stage5-motion-repair/strip_fingers.mjs',
    usage: 'charpipe motion strip-fingers <lib.glb> [...]',
    summary: 'Remove finger bone animation channels.',
  },
  'aim-pitch': {
    runtime: 'blender',
    script: 'stage5-motion-repair/aim_pitch.py',
    usage: 'charpipe motion aim-pitch --in <glb> --out <glb> [blender args]',
    summary: 'Pitch upper body upward for aim/shoot clips (Blender).',
  },
  'wrist-twist': {
    runtime: 'node',
    script: 'stage5-motion-repair/wrist_twist.mjs',
    usage: 'charpipe motion wrist-twist <model.glb> <lib.glb> [...]',
    summary: 'Measure wrist twist angles across clips.',
  },
  'twist-clamp': {
    runtime: 'node',
    script: 'stage5-motion-repair/twist_clamp.mjs',
    usage: 'charpipe motion twist-clamp <model.glb> <lib.glb> <maxDeg> [...]',
    summary: 'Clamp excessive bone twist angles.',
  },
  'hand-twist': {
    runtime: 'node',
    script: 'stage5-motion-repair/hand_twist.mjs',
    usage: 'charpipe motion hand-twist <lib.glb> <bone> <deg>',
    summary: 'Apply constant bone twist offset.',
  },
  'wrist-turn': {
    runtime: 'node',
    script: 'stage5-motion-repair/clip_wrist_turn.mjs',
    usage: 'charpipe motion wrist-turn <lib.glb> <clip> <bone> <quat>',
    summary: 'Apply wrist turn to a single clip.',
  },
  'wrist-align': {
    runtime: 'node',
    script: 'stage5-motion-repair/socket_wrist_align.ts',
    usage: 'charpipe motion wrist-align --model <model.glb> --lib <lib.glb> --out <out.glb> --clips \'<JSON>\'',
    summary: 'Per-clip wrist solver to align weapon socket axis.',
  },
};

export function motionHelp(tool) {
  if (tool && MOTION_TOOLS[tool]) {
    const t = MOTION_TOOLS[tool];
    return `charpipe motion ${tool} — ${t.summary}

Usage:
  ${t.usage}

Runtime: ${t.runtime}
Script:  ${t.script}

Flags added by the wrapper (do not pass them through to Blender-only tools):
  --help    This message
  --json    Print {ok, tool, exitCode, stdout, stderr} after the tool exits
`;
  }
  const lines = Object.entries(MOTION_TOOLS)
    .map(([id, t]) => `  ${id.padEnd(14)} ${t.summary}`)
    .join('\n');
  return `charpipe motion — Stage 5 motion repair toolkit

Usage:
  charpipe motion <tool> [--help] [--json] [tool args...]

Tools:
${lines}

Exit codes: 0 success, 1 tool failure, 2 usage error
`;
}

export function splitMotionFlags(args) {
  const passthrough = [];
  const flags = { json: false, help: false };
  for (const a of args) {
    if (a === '--json') flags.json = true;
    else if (a === '--help' || a === '-h') flags.help = true;
    else passthrough.push(a);
  }
  return { passthrough, flags };
}

export function spawnMotionTool(tool, passthrough, { blenderBin, blenderEnv = {} } = {}) {
  const spec = MOTION_TOOLS[tool];
  if (!spec) return { status: 2, stdout: '', stderr: `Unknown motion tool: ${tool}\n` };
  const script = resolve(REPO_ROOT, spec.script);
  let cmd;
  let argv;
  if (spec.runtime === 'blender') {
    if (!blenderBin) {
      return {
        status: 1,
        stdout: '',
        stderr: 'Error: Blender executable not found. Set BLENDER_BIN or configure "blender" in pipeline.config.json.\n',
      };
    }
    cmd = blenderBin;
    argv = ['-b', '--factory-startup', '-P', script, '--', ...passthrough];
  } else {
    cmd = process.execPath;
    argv = [script, ...passthrough];
  }
  const res = spawnSync(cmd, argv, {
    encoding: 'utf-8',
    env: { ...process.env, ...blenderEnv },
  });
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
    error: res.error ? res.error.message : null,
  };
}

export function runMotionTool(tool, args, ctx) {
  if (!tool || tool === 'help' || tool === '--help' || tool === '-h') {
    process.stdout.write(motionHelp());
    return 0;
  }
  if (!MOTION_TOOLS[tool]) {
    console.error(`Unknown motion tool: ${tool}`);
    process.stderr.write(motionHelp());
    return 2;
  }
  const { passthrough, flags } = splitMotionFlags(args);
  if (flags.help) {
    process.stdout.write(motionHelp(tool));
    return 0;
  }
  const result = spawnMotionTool(tool, passthrough, ctx);
  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          ok: result.status === 0,
          tool,
          exitCode: result.status,
          stdout: result.stdout,
          stderr: result.stderr,
          error: result.error,
        },
        null,
        2,
      ),
    );
  } else {
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    if (result.error) console.error(result.error);
  }
  if (result.status === 2) return 2;
  return result.status === 0 ? 0 : 1;
}
