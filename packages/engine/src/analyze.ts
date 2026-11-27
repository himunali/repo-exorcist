/**
 * analyze.ts — Orchestrate the full analysis pipeline and return a Report.
 *
 * Pipeline:
 *   collectFiles → buildGraph → all detectors → score + epitaphs → Report
 *
 * This is the single entry point callers (CLI, web API) should use.
 * Also re-exports buildPatch so callers don't need to import patch.ts directly.
 */

import * as path from 'node:path';
import type { Ghost, Report, GhostType } from './types.js';
import { collectFiles } from './collect.js';
import { buildGraph, countLoc } from './graph.js';
import { detectDeadCode } from './dead-code.js';
import { detectZombieDeps } from './zombies.js';
import { detectHauntedTodos } from './todos.js';
import { detectGhostFiles } from './ghosts.js';
import { computeScore, severityFor } from './score.js';
import { templateEpitaph, rewriteAllEpitaphs } from './epitaphs.js';
export { buildPatch } from './patch.js';

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface AnalyzeOptions {
  /** Absolute path to the repo root (local directory). */
  repoRoot: string;
  /**
   * Optional OpenRouter API key.  When supplied, epitaphs are rewritten by a
   * free LLM model; on any failure the template epitaphs are kept silently.
   * Falls back to the OPENROUTER_API_KEY environment variable.
   */
  openRouterKey?: string;
}

/**
 * Run the full Repo Exorcist analysis pipeline on `repoRoot`.
 * Returns a `Report` with every ghost found, correct severities, epitaphs,
 * and a hauntedness score.
 */
export async function analyze(options: AnalyzeOptions): Promise<Report> {
  const { repoRoot } = options;
  const openRouterKey = options.openRouterKey ?? process.env['OPENROUTER_API_KEY'];

  // 1. Collect files.
  const { sourceFiles, packageJsonFiles } = collectFiles(repoRoot);

  // 2. Build the import graph (creates the ts.Program too).
  const graph = buildGraph(repoRoot, sourceFiles);
  const { program } = graph;

  // 3. Run all detectors in parallel.
  const detectorInput = { program, graph, repoRoot, packageJsonFiles, sourceFiles };

  const [deadCode, zombieDeps, hauntedTodos, ghostFiles] = await Promise.all([
    Promise.resolve(detectDeadCode(detectorInput)),
    Promise.resolve(detectZombieDeps(detectorInput)),
    Promise.resolve(detectHauntedTodos(detectorInput)),
    Promise.resolve(detectGhostFiles(detectorInput)),
  ]);

  // 4. Counts by type.
  const counts: Record<GhostType, number> = {
    'dead-code':    deadCode.length,
    'zombie-dep':   zombieDeps.length,
    'haunted-todo': hauntedTodos.length,
    'ghost-file':   ghostFiles.length,
  };

  // 5. LOC and score.
  const loc = countLoc(sourceFiles);
  const score = computeScore(counts, loc);

  // 6. Apply canonical severities and template epitaphs to every ghost.
  const rawGhosts: Ghost[] = [...deadCode, ...zombieDeps, ...hauntedTodos, ...ghostFiles]
    .map(g => ({
      ...g,
      severity: severityFor(g),
      epitaph: templateEpitaph(g),
    }));

  // 7. Optionally rewrite epitaphs with the LLM (silent fallback on failure).
  const ghosts = await rewriteAllEpitaphs(rawGhosts, openRouterKey);

  return {
    repo: path.resolve(repoRoot),
    analyzedAt: new Date().toISOString(),
    score,
    filesAnalyzed: sourceFiles.length,
    loc,
    ghosts,
    counts,
  };
}
