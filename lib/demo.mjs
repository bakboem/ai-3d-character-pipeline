/**
 * Zero-cost demo: sample 4-views + character GLB + procedural placeholder idle.
 * Does not require or ship Mixamo animation files.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { REPO_ROOT } from './config.mjs';
import { writePlaceholderIdle } from './placeholder-anim.mjs';
import { inspectGlbSync } from './glb-inspect.mjs';

export async function runDemo() {
  const sampleDir = resolve(REPO_ROOT, 'examples/sample-character');
  const promptFile = resolve(REPO_ROOT, 'prompts/multiview/character_front.md');
  const skeletonGlb = resolve(REPO_ROOT, 'stage4-mixamo/biped_skeleton.glb');
  const characterGlb = resolve(sampleDir, 'sample_ranger.glb');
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
  console.log('  [OK] examples/sample-character/{front,left,back,right}.png + clips.map');
  console.log('  [OK] examples/sample-character/sample_ranger.glb (character bind-pose, no Mixamo clips bundled)');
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

  console.log('\n[Step 5/5] Writing procedural placeholder idle (NOT Mixamo content)...');
  const idleOut = resolve(REPO_ROOT, 'workspace/demo/placeholder_idle.glb');
  mkdirSync(dirname(idleOut), { recursive: true });
  const idle = await writePlaceholderIdle(characterGlb, idleOut);
  console.log(`  [OK] ${idle.clip} ${idle.bytes} bytes → ${idle.out}`);
  console.log('  Mixamo clips are free for use in shipped games, but must not be redistributed');
  console.log('  as standalone animation files. Bake locally, then load with "+ Load Anim".\n');

  console.log('Ready! Run real Stage 2 generation via any MCP agent (auto-detects Claude/Codex/Gemini or use --runner manual):');
  console.log('  node bin/charpipe.mjs tripo mcp --name sample_ranger --input-dir examples/sample-character --out-dir workspace/tripo/sample_ranger --yes');
  console.log('  (Estimated cost: ~130 Tripo credits, ~86s Tripo server time)\n');
  return 0;
}
