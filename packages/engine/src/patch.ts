/**
 * patch.ts — Build an exorcism patch for safe ghosts.
 *
 * Safe ghosts:
 *   - dead-code  → remove the declaration node from its file; delete the
 *                  file if it becomes empty after removal.
 *   - ghost-file → delete the entire file.
 *
 * NOT patched (require human judgement):
 *   - zombie-dep   (needs careful package.json + lockfile edits)
 *   - haunted-todo (the developer must decide what to do)
 *
 * Output
 * ------
 * A `PatchResult` containing:
 *   - `diff`        – unified diff string (git-compatible, UTF-8).
 *   - `fileDeletions` – relative paths of files to delete entirely.
 *   - `fileEdits`   – map of relative path → new file content.
 *
 * The diff string alone is sufficient to apply the patch with
 * `git apply` or `patch -p1`.
 */

import * as path from 'node:path';
import * as fs from 'node:fs';
import * as ts from 'typescript';
import type { Ghost, Report } from './types.js';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface PatchResult {
  /** Unified diff string (empty string when there is nothing to patch). */
  diff: string;
  /** Repo-relative paths of files that should be deleted. */
  fileDeletions: string[];
  /** Repo-relative path → new content for files that were edited. */
  fileEdits: Map<string, string>;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Build a patch for the safe ghosts in `report`.
 *
 * @param report   The analysis report (from `analyze()`).
 * @param repoRoot Absolute path to the repo root.
 */
export function buildPatch(report: Report, repoRoot: string): PatchResult {
  const safeGhosts = report.ghosts.filter(g => g.safeToRemove);

  const ghostFiles  = safeGhosts.filter(g => g.type === 'ghost-file');
  const deadCode    = safeGhosts.filter(g => g.type === 'dead-code');

  // deletedRelPaths tracks files already queued for deletion so the dead-code
  // pass skips them and we never emit a duplicate diff entry for the same file.
  const deletedRelPaths = new Set<string>();
  const fileDeletions: string[] = [];
  const fileEdits     = new Map<string, string>();
  const diffParts: string[] = [];

  // -------------------------------------------------------------------------
  // 1. Ghost files — full deletions
  // -------------------------------------------------------------------------
  for (const ghost of ghostFiles) {
    if (deletedRelPaths.has(ghost.file)) continue; // already queued
    const absPath = path.join(repoRoot, ghost.file);
    let content: string;
    try {
      content = fs.readFileSync(absPath, 'utf8');
    } catch {
      continue; // file already gone
    }
    deletedRelPaths.add(ghost.file);
    fileDeletions.push(ghost.file);
    diffParts.push(buildFileDeletionDiff(ghost.file, content));
  }

  // -------------------------------------------------------------------------
  // 2. Dead-code — remove declaration nodes
  // -------------------------------------------------------------------------
  // Group by file so we build one ts.Program and edit each file once.
  const byFile = new Map<string, Ghost[]>();
  for (const ghost of deadCode) {
    const abs = path.join(repoRoot, ghost.file);
    if (!byFile.has(abs)) byFile.set(abs, []);
    byFile.get(abs)!.push(ghost);
  }

  if (byFile.size > 0) {
    const sourceFiles = [...byFile.keys()];
    const options: ts.CompilerOptions = {
      allowJs: true,
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      moduleResolution: ts.ModuleResolutionKind.Node10,
      skipLibCheck: true,
      strict: false,
      target: ts.ScriptTarget.ES2022,
    };
    const host = ts.createCompilerHost(options);
    const program = ts.createProgram({ rootNames: sourceFiles, options, host });

    for (const [absPath, ghosts] of byFile) {
      const relPath = path.relative(repoRoot, absPath);
      // If the ghost-file pass already marked this file for deletion, the
      // dead-code removal would be redundant and would emit a duplicate diff
      // entry.  Skip it entirely.
      if (deletedRelPaths.has(relPath)) continue;
      let original: string;
      try {
        original = fs.readFileSync(absPath, 'utf8');
      } catch {
        continue;
      }

      const sf = program.getSourceFile(absPath);
      if (!sf) continue;

      const checker = program.getTypeChecker();
      const editedRaw = removeDeadSymbols(sf, checker, ghosts, original);

      if (editedRaw === null) continue; // nothing removed

      // Preserve the trailing newline of the original file so the diff remains
      // git-apply-compatible.  removeDeadSymbols can eat the final \n when it
      // absorbs the blank separator line before the removed block.
      const edited = (original.endsWith('\n') && !editedRaw.endsWith('\n'))
        ? editedRaw + '\n'
        : editedRaw;

      if (isEffectivelyEmpty(edited)) {
        // File became empty — treat as deletion.
        // Skip if the ghost-file pass already queued this file.
        if (!deletedRelPaths.has(relPath)) {
          deletedRelPaths.add(relPath);
          fileDeletions.push(relPath);
          diffParts.push(buildFileDeletionDiff(relPath, original));
        }
      } else {
        fileEdits.set(relPath, edited);
        diffParts.push(buildFileEditDiff(relPath, original, edited));
      }
    }
  }

  return {
    diff: diffParts.join(''),
    fileDeletions,
    fileEdits,
  };
}

// ---------------------------------------------------------------------------
// Dead-symbol removal
// ---------------------------------------------------------------------------

/**
 * Remove the declaration nodes for every symbol named in `ghosts` from the
 * source file, returning the modified source text.
 *
 * Returns `null` when no nodes were actually removed (e.g. symbol not found).
 *
 * Removal is done by text range: we collect all ranges to delete, sort them
 * in reverse order (so removing one doesn't shift later offsets), then
 * splice them out of the source string.
 */
function removeDeadSymbols(
  sf: ts.SourceFile,
  checker: ts.TypeChecker,
  ghosts: Ghost[],
  source: string,
): string | null {
  const symbolNames = new Set(ghosts.map(g => g.symbol).filter(Boolean) as string[]);
  if (symbolNames.size === 0) return null;

  // Collect deletion ranges: [start, end) in source.
  const ranges: Array<[number, number]> = [];

  for (const stmt of sf.statements) {
    const name = getStatementName(stmt);
    if (!name || !symbolNames.has(name)) continue;

    // Include any leading blank line before the statement so we don't leave
    // orphan blank lines. Take from the full start (includes trivia/comments)
    // to the statement end, then consume one trailing newline.
    const start = getFullStartWithLeadingBlankLine(source, stmt.getFullStart());
    const end   = consumeTrailingNewline(source, stmt.getEnd());
    ranges.push([start, end]);
  }

  if (ranges.length === 0) return null;

  // Sort descending by start so each splice doesn't shift earlier offsets.
  ranges.sort((a, b) => b[0] - a[0]);

  let result = source;
  for (const [start, end] of ranges) {
    result = result.slice(0, start) + result.slice(end);
  }
  return result;
}

/** Extract the declared name from a top-level statement, if any. */
function getStatementName(stmt: ts.Statement): string | null {
  if (ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt)) {
    return stmt.name?.text ?? null;
  }
  if (ts.isVariableStatement(stmt)) {
    for (const decl of stmt.declarationList.declarations) {
      if (ts.isIdentifier(decl.name)) return decl.name.text;
    }
  }
  if (ts.isExportDeclaration(stmt)) {
    // export { name } — handled via the VariableStatement / FunctionDeclaration
    // that declares it; we don't remove bare re-export lines here.
    return null;
  }
  return null;
}

/**
 * Walk backwards from `fullStart` to include any preceding blank line so the
 * removal doesn't leave double blank lines.
 */
function getFullStartWithLeadingBlankLine(source: string, fullStart: number): number {
  // Find the start of the preceding line.
  let pos = fullStart;
  // Rewind past any trailing whitespace on the previous line.
  while (pos > 0 && (source[pos - 1] === ' ' || source[pos - 1] === '\t')) pos--;
  // If the previous character is a newline, include it (blank line before stmt).
  if (pos > 0 && source[pos - 1] === '\n') {
    pos--;
    if (pos > 0 && source[pos - 1] === '\r') pos--;
  }
  // Only actually extend backward if what we skipped was whitespace/blank.
  const skipped = source.slice(pos, fullStart);
  if (/^[\r\n\s]*$/.test(skipped)) return pos;
  return fullStart;
}

/** Consume one trailing newline after `end` so we don't leave a bare blank line. */
function consumeTrailingNewline(source: string, end: number): number {
  if (source[end] === '\r') end++;
  if (source[end] === '\n') end++;
  return end;
}

/** True when the string contains no meaningful code (only whitespace/blank). */
function isEffectivelyEmpty(content: string): boolean {
  return content.trim().length === 0;
}

// ---------------------------------------------------------------------------
// Unified diff builder
// ---------------------------------------------------------------------------

/**
 * Build a unified diff header + hunks for a file edit (old → new content).
 * Uses git-style `a/` and `b/` prefixes.
 */
function buildFileEditDiff(relPath: string, oldContent: string, newContent: string): string {
  const oldLines = splitLines(oldContent);
  const newLines = splitLines(newContent);
  const hunks = computeHunks(oldLines, newLines);
  if (hunks.length === 0) return '';

  const header =
    `--- a/${relPath}\n` +
    `+++ b/${relPath}\n`;

  return header + hunks.join('');
}

/**
 * Build a unified diff for a file deletion (old content → /dev/null).
 */
function buildFileDeletionDiff(relPath: string, oldContent: string): string {
  const oldLines = splitLines(oldContent);
  if (oldLines.length === 0) return '';

  const header =
    `--- a/${relPath}\n` +
    `+++ /dev/null\n`;

  const hunkHeader = `@@ -1,${oldLines.length} +0,0 @@\n`;
  const body = oldLines.map(l => `-${l}`).join('');
  return header + hunkHeader + body;
}

// ---------------------------------------------------------------------------
// Minimal unified diff computation (Myers-style patience LCS)
// ---------------------------------------------------------------------------

/**
 * Split source into lines, preserving the newline at the end of each line
 * so the diff can round-trip exactly.
 */
function splitLines(content: string): string[] {
  if (content.length === 0) return [];
  const lines = content.split('\n');
  // Re-attach the \n we just split on (except the last segment).
  const result = lines.map((l, i) => i < lines.length - 1 ? l + '\n' : l);
  // If the content ends with \n, split() produces a trailing empty string that
  // represents no actual line (the \n was the file terminator, not a line separator
  // introducing a blank line).  Drop it so we don't emit a spurious "-" or "+" line
  // in the diff — which would cause git-apply to reject the patch.
  if (result[result.length - 1] === '') result.pop();
  return result;
}

interface Hunk {
  oldStart: number; // 1-based
  oldCount: number;
  newStart: number; // 1-based
  newCount: number;
  lines: string[];  // diff lines starting with ' ', '+', or '-'
}

/** Compute unified diff hunks between two line arrays. */
function computeHunks(oldLines: string[], newLines: string[]): string[] {
  const lcs = longestCommonSubsequence(oldLines, newLines);
  const edits = buildEdits(oldLines, newLines, lcs);

  // Group edits into hunks with 3 lines of context.
  const CONTEXT = 3;
  const hunks: Hunk[] = [];
  let i = 0;

  while (i < edits.length) {
    if (edits[i]!.kind === 'eq') { i++; continue; }

    // Find the extent of this change cluster.
    let start = Math.max(0, i - CONTEXT);
    let j = i;
    while (j < edits.length && (edits[j]!.kind !== 'eq' || j - i < CONTEXT * 2)) j++;
    const end = Math.min(edits.length, j + CONTEXT);

    const hunkEdits = edits.slice(start, end);
    const oldStart = hunkEdits.find(e => e.kind !== 'ins')?.oldIdx ?? 1;
    const newStart = hunkEdits.find(e => e.kind !== 'del')?.newIdx ?? 1;
    const oldCount = hunkEdits.filter(e => e.kind !== 'ins').length;
    const newCount = hunkEdits.filter(e => e.kind !== 'del').length;

    const lines: string[] = [];
    for (const edit of hunkEdits) {
      if (edit.kind === 'eq')  lines.push(` ${edit.line}`);
      if (edit.kind === 'del') lines.push(`-${edit.line}`);
      if (edit.kind === 'ins') lines.push(`+${edit.line}`);
    }

    hunks.push({ oldStart, oldCount, newStart, newCount, lines });
    i = end;
  }

  return hunks.map(h =>
    `@@ -${h.oldStart},${h.oldCount} +${h.newStart},${h.newCount} @@\n` +
    h.lines.join(''),
  );
}

interface Edit {
  kind: 'eq' | 'del' | 'ins';
  line: string;
  oldIdx: number; // 1-based line in old file
  newIdx: number; // 1-based line in new file
}

/** Build a flat edit list from two line arrays and their LCS. */
function buildEdits(
  oldLines: string[],
  newLines: string[],
  lcs: string[],
): Edit[] {
  const edits: Edit[] = [];
  let oi = 0; let ni = 0; let li = 0;

  while (oi < oldLines.length || ni < newLines.length) {
    if (li < lcs.length && oi < oldLines.length && oldLines[oi] === lcs[li] &&
        ni < newLines.length && newLines[ni] === lcs[li]) {
      edits.push({ kind: 'eq', line: oldLines[oi]!, oldIdx: oi + 1, newIdx: ni + 1 });
      oi++; ni++; li++;
    } else if (oi < oldLines.length && (li >= lcs.length || oldLines[oi] !== lcs[li])) {
      edits.push({ kind: 'del', line: oldLines[oi]!, oldIdx: oi + 1, newIdx: ni + 1 });
      oi++;
    } else {
      edits.push({ kind: 'ins', line: newLines[ni]!, oldIdx: oi + 1, newIdx: ni + 1 });
      ni++;
    }
  }
  return edits;
}

/**
 * Compute the longest common subsequence of two string arrays.
 * Uses the classic O(mn) DP table — fine for file-sized inputs.
 */
function longestCommonSubsequence(a: string[], b: string[]): string[] {
  const m = a.length; const n = b.length;
  // dp[i][j] = LCS length of a[0..i-1] and b[0..j-1]
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i]![j] = dp[i - 1]![j - 1]! + 1;
      } else {
        dp[i]![j] = Math.max(dp[i - 1]![j]!, dp[i]![j - 1]!);
      }
    }
  }

  // Backtrack to build the LCS.
  const result: string[] = [];
  let i = m; let j = n;
  while (i > 0 && j > 0) {
    if (a[i - 1] === b[j - 1]) {
      result.push(a[i - 1]!);
      i--; j--;
    } else if (dp[i - 1]![j]! > dp[i]![j - 1]!) {
      i--;
    } else {
      j--;
    }
  }
  return result.reverse();
}
