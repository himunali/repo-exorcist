/**
 * score.ts — Hauntedness score (0–100) and per-ghost severity rules.
 *
 * Score formula (design.md):
 *   min(100, round(weightedGhosts / sqrt(loc) * 10))
 *
 * Weights: dead-code 3 · zombie-dep 2 · ghost-file 2 · haunted-todo 1
 *
 * Severity:
 *   dead-code    → high
 *   ghost-file   → high
 *   zombie-dep   → medium
 *   haunted-todo → low  (medium when age > 365 days)
 */

import type { Ghost, GhostType } from './types.js';

// ---------------------------------------------------------------------------
// Weights (design.md)
// ---------------------------------------------------------------------------

const WEIGHTS: Record<GhostType, number> = {
  'dead-code':    3,
  'zombie-dep':   2,
  'ghost-file':   2,
  'haunted-todo': 1,
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Compute the hauntedness score for a report.
 *
 * @param counts  Ghost counts per type.
 * @param loc     Total lines of code in the analysed repo.
 * @returns       Integer in [0, 100].
 */
export function computeScore(
  counts: Record<GhostType, number>,
  loc: number,
): number {
  const weighted =
    counts['dead-code']    * WEIGHTS['dead-code']    +
    counts['zombie-dep']   * WEIGHTS['zombie-dep']   +
    counts['ghost-file']   * WEIGHTS['ghost-file']   +
    counts['haunted-todo'] * WEIGHTS['haunted-todo'];

  if (weighted === 0) return 0;
  if (loc === 0) return 100;           // non-zero ghosts, zero LOC → maximally haunted
  const raw = (weighted / Math.sqrt(loc)) * 10;
  return Math.min(100, Math.round(raw));
}

/**
 * Determine the severity for a ghost.
 *
 * Rules (design.md):
 *   - dead-code    → high
 *   - ghost-file   → high
 *   - zombie-dep   → medium
 *   - haunted-todo → low by default; medium when ageDays > 365
 */
export function severityFor(ghost: Pick<Ghost, 'type' | 'ageDays'>): Ghost['severity'] {
  switch (ghost.type) {
    case 'dead-code':
      return 'high';
    case 'ghost-file':
      return 'high';
    case 'zombie-dep':
      return 'medium';
    case 'haunted-todo':
      return ghost.ageDays !== undefined && ghost.ageDays > 365 ? 'medium' : 'low';
  }
}
