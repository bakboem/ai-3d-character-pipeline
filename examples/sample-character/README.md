# Sample Character (`examples/sample-character`)

Complete 2D → 3D reference bundle (**Cold Elf Ranger**) included for zero-cost verification of the CLI and `charpipe Studio` Web UI:

- **Stage 1 (4-View Orthographic Inputs)**: `front.png`, `left.png`, `back.png`, `right.png` — clean A-pose orthographic reference views ready for Stage 2 Tripo Studio MCP.
- **Stage 3 (Game-Ready Rigged GLB)**: `sample_ranger.glb` (~985 KB) — refined Mixamo-rigged character with Meshopt + KTX2 compression and hand/weapon sockets.
- **Stage 4–5 (Demo motion library)**: `sample_ranger_motion.glb` + `clips.map` — Mixamo-baked clips for local Studio/`npm run demo` preview. If this GLB is absent, the viewer falls back to a procedural placeholder idle. Additional Mixamo packs should be baked locally (`charpipe mixamo bake`), not added as extra git binaries.

> **Asset Copyright Notice:** Code in this repository is MIT-licensed, but the sample character images, 3D model (`sample_ranger.glb`), and Mixamo-derived motion file (`sample_ranger_motion.glb`) in this folder are **All Rights Reserved — Non-Commercial Demo & Pipeline Testing Only**. See [LICENSE.md](./LICENSE.md).

## Zero-Cost Verification (Dry-Run + 3D Preview)

```bash
npm run demo
npm run ui
node bin/charpipe.mjs qa examples/sample-character/sample_ranger.glb
```

## Real Tripo Studio MCP Run (~130 credits, ~86s)

```bash
node bin/charpipe.mjs tripo mcp \
  --name sample_ranger \
  --input-dir examples/sample-character \
  --out-dir workspace/tripo/sample_ranger \
  --yes
```
