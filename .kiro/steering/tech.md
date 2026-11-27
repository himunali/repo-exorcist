# Tech — Repo Exorcist

- **Language**: TypeScript everywhere (engine, web, CLI). Node 22+.
- **Parsing**: TypeScript compiler API only for code analysis. Never regex
  source code to decide whether a symbol is used.
- **Web**: Vite + React, plain CSS, no component library. One tiny Node API
  server (`apps/web/server.ts`) serving the engine over `POST /api/analyze`.
- **Testing**: vitest. Fixture repos under `packages/engine/fixtures/`.
- **Dependencies**: keep them minimal. Engine depends on `typescript` only
  (plus dev deps). No paid APIs; OpenRouter free models only, key optional.
- **Secrets**: GitHub tokens and API keys come from env vars or in-memory
  form input only. Never write them to disk, never commit them, never log them.
