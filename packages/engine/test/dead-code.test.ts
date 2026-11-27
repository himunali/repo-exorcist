/**
 * dead-code.test.ts — unit tests for the dead-code detector.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { collectFiles } from '../src/collect.js';
import { buildGraph } from '../src/graph.js';
import { detectDeadCode } from '../src/dead-code.js';
import { HAUNTED_ROOT, CLEAN_ROOT } from './fixtures.js';

// ---------------------------------------------------------------------------
// Haunted fixture
// ---------------------------------------------------------------------------

describe('dead-code detector — haunted fixture', () => {
  let deadGhosts: Awaited<ReturnType<typeof detectDeadCode>>;

  beforeAll(() => {
    const { sourceFiles, packageJsonFiles } = collectFiles(HAUNTED_ROOT);
    const graph = buildGraph(HAUNTED_ROOT, sourceFiles);
    deadGhosts = detectDeadCode({
      program: graph.program,
      graph,
      repoRoot: HAUNTED_ROOT,
      packageJsonFiles,
      sourceFiles,
    });
  });

  it('detects at least one dead export', () => {
    expect(deadGhosts.length).toBeGreaterThan(0);
  });

  it('reports multiply() in utils.ts as dead', () => {
    const ghost = deadGhosts.find(
      g => g.symbol === 'multiply' && g.file.includes('utils'),
    );
    expect(ghost).toBeDefined();
    expect(ghost?.type).toBe('dead-code');
    expect(ghost?.severity).toBe('high');
    expect(ghost?.safeToRemove).toBe(true);
  });

  it('does NOT report add() as dead (it is used by index.ts)', () => {
    const ghost = deadGhosts.find(g => g.symbol === 'add');
    expect(ghost).toBeUndefined();
  });

  it('does NOT report exports from index.ts (entrypoint)', () => {
    const fromIndex = deadGhosts.filter(g => g.file.endsWith('index.ts'));
    expect(fromIndex).toHaveLength(0);
  });

  it('ghost ids are unique', () => {
    const ids = deadGhosts.map(g => g.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

// ---------------------------------------------------------------------------
// Clean fixture
// ---------------------------------------------------------------------------

describe('dead-code detector — clean fixture', () => {
  it('finds zero dead exports', () => {
    const { sourceFiles, packageJsonFiles } = collectFiles(CLEAN_ROOT);
    const graph = buildGraph(CLEAN_ROOT, sourceFiles);
    const ghosts = detectDeadCode({
      program: graph.program,
      graph,
      repoRoot: CLEAN_ROOT,
      packageJsonFiles,
      sourceFiles,
    });
    expect(ghosts).toHaveLength(0);
  });
});
