# AGENTS.md — Agent playbook for `charpipe`

This repository is **agent-agnostic**. Any AI coding agent or MCP host (**Antigravity, Cursor, Windsurf, Claude Code, Codex CLI, Gemini CLI, OpenCode, Cline, GitHub Copilot**, or a custom CLI) can operate all 5 stages.

Recommended presets (optional, never required): **Codex CLI** for Stage 1 `$0` API concept generation, **Claude Code CLI** for headless Tripo MCP.

---

## 0. Hard rules (do not skip)

| Rule | Detail |
|---|---|
| **Never add `--yes` unless the human explicitly approved spending** | Stage 1 Codex/OpenAI and Stage 2 Tripo (~130 credits) stay dry-run. `charpipe run` never auto-spends. |
| **Do not add extra Mixamo animation binaries** | The bundled demo library `examples/sample-character/sample_ranger_motion.glb` is an owner-approved local preview (Mixamo-baked via `clips.map`). Do not commit additional Mixamo FBX/`*_motion.glb` packs. Studio falls back to a procedural idle if that sample file is missing. |
| **Keep `workspace/` out of git** | Generated private assets belong there. |
| **Web Studio is not a shell** | Do not send `agentCmd` / `runnerCmd` through `/api/run`. Custom commands are CLI-only. |
| **HUMAN_GATE = stop** | Mixamo upload / Auto-Rigger / download is human-only. Write `workspace/<name>/status.json` and wait. |

Machine-readable pause line (always print on Mixamo):

```text
HUMAN_GATE id=mixamo_upload_download status=waiting
```

Resume: `node bin/charpipe.mjs mixamo gate --name <name> --complete`

---

## 1. Environment

```bash
npm install
node bin/charpipe.mjs doctor --json          # exit 1 if Node/Python/Blender missing
node bin/charpipe.mjs doctor --ci            # Node + Python only (CI / no Blender)
npm run setup                                # print install commands (no --yes)
npm run demo                                 # zero-cost dry-run + QA of the official sample
node bin/charpipe.mjs qa examples/sample-character/sample_ranger.glb
```

Python: **3.10+ standard library** for CLI scripts. Blender 4.x/5.x scripts use bundled `bpy` + `numpy`. See `requirements.txt`. Nothing to pip-install for doctor/demo/qa.

---

## 2. Orchestrator

```bash
node bin/charpipe.mjs run --name <name> --from concept --to motion
```

Default is **dry-run**. Writes `workspace/<name>/status.json` (`schema: 1`) with per-stage `state`:

`pending` | `planned` | `dry-run` | `HUMAN_GATE` | `blocked` | `done` | `failed` | `skipped`

Paid stages need **both** `--yes` **and** `--confirm-paid`, and even then `charpipe run` refuses to fire Tripo/Codex for you — it prints the exact command for the human to run.

Stage aliases: `concept|1|s1`, `tripo|2|s2`, `refine|3|s3`, `mixamo|4|s4`, `motion|5|s5`.

---

## 3. Five-stage contract

### Stage 1 — 4-view concept (`stage1-concept/`)

| | |
|---|---|
| **Inputs** | Prompt markdown in `prompts/multiview/character_{front,left,back,right}.md` |
| **Outputs** | `workspace/concepts/<name>/{front,left,back,right}.png` |
| **Success** | Four orthographic A-pose PNGs; fists consistent; **no front-facing thumbs on `back.png`** |
| **Fail / resume** | Re-run a single view. Before `back.png`, `charpipe concept mask-arms` (Blender) so thumbs cannot leak. |
| **Paid?** | Codex uses ChatGPT quota; `openai` is pay-per-use (`--allow-paid`). Dry-run unless `--yes`. |
| **Human gate** | Visual approval of 4 views. |

```bash
# Any IDE/GUI agent
node bin/charpipe.mjs concept gen --engine manual --prompt prompts/multiview/character_front.md --out workspace/concepts/<name>/front.png
# then save the generated PNG to that path

# Codex (only with explicit user --yes)
node bin/charpipe.mjs concept gen --engine codex --prompt prompts/multiview/character_front.md --out workspace/concepts/<name>/front.png --yes

# Custom CLI (never from Web Studio)
node bin/charpipe.mjs concept gen --engine custom --agent-cmd "my-agent-gen --out {out}" --prompt prompts/multiview/character_front.md --out workspace/concepts/<name>/front.png --yes
```

### Stage 2 — Tripo Studio MCP (`stage2-tripo/`)

| | |
|---|---|
| **Inputs** | `workspace/concepts/<name>/{front,left,back,right}.png` |
| **Outputs** | `workspace/tripo/<name>/output/<name>_rig.glb` + `record.json` |
| **Success** | `python3 stage2-tripo/check_glb.py --max-tris 22000 <glb>` exits 0 (22 Mixamo bones, sockets allowed as extras, texture present, 0 anims) |
| **Fail / resume** | Re-run with the same `--idempotency-prefix`; `record.json` skips completed uploads/tasks. |
| **Paid?** | **~130 Tripo credits**. Never pass `--yes` unless the user said so. |
| **Human gate** | Optional visual check of the GLB in `npm run ui`. |

MCP endpoint for any host:

```json
{ "mcpServers": { "tripo": { "type": "http", "url": "https://msapi.tripo3d.ai/mcp" } } }
```

Manual 4-step tool plan (`--runner manual`): `tripo_create_image_upload_grant` → HTTP PUT → `tripo_multiview_to_model` (`smart_mesh`, `Nexus-v2.0-20260801`, `texture_quality="detailed"`, `face_limit=20000`, `quad=false`) → `tripo_rig_model` `biped/mixamo` → `tripo_get_model_asset`.

```bash
node bin/charpipe.mjs tripo mcp --runner auto --name <name> --input-dir workspace/concepts/<name> --out-dir workspace/tripo/<name>
# add --yes only after the user confirms ~130 credits
```

Official Tripo site: `https://www.tripo3d.ai`. An optional invite/affiliate URL exists in `lib/env.mjs` (`TRIPO_STUDIO_AFFILIATE_URL`) and must stay disclosed if used.

### Stage 3 — Blender refine (`stage3-refine/`, local & free)

| | |
|---|---|
| **Inputs** | `workspace/tripo/<name>/output/<name>_rig.glb` |
| **Outputs** | `workspace/models/<name>.glb` |
| **Success** | `charpipe qa workspace/models/<name>.glb` exits 0 (tris budget, Mixamo bones, `socket_*` extras OK, baseColor texture) |
| **Fail / resume** | Re-run `refine all`. Outfit variants: `--base workspace/models/<base>.glb` (`< 0.5°` bone align + socket sync). |
| **Paid?** | No. Requires Blender. |
| **Human gate** | Optional: inspect wireframe / sockets in Studio. |

```bash
node bin/charpipe.mjs refine all --in workspace/tripo/<name>/output/<name>_rig.glb --out workspace/models/<name>.glb
node bin/charpipe.mjs refine hole-check --timeout-ms 25000 workspace/tripo/<name>/output/<name>_rig.glb
```

`hole-check` prints progress and aborts on `--timeout-ms` (default 25s). Use `--precise` only when you need the dense search.

### Stage 4 — Mixamo T→A bake (`stage4-mixamo/`) — **HUMAN_GATE**

| | |
|---|---|
| **Inputs** | `workspace/models/<name>.glb` |
| **Machine outputs** | `workspace/mixamo/upload/<name>.fbx` |
| **Human outputs** | FBX/ZIP in `workspace/mixamo/_inbox` |
| **Final outputs** | `workspace/animations/<name>.glb` (locally baked, do not commit Mixamo clips) |
| **Success** | Bake + merge; `charpipe qa --expect-anims workspace/animations/<name>.glb` |
| **Default download** | Mixamo website **Download** button |
| **Optional / ToS risk** | `stage4-mixamo/mixamo_page.js` unofficial export API — not default |

```bash
node bin/charpipe.mjs mixamo decode workspace/models/<name>.glb workspace/mixamo/upload/<name>_dec.glb
node bin/charpipe.mjs mixamo to-fbx workspace/mixamo/upload/<name>_dec.glb workspace/mixamo/upload/<name>.fbx
node bin/charpipe.mjs mixamo gate --name <name>
# human uploads, Auto-Rigger, downloads into _inbox
node bin/charpipe.mjs mixamo gate --name <name> --complete
node bin/charpipe.mjs mixamo collect --inbox workspace/mixamo/_inbox --out workspace/mixamo/raw --char <name>
node bin/charpipe.mjs mixamo bake --map examples/sample-character/clips.map --out workspace/animations/<name>.glb --models-dir workspace/models --mixamo-dir workspace/mixamo/raw --chars "<name>"
```

### Stage 5 — Motion repair (`stage5-motion-repair/`, local & free)

| | |
|---|---|
| **Inputs** | Locally baked `workspace/animations/<name>.glb` |
| **Outputs** | Repaired library GLB (same or `--out`) |
| **Success** | `charpipe motion <tool> --help` works; `--json` wrapper reports `ok` / `exitCode`; `charpipe qa --expect-anims` |
| **Paid?** | No. Some tools need Blender (`foot-ground`, `mirror`, `splice`, `aim-pitch`, `body-ground`). |

```bash
node bin/charpipe.mjs motion --help
node bin/charpipe.mjs motion in-place --help
node bin/charpipe.mjs motion in-place --json <lib.glb> <clip> --dry
```

---

## 4. Verification without credits

```bash
node bin/charpipe.mjs doctor --ci          # exit 0 on Node+Python even without Blender
node bin/charpipe.mjs doctor               # exit 1 if Blender missing (correct)
npm run demo                               # dry-run Stage 1+2, QA sample_ranger.glb, procedural idle
node bin/charpipe.mjs qa examples/sample-character/sample_ranger.glb
python3 stage2-tripo/check_glb.py examples/sample-character/sample_ranger.glb
npm run ui                                 # http://127.0.0.1:4173 — token is printed + injected
```

The official sample has `socket_*` joints in the skin. That is valid Stage 3 output; `check_glb.py` / `charpipe qa` must pass.

## 5. Visual check

`npm run ui` — mesh triangles, wireframe, Mixamo bones, weapon sockets, animations. Prefers bundled `sample_ranger_motion.glb` when present; otherwise plays a **procedural placeholder idle**.
