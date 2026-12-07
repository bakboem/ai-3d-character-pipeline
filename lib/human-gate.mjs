/**
 * Mixamo upload / Auto-Rig / download is a HUMAN_GATE: the machine prepares
 * FBX, then pauses for a logged-in mixamo.com session. Status is written to
 * workspace/<name>/status.json so agents can poll without guessing.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { REPO_ROOT } from './config.mjs';
import { readStatus, setStage, writeStatus } from './status.mjs';

export const MIXAMO_GATE_ID = 'mixamo_upload_download';

export function mixamoChecklist(name) {
  return [
    {
      id: 'export_fbx',
      human: false,
      instruction: `charpipe mixamo decode workspace/models/${name}.glb workspace/mixamo/upload/${name}_dec.glb && charpipe mixamo to-fbx workspace/mixamo/upload/${name}_dec.glb workspace/mixamo/upload/${name}.fbx`,
    },
    {
      id: 'upload_autorigger',
      human: true,
      instruction: `Open https://www.mixamo.com (logged in). Upload workspace/mixamo/upload/${name}.fbx, run Auto-Rigger, keep the character name "${name}".`,
    },
    {
      id: 'download_clips',
      human: true,
      instruction:
        'DEFAULT: download MotionPacks / clips with the Mixamo website "Download" button into workspace/mixamo/_inbox. OPTIONAL advanced: paste stage4-mixamo/mixamo_page.js in DevTools — this uses unofficial export APIs and may violate Mixamo/Adobe terms; use at your own risk.',
    },
    {
      id: 'collect_bake',
      human: false,
      instruction: `charpipe mixamo collect --inbox workspace/mixamo/_inbox --out workspace/mixamo/raw --char ${name} && charpipe mixamo bake --map examples/sample-character/clips.map --out workspace/animations/${name}.glb --models-dir workspace/models --mixamo-dir workspace/mixamo/raw --chars "${name}"`,
    },
  ];
}

export function printHumanGate(gate) {
  console.log(`HUMAN_GATE id=${gate.id} status=${gate.status}`);
  console.log(`HUMAN_GATE blocking=${gate.blocking ? 'true' : 'false'}`);
  console.log(`HUMAN_GATE resume=${gate.resume.join(' ')}`);
  console.log('\nChecklist:');
  for (const item of gate.checklist) {
    const who = item.human ? 'HUMAN' : 'MACHINE';
    const done = item.done ? 'done' : 'todo';
    console.log(`  [${done}] [${who}] ${item.id}: ${item.instruction}`);
  }
}

export function buildMixamoGate(name, { complete = false } = {}) {
  const checklist = mixamoChecklist(name).map((item) => ({
    ...item,
    done: complete ? true : !item.human && item.id === 'export_fbx' ? existsSync(resolve(REPO_ROOT, 'workspace/mixamo/upload', `${name}.fbx`)) : false,
  }));
  return {
    id: MIXAMO_GATE_ID,
    blocking: !complete,
    status: complete ? 'cleared' : 'waiting',
    checklist,
    resume: ['node', 'bin/charpipe.mjs', 'mixamo', 'gate', '--name', name, '--complete'],
    terms_notice:
      'Mixamo animations may be used in shipped games. Do not publicly redistribute standalone Mixamo animation files. The optional mixamo_page.js helper calls unofficial export endpoints; the supported path is manual download from mixamo.com.',
  };
}

export function runMixamoGate({ name, complete = false, json = false, workspaceRoot }) {
  if (!name) {
    console.error('Usage: charpipe mixamo gate --name <character> [--complete] [--json]');
    return 2;
  }
  const status = readStatus(name, workspaceRoot);
  const gate = buildMixamoGate(name, { complete });
  setStage(status, 'mixamo', {
    state: complete ? 'done' : 'HUMAN_GATE',
    human_gate: gate,
    paid: false,
    notes: gate.terms_notice,
  });
  const file = writeStatus(status, workspaceRoot);
  if (json) {
    console.log(JSON.stringify({ status_file: file, gate, stage: status.stages.mixamo }, null, 2));
  } else {
    printHumanGate(gate);
    console.log(`\nWrote ${file}`);
    if (!complete) {
      console.log('After you finish the HUMAN steps, resume with:');
      console.log(`  ${gate.resume.join(' ')}`);
    }
  }
  return complete ? 0 : 0;
}
