/**
 * Zero-cost demo: sample 4-views + character GLB.
 * Prefers bundled `sample_ranger_motion.glb` when present; otherwise writes a
 * procedural placeholder idle (not Mixamo content).
 */
import { existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { REPO_ROOT } from './config.mjs';
import { writePlaceholderIdle } from './placeholder-anim.mjs';
import { inspectGlbSync } from './glb-inspect.mjs';

export const SAMPLE_MOTION_REL = 'examples/sample-character/sample_ranger_motion.glb';

/** Prefer the bundled Mixamo sample library; fall back to a procedural idle. */
export function pickDemoMotion(anims = []) {
  return (
    anims.find((a) => a.name === SAMPLE_MOTION_REL) ??
    anims.find((a) => /placeholder_idle/i.test(a.name ?? '')) ??
    anims.find((a) => String(a.name ?? '').startsWith('workspace/')) ??
    anims[0] ??
    null
  );
}

export async function runDemo() {
  const sampleDir = resolve(REPO_ROOT, 'examples/sample-character');
  const promptFile = resolve(REPO_ROOT, 'prompts/multiview/character_front.md');
  const skeletonGlb = resolve(REPO_ROOT, 'stage4-mixamo/biped_skeleton.glb');
  const characterGlb = resolve(sampleDir, 'sample_ranger.glb');
  const motionGlb = resolve(sampleDir, 'sample_ranger_motion.glb');
  console.log('=== charpipe demo — Zero-Cost End-to-End Dry-Run ===\n');

  console.log('[Step 1/5] Checking bundled sample character & canonical skeleton...');
  for (const rel of ['front.png', 'left.png', 'back.png', 'right.png', 'clips.map', 'sample_ranger.glb']) {
    const p = resolve(sampleDir, rel);
    if (!existsSync(p)) {
      console.error(`Missing sample file: ${p}`);
      return 1;
    }
  }
  if (!existsSync(skeletonGlb)) {
    console.error(`Missing skeleton: ${skeletonGlb}`);
    return 1;
  }
  const hasBundledMotion = existsSync(motionGlb);
  console.log('  [OK] examples/sample-character/{front,left,back,right}.png + clips.map');
  console.log('  [OK] examples/sample-character/sample_ranger.glb (character bind-pose)');
  if (hasBundledMotion) {
    const clips = inspectGlbSync(motionGlb, { expectAnims: true, allowUnrigged: true, maxTris: 1_000_000 });
    console.log(`  [OK] examples/sample-character/sample_ranger_motion.glb (${clips.animations} Mixamo-baked demo clips)`);
  } else {
    console.log('  [—] sample_ranger_motion.glb not present; demo will use a procedural placeholder idle');
  }
  console.log('  [OK] stage4-mixamo/biped_skeleton.glb (24-node Mixamo hierarchy)\n');

  console.log('[Step 2/5] Stage 1 dry-run (Concept generation plan — 0 quota spent)...');
  const r1 = spawnSync(
    process.execPath,
    [resolve(REPO_ROOT, 'stage1-concept/concept.ts'), '--prompt', promptFile, '--out', resolve(REPO_ROOT, 'workspace/demo/front.png')],
    { stdio: 'inherit' },
  );
  if (r1.status !== 0) return r1.status ?? 1;

  console.log('\n[Step 3/5] Stage 2 dry-run (Tripo Studio MCP plan — 0 credits spent)...');
  const r2 = spawnSync(
    'python3',
    [
      resolve(REPO_ROOT, 'stage2-tripo/tripo_mcp_pipeline.py'),
      '--name',
      'sample_ranger',
      '--input-dir',
      sampleDir,
      '--out-dir',
      resolve(REPO_ROOT, 'workspace/demo/tripo'),
    ],
    { stdio: 'inherit' },
  );
  if (r2.status !== 0) return r2.status ?? 1;

  console.log('\n[Step 4/5] QA official sample character GLB (sockets allowed, 0 Mixamo clips)...');
  const qa = inspectGlbSync(characterGlb);
  console.log(`  [${qa.pass ? 'PASS' : 'FAIL'}] tris=${qa.triangles} bones=${qa.bones} sockets=${qa.sockets.length} anims=${qa.animations}`);
  if (!qa.pass) {
    for (const reason of qa.reasons) console.log(`         ${reason}`);
    return 1;
  }

  if (hasBundledMotion) {
    console.log('\n[Step 5/5] Using bundled Mixamo sample motion library (local demo only)...');
    console.log('  [OK] examples/sample-character/sample_ranger_motion.glb');
    console.log('  Mixamo source: clips baked from Mixamo packs via clips.map. Fine for this repo\'s');
    console.log('  local demo / Studio; do not treat the file as a redistributable Mixamo asset pack.\n');
  } else {
    console.log('\n[Step 5/5] Writing procedural placeholder idle (NOT Mixamo content)...');
    const idleOut = resolve(REPO_ROOT, 'workspace/demo/placeholder_idle.glb');
    mkdirSync(dirname(idleOut), { recursive: true });
    const idle = await writePlaceholderIdle(characterGlb, idleOut);
    console.log(`  [OK] ${idle.clip} ${idle.bytes} bytes → ${idle.out}`);
    console.log('  Bundled sample_ranger_motion.glb is missing. Bake Mixamo locally or restore the sample.\n');
  }

  console.log('Ready! Run real Stage 2 generation via any MCP agent (auto-detects Claude/Codex/Gemini or use --runner manual):');
  console.log('  node bin/charpipe.mjs tripo mcp --name sample_ranger --input-dir examples/sample-character --out-dir workspace/tripo/sample_ranger --yes');
  console.log('  (Estimated cost: ~130 Tripo credits, ~86s Tripo server time)\n');
  return 0;
}
