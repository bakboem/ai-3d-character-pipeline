#!/usr/bin/env python3
"""Local HTTP receiver for legacy Tripo Studio Web exports.

Accepts POST /<asset_name> strictly from https://studio.tripo3d.ai for an explicit allow-list
of asset names, verifies GLB magic header, writes `<out-dir>/<name>/output/<name>.glb`,
and exits once every expected asset has been received.

Usage:
    python3 stage2-tripo/legacy-canvas/recv_multi.py --out-dir workspace/tripo [--port 8765] hero_01 hero_02
"""
import argparse
import hashlib
import os
from http.server import BaseHTTPRequestHandler, HTTPServer

ORIGIN = "https://studio.tripo3d.ai"


def main():
    ap = argparse.ArgumentParser(description="Receive exported GLBs from Tripo Studio Web")
    ap.add_argument("--out-dir", required=True, help="Root output directory")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("names", nargs="+", help="Allow-listed asset names")
    args = ap.parse_args()

    root = os.path.abspath(args.out_dir)
    names = set(args.names)
    done = set()

    class Handler(BaseHTTPRequestHandler):
        def cors(self):
            self.send_header("Access-Control-Allow-Origin", ORIGIN)
            self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "content-type")
            self.send_header("Access-Control-Allow-Private-Network", "true")

        def do_OPTIONS(self):
            self.send_response(204)
            self.cors()
            self.end_headers()

        def do_POST(self):
            name = self.path.strip("/")
            if self.headers.get("Origin") != ORIGIN or name not in names:
                self.send_response(403)
                self.cors()
                self.end_headers()
                return
            length = int(self.headers["Content-Length"])
            data = self.rfile.read(length)
            if data[:4] != b"glTF":
                self.send_response(400)
                self.cors()
                self.end_headers()
                return
            out_dir = os.path.join(root, name, "output")
            os.makedirs(out_dir, exist_ok=True)
            out_path = os.path.join(out_dir, f"{name}.glb")
            with open(out_path, "wb") as f:
                f.write(data)
            sha = hashlib.sha256(data).hexdigest()
            done.add(name)
            self.send_response(200)
            self.cors()
            self.end_headers()
            self.wfile.write(f"{length} {sha}".encode())
            print("WROTE", name, length, sha, flush=True)

        def log_message(self, *args):
            pass

    srv = HTTPServer(("127.0.0.1", args.port), Handler)
    print(f"READY on http://127.0.0.1:{args.port} expecting {sorted(names)}", flush=True)
    while done != names:
        srv.handle_request()
    print("ALL DONE", flush=True)


if __name__ == "__main__":
    main()
