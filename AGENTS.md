# AGENTS.md — Universal AI Agent Instructions (`charpipe`)

This repository is **agent-agnostic**. Any AI coding agent or MCP host (**Antigravity, Cursor, Windsurf, Claude Code, Codex CLI, Gemini CLI, OpenCode, Cline, GitHub Copilot**, or custom CLI scripts) can operate all 5 stages of the 3D character production pipeline.

> **Recommended Presets (Optional):** `Codex CLI` (Stage 1 `$0` API concept generation via ChatGPT subscription) and `Claude Code CLI` (Stage 2 headless Tripo MCP runner) are supported out of the box as recommended presets — **never required**.

---

## 1. Quick Environment Check

```bash
npm run doctor              # Check core local tools (Node, Python, Blender, basisu) & detected AI agents/MCP hosts
npm run setup               # Preview platform-specific install commands
npm run setup -- --core-only --yes  # Install core local tools only (skip optional CLI agents)
```

---

## 2. Universal 5-Stage Contract

### Stage 1 — 4-View Concept Art (`stage1-concept/`)
Produce 4 orthographic A-pose PNGs (`front.png`, `left.png`, `back.png`, `right.png`) in `workspace/concepts/<name>/`:
- **Any IDE/GUI Agent (Antigravity, Cursor, Windsurf, Web, ComfyUI)**:
  ```bash
  node bin/charpipe.mjs concept gen --engine manual --prompt prompts/multiview/character_front.md --out workspace/concepts/<name>/front.png
  ```
  Then generate the image with your own image tool and save it to the target path.
- **Recommended CLI Preset (`codex`)**:
  ```bash
  node bin/charpipe.mjs concept gen --engine codex --prompt prompts/multiview/character_front.md --out workspace/concepts/<name>/front.png --yes
  ```
- **Any Custom Agent CLI (`custom`)**:
  ```bash
  node bin/charpipe.mjs concept gen --engine custom --agent-cmd "my-agent-gen --out {out}" --prompt prompts/multiview/character_front.md --out workspace/concepts/<name>/front.png --yes
  ```
- Before generating `back.png`, mask arms from `front.png` (`charpipe concept mask-arms`) so thumbs never leak onto the back view.

### Stage 2 — Tripo Studio MCP 3D Generation & Mixamo Auto-Rig (`stage2-tripo/`)
Connect **any** MCP host to the official Tripo Studio MCP server:
```json
{
  "mcpServers": {
    "tripo": {
      "type": "http",
      "url": "https://msapi.tripo3d.ai/mcp"
    }
  }
}
```
- **If you ARE an MCP-connected AI Agent (Antigravity, Cursor, Windsurf, Cline, Claude Desktop)**:
  Run `--runner manual` to print the exact tool plan (`tripo_create_image_upload_grant` → HTTP PUT → `tripo_multiview_to_model` with `smart_mesh`, `Nexus-v2.0-20260801`, `texture_quality="detailed"`, `face_limit=20000`, `quad=false` → `tripo_rig_model` `biped/mixamo` → `tripo_export_model` `format=glb` → `tripo_get_model_export`; if `tripo_get_model_asset` still returns `model_url`, download that instead), execute the MCP tool calls directly, download the GLB to `workspace/tripo/<name>/output/<name>_rig.glb`, and validate with `python3 stage2-tripo/check_glb.py`.
- **Headless CLI Runner (auto-detects `claude` [recommended] → `codex` → `gemini`, or `--runner custom`)**:
  ```bash
  node bin/charpipe.mjs tripo mcp --runner auto --name <name> --input-dir workspace/concepts/<name> --out-dir workspace/tripo/<name> --yes
  ```

### Stage 3 — Local Blender Refine & GLB Optimization (`stage3-refine/`, 100% Local & Free)
```bash
node bin/charpipe.mjs refine all --in workspace/tripo/<name>/output/<name>_rig.glb --out workspace/models/<name>.glb
```
Pass `--base workspace/models/<base>.glb` for swappable outfit variants (`< 0.5°` bone alignment + socket sync).

### Stage 4 — Mixamo Upload, Download & T→A Baking (`stage4-mixamo/`, 100% Local & Free)
```bash
node bin/charpipe.mjs mixamo decode workspace/models/<name>.glb workspace/mixamo/upload/<name>_dec.glb
node bin/charpipe.mjs mixamo to-fbx workspace/mixamo/upload/<name>_dec.glb workspace/mixamo/upload/<name>.fbx
```
Then bake downloaded Mixamo FBXs with `charpipe mixamo bake` and merge into a skeleton-only animation library.

### Stage 5 — Motion Repair & QA (`stage5-motion/`, 100% Local & Free)
19 deterministic CLI tools (`foot-ground`, `in-place`, `mirror`, `concat`, `wrist-align`, `strip-fingers`, etc.) — see `node bin/charpipe.mjs --help`.

---

## 3. Agent Guardrails

- **Never spend credits silently**: Always keep `--yes` off unless the user explicitly approves running a paid generation (Tripo ~130 credits / OpenAI API).
- **Keep `workspace/` out of Git**: Generated private assets belong in `workspace/` (gitignored).
- **Verify visually**: Launch `npm run ui` (`http://127.0.0.1:4173`) to inspect mesh triangles, wireframe, Mixamo bones, weapon sockets, and animations in Three.js.
