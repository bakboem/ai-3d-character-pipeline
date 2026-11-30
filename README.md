# AI 3D Character Pipeline (`charpipe`)

[English](./README.md) | [简体中文](./README.zh-CN.md)

An end-to-end, production-tested open-source pipeline for turning 2D concept prompts into **game-ready, rigged, animated, WebGL/WebGPU-optimized GLB characters**:

```text
[1] Codex CLI (4-View Concept Art)
        │  A-pose orthographic sheets, subscription quota guard, anti-thumb arm masking
        ▼
[2] Tripo Studio MCP (3D Mesh + Auto-Rig)
        │  Nexus v2 smart_mesh (20K tris + 4K texture) -> Mixamo biped rig -> GLB validation
        ▼
[3] Blender Refinement & GLB Optimization
        │  Neck/Head/Torso weight cleanup, +Z alignment, UV seam weld, sockets, KTX2 + meshopt,
        │  flat-foot bind fix, multi-outfit bone alignment (< 0.5°), Root injection
        ▼
[4] Mixamo Upload, Batch Download & T-to-A Baking
        │  GLB->FBX upload prep, 30s rate-limit-safe batch download, side-by-side preview videos,
        │  world-space COPY_TRANSFORMS baking (T-Pose -> A-Pose) -> shared animation GLB library
        ▼
[5] Motion Repair & QA Toolkit
           Foot/body grounding, in-place stripping, mirror, splice, concat, reverse,
           hips/root offsets, finger stripping, wrist twist clamp & weapon-socket wrist solver
```

Built from shipping dozens of stylized characters, multi-outfit armor variants, and humanoid enemies for a real-time 3D web ARPG. Every script in this repo exists to solve a specific failure mode encountered in production.

---

## Why This Exists (Battle-Tested Problems Solved)

1. **Back-view thumb hallucinations (Stage 1)**: Image models copy front-facing hands onto back views. `mask_arms.py` automatically masks A-pose arms/fists on the front reference before generating the back view, paired with locked 4-view fist geometry prompts (`prompts/hands/`).
2. **Accidental API billing (Stage 1)**: `concept.ts` verifies ChatGPT subscription login (`codex login status`), strips paid API keys from child environments, forces single-shot generation, and inspects `~/.codex/sessions/*.jsonl` rate limits after every image.
3. **Brittle Tripo browser clicking & texture seam artifacts (Stage 2)**: Replaces 10-minute browser automation with 2 headless **Tripo Studio Official MCP** calls (`smart_mesh` Nexus v2 + `tripo_rig_model`). Direct low-poly generation avoids the face distortion caused by segmenting before texturing or unbaked remeshing.
4. **AI auto-rigging deformation bugs (Stage 3)**:
   - `face_rig.py`: Repositions misaligned Neck/Head bones to match mesh anatomy and isolates head/face weights so arm swings never distort the face.
   - `torso_weights.py` / `arm_weights.py`: Removes clavicle/upper-arm weight bleed across chest and neck.
   - `align_feet.ts`: Fixes the 24°–35° bind-pose foot tilt that causes boots to clip into the floor under shared Mixamo clips.
   - `align_bones.ts` + `set_hand_sockets.ts`: Aligns independently rigged outfit variants to a base character's bone world orientations (< 0.5° tolerance) without moving rest-pose vertices, eliminating shoulder collapse and backwards weapons.
   - `fist_socket.ts` / `hole_check.ts`: Ray-casts hollow fist geometry to find the grip bore centerline and auto-align weapon sockets.
   - `add_root.ts`: Injects `Armature -> Root (-90° X) -> Hips` so Tripo MCP/Canvas rigs play Mixamo animation libraries upright.
5. **Mixamo T-Pose vs. Game A-Pose mismatch (Stage 4)**: Copying raw local rotations from Mixamo's T-pose onto an A-pose character twists the arms. `mixamo_char_bake.py` performs world-space `COPY_TRANSFORMS` baking in Blender onto each character's own skeleton before merging into a tiny skeleton-only meshopt GLB.
6. **Imperfect raw mocap clips (Stage 5)**: 19 focused CLI tools fix grounded feet/bodies, strip root drift (`clip_in_place.mjs`), splice upper/lower body tracks, mirror left↔right, clamp extreme wrist twist, and solve per-clip wrist rotations to keep bows/weapons aligned to a target axis (`socket_wrist_align.ts`).

---

## Prerequisites

| Dependency | Required By | Notes |
|---|---|---|
| **Node.js >= 22.6** | CLI, Stages 1, 3, 4, 5 | Runs `.ts` scripts natively via Node type stripping |
| **Python 3.10+** | Stages 1, 2, 3, 4, 5 | Standard library only (optional `pillow` for faster contact sheets) |
| **Blender 4.x / 5.x** | Stages 1, 2, 3, 4, 5 | Set `BLENDER_BIN` or configure `pipeline.config.json` |
| **Codex CLI** | Stage 1 | Logged in via ChatGPT subscription (`codex login status`) |
| **Claude Code CLI + Tripo MCP** | Stage 2 | Official Tripo Studio MCP (`https://msapi.tripo3d.ai/mcp`) |
| **`basisu`** *(optional)* | Stage 3 (KTX2) | `brew install basis_universal` (or pass `--no-ktx2` for WebP) |

---

## Quick Start

```bash
# 1. Install Node dependencies
npm install

# 2. Initialize local pipeline.config.json and verify local tools
node bin/charpipe.mjs init
node bin/charpipe.mjs doctor
```

### Stage 1: Generate 4-View Concept Art (Codex CLI)

```bash
# Dry-run plan (default — no quota spent until --yes is passed)
node bin/charpipe.mjs concept gen \
  --prompt prompts/multiview/character_front.md \
  --out workspace/concepts/hero_01/front.png

# Generate front view using ChatGPT subscription quota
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

# Build a 4-view review contact sheet
node bin/charpipe.mjs concept review \
  --out workspace/concepts/hero_01/review.png \
  workspace/concepts/hero_01/{front,left,back,right}.png
```

### Stage 2: Reconstruct & Auto-Rig via Tripo Studio Official MCP

One-time OAuth setup:

```bash
claude mcp add --transport http --scope user --client-id studio-claude-code --callback-port 3000 tripo https://msapi.tripo3d.ai/mcp
claude mcp login tripo
```

Run the 2-step `smart_mesh` (Nexus v2, 20K tris, 4K texture) + Mixamo auto-rig pipeline:

```bash
# Dry-run first
node bin/charpipe.mjs tripo mcp \
  --name hero_01 \
  --input-dir workspace/concepts/hero_01 \
  --out-dir workspace/tripo/hero_01

# Execute (resumable via record.json with idempotency keys)
node bin/charpipe.mjs tripo mcp \
  --name hero_01 \
  --input-dir workspace/concepts/hero_01 \
  --out-dir workspace/tripo/hero_01 --yes

# Render orthographic check views + face close-up
node bin/charpipe.mjs tripo render workspace/tripo/hero_01/output/hero_01_rig.glb workspace/tripo/hero_01/check
node bin/charpipe.mjs tripo render workspace/tripo/hero_01/output/hero_01_rig.glb workspace/tripo/hero_01/head head
```

See [docs/tripo-mcp-guide.md](./docs/tripo-mcp-guide.md) for the full Tripo MCP benchmark, pitfalls, and legacy web canvas fallback (`stage2-tripo/legacy-canvas/`).

### Stage 3: Blender Refinement & GLB Optimization

```bash
# Full Stage 3 chain on a base character
node bin/charpipe.mjs refine all \
  --in workspace/tripo/hero_01/output/hero_01_rig.glb \
  --out workspace/models/hero_01.glb

# Outfit/variant character aligned to a base character (< 0.5° bone tolerance + hand socket sync)
node bin/charpipe.mjs refine all \
  --in workspace/tripo/hero_01_armor/output/hero_01_armor_rig.glb \
  --out workspace/models/hero_01_armor.glb \
  --base workspace/models/hero_01.glb

# Optional: Auto-align weapon sockets to hollow fist holes
node bin/charpipe.mjs refine fist-socket --write --side R workspace/models/hero_01.glb
```

### Stage 4: Mixamo Upload, Batch Download & T-to-A Baking

```bash
# 1. Decode compressed GLB and export Mixamo-ready FBX
node bin/charpipe.mjs mixamo decode workspace/models/hero_01.glb /tmp/hero_01_dec.glb
node bin/charpipe.mjs mixamo to-fbx /tmp/hero_01_dec.glb workspace/mixamo/upload/hero_01.fbx

# 2. Upload hero_01.fbx in Mixamo web UI, then paste stage4-mixamo/mixamo_page.js into DevTools Console
#    and collect downloaded packs from your configured inbox:
node bin/charpipe.mjs mixamo collect \
  --inbox workspace/mixamo/_inbox \
  --out workspace/mixamo/raw \
  --char hero_01 \
  --since "$(date +%s)" \
  --kind pack "Pro Melee Axe Pack"

# 3. Bake T-Pose Mixamo FBX clips onto A-Pose character skeleton & merge into shared GLB library
node bin/charpipe.mjs mixamo bake \
  --map clips.map \
  --out workspace/animations/combat.glb \
  --models-dir workspace/models \
  --mixamo-dir workspace/mixamo/raw \
  --work-dir /tmp/bake_combat \
  --chars "hero_01"
```

See [docs/mixamo-workflow.md](./docs/mixamo-workflow.md) for detailed Mixamo download, rate-limit safety, preview video rendering, and mapping file formats.

### Stage 5: Motion Repair & QA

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
├── bin/charpipe.mjs             # Unified CLI entrypoint (`doctor`, `init`, and all 5 stages)
├── lib/config.mjs               # Cross-platform config & Blender auto-discovery
├── pipeline.config.example.json # Example configuration file
├── prompts/                     # Reusable orthographic 4-view & fist redraw prompt templates
├── stage1-concept/              # Codex CLI generator, arm/poly masks, batch & review sheet tools
├── stage2-tripo/                # Official Tripo Studio MCP runner, GLB check, renders + legacy-canvas/
├── stage3-refine/               # Blender weight/rig scripts + glTF/GLB optimization & socket tools
├── stage4-mixamo/               # GLB->FBX, Mixamo console batch helper, collector, T->A baker & preview
├── stage5-motion-repair/        # 19 animation repair utilities (grounding, in-place, mirror, wrist...)
└── docs/                        # Deep-dive workflow & pitfall documentation
```

---

## Third-Party Terms Notice

- **Codex CLI / OpenAI**: Follow OpenAI's usage terms for ChatGPT subscriptions and image generation.
- **Tripo Studio**: Models generated via Tripo Studio are subject to Tripo's license and credit system.
- **Mixamo**: Mixamo animations are free for commercial use in games/apps, but raw Mixamo character/animation files may **not** be redistributed standalone or used to train ML models. This repository contains only tooling and an empty 24-node canonical bone hierarchy (`biped_skeleton.glb`, 0 meshes, 0 textures, 0 animation clips).

## License

[MIT](./LICENSE)
