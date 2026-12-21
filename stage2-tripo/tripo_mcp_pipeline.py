#!/usr/bin/env python3
"""Stage 2 — Tripo Studio Official MCP 3D Generation & Mixamo Auto-Rig Pipeline.

Agent-Agnostic MCP Runner:
  Works with ANY MCP-capable AI Agent or IDE (Antigravity, Cursor, Windsurf, Claude Code,
  Codex CLI, Gemini CLI, OpenCode, or custom CLI):
    - auto (default): Auto-detects the first installed MCP CLI (`claude` [recommended] -> `codex` -> `gemini`)
      or falls back cleanly to `manual` agent handoff mode.
    - claude (recommended preset): Runs headless via `claude -p --allowedTools mcp__tripo__*`.
    - codex: Runs headless via `codex exec --skip-git-repo-check`.
    - gemini: Runs headless via `gemini -p`.
    - custom: Runs any user-supplied MCP CLI command (`--runner-cmd` or `CHARPIPE_MCP_CMD`).
    - manual: Prints a complete, copy-paste-ready Universal Tripo MCP Agent Handoff Brief for
      Antigravity, Cursor, Windsurf, Cline, Claude Desktop, or any MCP host.

Universal Tripo Studio MCP Endpoint:
    https://msapi.tripo3d.ai/mcp

Usage:
    python3 stage2-tripo/tripo_mcp_pipeline.py \
      --name hero_01 \
      --input-dir workspace/concepts/hero_01 \
      --out-dir workspace/tripo/hero_01 \
      [--runner auto|claude|codex|gemini|custom|manual] \
      [--runner-cmd "<cmd>"] [--face-limit 20000] [--no-rig] [--yes]
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
CHECK_GLB = HERE / "check_glb.py"
VIEWS = ("front", "left", "back", "right")
TRIPO_MCP_URL = "https://msapi.tripo3d.ai/mcp"
# Tripo CDN (Cloudflare) rejects Python-urllib's default User-Agent with HTTP 403
# error 1010. A normal browser UA matches curl/Chrome, which return 200 + glTF.
DOWNLOAD_USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)
# Codex sandbox: never default to unsandboxed / danger-full-access. Prompt is
# passed on stdin so it cannot inject extra CLI / docker flags.
CODEX_SANDBOX = "workspace-write"


class GlbDownloadError(RuntimeError):
    """Signed GLB download failed (e.g. Cloudflare 1010 / HTTP 403)."""
UNSAFE_DOCKER_RE = re.compile(
    r"(?:^|[\s;|&`$(){}])docker(?:\.exe)?(?:\s|$)|--privileged\b|--pid=host\b|"
    r"--network=host\b|--userns=host\b|--ipc=host\b|--uts=host\b|--cap-add\b|"
    r"--security-opt\b|-v(?:\s+|=)/:|--volume(?:\s+|=)/:|"
    r"--mount\s+[^\n]*destination=/(?:\s|,|$)|--device(?:\s+|=)/dev/",
    re.IGNORECASE,
)


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def save_record(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def resolve_runner(requested: str, runner_cmd: str, claude_bin: str) -> tuple[str, str]:
    """Resolve effective MCP runner (`claude`, `codex`, `gemini`, `custom`, or `manual`)."""
    if requested != "auto":
        return requested, runner_cmd
    if runner_cmd.strip():
        return "custom", runner_cmd.strip()
    if shutil.which(claude_bin):
        return "claude", claude_bin
    if shutil.which("codex"):
        return "codex", "codex"
    if shutil.which("gemini"):
        return "gemini", "gemini"
    return "manual", ""


def find_unsafe_docker_params(cmd: str) -> str | None:
    """Return the first blocked docker privilege / host-mount token, if any."""
    m = UNSAFE_DOCKER_RE.search(cmd or "")
    return m.group(0).strip() if m else None


def assert_runner_cmd_safe(cmd: str) -> None:
    hit = find_unsafe_docker_params(cmd)
    if hit:
        raise RuntimeError(
            f"Refusing --runner-cmd: docker privilege/host-mount parameter {hit!r} is blocked. "
            "Custom runners must not pass --privileged, host namespaces, or bind-mount /."
        )


def codex_exec_argv() -> list[str]:
    """Locked Codex exec flags. Prompt is supplied via stdin, never as extra argv."""
    return ["codex", "exec", "--skip-git-repo-check", "-s", CODEX_SANDBOX]


def call_mcp(runner: str, runner_cmd: str, claude_bin: str, prompt: str, allowed_tools: str = "mcp__tripo__*") -> dict:
    """Invoke Tripo Studio MCP tools via the selected Agent CLI and parse the JSON response block."""
    full_prompt = (
        f"{prompt}\n\n"
        "Respond with ONLY a valid JSON object (no markdown fences, no commentary) containing the requested fields."
    )

    if runner == "claude":
        cmd = [claude_bin, "-p", "--allowedTools", allowed_tools, "--", full_prompt]
        res = subprocess.run(cmd, capture_output=True, text=True)
    elif runner == "codex":
        cmd = codex_exec_argv()
        res = subprocess.run(cmd, input=full_prompt, capture_output=True, text=True)
    elif runner == "gemini":
        cmd = ["gemini", "-p", full_prompt]
        res = subprocess.run(cmd, capture_output=True, text=True)
    elif runner == "custom":
        if not runner_cmd.strip():
            raise RuntimeError('Runner "custom" requires --runner-cmd "<command>" (or CHARPIPE_MCP_CMD).')
        assert_runner_cmd_safe(runner_cmd)
        if "{prompt}" in runner_cmd:
            shell_cmd = runner_cmd.replace("{prompt}", shlex.quote(full_prompt))
            res = subprocess.run(shell_cmd, shell=True, capture_output=True, text=True)
        else:
            res = subprocess.run(runner_cmd, shell=True, input=full_prompt, capture_output=True, text=True)
    else:
        raise RuntimeError(f"Unsupported headless MCP runner: {runner}")

    if res.returncode != 0:
        raise RuntimeError(f"{runner} MCP runner failed ({res.returncode}):\n{res.stderr or res.stdout}")
    text = (res.stdout or "").strip()
    m = re.search(r"\{[\s\S]*\}", text)
    if not m:
        raise RuntimeError(f"Could not parse JSON from {runner} MCP response:\n{text[:1000]}")
    return json.loads(m.group(0))


def is_http_url(value: object) -> bool:
    return isinstance(value, str) and value.startswith(("http://", "https://"))


def first_id(value: object) -> str | None:
    if isinstance(value, str) and value.strip():
        return value.strip()
    if isinstance(value, (list, tuple)) and value:
        return first_id(value[0])
    return None


def asset_direct_model_url(asset: dict | None) -> str | None:
    """Optional legacy shortcut: some assets still expose `model_url` for a direct GLB.

    Official Tripo Studio MCP Skill v0.1.11+ (still current in v0.1.16) documents
    `tripo_get_model_asset` as metadata/preview/`part_names`/`animations` only.
    Live assets nest metadata under `model` (preview `image_url`, no `model_url`).
    Accept a signed `model_url` at the top level or under `model`. Ignore `image_url`.
    """
    if not isinstance(asset, dict):
        return None
    candidates = [asset.get("model_url")]
    nested = asset.get("model")
    if isinstance(nested, dict):
        candidates.append(nested.get("model_url"))
    for url in candidates:
        if is_http_url(url):
            return url
    return None


def export_download_url(payload: dict | None) -> str | None:
    if not isinstance(payload, dict):
        return None
    url = payload.get("download_url")
    return url if is_http_url(url) else None


def persist_export_ids(
    record: dict | None,
    record_path: Path | None,
    export_task_id: str | None,
    export_id: str | None,
) -> None:
    if record is None:
        return
    if export_task_id:
        record["export_task_id"] = export_task_id
    if export_id:
        record["export_id"] = export_id
    if record_path is not None:
        save_record(record_path, record)


def format_delivery_instructions(target_glb: Path, export_idem: str) -> str:
    return (
        f"4. Deliver the finished GLB to:\n   {target_glb}\n"
        "   Official contract (Tripo Studio MCP Skill v0.1.11+, current v0.1.16): "
        "`tripo_get_model_asset` returns metadata, preview `image_url`, `part_names`, "
        "and standalone `animations` — not a downloadable mesh. Rigging itself does not "
        "produce a download link. Live assets nest that metadata under `model` and typically "
        "omit `model_url`.\n"
        "   a. Call `tripo_get_model_asset` for the final `model_id`. If a signed `model_url` "
        "is present at the top level or under `model`, download that GLB with a browser "
        "User-Agent (Python urllib's default is rejected by the CDN). If that download fails, "
        "continue to (b).\n"
        "   b. Call `tripo_export_model` with that `source_model_id`, "
        f"`format='glb'`, `idempotency_key='{export_idem}'` (omit `animations`), poll "
        "`tripo_get_model_task` until `success`, persist `export_task_id` / `export_id`, "
        "then call `tripo_get_model_export` with `task.export_id` and download `download_url` "
        "with the same browser User-Agent. Reuse a stored `export_id` on rerun when it still "
        "returns a `download_url`; otherwise resubmit the same idempotency key."
    )


def print_manual_mcp_brief(args: argparse.Namespace, files: dict[str, Path], out_dir: Path) -> None:
    suffix = "_rig.glb" if not args.no_rig else ".glb"
    target_glb = out_dir / "output" / f"{args.name}{suffix}"
    gen_idem = f"{args.idempotency_prefix}-{args.name}-gen-v1"
    rig_idem = f"{args.idempotency_prefix}-{args.name}-rig-v1"
    export_idem = f"{args.idempotency_prefix}-{args.name}-export-glb-v1"

    print("\n=== Universal AI Agent Handoff (Stage 2 Tripo Studio MCP) ===")
    print("Works with ANY MCP-enabled agent (Antigravity, Cursor, Windsurf, Cline, Claude Desktop, Codex, Gemini).")
    print(f"MCP Endpoint: {TRIPO_MCP_URL}\n")
    print("--- AGENT INSTRUCTIONS START ---")
    print(f"Run the Tripo Studio MCP 4-view 3D pipeline for character `{args.name}`:")
    print("1. Call `tripo_create_image_upload_grant` 4 times (`content_type='image/png'`) and HTTP PUT these local files:")
    for v in VIEWS:
        print(f"   - {v}: {files[v]} ({files[v].stat().st_size} bytes)")
    print(
        f"2. Call `tripo_multiview_to_model` with `family='{args.family}'`, `model_version='{args.model_version}'`, "
        f"`texture=true`, `texture_quality='{args.texture_quality}'`, `face_limit={args.face_limit}`, `quad=false`, "
        f"`idempotency_key='{gen_idem}'`, and the 4 uploaded `object_keys`."
    )
    print("   Poll `tripo_get_model_task` until `status` is `succeeded` and capture `model_id`.")
    if not args.no_rig:
        print(
            f"3. Call `tripo_rig_model` with that `model_id`, `topology='biped'`, `spec='mixamo'`, "
            f"`idempotency_key='{rig_idem}'`, and poll `tripo_get_model_task` until `succeeded`."
        )
    else:
        print("3. Auto-rigging skipped (--no-rig).")
    print(format_delivery_instructions(target_glb, export_idem))
    print(f"5. Validate delivery:\n   python3 {CHECK_GLB} --max-tris {args.face_limit + 2000} {target_glb}")
    print("--- AGENT INSTRUCTIONS END ---\n")


def put_file(url: str, headers: dict[str, str], file_path: Path) -> int:
    data = file_path.read_bytes()
    req = urllib.request.Request(url, data=data, method="PUT")
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    if not any(k.lower() == "content-type" for k in (headers or {})):
        req.add_header("Content-Type", "image/png")
    with urllib.request.urlopen(req, timeout=120) as resp:
        return resp.status


def download_file(url: str, dst: Path, *, urlopen_fn=None) -> int:
    dst.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, method="GET")
    req.add_header("User-Agent", DOWNLOAD_USER_AGENT)
    open_url = urlopen_fn or urllib.request.urlopen
    try:
        with open_url(req, timeout=180) as resp:
            data = resp.read()
    except Exception as exc:
        code = getattr(exc, "code", None)
        detail = f"HTTP {code}" if code is not None else type(exc).__name__
        raise GlbDownloadError(f"GLB download failed ({detail})") from exc
    dst.write_bytes(data)
    return len(data)


def poll_task(runner: str, runner_cmd: str, claude_bin: str, task_id: str, interval: int, max_wait: int) -> dict:
    start = time.time()
    while True:
        info = call_mcp(
            runner,
            runner_cmd,
            claude_bin,
            f"Call tripo_get_model_task for task_id='{task_id}'. "
            "Return JSON with keys: status, progress, model_id, export_id, model_version, error. "
            "If the payload has model_ids, copy the first id into model_id.",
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


def lookup_export_download_url(mcp, runner: str, runner_cmd: str, claude_bin: str, export_id: str) -> str | None:
    export = mcp(
        runner,
        runner_cmd,
        claude_bin,
        (
            f"Call tripo_get_model_export for export_id='{export_id}'. "
            "Return JSON with keys: download_url."
        ),
    )
    return export_download_url(export if isinstance(export, dict) else None)


def fetch_export_glb_url(
    runner: str,
    runner_cmd: str,
    claude_bin: str,
    model_id: str,
    *,
    idempotency_key: str,
    poll_interval: int,
    max_wait: int,
    call_mcp_fn=None,
    poll_task_fn=None,
    on_export_ids=None,
) -> dict:
    """Official path: `tripo_export_model` (format glb) -> persist ids -> `tripo_get_model_export`."""
    mcp = call_mcp_fn or call_mcp
    poll = poll_task_fn or poll_task
    export_submit = mcp(
        runner,
        runner_cmd,
        claude_bin,
        (
            f"Call tripo_export_model with source_model_id='{model_id}', format='glb', "
            f"idempotency_key='{idempotency_key}'. Do not pass animations "
            "(export the rig/mesh only). Return JSON with keys: task_id."
        ),
    )
    task_id = first_id(export_submit.get("task_id") if isinstance(export_submit, dict) else None)
    if not task_id:
        raise RuntimeError("tripo_export_model did not return a task_id")
    done = poll(runner, runner_cmd, claude_bin, task_id, poll_interval, max_wait)
    export_id = first_id(done.get("export_id") if isinstance(done, dict) else None)
    if not export_id:
        raise RuntimeError(
            f"Export task {task_id} succeeded but returned no export_id. "
            "Cannot call tripo_get_model_export."
        )
    if on_export_ids:
        on_export_ids(task_id, export_id)
    url = lookup_export_download_url(mcp, runner, runner_cmd, claude_bin, export_id)
    if not url:
        raise RuntimeError(
            f"Export {export_id} has no download_url. Official delivery requires "
            "tripo_export_model -> tripo_get_model_export; get_model_asset is metadata-only."
        )
    return {
        "url": url,
        "source": "export",
        "export_id": export_id,
        "export_task_id": task_id,
    }


def fetch_glb_download_url(
    runner: str,
    runner_cmd: str,
    claude_bin: str,
    model_id: str,
    *,
    idempotency_key: str,
    poll_interval: int,
    max_wait: int,
    call_mcp_fn=None,
    poll_task_fn=None,
    on_export_ids=None,
) -> dict:
    """Resolve a GLB download URL for `model_id` (legacy `model_url` or official export)."""
    mcp = call_mcp_fn or call_mcp
    asset = mcp(
        runner,
        runner_cmd,
        claude_bin,
        (
            f"Call tripo_get_model_asset for model_id='{model_id}'. "
            "Return the asset JSON as-is, including nested `model` metadata. "
            "Include model_url only if the asset actually has one (top-level or under model). "
            "Do not invent a model_url. Also include image_url, part_names, parts_known, animations when present."
        ),
    )
    direct = asset_direct_model_url(asset)
    if direct:
        return {"url": direct, "source": "model_url", "export_id": None, "export_task_id": None}

    return fetch_export_glb_url(
        runner,
        runner_cmd,
        claude_bin,
        model_id,
        idempotency_key=idempotency_key,
        poll_interval=poll_interval,
        max_wait=max_wait,
        call_mcp_fn=mcp,
        poll_task_fn=poll_task_fn,
        on_export_ids=on_export_ids,
    )


def deliver_glb(
    runner: str,
    runner_cmd: str,
    claude_bin: str,
    model_id: str,
    glb_path: Path,
    *,
    idempotency_key: str,
    poll_interval: int,
    max_wait: int,
    record: dict | None = None,
    record_path: Path | None = None,
    call_mcp_fn=None,
    poll_task_fn=None,
    download_fn=None,
) -> tuple[int, dict]:
    """Download the GLB: reuse stored export, else legacy model_url, else export.

    Persist `export_task_id` / `export_id` after the export task succeeds and
    before the file download. A failed `model_url` download falls back to export.
    """
    mcp = call_mcp_fn or call_mcp
    download = download_fn or download_file

    def on_export_ids(export_task_id: str | None, export_id: str | None) -> None:
        persist_export_ids(record, record_path, export_task_id, export_id)

    stored_export_id = first_id((record or {}).get("export_id"))
    stored_export_task_id = first_id((record or {}).get("export_task_id"))
    if stored_export_id:
        url = lookup_export_download_url(mcp, runner, runner_cmd, claude_bin, stored_export_id)
        if url:
            on_export_ids(stored_export_task_id, stored_export_id)
            delivery = {
                "url": url,
                "source": "export",
                "export_id": stored_export_id,
                "export_task_id": stored_export_task_id,
            }
            try:
                nbytes = download(delivery["url"], glb_path)
                return nbytes, delivery
            except GlbDownloadError as exc:
                print(f"  Stored export download failed ({exc}); continuing...", flush=True)
        else:
            print(
                f"  Stored export_id={stored_export_id} has no download_url; "
                "will resubmit the export idempotency key if needed.",
                flush=True,
            )

    asset = mcp(
        runner,
        runner_cmd,
        claude_bin,
        (
            f"Call tripo_get_model_asset for model_id='{model_id}'. "
            "Return the asset JSON as-is, including nested `model` metadata. "
            "Include model_url only if the asset actually has one (top-level or under model). "
            "Do not invent a model_url. Also include image_url, part_names, parts_known, animations when present."
        ),
    )
    direct = asset_direct_model_url(asset)
    if direct:
        try:
            nbytes = download(direct, glb_path)
            return nbytes, {
                "url": direct,
                "source": "model_url",
                "export_id": None,
                "export_task_id": None,
            }
        except GlbDownloadError as exc:
            print(f"  model_url download failed ({exc}); falling back to tripo_export_model...", flush=True)

    delivery = fetch_export_glb_url(
        runner,
        runner_cmd,
        claude_bin,
        model_id,
        idempotency_key=idempotency_key,
        poll_interval=poll_interval,
        max_wait=max_wait,
        call_mcp_fn=mcp,
        poll_task_fn=poll_task_fn,
        on_export_ids=on_export_ids,
    )
    nbytes = download(delivery["url"], glb_path)
    return nbytes, delivery


def main() -> None:
    ap = argparse.ArgumentParser(description="Run Tripo Studio MCP 4-view smart_mesh + Mixamo rig pipeline (any MCP agent)")
    ap.add_argument("--name", required=True, help="Asset/character identifier (alphanumeric, _, -)")
    ap.add_argument("--input-dir", required=True, help="Directory containing front.png, left.png, back.png, right.png")
    ap.add_argument("--out-dir", required=True, help="Output directory for GLB and record.json")
    ap.add_argument("--family", default="smart_mesh", choices=["smart_mesh", "hd"], help="Tripo model family (default: smart_mesh)")
    ap.add_argument("--model-version", default="Nexus-v2.0-20260801", help="Model version (default: Nexus-v2.0-20260801)")
    ap.add_argument("--texture-quality", default="detailed", choices=["standard", "detailed"], help="Texture quality (default: detailed = 4K)")
    ap.add_argument("--face-limit", type=int, default=20000, help="Target triangle limit (default: 20000)")
    ap.add_argument("--no-rig", action="store_true", help="Skip Mixamo biped auto-rigging (e.g. for props)")
    ap.add_argument(
        "--runner",
        default=os.environ.get("CHARPIPE_MCP_RUNNER", "auto"),
        choices=["auto", "claude", "codex", "gemini", "custom", "manual"],
        help="MCP runner backend: auto (default) | claude (recommended) | codex | gemini | custom | manual",
    )
    ap.add_argument(
        "--runner-cmd",
        default=os.environ.get("CHARPIPE_MCP_CMD", ""),
        help="Custom MCP CLI command when --runner custom (reads prompt on stdin or replaces {prompt})",
    )
    ap.add_argument("--claude-bin", default="claude", help="Claude CLI binary when --runner claude (default: claude)")
    ap.add_argument("--poll-interval", type=int, default=25, help="Seconds between status polls (default: 25)")
    ap.add_argument("--max-wait", type=int, default=900, help="Max wait seconds per task (default: 900)")
    ap.add_argument("--idempotency-prefix", default="charpipe", help="Prefix for deterministic idempotency keys")
    ap.add_argument("--yes", action="store_true", help="Execute MCP calls (omitting --yes prints dry-run plan)")
    args = ap.parse_args()
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]*", args.name):
        raise SystemExit("--name must be alphanumeric (plus _ or -), so it cannot be parsed as extra CLI flags.")

    in_dir = Path(args.input_dir).resolve()
    out_dir = Path(args.out_dir).resolve()
    files: dict[str, Path] = {}
    for v in VIEWS:
        p = in_dir / f"{v}.png"
        if not p.is_file():
            raise SystemExit(f"Missing required view image: {p}")
        files[v] = p

    effective_runner, effective_cmd = resolve_runner(args.runner, args.runner_cmd, args.claude_bin)
    runner_desc = (
        f"{effective_runner} (auto-detected{' · recommended' if effective_runner == 'claude' else ''})"
        if args.runner == "auto"
        else f"{effective_runner}{' (recommended)' if effective_runner == 'claude' else ''}"
    )

    print(f"Tripo Studio MCP Pipeline Plan ({args.name})")
    print(f"  Inputs:        {in_dir} (front/left/back/right.png)")
    print(f"  Output dir:    {out_dir}")
    print(f"  MCP Runner:    {runner_desc}{f' [{effective_cmd}]' if effective_runner == 'custom' else ''}")
    print(f"  Generation:    family={args.family}, version={args.model_version}, texture={args.texture_quality}, face_limit={args.face_limit}, quad=false")
    print(f"  Auto-rig:      {'disabled (--no-rig)' if args.no_rig else 'biped / mixamo'}")
    print(f"  Estimated fee: ~130 Tripo credits (110 generation + 20 rig)" if not args.no_rig else "  Estimated fee: ~110 Tripo credits")

    if effective_runner == "manual":
        print_manual_mcp_brief(args, files, out_dir)
        return

    if not args.yes:
        print("Dry run only (pass --yes to execute, or use --runner manual for any IDE/MCP agent).")
        return

    record_path = out_dir / "record.json"
    record = json.loads(record_path.read_text(encoding="utf-8")) if record_path.exists() else {
        "name": args.name,
        "route": "tripo_studio_mcp",
        "runner": effective_runner,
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
        print(f"\n[1/4] Requesting 4 image upload grants via Tripo MCP ({effective_runner})...", flush=True)
        sizes_desc = ", ".join(f"{v}: {files[v].stat().st_size} bytes (image/png)" for v in VIEWS)
        grants = call_mcp(
            effective_runner,
            effective_cmd,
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
            effective_runner,
            effective_cmd,
            args.claude_bin,
            f"Call tripo_multiview_to_model with family='{args.family}', model_version='{args.model_version}', "
            f"texture=true, texture_quality='{args.texture_quality}', face_limit={args.face_limit}, quad=false, "
            f"idempotency_key='{idem}', and multiview image object_keys: {json.dumps(record['object_keys'])}. "
            "Return JSON with keys: task_id.",
        )
        record["gen_task_id"] = gen["task_id"]
        save_record(record_path, record)
        done = poll_task(effective_runner, effective_cmd, args.claude_bin, gen["task_id"], args.poll_interval, args.max_wait)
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
                effective_runner,
                effective_cmd,
                args.claude_bin,
                f"Call tripo_rig_model with model_id='{final_model_id}', topology='biped', spec='mixamo', "
                f"idempotency_key='{idem}'. Return JSON with keys: task_id.",
            )
            record["rig_task_id"] = rig["task_id"]
            save_record(record_path, record)
            done = poll_task(effective_runner, effective_cmd, args.claude_bin, rig["task_id"], max(10, args.poll_interval // 2), args.max_wait)
            record["rig_model_id"] = done["model_id"]
            record["rig_seconds"] = round(time.time() - t0, 1)
            save_record(record_path, record)
        else:
            print(f"\n[3/4] Reusing rig_model_id={record['rig_model_id']} from record.json", flush=True)
        final_model_id = record["rig_model_id"]
    else:
        print("\n[3/4] Skipping auto-rig (--no-rig)", flush=True)

    # Step 4: Download GLB via official export contract (legacy model_url if present)
    print(
        f"\n[4/4] Delivering GLB for model_id={final_model_id} "
        "(tripo_export_model, or model_url if still present)...",
        flush=True,
    )
    suffix = "_rig.glb" if not args.no_rig else ".glb"
    glb_path = out_dir / "output" / f"{args.name}{suffix}"
    export_idem = f"{args.idempotency_prefix}-{args.name}-export-glb-v1"
    nbytes, delivery = deliver_glb(
        effective_runner,
        effective_cmd,
        args.claude_bin,
        final_model_id,
        glb_path,
        idempotency_key=export_idem,
        poll_interval=args.poll_interval,
        max_wait=args.max_wait,
        record=record,
        record_path=record_path,
    )
    sha = hashlib.sha256(glb_path.read_bytes()).hexdigest()
    record["output"] = {
        "file": str(glb_path),
        "bytes": nbytes,
        "sha256": sha,
        "source": delivery["source"],
    }
    if delivery["export_task_id"]:
        record["export_task_id"] = delivery["export_task_id"]
    if delivery["export_id"]:
        record["export_id"] = delivery["export_id"]
    record["completed_at"] = utc_now()
    save_record(record_path, record)
    print(f"  Downloaded {nbytes / 1e6:.2f} MB via {delivery['source']} -> {glb_path}", flush=True)

    if not args.no_rig:
        print("\nRunning delivery validation (check_glb.py)...", flush=True)
        chk = subprocess.run([sys.executable, str(CHECK_GLB), "--max-tris", str(args.face_limit + 2000), str(glb_path)])
        if chk.returncode != 0:
            raise SystemExit("Delivery validation failed! Inspect output above.")


if __name__ == "__main__":
    main()
