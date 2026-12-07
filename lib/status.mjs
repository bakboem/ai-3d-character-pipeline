/**
 * Machine-readable per-character pipeline status (`workspace/<name>/status.json`).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { REPO_ROOT } from './config.mjs';

export const STAGES = ['concept', 'tripo', 'refine', 'mixamo', 'motion'];
export const STAGE_ALIASES = {
  1: 'concept',
  2: 'tripo',
  3: 'refine',
  4: 'mixamo',
  5: 'motion',
  s1: 'concept',
  s2: 'tripo',
  s3: 'refine',
  s4: 'mixamo',
  s5: 'motion',
  concept: 'concept',
  tripo: 'tripo',
  refine: 'refine',
  mixamo: 'mixamo',
  motion: 'motion',
};

export function normalizeStage(raw) {
  const key = String(raw || '').trim().toLowerCase();
  const stage = STAGE_ALIASES[key];
  if (!stage) throw new Error(`Unknown stage "${raw}". Expected one of: ${STAGES.join(', ')}`);
  return stage;
}

export function stageRange(from, to) {
  const a = STAGES.indexOf(from);
  const b = STAGES.indexOf(to);
  if (a < 0 || b < 0) throw new Error('Invalid stage range');
  if (b < a) throw new Error(`--to ${to} is before --from ${from}`);
  return STAGES.slice(a, b + 1);
}

export function statusPath(name, workspaceRoot = resolve(REPO_ROOT, 'workspace')) {
  return resolve(workspaceRoot, name, 'status.json');
}

export function defaultStatus(name) {
  return {
    name,
    schema: 1,
    updated_at: new Date().toISOString(),
    dry_run: true,
    from: 'concept',
    to: 'motion',
    stages: Object.fromEntries(
      STAGES.map((id) => [
        id,
        {
          id,
          state: 'pending',
          paid: id === 'tripo' || id === 'concept',
          human_gate: id === 'mixamo' ? null : null,
          outputs: [],
          error: null,
          notes: '',
        },
      ]),
    ),
  };
}

export function readStatus(name, workspaceRoot) {
  const file = statusPath(name, workspaceRoot);
  if (!existsSync(file)) return defaultStatus(name);
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return { ...defaultStatus(name), ...parsed, stages: { ...defaultStatus(name).stages, ...(parsed.stages || {}) } };
  } catch {
    return defaultStatus(name);
  }
}

export function writeStatus(status, workspaceRoot) {
  const file = statusPath(status.name, workspaceRoot);
  mkdirSync(dirname(file), { recursive: true });
  status.updated_at = new Date().toISOString();
  writeFileSync(file, `${JSON.stringify(status, null, 2)}\n`);
  return file;
}

export function setStage(status, id, patch) {
  status.stages[id] = { ...status.stages[id], ...patch, id };
  return status;
}
