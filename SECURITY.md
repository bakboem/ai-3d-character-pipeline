# Security Policy

## Reporting a Vulnerability

Please email the maintainer listed on [https://github.com/bakboem](https://github.com/bakboem) or open a **private** GitHub security advisory on this repository. Do not file a public issue for undisclosed vulnerabilities.

We aim to acknowledge reports within a few days.

## What this project does (and does not) do

`charpipe` is a **local** 3D character pipeline. It is not a multi-tenant web service.

- The Web Studio (`ui/server.mjs`) binds to `127.0.0.1` only, checks `Host` / `Origin`, and requires a per-process session token for `/api/*`.
- The Studio **does not** accept `agentCmd` / `runnerCmd` from the browser. Custom shell commands are CLI-only (`--agent-cmd`, `--runner-cmd`).
- Paid / credit-spending steps (`--yes` on Stage 1 / Stage 2) require an explicit extra confirmation from the UI (`confirmPaid`) or the CLI flag you typed yourself.
- Agents must **never** add `--yes` unless the human explicitly approved spending Codex quota or Tripo credits.

## Mixamo helper script

`stage4-mixamo/mixamo_page.js` talks to unofficial Mixamo export endpoints. It is optional, documented as a terms-of-use risk, and is **not** the default download path. Prefer the mixamo.com Download button.

## Secrets

Do not commit `.env`, `.env.local`, `pipeline.config.json` with machine-specific secrets, or Mixamo / Tripo session cookies. `workspace/` is gitignored and is the place for private generated assets.
