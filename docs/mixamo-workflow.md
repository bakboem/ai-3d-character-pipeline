# Mixamo Upload, Batch Download & T-to-A Baking Guide

## Why Mixamo Baking Requires Special Care

Mixamo exports animations relative to a **T-pose** rest skeleton, whereas Tripo-generated characters stand in an **A-pose**. Applying Mixamo's local bone rotations directly onto an A-pose character causes severe shoulder/arm twisting.

Stage 4 solves this cleanly:
1. Upload each base character's FBX to Mixamo so Mixamo retargets proportions to that character.
2. **HUMAN_GATE (default):** download MotionPacks or individual clips with the Mixamo website **Download** button into `workspace/mixamo/_inbox`.
3. Bake each Mixamo FBX onto the character's own A-pose skeleton in Blender using **world-space `COPY_TRANSFORMS` constraints** (`mixamo_char_bake.py`).
4. Merge the baked animations into a compact, skeleton-only, meshopt-compressed GLB library (`mixamo_char_merge.mjs`).

> **Terms:** Mixamo animations may be used in shipped games and apps. Do not use Mixamo files to train ML models. This repository ships one local-demo Mixamo-baked library, `examples/sample-character/sample_ranger_motion.glb` (from `clips.map`), for Studio / `npm run demo`. Additional Mixamo packs should be baked locally into gitignored `workspace/`.
>
> **HUMAN_GATE:** `charpipe mixamo gate --name <char>` prints a checklist and writes `workspace/<name>/status.json` (`stages.mixamo.state = "HUMAN_GATE"`) so agents can pause without guessing.
>
> **Optional / ToS risk:** `stage4-mixamo/mixamo_page.js` calls unofficial Mixamo export APIs (`/api/v1/animations/export`). That is **not** the default path and may violate Adobe Mixamo terms. Prefer the website Download button.

---

## Step-by-Step Workflow

### 1. Convert Production GLB to Mixamo FBX

```bash
node bin/charpipe.mjs mixamo decode workspace/models/hero_01.glb /tmp/hero_01_dec.glb
node bin/charpipe.mjs mixamo to-fbx /tmp/hero_01_dec.glb workspace/mixamo/upload/hero_01.fbx
```

Upload `hero_01.fbx` in your browser at `https://www.mixamo.com`, run Auto-Rigger, and keep the character name matching your ID (`hero_01`).

### 2. Configure a Dedicated Download Inbox

Set your browser's download folder to a dedicated empty folder (e.g., `workspace/mixamo/_inbox`). `collect_downloads.py` deliberately refuses to scan `~/Downloads` by default so personal files are never touched.

### 3. Download clips (default = Mixamo website)

In the Mixamo UI, select your uploaded character, pick a MotionPack or clip, click **Download** (FBX 2019 / 30 fps), and save into `workspace/mixamo/_inbox`. Then run the collector below.

Optional advanced helper (unofficial APIs, ToS risk — skip unless you accept that): open DevTools Console on your logged-in Mixamo tab and paste `stage4-mixamo/mixamo_page.js`:

```js
// 1. Verify active primary character
const me = await mxPrimary();
console.log(me);

// 2. Look up MotionPacks by name
const packs = await mxPacks(['Pro Melee Axe Pack', 'Sword and Shield Pack']);
console.log(packs);

// 3. Start background download queue (30s delay between packs; stops immediately on any error)
mxRun(me.id, packs, 'pack');

// 4. Poll progress anytime
JSON.stringify({ done: window.__done, log: window.__log });
```

For individual clips (including mirrored left-hand versions):

```js
const hits = await mxSearch('archery');
// Inspect hits, then queue with optional { mirror: true, inplace: true }:
mxRun(me.id, [{ name: 'bow_draw', id: hits[0].id, options: { mirror: true } }], 'single');
```

Meanwhile, run the collector in your terminal:

```bash
node bin/charpipe.mjs mixamo collect \
  --inbox workspace/mixamo/_inbox \
  --out workspace/mixamo/raw \
  --char hero_01 \
  --since "$(date +%s)" \
  --kind pack "Pro Melee Axe Pack" "Sword and Shield Pack"
```

### 4. Side-by-Side Preview Videos (Optional)

Render every clip in a MotionPack with multiple characters side-by-side before choosing which clips to bake:

```bash
node bin/charpipe.mjs mixamo preview \
  --mixamo-dir workspace/mixamo/raw \
  --out-dir workspace/mixamo/previews/axe_pack \
  --work-dir /tmp/preview_axe \
  --pack "packs/Pro Melee Axe Pack" \
  hero_01:Hero1 hero_02:Hero2
```

### 5. Bake & Merge into a Shared Animation Library

Create a mapping file (`clips.map`):

```text
# format: <pack_name_or_single>|<fbx_stem>|<target_clip_name>
Pro Melee Axe Pack|standing idle 01|axe_idle
Pro Melee Axe Pack|standing melee attack horizontal|axe_slash_1
single|Standing Draw Arrow|bow_draw
```

Run the batch baker:

```bash
node bin/charpipe.mjs mixamo bake \
  --map clips.map \
  --out workspace/animations/combat_v1.glb \
  --models-dir workspace/models \
  --mixamo-dir workspace/mixamo/raw \
  --work-dir /tmp/bake_v1 \
  --chars "hero_01 hero_02"
```

> **Tip**: Always put newly added clips into a new library file rather than mutating an already-verified library, and run `stage5-motion-repair/foot_ground.py` on each `bake_<char>.glb` before merging if any clip sinks below `y = 0`.
