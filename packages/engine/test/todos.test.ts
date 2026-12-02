/**
 * todos.test.ts — unit tests for the haunted TODO detector.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { collectFiles } from '../src/collect.js';
import { buildGraph } from '../src/graph.js';
import { detectHauntedTodos } from '../src/todos.js';
import { HAUNTED_ROOT, CLEAN_ROOT, ensureHauntedGit } from './fixtures.js';

// ---------------------------------------------------------------------------
// Haunted fixture — with git history
// ---------------------------------------------------------------------------

describe('haunted-todo detector — haunted fixture', () => {
  let todoGhosts: ReturnType<typeof detectHauntedTodos>;

  beforeAll(() => {
    // Ensure git history is in place for age detection.
    ensureHauntedGit();

    const { sourceFiles } = collectFiles(HAUNTED_ROOT);
    const graph = buildGraph(HAUNTED_ROOT, sourceFiles);
    todoGhosts = detectHauntedTodos({
      program: graph.program,
      repoRoot: HAUNTED_ROOT,
      sourceFiles,
    });
  });

  it('detects at least one haunted TODO', () => {
    expect(todoGhosts.length).toBeGreaterThan(0);
  });

  it('all detected TODOs are in old-todos.ts', () => {
    for (const g of todoGhosts) {
      expect(g.file).toContain('old-todos');
    }
  });

  it('ghost type is haunted-todo', () => {
    for (const g of todoGhosts) {
      expect(g.type).toBe('haunted-todo');
    }
  });

  it('safeToRemove is false for TODOs', () => {
    for (const g of todoGhosts) {
      expect(g.safeToRemove).toBe(false);
    }
  });

  it('TODOs are either age-known and haunted, or age-unknown', () => {
    for (const g of todoGhosts) {
      if (g.ageDays !== undefined) {
        // With git history set up, the age should be > 180 days (year 2020).
        expect(g.ageDays).toBeGreaterThan(180);
      }
      // Otherwise ageDays is undefined — "age unknown" mode; still reported.
    }
  });

  it('ghost ids are unique', () => {
    const ids = todoGhosts.map(g => g.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

// ---------------------------------------------------------------------------
// Clean fixture
// ---------------------------------------------------------------------------

describe('haunted-todo detector — clean fixture', () => {
  it('finds zero haunted TODOs', () => {
    const { sourceFiles } = collectFiles(CLEAN_ROOT);
    const graph = buildGraph(CLEAN_ROOT, sourceFiles);
    const ghosts = detectHauntedTodos({
      program: graph.program,
      repoRoot: CLEAN_ROOT,
      sourceFiles,
    });
    expect(ghosts).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Prose mentions are not tasks (first-token rule)
// ---------------------------------------------------------------------------

describe('haunted-todo detector — prose mentions', () => {
  let tmpRoot: string;

  beforeAll(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'exorcist-todo-'));
    fs.writeFileSync(
      path.join(tmpRoot, 'prose.ts'),
      [
        '// This file contains TODO/FIXME comments that are tracked in Jira.',
        '// Remember the TODO below before release.',
        'export const a = 1;',
        '',
      ].join('\n'),
    );
    fs.writeFileSync(
      path.join(tmpRoot, 'tasks.ts'),
      [
        '// TODO: refactor this module',
        '// FIXME: handle unicode properly',
        '/* HACK: temporary workaround */',
        'export const b = 2;',
        '',
      ].join('\n'),
    );
    fs.writeFileSync(
      path.join(tmpRoot, 'header.ts'),
      [
        '/*',
        ' * header.ts — contains TODO/FIXME comments that will be aged.',
        ' * The git setup script backdates these commits.',
        ' */',
        'export const c = 3;',
        '',
      ].join('\n'),
    );
    fs.writeFileSync(
      path.join(tmpRoot, 'bare.ts'),
      ['// TODO', 'export const d = 4;', ''].join('\n'),
    );
  });

  afterAll(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  function detectInTmp(): ReturnType<typeof detectHauntedTodos> {
    const { sourceFiles } = collectFiles(tmpRoot);
    const graph = buildGraph(tmpRoot, sourceFiles);
    return detectHauntedTodos({
      program: graph.program,
      repoRoot: tmpRoot,
      sourceFiles,
    });
  }

  it('ignores prose that merely mentions TODO/FIXME mid-sentence', () => {
    const ghosts = detectInTmp();
    const files = ghosts.map((g) => g.file);
    expect(files).not.toContain(expect.stringContaining('prose.ts'));
    expect(files).not.toContain(expect.stringContaining('header.ts'));
    expect(files).not.toContain(expect.stringContaining('bare.ts'));
  });

  it('still reports canonical TODO: / FIXME: / HACK: tasks', () => {
    const ghosts = detectInTmp();
    const taskGhosts = ghosts.filter((g) => g.file.includes('tasks.ts'));
    expect(taskGhosts).toHaveLength(3);
    expect(taskGhosts.map((g) => g.symbol)).toEqual([
      'TODO: refactor this module',
      'FIXME: handle unicode properly',
      'HACK: temporary workaround',
    ]);
  });
});
