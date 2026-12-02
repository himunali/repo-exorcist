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

## Deploy (Vercel Hobby, free tier — no card)

`vercel.json` at the repo root deploys the dashboard as a static site
(`apps/web/dist`) plus the API as serverless functions (`api/analyze.ts`,
`api/patch.ts`, `api/pr.ts` — the same routes as `apps/web/server.ts`,
which stays for local single-port use). Vercel Hobby is free with no
credit card and no expiry.

Deploy: [vercel.com](https://vercel.com) → sign up with GitHub → Add New →
Project → import this repo → Deploy. No settings to change: the build
command, output directory, and function file includes all come from
`vercel.json`.

Why serverless needs one extra file: the functions run without git, so the
TODO detector reads precomputed blame ages from
`packages/engine/fixtures/haunted/.exorcist-blame.json` (generated from the
fixture's backdated 2020-01-01 commit). The fixture reports the same
numbers on Vercel as locally — verified end to end before this deploy.

Try it on the live app: the path box comes prefilled with
`packages/engine/fixtures/haunted` — just hit Analyze (score 36, 12 ghosts).
Serverless functions cold-start in a few seconds after idle; there is no
15-minute sleep like Render's free tier.

Note: `render.yaml` is still in the repo, but Render is not usable for this
project right now — a fresh Render account demands a credit card even for
the free Blueprint (account-level anti-fraud flag, 27 Nov 2026). Koyeb is
also out: its free tier closed to new sign-ups after the Mistral AI
acquisition (Sep 2026).


## How Kiro was used

- **Spec-driven development**: the full spec lives in
  `.kiro/specs/repo-exorcist/` (requirements, design, tasks) — Kiro implements
  task by task from it, one phase per headless CLI turn.
- **Steering**: `.kiro/steering/` holds product, tech, and structure rules
  (TypeScript only, TS compiler API, never regex source code for usage).
- **Verification gates**: every phase ends with `tsc --noEmit`, `vitest run`,
  and a live smoke test before the next phase starts (85 tests passing,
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
- The TODO detector only reports TODO/FIXME/HACK/XXX when the keyword is
  the first token of a comment — prose that merely mentions one
  mid-sentence is ignored.
- Epitaph rewrites via LLM are optional (OpenRouter free models); without a
  key the built-in templates are used.

## Status

Built for Kiroween 2026 (submission period 30 Oct – 4 Dec 2026). JS/TS repos
in v1.
