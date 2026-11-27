#!/usr/bin/env node
/**
 * cli.ts — repo-exorcist CLI
 *
 * Usage:
 *   repo-exorcist <repo>  [--json] [--patch <file>] [--fail-over <n>]
 *
 * <repo> must be a local directory path (absolute or relative to cwd).
 *
 * Flags:
 *   --json              Print the full Report as JSON (stdout) instead of
 *                       the human-readable text report.
 *   --patch <file>      Write the exorcism unified diff to <file>.
 *   --fail-over <n>     Exit with code 1 when the hauntedness score > n.
 *                       When omitted, the CLI always exits 0 on success.
 *
 * Exit codes:
 *   0  Success (or score <= fail-over threshold).
 *   1  Score exceeded the --fail-over threshold.
 *   2  Usage error (missing/invalid repo path, bad flag values).
 *   3  Analysis failed (I/O error, unexpected engine failure).
 */

import * as path from 'node:path';
import * as fs from 'node:fs';
import { analyze, buildPatch } from '@repo-exorcist/engine';
import type { Ghost, Report } from '@repo-exorcist/engine';

// ---------------------------------------------------------------------------
// Arg parsing
// ---------------------------------------------------------------------------

interface ParsedArgs {
  repoPath: string;
  json: boolean;
  patchFile: string | null;
  failOver: number | null;
}

function parseArgs(argv: string[]): ParsedArgs | string {
  // argv is process.argv.slice(2)
  const args = argv.slice(); // copy so we can mutate

  let json = false;
  let patchFile: string | null = null;
  let failOver: number | null = null;
  let repoPath: string | null = null;

  while (args.length > 0) {
    const arg = args.shift()!;

    if (arg === '--json') {
      json = true;
      continue;
    }

    if (arg === '--patch') {
      const val = args.shift();
      if (!val || val.startsWith('--')) {
        return '--patch requires a file path argument';
      }
      patchFile = val;
      continue;
    }

    if (arg === '--fail-over') {
      const val = args.shift();
      if (!val || val.startsWith('--')) {
        return '--fail-over requires a numeric argument';
      }
      const n = Number(val);
      if (!Number.isFinite(n) || n < 0) {
        return `--fail-over value must be a non-negative number, got: ${val}`;
      }
      failOver = n;
      continue;
    }

    if (arg.startsWith('--')) {
      return `Unknown flag: ${arg}`;
    }

    // Positional argument — the repo path.
    if (repoPath !== null) {
      return `Unexpected extra argument: ${arg}`;
    }
    repoPath = arg;
  }

  if (!repoPath) {
    return 'Missing required argument: <repo>';
  }

  return { repoPath, json, patchFile, failOver };
}

// ---------------------------------------------------------------------------
// Text report renderer
// ---------------------------------------------------------------------------

const SEVERITY_ICON: Record<string, string> = {
  high:   '🔴',
  medium: '🟡',
  low:    '🟢',
};

const TYPE_LABEL: Record<string, string> = {
  'dead-code':    'Dead Code',
  'zombie-dep':   'Zombie Dep',
  'haunted-todo': 'Haunted TODO',
  'ghost-file':   'Ghost File',
};

function renderText(report: Report): string {
  const lines: string[] = [];

  // Header
  lines.push('');
  lines.push('👻  REPO EXORCIST — HAUNTEDNESS REPORT');
  lines.push('═'.repeat(50));

  // Score
  const bar = scoreBar(report.score);
  lines.push(`  Hauntedness Score : ${report.score} / 100  ${bar}`);
  lines.push(`  Repo              : ${report.repo}`);
  lines.push(`  Analyzed at       : ${report.analyzedAt}`);
  lines.push(`  Files analyzed    : ${report.filesAnalyzed}  (${report.loc} LOC)`);
  lines.push('');

  // Counts per type
  lines.push('  Ghost counts:');
  lines.push(`    Dead code        : ${report.counts['dead-code']}`);
  lines.push(`    Zombie deps      : ${report.counts['zombie-dep']}`);
  lines.push(`    Haunted TODOs    : ${report.counts['haunted-todo']}`);
  lines.push(`    Ghost files      : ${report.counts['ghost-file']}`);
  lines.push('');

  const totalGhosts = report.ghosts.length;

  if (totalGhosts === 0) {
    lines.push('  ✨  This repo is clean. No ghosts detected.');
    lines.push('');
    return lines.join('\n');
  }

  // Top 20 ghosts, sorted by severity (high → medium → low) then type.
  const severityOrder: Record<string, number> = { high: 0, medium: 1, low: 2 };
  const sorted = [...report.ghosts].sort((a, b) => {
    const sd = (severityOrder[a.severity] ?? 2) - (severityOrder[b.severity] ?? 2);
    if (sd !== 0) return sd;
    return a.type.localeCompare(b.type);
  });

  const top = sorted.slice(0, 20);
  const omitted = totalGhosts - top.length;

  lines.push(`  Top ${top.length} ghost${top.length !== 1 ? 's' : ''} (of ${totalGhosts} total):`);
  lines.push('  ' + '─'.repeat(48));

  for (const ghost of top) {
    renderGhost(lines, ghost);
  }

  if (omitted > 0) {
    lines.push('');
    lines.push(`  … and ${omitted} more ghost${omitted !== 1 ? 's' : ''} (use --json for the full list).`);
  }

  lines.push('');
  return lines.join('\n');
}

function renderGhost(lines: string[], ghost: Ghost): void {
  const icon = SEVERITY_ICON[ghost.severity] ?? '⚪';
  const typeLabel = TYPE_LABEL[ghost.type] ?? ghost.type;
  const loc = ghost.line != null ? `:${ghost.line}` : '';
  const symbol = ghost.symbol ? `  [${ghost.symbol}]` : '';
  const age = ghost.ageDays != null ? `  (${ghost.ageDays}d old)` : '';

  lines.push('');
  lines.push(`  ${icon} ${typeLabel.padEnd(14)} ${ghost.file}${loc}${symbol}${age}`);
  lines.push(`     ${ghost.epitaph}`);
}

/** A compact 10-character progress bar representing 0–100. */
function scoreBar(score: number): string {
  const filled = Math.round(score / 10);
  return '[' + '█'.repeat(filled) + '░'.repeat(10 - filled) + ']';
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const rawArgs = process.argv.slice(2);

  // Print help when called with no args.
  if (rawArgs.length === 0) {
    process.stderr.write(
      'Usage: repo-exorcist <repo> [--json] [--patch <file>] [--fail-over <n>]\n' +
      '\n' +
      '  <repo>           Local directory path to analyse.\n' +
      '  --json           Print the full Report as JSON.\n' +
      '  --patch <file>   Write the exorcism unified diff to <file>.\n' +
      '  --fail-over <n>  Exit 1 when hauntedness score > n.\n',
    );
    process.exit(2);
  }

  const parsed = parseArgs(rawArgs);
  if (typeof parsed === 'string') {
    process.stderr.write(`Error: ${parsed}\n`);
    process.stderr.write('Usage: repo-exorcist <repo> [--json] [--patch <file>] [--fail-over <n>]\n');
    process.exit(2);
  }

  const { repoPath, json, patchFile, failOver } = parsed;

  // Resolve and validate the repo path.
  const absRepo = path.resolve(process.cwd(), repoPath);
  if (!fs.existsSync(absRepo)) {
    process.stderr.write(`Error: Repo path does not exist: ${absRepo}\n`);
    process.exit(2);
  }
  const stat = fs.statSync(absRepo);
  if (!stat.isDirectory()) {
    process.stderr.write(`Error: Repo path is not a directory: ${absRepo}\n`);
    process.exit(2);
  }

  // Run analysis.
  let report: Report;
  try {
    report = await analyze({ repoRoot: absRepo });
  } catch (err) {
    process.stderr.write(
      `Error: Analysis failed — ${(err as Error).message ?? String(err)}\n`,
    );
    process.exit(3);
  }

  // --patch: build and write the exorcism diff.
  if (patchFile !== null) {
    try {
      const patch = buildPatch(report, absRepo);
      const absPatch = path.resolve(process.cwd(), patchFile);
      fs.writeFileSync(absPatch, patch.diff, 'utf8');
      if (!json) {
        process.stderr.write(`Patch written to ${absPatch}\n`);
      }
    } catch (err) {
      process.stderr.write(
        `Error: Failed to write patch — ${(err as Error).message ?? String(err)}\n`,
      );
      process.exit(3);
    }
  }

  // Output: JSON or text.
  if (json) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  } else {
    process.stdout.write(renderText(report));
  }

  // --fail-over exit code.
  if (failOver !== null && report.score > failOver) {
    process.exit(1);
  }

  process.exit(0);
}

main().catch((err: unknown) => {
  process.stderr.write(`Fatal: ${(err as Error).message ?? String(err)}\n`);
  process.exit(3);
});
