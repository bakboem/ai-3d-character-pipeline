/**
 * Map Studio `/api/run` payloads to `charpipe` argv.
 *
 * Security contract:
 *   - Never forward `agentCmd` / `runnerCmd` (those run with shell=True and
 *     can inject docker --privileged / host mounts). Custom engines remap
 *     to `manual` handoff.
 *   - Paid stages (`concept-gen`, `tripo-mcp`) only receive `--yes` when the
 *     client also sends `confirmPaid: true`.
 */
import { VALID_CHECK_IDS } from './env.mjs';

export const PAID_ACTIONS = new Set(['concept-gen', 'tripo-mcp']);

export function assertPaidConfirmation(action, params) {
  if (!PAID_ACTIONS.has(action)) return;
  if (params?.yes && params?.confirmPaid !== true) {
    throw new Error(
      'Paid/credit-spending steps require an explicit confirmPaid: true (UI confirm dialog). ' +
        'The Studio will not silently pass --yes.',
    );
  }
}

export function buildCharpipeArgs(payload) {
  const { action, params = {} } = payload ?? {};
  switch (action) {
    case 'demo':
      return ['demo'];
    case 'doctor':
      return ['doctor'];
    case 'setup': {
      const args = ['setup'];
      if (params.coreOnly) args.push('--core-only');
      if (params.only) {
        const clean = String(params.only)
          .split(',')
          .map((s) => s.trim())
          .filter((s) => VALID_CHECK_IDS.has(s));
        if (clean.length > 0) args.push('--only', clean.join(','));
      }
      if (params.yes) args.push('--yes');
      return args;
    }
    case 'concept-gen': {
      let engine = ['codex', 'custom', 'manual', 'openai'].includes(String(params.engine))
        ? String(params.engine)
        : 'codex';
      // UI must never forward arbitrary shell commands; custom engine is CLI-only.
      if (engine === 'custom') engine = 'manual';
      const args = [
        'concept', 'gen',
        '--engine', engine,
        '--prompt', String(params.prompt || 'prompts/multiview/character_front.md'),
        '--out', String(params.out || 'workspace/concepts/hero_01/front.png'),
      ];
      if (params.ref) args.push('--ref', String(params.ref));
      if (params.landscape) args.push('--landscape');
      if (engine === 'openai' && params.yes) args.push('--allow-paid');
      if (params.yes) args.push('--yes');
      return args;
    }
    case 'tripo-mcp': {
      let runner = ['auto', 'claude', 'codex', 'gemini', 'custom', 'manual'].includes(String(params.runner))
        ? String(params.runner)
        : 'auto';
      if (runner === 'custom') runner = 'manual';
      const args = [
        'tripo', 'mcp',
        '--name', String(params.name || 'sample_ranger'),
        '--input-dir', String(params.inputDir || 'examples/sample-character'),
        '--out-dir', String(params.outDir || 'workspace/tripo/sample_ranger'),
        '--runner', runner,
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
