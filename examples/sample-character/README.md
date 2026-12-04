# Sample Character (`examples/sample-character`)

Placeholder 4-view orthographic A-pose silhouette diagrams (`front.png`, `left.png`, `back.png`, `right.png`) and an example Mixamo mapping file (`clips.map`) for testing the CLI and Web Studio with zero credits.

> Replace these 4 placeholder PNGs with your own Stage 1 Codex CLI 4-view concept art before running a real `--yes` Tripo Studio MCP generation.

## Zero-Cost Verification (Dry-Run)

```bash
npm run demo
```

## Real Tripo Studio MCP Run (~130 credits, ~86s)

```bash
# After placing your own front/left/back/right.png in workspace/concepts/my_char/
node bin/charpipe.mjs tripo mcp \
  --name my_char \
  --input-dir workspace/concepts/my_char \
  --out-dir workspace/tripo/my_char \
  --yes
```
