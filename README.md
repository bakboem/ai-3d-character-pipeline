<div align="center">

# AI 3D Character & Animation Pipeline (`charpipe`)

**Agent-Agnostic 4-View Concept Art → Tripo Studio MCP (Nexus v2) → Blender Rig/Weight Refine & Meshopt GLB → Mixamo T-to-A Baking → 19 Motion Repair Tools**

<sub>Works with <b>any AI Agent / MCP Host</b> (Antigravity, Cursor, Windsurf, Claude Code, Codex CLI, Gemini CLI, OpenCode, custom CLI) — <b>Codex CLI</b> &amp; <b>Claude Code</b> included as recommended presets · <a href="./AGENTS.md">AGENTS.md</a></sub>

[![CI](https://github.com/bakboem/ai-3d-character-pipeline/actions/workflows/ci.yml/badge.svg)](https://github.com/bakboem/ai-3d-character-pipeline/actions/workflows/ci.yml)
[![Live 3D Demo — senk.dev](https://img.shields.io/badge/Live%203D%20Demo-senk.dev-238636.svg)](https://senk.dev)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-Wise-9FE870?logo=wise&logoColor=163300)](https://wise.com/pay/me/fanb103)
[![License: MIT](https://img.shields.io/badge/License-MIT-2ea44f.svg)](./LICENSE)
[![Node.js >= 22.6](https://img.shields.io/badge/Node.js-%3E%3D22.6-339933.svg)](https://nodejs.org)
[![Blender 4.x / 5.x](https://img.shields.io/badge/Blender-4.x%20%2F%205.x-EA7600.svg)](https://www.blender.org)
[![Platforms](https://img.shields.io/badge/OS-macOS%20%7C%20Windows%20%7C%20Linux-58a6ff.svg)](#cross-platform-setup-macos--windows--linux)

**[English](./README.md)** &nbsp;·&nbsp; **[简体中文文档 (Chinese)](./README.zh-CN.md)** &nbsp;·&nbsp; **[Live WebGPU Showcase ↗ senk.dev](https://senk.dev)**

</div>

![End-to-End AI 3D Character Pipeline](./docs/assets/pipeline-showcase.jpg)

> **One solo developer, one automated pipeline — from a text prompt to a 60fps WebGPU-ready rigged & animated 3D character (~1.1 MB GLB) in minutes.**
>
> **Core Philosophy — Whole-Body Dressed Modeling:** Traditional modular RPG armor (stacking separate helmets, pauldrons, chestplates, and boots onto a base body) traps solo developers in endless skin-weight transfer and poke-through maintenance. This pipeline trades that maintenance burden for **rapid whole-body dressed generation**: generate each complete outfitted character in ~86s via Tripo MCP, lock its skeleton orientation to the base hero (`< 0.5°` via `align_bones.ts`), and **swap the entire ~1.1 MB GLB at runtime while sharing 100% of your Mixamo animation library** — zero armor-to-body clipping, zero manual weight painting per outfit.
>
> Production-tested shipping dozens of stylized heroes, swappable armor sets, and humanoid enemies for a real 3D web ARPG ([senk.dev](https://senk.dev)).

| Bottleneck in Indie 3D Workflows | Solved Automatically by `charpipe` |
|---|---|
| Modular armor weight-transfer & poke-through maintenance hell | **Whole-body dressed modeling**: rapid ~86s full-outfit generation + whole-mesh runtime swap sharing one animation library |
| Back-view concept images hallucinating front-facing thumbs | `mask_arms.py` auto-masks A-pose arms + locked 4-view fist geometry prompts |
| Fragile 10-minute browser clicking in Tripo Web Studio | **2 headless Tripo Studio MCP calls** (`smart_mesh` Nexus v2 + Mixamo rig, **~86s** server time) |
| Collapsed armor shoulders & backwards weapons on outfit swaps | `align_bones.ts` (**< 0.5°** bind-pose sync) + ray-cast hollow fist socket solver (`fist_socket.ts`) |
| Twisted arms when applying Mixamo T-Pose clips to A-Pose rigs | World-space Blender `COPY_TRANSFORMS` baking (`mixamo_char_bake.py`) + meshopt skeleton library |
| Sunken boots, drifting attacks, misaligned bows in raw mocap | **19 focused motion repair CLI tools** (`foot_ground`, `in-place`, `mirror`, `wrist-align`, ...) |

---

## Live Three.js / WebGPU Output & Character Gallery

<table>
  <tr>
    <td width="34%" align="center" valign="middle">
      <a href="https://senk.dev"><img src="./docs/assets/showcase-live.gif" alt="Live WebGPU Animated Showcase & Wireframe Topology Scan" width="100%" /></a>
      <br /><sub><b>Live Three.js / WebGPU Runtime</b><br/>Mixamo T→A baked animations + real-time wireframe scan (~1.1 MB GLB) · <a href="https://senk.dev">Try live at senk.dev ↗</a></sub>
    </td>
    <td width="66%" align="center" valign="middle">
      <a href="https://senk.dev"><img src="./docs/assets/models-gallery.jpg" alt="Game-Ready 3D Character Gallery" width="100%" /></a>
      <br /><sub><b>Production Character Outputs</b><br/>Tripo Studio MCP Nexus v2 (~21K tris, 4K tex, 65 Mixamo bones) &amp; refined WebGPU runtime assets</sub>
    </td>
  </tr>
</table>

> **Inspect these characters live in your browser (360° orbit, outfits & WebGPU runtime):** **[https://senk.dev](https://senk.dev)**

---

## 3-Minute Quickstart (Zero Credits Required)

Verify your local environment and run a **zero-cost dry-run** using the bundled 4-view sample character (`examples/sample-character/`) before spending any quota or credits:

```bash
git clone https://github.com/bakboem/ai-3d-character-pipeline.git
cd ai-3d-character-pipeline
npm install

# 1. Check Node, Python, Blender, Codex CLI, Claude Tripo MCP & basisu readiness
npm run doctor                 # exit 1 if Blender (or Node/Python) is missing
npm run doctor -- --ci         # CI / no-Blender: only Node + Python must pass

# (Optional) Preview or auto-install any missing local dependencies (macOS brew / Windows winget / npm / MCP)
npm run setup
npm run setup -- --yes

# 2. Run zero-cost end-to-end dry-run (0 Codex quota, 0 Tripo credits)
npm run demo
node bin/charpipe.mjs qa examples/sample-character/sample_ranger.glb

# 3. Launch the built-in local Web Studio (5-stage workbench + Three.js 3D GLB/rig/anim viewer)
npm run ui
# -> opens http://127.0.0.1:4173 (sample character + bundled sample_ranger_motion.glb; placeholder idle if that file is missing)
```

Ready to generate your first real 3D rigged GLB from the bundled sample? Connect **any MCP-capable AI agent** (Antigravity, Cursor, Windsurf, Claude Code, Codex CLI, Gemini CLI, or custom CLI) to Tripo Studio MCP (`https://msapi.tripo3d.ai/mcp`):

```json
// Standard MCP config for Cursor / Windsurf / Antigravity / Claude Desktop / etc.
{ "mcpServers": { "tripo": { "type": "http", "url": "https://msapi.tripo3d.ai/mcp" } } }
```

```bash
# Option A (Recommended CLI Preset — Claude Code):
claude mcp add --transport http --scope user --client-id studio-claude-code --callback-port 3000 tripo https://msapi.tripo3d.ai/mcp
claude mcp login tripo

# Run Stage 2 via auto-detected MCP CLI (claude [recommended] -> codex -> gemini), custom CLI, or IDE handoff (--runner manual):
node bin/charpipe.mjs tripo mcp \
  --runner auto \
  --name sample_ranger \
  --input-dir examples/sample-character \
  --out-dir workspace/tripo/sample_ranger \
  --yes
# (Estimated cost: ~130 Tripo credits, ~86s Tripo server time)
```

Agent orchestrator (default dry-run; Mixamo is a HUMAN_GATE; paid steps never auto-run):

```bash
node bin/charpipe.mjs run --name hero_01 --from concept --to motion
# status → workspace/hero_01/status.json
```

---

## Cost, Credits & Runtime Expectations

Every stage defaults to **dry-run** unless you explicitly pass `--yes`, and uses idempotency keys + quota guards so automation can never silently burn through your account:

| Stage | Tool / Service | Expected Cost per Character | Typical Time | Built-in Safety Guard |
|---|---|---|---|---|
| **1. Concept (4-View)** | Codex CLI (`concept.ts`) | **\$0 API fee** (ChatGPT subscription quota only) | ~60–90s / view | Verifies ChatGPT login, strips paid API keys, checks `~/.codex/sessions` rate limits |
| **2. 3D + Auto-Rig** | Tripo Studio MCP (`smart_mesh` Nexus v2 + Mixamo rig) | **~130 Tripo credits** (110 gen w/ 4K tex + 20 rig) | **~86s** Tripo server (~68s gen + ~18s rig) | Deterministic `idempotency_key` + `record.json` resume (no double-charging) |
| **3. Blender Refine & GLB** | Local Blender + `gltf-transform` / `meshoptimizer` | **Free** (100% local) | ~45–60s | `check_glb.py` + `face_rig.py --check` + `< 0.5°` bone alignment gates |
| **4. Mixamo Bake** | Mixamo Web + Local Blender (`mixamo_char_bake.py`) | **Free** (commercial use allowed) | ~1–2 min bake (30s download throttle) | 30s delay between Mixamo exports; never touches `~/Downloads` |
| **5. Motion Repair** | 19 local Node/Blender CLI utilities | **Free** (100% local) | Seconds / clip | Non-destructive output flags & verification metrics |

---

## Cross-Platform Setup (macOS / Windows / Linux)

Although built on Apple Silicon macOS, the entire CLI and all Python/Node scripts work on **macOS, Windows, and Linux**. Blender is auto-detected from standard install locations (`C:\Program Files\Blender Foundation\Blender *\blender.exe`, `/Applications/Blender.app/...`, or `PATH`), and can be explicitly overridden anywhere via `BLENDER_BIN` or `pipeline.config.json`:

```bash
# macOS
export BLENDER_BIN="/Applications/Blender.app/Contents/MacOS/Blender"

# Linux
export BLENDER_BIN="/usr/bin/blender"
```

```powershell
# Windows (PowerShell)
$env:BLENDER_BIN = "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe"
node bin/charpipe.mjs doctor
```

```bat
:: Windows (CMD)
set BLENDER_BIN=C:\Program Files\Blender Foundation\Blender 5.2\blender.exe
node bin/charpipe.mjs doctor
```

Or persist it once in `pipeline.config.json` (`node bin/charpipe.mjs init`):

```json
{
  "blender": "C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe"
}
```

> **Note on Bash scripts**: `stage4-mixamo/bake_library.sh` and `preview_videos.sh` run natively on macOS/Linux and via Git Bash or WSL on Windows. All individual Node/Python tools (`mixamo bake-one`, `mixamo merge`, `refine all`, `tripo mcp`, `concept gen`, and all Stage 5 repair scripts) run natively on Windows PowerShell/CMD with zero bash dependency.
> **Note on `basisu` (KTX2)**: Optional. Install via `brew install basis_universal` (macOS) or build from [BinomialLLC/basis_universal](https://github.com/BinomialLLC/basis_universal), or simply pass `--no-ktx2` to encode textures as WebP.
> **Note on Python**: CLI scripts (`check_glb.py`, Tripo dry-run, collectors) use the **Python 3.10+ standard library only** — see `requirements.txt`. Blender scripts run inside Blender 4.x / 5.x and use the bundled `bpy` + `numpy`. There is nothing to `pip install` for `doctor` / `demo` / `qa`.

---

## Why This Exists (Battle-Tested Problems Solved)

1. **Back-view thumb hallucinations (Stage 1)**: Image models copy front-facing hands onto back views. `mask_arms.py` automatically masks A-pose arms/fists on the front reference before generating the back view, paired with locked 4-view fist geometry prompts (`prompts/hands/`).
2. **Accidental API billing (Stage 1)**: `concept.ts` verifies ChatGPT subscription login (`codex login status`), strips paid API keys from child environments, forces single-shot generation, and inspects `~/.codex/sessions/*.jsonl` rate limits after every image.
3. **Brittle Tripo browser clicking & texture seam artifacts (Stage 2)**: Replaces 10-minute browser automation with 2 headless **Tripo Studio Official MCP** calls (`smart_mesh` Nexus v2 + `tripo_rig_model`). Direct low-poly generation avoids face distortion caused by segmenting before texturing or unbaked remeshing.
4. **AI auto-rigging deformation bugs (Stage 3)**:
   - `face_rig.py`: Repositions misaligned Neck/Head bones to match mesh anatomy and isolates head/face weights so arm swings never distort the face.
   - `torso_weights.py` / `arm_weights.py`: Removes clavicle/upper-arm weight bleed across chest and neck.
   - `align_feet.ts`: Fixes the 24°–35° bind-pose foot tilt that causes boots to clip or hover under shared Mixamo clips.
   - `align_bones.ts` + `set_hand_sockets.ts`: Aligns independently rigged outfit variants to a base character's bone world orientations (< 0.5° tolerance) without moving rest-pose vertices, eliminating shoulder collapse and backwards weapons.
   - `fist_socket.ts` / `hole_check.ts`: Ray-casts hollow fist geometry to find the grip bore centerline and auto-align weapon sockets.
   - `add_root.ts`: Injects `Armature -> Root (-90° X) -> Hips` so Tripo MCP/Canvas rigs play Mixamo animation libraries upright.
5. **Mixamo T-Pose vs. Game A-Pose mismatch (Stage 4)**: Copying raw local rotations from Mixamo's T-pose onto an A-pose character twists the arms. `mixamo_char_bake.py` performs world-space `COPY_TRANSFORMS` baking in Blender onto each character's own skeleton before merging into a compact skeleton-only meshopt GLB.
6. **Imperfect raw mocap clips (Stage 5)**: 19 focused CLI tools fix grounded feet/bodies, strip root drift (`clip_in_place.mjs`), splice upper/lower body tracks, mirror left↔right, clamp extreme wrist twist, and solve per-clip wrist rotations to keep bows/weapons aligned to a target axis (`socket_wrist_align.ts`).

---

## Stage-by-Stage Usage

### Stage 1: Generate 4-View Concept Art (Codex CLI)

```bash
# Generate front view (pass --yes to execute; omit --yes for dry-run)
node bin/charpipe.mjs concept gen \
  --prompt prompts/multiview/character_front.md \
  --out workspace/concepts/hero_01/front.png --yes

# Once front.png is approved, auto-mask arms & generate left/back/right
node bin/charpipe.mjs concept batch \
  --out-dir workspace/concepts/hero_01 \
  --front workspace/concepts/hero_01/front.png \
  --front-prompt prompts/multiview/character_front.md \
  --back-prompt prompts/multiview/character_back.md \
  --left-prompt prompts/multiview/character_left.md \
  --right-prompt prompts/multiview/character_right.md \
  --views left,back,right --yes

# Stitch 4 views into a review contact sheet
node bin/charpipe.mjs concept review \
  --out workspace/concepts/hero_01/review.png \
  workspace/concepts/hero_01/{front,left,back,right}.png
```

### Stage 2: Reconstruct & Auto-Rig via Tripo Studio Official MCP

```bash
node bin/charpipe.mjs tripo mcp \
  --name hero_01 \
  --input-dir workspace/concepts/hero_01 \
  --out-dir workspace/tripo/hero_01 --yes

# Render orthographic check views + tight face close-up
node bin/charpipe.mjs tripo render workspace/tripo/hero_01/output/hero_01_rig.glb workspace/tripo/hero_01/check
node bin/charpipe.mjs tripo render workspace/tripo/hero_01/output/hero_01_rig.glb workspace/tripo/hero_01/head head
```

See [docs/tripo-mcp-guide.md](./docs/tripo-mcp-guide.md) for Tripo MCP benchmarks, pitfalls, and the legacy web canvas fallback (`stage2-tripo/legacy-canvas/`).

### Stage 3: Blender Refinement & GLB Optimization

```bash
# Base character full chain (check -> face_rig -> refine_body -> torso_weights -> process -> align_feet -> add_root)
node bin/charpipe.mjs refine all \
  --in workspace/tripo/hero_01/output/hero_01_rig.glb \
  --out workspace/models/hero_01.glb

# Outfit/variant character aligned to a base character (< 0.5° bone tolerance + hand socket sync)
node bin/charpipe.mjs refine all \
  --in workspace/tripo/hero_01_armor/output/hero_01_armor_rig.glb \
  --out workspace/models/hero_01_armor.glb \
  --base workspace/models/hero_01.glb

# Optional: Auto-align weapon sockets to hollow fist through-holes
node bin/charpipe.mjs refine fist-socket --write --side R workspace/models/hero_01.glb
```

### Stage 4: Mixamo Upload, Batch Download & T-to-A Baking

```bash
# 1. Decode compressed GLB and export Mixamo-ready FBX
node bin/charpipe.mjs mixamo decode workspace/models/hero_01.glb /tmp/hero_01_dec.glb
node bin/charpipe.mjs mixamo to-fbx /tmp/hero_01_dec.glb workspace/mixamo/upload/hero_01.fbx

# 2. HUMAN_GATE: upload hero_01.fbx on mixamo.com, Auto-Rigger, download packs with the
#    website button into workspace/mixamo/_inbox (default). Then:
node bin/charpipe.mjs mixamo gate --name hero_01
node bin/charpipe.mjs mixamo collect \
  --inbox workspace/mixamo/_inbox \
  --out workspace/mixamo/raw \
  --char hero_01 \
  --since "$(date +%s)" \
  --kind pack "Pro Melee Axe Pack"

# 3. Bake T-Pose Mixamo FBX clips onto A-Pose character skeleton & merge into shared GLB library
node bin/charpipe.mjs mixamo bake \
  --map examples/sample-character/clips.map \
  --out workspace/animations/combat.glb \
  --models-dir workspace/models \
  --mixamo-dir workspace/mixamo/raw \
  --work-dir /tmp/bake_combat \
  --chars "hero_01"
```

See [docs/mixamo-workflow.md](./docs/mixamo-workflow.md) for the HUMAN_GATE checklist. Manual Mixamo website download is the default path. `mixamo_page.js` (unofficial export APIs) is optional and may violate Adobe Mixamo terms — use at your own risk.

### Stage 5: Motion Repair & QA (19 Tools)

```bash
# Lift sunken feet above ground on a baked GLB (before merge)
node bin/charpipe.mjs motion foot-ground --in /tmp/bake_hero_01.glb --out /tmp/bake_hero_01_gnd.glb

# Strip horizontal drift for an in-place attack clip
node bin/charpipe.mjs motion in-place workspace/animations/combat.glb attack_slash__hero_01

# Mirror a right-handed clip to left-handed
node bin/charpipe.mjs motion mirror --in /tmp/bake_hero_01.glb --out /tmp/bake_hero_01_mir.glb

# Concatenate two clips with 0.15s crossfade and 1.2x speed on the second clip
node bin/charpipe.mjs motion concat workspace/animations/combat.glb workspace/animations/combo.glb \
  combo_12__hero_01=slash_1__hero_01+slash_2__hero_01@0.15/1.2

# Keep weapon/bow socket vertical (+Y) during aim frames with smooth 0.2s release
node bin/charpipe.mjs motion wrist-align \
  --model workspace/models/hero_01.glb \
  --lib workspace/animations/combat.glb \
  --out workspace/animations/combat_fixed.glb \
  --socket socket_grip_R --keep \
  --clips '[{"clip":"bow_shoot__hero_01","dir":[0,1,0],"until":0.37,"fade":0.2}]'
```

---

## Repository Layout

```text
├── bin/charpipe.mjs             # Unified CLI (`doctor`, `demo`, `qa`, `run`, `init`, and all 5 stages)
├── lib/                         # Shared helpers (doctor, QA, status.json, Studio security, motion wrapper)
├── pipeline.config.example.json # Example configuration file
├── examples/sample-character/   # 4-view PNGs + sample_ranger.glb + sample_ranger_motion.glb + clips.map
├── prompts/                     # Reusable orthographic 4-view & fist redraw prompt templates
├── stage1-concept/              # Codex CLI generator, arm/poly masks, batch & review sheet tools
├── stage2-tripo/                # Official Tripo Studio MCP runner, GLB check, renders + legacy-canvas/
├── stage3-refine/               # Blender weight/rig scripts + glTF/GLB optimization & socket tools
├── stage4-mixamo/               # GLB->FBX, optional Mixamo console helper, collector, T->A baker & preview
├── stage5-motion-repair/        # 19 animation repair utilities (grounding, in-place, mirror, wrist...)
└── docs/                        # Visual assets & deep-dive workflow guides
```

---

## Third-Party Terms Notice

- **Codex CLI / OpenAI**: Follow OpenAI's usage terms for ChatGPT subscriptions and image generation.
- **Tripo Studio**: Models generated via Tripo Studio are subject to Tripo's license and credit system. Links in this repo default to the official site `https://www.tripo3d.ai`. An optional invite/affiliate URL is defined as `TRIPO_STUDIO_AFFILIATE_URL` in `lib/env.mjs` (`https://tripo.pxf.io/...`) — it is **not** the default, and is an affiliate/invite link if you choose to use it.
- **Mixamo**: Mixamo animations are **free for commercial use in shipped games/apps**. Do not use Mixamo files to train ML models. This repo ships one **local-demo** Mixamo-baked library, `examples/sample-character/sample_ranger_motion.glb` (from `clips.map`), so Studio/`npm run demo` can preview clips without a Mixamo login. Additional Mixamo packs should be baked locally into gitignored `workspace/`. The canonical bone hierarchy (`stage4-mixamo/biped_skeleton.glb`) contains 0 meshes/textures/clips; the sample ranger art, GLB, and motion file are for pipeline evaluation only.

## Built With This Pipeline

Want to see dozens of characters, swappable armor sets, and Mixamo animations produced by this exact pipeline running live in WebGPU? Visit **[senk.dev](https://senk.dev)**.

## Support

If this pipeline saved you hours of 3D rigging, Mixamo baking, or armor weight debugging, consider buying me a coffee via Wise (any amount):

[![Buy Me a Coffee via Wise](https://img.shields.io/badge/☕%20Buy%20Me%20a%20Coffee-Wise-9FE870?style=for-the-badge&logo=wise&logoColor=163300)](https://wise.com/pay/me/fanb103)

## License

- **Code, scripts, prompts, Web Studio & docs**: [MIT License](./LICENSE) © bakboem (BAI FAN)
- **Sample character art, 3D model & demo motion (`examples/sample-character/` PNGs, `sample_ranger.glb`, `sample_ranger_motion.glb`)**: **All Rights Reserved — Non-Commercial Demo & Testing Only**. The motion GLB is Mixamo-baked for this repo's local preview. See [examples/sample-character/LICENSE.md](./examples/sample-character/LICENSE.md).
- **Tripo logos** in `docs/assets/tripo-logo-*.png` are third-party marks, not covered by the sample All Rights Reserved claim.
