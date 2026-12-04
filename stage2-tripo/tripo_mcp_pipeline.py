#!/usr/bin/env python3
"""Stage 2 — Tripo Studio Official MCP 3D Generation & Mixamo Auto-Rig Pipeline.

Automates the proven 2-step Tripo Studio MCP workflow without fragile browser clicking:
  1. Request 4 upload grants (`tripo_create_image_upload_grant`) and HTTP PUT front/left/back/right PNGs.
  2. Call `tripo_multiview_to_model` with `family="smart_mesh"` (Nexus v2), `texture=true`,
     `texture_quality="detailed"` (4K), `face_limit=20000`, `quad=false` — directly producing a
     clean, textured, low-poly game-ready mesh in ~60-70s (no segmentation artifacts, no unbaked remesh).
  3. Call `tripo_rig_model` with `topology="biped"`, `spec="mixamo"` (~15s).
  4. Fetch `model_url` via `tripo_get_model_asset`, download the rigged GLB, validate with `check_glb.py`,
     and save full provenance (task IDs, model IDs, idempotency keys, timings) to `record.json`.

Prerequisites (one-time OAuth setup via Claude Code CLI):
    claude mcp add --transport http --scope user --client-id studio-claude-code --callback-port 3000 tripo https://msapi.tripo3d.ai/mcp
    claude mcp login tripo

Usage:
    python3 stage2-tripo/tripo_mcp_pipeline.py \
      --name hero_01 \
      --input-dir workspace/concepts/hero_01 \
      --out-dir workspace/tripo/hero_01 \
      [--face-limit 20000] [--no-rig] [--yes]
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
CHECK_GLB = HERE / "check_glb.py"
VIEWS = ("front", "left", "back", "right")


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def save_record(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def call_mcp(claude_bin: str, prompt: str, allowed_tools: str = "mcp__tripo__*") -> dict:
    """Invoke Tripo Studio MCP tools via `claude -p` and parse the JSON response block."""
    full_prompt = (
        f"{prompt}\n\n"
        "Respond with ONLY a valid JSON object (no markdown fences, no commentary) containing the requested fields."
    )
    cmd = [claude_bin, "-p", "--allowedTools", allowed_tools, full_prompt]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"claude -p failed ({res.returncode}):\n{res.stderr or res.stdout}")
    text = res.stdout.strip()
    # Extract outermost JSON object in case CLI emits surrounding text
    m = re.search(r"\{[\s\S]*\}", text)
    if not m:
        raise RuntimeError(f"Could not parse JSON from MCP response:\n{text[:1000]}")
    return json.loads(m.group(0))


def put_file(url: str, headers: dict[str, str], file_path: Path) -> int:
    data = file_path.read_bytes()
    req = urllib.request.Request(url, data=data, method="PUT")
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    if not any(k.lower() == "content-type" for k in (headers or {})):
        req.add_header("Content-Type", "image/png")
    with urllib.request.urlopen(req, timeout=120) as resp:
        return resp.status


def download_file(url: str, dst: Path) -> int:
    dst.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, method="GET")
    with urllib.request.urlopen(req, timeout=180) as resp:
        data = resp.read()
    dst.write_bytes(data)
    return len(data)


def poll_task(claude_bin: str, task_id: str, interval: int, max_wait: int) -> dict:
    start = time.time()
    while True:
        info = call_mcp(
            claude_bin,
            f"Call tripo_get_model_task for task_id='{task_id}'. "
            "Return JSON with keys: status, progress, model_id, model_version, error.",
        )
        status = str(info.get("status", "")).lower()
        elapsed = int(time.time() - start)
        print(f"  [poll {task_id[:8]}] status={status} progress={info.get('progress')} ({elapsed}s)", flush=True)
        if status in ("success", "succeeded", "completed"):
            return info
        if status in ("failed", "cancelled", "canceled", "expired"):
            raise RuntimeError(f"Tripo task {task_id} ended with status={status}: {info.get('error')}")
        if elapsed >= max_wait:
            raise TimeoutError(f"Timed out waiting for Tripo task {task_id} after {max_wait}s")
        time.sleep(interval)


def main() -> None:
    ap = argparse.ArgumentParser(description="Run Tripo Studio MCP 4-view smart_mesh + Mixamo rig pipeline")
    ap.add_argument("--name", required=True, help="Asset/character identifier (alphanumeric, _, -)")
    ap.add_argument("--input-dir", required=True, help="Directory containing front.png, left.png, back.png, right.png")
    ap.add_argument("--out-dir", required=True, help="Output directory for GLB and record.json")
    ap.add_argument("--family", default="smart_mesh", choices=["smart_mesh", "hd"], help="Tripo model family (default: smart_mesh)")
    ap.add_argument("--model-version", default="Nexus-v2.0-20260801", help="Model version (default: Nexus-v2.0-20260801)")
    ap.add_argument("--texture-quality", default="detailed", choices=["standard", "detailed"], help="Texture quality (default: detailed = 4K)")
    ap.add_argument("--face-limit", type=int, default=20000, help="Target triangle limit (default: 20000)")
    ap.add_argument("--no-rig", action="store_true", help="Skip Mixamo biped auto-rigging (e.g. for props)")
    ap.add_argument("--claude-bin", default="claude", help="Claude CLI binary with Tripo MCP configured")
    ap.add_argument("--poll-interval", type=int, default=25, help="Seconds between status polls (default: 25)")
    ap.add_argument("--max-wait", type=int, default=900, help="Max wait seconds per task (default: 900)")
    ap.add_argument("--idempotency-prefix", default="charpipe", help="Prefix for deterministic idempotency keys")
    ap.add_argument("--yes", action="store_true", help="Execute MCP calls (omitting --yes prints dry-run plan)")
    args = ap.parse_args()

    in_dir = Path(args.input_dir).resolve()
    out_dir = Path(args.out_dir).resolve()
    files: dict[str, Path] = {}
    for v in VIEWS:
        p = in_dir / f"{v}.png"
        if not p.is_file():
            raise SystemExit(f"Missing required view image: {p}")
        files[v] = p

    print(f"Tripo Studio MCP Pipeline Plan ({args.name})")
    print(f"  Inputs:        {in_dir} (front/left/back/right.png)")
    print(f"  Output dir:    {out_dir}")
    print(f"  Generation:    family={args.family}, version={args.model_version}, texture={args.texture_quality}, face_limit={args.face_limit}, quad=false")
    print(f"  Auto-rig:      {'disabled (--no-rig)' if args.no_rig else 'biped / mixamo'}")
    print(f"  Estimated fee: ~130 Tripo credits (110 generation + 20 rig)" if not args.no_rig else "  Estimated fee: ~110 Tripo credits")

    if not args.yes:
        print("Dry run only (pass --yes to execute).")
        return

    record_path = out_dir / "record.json"
    record = json.loads(record_path.read_text(encoding="utf-8")) if record_path.exists() else {
        "name": args.name,
        "route": "tripo_studio_mcp",
        "started_at": utc_now(),
        "inputs": {
            v: {"path": str(files[v]), "bytes": files[v].stat().st_size, "sha256": hashlib.sha256(files[v].read_bytes()).hexdigest()}
            for v in VIEWS
        },
        "params": {
            "family": args.family,
            "model_version": args.model_version,
            "texture_quality": args.texture_quality,
            "face_limit": args.face_limit,
            "rig": not args.no_rig,
        },
    }
    save_record(record_path, record)

    # Step 1: Upload grants + HTTP PUT
    if "object_keys" not in record:
        print("\n[1/4] Requesting 4 image upload grants via Tripo MCP...", flush=True)
        sizes_desc = ", ".join(f"{v}: {files[v].stat().st_size} bytes (image/png)" for v in VIEWS)
        grants = call_mcp(
            args.claude_bin,
            f"Call tripo_create_image_upload_grant four times for content_type='image/png' with byte lengths: {sizes_desc}. "
            "Return JSON mapping each view name ('front','left','back','right') to "
            "{object_key, upload_url, headers}.",
        )
        object_keys = {}
        for v in VIEWS:
            g = grants[v]
            status = put_file(g["upload_url"], g.get("headers", {}), files[v])
            if status not in (200, 201, 204):
                raise RuntimeError(f"Upload PUT for {v} returned HTTP {status}")
            object_keys[v] = g["object_key"]
            print(f"  Uploaded {v}.png -> HTTP {status}", flush=True)
        record["object_keys"] = object_keys
        save_record(record_path, record)
    else:
        print("\n[1/4] Reusing uploaded object_keys from record.json", flush=True)

    # Step 2: Multiview generation
    if "gen_model_id" not in record:
        idem = f"{args.idempotency_prefix}-{args.name}-gen-v1"
        print(f"\n[2/4] Submitting tripo_multiview_to_model (idempotency_key={idem})...", flush=True)
        t0 = time.time()
        gen = call_mcp(
            args.claude_bin,
            f"Call tripo_multiview_to_model with family='{args.family}', model_version='{args.model_version}', "
            f"texture=true, texture_quality='{args.texture_quality}', face_limit={args.face_limit}, quad=false, "
            f"idempotency_key='{idem}', and multiview image object_keys: {json.dumps(record['object_keys'])}. "
            "Return JSON with keys: task_id.",
        )
        record["gen_task_id"] = gen["task_id"]
        save_record(record_path, record)
        done = poll_task(args.claude_bin, gen["task_id"], args.poll_interval, args.max_wait)
        record["gen_model_id"] = done["model_id"]
        record["gen_seconds"] = round(time.time() - t0, 1)
        save_record(record_path, record)
    else:
        print(f"\n[2/4] Reusing gen_model_id={record['gen_model_id']} from record.json", flush=True)

    final_model_id = record["gen_model_id"]

    # Step 3: Mixamo Auto-Rig
    if not args.no_rig:
        if "rig_model_id" not in record:
            idem = f"{args.idempotency_prefix}-{args.name}-rig-v1"
            print(f"\n[3/4] Submitting tripo_rig_model (biped/mixamo, idempotency_key={idem})...", flush=True)
            t0 = time.time()
            rig = call_mcp(
                args.claude_bin,
                f"Call tripo_rig_model with model_id='{final_model_id}', topology='biped', spec='mixamo', "
                f"idempotency_key='{idem}'. Return JSON with keys: task_id.",
            )
            record["rig_task_id"] = rig["task_id"]
            save_record(record_path, record)
            done = poll_task(args.claude_bin, rig["task_id"], max(10, args.poll_interval // 2), args.max_wait)
            record["rig_model_id"] = done["model_id"]
            record["rig_seconds"] = round(time.time() - t0, 1)
            save_record(record_path, record)
        else:
            print(f"\n[3/4] Reusing rig_model_id={record['rig_model_id']} from record.json", flush=True)
        final_model_id = record["rig_model_id"]
    else:
        print("\n[3/4] Skipping auto-rig (--no-rig)", flush=True)

    # Step 4: Download GLB + delivery check
    print(f"\n[4/4] Fetching download URL for model_id={final_model_id}...", flush=True)
    asset = call_mcp(
        args.claude_bin,
        f"Call tripo_get_model_asset for model_id='{final_model_id}'. Return JSON with keys: model_url.",
    )
    suffix = "_rig.glb" if not args.no_rig else ".glb"
    glb_path = out_dir / "output" / f"{args.name}{suffix}"
    nbytes = download_file(asset["model_url"], glb_path)
    sha = hashlib.sha256(glb_path.read_bytes()).hexdigest()
    record["output"] = {"file": str(glb_path), "bytes": nbytes, "sha256": sha}
    record["completed_at"] = utc_now()
    save_record(record_path, record)
    print(f"  Downloaded {nbytes / 1e6:.2f} MB -> {glb_path}", flush=True)

    if not args.no_rig:
        print("\nRunning delivery validation (check_glb.py)...", flush=True)
        chk = subprocess.run([sys.executable, str(CHECK_GLB), "--max-tris", str(args.face_limit + 2000), str(glb_path)])
        if chk.returncode != 0:
            raise SystemExit("Delivery validation failed! Inspect output above.")


if __name__ == "__main__":
    main()
