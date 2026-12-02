/**
 * report-snapshot.test.ts — pins the full haunted-fixture Report.
 *
 * The Report carries three machine/time-varying values, all normalized
 * before snapshotting so the snapshot is stable across checkouts and days:
 *   - `repo`        (absolute checkout path)
 *   - `analyzedAt`  (run timestamp)
 *   - `ageDays` + the "N days" inside epitaph text (git-blame age grows daily)
 *
 * The score itself is stable: haunted-todo severity flips to medium only
 * once ageDays > 365, and the fixture TODOs are years old.
 */

import { describe, it, expect, beforeAll } from 'vitest';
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

describe('haunted fixture — full report snapshot', () => {
  beforeAll(() => {
    ensureHauntedGit();
    // Epitaphs must come from the deterministic templates, never the LLM.
    delete process.env['OPENROUTER_API_KEY'];
  });

  it('matches the pinned report', async () => {
    const report = await analyze({ repoRoot: HAUNTED_ROOT });

    // Stable scalars, asserted directly (not just via the snapshot).
    expect(report.score).toBe(36);
    expect(report.filesAnalyzed).toBe(4);
    expect(report.loc).toBe(48);
    expect(report.ghosts).toHaveLength(12);
    expect(report.counts).toEqual({
      'dead-code': 4,
      'zombie-dep': 3,
      'haunted-todo': 3,
      'ghost-file': 2,
    });

    expect(normalize(report)).toMatchSnapshot();
  });
});
