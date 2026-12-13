/**
 * Stage 1 — Universal Concept Image Generator (Multi-Agent · Codex CLI Recommended).
 *
 * Supports four engines so ANY AI Agent or workflow can drive Stage 1:
 *   - codex (recommended default): Local `codex exec` using ChatGPT subscription quota ($0 API).
 *     Verifies ChatGPT login, strips paid API keys, and audits Codex rollout JSONL.
 *   - custom: Runs any user-supplied Agent CLI / script via `--agent-cmd` (or CHARPIPE_CONCEPT_CMD).
 *     Receives prompt via stdin + CHARPIPE_PROMPT_FILE / CHARPIPE_OUT / CHARPIPE_REFS env vars.
 *   - manual: Prints a copy-paste-ready Universal Agent Handoff Prompt for GUI/IDE agents
 *     (Antigravity, Cursor, Windsurf, ChatGPT Web, Midjourney, ComfyUI) with zero CLI dependency.
 *   - openai (optional): Calls any OpenAI-compatible Images API (`--allow-paid`).
 *
 * Usage:
 *   node stage1-concept/concept.ts --prompt <prompt.md[#anchor]> --out <output.png|dir> \
 *     [--ref <ref.png>]... [--engine codex|custom|manual|openai] [--agent-cmd "<cmd>"] \
 *     [--landscape] [--yes] [--allow-paid]
 */
import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { assertSafeCustomCommand } from '../lib/unsafe-cmd.mjs';

const API = process.env.OPENAI_API_BASE ?? 'https://api.openai.com/v1';
const CODEX_TIMEOUT_MS = 15 * 60 * 1000;
const PAID_ENV = [
  'OPENAI_API_KEY',
  'CODEX_API_KEY',
  'OPENAI_IMAGE_GENERATOR_KEY',
  'OPENAI_BASE_URL',
  'OPENAI_API_BASE',
];

type Engine = 'codex' | 'custom' | 'manual' | 'openai';

interface CodexUsage {
  used_percent: number | null;
  window_minutes: number | null;
  credits_balance: string | null;
  has_credits: boolean;
  limit_reached: string | null;
}

interface GeneratedImage {
  bytes: Uint8Array;
  tool: string;
  model: string;
  original: string | null;
  usage?: CodexUsage;
}

const codexInstruction = (landscape: boolean): string =>
  `Use the image generation tool to generate exactly ONE image. Do not revise or regenerate after generating. Save the image as out.png in the current working directory (${landscape ? 'landscape 1536x1024' : 'portrait 1024x1536'}). Image specification:`;

/** Extract prompt text from plain text or a Markdown file (supports `file.md#anchor`). */
export function loadPrompt(ref: string): string {
  const [filePart, anchor] = ref.split('#') as [string, string | undefined];
  const filePath = resolve(filePart);
  if (!existsSync(filePath)) throw new Error(`Prompt file not found: ${filePath}`);
  let content = readFileSync(filePath, 'utf-8');

  if (anchor) {
    const sections = content.split(/^(?=#{1,6} )/m);
    const section = sections.find((s) => s.split('\n', 1)[0]!.includes(`\`${anchor}\``));
    if (!section) throw new Error(`Section with anchor \`${anchor}\` not found in ${filePath}`);
    content = section;
  }

  const explicit = /```(?:text|prompt)\n([\s\S]*?)\n```/.exec(content);
  if (explicit?.[1]?.trim()) return explicit[1].trim();
  const fenced = /```\n([\s\S]*?)\n```/.exec(content);
  if (fenced?.[1]?.trim()) return fenced[1].trim();
  const trimmed = content.trim();
  if (!trimmed) throw new Error(`Prompt is empty: ${ref}`);
  return trimmed;
}

function getApiKey(): string {
  if (process.env.OPENAI_IMAGE_GENERATOR_KEY) return process.env.OPENAI_IMAGE_GENERATOR_KEY;
  for (const candidate of [resolve('.env.local'), resolve('.env')]) {
    if (!existsSync(candidate)) continue;
    const match = /^OPENAI_IMAGE_GENERATOR_KEY=(.+)$/m.exec(readFileSync(candidate, 'utf-8'));
    const value = match?.[1]?.trim().replace(/^["']|["']$/g, '');
    if (value) return value;
  }
  throw new Error('OPENAI_IMAGE_GENERATOR_KEY not found in environment or .env.local');
}

function assertSubscriptionLogin(): void {
  const result = spawnSync('codex', ['login', 'status'], { encoding: 'utf-8' });
  const status = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  if (!/ChatGPT/i.test(status)) {
    throw new Error(
      `Codex CLI is not logged in with a ChatGPT subscription (${status.trim() || 'unknown'}). Refusing to run to prevent unexpected API charges.`,
    );
  }
}

function subscriptionEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of PAID_ENV) delete env[key];
  return env;
}

/** Read latest rate_limits entry from ~/.codex/sessions/.../rollout-*-<thread_id>.jsonl */
function readCodexUsage(events: string): CodexUsage | null {
  const thread = /"thread_id"\s*:\s*"([0-9a-f-]{36})"/.exec(events)?.[1];
  if (!thread) return null;
  const sessionsRoot = join(homedir(), '.codex', 'sessions');
  if (!existsSync(sessionsRoot)) return null;

  const find = (dir: string): string | null => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name);
      if (entry.isDirectory()) {
        const hit = find(p);
        if (hit) return hit;
      } else if (entry.name.endsWith(`${thread}.jsonl`)) {
        return p;
      }
    }
    return null;
  };

  const file = find(sessionsRoot);
  if (!file) return null;

  const findLimits = (node: unknown): Record<string, unknown> | null => {
    if (!node || typeof node !== 'object') return null;
    const record = node as Record<string, unknown>;
    if (record.rate_limits && typeof record.rate_limits === 'object') {
      return record.rate_limits as Record<string, unknown>;
    }
    for (const value of Object.values(record)) {
      const hit = findLimits(value);
      if (hit) return hit;
    }
    return null;
  };

  let last: Record<string, unknown> | null = null;
  for (const line of readFileSync(file, 'utf-8').split('\n')) {
    if (!line.includes('"rate_limits"')) continue;
    try {
      last = findLimits(JSON.parse(line)) ?? last;
    } catch {
      // ignore partial lines
    }
  }
  if (!last) return null;
  const primary = last.primary as { used_percent?: number; window_minutes?: number } | null;
  const credits = last.credits as { has_credits?: boolean; balance?: string | null } | null;
  return {
    used_percent: primary?.used_percent ?? null,
    window_minutes: primary?.window_minutes ?? null,
    credits_balance: credits?.balance ?? null,
    has_credits: credits?.has_credits === true,
    limit_reached: (last.rate_limit_reached_type as string | null) ?? null,
  };
}

function assertNoPaidCharge(usage: CodexUsage): void {
  if (usage.has_credits || (usage.credits_balance !== null && usage.credits_balance !== '0')) {
    throw new Error(
      `Codex account reports paid credits balance (${usage.credits_balance}). Stopping to prevent pay-as-you-go charges.`,
    );
  }
  if (usage.limit_reached) {
    throw new Error(`Codex subscription rate limit reached (${usage.limit_reached}). Stopping.`);
  }
}

function extractCodexMessage(events: string): string {
  const messages: string[] = [];
  for (const line of events.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      const ev = JSON.parse(trimmed) as {
        type?: string;
        message?: string;
        error?: { message?: string };
        item?: { type?: string; text?: string };
      };
      if (ev.item?.type === 'agent_message' && ev.item.text) messages.push(ev.item.text.trim());
      else if (ev.type === 'error' && ev.message) messages.push(ev.message.trim());
      else if (ev.error?.message) messages.push(ev.error.message.trim());
    } catch {
      // ignore non-JSON lines
    }
  }
  const last = messages[messages.length - 1] ?? '';
  return last.length > 360 ? `${last.slice(0, 360)}...` : last;
}

function requestImageCodex(
  prompt: string,
  references: string[],
  landscape: boolean,
  skipQuotaCheck: boolean,
): GeneratedImage {
  assertSubscriptionLogin();
  const version = execFileSync('codex', ['--version'], { encoding: 'utf-8' }).trim();
  const work = mkdtempSync(join(tmpdir(), 'charpipe-codex-'));
  try {
    const args = ['exec', '--skip-git-repo-check', '-s', 'workspace-write', '--json', '-C', work];
    if (references.length > 0) {
      const copies = references.map((refPath, i) => {
        const ext = extname(refPath) || '.png';
        const copy = join(work, `ref${i + 1}${ext}`);
        copyFileSync(resolve(refPath), copy);
        return copy;
      });
      args.push('-i', ...copies);
    }
    const events = execFileSync('codex', args, {
      cwd: work,
      env: subscriptionEnv(),
      encoding: 'utf-8',
      input: `${codexInstruction(landscape)}\n\n${prompt}`,
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: CODEX_TIMEOUT_MS,
      maxBuffer: 64 * 1024 * 1024,
    });
    const outFile = join(work, 'out.png');
    const original = /(\/[^\s'"]*\.codex\/generated_images\/[^\s'"]+\.png)/.exec(events)?.[1] ?? null;
    const imagePath = existsSync(outFile) ? outFile : original && existsSync(original) ? original : null;
    if (!imagePath) {
      const reply = extractCodexMessage(events);
      const hint = reply
        ? `Codex reply: ${reply}`
        : 'Verify ChatGPT login via `codex login status` or check whether the prompt requires a --ref image.';
      throw new Error(`Codex did not produce out.png. ${hint}`);
    }
    const usage = readCodexUsage(events);
    if (!skipQuotaCheck) {
      if (!usage) {
        throw new Error(
          'Could not read rate_limits from ~/.codex/sessions rollout JSONL. Pass --skip-quota-check if your Codex version changed its log format.',
        );
      }
      assertNoPaidCharge(usage);
      console.log(
        `  Quota: ChatGPT subscription, window used ${usage.used_percent ?? '?'}%, paid credits ${usage.credits_balance ?? '0'}`,
      );
    }
    return {
      bytes: new Uint8Array(readFileSync(imagePath)),
      tool: 'codex-cli',
      model: version,
      original,
      usage: usage ?? undefined,
    };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function requestImageCustomAgent(
  agentCmd: string,
  prompt: string,
  references: string[],
  landscape: boolean,
): GeneratedImage {
  if (!agentCmd.trim()) {
    throw new Error('Engine "custom" requires --agent-cmd "<command>" (or CHARPIPE_CONCEPT_CMD).');
  }
  assertSafeCustomCommand(agentCmd, '--agent-cmd');
  const work = mkdtempSync(join(tmpdir(), 'charpipe-agent-'));
  try {
    const outFile = join(work, 'out.png');
    const promptFile = join(work, 'prompt.txt');
    const orientation = landscape ? 'landscape 1536x1024' : 'portrait 1024x1536';
    const fullPrompt = `${codexInstruction(landscape)}\n\n${prompt}`;
    writeFileSync(promptFile, fullPrompt, 'utf-8');

    const refCopies = references.map((refPath, i) => {
      const ext = extname(refPath) || '.png';
      const copy = join(work, `ref${i + 1}${ext}`);
      copyFileSync(resolve(refPath), copy);
      return copy;
    });

    const resolvedCmd = agentCmd
      .replace(/\{out\}/g, outFile)
      .replace(/\{prompt_file\}/g, promptFile)
      .replace(/\{refs\}/g, refCopies.join(' '));

    const res = spawnSync(resolvedCmd, {
      cwd: work,
      shell: true,
      encoding: 'utf-8',
      input: fullPrompt,
      env: {
        ...process.env,
        CHARPIPE_OUT: outFile,
        CHARPIPE_PROMPT_FILE: promptFile,
        CHARPIPE_REFS: refCopies.join(','),
        CHARPIPE_ORIENTATION: orientation,
      },
      timeout: CODEX_TIMEOUT_MS,
      maxBuffer: 64 * 1024 * 1024,
    });

    if (res.stdout) process.stdout.write(res.stdout);
    if (res.stderr) process.stderr.write(res.stderr);
    if (res.error || res.status !== 0) {
      throw new Error(`Custom agent command failed (exit ${res.status ?? 1}): ${res.error?.message ?? ''}`.trim());
    }
    if (!existsSync(outFile)) {
      throw new Error(`Custom agent command finished but did not write ${outFile}`);
    }
    return {
      bytes: new Uint8Array(readFileSync(outFile)),
      tool: 'custom-agent',
      model: agentCmd.trim().split(/\s+/)[0] || 'custom',
      original: null,
    };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function printManualAgentBrief(prompt: string, outPath: string, refs: string[], landscape: boolean): void {
  const size = landscape ? '1536x1024 (landscape)' : '1024x1536 (portrait)';
  console.log('\n=== Universal AI Agent Handoff (Stage 1 Concept) ===');
  console.log('Paste the brief below into ANY AI Agent / IDE (Antigravity, Cursor, Windsurf, ChatGPT, Midjourney, ComfyUI):\n');
  console.log(`Target Output Path: ${resolve(outPath)}`);
  console.log(`Target Dimensions:  ${size}`);
  if (refs.length > 0) {
    console.log(`Reference Images:   ${refs.map((r) => resolve(r)).join(', ')}`);
  }
  console.log('\n--- PROMPT START ---');
  console.log(prompt);
  console.log('--- PROMPT END ---\n');
  console.log(`Once generated, save the PNG to ${outPath} and proceed to Stage 2.\n`);
}

async function requestImageOpenAI(
  prompt: string,
  references: string[],
  model: string,
  size: string,
  quality: string,
): Promise<GeneratedImage> {
  const common = { model, prompt, size, quality, output_format: 'png', background: 'opaque', n: 1 };
  let response: Response;
  if (references.length > 0) {
    const form = new FormData();
    for (const [k, v] of Object.entries(common)) form.append(k, String(v));
    for (const refPath of references) {
      form.append('image[]', new Blob([readFileSync(resolve(refPath))], { type: 'image/png' }), basename(refPath));
    }
    response = await fetch(`${API}/images/edits`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getApiKey()}` },
      body: form,
    });
  } else {
    response = await fetch(`${API}/images/generations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getApiKey()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(common),
    });
  }
  const body = (await response.json()) as { data?: { b64_json?: string }[]; error?: { message?: string } | string };
  const b64 = body.data?.[0]?.b64_json;
  if (!response.ok || !b64) {
    const msg = typeof body.error === 'string' ? body.error : body.error?.message;
    throw new Error(`OpenAI Image API HTTP ${response.status}: ${msg ?? 'no image returned'}`);
  }
  return {
    bytes: new Uint8Array(Buffer.from(b64, 'base64')),
    tool: 'openai-image',
    model,
    original: null,
  };
}

function utcStamp(): string {
  return `${new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-')}Z`;
}

function resolveOutputFile(outArg: string): string {
  const full = resolve(outArg);
  if (outArg.endsWith('/') || (existsSync(full) && statSync(full).isDirectory())) {
    mkdirSync(full, { recursive: true });
    return join(full, `${utcStamp()}.png`);
  }
  mkdirSync(dirname(full), { recursive: true });
  return full;
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      prompt: { type: 'string' },
      out: { type: 'string' },
      ref: { type: 'string', multiple: true },
      engine: { type: 'string', default: process.env.CHARPIPE_CONCEPT_ENGINE || 'codex' },
      'agent-cmd': { type: 'string', default: process.env.CHARPIPE_CONCEPT_CMD || '' },
      model: { type: 'string', default: 'gpt-image-1' },
      size: { type: 'string', default: '1024x1536' },
      quality: { type: 'string', default: 'high' },
      landscape: { type: 'boolean', default: false },
      yes: { type: 'boolean', default: false },
      'allow-paid': { type: 'boolean', default: false },
      'skip-quota-check': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  if (values.help || !values.prompt || !values.out) {
    console.log(`Usage:
  node stage1-concept/concept.ts --prompt <file.md[#anchor]> --out <file.png|dir/> [options]

Options:
  --ref <path>          Reference image (repeatable)
  --engine <mode>       codex (recommended) | custom | manual | openai
  --agent-cmd "<cmd>"   Command for --engine custom (receives prompt on stdin; {out}, {prompt_file})
  --landscape           Output 1536x1024 landscape instead of 1024x1536 portrait
  --yes                 Execute generation (omitting --yes runs dry-run plan only)
  --allow-paid          Required when --engine openai is selected
  --skip-quota-check    Skip Codex rollout JSONL quota verification
  --model <name>        OpenAI image model (default: gpt-image-1)
  --size <WxH>          OpenAI image size (default: 1024x1536)
  --quality <level>     OpenAI image quality (default: high)`);
    return values.help ? 0 : 2;
  }

  const engine = values.engine as Engine;
  if (!['codex', 'custom', 'manual', 'openai'].includes(engine)) {
    throw new Error(`Invalid --engine: ${values.engine} (expected codex, custom, manual, or openai)`);
  }
  const refs = values.ref ?? [];
  for (const r of refs) {
    if (!existsSync(resolve(r))) throw new Error(`Reference image not found: ${r}`);
  }
  const promptText = loadPrompt(values.prompt);
  console.log(`Concept Generation Plan`);
  console.log(`  Prompt:     ${values.prompt} (${promptText.length} chars)`);
  console.log(`  Output:     ${values.out}`);
  console.log(`  References: ${refs.length ? refs.join(', ') : 'none'}`);
  console.log(
    `  Engine:     ${engine}${engine === 'codex' ? ' (recommended)' : ''}${values.landscape ? ' (landscape 1536x1024)' : ' (portrait 1024x1536)'}`,
  );
  if (engine === 'custom' && values['agent-cmd']) {
    console.log(`  Agent Cmd:  ${values['agent-cmd']}`);
  }

  if (engine === 'manual') {
    printManualAgentBrief(promptText, values.out, refs, Boolean(values.landscape));
    return 0;
  }

  if (!values.yes) {
    console.log('Dry run only (pass --yes to execute, or use --engine manual for any GUI/IDE agent).');
    return 0;
  }

  if (engine === 'openai' && !values['allow-paid']) {
    throw new Error('Engine "openai" is pay-per-use. Pass --allow-paid explicitly to proceed.');
  }

  const result =
    engine === 'codex'
      ? requestImageCodex(promptText, refs, Boolean(values.landscape), Boolean(values['skip-quota-check']))
      : engine === 'custom'
        ? requestImageCustomAgent(values['agent-cmd'] || '', promptText, refs, Boolean(values.landscape))
        : await requestImageOpenAI(
            promptText,
            refs,
            values.model!,
            values.landscape ? '1536x1024' : values.size!,
            values.quality!,
          );

  const outFile = resolveOutputFile(values.out);
  writeFileSync(outFile, result.bytes);
  const recordPath = outFile.replace(/\.png$/i, '.json');
  const record = {
    prompt: values.prompt,
    references: refs,
    tool: result.tool,
    model: result.model,
    original: result.original,
    usage: result.usage ?? null,
    created_at: new Date().toISOString(),
  };
  writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`  Saved ${(result.bytes.byteLength / 1e6).toFixed(2)} MB -> ${outFile}`);
  console.log(`  Provenance -> ${recordPath}`);
  return 0;
}

process.exitCode = await main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  return 1;
});
