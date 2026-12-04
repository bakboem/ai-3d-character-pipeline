#!/usr/bin/env python3
"""Collect freshly downloaded Mixamo ZIP packs or single FBX clips from a dedicated inbox folder.

Moves only matching files newer than `--since` (Unix epoch) into `<out-dir>/<character>/{packs,singles}/`.
Refuses to touch `~/Downloads` by default (unless `--allow-system-downloads` is passed) so unrelated
user files are never moved.

Usage:
    python3 stage4-mixamo/collect_downloads.py \
      --inbox workspace/mixamo/_inbox \
      --out workspace/mixamo/raw \
      --char hero_01 \
      --since <epoch_seconds> \
      --kind pack "Pro Melee Axe Pack" "Sword and Shield Pack"

    python3 stage4-mixamo/collect_downloads.py \
      --inbox workspace/mixamo/_inbox \
      --out workspace/mixamo/raw \
      --char hero_01 \
      --since <epoch_seconds> \
      --kind single --count 3
"""
from __future__ import annotations

import argparse
import glob
import os
import re
import shutil
import sys
import time


def main() -> None:
    ap = argparse.ArgumentParser(description="Collect downloaded Mixamo packs or single FBX clips from inbox")
    ap.add_argument("--inbox", required=True, help="Browser download inbox folder")
    ap.add_argument("--out", required=True, help="Destination Mixamo raw library root")
    ap.add_argument("--char", required=True, help="Character folder name")
    ap.add_argument("--since", type=float, default=0.0, help="Only collect files modified at/after this Unix epoch")
    ap.add_argument("--kind", required=True, choices=["pack", "single"])
    ap.add_argument("--count", type=int, default=1, help="Expected number of FBX files (when --kind single)")
    ap.add_argument("--timeout", type=int, default=1200, help="Max wait seconds (default: 1200)")
    ap.add_argument("--allow-system-downloads", action="store_true", help="Allow reading ~/Downloads explicitly")
    ap.add_argument("packs", nargs="*", help="Pack names (without .zip) when --kind pack")
    args = ap.parse_args()

    inbox = os.path.abspath(args.inbox)
    sys_dl = os.path.realpath(os.path.expanduser("~/Downloads"))
    if not args.allow_system_downloads and os.path.realpath(inbox).startswith(sys_dl):
        sys.exit(f"Refusing to scan {inbox} (inside ~/Downloads). Configure a dedicated inbox or pass --allow-system-downloads.")
    if not os.path.isdir(inbox):
        sys.exit(f"Inbox directory does not exist: {inbox}")

    char_out = os.path.join(os.path.abspath(args.out), args.char)

    def newest_pack(pack: str) -> str | None:
        pat = re.escape(pack) + r"( \(\d+\))?\.zip"
        cands = [
            f for f in os.listdir(inbox)
            if re.fullmatch(pat, f) and os.path.getmtime(os.path.join(inbox, f)) >= args.since
        ]
        return max(cands, key=lambda f: os.path.getmtime(os.path.join(inbox, f))) if cands else None

    t0 = time.time()
    if args.kind == "pack":
        if not args.packs:
            sys.exit("--kind pack requires at least one pack name")
        while time.time() - t0 < args.timeout:
            if all(newest_pack(p) for p in args.packs):
                break
            time.sleep(10)
        dst_dir = os.path.join(char_out, "packs")
        os.makedirs(dst_dir, exist_ok=True)
        for p in args.packs:
            f = newest_pack(p)
            if not f:
                print("MISSING", p)
                continue
            shutil.move(os.path.join(inbox, f), os.path.join(dst_dir, f"{p}.zip"))
            print("MOVED", p)
    else:
        dst_dir = os.path.join(char_out, "singles")
        os.makedirs(dst_dir, exist_ok=True)
        moved = 0
        while moved < args.count and time.time() - t0 < args.timeout:
            for f in glob.glob(os.path.join(inbox, "*.fbx")):
                if os.path.getmtime(f) >= args.since:
                    time.sleep(1)
                    if os.path.exists(f):
                        shutil.move(f, os.path.join(dst_dir, os.path.basename(f)))
                        moved += 1
                        print("MOVED", os.path.basename(f), flush=True)
            time.sleep(3)
        print(f"DONE {args.char}: moved {moved}/{args.count} FBX files")


if __name__ == "__main__":
    main()
