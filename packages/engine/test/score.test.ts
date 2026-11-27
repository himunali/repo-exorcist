/**
 * score.test.ts — unit tests for computeScore() and severityFor().
 */

import { describe, it, expect } from 'vitest';
import { computeScore, severityFor } from '../src/score.js';
import type { GhostType } from '../src/types.js';

// ---------------------------------------------------------------------------
// computeScore
// ---------------------------------------------------------------------------

describe('computeScore', () => {
  const zeroCounts: Record<GhostType, number> = {
    'dead-code': 0,
    'zombie-dep': 0,
    'ghost-file': 0,
    'haunted-todo': 0,
  };

  it('returns 0 when there are no ghosts', () => {
    expect(computeScore(zeroCounts, 100)).toBe(0);
  });

  it('returns 0 when there are no ghosts even with zero LOC', () => {
    expect(computeScore(zeroCounts, 0)).toBe(0);
  });

  it('returns 100 when ghosts exist but LOC is 0', () => {
    expect(computeScore({ ...zeroCounts, 'dead-code': 1 }, 0)).toBe(100);
  });

  it('caps at 100 regardless of ghost count', () => {
    expect(computeScore({ ...zeroCounts, 'dead-code': 10_000 }, 1)).toBe(100);
  });

  it('applies weight 3 for dead-code: 1 ghost, 100 LOC → score 3', () => {
    // (3 / sqrt(100)) * 10 = (3/10)*10 = 3
    expect(computeScore({ ...zeroCounts, 'dead-code': 1 }, 100)).toBe(3);
  });

  it('applies weight 2 for zombie-dep: 1 ghost, 100 LOC → score 2', () => {
    expect(computeScore({ ...zeroCounts, 'zombie-dep': 1 }, 100)).toBe(2);
  });

  it('applies weight 2 for ghost-file: 1 ghost, 100 LOC → score 2', () => {
    expect(computeScore({ ...zeroCounts, 'ghost-file': 1 }, 100)).toBe(2);
  });

  it('applies weight 1 for haunted-todo: 1 ghost, 100 LOC → score 1', () => {
    expect(computeScore({ ...zeroCounts, 'haunted-todo': 1 }, 100)).toBe(1);
  });

  it('sums weights correctly: one of each type with 64 LOC → score 10', () => {
    // weighted = 3+2+2+1 = 8; sqrt(64) = 8; (8/8)*10 = 10
    expect(computeScore(
      { 'dead-code': 1, 'zombie-dep': 1, 'ghost-file': 1, 'haunted-todo': 1 },
      64,
    )).toBe(10);
  });

  it('rounds to the nearest integer', () => {
    // 1 todo, 36 LOC: (1/6)*10 ≈ 1.667 → rounds to 2
    const score = computeScore({ ...zeroCounts, 'haunted-todo': 1 }, 36);
    expect(Number.isInteger(score)).toBe(true);
    expect(score).toBe(2);
  });

  it('returns an integer in [0, 100] for typical repo sizes', () => {
    const counts = { 'dead-code': 5, 'zombie-dep': 3, 'ghost-file': 2, 'haunted-todo': 10 };
    const score = computeScore(counts, 5000);
    expect(Number.isInteger(score)).toBe(true);
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(100);
  });
});

// ---------------------------------------------------------------------------
// severityFor
// ---------------------------------------------------------------------------

describe('severityFor', () => {
  it('dead-code is always high', () => {
    expect(severityFor({ type: 'dead-code', ageDays: undefined })).toBe('high');
    expect(severityFor({ type: 'dead-code', ageDays: 1000 })).toBe('high');
  });

  it('ghost-file is always high', () => {
    expect(severityFor({ type: 'ghost-file', ageDays: undefined })).toBe('high');
  });

  it('zombie-dep is always medium', () => {
    expect(severityFor({ type: 'zombie-dep', ageDays: undefined })).toBe('medium');
  });

  it('haunted-todo with no age is low', () => {
    expect(severityFor({ type: 'haunted-todo', ageDays: undefined })).toBe('low');
  });

  it('haunted-todo at exactly 180 days is low', () => {
    expect(severityFor({ type: 'haunted-todo', ageDays: 180 })).toBe('low');
  });

  it('haunted-todo at exactly 365 days is low', () => {
    expect(severityFor({ type: 'haunted-todo', ageDays: 365 })).toBe('low');
  });

  it('haunted-todo at 366 days (> 365) is medium', () => {
    expect(severityFor({ type: 'haunted-todo', ageDays: 366 })).toBe('medium');
  });

  it('haunted-todo at 1000 days is medium', () => {
    expect(severityFor({ type: 'haunted-todo', ageDays: 1000 })).toBe('medium');
  });
});
