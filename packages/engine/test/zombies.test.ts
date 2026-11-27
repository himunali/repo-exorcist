/**
 * zombies.test.ts — unit tests for the zombie dependency detector.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { collectFiles } from '../src/collect.js';
import { buildGraph } from '../src/graph.js';
import { detectZombieDeps } from '../src/zombies.js';
import { HAUNTED_ROOT, CLEAN_ROOT } from './fixtures.js';

// ---------------------------------------------------------------------------
// Haunted fixture
// ---------------------------------------------------------------------------

describe('zombie-dep detector — haunted fixture', () => {
  let zombieGhosts: ReturnType<typeof detectZombieDeps>;

  beforeAll(() => {
    const { sourceFiles, packageJsonFiles } = collectFiles(HAUNTED_ROOT);
    const graph = buildGraph(HAUNTED_ROOT, sourceFiles);
    zombieGhosts = detectZombieDeps({ graph, repoRoot: HAUNTED_ROOT, packageJsonFiles });
  });

  it('detects at least one zombie dependency', () => {
    expect(zombieGhosts.length).toBeGreaterThan(0);
  });

  it('reports lodash as a zombie (never imported)', () => {
    const ghost = zombieGhosts.find(g => g.symbol === 'lodash');
    expect(ghost).toBeDefined();
    expect(ghost?.type).toBe('zombie-dep');
    expect(ghost?.severity).toBe('medium');
    expect(ghost?.safeToRemove).toBe(false);
  });

  it('reports express as a zombie (never imported)', () => {
    const ghost = zombieGhosts.find(g => g.symbol === 'express');
    expect(ghost).toBeDefined();
  });

  it('reports zombie-dev-dep as a zombie (never imported)', () => {
    const ghost = zombieGhosts.find(g => g.symbol === 'zombie-dev-dep');
    expect(ghost).toBeDefined();
  });

  it('ghost ids are unique', () => {
    const ids = zombieGhosts.map(g => g.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

// ---------------------------------------------------------------------------
// Clean fixture
// ---------------------------------------------------------------------------

describe('zombie-dep detector — clean fixture', () => {
  it('reports chalk as zombie (clean fixture only imports local files)', () => {
    // The clean fixture lists chalk as a dep but no source file imports it.
    const { sourceFiles, packageJsonFiles } = collectFiles(CLEAN_ROOT);
    const graph = buildGraph(CLEAN_ROOT, sourceFiles);
    const ghosts = detectZombieDeps({ graph, repoRoot: CLEAN_ROOT, packageJsonFiles });
    const chalkGhost = ghosts.find(g => g.symbol === 'chalk');
    expect(chalkGhost).toBeDefined();
  });
});
