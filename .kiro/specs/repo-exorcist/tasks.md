# Repo Exorcist — Tasks

- [x] 1. Scaffold the monorepo
  - [x] 1.1 Create `apps/web`, `packages/engine`, `packages/cli` with
    `package.json` workspaces, TypeScript configs, MIT LICENSE, README
  - [x] 1.2 Add `.gitignore` (node_modules, dist, .env — never `.kiro`)
  - [x] 1.3 Verify `npm install` + `tsc --noEmit` pass on the empty scaffold
- [x] 2. Build the engine core
  - [x] 2.1 File collector (skip node_modules/.git/dist/build/coverage)
  - [x] 2.2 TS program loader + import graph builder (relative, tsconfig
    paths, package imports)
  - [x] 2.3 Types: `Ghost`, `Report` (see design.md)
- [x] 3. Implement detectors (one per task, each with fixture tests)
  - [x] 3.1 Dead code detector (TS compiler API, transitive, entrypoint
    exclusions)
  - [x] 3.2 Zombie dependency detector (package.json vs import graph)
  - [x] 3.3 Haunted TODO detector (comment scan + `git blame` age, 180 days)
  - [x] 3.4 Ghost file detector (import graph in-degree 0, entrypoint
    exclusions)
  - [x] 3.5 Haunted fixture repo + clean fixture repo under
    `packages/engine/fixtures/`
- [x] 4. Score, epitaphs, patch
  - [x] 4.1 Hauntedness score + severity rules
  - [x] 4.2 Template epitaphs; optional OpenRouter free-model rewrite with
    silent fallback
  - [x] 4.3 Patch builder for safe ghosts (dead code, ghost files only)
  - [x] 4.4 GitHub PR opener (token from env/input, branch `exorcist/<date>`)
- [x] 5. CLI
  - [x] 5.1 `repo-exorcist <repo> [--json] [--patch file] [--fail-over n]`
  - [x] 5.2 Text report + JSON mode + exit codes
- [x] 6. Web dashboard
  - [x] 6.1 Vite + React scaffold, spooky theme (dark purple, pumpkin orange)
  - [x] 6.2 Repo input + analyze flow (`POST /api/analyze`)
  - [x] 6.3 Score gauge + ghost list with type/severity filters + epitaphs
  - [x] 6.4 Download patch button + Open PR button (token in-memory only)
- [x] 7. Quality gates

> Phase 7 was completed by hand (Idris, 2026-11-26) after Kiro hit its
> monthly usage limit mid-phase-7. The gates caught two real defects,
> both fixed: (1) `npm run build` built workspaces alphabetically, so
> apps/web and packages/cli built before packages/engine existed — the
> root build script now builds the engine first; (2) stale
> `*.tsbuildinfo` files (absolute checkout paths) broke fresh-checkout
> typechecks — now gitignored and excluded from clean-checkout copies.
> The nested fixture .git is a test artifact: gitignored, regenerated
> by fixtures/haunted/setup-git.sh; a simulated `git add -A` shows the
> fixture as plain files (66 files staged, 0 gitlinks).
  - [x] 7.1 Unit tests (vitest) per detector; snapshot test on haunted fixture
  - [x] 7.2 E2E smoke: CLI + web API on the haunted fixture
  - [x] 7.3 `tsc --noEmit` + tests green on a clean checkout
- [ ] 8. Demo + submission
  - [ ] 8.1 Record demo video (<3 min, public YouTube): analyze a real repo,
    show ghosts, download patch
  - [ ] 8.2 README with Kiroween badge, how Kiro was used, run instructions
  - [ ] 8.3 Push to public GitHub repo (user creates repo; include LICENSE
    and `.kiro` at root)
  - [ ] 8.4 Submit on Devpost (Frankenstein category) before 4 Dec 14:00 PT
