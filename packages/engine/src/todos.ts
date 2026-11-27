/**
 * todos.ts — Detect haunted TODO/FIXME/HACK/XXX comments.
 *
 * A comment is "haunted" when its git blame age is older than 180 days.
 * When git history is unavailable, the comment is reported with
 * ageDays = undefined and the epitaph notes "age unknown".
 *
 * Uses the TypeScript compiler API to scan comment ranges — no regex over
 * source code for comment detection.  Git blame is shelled out per file
 * (batch: one blame call per file, not per line).
 */

import * as path from 'node:path';
import { execSync } from 'node:child_process';
import * as ts from 'typescript';
import type { Ghost } from './types.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const HAUNTED_THRESHOLD_DAYS = 180;

/** Patterns that mark a comment as a TODO candidate. */
const TODO_RE = /\b(TODO|FIXME|HACK|XXX)\b/i;

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface TodoInput {
  program: ts.Program;
  repoRoot: string;
  sourceFiles: string[];
}

/**
 * Scan source files for TODO/FIXME/HACK/XXX comments and report those
 * older than 180 days (or all of them if git history is unavailable).
 */
export function detectHauntedTodos(input: TodoInput): Ghost[] {
  const { program, repoRoot, sourceFiles } = input;
  const ghosts: Ghost[] = [];
  let idx = 0;

  for (const filePath of sourceFiles) {
    const sf = program.getSourceFile(filePath);
    if (!sf) continue;

    const src = sf.text;
    const todoComments = extractTodoComments(sf, src);
    if (todoComments.length === 0) continue;

    // Try to get blame data for this file once per file (all lines).
    const blameData = loadBlame(filePath, repoRoot);

    for (const comment of todoComments) {
      const ageDays = blameData ? getAgeFromBlame(blameData, comment.line) : undefined;
      const isHaunted = ageDays === undefined || ageDays > HAUNTED_THRESHOLD_DAYS;
      if (!isHaunted) continue;

      const relFile = path.relative(repoRoot, filePath);
      const ageDesc =
        ageDays !== undefined ? `${ageDays} days old` : 'age unknown';
      const severity = ageDays !== undefined && ageDays > 365 ? 'medium' : 'low';

      ghosts.push({
        id: `haunted-todo-${idx++}`,
        type: 'haunted-todo',
        severity,
        file: relFile,
        line: comment.line,
        symbol: comment.text.slice(0, 120),
        ageDays,
        epitaph: `${comment.keyword} on line ${comment.line} of \`${relFile}\` has been haunting the codebase for ${ageDesc}.`,
        safeToRemove: false,
      });
    }
  }

  return ghosts;
}

// ---------------------------------------------------------------------------
// Comment extraction
// ---------------------------------------------------------------------------

interface TodoComment {
  line: number;    // 1-based
  keyword: string; // TODO / FIXME / HACK / XXX
  text: string;    // full comment text (stripped of // or /* */)
}

/**
 * Walk the AST of `sf` collecting all comment ranges that contain a
 * TODO/FIXME/HACK/XXX keyword.
 */
function extractTodoComments(sf: ts.SourceFile, src: string): TodoComment[] {
  const seen = new Set<number>();
  const results: TodoComment[] = [];

  function processRanges(ranges: ts.CommentRange[] | undefined): void {
    if (!ranges) return;
    for (const r of ranges) {
      if (seen.has(r.pos)) continue;
      seen.add(r.pos);

      const raw = src.slice(r.pos, r.end);
      const match = TODO_RE.exec(raw);
      if (!match) continue;

      const { line } = sf.getLineAndCharacterOfPosition(r.pos);
      // Strip comment delimiters for the symbol text.
      const text = raw
        .replace(/^\/\/\s*/, '')
        .replace(/^\/\*+\s*/, '')
        .replace(/\s*\*+\/$/, '')
        .trim();

      results.push({ line: line + 1, keyword: match[1]!, text });
    }
  }

  function walk(node: ts.Node): void {
    processRanges(ts.getLeadingCommentRanges(src, node.getFullStart()));
    processRanges(ts.getTrailingCommentRanges(src, node.getEnd()));
    ts.forEachChild(node, walk);
  }

  walk(sf);
  return results;
}

// ---------------------------------------------------------------------------
// Git blame
// ---------------------------------------------------------------------------

/** Map from 1-based line number → author-time (Unix seconds). */
type BlameData = Map<number, number>;

/**
 * Run `git blame --porcelain` on `filePath` and return a map of
 * line number → commit timestamp.  Returns null when git is unavailable
 * or the file has no git history.
 */
function loadBlame(filePath: string, repoRoot: string): BlameData | null {
  try {
    const out = execSync(
      `git -C ${JSON.stringify(repoRoot)} blame --porcelain ${JSON.stringify(filePath)}`,
      { encoding: 'utf8', timeout: 10_000, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    return parseBlame(out);
  } catch {
    return null;
  }
}

/**
 * Parse `git blame --porcelain` output into a line → timestamp map.
 *
 * Porcelain format: each group of lines for a commit starts with a header
 * line like `<sha> <orig-line> <result-line> <count>`, followed by
 * key-value lines including `author-time <unix-ts>`, then a final line
 * starting with `\t` containing the source text.
 */
function parseBlame(raw: string): BlameData {
  const data: BlameData = new Map();
  const lines = raw.split('\n');
  let currentLine = 0;
  let currentTime = 0;

  for (const line of lines) {
    // Commit header: 40-char SHA followed by orig-line, result-line, count.
    if (/^[0-9a-f]{40} \d+ (\d+)/.test(line)) {
      const m = line.match(/^[0-9a-f]{40} \d+ (\d+)/);
      if (m) currentLine = parseInt(m[1]!, 10);
    } else if (line.startsWith('author-time ')) {
      currentTime = parseInt(line.slice('author-time '.length), 10);
    } else if (line.startsWith('\t')) {
      // Source line — commit group ends here.
      data.set(currentLine, currentTime);
    }
  }

  return data;
}

/**
 * Compute age in days for a given 1-based line number using blame data.
 * Returns undefined when no timestamp is available for that line.
 */
function getAgeFromBlame(blame: BlameData, line: number): number | undefined {
  const ts = blame.get(line);
  if (ts === undefined) return undefined;
  const ageMs = Date.now() - ts * 1000;
  return Math.floor(ageMs / (1000 * 60 * 60 * 24));
}
