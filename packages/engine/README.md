# @repo-exorcist/engine

The analysis engine for Repo Exorcist. Pure TypeScript functions — no I/O except
reading the target repo's files and git history.

Depends only on the `typescript` compiler API. No network calls, no paid APIs.

## Exports

- `Ghost`, `GhostType`, `Report` — shared data types (see `src/types.ts`)
- Detectors, scorer, patch builder, epitaph generator — added in later tasks
