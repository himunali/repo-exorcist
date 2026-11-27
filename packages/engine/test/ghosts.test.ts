/**
 * ghosts.test.ts — unit tests for the ghost file detector.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { collectFiles } from '../src/collect.js';
import { buildGraph } from '../src/graph.js';
import { detectGhostFiles } from '../src/ghosts.js';
import { HAUNTED_ROOT, CLEAN_ROOT } from './fixtures.js';

// ---------------------------------------------------------------------------
// Haunted fixture
// ---------------------------------------------------------------------------

describe('ghost-file detector — haunted fixture', () => {
  let ghostFileGhosts: ReturnType<typeof detectGhostFiles>;

  beforeAll(() => {
    const { sourceFiles, packageJsonFiles } = collectFiles(HAUNTED_ROOT);
    const graph = buildGraph(HAUNTED_ROOT, sourceFiles);
    ghostFileGhosts = detectGhostFiles({
      graph,
      repoRoot: HAUNTED_ROOT,
      packageJsonFiles,
      sourceFiles,
    });
  });

  it('detects at least one ghost file', () => {
    expect(ghostFileGhosts.length).toBeGreaterThan(0);
  });

  it('reports ghost-file.ts as a ghost', () => {
    const ghost = ghostFileGhosts.find(g => g.file.includes('ghost-file'));
    expect(ghost).toBeDefined();
    expect(ghost?.type).toBe('ghost-file');
    expect(ghost?.severity).toBe('high');
    expect(ghost?.safeToRemove).toBe(true);
  });

  it('does NOT report index.ts as a ghost (entrypoint)', () => {
    const ghost = ghostFileGhosts.find(g => g.file.endsWith('index.ts'));
    expect(ghost).toBeUndefined();
  });

  it('ghost ids are unique', () => {
    const ids = ghostFileGhosts.map(g => g.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

// ---------------------------------------------------------------------------
// Clean fixture
// ---------------------------------------------------------------------------

describe('ghost-file detector — clean fixture', () => {
  it('finds zero ghost files', () => {
    const { sourceFiles, packageJsonFiles } = collectFiles(CLEAN_ROOT);
    const graph = buildGraph(CLEAN_ROOT, sourceFiles);
    const ghosts = detectGhostFiles({
      graph,
      repoRoot: CLEAN_ROOT,
      packageJsonFiles,
      sourceFiles,
    });
    expect(ghosts).toHaveLength(0);
  });
});
