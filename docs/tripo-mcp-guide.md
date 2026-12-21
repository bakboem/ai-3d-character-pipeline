# Tripo Studio MCP Guide & Pitfalls

## One-Time Setup

Register the official Tripo Studio MCP server in Claude Code and complete OAuth authorization in your browser (no password entry required):

```bash
claude mcp add --transport http --scope user --client-id studio-claude-code --callback-port 3000 tripo https://msapi.tripo3d.ai/mcp
claude mcp login tripo
```

## Recommended 2-Step Workflow (`smart_mesh` Nexus v2)

Instead of replicating the 5-step Web Studio flow (`HD -> segment -> smart_low_poly -> texture -> rig`), use **2 MCP calls**:

1. `tripo_multiview_to_model`
   - `family`: `"smart_mesh"`
   - `model_version`: `"Nexus-v2.0-20260801"`
   - `texture`: `true`
   - `texture_quality`: `"detailed"` (4K)
   - `face_limit`: `20000`
   - `quad`: `false` (triangles)
   - Upload images beforehand via `tripo_create_image_upload_grant` + HTTP `PUT`.
2. `tripo_rig_model`
   - `topology`: `"biped"`
   - `spec`: `"mixamo"`

### Download the rigged GLB (delivery)

`tripo_get_model_asset` returns metadata, a preview `image_url`, `part_names`, and standalone `animations` — not a downloadable mesh. Rigging itself does not produce a download link. After the rig task succeeds, deliver the GLB with:

1. `tripo_export_model` (`source_model_id` = the rigged model, `format`: `"glb"`, omit `animations`)
2. Poll `tripo_get_model_task` until `success` and read `task.export_id`
3. `tripo_get_model_export` for the signed `download_url`

Own-model export is a non-credit operation (plan quota still applies). Persist `export_task_id` / `export_id` as soon as the export task succeeds, before downloading, so a rerun can reuse `tripo_get_model_export`. Signed CDN URLs require a browser User-Agent; Python urllib's default is rejected (Cloudflare 1010).

If `tripo_get_model_asset` still returns a signed `model_url` (top-level or nested under `model`), that is an optional direct-GLB shortcut — try it, and if the download fails, fall back to the export path. Ignore preview `image_url`.

### Measured Benchmarks (Same 4-View Inputs)

| Metric | Web Studio (H3.5) | Official MCP (`smart_mesh` Nexus v2) |
|---|---|---|
| Steps | 5 manual/browser clicks + export capture | 2 MCP tool calls |
| Tripo server time | ~10 min (including retopo queue) | ~60–70s gen + ~15s rig |
| Triangles / Meshes | ~19.5K / 1 mesh | ~21K / 1 mesh |
| Credits | ~120 (45 + 35 + 20 + 20) | ~130 (110 + 20) |
| Face & hair quality | Good | Clean irises, crisp hair & armor edges |
| Parallelism | 1 tab per browser interaction | Fully headless & parallelizable |

## Hard-Won Pitfalls (Do Not Repeat These!)

1. **Always read the MCP server instructions first**: Crucial constraints (valid `part_names` rules, supported versions) live in the server instructions.
2. **Never segment an HD mesh just to invent `part_names` for `tripo_smart_low_poly_model`**: Only pass `part_names` returned by `tripo_get_model_asset` when `parts_known=true`. Segmenting into 6–7 separate parts and then re-texturing introduces ugly blotches and seams across the face.
3. **Baking order matters**: `do_bake` transfers high-poly texture/normal details onto a low-poly mesh—texturing must happen on the unified high-poly model *before* low-poly reduction, not on segmented chunks afterward.
4. **Skip `tripo_remesh_model` for game characters**: `remesh` does not bake textures/normals and destroys visual detail. Use `smart_mesh` directly so the low-poly mesh and 4K texture are generated together without decimation tearing eyes or hair.
5. **Version availability**: The MCP endpoint currently exposes HD up to v3.1 and Smart Mesh up to Nexus v2 (texturing runs v3.5 internally). If you specifically need the H3.5 web preview model, use the fallback scripts in `stage2-tripo/legacy-canvas/`.
6. **Always pass deterministic `idempotency_key`**: Prevents accidental double credit deductions when retrying network timeouts. `tripo_mcp_pipeline.py` persists every task ID and model ID into `record.json` so interrupted runs resume cleanly.
7. **Do not treat `tripo_get_model_asset` as a file download**: As of Skill v0.1.11 (still current in v0.1.16), that tool returns metadata, preview `image_url`, `part_names`, and standalone `animations` (live payloads nest this under `model` and typically omit `model_url`). Download the mesh with `tripo_export_model` → `tripo_get_model_export` (`download_url`), using a browser User-Agent. If `model_url` is still present (top-level or `model.model_url`), it is an optional shortcut — fall back to export if that download fails.
