/**
 * blame-metadata.test.ts — the `.exorcist-blame.json` fallback.
 *
 * On hosts without git (e.g. Vercel serverless functions) `git blame`
 * fails, so the TODO detector reads precomputed blame data from
 * `.exorcist-blame.json` in the repo root. This test proves the fallback
 * reproduces the live-git result exactly: analysing a copy of the haunted
 * fixture WITHOUT its .git must yield the same report (modulo repo path
 * and timestamp) as analysing the fixture WITH git — including defined
 * ageDays on the haunted TODOs, not "age unknown".
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { analyze } from '../src/analyze.js';
import type { Report } from '../src/types.js';
import { HAUNTED_ROOT, ensureHauntedGit } from './fixtures.js';

function normalize(report: Report): unknown {
  const clone = JSON.parse(JSON.stringify(report)) as Report;
  clone.repo = '<repo>';
  clone.analyzedAt = '<analyzedAt>';
  for (const ghost of clone.ghosts) {
    if (ghost.ageDays !== undefined) ghost.ageDays = -1;
    ghost.epitaph = ghost.epitaph.replace(/\b\d+ days\b/g, '<N> days');
  }
  return clone;
}

describe('haunted fixture — blame metadata fallback (no git)', () => {
  let noGitRoot = '';

  beforeAll(() => {
    ensureHauntedGit();
    delete process.env['OPENROUTER_API_KEY'];
    // Copy the fixture without its .git — the way it ships to hosts
    // without git (Vercel includeFiles, clean checkouts).
    noGitRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-exorcist-nogit-'));
    fs.cpSync(HAUNTED_ROOT, noGitRoot, {
      recursive: true,
      filter: (src) => !src.endsWith(`${path.sep}.git`) && !src.includes(`${path.sep}.git${path.sep}`),
    });
    expect(fs.existsSync(path.join(noGitRoot, '.git'))).toBe(false);
    expect(fs.existsSync(path.join(noGitRoot, '.exorcist-blame.json'))).toBe(true);
  });

  afterAll(() => {
    if (noGitRoot) fs.rmSync(noGitRoot, { recursive: true, force: true });
  });

  it('reports the same ghosts and score without git', async () => {
    const [withGit, withoutGit] = await Promise.all([
      analyze({ repoRoot: HAUNTED_ROOT }),
      analyze({ repoRoot: noGitRoot }),
    ]);

    // Same headline numbers as the pinned snapshot.
    expect(withoutGit.score).toBe(36);
    expect(withoutGit.filesAnalyzed).toBe(4);
    expect(withoutGit.loc).toBe(48);
    expect(withoutGit.ghosts).toHaveLength(12);
    expect(withoutGit.counts).toEqual({
      'dead-code': 4,
      'zombie-dep': 3,
      'haunted-todo': 3,
      'ghost-file': 2,
    });

    // The TODO ages come from the metadata file, not the "age unknown" path.
    const todos = withoutGit.ghosts.filter((g) => g.type === 'haunted-todo');
    expect(todos).toHaveLength(3);
    for (const todo of todos) {
      expect(todo.ageDays).toBeDefined();
      expect(todo.ageDays).toBeGreaterThan(180);
      expect(todo.epitaph).not.toContain('age unknown');
    }

    // Full report identical to the live-git run (modulo path/timestamp/age).
    expect(normalize(withoutGit)).toEqual(normalize(withGit));
  });
});
