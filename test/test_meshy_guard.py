#!/usr/bin/env python3
"""Mocked HTTP and credit guards for the Meshy Stage 2 backend."""
from __future__ import annotations

import importlib.util
import io
import json
import os
import tempfile
import unittest
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("meshy_pipeline", ROOT / "stage2-meshy" / "meshy_pipeline.py")
MOD = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MOD)
ASSET = "https://assets.meshy.ai/character.glb?signed=example"
GLB = b"glTF\x02\x00\x00\x00\x18\x00\x00\x00\x04\x00\x00\x00JSON{}  "


def response(body, headers=None):
    result = io.BytesIO(json.dumps(body).encode() if isinstance(body, dict) else body)
    result.headers = headers or {}
    return result


class MeshyGuardTests(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        root = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        self.out = root / "out"
        self.argv = ["--name", "hero", "--input-dir", str(root), "--out-dir", str(self.out)]
        for view, content in (("front", b"f"), ("left", b"l"), ("back", b"b"), ("right", b"r")):
            (root / f"{view}.png").write_bytes(content)
        self.env = stack.enter_context(patch.dict(os.environ, {"MESHY_API_KEY": "fake-key"}))
        self.http = stack.enter_context(patch.object(MOD, "build_opener")).return_value.open
        self.asset = stack.enter_context(patch.object(MOD, "urlopen"))
        self.sleep = stack.enter_context(patch.object(MOD.time, "sleep"))
        stack.enter_context(patch("sys.stdout", new_callable=io.StringIO))
        self.stderr = stack.enter_context(patch("sys.stderr", new_callable=io.StringIO))

    def test_dry_run_does_not_require_key_create_files_or_call_meshy(self):
        del self.env["MESHY_API_KEY"]
        self.assertEqual(MOD.main(self.argv), 0)
        self.assertFalse(self.out.exists())
        self.http.assert_not_called()
        self.asset.assert_not_called()

    def test_only_exact_yes_with_key_can_submit(self):
        with self.assertRaises(SystemExit):
            MOD.main([*self.argv, "--y"])
        del self.env["MESHY_API_KEY"]
        with self.assertRaises(SystemExit):
            MOD.main([*self.argv, "--yes"])
        self.assertFalse(self.out.exists())
        self.http.assert_not_called()

    def test_rigs_completed_generation_and_downloads_without_api_key(self):
        self.http.side_effect = [
            response({"id": "mesh-id", "status": "PENDING"}, {"Retry-After": "2"}),
            response({"status": "IN_PROGRESS"}),
            response({"status": "SUCCEEDED", "output": {"model_urls": {"glb": "https://example.org/raw.glb"}}}),
            response({"id": "rig-id", "status": "PENDING"}),
            response({"status": "SUCCEEDED", "output": {"rigged_character_glb_url": ASSET}}),
        ]
        self.asset.return_value = response(GLB)
        self.assertEqual(MOD.main([*self.argv, "--yes"]), 0)

        create, poll, poll_again, rig, poll_rig = [call.args[0] for call in self.http.call_args_list]
        self.assertEqual(create.full_url, f"{MOD.API}/multi-image-to-3d")
        self.assertEqual(create.get_method(), "POST")
        self.assertEqual(create.get_header("Authorization"), "Bearer fake-key")
        self.assertTrue(create.get_header("User-agent").startswith("ai-3d-character-pipeline/"))
        self.assertEqual(json.loads(create.data), {
            "image_urls": ["data:image/png;base64," + data for data in ("Zg==", "bA==", "Yg==", "cg==")],
            "ai_model": "latest",
            "should_texture": True,
            "texture_model": "meshy-n1",
            "target_formats": ["glb"],
            "should_remesh": True,
            "target_polycount": 20000,
        })
        self.assertEqual([r.full_url for r in [poll, poll_again, poll_rig]], [
            f"{MOD.API}/tasks/mesh-id", f"{MOD.API}/tasks/mesh-id", f"{MOD.API}/tasks/rig-id",
        ])
        self.assertEqual(self.sleep.call_args_list[0].args, (2,))
        self.assertEqual(rig.full_url, f"{MOD.API}/rigging")
        self.assertEqual(json.loads(rig.data), {
            "input_task_id": "mesh-id", "animation_type": "biped", "skeleton_template": "mixamo",
        })
        download = self.asset.call_args.args[0]
        self.assertEqual(download.full_url, ASSET)
        self.assertIsNone(download.get_header("Authorization"))
        self.assertEqual((self.out / "output" / "hero_rig.glb").read_bytes(), GLB)

    def test_no_rig_downloads_generation_output(self):
        self.http.return_value = response({
            "id": "mesh-id", "status": "SUCCEEDED", "output": {"model_urls": {"glb": ASSET}},
        })
        self.asset.return_value = response(GLB)
        self.assertEqual(MOD.main([*self.argv, "--yes", "--no-rig", "--ai-model", "meshy-6-lite"]), 0)
        self.http.assert_called_once()
        self.assertEqual(json.loads(self.http.call_args.args[0].data)["ai_model"], "meshy-6-lite")
        self.assertEqual((self.out / "output" / "hero.glb").read_bytes(), GLB)

    def test_failed_generation_never_rigs_or_downloads(self):
        self.http.return_value = response({
            "id": "mesh-id", "status": "FAILED", "task_error": {"code": "invalid_input"},
        })
        self.assertEqual(MOD.main([*self.argv, "--yes"]), 1)
        self.http.assert_called_once()
        self.asset.assert_not_called()
        self.assertIn("mesh-id: FAILED (invalid_input)", self.stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
