#!/usr/bin/env python3
"""Guards for Codex sandbox flags and docker-parameter injection on --runner-cmd."""
from __future__ import annotations

import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MOD_PATH = ROOT / "stage2-tripo" / "tripo_mcp_pipeline.py"


def load_tripo():
    spec = importlib.util.spec_from_file_location("tripo_mcp_pipeline", MOD_PATH)
    mod = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(mod)
    return mod


class TripoGuardTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mod = load_tripo()

    def test_codex_argv_locks_workspace_write_sandbox(self):
        argv = self.mod.codex_exec_argv()
        self.assertEqual(argv[0], "codex")
        self.assertIn("-s", argv)
        self.assertEqual(argv[argv.index("-s") + 1], "workspace-write")
        self.assertNotIn("danger-full-access", argv)
        # Prompt is stdin-only so it cannot inject extra docker/CLI flags.
        self.assertTrue(all(not a.startswith("Call ") for a in argv))

    def test_blocks_docker_privileged_runner_cmd(self):
        with self.assertRaises(RuntimeError) as ctx:
            self.mod.assert_runner_cmd_safe("docker run --privileged -v /:/host alpine")
        self.assertIn("docker", str(ctx.exception).lower())

    def test_allows_plain_mcp_cli(self):
        self.mod.assert_runner_cmd_safe("my-mcp-cli --mcp tripo")
        self.assertIsNone(self.mod.find_unsafe_docker_params("gemini -p"))


if __name__ == "__main__":
    unittest.main()
