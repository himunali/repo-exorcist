# Structure — Repo Exorcist

```
repo-exorcist/
  apps/web/               # Vite + React dashboard + tiny Node API server
    src/                  # React components (ScoreGauge, GhostList, Filters)
    server.ts             # POST /api/analyze
  packages/engine/        # analysis engine (no I/O except git + fs reads)
    src/collect.ts        # file collection
    src/graph.ts          # import graph
    src/detectors/        # deadCode, zombieDeps, hauntedTodos, ghostFiles
    src/score.ts          # hauntedness score + severity
    src/epitaph.ts        # template + optional LLM epitaphs
    src/patch.ts          # exorcism patch builder
    src/pr.ts             # GitHub PR opener
    fixtures/             # haunted + clean fixture repos for tests
  packages/cli/           # repo-exorcist CLI (thin wrapper over engine)
  .kiro/
    specs/repo-exorcist/  # requirements.md, design.md, tasks.md
    steering/             # product.md, tech.md, structure.md
    agents/               # ghost-hunter, priest (custom agents)
    hooks/                # on-save test/lint, post-commit journal
```

- Engine code is pure and testable: detectors take data in, ghosts out.
- The web app and CLI never re-implement detection; they call the engine.
- `.kiro` is part of the repo and must be committed (never gitignored).
