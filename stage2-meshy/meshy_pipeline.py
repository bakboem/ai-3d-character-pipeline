#!/usr/bin/env python3
"""Run Stage 2 multi-view reconstruction and optional Mixamo rigging via Meshy API v2."""
from __future__ import annotations

import argparse
import base64
import json
import os
import re
import sys
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener, urlopen

API = "https://api.meshy.ai/openapi/v2"
VIEWS = ("front", "left", "back", "right")
GEOMETRY_MODELS = ("latest", "meshy-7.5", "meshy-7.1", "meshy-6", "meshy-6-lite")
TEXTURE_MODELS = ("meshy-n1", "meshy-7")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class MeshyClient:
    def __init__(self, api_key: str):
        version = json.loads((Path(__file__).resolve().parents[1] / "package.json").read_text(encoding="utf-8"))["version"]
        self.user_agent = f"ai-3d-character-pipeline/{version}"
        self.api_key = api_key
        self.opener = build_opener(NoRedirect())

    def request(self, path: str, payload: dict | None = None) -> tuple[dict, int]:
        headers = {"Authorization": f"Bearer {self.api_key}", "User-Agent": self.user_agent}
        data = None
        if payload is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(payload).encode()
        try:
            with self.opener.open(Request(f"{API}/{path}", data=data, headers=headers), timeout=60) as response:
                task = json.load(response)
                retry_after = response.headers.get("Retry-After", "")
        except HTTPError as exc:
            raise RuntimeError(f"Meshy {path} returned HTTP {exc.code}.") from None
        except (URLError, TimeoutError, ValueError):
            raise RuntimeError(f"Could not read Meshy response for {path}.") from None
        if not isinstance(task, dict):
            raise RuntimeError(f"Invalid Meshy response for {path}.")
        return task, max(1, int(retry_after)) if re.fullmatch(r"[0-9]{1,6}", retry_after) else 5

    def run_task(self, endpoint: str, payload: dict) -> tuple[str, dict]:
        task, delay = self.request(endpoint, payload)
        task_id = task.get("id")
        if not isinstance(task_id, str) or not task_id:
            raise RuntimeError(f"Meshy did not return a task ID for {endpoint}.")
        print(f"Meshy {endpoint} task: {task_id}", flush=True)
        deadline = time.monotonic() + 900
        while task.get("status") in ("PENDING", "IN_PROGRESS"):
            if time.monotonic() + delay >= deadline:
                raise RuntimeError(f"Timed out waiting for Meshy task {task_id}.")
            time.sleep(delay)
            task, delay = self.request(f"tasks/{quote(task_id, safe='')}")
        status = task.get("status")
        if status != "SUCCEEDED":
            error = task.get("task_error") or {}
            code = error.get("code") if isinstance(error, dict) else None
            detail = f" ({code})" if isinstance(code, str) and re.fullmatch(r"[\w-]+", code) else ""
            raise RuntimeError(f"Meshy task {task_id}: {status}{detail}.")
        print(f"Meshy task {task_id}: SUCCEEDED", flush=True)
        output = task.get("output")
        if not isinstance(output, dict):
            raise RuntimeError(f"Meshy task {task_id} did not return output.")
        return task_id, output

    def download_glb(self, url: str | None, output: Path) -> None:
        if not isinstance(url, str) or urlsplit(url).scheme != "https":
            raise RuntimeError("Meshy did not return an HTTPS GLB download URL.")
        try:
            with urlopen(Request(url, headers={"User-Agent": self.user_agent}), timeout=60) as response:
                data = response.read()
        except (URLError, TimeoutError):
            raise RuntimeError("Could not download the Meshy GLB.") from None
        if not data.startswith(b"glTF\x02\x00\x00\x00") or len(data) < 20 or int.from_bytes(data[8:12], "little") != len(data):
            raise RuntimeError("Meshy download is not a complete GLB 2.0 file.")
        output.write_bytes(data)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--name", required=True, help="Asset/character identifier (alphanumeric, _, -)")
    parser.add_argument("--input-dir", required=True, type=Path, help="Directory containing front.png, left.png, back.png, right.png")
    parser.add_argument("--out-dir", required=True, type=Path, help="Output directory")
    parser.add_argument("--ai-model", choices=GEOMETRY_MODELS, default="latest", help="Geometry model (default: latest)")
    parser.add_argument("--texture-model", choices=TEXTURE_MODELS, default="meshy-n1", help="Texture model (default: meshy-n1)")
    parser.add_argument("--no-rig", action="store_true", help="Skip Meshy Mixamo biped rigging")
    parser.add_argument("--yes", action="store_true", help="Execute paid Meshy requests; otherwise print a dry run")
    args = parser.parse_args(argv)
    if not re.fullmatch(r"[A-Za-z0-9_-]+", args.name):
        parser.error("--name must contain only letters, digits, underscores, or hyphens")

    views = [args.input_dir / f"{view}.png" for view in VIEWS]
    for view in views:
        if not view.is_file():
            parser.error(f"Missing required view image: {view}")

    output_dir = args.out_dir / "output"
    output = output_dir / f"{args.name}{'' if args.no_rig else '_rig'}.glb"
    credits = (15 if args.ai_model == "meshy-6-lite" else 30) + (0 if args.no_rig else 5)
    print(f"Meshy Stage 2 ({args.ai_model} + {args.texture_model}; {'no rig' if args.no_rig else 'Mixamo biped'}): {output}")
    print(f"Estimated fee: {credits} Meshy credits")
    if not args.yes:
        print("Dry run only (pass --yes to execute).")
        return 0

    api_key = os.environ.get("MESHY_API_KEY", "").strip()
    if not api_key:
        parser.error("Set MESHY_API_KEY to run Meshy Stage 2.")

    try:
        images = []
        for view in views:
            if not 0 < view.stat().st_size <= 20_000_000:
                raise RuntimeError(f"View image must be nonempty and at most 20 MB: {view}")
            images.append("data:image/png;base64," + base64.b64encode(view.read_bytes()).decode("ascii"))
        output_dir.mkdir(parents=True, exist_ok=True)
        client = MeshyClient(api_key)
        task_id, result = client.run_task("multi-image-to-3d", {
            "image_urls": images,
            "ai_model": args.ai_model,
            "should_texture": True,
            "texture_model": args.texture_model,
            "target_formats": ["glb"],
            "should_remesh": True,
            "target_polycount": 20000,
        })
        if args.no_rig:
            url = (result.get("model_urls") or {}).get("glb")
        else:
            _, rig = client.run_task("rigging", {
                "input_task_id": task_id,
                "animation_type": "biped",
                "skeleton_template": "mixamo",
            })
            url = rig.get("rigged_character_glb_url")
        client.download_glb(url, output)
    except (OSError, RuntimeError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    print(f"Saved {output}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
