/**
 * collect.ts — Walk a repo directory and return the source files the engine
 * should analyze.
 *
 * Keeps: .ts .tsx .js .jsx .mjs .cjs sources and package.json files.
 * Skips: node_modules, .git, dist, build, coverage, and any hidden directory
 *        (name starts with ".").
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

/** Extensions treated as analyzable source files. */
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);

/** Directory names that are always skipped, regardless of depth. */
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage']);

/** Result of a collection pass. */
export interface CollectResult {
  /** Absolute paths of all JS/TS source files found. */
  sourceFiles: string[];
  /** Absolute paths of all package.json files found. */
  packageJsonFiles: string[];
}

/**
 * Walk `repoRoot` recursively and collect analyzable files.
 *
 * @param repoRoot  Absolute path to the repository root.
 * @returns         All source files and package.json files, deduplicated and
 *                  sorted for deterministic output.
 */
export function collectFiles(repoRoot: string): CollectResult {
  const sourceFiles: string[] = [];
  const packageJsonFiles: string[] = [];

  function walk(dir: string): void {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      // Unreadable directory — skip silently.
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);

      if (entry.isSymbolicLink()) {
        // Never follow symlinks — avoids infinite loops and out-of-tree reads.
        continue;
      }

      if (entry.isDirectory()) {
        if (shouldSkipDir(entry.name)) continue;
        walk(fullPath);
        continue;
      }

      if (!entry.isFile()) continue;

      if (entry.name === 'package.json') {
        packageJsonFiles.push(fullPath);
        continue;
      }

      const ext = path.extname(entry.name);
      if (SOURCE_EXTENSIONS.has(ext)) {
        sourceFiles.push(fullPath);
      }
    }
  }

  walk(repoRoot);

  sourceFiles.sort();
  packageJsonFiles.sort();

  return { sourceFiles, packageJsonFiles };
}

/**
 * Returns true when a directory should be skipped entirely.
 * Skips the fixed list (node_modules, .git, dist, build, coverage) and any
 * hidden directory whose name begins with ".".
 */
function shouldSkipDir(name: string): boolean {
  return SKIP_DIRS.has(name) || name.startsWith('.');
}
