# Product — Repo Exorcist

Repo Exorcist finds the ghosts haunting a JavaScript/TypeScript codebase and
helps exorcise them.

- **Audience**: developers with a repo that has grown organically and now
  carries dead code, unused dependencies, and ancient TODOs.
- **Core loop**: paste a local repo path → see a hauntedness score → read each ghost's
  epitaph → download an exorcism patch or open a PR.
- **Tone**: spooky but professional. Halloween theme (ghosts, séances,
  exorcisms) wrapped around a serious static-analysis tool. Never joke at the
  expense of correctness: a ghost is only reported when the evidence is real
  (AST references, import graph, git blame).
- **Non-goals**: multi-language analysis (JS/TS only in v1), auto-merging PRs,
  paid LLM features (LLM epitaphs are optional and free-tier only).
