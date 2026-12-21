#!/usr/bin/env python3
"""Stage 2 GLB delivery: official export contract + optional legacy model_url."""
from __future__ import annotations

import argparse
import io
import json
import unittest
from contextlib import redirect_stdout
from email.message import Message
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError

from test_tripo_guard import load_tripo

LIVE_ASSET = {
    "model": {
        "create_time": "2026-12-21T00:00:00Z",
        "image_expires_at": "2026-12-21T01:00:00Z",
        "image_url": "https://cdn.example.test/preview.png",
        "model_id": "m1",
        "model_version": "Nexus-v2.0-20260801",
        "risk_level": "low",
        "source_task_id": "t1",
        "source_task_type": "tripo_rig_model",
    },
    "part_names": [],
    "parts_known": False,
}


class RecordingMcp:
    def __init__(self, responses: list[dict]):
        self.responses = list(responses)
        self.prompts: list[str] = []

    def __call__(self, runner, runner_cmd, claude_bin, prompt, allowed_tools="mcp__tripo__*"):
        self.prompts.append(prompt)
        if not self.responses:
            raise AssertionError(f"unexpected MCP call: {prompt}")
        return self.responses.pop(0)


class FakeHttpResponse:
    def __init__(self, data: bytes = b"glTF"):
        self._data = data

    def read(self) -> bytes:
        return self._data

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class TripoDeliveryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mod = load_tripo()

    def _write_ok(self, url, dst):
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes(b"glTF")
        return 4

    def test_asset_direct_model_url_uses_legacy_shortcut(self):
        url = "https://cdn.example.test/rig.glb?sig=1"
        self.assertEqual(self.mod.asset_direct_model_url({"model_url": url}), url)

    def test_asset_direct_model_url_nested_under_model(self):
        url = "https://cdn.example.test/nested.glb"
        asset = {
            "model": {
                "model_url": url,
                "image_url": "https://cdn.example.test/preview.png",
            },
            "part_names": ["body"],
            "parts_known": True,
        }
        self.assertEqual(self.mod.asset_direct_model_url(asset), url)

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
        self.assertIsNone(self.mod.asset_direct_model_url(LIVE_ASSET))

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

    def test_fetch_uses_nested_model_url_and_skips_export(self):
        mcp = RecordingMcp([{"model": {"model_url": "https://cdn.example.test/nested.glb"}}])

        def poll(*_args, **_kwargs):
            raise AssertionError("export poll should not run when nested model_url is present")

        result = self.mod.fetch_glb_download_url(
            "claude",
            "",
            "claude",
            "model-nested",
            idempotency_key="k",
            poll_interval=1,
            max_wait=10,
            call_mcp_fn=mcp,
            poll_task_fn=poll,
        )
        self.assertEqual(result["source"], "model_url")
        self.assertEqual(result["url"], "https://cdn.example.test/nested.glb")

    def test_fetch_uses_export_when_asset_has_no_model_url(self):
        mcp = RecordingMcp(
            [
                LIVE_ASSET,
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
                LIVE_ASSET,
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

    def test_download_file_sends_browser_user_agent(self):
        captured = []

        def fake_urlopen(req, timeout=None):
            captured.append(req)
            return FakeHttpResponse()

        with TemporaryDirectory() as tmp:
            dst = Path(tmp) / "out.glb"
            nbytes = self.mod.download_file(
                "https://cdn.example.test/a.glb",
                dst,
                urlopen_fn=fake_urlopen,
            )
        self.assertEqual(nbytes, 4)
        self.assertEqual(len(captured), 1)
        ua = captured[0].get_header("User-agent")
        self.assertIsNotNone(ua)
        self.assertIn("Mozilla/5.0", ua)
        self.assertNotIn("Python-urllib", ua)
        self.assertEqual(self.mod.DOWNLOAD_USER_AGENT, ua)

    def test_download_file_wraps_http_403(self):
        def fake_urlopen(req, timeout=None):
            raise HTTPError(req.full_url, 403, "Forbidden", Message(), None)

        with TemporaryDirectory() as tmp:
            dst = Path(tmp) / "out.glb"
            with self.assertRaises(self.mod.GlbDownloadError) as ctx:
                self.mod.download_file("https://cdn.example.test/a.glb", dst, urlopen_fn=fake_urlopen)
        self.assertIn("403", str(ctx.exception))

    def test_deliver_falls_back_to_export_when_model_url_download_fails(self):
        mcp = RecordingMcp(
            [
                {"model_url": "https://cdn.example.test/legacy.glb"},
                {"task_id": "task-export-1"},
                {"download_url": "https://cdn.example.test/export.glb"},
            ]
        )
        urls = []

        def download_fn(url, dst):
            urls.append(url)
            if "legacy" in url:
                raise self.mod.GlbDownloadError("GLB download failed (HTTP 403)")
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(b"glTF")
            return 4

        def poll(*_args, **_kwargs):
            return {"status": "success", "export_id": "export-1"}

        with TemporaryDirectory() as tmp:
            glb_path = Path(tmp) / "out.glb"
            record = {}
            record_path = Path(tmp) / "record.json"
            nbytes, delivery = self.mod.deliver_glb(
                "claude",
                "",
                "claude",
                "model-1",
                glb_path,
                idempotency_key="charpipe-hero-export-glb-v1",
                poll_interval=1,
                max_wait=10,
                record=record,
                record_path=record_path,
                call_mcp_fn=mcp,
                poll_task_fn=poll,
                download_fn=download_fn,
            )
            saved = json.loads(record_path.read_text())
        self.assertEqual(nbytes, 4)
        self.assertEqual(delivery["source"], "export")
        self.assertEqual(urls, [
            "https://cdn.example.test/legacy.glb",
            "https://cdn.example.test/export.glb",
        ])
        self.assertIn("tripo_export_model", mcp.prompts[1])
        self.assertEqual(saved["export_id"], "export-1")
        self.assertEqual(saved["export_task_id"], "task-export-1")

    def test_deliver_persists_export_ids_before_download(self):
        mcp = RecordingMcp(
            [
                LIVE_ASSET,
                {"task_id": "task-export-1"},
                {"download_url": "https://cdn.example.test/export.glb"},
            ]
        )
        seen = {}

        def download_fn(url, dst):
            seen.update(json.loads(record_path.read_text()))
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(b"glTF")
            return 4

        def poll(*_args, **_kwargs):
            return {"status": "success", "export_id": "export-1"}

        with TemporaryDirectory() as tmp:
            glb_path = Path(tmp) / "out.glb"
            record_path = Path(tmp) / "record.json"
            record = {}
            nbytes, delivery = self.mod.deliver_glb(
                "claude",
                "",
                "claude",
                "model-1",
                glb_path,
                idempotency_key="k",
                poll_interval=1,
                max_wait=10,
                record=record,
                record_path=record_path,
                call_mcp_fn=mcp,
                poll_task_fn=poll,
                download_fn=download_fn,
            )
        self.assertEqual(nbytes, 4)
        self.assertEqual(delivery["source"], "export")
        self.assertEqual(seen.get("export_id"), "export-1")
        self.assertEqual(seen.get("export_task_id"), "task-export-1")
        self.assertNotIn("output", seen)

    def test_deliver_reuses_stored_export_without_new_export_task(self):
        mcp = RecordingMcp([{"download_url": "https://cdn.example.test/reuse.glb"}])

        def poll(*_args, **_kwargs):
            raise AssertionError("should not poll a new export when stored export is usable")

        with TemporaryDirectory() as tmp:
            glb_path = Path(tmp) / "out.glb"
            record_path = Path(tmp) / "record.json"
            record = {"export_id": "export-9", "export_task_id": "task-9"}
            nbytes, delivery = self.mod.deliver_glb(
                "claude",
                "",
                "claude",
                "model-1",
                glb_path,
                idempotency_key="charpipe-hero-export-glb-v1",
                poll_interval=1,
                max_wait=10,
                record=record,
                record_path=record_path,
                call_mcp_fn=mcp,
                poll_task_fn=poll,
                download_fn=self._write_ok,
            )
        self.assertEqual(nbytes, 4)
        self.assertEqual(delivery["source"], "export")
        self.assertEqual(delivery["export_id"], "export-9")
        self.assertEqual(delivery["url"], "https://cdn.example.test/reuse.glb")
        self.assertEqual(len(mcp.prompts), 1)
        self.assertIn("tripo_get_model_export", mcp.prompts[0])
        self.assertIn("export_id='export-9'", mcp.prompts[0])
        self.assertTrue(all("tripo_export_model" not in p for p in mcp.prompts))

    def test_deliver_resubmits_idempotent_export_when_stored_export_unusable(self):
        mcp = RecordingMcp(
            [
                {},  # stored export_id lookup: no download_url
                LIVE_ASSET,
                {"task_id": "task-export-1"},
                {"download_url": "https://cdn.example.test/export.glb"},
            ]
        )

        def poll(*_args, **_kwargs):
            return {"status": "success", "export_id": "export-1"}

        with TemporaryDirectory() as tmp:
            glb_path = Path(tmp) / "out.glb"
            record = {"export_id": "stale-export", "export_task_id": "stale-task"}
            nbytes, delivery = self.mod.deliver_glb(
                "claude",
                "",
                "claude",
                "model-1",
                glb_path,
                idempotency_key="charpipe-hero-export-glb-v1",
                poll_interval=1,
                max_wait=10,
                record=record,
                record_path=Path(tmp) / "record.json",
                call_mcp_fn=mcp,
                poll_task_fn=poll,
                download_fn=self._write_ok,
            )
        self.assertEqual(nbytes, 4)
        self.assertEqual(delivery["export_id"], "export-1")
        self.assertTrue(any("tripo_export_model" in p for p in mcp.prompts))
        self.assertIn("idempotency_key='charpipe-hero-export-glb-v1'", "".join(mcp.prompts))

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
            self.assertIn("User-Agent", text)
            self.assertIn("charpipe-hero_01-export-glb-v1", text)
            self.assertIn(str(out_dir / "output" / "hero_01_rig.glb"), text)
            # MCP endpoint URL must stay exactly as documented.
            self.assertIn("https://msapi.tripo3d.ai/mcp", text)


if __name__ == "__main__":
    unittest.main()
