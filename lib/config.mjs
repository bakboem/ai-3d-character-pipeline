import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(__dirname, '..');

export const DEFAULT_CONFIG = {
  blender: '',
  workspaceDir: './workspace',
  conceptsDir: './workspace/concepts',
  tripoDir: './workspace/tripo',
  modelsDir: './workspace/models',
  animationsDir: './workspace/animations',
  mixamo: {
    inboxDir: './workspace/mixamo/_inbox',
    libraryDir: './workspace/mixamo/raw',
    uploadDir: './workspace/mixamo/upload',
  },
  tripo: {
    family: 'smart_mesh',
    modelVersion: 'Nexus-v2.0-20260801',
    textureQuality: 'detailed',
    faceLimit: 20000,
    rigTopology: 'biped',
    rigSpec: 'mixamo',
    claudeBin: 'claude',
    mcpToolPrefix: 'mcp__tripo__',
  },
  budgets: {
    characterTriangles: 40000,
    rawTripoTriangles: 22000,
    characterTexturePx: 2048,
    propTriangles: 8000,
    propTexturePx: 1024,
    outfitBoneAlignDeg: 0.5,
  },
  compression: {
    unlit: true,
    ktx2: true,
    basisuArgs: ['-etc1s', '-comp_level', '2', '-q', '255'],
  },
};

function merge(base, override) {
  const out = { ...base };
  for (const [k, v] of Object.entries(override ?? {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object') {
      out[k] = merge(base[k], v);
    } else if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

export function loadConfig(cwd = process.cwd()) {
  const candidates = [
    process.env.CHARPIPE_CONFIG ? resolve(cwd, process.env.CHARPIPE_CONFIG) : null,
    resolve(cwd, 'pipeline.config.json'),
    resolve(REPO_ROOT, 'pipeline.config.json'),
  ].filter(Boolean);

  for (const file of candidates) {
    if (existsSync(file)) {
      const parsed = JSON.parse(readFileSync(file, 'utf-8'));
      return { config: merge(DEFAULT_CONFIG, parsed), configPath: file, baseDir: dirname(file) };
    }
  }
  return { config: DEFAULT_CONFIG, configPath: null, baseDir: cwd };
}

export function resolveBlender(config) {
  const candidates = [
    process.env.BLENDER_BIN,
    config?.blender,
    '/Applications/Blender.app/Contents/MacOS/Blender',
    'blender',
  ].filter(Boolean);

  for (const bin of candidates) {
    if (bin.includes('/') || bin.includes('\\')) {
      if (existsSync(bin)) return bin;
    } else {
      try {
        execFileSync(bin, ['--version'], { stdio: 'ignore' });
        return bin;
      } catch {
        // continue
      }
    }
  }
  return null;
}

export function checkCommand(cmd, args = ['--version']) {
  try {
    const out = execFileSync(cmd, args, { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] });
    const lines = out.trim().split('\n').map((l) => l.trim()).filter(Boolean);
    return { ok: true, output: lines.at(-1) || 'ok' };
  } catch (err) {
    const stderr = err && typeof err === 'object' && 'stderr' in err ? String(err.stderr ?? '').trim() : '';
    const stdout = err && typeof err === 'object' && 'stdout' in err ? String(err.stdout ?? '').trim() : '';
    const lines = (stdout || stderr || 'not found').split('\n').map((l) => l.trim()).filter(Boolean);
    return { ok: false, output: lines.at(-1) || 'not found' };
  }
}
