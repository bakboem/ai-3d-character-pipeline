# Contributing to `charpipe`

Thanks for helping. This repo is agent-agnostic: keep the 5-stage contract in [AGENTS.md](./AGENTS.md) accurate.

## Before you start

```bash
npm install
node bin/charpipe.mjs doctor --ci     # Node + Python (no Blender required)
npm test
npm run demo
node bin/charpipe.mjs qa examples/sample-character/sample_ranger.glb
```

If you have Blender installed, also run `node bin/charpipe.mjs doctor` (exit 0) and a Stage 3 dry inspection of your choice.

## Rules of the road

1. **No Mixamo animation files in git.** `clips.map` (a recipe) is fine. Baked Mixamo GLBs are not. Generate a procedural placeholder (`charpipe demo`) or load a locally baked library.
2. **No silent `--yes`.** Paid Stage 1 / Stage 2 commands must stay dry-run unless the user asked to spend quota/credits.
3. **Do not rewrite git history** or force-push `main`. If a sensitive binary must be purged, document `git filter-repo` for the owner; do not run it in a PR.
4. Keep Stage 5 tools callable through `charpipe motion <tool> --help` / `--json`.
5. Python CLI scripts should stay on the standard library. Blender scripts may use bundled `bpy` / `numpy` only.
6. Web Studio changes must keep loopback Host/Origin checks and the session token.

## PR checklist

- [ ] `npm test` and `npm run typecheck` pass
- [ ] `node bin/charpipe.mjs doctor --ci` passes
- [ ] `node bin/charpipe.mjs qa examples/sample-character/sample_ranger.glb` passes
- [ ] Docs (README / README.zh-CN.md / AGENTS.md) updated when behavior changes
- [ ] No new files under `workspace/`
- [ ] PR description uses the template

## Code layout

See the repository layout in [README.md](./README.md). New shared helpers belong in `lib/`. Stage-specific tools stay in `stageN-*/`.
