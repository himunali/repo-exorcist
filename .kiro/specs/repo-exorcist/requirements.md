# Repo Exorcist — Requirements

## Introduction

Repo Exorcist is a haunted-codebase inspector. It scans a JavaScript/TypeScript
repository, finds the ghosts haunting it (dead code, zombie dependencies, haunted
TODOs, ghost files), scores how haunted the repo is, and helps exorcise the ghosts
with a safe removal patch or a GitHub pull request. It ships as a web dashboard
plus a CLI, built with Kiro (spec-driven development, steering, and phased
builds with verification gates).

Kiroween 2026 — Frankenstein category: a chimera stitched from the TypeScript
compiler API, git history archaeology, the GitHub API, an LLM "séance", and a
spooky web dashboard.

## Glossary

- **Ghost**: one haunting found in a repo (dead code, zombie dep, haunted TODO,
  ghost file).
- **Dead code**: an exported or top-level function/class/variable that is never
  imported or referenced anywhere in the repo.
- **Zombie dependency**: a package listed in `package.json` dependencies that is
  never imported by any source file.
- **Haunted TODO**: a `TODO` / `FIXME` / `HACK` comment whose `git blame` age is
  older than 180 days.
- **Ghost file**: a source file that no other file imports and that is not a
  registered entrypoint (package.json main/bin, config, test, or index file).
- **Hauntedness score**: 0–100, higher means more haunted.
- **Exorcism**: a unified diff (`.patch`) that removes safe ghosts, or a GitHub
  pull request with the same removals.

## Requirements

### Requirement 1: Repo input

**User Story:** As a developer, I want to point Repo Exorcist at a repo, so it can
inspect the code I actually ship.

#### Acceptance Criteria

1. WHEN the user provides a public GitHub repo URL, THE Repo Exorcist SHALL
   shallow-clone it into a temp directory and analyze the default branch.
2. WHEN the user provides a local directory path, THE Repo Exorcist SHALL analyze
   that directory in place without copying it.
3. WHEN the repo URL is invalid, private, or unreachable, THE Repo Exorcist SHALL
   return a clear error naming the reason (not found / private / network).
4. WHEN the repo contains no JavaScript or TypeScript source files, THE Repo Exorcist
   SHALL report "no analyzable code" instead of an empty report.

### Requirement 2: Dead code detection

**User Story:** As a developer, I want to know which functions and exports nothing
ever calls, so I can delete them with confidence.

#### Acceptance Criteria

1. THE Repo Exorcist SHALL parse JS/TS sources with the TypeScript compiler API
   (real AST, not regex).
2. THE Repo Exorcist SHALL report exported functions, classes, consts and
   top-level local functions that have zero references anywhere in the repo.
3. THE Repo Exorcist SHALL NOT report framework entrypoints (default exports of
   route/page files, test files, config files) as dead code.
4. WHEN a symbol is referenced only by other dead symbols, THE Repo Exorcist SHALL
   still report the whole dead cluster (transitive dead code).

### Requirement 3: Zombie dependency detection

**User Story:** As a developer, I want to know which dependencies I pay for but
never use, so I can prune `package.json`.

#### Acceptance Criteria

1. THE Repo Exorcist SHALL list every entry of `dependencies` and
   `devDependencies` in each `package.json` found.
2. THE Repo Exorcist SHALL report a dependency as a zombie WHEN no source file
   imports, requires, or references it (including subpath and scoped packages).
3. THE Repo Exorcist SHALL NOT report a dependency as a zombie WHEN it is only
   used by config files, CLI bins, or peer-dependency declarations it can see.

### Requirement 4: Haunted TODO detection

**User Story:** As a developer, I want to see which TODOs have been rotting for
months, so the oldest promises stop haunting the codebase.

#### Acceptance Criteria

1. THE Repo Exorcist SHALL find `TODO`, `FIXME`, and `HACK` comments in source
   files.
2. THE Repo Exorcist SHALL attach the `git blame` age in days to each TODO.
3. THE Repo Exorcist SHALL report a TODO as haunted WHEN its age is over 180 days.
4. WHEN the repo has no git history, THE Repo Exorcist SHALL list TODOs without
   ages and mark them "age unknown" instead of failing.

### Requirement 5: Ghost file detection

**User Story:** As a developer, I want to find orphaned files nothing imports, so
I can tell whether they are dead weight or forgotten features.

#### Acceptance Criteria

1. THE Repo Exorcist SHALL build an import graph of all source files.
2. THE Repo Exorcist SHALL report a file as a ghost file WHEN no other file
   imports it AND it is not a registered entrypoint.
3. THE Repo Exorcist SHALL treat `package.json` main/bin files, `index.*` barrel
   files, config files, and test files as entrypoints (never ghosts).

### Requirement 6: Hauntedness score and epitaphs

**User Story:** As a developer, I want one number that tells me how haunted my
repo is, and a plain-English note per ghost, so I can prioritize the exorcism.

#### Acceptance Criteria

1. THE Repo Exorcist SHALL compute a hauntedness score from 0 to 100 from ghost
   counts weighted by severity (dead code 3, zombie dep 2, ghost file 2,
   haunted TODO 1), normalized by repo size.
2. THE Repo Exorcist SHALL assign each ghost a severity (low / medium / high).
3. THE Repo Exorcist SHALL write a one-line epitaph for each ghost in plain
   English (template-based by default; LLM-written when an OpenRouter key is
   provided, using a free model).
4. WHEN no ghosts are found, THE Repo Exorcist SHALL report score 0 with the
   message "This repo is clean. No ghosts detected."

### Requirement 7: Exorcism (patch and PR)

**User Story:** As a developer, I want the ghosts removed for me, so I do not
have to delete dead code by hand.

#### Acceptance Criteria

1. THE Repo Exorcist SHALL generate a unified diff (`.patch`) that removes
   dead code and ghost files rated safe (dead code with zero references, ghost
   files with zero imports).
2. THE Repo Exorcist SHALL NEVER include zombie-dependency removal or haunted
   TODO removal in the automatic patch (those need a human decision).
3. WHEN the user provides a GitHub token with repo scope, THE Repo Exorcist
   SHALL open a pull request on the repo with the patch applied on a new branch
   named `exorcist/<date>`.
4. WHEN no token is provided, THE Repo Exorcist SHALL offer the `.patch` file
   for download instead.

### Requirement 8: Web dashboard

**User Story:** As a developer, I want a spooky dashboard that shows me the
hauntings, so the report is fun to read and easy to act on.

#### Acceptance Criteria

1. THE Repo Exorcist SHALL provide a single-page web dashboard (repo URL input,
   analyze button, results view).
2. THE Repo Exorcist SHALL display the hauntedness score as a gauge, ghosts
   grouped by type, and filters by type and severity.
3. THE Repo Exorcist SHALL show each ghost with file, line, severity, age (for
   TODOs), and epitaph.
4. THE Repo Exorcist SHALL provide a download button for the exorcism patch and,
   when a token is present, an "Open PR" button.

### Requirement 9: CLI

**User Story:** As a developer, I want a CLI so I can haunt-check a repo from
the terminal or CI.

#### Acceptance Criteria

1. THE Repo Exorcist SHALL provide a CLI (`repo-exorcist <repo-url-or-path>`)
   that prints a text report (score, counts by type, top 20 ghosts).
2. THE Repo Exorcist SHALL support `--json` for machine-readable output and
   `--patch <file>` to write the exorcism patch.
3. THE Repo Exorcist SHALL exit non-zero WHEN the hauntedness score is above a
   `--fail-over <n>` threshold (default: no fail).

### Requirement 10: Offline-first operation

**User Story:** As a developer, I want the analysis to work without paid APIs,
so I can run it anywhere.

#### Acceptance Criteria

1. THE Repo Exorcist SHALL perform all detection locally with no network calls
   except cloning the repo, the optional GitHub PR, and the optional LLM epitaph.
2. WHEN no OpenRouter key is configured, THE Repo Exorcist SHALL use template
   epitaphs and SHALL NOT fail.
3. THE Repo Exorcist SHALL NOT require a GitHub token for analysis or patch
   download (token only for opening a PR).
