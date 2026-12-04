# Legacy Tripo Studio Web Canvas Helpers

> **Recommended default**: Use the official **Tripo Studio MCP** workflow (`stage2-tripo/tripo_mcp_pipeline.py`) instead. It runs headlessly in 2 tool calls (`smart_mesh` Nexus v2 + `tripo_rig_model`) and avoids brittle DOM clicking.

Keep these legacy helpers only if you specifically need a web-only preview model (such as Tripo H3.5 preview before it arrives on the MCP endpoint).

## Files

- `serve_inputs.py` — Serves `<root>/<asset_id>/input/{front,left,back,right}.png` on `127.0.0.1:8766` with strict CORS restricted to `https://studio.tripo3d.ai`.
- `recv_multi.py` — Local HTTP receiver on `127.0.0.1:8765` that accepts GLB POSTs from `https://studio.tripo3d.ai` for an explicit allow-list of asset names, avoiding cluttering `~/Downloads`.
- `capture.js` — Browser console snippet that intercepts GLB exports in Tripo Studio and POSTs them directly to `recv_multi.py`.
- `canvas_helper.js` — VueFlow DOM helper for inspecting/connecting Tripo Studio Canvas nodes.
