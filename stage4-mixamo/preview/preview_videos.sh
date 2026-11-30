#!/usr/bin/env bash
# Render side-by-side comparison preview MP4 videos for a Mixamo MotionPack across multiple characters.
#
# Usage:
#   stage4-mixamo/preview/preview_videos.sh \
#     --mixamo-dir workspace/mixamo/raw \
#     --out-dir workspace/mixamo/previews/pro_axe \
#     --work-dir /tmp/preview_work \
#     --pack "packs/Pro Melee Axe Pack" \
#     hero_a:HeroA hero_b:HeroB
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
BLENDER="${BLENDER_BIN:-/Applications/Blender.app/Contents/MacOS/Blender}"
[ -x "$BLENDER" ] || BLENDER="$(command -v blender || true)"
[ -n "$BLENDER" ] || { echo "Error: Blender not found (set BLENDER_BIN)"; exit 1; }

MIXAMO_DIR=""
OUT_DIR=""
WORK_DIR=""
PACK=""
PAIRS=()

while [ $# -gt 0 ]; do
  case "$1" in
    --mixamo-dir) MIXAMO_DIR="$2"; shift 2 ;;
    --out-dir) OUT_DIR="$2"; shift 2 ;;
    --work-dir) WORK_DIR="$2"; shift 2 ;;
    --pack) PACK="$2"; shift 2 ;;
    -h|--help)
      sed -n '2,11p' "$0"
      exit 0 ;;
    *) PAIRS+=("$1"); shift ;;
  esac
done

[ -n "$MIXAMO_DIR" ] && [ -n "$OUT_DIR" ] && [ -n "$WORK_DIR" ] && [ -n "$PACK" ] && [ "${#PAIRS[@]}" -gt 0 ] || {
  echo "Missing required flags. Run with --help for usage."
  exit 2
}

pack_base="$(basename "$PACK")"
wd="$WORK_DIR/preview/$pack_base"
rm -rf "$wd"
mkdir -p "$wd" "$OUT_DIR"

groups=()
label=""
x=0
for pair in "${PAIRS[@]}"; do
  ch="${pair%%:*}"
  lbl="${pair#*:}"
  mkdir -p "$wd/$ch"
  unzip -oq "$MIXAMO_DIR/$ch/$PACK.zip" -d "$wd/$ch"
  groups+=("$wd/$ch::$ch.fbx::$x")
  x="$(python3 -c "print($x + 0.8)")"
  label="${label}${label:+    }${lbl}"
done

t0="$(date +%s)"
"$BLENDER" -b --factory-startup -P "$HERE/packs_compare.py" -- "$wd/compare.blend" "${groups[@]}" \
  2>&1 | grep -E 'CLIPS|Traceback|Error' || true

CX="$(python3 -c "print(($x - 0.8) / 2)")" \
OSCALE="$(python3 -c "print(max(2.4, $x + 1.2))")" \
LABEL="Left to Right: $label" \
"$BLENDER" -b "$wd/compare.blend" -P "$HERE/render_clips.py" -- "$wd/frames" \
  2>&1 | grep -E 'DONE|Traceback|Error' || true

enc="$("$BLENDER" -b --factory-startup -P "$HERE/encode_clips.py" -- "$wd/frames" "$OUT_DIR" 2>&1)"
echo "$enc" | grep -E 'VIDEOS|Traceback|Error' || true
echo "$enc" | grep -q '^VIDEOS [1-9]' || { echo "STOP: video encoding failed, frames kept in $wd/frames"; exit 1; }
rm -rf "$wd/frames"
echo "[DONE] $PACK previews -> $OUT_DIR ($(( $(date +%s) - t0 ))s)"
