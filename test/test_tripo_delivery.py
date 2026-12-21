#!/usr/bin/env python3
"""Stage 2 GLB delivery: official export contract + optional legacy model_url."""
from __future__ import annotations

import argparse
import io
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from tempfile import TemporaryDirectory

from test_tripo_guard import load_tripo


class RecordingMcp:
    def __init__(self, responses: list[dict]):
        self.responses = list(responses)
        self.prompts: list[str] = []

    def __call__(self, runner, runner_cmd, claude_bin, prompt, allowed_tools="mcp__tripo__*"):
        self.prompts.append(prompt)
        if not self.responses:
            raise AssertionError(f"unexpected MCP call: {prompt}")
        return self.responses.pop(0)


class TripoDeliveryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mod = load_tripo()

    def test_asset_direct_model_url_uses_legacy_shortcut(self):
        url = "https://cdn.example.test/rig.glb?sig=1"
        self.assertEqual(self.mod.asset_direct_model_url({"model_url": url}), url)

    def test_asset_direct_model_url_ignores_preview_only_asset(self):
        asset = {
            "image_url": "https://cdn.example.test/preview.png",
            "part_names": ["head", "body"],
            "animations": [],
        }
        self.assertIsNone(self.mod.asset_direct_model_url(asset))
        self.assertIsNone(self.mod.asset_direct_model_url({"model_url": ""}))
        self.assertIsNone(self.mod.asset_direct_model_url({"model_url": "not-a-url"}))
        self.assertIsNone(self.mod.asset_direct_model_url(None))

    def test_fetch_uses_legacy_model_url_and_skips_export(self):
        mcp = RecordingMcp(
            [{"model_url": "https://cdn.example.test/legacy.glb", "image_url": "https://cdn.example.test/p.png"}]
        )

        def poll(*_args, **_kwargs):
            raise AssertionError("export poll should not run when model_url is present")

        result = self.mod.fetch_glb_download_url(
            "claude",
            "",
            "claude",
            "model-1",
            idempotency_key="charpipe-hero-export-glb-v1",
            poll_interval=1,
            max_wait=10,
            call_mcp_fn=mcp,
            poll_task_fn=poll,
        )
        self.assertEqual(result["source"], "model_url")
        self.assertEqual(result["url"], "https://cdn.example.test/legacy.glb")
        self.assertIsNone(result["export_id"])
        self.assertEqual(len(mcp.prompts), 1)
        self.assertIn("tripo_get_model_asset", mcp.prompts[0])
        self.assertNotIn("tripo_export_model", mcp.prompts[0])

    def test_fetch_uses_export_when_asset_has_no_model_url(self):
        mcp = RecordingMcp(
            [
                {"image_url": "https://cdn.example.test/preview.png", "part_names": ["body"]},
                {"task_id": "task-export-1"},
                {"download_url": "https://cdn.example.test/export.glb"},
            ]
        )
        polls = []

        def poll(runner, runner_cmd, claude_bin, task_id, interval, max_wait):
            polls.append((task_id, interval, max_wait))
            return {"status": "success", "export_id": "export-1"}

        result = self.mod.fetch_glb_download_url(
            "claude",
            "",
            "claude",
            "rig-model-9",
            idempotency_key="charpipe-hero-export-glb-v1",
            poll_interval=25,
            max_wait=900,
            call_mcp_fn=mcp,
            poll_task_fn=poll,
        )
        self.assertEqual(result, {
            "url": "https://cdn.example.test/export.glb",
            "source": "export",
            "export_id": "export-1",
            "export_task_id": "task-export-1",
        })
        self.assertEqual(polls, [("task-export-1", 25, 900)])
        self.assertEqual(len(mcp.prompts), 3)
        self.assertIn("tripo_get_model_asset", mcp.prompts[0])
        self.assertIn("tripo_export_model", mcp.prompts[1])
        self.assertIn("source_model_id='rig-model-9'", mcp.prompts[1])
        self.assertIn("format='glb'", mcp.prompts[1])
        self.assertIn("idempotency_key='charpipe-hero-export-glb-v1'", mcp.prompts[1])
        self.assertIn("tripo_get_model_export", mcp.prompts[2])
        self.assertIn("export_id='export-1'", mcp.prompts[2])

    def test_fetch_raises_when_export_has_no_download_url(self):
        mcp = RecordingMcp(
            [
                {"image_url": "https://cdn.example.test/preview.png"},
                {"task_id": "task-export-2"},
                {"export_id": "export-2"},
            ]
        )

        def poll(*_args, **_kwargs):
            return {"status": "success", "export_id": "export-2"}

        with self.assertRaises(RuntimeError) as ctx:
            self.mod.fetch_glb_download_url(
                "claude",
                "",
                "claude",
                "model-2",
                idempotency_key="k",
                poll_interval=1,
                max_wait=10,
                call_mcp_fn=mcp,
                poll_task_fn=poll,
            )
        self.assertIn("download_url", str(ctx.exception))

    def test_manual_brief_describes_export_contract(self):
        with TemporaryDirectory() as tmp:
            in_dir = Path(tmp) / "in"
            out_dir = Path(tmp) / "out"
            in_dir.mkdir()
            files = {}
            for view in ("front", "left", "back", "right"):
                p = in_dir / f"{view}.png"
                p.write_bytes(b"png")
                files[view] = p
            args = argparse.Namespace(
                name="hero_01",
                no_rig=False,
                idempotency_prefix="charpipe",
                family="smart_mesh",
                model_version="Nexus-v2.0-20260801",
                texture_quality="detailed",
                face_limit=20000,
            )
            buf = io.StringIO()
            with redirect_stdout(buf):
                self.mod.print_manual_mcp_brief(args, files, out_dir)
            text = buf.getvalue()
            self.assertIn("tripo_export_model", text)
            self.assertIn("tripo_get_model_export", text)
            self.assertIn("download_url", text)
            self.assertIn("model_url", text)
            self.assertIn("does not produce a download link", text)
            self.assertIn("charpipe-hero_01-export-glb-v1", text)
            self.assertIn(str(out_dir / "output" / "hero_01_rig.glb"), text)
            # MCP endpoint URL must stay exactly as documented.
            self.assertIn("https://msapi.tripo3d.ai/mcp", text)


if __name__ == "__main__":
    unittest.main()
