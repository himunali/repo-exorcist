/**
 * ghosts.ts — Detect ghost files: source files that nothing imports and
 * that are not registered entrypoints.
 *
 * A file is a ghost when:
 *   - Its import-graph in-degree is 0 (no other file in the repo imports it)
 *   - It is NOT an entrypoint (index.*, test file, config file, package.json
 *     main/bin, CLI bin)
 *
 * Uses the inDegree map built by graph.ts — O(n) with no extra TS API calls.
 */

import * as path from 'node:path';
import type { Ghost } from './types.js';
import type { ImportGraph } from './graph.js';
import { buildEntrypointSet } from './entrypoints.js';

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface GhostFileInput {
  graph: ImportGraph;
  repoRoot: string;
  packageJsonFiles: string[];
  sourceFiles: string[];
}

/**
 * Detect ghost files (in-degree 0, not an entrypoint).
 * Returns one Ghost per ghost file.
 */
export function detectGhostFiles(input: GhostFileInput): Ghost[] {
  const { graph, repoRoot, packageJsonFiles, sourceFiles } = input;

  const entrypoints = buildEntrypointSet(repoRoot, packageJsonFiles, sourceFiles);
  const ghosts: Ghost[] = [];
  let idx = 0;

  for (const [filePath, degree] of graph.inDegree) {
    if (degree > 0) continue;
    if (entrypoints.has(filePath)) continue;
    // Only report files that were in the collector's source list.
    if (!sourceFiles.includes(filePath)) continue;

    const relFile = path.relative(repoRoot, filePath);
    ghosts.push({
      id: `ghost-file-${idx++}`,
      type: 'ghost-file',
      severity: 'high',
      file: relFile,
      symbol: relFile,
      epitaph: `\`${relFile}\` is never imported by any other file and is not a registered entrypoint.`,
      safeToRemove: true,
    });
  }

  return ghosts;
}
