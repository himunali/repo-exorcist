/**
 * fixtures.ts — shared fixture setup for engine tests.
 *
 * Runs the haunted fixture's git setup script once before tests
 * and exports absolute paths to both fixture roots.
 */

import * as path from 'node:path';
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const FIXTURES_DIR = path.resolve(import.meta.dirname, '..', 'fixtures');

export const HAUNTED_ROOT = path.join(FIXTURES_DIR, 'haunted');
export const CLEAN_ROOT   = path.join(FIXTURES_DIR, 'clean');
export const FRAMEWORK_ROUTES_ROOT = path.join(FIXTURES_DIR, 'framework-routes');

/**
 * Ensure the haunted fixture has a git history.
 * Safe to call multiple times — the script exits early if .git exists.
 */
export function ensureHauntedGit(): void {
  const script = path.join(HAUNTED_ROOT, 'setup-git.sh');
  if (!existsSync(script)) return;
  try {
    execSync(`bash ${JSON.stringify(script)}`, {
      encoding: 'utf8',
      timeout: 15_000,
      stdio: 'pipe',
    });
  } catch (err) {
    // Non-fatal: TODO age tests will degrade to "age unknown" behaviour.
    console.warn('[fixtures] git setup failed:', (err as Error).message);
  }
}
