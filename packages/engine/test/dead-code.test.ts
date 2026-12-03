/**
 * dead-code.test.ts — unit tests for the dead-code detector.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { collectFiles } from '../src/collect.js';
import { buildGraph } from '../src/graph.js';
import { detectDeadCode } from '../src/dead-code.js';
import { isFrameworkRoute } from '../src/entrypoints.js';
import { HAUNTED_ROOT, CLEAN_ROOT, FRAMEWORK_ROUTES_ROOT } from './fixtures.js';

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
// Framework routes fixture (KAN-1 regression)
// ---------------------------------------------------------------------------

describe('dead-code detector — framework routes fixture (KAN-1)', () => {
  let ghosts: Awaited<ReturnType<typeof detectDeadCode>>;

  beforeAll(() => {
    const { sourceFiles, packageJsonFiles } = collectFiles(FRAMEWORK_ROUTES_ROOT);
    const graph = buildGraph(FRAMEWORK_ROUTES_ROOT, sourceFiles);
    ghosts = detectDeadCode({
      program: graph.program,
      graph,
      repoRoot: FRAMEWORK_ROUTES_ROOT,
      packageJsonFiles,
      sourceFiles,
    });
  });

  it('does NOT report the Vercel handler default export as dead', () => {
    const ghost = ghosts.find(g => g.symbol === 'default' && g.file.includes('handler'));
    expect(ghost).toBeUndefined();
  });

  it('does NOT report HandlerReq as dead (used only by the route)', () => {
    expect(ghosts.find(g => g.symbol === 'HandlerReq')).toBeUndefined();
  });

  it('does NOT report sendJson as dead (called only by the route)', () => {
    expect(ghosts.find(g => g.symbol === 'sendJson')).toBeUndefined();
  });

  it('still reports the genuinely dead type in the helper', () => {
    const ghost = ghosts.find(g => g.symbol === 'UnusedPayload');
    expect(ghost).toBeDefined();
    expect(ghost?.type).toBe('dead-code');
  });

  it('reports exactly one ghost', () => {
    expect(ghosts).toHaveLength(1);
  });
});

describe('isFrameworkRoute — route conventions', () => {
  it('recognises Vercel api/ routes', () => {
    expect(isFrameworkRoute('api/handler.ts')).toBe(true);
    expect(isFrameworkRoute('api/users/[id].ts')).toBe(true);
    expect(isFrameworkRoute('apps/web/api/handler.ts')).toBe(true);
  });

  it('does NOT treat underscore helpers as routes', () => {
    expect(isFrameworkRoute('api/_lib.ts')).toBe(false);
    expect(isFrameworkRoute('api/_helpers/util.ts')).toBe(false);
  });

  it('recognises Next.js Pages Router API routes', () => {
    expect(isFrameworkRoute('pages/api/users.ts')).toBe(true);
    expect(isFrameworkRoute('src/pages/api/users.ts')).toBe(true);
  });

  it('recognises Next.js App Router route/page files', () => {
    expect(isFrameworkRoute('app/blog/route.ts')).toBe(true);
    expect(isFrameworkRoute('app/blog/page.tsx')).toBe(true);
    expect(isFrameworkRoute('src/app/api/route.ts')).toBe(true);
  });

  it('does NOT treat ordinary files as routes', () => {
    expect(isFrameworkRoute('src/utils.ts')).toBe(false);
    expect(isFrameworkRoute('packages/engine/src/api.ts')).toBe(false);
    expect(isFrameworkRoute('apps/web/src/App.tsx')).toBe(false);
    expect(isFrameworkRoute('src/app/utils.ts')).toBe(false);
  });
});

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
