#!/usr/bin/env python3
"""Local CORS image server for legacy Tripo Studio Web Canvas workflow.

Serves `<root>/<asset_id>/input/{front,left,back,right}.png` at:
    GET http://127.0.0.1:8766/<asset_id>/<view>.png

Restricted strictly to Origin: https://studio.tripo3d.ai.

Usage:
    python3 stage2-tripo/legacy-canvas/serve_inputs.py --dir workspace/tripo [--port 8766]
"""
import argparse
import os
import re
from http.server import BaseHTTPRequestHandler, HTTPServer

ORIGIN = "https://studio.tripo3d.ai"


def make_handler(root: str):
    class Handler(BaseHTTPRequestHandler):
        def cors(self):
            self.send_header("Access-Control-Allow-Origin", ORIGIN)
            self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
            self.send_header("Access-Control-Allow-Private-Network", "true")

        def do_OPTIONS(self):
            self.send_response(204)
            self.cors()
            self.end_headers()

        def do_GET(self):
            m = re.fullmatch(r"/([A-Za-z0-9_-]+)/(front|left|back|right)\.png", self.path)
            if not m or self.headers.get("Origin") not in (ORIGIN, None):
                self.send_response(403)
                self.cors()
                self.end_headers()
                return
            path = os.path.join(root, m.group(1), "input", m.group(2) + ".png")
            if not os.path.isfile(path):
                self.send_response(404)
                self.cors()
                self.end_headers()
                return
            with open(path, "rb") as f:
                data = f.read()
            self.send_response(200)
            self.cors()
            self.send_header("Content-Type", "image/png")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *args):
            pass

    return Handler


def main():
    ap = argparse.ArgumentParser(description="Serve 4-view PNGs to Tripo Studio Web Canvas")
    ap.add_argument("--dir", required=True, help="Root directory containing <asset_id>/input/<view>.png")
    ap.add_argument("--port", type=int, default=8766)
    args = ap.parse_args()
    root = os.path.abspath(args.dir)
    print(f"READY serving {root} on http://127.0.0.1:{args.port}", flush=True)
    HTTPServer(("127.0.0.1", args.port), make_handler(root)).serve_forever()


if __name__ == "__main__":
    main()
