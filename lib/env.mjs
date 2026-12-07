import { spawnSync } from 'node:child_process';
import { checkCommand, resolveBlender } from './config.mjs';

export const TRIPO_STUDIO_URL = 'https://tripo.pxf.io/YVGP5P?p.invite_code=kcJLBl';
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
  'https://msapi.tripo3d.ai/mcp',
];

export const VALID_CHECK_IDS = new Set([
  'node',
  'python3',
  'blender',
  'codex',
  'codex_login',
  'claude',
  'tripo_mcp',
  'basisu',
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

    case 'codex':
      return {
        auto: true,
        cmd: [npmBin, 'install', '-g', '@openai/codex'],
        display: 'npm install -g @openai/codex',
      };

    case 'codex_login':
      return {
        auto: false,
        interactive: true,
        display: 'codex login',
        note: 'Run in terminal to sign in with your ChatGPT subscription (0 API cost).',
      };

    case 'claude':
      return {
        auto: true,
        cmd: [npmBin, 'install', '-g', '@anthropic-ai/claude-code'],
        display: 'npm install -g @anthropic-ai/claude-code',
      };

    case 'tripo_mcp':
      return {
        auto: true,
        cmd: TRIPO_MCP_CMD,
        display: TRIPO_MCP_CMD.join(' '),
        url: TRIPO_STUDIO_URL,
        note: 'Requires Claude Code CLI. After adding, open `claude` once to complete Tripo OAuth.',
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

export function inspectEnvironment(config, configPath = null) {
  const pm = detectPackageManagers();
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
        : { ok: false, output: 'Tripo MCP not configured in Claude Code' };
  }

  const rawChecks = [
    { id: 'node', label: 'Node.js (>=22.6)', optional: false, ...checkNodeVersion() },
    { id: 'python3', label: 'Python 3', optional: false, ...checkCommand('python3', ['--version']) },
    {
      id: 'blender',
      label: 'Blender (4.x / 5.x)',
      optional: false,
      ...(blender ? checkCommand(blender, ['--version']) : { ok: false, output: 'not found (set BLENDER_BIN)' }),
    },
    { id: 'codex', label: 'Codex CLI', optional: false, ...checkCommand('codex', ['--version']) },
    { id: 'codex_login', label: 'Codex ChatGPT Login', optional: false, ...checkCommand('codex', ['login', 'status']) },
    { id: 'claude', label: 'Claude Code CLI', optional: false, ...claudeCheck },
    { id: 'tripo_mcp', label: 'Tripo Studio MCP', optional: false, ...tripoMcp },
    { id: 'basisu', label: 'basisu (KTX2, optional)', optional: true, ...checkCommand('basisu', ['-version']) },
  ];

  const checks = rawChecks.map((c) => ({
    id: c.id,
    label: c.label,
    optional: c.optional,
    ok: c.ok,
    output: c.output,
    install: buildInstallPlan(c.id, pm),
  }));

  const missingCount = checks.filter((c) => !c.ok).length;
  const autoFixableCount = checks.filter((c) => !c.ok && c.install.auto).length;

  return {
    platform: `${process.platform} (${process.arch})`,
    configPath: configPath ?? null,
    packageManagers: pm,
    checks,
    missingCount,
    autoFixableCount,
  };
}

export function runSetupCommand({ yes = false, onlyIds = [], config, configPath = null }) {
  const env = inspectEnvironment(config, configPath);
  const targets =
    onlyIds.length > 0
      ? env.checks.filter((c) => onlyIds.includes(c.id))
      : env.checks.filter((c) => !c.ok);

  console.log(`=== charpipe setup — Environment Bootstrap (${env.platform}) ===\n`);

  if (targets.length === 0) {
    console.log('  [OK] All 8 pipeline dependencies are already installed and ready!\n');
    return 0;
  }

  // Ensure claude runs before tripo_mcp if both are queued
  const order = ['node', 'python3', 'blender', 'codex', 'claude', 'tripo_mcp', 'basisu', 'codex_login'];
  targets.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

  const autoItems = targets.filter((t) => t.install.auto && Array.isArray(t.install.cmd));
  const manualItems = targets.filter((t) => !t.install.auto || !Array.isArray(t.install.cmd));

  if (autoItems.length > 0) {
    console.log('Auto-installable dependencies:');
    for (const item of autoItems) {
      const status = item.ok ? '[OK -> reinstall]' : '[MISS]';
      console.log(`  ${status} ${item.label.padEnd(24)} -> ${item.install.display}`);
    }
    console.log('');
  }

  if (manualItems.length > 0) {
    console.log('Interactive / manual steps:');
    for (const item of manualItems) {
      console.log(`  [MANUAL] ${item.label.padEnd(22)} -> ${item.install.display}`);
      if (item.install.note) console.log(`           ${item.install.note}`);
      if (item.install.url) console.log(`           ${item.install.url}`);
    }
    console.log('');
  }

  if (!yes) {
    if (autoItems.length > 0) {
      console.log('Dry run only. Execute auto-install steps with:');
      const onlyFlag = onlyIds.length > 0 ? ` --only ${onlyIds.join(',')}` : '';
      console.log(`  node bin/charpipe.mjs setup --yes${onlyFlag}\n`);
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
    console.log(`  [${c.ok ? 'OK  ' : 'MISS'}] ${c.id.padEnd(13)} ${c.output}`);
  }

  const remainingManual = after.checks.filter((c) => !c.ok && !c.install.auto);
  if (remainingManual.length > 0) {
    console.log('\nRemaining manual / login steps:');
    for (const c of remainingManual) {
      console.log(`  - ${c.label}: ${c.install.display}${c.install.url ? ` (${c.install.url})` : ''}`);
    }
  }
  console.log('');
  return failed > 0 ? 1 : 0;
}
