# Repo Exorcist — Design

## Overview

Repo Exorcist is a TypeScript monorepo with three parts: an analysis **engine**
(pure functions over a repo directory), a **web dashboard** (Vite + React, spooky
Halloween UI), and a **CLI** (thin wrapper over the engine). The engine is the
heart; the web app and CLI are two faces of the same report.

```
repo-exorcist/
  apps/web/          # Vite + React dashboard
  packages/engine/   # analysis engine (TS compiler API + git + import graph)
  packages/cli/      # repo-exorcist CLI
  .kiro/             # specs, steering, hooks, agents
```

## Architecture

### Analysis pipeline

```
collect files -> parse (TS compiler API) -> build import graph
  -> detectors (dead code, zombie deps, haunted TODOs, ghost files)
  -> score + epitaphs -> report -> patch / PR
```

1. **Collect**: walk the repo, skip `node_modules`, `.git`, `dist`, `build`,
   `coverage`, hidden dirs. Keep `.ts/.tsx/.js/.jsx/.mjs/.cjs` sources and
   `package.json` files.
2. **Parse**: one `ts.Program` per repo (TypeScript compiler API). Real AST:
   exports, imports, references. No regex parsing of code.
3. **Import graph**: nodes are files, edges are resolved imports (relative,
   alias via `tsconfig` paths, `node_modules` packages). Unresolved imports are
   recorded but never treated as ghosts.
4. **Detectors** (each returns `Ghost[]`):
   - `deadCode`: exported/local top-level symbols with zero references in the
     program, excluding entrypoints (default exports of routes/pages, tests,
     configs). Transitive: symbols referenced only by dead symbols are dead.
   - `zombieDeps`: `package.json` deps with zero importers, excluding bins,
     configs, and peer-only usage the engine can see.
   - `hauntedTodos`: `TODO/FIXME/HACK` comments; age from `git blame` on the
     comment line (shell out to `git`, 180-day threshold; "age unknown" without
     git history).
   - `ghostFiles`: files with in-degree 0 in the import graph, excluding
     entrypoints (package.json main/bin, `index.*`, configs, tests).
5. **Score**: `min(100, round(weightedGhosts / sqrt(loc) * 10))` with weights
   dead code 3, zombie dep 2, ghost file 2, haunted TODO 1. Severity per ghost:
   dead code high, ghost file high, zombie dep medium, haunted TODO low/medium
   by age (>365 days = medium).
6. **Epitaphs**: template strings by ghost type by default. When
   `OPENROUTER_API_KEY` is set, the engine calls a free OpenRouter model
   (`:free` suffix) once per report to rewrite epitaphs; failure falls back to
   templates silently.
7. **Patch**: for safe ghosts only (dead code, ghost files), the engine deletes
   the symbol's AST node range / file and produces a unified diff via a small
   diff builder. Zombie deps and TODOs are never auto-patched.

### Data model

```ts
type GhostType = 'dead-code' | 'zombie-dep' | 'haunted-todo' | 'ghost-file';
interface Ghost {
  id: string;
  type: GhostType;
  severity: 'low' | 'medium' | 'high';
  file: string;          // repo-relative path
  line?: number;
  symbol?: string;       // dead export / dep name / TODO text
  ageDays?: number;      // haunted TODOs
  epitaph: string;
  safeToRemove: boolean;
}
interface Report {
  repo: string;
  analyzedAt: string;
  score: number;         // 0-100
  filesAnalyzed: number;
  loc: number;
  ghosts: Ghost[];
  counts: Record<GhostType, number>;
}
```

### Web dashboard

- Vite + React + plain CSS (no heavy UI framework; spooky custom theme:
  dark purple/black, pumpkin orange accents, ghost emoji-free — CSS/SVG art).
- Flow: paste repo URL or local path → Analyze → gauge + ghost list with
  type/severity filters → Download patch / Open PR (token input, stored only
  in memory, never persisted).
- The web app shells out to the engine through a tiny Node API server
  (`apps/web/server.ts`, same process, `POST /api/analyze`).

### CLI

- `repo-exorcist <repo> [--json] [--patch file] [--fail-over n]`.
- Text report: score, counts, top 20 ghosts. JSON mode prints the `Report`.
- Exit code 1 when score exceeds `--fail-over`.

## Kiro usage (for the Devpost write-up)

- **Specs**: this feature spec (`requirements.md`, `design.md`, `tasks.md`)
  was written first; Kiro implements task by task from it.
- **Steering**: `.kiro/steering/product.md` (what Repo Exorcist is),
  `tech.md` (TypeScript, TS compiler API, no regex parsing), `structure.md`
  (monorepo layout).
- **Hooks**: on-save hook runs `tsc --noEmit` + unit tests for changed
  packages; post-commit hook appends a line to the build journal.
- **Custom agents**: `.kiro/agents/ghost-hunter.json` (detection-focused) and
  `.kiro/agents/priest.json` (reviewer: refuses unsafe removals).
- **MCP**: GitHub MCP server for cloning public repos and opening PRs.
- **Powers**: none required; engine is dependency-light (typescript only).

## Correctness

- Detectors are pure functions over `(program, fileList, packageJsons, blame)`,
  unit-tested against fixture repos under `packages/engine/fixtures/`
  (a haunted fixture with known ghosts, a clean fixture with zero ghosts).
- The engine never writes to the analyzed repo except when the user explicitly
  asks for a patch/PR; analysis of a local path is read-only.

## Testing

- Unit tests (vitest) per detector with fixture repos; snapshot of the haunted
  fixture report (score + ghost ids stable).
- E2E smoke: CLI on the haunted fixture → exit 0, JSON report matches
  snapshot; web server `POST /api/analyze` on the fixture → 200 + report.
