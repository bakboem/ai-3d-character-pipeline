#!/usr/bin/env node
/**
 * charpipe — Unified CLI for ai-3d-character-pipeline.
 *
 * Stages:
 *   1. concept   Multi-agent concept/4-view generation (Codex CLI recommended, custom/OpenAI/manual), arm masking & review sheets
 *   2. tripo / meshy   3D generation + rigging via Tripo Studio MCP or Meshy API
 *   3. refine    Blender rigging/weight refinement, sockets & GLB optimization
 *   4. mixamo    GLB->FBX upload prep, download collector, T-to-A baking & preview
 *   5. motion    Animation repair & QA toolkit (grounding, in-place, mirror, wrist...)
 */
import { copyFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { REPO_ROOT, loadConfig, resolveBlender } from '../lib/config.mjs';
import { VALID_CHECK_IDS, inspectEnvironment, runSetupCommand } from '../lib/env.mjs';

const [, , group, sub, ...rest] = process.argv;

function run(cmd, args, extraEnv = {}) {
  const res = spawnSync(cmd, args, {
    stdio: 'inherit',
    env: { ...process.env, ...extraEnv },
  });
  process.exit(res.status ?? 1);
}

function runBlender(scriptRel, scriptArgs, config) {
  const blender = resolveBlender(config);
  if (!blender) {
    console.error('Error: Blender executable not found. Set BLENDER_BIN or configure "blender" in pipeline.config.json.');
    process.exit(1);
  }
  run(blender, ['-b', '--factory-startup', '-P', resolve(REPO_ROOT, scriptRel), '--', ...scriptArgs]);
}

function printHelp() {
  console.log(`charpipe — AI 3D Character & Animation Pipeline CLI

Usage:
  charpipe ui [--port 4173]             Launch local Web Studio (5-stage workbench + Three.js 3D viewer)
  charpipe doctor                       Check core tools (node, python3, blender, basisu) & detected AI agents/MCP hosts
  charpipe setup [--yes] [--core-only]  Show or auto-install missing tools (supports --only <id,...>)
  charpipe demo                         Run a zero-cost end-to-end dry-run using examples/sample-character/
  charpipe init                         Create pipeline.config.json in current directory

  Stage 1 — Concept Generation (Any Agent · Codex CLI Recommended):
    charpipe concept gen [args...]      Generate concept image (--engine codex|custom|openai|manual)
    charpipe concept mask-arms [args]   Auto-mask arms/fists on A-pose front view for back-view ref
    charpipe concept mask-poly [args]   Mask polygon regions with background color
    charpipe concept batch [args...]    Batch-generate multi-view / outfit composites from a JSON spec
    charpipe concept review [args...]   Stitch 4-view images into a review contact sheet

  Stage 2 — 3D Reconstruction & Auto-Rig:
    charpipe tripo mcp [args...]        Run Tripo Studio MCP smart_mesh + Mixamo rig pipeline
    charpipe tripo check <glb...>       Validate raw Tripo GLB (22 Mixamo bones, tris, texture, 0 anims)
    charpipe tripo render <glb> <out>   Render front/back/left check images via Blender
    charpipe meshy gen [args...]       Run Meshy multi-view 3D generation + Mixamo rigging

  Stage 3 — Blender Refinement & GLB Pipeline:
    charpipe refine all [args...]       Run full Stage 3 pipeline (face_rig -> refine -> torso -> process -> align)
    charpipe refine face-rig [args...]  Reposition Neck/Head bones & isolate face weights (Blender)
    charpipe refine body [args...]      Fix +Z orientation, weld UV seams, normalize weights, add sockets (Blender)
    charpipe refine torso [args...]     Clean clavicle/arm weight bleed on neck & chest (Blender)
    charpipe refine arms [args...]      Clean arm-raise shoulder/torso weights (Blender)
    charpipe refine grain [args...]     Inject subtle fabric grain into dark flat textures (Blender)
    charpipe refine process [args...]   Optimize GLB (unlit, simplify, KTX2/BasisU, quantize, meshopt)
    charpipe refine align-feet [args]   Align Foot/ToeBase bind pose to flat-ground standard
    charpipe refine align-bones [args]  Align variant/outfit bone orientations to a base character GLB
    charpipe refine add-root [args...]  Inject Armature -> Root (-90° X) -> Hips layer
    charpipe refine hole-check [args]   Inspect hollow fist through-hole on raw unrigged mesh
    charpipe refine fist-socket [args]  Auto-align socket_hand/socket_grip to fist through-hole
    charpipe refine hand-sockets [args] Copy hand sockets from base character (+ optional fist offset)
    charpipe refine socket-turn [args]  Rotate a hand socket locally
    charpipe refine handle-check [args] Validate weapon handle roundness & grip length

  Stage 4 — Mixamo Upload, Download & Baking:
    charpipe mixamo decode <in> <out>   Decode meshopt/quantized GLB for Blender import
    charpipe mixamo to-fbx <in> <out>   Convert GLB to Mixamo-ready FBX (Blender)
    charpipe mixamo collect [args...]   Collect downloaded Mixamo ZIP/FBX files from inbox
    charpipe mixamo bake [args...]      Batch bake Mixamo FBX animations onto character GLBs & merge
    charpipe mixamo bake-one [args...]  Bake FBX clips onto a single character GLB (Blender)
    charpipe mixamo merge [args...]     Merge baked GLBs into a skeleton-only animation library
    charpipe mixamo preview [args...]   Render side-by-side comparison preview videos

  Stage 5 — Motion Repair & QA:
    charpipe motion foot-ground [args]  Lift sunken feet above ground (Blender)
    charpipe motion body-ground [args]  Lift sunken body/hands above ground (Blender)
    charpipe motion in-place [args...]  Strip horizontal XZ displacement for in-place clips
    charpipe motion mirror [args...]    Mirror clip left<->right (Blender)
    charpipe motion concat [args...]    Concatenate two clips with crossfade & speed control
    charpipe motion take [args...]      Extract selected clips into a new library GLB
    charpipe motion splice [args...]    Splice selected bone tracks from one clip onto another (Blender)
    charpipe motion reverse [args...]   Reverse a clip in a library GLB
    charpipe motion hips-align [args]   Align hips height against a reference clip
    charpipe motion hips-shift [args]   Shift hips vertical offset per prefix
    charpipe motion root-lift [args...] Apply vertical root lift offsets from JSON
    charpipe motion root-up [args...]   Re-zero root vertical floor
    charpipe motion strip-fingers [a]   Remove finger bone animation channels
    charpipe motion aim-pitch [args...] Pitch upper body upward for aim/shoot clips (Blender)
    charpipe motion wrist-twist [args]  Measure wrist twist angles across clips
    charpipe motion twist-clamp [args]  Clamp excessive bone twist angles
    charpipe motion hand-twist [args]   Apply constant bone twist offset
    charpipe motion wrist-turn [args]   Apply wrist turn to a single clip
    charpipe motion wrist-align [args]  Per-clip wrist solver to align weapon socket axis
`);
}

const { config, configPath } = loadConfig();

if (!group || group === '-h' || group === '--help' || group === 'help') {
  printHelp();
  process.exit(0);
}

if (group === 'ui') {
  run('node', [resolve(REPO_ROOT, 'ui/server.mjs'), ...(sub ? [sub, ...rest] : rest)]);
}

if (group === 'init') {
  const target = resolve(process.cwd(), 'pipeline.config.json');
  if (existsSync(target)) {
    console.error(`pipeline.config.json already exists at ${target}`);
    process.exit(1);
  }
  copyFileSync(resolve(REPO_ROOT, 'pipeline.config.example.json'), target);
  console.log(`Created ${target}`);
  process.exit(0);
}

if (group === 'doctor') {
  const env = inspectEnvironment(config, configPath);
  console.log(`Platform: ${env.platform}`);
  console.log(`Config:   ${env.configPath ?? '(using defaults; run "charpipe init" to customize)'}`);
  console.log(`Core:     ${env.coreOkCount}/${env.coreTotalCount} ready  |  Detected Agent CLIs: ${env.detectedAgents.length ? env.detectedAgents.join(', ') : 'none (manual/IDE agent mode supported)'}\n`);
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
  }
  process.exit(0);
}

if (group === 'setup') {
  const setupArgs = [sub, ...rest].filter(Boolean);
  let yes = false;
  let coreOnly = false;
  let onlyIds = [];
  for (let i = 0; i < setupArgs.length; i++) {
    const a = setupArgs[i];
    if (a === '--yes' || a === '-y') {
      yes = true;
    } else if (a === '--core-only') {
      coreOnly = true;
    } else if (a === '--only' && setupArgs[i + 1]) {
      onlyIds = setupArgs[++i]
        .split(',')
        .map((s) => s.trim())
        .filter((s) => VALID_CHECK_IDS.has(s));
    } else if (a.startsWith('--only=')) {
      onlyIds = a
        .slice('--only='.length)
        .split(',')
        .map((s) => s.trim())
        .filter((s) => VALID_CHECK_IDS.has(s));
    }
  }
  process.exit(runSetupCommand({ yes, onlyIds, coreOnly, config, configPath }));
}

if (group === 'demo') {
  const sampleDir = resolve(REPO_ROOT, 'examples/sample-character');
  const promptFile = resolve(REPO_ROOT, 'prompts/multiview/character_front.md');
  const skeletonGlb = resolve(REPO_ROOT, 'stage4-mixamo/biped_skeleton.glb');
  console.log('=== charpipe demo — Zero-Cost End-to-End Dry-Run ===\n');

  console.log('[Step 1/4] Checking bundled sample character & canonical skeleton...');
  for (const rel of ['front.png', 'left.png', 'back.png', 'right.png', 'clips.map', 'sample_ranger.glb', 'sample_ranger_motion.glb']) {
    const p = resolve(sampleDir, rel);
    if (!existsSync(p)) {
      console.error(`Missing sample file: ${p}`);
      process.exit(1);
    }
  }
  if (!existsSync(skeletonGlb)) {
    console.error(`Missing skeleton: ${skeletonGlb}`);
    process.exit(1);
  }
  console.log('  [OK] examples/sample-character/{front,left,back,right}.png + clips.map');
  console.log('  [OK] examples/sample-character/sample_ranger.glb + sample_ranger_motion.glb (3D + motion preview)');
  console.log('  [OK] stage4-mixamo/biped_skeleton.glb (24-node Mixamo hierarchy)\n');

  console.log('[Step 2/4] Stage 1 dry-run (Concept generation plan — 0 quota spent)...');
  const r1 = spawnSync('node', [
    resolve(REPO_ROOT, 'stage1-concept/concept.ts'),
    '--prompt', promptFile,
    '--out', resolve(REPO_ROOT, 'workspace/demo/front.png'),
  ], { stdio: 'inherit' });
  if (r1.status !== 0) process.exit(r1.status ?? 1);

  console.log('\n[Step 3/4] Stage 2 dry-run (Tripo Studio MCP plan — 0 credits spent)...');
  const r2 = spawnSync('python3', [
    resolve(REPO_ROOT, 'stage2-tripo/tripo_mcp_pipeline.py'),
    '--name', 'sample_ranger',
    '--input-dir', sampleDir,
    '--out-dir', resolve(REPO_ROOT, 'workspace/demo/tripo'),
  ], { stdio: 'inherit' });
  if (r2.status !== 0) process.exit(r2.status ?? 1);

  console.log('\n[Step 4/4] Ready! Run real Stage 2 generation via any MCP agent (auto-detects Claude/Codex/Gemini or use --runner manual):');
  console.log('  node bin/charpipe.mjs tripo mcp --name sample_ranger --input-dir examples/sample-character --out-dir workspace/tripo/sample_ranger --yes');
  console.log('  (Estimated cost: ~130 Tripo credits, ~86s Tripo server time)\n');
  process.exit(0);
}

const blenderEnv = resolveBlender(config) ? { BLENDER_BIN: resolveBlender(config) } : {};

switch (group) {
  case 'concept':
    if (sub === 'gen') run('node', [resolve(REPO_ROOT, 'stage1-concept/concept.ts'), ...rest]);
    if (sub === 'mask-arms') runBlender('stage1-concept/mask_arms.py', rest, config);
    if (sub === 'mask-poly') runBlender('stage1-concept/mask_poly.py', rest, config);
    if (sub === 'batch') run('python3', [resolve(REPO_ROOT, 'stage1-concept/batch_views.py'), ...rest], blenderEnv);
    if (sub === 'review') run('python3', [resolve(REPO_ROOT, 'stage1-concept/review_sheet.py'), ...rest]);
    break;

  case 'tripo':
    if (sub === 'mcp') run('python3', [resolve(REPO_ROOT, 'stage2-tripo/tripo_mcp_pipeline.py'), ...rest]);
    if (sub === 'check') run('python3', [resolve(REPO_ROOT, 'stage2-tripo/check_glb.py'), ...rest]);
    if (sub === 'render') runBlender('stage2-tripo/render_views.py', rest, config);
    break;

  case 'meshy':
    if (sub === 'gen') run('python3', [resolve(REPO_ROOT, 'stage2-meshy/meshy_pipeline.py'), ...rest]);
    break;

  case 'refine':
    if (sub === 'all') run('python3', [resolve(REPO_ROOT, 'stage3-refine/refine_pipeline.py'), ...rest], blenderEnv);
    if (sub === 'face-rig') runBlender('stage3-refine/blender/face_rig.py', rest, config);
    if (sub === 'body') runBlender('stage3-refine/blender/refine_body.py', rest, config);
    if (sub === 'torso') runBlender('stage3-refine/blender/torso_weights.py', rest, config);
    if (sub === 'arms') runBlender('stage3-refine/blender/arm_weights.py', rest, config);
    if (sub === 'grain') runBlender('stage3-refine/blender/texture_grain.py', rest, config);
    if (sub === 'process') run('node', [resolve(REPO_ROOT, 'stage3-refine/glb/process.ts'), ...rest]);
    if (sub === 'align-feet') run('node', [resolve(REPO_ROOT, 'stage3-refine/glb/align_feet.ts'), ...rest]);
    if (sub === 'align-bones') run('node', [resolve(REPO_ROOT, 'stage3-refine/glb/align_bones.ts'), ...rest]);
    if (sub === 'add-root') run('node', [resolve(REPO_ROOT, 'stage3-refine/glb/add_root.ts'), ...rest]);
    if (sub === 'hole-check') run('node', [resolve(REPO_ROOT, 'stage3-refine/glb/hole_check.ts'), ...rest]);
    if (sub === 'fist-socket') run('node', [resolve(REPO_ROOT, 'stage3-refine/glb/fist_socket.ts'), ...rest]);
    if (sub === 'hand-sockets') run('node', [resolve(REPO_ROOT, 'stage3-refine/glb/set_hand_sockets.ts'), ...rest]);
    if (sub === 'socket-turn') run('node', [resolve(REPO_ROOT, 'stage3-refine/glb/socket_turn.ts'), ...rest]);
    if (sub === 'handle-check') run('node', [resolve(REPO_ROOT, 'stage3-refine/glb/handle_check.ts'), ...rest]);
    break;

  case 'mixamo':
    if (sub === 'decode') run('node', [resolve(REPO_ROOT, 'stage4-mixamo/decode_glb.mjs'), ...rest]);
    if (sub === 'to-fbx') runBlender('stage4-mixamo/glb2fbx.py', rest, config);
    if (sub === 'collect') run('python3', [resolve(REPO_ROOT, 'stage4-mixamo/collect_downloads.py'), ...rest]);
    if (sub === 'bake') run('bash', [resolve(REPO_ROOT, 'stage4-mixamo/bake_library.sh'), ...rest], blenderEnv);
    if (sub === 'bake-one') runBlender('stage4-mixamo/mixamo_char_bake.py', rest, config);
    if (sub === 'merge') run('node', [resolve(REPO_ROOT, 'stage4-mixamo/mixamo_char_merge.mjs'), ...rest]);
    if (sub === 'preview') run('bash', [resolve(REPO_ROOT, 'stage4-mixamo/preview/preview_videos.sh'), ...rest], blenderEnv);
    break;

  case 'motion':
    if (sub === 'foot-ground') runBlender('stage5-motion-repair/foot_ground.py', rest, config);
    if (sub === 'body-ground') runBlender('stage5-motion-repair/body_ground.py', rest, config);
    if (sub === 'in-place') run('node', [resolve(REPO_ROOT, 'stage5-motion-repair/clip_in_place.mjs'), ...rest]);
    if (sub === 'mirror') runBlender('stage5-motion-repair/clip_mirror.py', rest, config);
    if (sub === 'concat') run('node', [resolve(REPO_ROOT, 'stage5-motion-repair/clip_concat.mjs'), ...rest]);
    if (sub === 'take') run('node', [resolve(REPO_ROOT, 'stage5-motion-repair/clip_take.mjs'), ...rest]);
    if (sub === 'splice') runBlender('stage5-motion-repair/clip_splice.py', rest, config);
    if (sub === 'reverse') run('node', [resolve(REPO_ROOT, 'stage5-motion-repair/clip_reverse.mjs'), ...rest]);
    if (sub === 'hips-align') run('node', [resolve(REPO_ROOT, 'stage5-motion-repair/hips_align.mjs'), ...rest]);
    if (sub === 'hips-shift') run('node', [resolve(REPO_ROOT, 'stage5-motion-repair/hips_shift.mjs'), ...rest]);
    if (sub === 'root-lift') run('node', [resolve(REPO_ROOT, 'stage5-motion-repair/root_lift.mjs'), ...rest]);
    if (sub === 'root-up') run('node', [resolve(REPO_ROOT, 'stage5-motion-repair/root_up.mjs'), ...rest]);
    if (sub === 'strip-fingers') run('node', [resolve(REPO_ROOT, 'stage5-motion-repair/strip_fingers.mjs'), ...rest]);
    if (sub === 'aim-pitch') runBlender('stage5-motion-repair/aim_pitch.py', rest, config);
    if (sub === 'wrist-twist') run('node', [resolve(REPO_ROOT, 'stage5-motion-repair/wrist_twist.mjs'), ...rest]);
    if (sub === 'twist-clamp') run('node', [resolve(REPO_ROOT, 'stage5-motion-repair/twist_clamp.mjs'), ...rest]);
    if (sub === 'hand-twist') run('node', [resolve(REPO_ROOT, 'stage5-motion-repair/hand_twist.mjs'), ...rest]);
    if (sub === 'wrist-turn') run('node', [resolve(REPO_ROOT, 'stage5-motion-repair/clip_wrist_turn.mjs'), ...rest]);
    if (sub === 'wrist-align') run('node', [resolve(REPO_ROOT, 'stage5-motion-repair/socket_wrist_align.ts'), ...rest]);
    break;
}

console.error(`Unknown command: charpipe ${group}${sub ? ' ' + sub : ''}`);
console.error('Run "charpipe --help" to see all available commands.');
process.exit(2);
