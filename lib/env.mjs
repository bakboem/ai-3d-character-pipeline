import { spawnSync } from 'node:child_process';
import { checkCommand, resolveBlender } from './config.mjs';

/** Official Tripo Studio site (default). Affiliate / invite links are optional and disclosed in README. */
export const TRIPO_STUDIO_URL = 'https://www.tripo3d.ai';
export const TRIPO_STUDIO_AFFILIATE_URL = 'https://tripo.pxf.io/YVGP5P?p.invite_code=kcJLBl';
export const TRIPO_MCP_URL = 'https://msapi.tripo3d.ai/mcp';
export const TRIPO_MCP_CMD = [
  'claude',
  'mcp',
  'add',
  '--transport',
  'http',
  '--scope',
  'user',
  '--client-id',
  'studio-claude-code',
  '--callback-port',
  '3000',
  'tripo',
  TRIPO_MCP_URL,
];

export const VALID_CHECK_IDS = new Set([
  'node',
  'python3',
  'blender',
  'basisu',
  'codex',
  'codex_login',
  'claude',
  'gemini',
  'tripo_mcp',
]);

function hasBin(bin, args = ['--version']) {
  return checkCommand(bin, args).ok;
}

export function detectPackageManagers() {
  return {
    brew: process.platform === 'darwin' && hasBin('brew', ['--version']),
    winget: process.platform === 'win32' && hasBin('winget', ['--version']),
    apt: process.platform === 'linux' && hasBin('apt-get', ['--version']),
  };
}

function buildInstallPlan(id, pm) {
  const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  switch (id) {
    case 'node':
      if (pm.brew) {
        return { auto: false, display: 'brew install node', url: 'https://nodejs.org' };
      }
      if (pm.winget) {
        return { auto: false, display: 'winget install -e --id OpenJS.NodeJS.LTS', url: 'https://nodejs.org' };
      }
      return { auto: false, display: 'Install Node.js >= 22.6 LTS', url: 'https://nodejs.org' };

    case 'python3':
      if (pm.brew) {
        return { auto: true, cmd: ['brew', 'install', 'python'], display: 'brew install python' };
      }
      if (pm.winget) {
        return {
          auto: true,
          cmd: ['winget', 'install', '-e', '--id', 'Python.Python.3.12'],
          display: 'winget install -e --id Python.Python.3.12',
        };
      }
      if (pm.apt) {
        return {
          auto: false,
          display: 'sudo apt-get update && sudo apt-get install -y python3',
          url: 'https://www.python.org/downloads/',
        };
      }
      return { auto: false, display: 'Install Python 3.10+', url: 'https://www.python.org/downloads/' };

    case 'blender':
      if (pm.brew) {
        return {
          auto: true,
          cmd: ['brew', 'install', '--cask', 'blender'],
          display: 'brew install --cask blender',
          url: 'https://www.blender.org/download/',
        };
      }
      if (pm.winget) {
        return {
          auto: true,
          cmd: ['winget', 'install', '-e', '--id', 'BlenderFoundation.Blender'],
          display: 'winget install -e --id BlenderFoundation.Blender',
          url: 'https://www.blender.org/download/',
        };
      }
      return {
        auto: false,
        display: 'Download Blender 4.x / 5.x LTS (or set BLENDER_BIN)',
        url: 'https://www.blender.org/download/',
      };

    case 'basisu':
      if (pm.brew) {
        return {
          auto: true,
          cmd: ['brew', 'install', 'basis_universal'],
          display: 'brew install basis_universal',
          url: 'https://github.com/BinomialLLC/basis_universal/releases',
        };
      }
      return {
        auto: false,
        display: 'Install basisu (optional — or pass --no-ktx2 in Stage 3)',
        url: 'https://github.com/BinomialLLC/basis_universal/releases',
      };

    case 'codex':
      return {
        auto: true,
        cmd: [npmBin, 'install', '-g', '@openai/codex'],
        display: 'npm install -g @openai/codex',
        note: 'Recommended Stage 1 engine (or use --engine manual / custom / openai with any agent).',
      };

    case 'codex_login':
      return {
        auto: false,
        interactive: true,
        display: 'codex login',
        note: 'Optional: sign in with ChatGPT subscription for $0-API Stage 1 concept generation.',
      };

    case 'claude':
      return {
        auto: true,
        cmd: [npmBin, 'install', '-g', '@anthropic-ai/claude-code'],
        display: 'npm install -g @anthropic-ai/claude-code',
        note: 'Recommended headless MCP runner (or use Codex, Gemini CLI, Cursor, Antigravity, or --runner custom/manual).',
      };

    case 'gemini':
      return {
        auto: true,
        cmd: [npmBin, 'install', '-g', '@google/gemini-cli'],
        display: 'npm install -g @google/gemini-cli',
        note: 'Optional MCP-capable Agent CLI (--runner gemini).',
      };

    case 'tripo_mcp':
      return {
        auto: true,
        cmd: TRIPO_MCP_CMD,
        display: TRIPO_MCP_CMD.join(' '),
        url: TRIPO_STUDIO_URL,
        note: `Universal MCP endpoint for ANY agent (Antigravity, Cursor, Windsurf, Claude, Codex, Gemini): ${TRIPO_MCP_URL}`,
      };

    default:
      return { auto: false, display: '' };
  }
}

function checkNodeVersion() {
  const res = checkCommand('node', ['--version']);
  if (!res.ok) return res;
  const m = /^v(\d+)\.(\d+)/.exec(res.output);
  if (!m) return res;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  if (major < 22 || (major === 22 && minor < 6)) {
    return { ...res, ok: false, output: `${res.output} (requires >=22.6)` };
  }
  return res;
}

function detectTripoMcp({ claudeOk, codexOk, geminiOk }) {
  const candidates = [
    claudeOk ? ['claude', ['mcp', 'list'], 'Claude Code'] : null,
    codexOk ? ['codex', ['mcp', 'list'], 'Codex CLI'] : null,
    geminiOk ? ['gemini', ['mcp', 'list'], 'Gemini CLI'] : null,
  ].filter(Boolean);

  const hits = [];
  for (const [bin, args, hostLabel] of candidates) {
    const mcp = checkCommand(bin, args);
    const tripoLine = mcp.raw
      .split('\n')
      .map((l) => l.trim())
      .find((l) => /\btripo\b/i.test(l));
    if (mcp.ok && tripoLine) {
      hits.push(`${hostLabel}: ${tripoLine}`);
    }
  }
  if (hits.length > 0) {
    return { ok: true, output: hits.join(' | ') };
  }
  return {
    ok: false,
    output: `Not found in CLI MCP hosts (connect ${TRIPO_MCP_URL} in any MCP agent or run setup)`,
  };
}

export function inspectEnvironment(config, configPath = null) {
  const pm = detectPackageManagers();
  const blender = resolveBlender(config);
  const codexCheck = checkCommand('codex', ['--version']);
  const codexLoginCheck = codexCheck.ok
    ? checkCommand('codex', ['login', 'status'])
    : { ok: false, output: 'Codex CLI not installed (optional)' };
  const claudeCheck = checkCommand('claude', ['--version']);
  const geminiCheck = checkCommand('gemini', ['--version']);
  const tripoMcp = detectTripoMcp({
    claudeOk: claudeCheck.ok,
    codexOk: codexCheck.ok,
    geminiOk: geminiCheck.ok,
  });

  const rawChecks = [
    // Core local 3D/Animation pipeline dependencies
    { id: 'node', group: 'core', label: 'Node.js (>=22.6)', optional: false, recommended: true, ...checkNodeVersion() },
    { id: 'python3', group: 'core', label: 'Python 3', optional: false, recommended: true, ...checkCommand('python3', ['--version']) },
    {
      id: 'blender',
      group: 'core',
      label: 'Blender (4.x / 5.x)',
      optional: false,
      recommended: true,
      ...(blender ? checkCommand(blender, ['--version']) : { ok: false, output: 'not found (set BLENDER_BIN)' }),
    },
    { id: 'basisu', group: 'core', label: 'basisu (KTX2, optional)', optional: true, recommended: true, ...checkCommand('basisu', ['-version']) },

    // Pluggable AI Agent & MCP backends (any agent works; Codex/Claude are recommended presets)
    { id: 'tripo_mcp', group: 'agent', label: 'Tripo Studio MCP (Any Host)', optional: true, recommended: true, ...tripoMcp },
    { id: 'codex', group: 'agent', label: 'Codex CLI (Recommended)', optional: true, recommended: true, ...codexCheck },
    { id: 'codex_login', group: 'agent', label: 'Codex ChatGPT Login', optional: true, recommended: true, ...codexLoginCheck },
    { id: 'claude', group: 'agent', label: 'Claude Code CLI (Recommended)', optional: true, recommended: true, ...claudeCheck },
    { id: 'gemini', group: 'agent', label: 'Gemini CLI (Optional)', optional: true, recommended: false, ...geminiCheck },
  ];

  const checks = rawChecks.map((c) => ({
    id: c.id,
    group: c.group,
    label: c.label,
    optional: c.optional,
    recommended: c.recommended,
    ok: c.ok,
    output: c.output,
    install: buildInstallPlan(c.id, pm),
  }));

  const coreRequired = checks.filter((c) => c.group === 'core' && !c.optional);
  const coreOkCount = coreRequired.filter((c) => c.ok).length;
  const coreTotalCount = coreRequired.length;
  const coreReady = coreOkCount === coreTotalCount;
  const detectedAgents = checks
    .filter((c) => ['codex', 'claude', 'gemini'].includes(c.id) && c.ok)
    .map((c) => c.id);

  const missingCoreCount = coreRequired.filter((c) => !c.ok).length;
  const missingCount = checks.filter((c) => !c.ok && c.recommended).length;
  const autoFixableCount = checks.filter((c) => !c.ok && c.recommended && c.install.auto).length;

  return {
    platform: `${process.platform} (${process.arch})`,
    configPath: configPath ?? null,
    mcpUrl: TRIPO_MCP_URL,
    studioUrl: TRIPO_STUDIO_URL,
    affiliateUrl: TRIPO_STUDIO_AFFILIATE_URL,
    packageManagers: pm,
    checks,
    coreReady,
    coreOkCount,
    coreTotalCount,
    detectedAgents,
    missingCoreCount,
    missingCount,
    autoFixableCount,
  };
}

export function runSetupCommand({ yes = false, onlyIds = [], coreOnly = false, config, configPath = null }) {
  const env = inspectEnvironment(config, configPath);
  const targets =
    onlyIds.length > 0
      ? env.checks.filter((c) => onlyIds.includes(c.id))
      : env.checks.filter((c) => !c.ok && (coreOnly ? c.group === 'core' : c.recommended));

  console.log(`=== charpipe setup — Environment Bootstrap (${env.platform}) ===\n`);

  if (targets.length === 0) {
    console.log(
      coreOnly
        ? '  [OK] All core local dependencies (Node, Python, Blender, basisu) are ready!\n'
        : '  [OK] Core dependencies & recommended agent presets are all installed and ready!\n',
    );
    return 0;
  }

  const order = ['node', 'python3', 'blender', 'basisu', 'codex', 'claude', 'gemini', 'tripo_mcp', 'codex_login'];
  targets.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

  const autoItems = targets.filter((t) => t.install.auto && Array.isArray(t.install.cmd));
  const manualItems = targets.filter((t) => !t.install.auto || !Array.isArray(t.install.cmd));

  if (autoItems.length > 0) {
    console.log('Auto-installable dependencies:');
    for (const item of autoItems) {
      const tag = item.group === 'core' ? 'CORE' : item.recommended ? 'REC ' : 'OPT ';
      const status = item.ok ? '[OK -> reinstall]' : `[${tag}]`;
      console.log(`  ${status} ${item.label.padEnd(32)} -> ${item.install.display}`);
    }
    console.log('');
  }

  if (manualItems.length > 0) {
    console.log('Interactive / manual steps:');
    for (const item of manualItems) {
      console.log(`  [MANUAL] ${item.label.padEnd(28)} -> ${item.install.display}`);
      if (item.install.note) console.log(`           ${item.install.note}`);
      if (item.install.url) console.log(`           ${item.install.url}`);
    }
    console.log('');
  }

  console.log(`Note: Codex CLI & Claude Code are optional recommended presets. Any AI Agent`);
  console.log(`      (Antigravity, Cursor, Windsurf, Gemini CLI, OpenCode, custom CLI) can drive`);
  console.log(`      Stage 1 (--engine manual|custom|openai) and Stage 2 (--runner auto|manual|custom)`);
  console.log(`      with Tripo MCP endpoint: ${TRIPO_MCP_URL}\n`);

  if (!yes) {
    if (autoItems.length > 0) {
      console.log('Dry run only. Execute auto-install steps with:');
      const flags = [
        coreOnly ? '--core-only' : '',
        onlyIds.length > 0 ? `--only ${onlyIds.join(',')}` : '',
      ]
        .filter(Boolean)
        .join(' ');
      console.log(`  node bin/charpipe.mjs setup --yes${flags ? ` ${flags}` : ''}\n`);
    }
    return 0;
  }

  let failed = 0;
  for (const item of autoItems) {
    console.log(`\n>>> Installing ${item.label}: ${item.install.display}`);
    const [bin, ...args] = item.install.cmd;
    const res = spawnSync(bin, args, {
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
    if (res.error || res.status !== 0) {
      failed++;
      console.error(`[FAIL] ${item.label} exited with code ${res.status ?? 1}${res.error ? ` (${res.error.message})` : ''}`);
    } else {
      console.log(`[DONE] ${item.label}`);
    }
  }

  console.log('\n=== Post-setup Doctor Check ===');
  const after = inspectEnvironment(config, configPath);
  for (const c of after.checks) {
    const tag = c.ok ? 'OK  ' : c.group === 'core' && !c.optional ? 'MISS' : 'OPT ';
    console.log(`  [${tag}] ${c.id.padEnd(13)} ${c.output}`);
  }
  console.log('');
  return failed > 0 ? 1 : 0;
}
