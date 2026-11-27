/**
 * patch.test.ts — integration tests for buildPatch().
 *
 * Strategy:
 *   1. Run the full analysis pipeline on the haunted fixture.
 *   2. Build the patch from the report.
 *   3. Apply the patch to a temp copy of the fixture by deleting the listed
 *      files and writing the fileEdits.  buildPatch now deduplicates
 *      fileDeletions internally (old-todos.ts and ghost-file.ts were previously
 *      listed twice — once from the ghost-file detector, once from the dead-code
 *      pass that empties the same files).
 *   4. Re-run analysis on the patched copy and assert that:
 *        - No dead-code ghosts remain whose files came from ghost-file.ts or
 *          old-todos.ts (the two files that were fully deleted).
 *        - No ghost-file ghosts remain at all.
 *        - Zombie-dep ghosts are untouched (patch never touches package.json).
 *   5. Assert that the diff string passes `git apply --check` on a fresh git
 *      repo seeded with the haunted fixture.
 */

import * as path from 'node:path';
import * as fs from 'node:fs';
import * as os from 'node:os';
import { execSync } from 'node:child_process';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { analyze, buildPatch } from '../src/analyze.js';
import type { PatchResult } from '../src/patch.js';
import type { Report } from '../src/types.js';
import { HAUNTED_ROOT } from './fixtures.js';

// ---------------------------------------------------------------------------
// Shared state across tests
// ---------------------------------------------------------------------------

let report: Report;
let patch: PatchResult;
let tmpDir: string;
let patchedReport: Report;

beforeAll(async () => {
  // 1. Analyse the original haunted fixture.
  report = await analyze({ repoRoot: HAUNTED_ROOT });

  // 2. Build the patch.
  patch = buildPatch(report, HAUNTED_ROOT);

  // 3. Copy the fixture to a temp directory (excluding .git so analysis is
  //    clean and predictable), then apply the patch there.
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-exorcist-patch-test-'));
  fs.cpSync(HAUNTED_ROOT, tmpDir, {
    recursive: true,
    filter: (src) => !src.includes(`${path.sep}.git`),
  });

  // Apply file deletions.  buildPatch deduplicates fileDeletions internally, so
  // each path appears exactly once.  We use existsSync as a belt-and-braces guard
  // in case a future change re-introduces duplicates.
  for (const relPath of patch.fileDeletions) {
    const abs = path.join(tmpDir, relPath);
    if (fs.existsSync(abs)) fs.unlinkSync(abs);
  }

  // Apply file edits.
  for (const [relPath, newContent] of patch.fileEdits) {
    fs.writeFileSync(path.join(tmpDir, relPath), newContent, 'utf8');
  }

  // 4. Re-analyse the patched copy.
  patchedReport = await analyze({ repoRoot: tmpDir });
});

afterAll(() => {
  if (tmpDir && fs.existsSync(tmpDir)) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// PatchResult shape
// ---------------------------------------------------------------------------

describe('buildPatch — PatchResult structure', () => {
  it('produces a non-empty diff string', () => {
    expect(patch.diff.trim().length).toBeGreaterThan(0);
  });

  it('diff contains git-style deletion headers for ghost-file.ts and old-todos.ts', () => {
    expect(patch.diff).toContain('--- a/src/ghost-file.ts');
    expect(patch.diff).toContain('+++ /dev/null');
    expect(patch.diff).toContain('--- a/src/old-todos.ts');
  });

  it('diff contains an edit header for utils.ts (dead multiply removed)', () => {
    expect(patch.diff).toContain('--- a/src/utils.ts');
    expect(patch.diff).toContain('+++ b/src/utils.ts');
  });

  it('fileDeletions contains src/ghost-file.ts and src/old-todos.ts exactly once each', () => {
    // buildPatch deduplicates: ghost-file and dead-code both flag the same files,
    // but each should appear exactly once in the final fileDeletions array.
    expect(patch.fileDeletions).toContain('src/ghost-file.ts');
    expect(patch.fileDeletions).toContain('src/old-todos.ts');
    expect(patch.fileDeletions.filter(f => f === 'src/ghost-file.ts')).toHaveLength(1);
    expect(patch.fileDeletions.filter(f => f === 'src/old-todos.ts')).toHaveLength(1);
  });

  it('fileEdits includes src/utils.ts (multiply removed, add kept)', () => {
    expect(patch.fileEdits.has('src/utils.ts')).toBe(true);
    const content = patch.fileEdits.get('src/utils.ts')!;
    expect(content).toContain('function add');
    expect(content).not.toContain('function multiply');
  });

  it('fileEdits does not include the fully-deleted files', () => {
    expect(patch.fileEdits.has('src/ghost-file.ts')).toBe(false);
    expect(patch.fileEdits.has('src/old-todos.ts')).toBe(false);
  });

  it('never touches package.json (zombie deps are not patched)', () => {
    expect(patch.fileDeletions).not.toContain('package.json');
    expect(patch.fileEdits.has('package.json')).toBe(false);
  });

  it('edited files end with a newline (git-apply requirement)', () => {
    for (const [relPath, content] of patch.fileEdits) {
      expect(content.endsWith('\n'), `${relPath} must end with \\n`).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// git apply --check
// ---------------------------------------------------------------------------

describe('buildPatch — git apply --check', () => {
  let gitDir: string;
  let patchFile: string;

  beforeAll(() => {
    // Set up a fresh git repo seeded with the haunted fixture (no nested .git).
    gitDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-exorcist-git-apply-'));
    fs.cpSync(HAUNTED_ROOT, gitDir, {
      recursive: true,
      filter: (src) => !src.includes(`${path.sep}.git`),
    });

    execSync('git init -q', { cwd: gitDir });
    execSync('git config user.email "ghost@test.test"', { cwd: gitDir });
    execSync('git config user.name "Ghost"', { cwd: gitDir });
    execSync('git add .', { cwd: gitDir });
    execSync('git commit -q -m "initial"', { cwd: gitDir });

    patchFile = path.join(os.tmpdir(), `exorcist-${Date.now()}.patch`);
    fs.writeFileSync(patchFile, patch.diff, 'utf8');
  });

  afterAll(() => {
    if (gitDir && fs.existsSync(gitDir)) fs.rmSync(gitDir, { recursive: true, force: true });
    if (patchFile && fs.existsSync(patchFile)) fs.unlinkSync(patchFile);
  });

  it('git apply --check exits 0 (patch is git-compatible)', () => {
    let error: Error | null = null;
    try {
      execSync(`git apply --check ${JSON.stringify(patchFile)}`, { cwd: gitDir, stdio: 'pipe' });
    } catch (e) {
      error = e as Error;
    }
    expect(error, 'git apply --check failed: ' + (error?.message ?? '')).toBeNull();
  });

  it('git apply succeeds and removes the two ghost files', () => {
    execSync(`git apply ${JSON.stringify(patchFile)}`, { cwd: gitDir, stdio: 'pipe' });
    expect(fs.existsSync(path.join(gitDir, 'src/ghost-file.ts'))).toBe(false);
    expect(fs.existsSync(path.join(gitDir, 'src/old-todos.ts'))).toBe(false);
    expect(fs.existsSync(path.join(gitDir, 'src/utils.ts'))).toBe(true);
    expect(fs.existsSync(path.join(gitDir, 'src/index.ts'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Patched copy — file system state
// ---------------------------------------------------------------------------

describe('after applying the patch', () => {
  it('src/ghost-file.ts is gone from the temp copy', () => {
    expect(fs.existsSync(path.join(tmpDir, 'src/ghost-file.ts'))).toBe(false);
  });

  it('src/old-todos.ts is gone from the temp copy', () => {
    expect(fs.existsSync(path.join(tmpDir, 'src/old-todos.ts'))).toBe(false);
  });

  it('src/index.ts still exists (live entrypoint was never touched)', () => {
    expect(fs.existsSync(path.join(tmpDir, 'src/index.ts'))).toBe(true);
  });

  it('src/utils.ts still exists (has live exports)', () => {
    expect(fs.existsSync(path.join(tmpDir, 'src/utils.ts'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Re-analysis — ghost-file ghosts are gone
// ---------------------------------------------------------------------------

describe('re-analysis after patch — ghost-file ghosts', () => {
  it('no ghost-file ghosts remain', () => {
    const ghostFiles = patchedReport.ghosts.filter(g => g.type === 'ghost-file');
    expect(ghostFiles).toHaveLength(0);
  });

  it('ghost-file count in report.counts is 0', () => {
    expect(patchedReport.counts['ghost-file']).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Re-analysis — dead-code ghosts from deleted files are gone
// ---------------------------------------------------------------------------

describe('re-analysis after patch — dead-code ghosts', () => {
  it('no dead-code ghost references src/ghost-file.ts', () => {
    const fromGhostFile = patchedReport.ghosts.filter(
      g => g.type === 'dead-code' && g.file.includes('ghost-file'),
    );
    expect(fromGhostFile).toHaveLength(0);
  });

  it('no dead-code ghost references src/old-todos.ts', () => {
    const fromOldTodos = patchedReport.ghosts.filter(
      g => g.type === 'dead-code' && g.file.includes('old-todos'),
    );
    expect(fromOldTodos).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Re-analysis — zombie-dep ghosts are untouched
// ---------------------------------------------------------------------------

describe('re-analysis after patch — zombie-dep ghosts remain', () => {
  it('zombie-dep count is unchanged (patch never touches package.json)', () => {
    const before = report.ghosts.filter(g => g.type === 'zombie-dep').length;
    const after  = patchedReport.ghosts.filter(g => g.type === 'zombie-dep').length;
    expect(after).toBe(before);
    expect(after).toBeGreaterThan(0);
  });

  it('lodash is still a zombie dep after the patch', () => {
    const lodash = patchedReport.ghosts.find(
      g => g.type === 'zombie-dep' && g.symbol === 'lodash',
    );
    expect(lodash).toBeDefined();
  });

  it('express is still a zombie dep after the patch', () => {
    const express = patchedReport.ghosts.find(
      g => g.type === 'zombie-dep' && g.symbol === 'express',
    );
    expect(express).toBeDefined();
  });
});
