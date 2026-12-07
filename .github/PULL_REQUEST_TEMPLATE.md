## Summary

<!-- What changed and why. -->

## Checklist (A / B / C)

- [ ] **A. License / safety** — do not add extra Mixamo packs beyond the bundled sample motion GLB; Studio CSRF/token/path checks; Mixamo helper still optional; Tripo links are official unless affiliate is disclosed
- [ ] **B. Engineering hygiene** — docs, LICENSE, Python notes, paths, templates
- [ ] **C. Agent autonomy** — `doctor --json/--ci`, `qa`, `run`, HUMAN_GATE, Stage 5 `--help/--json`, hole-check timeout/progress

## Verification

```bash
npm test
node bin/charpipe.mjs doctor --ci
npm run demo
node bin/charpipe.mjs qa examples/sample-character/sample_ranger.glb
```

- [ ] I did **not** merge, rewrite history, or force-push
- [ ] I did **not** add `--yes` as a default

## Review notes

<!-- Items you judged incorrect in a prior review, or could not verify (e.g. Blender headless). -->
