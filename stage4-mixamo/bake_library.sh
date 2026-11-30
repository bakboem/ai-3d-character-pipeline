#!/usr/bin/env bash
# Stage 4 — Batch bake Mixamo FBX packs/singles onto character GLBs and merge into a shared animation library.
#
# Mapping file format (one clip per line):
#   <pack_name>|<fbx_stem>|<target_clip_name>
#   Use "single" as <pack_name> to load from <mixamo_dir>/<char>/singles/<fbx_stem>.fbx
#   Otherwise loads <fbx_stem>.fbx from <mixamo_dir>/<char>/packs/<pack_name>.zip
#
# Usage:
#   stage4-mixamo/bake_library.sh \
#     --map clips.map \
#     --out workspace/animations/combat_pack.glb \
#     --models-dir workspace/models \
#     --mixamo-dir workspace/mixamo/raw \
#     --work-dir /tmp/bake_work \
#     [--chars "hero_a hero_b"] \
#     [--trim 0.5:2.5] \
#     [--force]
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
BLENDER="${BLENDER_BIN:-/Applications/Blender.app/Contents/MacOS/Blender}"
[ -x "$BLENDER" ] || BLENDER="$(command -v blender || true)"
[ -n "$BLENDER" ] || { echo "Error: Blender not found (set BLENDER_BIN)"; exit 1; }

MAP_FILE=""
OUT_GLB=""
MODELS_DIR=""
MIXAMO_DIR=""
WORK_DIR=""
CHARS=""
TRIM=""
FORCE=0

while [ $# -gt 0 ]; do
  case "$1" in
    --map) MAP_FILE="$2"; shift 2 ;;
    --out) OUT_GLB="$2"; shift 2 ;;
    --models-dir) MODELS_DIR="$2"; shift 2 ;;
    --mixamo-dir) MIXAMO_DIR="$2"; shift 2 ;;
    --work-dir) WORK_DIR="$2"; shift 2 ;;
    --chars) CHARS="$2"; shift 2 ;;
    --trim) TRIM="$2"; shift 2 ;;
    --force) FORCE=1; shift ;;
    -h|--help)
      sed -n '2,19p' "$0"
      exit 0 ;;
    *) echo "Unknown arg: $1"; exit 2 ;;
  esac
done

[ -n "$MAP_FILE" ] && [ -n "$OUT_GLB" ] && [ -n "$MODELS_DIR" ] && [ -n "$MIXAMO_DIR" ] && [ -n "$WORK_DIR" ] && [ -n "$CHARS" ] || {
  echo "Missing required flags. Run with --help for usage."
  exit 2
}

if [ "$FORCE" -ne 1 ] && [ -f "$OUT_GLB" ]; then
  echo "STOP: $OUT_GLB already exists (pass --force to overwrite, or pick a new library name)."
  exit 1
fi

mkdir -p "$(dirname "$OUT_GLB")" "$WORK_DIR"
: > "$WORK_DIR/sources.txt"

PAIRS=()
BAKE_EXTRA=()
[ -n "$TRIM" ] && BAKE_EXTRA=(--trim "$TRIM")

for ch in $CHARS; do
  DECODED="$WORK_DIR/${ch}_decoded.glb"
  if [ ! -f "$DECODED" ]; then
    node "$HERE/decode_glb.mjs" "$MODELS_DIR/$ch.glb" "$DECODED"
  fi
  W="$WORK_DIR/src/$ch"
  rm -rf "$W"
  mkdir -p "$W/unz" "$W/named"

  while IFS='|' read -r pack clip name; do
    [[ -z "$pack" || "$pack" == \#* ]] && continue
    if [ "$pack" = "single" ]; then
      f="$MIXAMO_DIR/$ch/singles/$clip.fbx"
      rel="singles/$clip.fbx"
    else
      d="$W/unz/$pack"
      [ -d "$d" ] || unzip -oq "$MIXAMO_DIR/$ch/packs/$pack.zip" -d "$d"
      f="$d/$clip.fbx"
      rel="packs/$pack.zip -> $clip.fbx"
    fi
    if [ -f "$f" ]; then
      cp "$f" "$W/named/$name.fbx"
      sha=$(shasum -a 256 "$f" | cut -c1-64)
      echo "$ch|$name|$rel|$sha" >> "$WORK_DIR/sources.txt"
    else
      echo "MISSING $ch: $f"
    fi
  done < "$MAP_FILE"

  "$BLENDER" -b -t 1 --factory-startup -P "$HERE/mixamo_char_bake.py" -- \
    --model "$DECODED" --out "$WORK_DIR/bake_$ch.glb" "${BAKE_EXTRA[@]}" "$W"/named/*.fbx \
    2>&1 | grep -E 'OUT|Traceback|Error' || true
  PAIRS+=("$ch=$WORK_DIR/bake_$ch.glb")
done

node "$HERE/mixamo_char_merge.mjs" "$HERE/biped_skeleton.glb" "$OUT_GLB" "${PAIRS[@]}"
echo "[DONE] Library built -> $OUT_GLB"
