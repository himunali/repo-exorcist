# 👻 Repo Exorcist

**Kiroween 2026 — Frankenstein category.** A haunted-codebase inspector stitched
together from the TypeScript compiler API, git history archaeology, the GitHub
API, an LLM séance, and a spooky web dashboard.

Point it at a local repo folder. Get a **hauntedness score** (0–100), a list of ghosts with
epitaphs, and an **exorcism patch** (or a pull request) that removes the safe
ones.

## The ghosts it hunts

| Ghost | What it is |
|---|---|
| 💀 Dead code | Exported/local functions nothing ever calls (real AST, not regex) |
| 🧟 Zombie dependency | A `package.json` dep no file ever imports |
| 👻 Haunted TODO | A `TODO`/`FIXME` rotting for 180+ days (via `git blame`) |
| 🕸️ Ghost file | A source file nothing imports and no entrypoint claims |

## Quick start

```bash
npm install
npm run build

# CLI (local repo path)
npx repo-exorcist ./path/to/repo --json --patch exorcism.patch

# Web dashboard — two terminals:
# 1) API server (port 3001)
npx tsx apps/web/server.ts
# 2) dashboard (port 5173, proxies /api to :3001)
npm run dev
```

## Deploy (Render, free tier)

`render.yaml` at the repo root is a Render Blueprint: one Node web service,
build `npm install --include=dev && npm run build`, start
`npx tsx apps/web/server.ts`. In production the same server serves the built
dashboard from `apps/web/dist` on the same `$PORT` — no second process.

Deploy: Render dashboard → New → Blueprint → pick this repo → deploy.
The build also runs `packages/engine/fixtures/haunted/setup-git.sh` so the
bundled haunted fixture has its backdated git history (TODO aging needs it).

Try it on the live app: the path box comes prefilled with
`packages/engine/fixtures/haunted` — just hit Analyze (score 38, 13 ghosts).
Free tier sleeps after ~15 min idle; first load after sleep takes ~30–60 s.


## How Kiro was used

- **Spec-driven development**: the full spec lives in
  `.kiro/specs/repo-exorcist/` (requirements, design, tasks) — Kiro implements
  task by task from it, one phase per headless CLI turn.
- **Steering**: `.kiro/steering/` holds product, tech, and structure rules
  (TypeScript only, TS compiler API, never regex source code for usage).
- **Verification gates**: every phase ends with `tsc --noEmit`, `vitest run`,
  and a live smoke test before the next phase starts (82 tests passing,
  including a snapshot test pinning the full haunted-fixture report).
- **Phase 7, finished by hand**: Kiro hit its monthly usage limit halfway
  through phase 7, so the remaining gates were completed without it — a
  snapshot test, an E2E smoke script (`npm run smoke`), and a clean-checkout
  gate (`npm run clean-checkout`: fresh copy, install, build, typecheck,
  tests, smoke — all green). The gates caught two real defects, both fixed:
  the root build script now builds the engine workspace first (npm otherwise
  builds `apps/*` before `packages/*`), and stale `*.tsbuildinfo` files are
  gitignored.
- Custom agents and hooks were planned in the design doc but are **not**
  implemented in v1; no MCP server is configured.

## Limitations

- Local repo paths only in v1 — no cloning from a URL yet (clone the repo
  yourself first, then point the tool at the folder).
- The TODO detector can flag prose that merely mentions "TODO" in a comment.
- Epitaph rewrites via LLM are optional (OpenRouter free models); without a
  key the built-in templates are used.

## Status

Built for Kiroween 2026 (submission period 30 Oct – 4 Dec 2026). JS/TS repos
in v1.
