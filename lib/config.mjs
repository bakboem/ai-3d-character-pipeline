import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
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
  concept: {
    engine: 'codex',
    agentCmd: '',
  },
  mixamo: {
    inboxDir: './workspace/mixamo/_inbox',
    libraryDir: './workspace/mixamo/raw',
    uploadDir: './workspace/mixamo/upload',
  },
  tripo: {
    runner: 'auto',
    runnerCmd: '',
    mcpUrl: 'https://msapi.tripo3d.ai/mcp',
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

function windowsBlenderCandidates() {
  if (process.platform !== 'win32') return [];
  const base = 'C:\\Program Files\\Blender Foundation';
  if (!existsSync(base)) return [];
  try {
    return readdirSync(base)
      .filter((d) => /^Blender/i.test(d))
      .sort()
      .reverse()
      .map((d) => join(base, d, 'blender.exe'));
  } catch {
    return [];
  }
}

export function resolveBlender(config) {
  const candidates = [
    process.env.BLENDER_BIN,
    config?.blender,
    ...(process.platform === 'darwin' ? ['/Applications/Blender.app/Contents/MacOS/Blender'] : []),
    ...windowsBlenderCandidates(),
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
  const res = spawnSync(cmd, args, { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] });
  const raw = `${res.stdout ?? ''}\n${res.stderr ?? ''}`.trim();
  const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
  const summary = lines.find((l) => !/^WARNING:/i.test(l)) || lines[0] || '';
  if (res.error || res.status !== 0) {
    return { ok: false, output: summary || 'not found', raw };
  }
  return { ok: true, output: summary || 'ok', raw };
}
