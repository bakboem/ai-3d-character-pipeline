#!/usr/bin/env node
/**
 * charpipe Studio — Zero-build local Web UI server (loopback 127.0.0.1 only).
 *
 * Serves:
 *   - Interactive 5-stage workbench & Three.js 3D GLB/Animation Inspector (`ui/index.html`)
 *   - Offline Three.js + MeshoptDecoder + Basis/KTX2 transcoder directly from `node_modules/`
 *   - REST & SSE endpoints for `doctor`, workspace asset discovery, and live command streaming
 *
 * Usage:
 *   node ui/server.mjs [--port 4173] [--no-open]
 */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { REPO_ROOT, checkCommand, loadConfig, resolveBlender } from '../lib/config.mjs';

const { values: opt } = parseArgs({
  options: {
    port: { type: 'string', default: '4173' },
    'no-open': { type: 'boolean', default: false },
  },
});

const PORT = Number(opt.port) || 4173;
const HOST = '127.0.0.1';
const UI_HTML = resolve(REPO_ROOT, 'ui/index.html');
const CHARPIPE_BIN = resolve(REPO_ROOT, 'bin/charpipe.mjs');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

const ALLOWED_FILE_ROOTS = ['examples', 'workspace', 'docs', 'prompts', 'stage4-mixamo'];
const jobs = new Map();
let nextJobId = 1;

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function serveStaticFile(res, fullPath) {
  if (!existsSync(fullPath) || !statSync(fullPath).isFile()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = extname(fullPath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=300',
  });
  res.end(readFileSync(fullPath));
}

function safeJoin(baseDir, subPath) {
  const cleaned = normalize(decodeURIComponent(subPath)).replace(/^(\.\.(\/|\\|$))+/, '');
  const full = resolve(baseDir, cleaned);
  if (!full.startsWith(baseDir)) return null;
  return full;
}

function runDoctorJson() {
  const { config, configPath } = loadConfig();
  const blender = resolveBlender(config);
  const claudeCheck = checkCommand('claude', ['--version']);
  let tripoMcp = { ok: false, output: 'claude CLI not found' };
  if (claudeCheck.ok) {
    const mcp = checkCommand('claude', ['mcp', 'list']);
    const tripoLine = mcp.raw
      .split('\n')
      .map((l) => l.trim())
      .find((l) => /\btripo\b/i.test(l));
    tripoMcp =
      mcp.ok && tripoLine
        ? { ok: true, output: tripoLine }
        : {
            ok: false,
            output: 'claude mcp add --transport http --scope user --client-id studio-claude-code --callback-port 3000 tripo https://msapi.tripo3d.ai/mcp',
          };
  }
  return {
    platform: `${process.platform} (${process.arch})`,
    configPath: configPath ?? null,
    checks: [
      { id: 'node', label: 'Node.js (>=22.6)', ...checkCommand('node', ['--version']) },
      { id: 'python3', label: 'Python 3', ...checkCommand('python3', ['--version']) },
      {
        id: 'blender',
        label: 'Blender (4.x / 5.x)',
        ...(blender ? checkCommand(blender, ['--version']) : { ok: false, output: 'not found (set BLENDER_BIN)' }),
      },
      { id: 'codex', label: 'Codex CLI', ...checkCommand('codex', ['--version']) },
      { id: 'codex_login', label: 'Codex ChatGPT Login', ...checkCommand('codex', ['login', 'status']) },
      { id: 'claude', label: 'Claude Code CLI', ...claudeCheck },
      { id: 'tripo_mcp', label: 'Tripo Studio MCP', ...tripoMcp },
      { id: 'basisu', label: 'basisu (KTX2, optional)', ...checkCommand('basisu', ['-version']) },
    ],
  };
}

function scanAssets() {
  const viewSets = [];
  const glbs = [];
  const prompts = [];

  function walk(dir, depth = 0) {
    if (depth > 5 || !existsSync(dir)) return;
    const entries = readdirSync(dir, { withFileTypes: true });
    const names = new Set(entries.map((e) => e.name));
    if (names.has('front.png') && names.has('back.png')) {
      const rel = relative(REPO_ROOT, dir).replace(/\\/g, '/');
      viewSets.push({
        name: rel,
        views: ['front', 'left', 'back', 'right'].filter((v) => names.has(`${v}.png`)).map((v) => ({
          view: v,
          url: `/files/${rel}/${v}.png`,
        })),
      });
    }
    for (const e of entries) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) {
        walk(full, depth + 1);
      } else if (e.name.endsWith('.glb')) {
        const rel = relative(REPO_ROOT, full).replace(/\\/g, '/');
        const st = statSync(full);
        glbs.push({ name: rel, url: `/files/${rel}`, bytes: st.size });
      } else if (e.name.endsWith('.md') && dir.includes('prompts')) {
        const rel = relative(REPO_ROOT, full).replace(/\\/g, '/');
        if (!rel.endsWith('README.md')) prompts.push(rel);
      }
    }
  }

  walk(resolve(REPO_ROOT, 'examples'));
  walk(resolve(REPO_ROOT, 'workspace'));
  walk(resolve(REPO_ROOT, 'prompts'));

  const skel = resolve(REPO_ROOT, 'stage4-mixamo/biped_skeleton.glb');
  if (existsSync(skel)) {
    glbs.push({ name: 'stage4-mixamo/biped_skeleton.glb', url: '/files/stage4-mixamo/biped_skeleton.glb', bytes: statSync(skel).size });
  }

  return { viewSets, glbs, prompts };
}

function buildCharpipeArgs(payload) {
  const { action, params = {} } = payload ?? {};
  switch (action) {
    case 'demo':
      return ['demo'];
    case 'doctor':
      return ['doctor'];
    case 'concept-gen': {
      const args = ['concept', 'gen', '--prompt', String(params.prompt || 'prompts/multiview/character_front.md'), '--out', String(params.out || 'workspace/concepts/hero_01/front.png')];
      if (params.ref) args.push('--ref', String(params.ref));
      if (params.landscape) args.push('--landscape');
      if (params.yes) args.push('--yes');
      return args;
    }
    case 'tripo-mcp': {
      const args = [
        'tripo', 'mcp',
        '--name', String(params.name || 'sample_ranger'),
        '--input-dir', String(params.inputDir || 'examples/sample-character'),
        '--out-dir', String(params.outDir || 'workspace/tripo/sample_ranger'),
        '--face-limit', String(params.faceLimit || 20000),
      ];
      if (params.noRig) args.push('--no-rig');
      if (params.yes) args.push('--yes');
      return args;
    }
    case 'tripo-check':
      if (!params.file) throw new Error('Missing GLB file path');
      return ['tripo', 'check', String(params.file)];
    case 'refine-all': {
      if (!params.input || !params.output) throw new Error('Missing input or output GLB path');
      const args = [
        'refine', 'all',
        '--in', String(params.input),
        '--out', String(params.output),
        '--texture-px', String(params.texturePx || 2048),
      ];
      if (params.base) args.push('--base', String(params.base));
      if (params.noKtx2) args.push('--no-ktx2');
      if (params.pbr) args.push('--pbr');
      return args;
    }
    case 'mixamo-to-fbx': {
      if (!params.input || !params.output) throw new Error('Missing input GLB or output FBX path');
      return ['mixamo', 'to-fbx', String(params.input), String(params.output)];
    }
    case 'motion-in-place': {
      if (!params.lib || !params.clips) throw new Error('Missing animation library GLB or clip names');
      const args = ['motion', 'in-place', String(params.lib), String(params.clips)];
      if (!params.yes) args.push('--dry');
      return args;
    }
    case 'motion-strip-fingers': {
      if (!params.lib) throw new Error('Missing animation library GLB');
      return ['motion', 'strip-fingers', String(params.lib)];
    }
    default:
      throw new Error(`Unsupported action: ${action}`);
  }
}

function startJob(charpipeArgs) {
  const id = String(nextJobId++);
  const cmdDisplay = `node bin/charpipe.mjs ${charpipeArgs.join(' ')}`;
  const child = spawn(process.execPath, [CHARPIPE_BIN, ...charpipeArgs], {
    cwd: REPO_ROOT,
    env: process.env,
  });

  const job = {
    id,
    command: cmdDisplay,
    status: 'running',
    exitCode: null,
    logs: [],
    clients: new Set(),
    child,
  };
  jobs.set(id, job);

  const pushEvent = (event, data) => {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    if (event === 'log') job.logs.push(data);
    for (const res of job.clients) res.write(payload);
  };

  child.stdout.on('data', (chunk) => pushEvent('log', { stream: 'stdout', text: chunk.toString('utf-8') }));
  child.stderr.on('data', (chunk) => pushEvent('log', { stream: 'stderr', text: chunk.toString('utf-8') }));
  child.on('close', (code) => {
    job.status = code === 0 ? 'done' : 'failed';
    job.exitCode = code ?? 1;
    pushEvent('done', { exitCode: job.exitCode, status: job.status });
    for (const res of job.clients) res.end();
    job.clients.clear();
  });
  child.on('error', (err) => {
    job.status = 'failed';
    job.exitCode = 1;
    pushEvent('log', { stream: 'stderr', text: `${err.message}\n` });
    pushEvent('done', { exitCode: 1, status: 'failed' });
    for (const res of job.clients) res.end();
    job.clients.clear();
  });

  return { id, command: cmdDisplay };
}

function readBody(req) {
  return new Promise((resolvePromise, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 1024 * 1024) reject(new Error('Body too large'));
    });
    req.on('end', () => resolvePromise(data));
    req.on('error', reject);
  });
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://${HOST}:${PORT}`);
    const pathname = url.pathname;

    if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      return serveStaticFile(res, UI_HTML);
    }

    if (req.method === 'GET' && pathname.startsWith('/vendor/three/')) {
      const target = safeJoin(resolve(REPO_ROOT, 'node_modules/three'), pathname.slice('/vendor/three/'.length));
      if (!target) { res.writeHead(403); return res.end('Forbidden'); }
      return serveStaticFile(res, target);
    }

    if (req.method === 'GET' && pathname.startsWith('/vendor/meshoptimizer/')) {
      const target = safeJoin(resolve(REPO_ROOT, 'node_modules/meshoptimizer'), pathname.slice('/vendor/meshoptimizer/'.length));
      if (!target) { res.writeHead(403); return res.end('Forbidden'); }
      return serveStaticFile(res, target);
    }

    if (req.method === 'GET' && pathname.startsWith('/files/')) {
      const rel = pathname.slice('/files/'.length);
      const top = rel.split('/')[0];
      if (!ALLOWED_FILE_ROOTS.includes(top)) {
        res.writeHead(403);
        return res.end('Forbidden');
      }
      const target = safeJoin(REPO_ROOT, rel);
      if (!target) { res.writeHead(403); return res.end('Forbidden'); }
      return serveStaticFile(res, target);
    }

    if (req.method === 'GET' && pathname === '/api/doctor') {
      return sendJson(res, 200, runDoctorJson());
    }

    if (req.method === 'GET' && pathname === '/api/assets') {
      return sendJson(res, 200, scanAssets());
    }

    if (req.method === 'GET' && pathname === '/api/mixamo-snippet') {
      const txt = readFileSync(resolve(REPO_ROOT, 'stage4-mixamo/mixamo_page.js'), 'utf-8');
      return sendJson(res, 200, { code: txt });
    }

    if (req.method === 'POST' && pathname === '/api/run') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const args = buildCharpipeArgs(body);
      const info = startJob(args);
      return sendJson(res, 200, info);
    }

    if (req.method === 'GET' && pathname.startsWith('/api/stream/')) {
      const id = pathname.slice('/api/stream/'.length);
      const job = jobs.get(id);
      if (!job) { res.writeHead(404); return res.end('Job not found'); }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      for (const entry of job.logs) res.write(`event: log\ndata: ${JSON.stringify(entry)}\n\n`);
      if (job.status !== 'running') {
        res.write(`event: done\ndata: ${JSON.stringify({ exitCode: job.exitCode, status: job.status })}\n\n`);
        return res.end();
      }
      job.clients.add(res);
      req.on('close', () => job.clients.delete(res));
      return;
    }

    if (req.method === 'POST' && pathname.startsWith('/api/kill/')) {
      const id = pathname.slice('/api/kill/'.length);
      const job = jobs.get(id);
      if (job && job.status === 'running') {
        job.child.kill('SIGTERM');
        return sendJson(res, 200, { ok: true });
      }
      return sendJson(res, 404, { ok: false });
    }

    res.writeHead(404);
    res.end('Not found');
  } catch (err) {
    sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
  }
});

server.listen(PORT, HOST, () => {
  const url = `http://${HOST}:${PORT}`;
  console.log(`\n  charpipe Studio running at ${url}`);
  console.log('  Press Ctrl+C to stop.\n');
  if (!opt['no-open']) {
    const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
    const openArgs = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
    try {
      spawn(opener, openArgs, { stdio: 'ignore', detached: true }).unref();
    } catch {
      // ignore if headless
    }
  }
});
