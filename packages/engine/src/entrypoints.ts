/**
 * entrypoints.ts — Shared logic for identifying entrypoint files.
 *
 * Entrypoint files are excluded from dead-code and ghost-file detection
 * because their exports and existence are intentional by definition:
 *
 *   - index.* barrel files
 *   - package.json main/bin/exports resolved paths
 *   - test files  (*.test.*, *.spec.*, __tests__/)
 *   - config files (*.config.*, well-known config names)
 *   - CLI bin files (resolved from package.json bin)
 *   - framework route files (Vercel `api/`, Next.js `pages/api/` and
 *     App Router `route.*` / `page.*`) — their exports are invoked by
 *     the framework runtime, never imported by repo code. Without this,
 *     the dead-code detector flags the handler AND (via the transitive
 *     closure) everything the handler alone references. Real case
 *     (KAN-1): Vercel handlers in `api/` were not entrypoints, so their
 *     `export default handler` was flagged dead, the api/ files became
 *     "effectively dead", and the closure then killed `HandlerReq` /
 *     `HandlerRes` / `sendJson` / `readJsonBody` / `resolveRepoPath` in
 *     `api/_lib.ts` — all live code.
 */

import * as path from 'node:path';
import * as fs from 'node:fs';

// ---------------------------------------------------------------------------
// Name-based patterns
// ---------------------------------------------------------------------------

/** Basename patterns that mark a file as a test. */
const TEST_PATTERNS = [/\.test\.[cm]?[jt]sx?$/, /\.spec\.[cm]?[jt]sx?$/, /__tests__/];

/** Basename or path segment patterns that mark a file as a config. */
const CONFIG_PATTERNS = [
  /\.config\.[cm]?[jt]sx?$/,
  /^jest\.config/,
  /^vite\.config/,
  /^vitest\.config/,
  /^webpack\.config/,
  /^rollup\.config/,
  /^babel\.config/,
  /^prettier\.config/,
  /^eslint\.config/,
  /^postcss\.config/,
  /^tailwind\.config/,
  /^next\.config/,
  /^nuxt\.config/,
  /^svelte\.config/,
  /^astro\.config/,
  /^remix\.config/,
];

/** Exact basenames (without extension) that are always entrypoints. */
const ENTRYPOINT_BASENAMES = new Set([
  'index',
  'main',
  'app',
  'server',
  'client',
  'setup',
  'setupTests',
  'setupFilesAfterFramework',
]);

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Build the set of absolute paths that are entrypoints for a repo.
 *
 * @param repoRoot         Absolute path to the repo root.
 * @param packageJsonFiles Absolute paths of all package.json files found by
 *                         the collector.
 * @param sourceFiles      All source files found by the collector.
 */
export function buildEntrypointSet(
  repoRoot: string,
  packageJsonFiles: string[],
  sourceFiles: string[],
): Set<string> {
  const entrypoints = new Set<string>();

  // 1. Name-based patterns applied to all source files.
  for (const f of sourceFiles) {
    if (isEntrypointByName(f)) entrypoints.add(f);
  }

  // 1b. Framework route files (Vercel / Next.js) — needs the repo-relative
  // path, so it lives here rather than in isEntrypointByName.
  for (const f of sourceFiles) {
    const rel = path.relative(repoRoot, f).split(path.sep).join('/');
    if (isFrameworkRoute(rel)) entrypoints.add(f);
  }

  // 2. package.json main / bin / exports fields.
  for (const pkgPath of packageJsonFiles) {
    const pkgDir = path.dirname(pkgPath);
    let pkg: Record<string, unknown>;
    try {
      pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as Record<string, unknown>;
    } catch {
      continue;
    }
    for (const resolved of resolvePackageEntrypoints(pkg, pkgDir, sourceFiles)) {
      entrypoints.add(resolved);
    }
  }

  return entrypoints;
}

/**
 * Returns true when a file path is an entrypoint purely by naming convention.
 */
export function isEntrypointByName(filePath: string): boolean {
  const base = path.basename(filePath);
  const name = base.replace(/\.[cm]?[jt]sx?$/, '');

  if (ENTRYPOINT_BASENAMES.has(name)) return true;
  if (TEST_PATTERNS.some(re => re.test(filePath))) return true;
  if (CONFIG_PATTERNS.some(re => re.test(base))) return true;

  // Files inside __tests__ or __mocks__ directories.
  if (filePath.includes(path.sep + '__tests__' + path.sep)) return true;
  if (filePath.includes(path.sep + '__mocks__' + path.sep)) return true;

  return false;
}

/**
 * Returns true when a repo-relative posix path (`api/handler.ts`,
 * `pages/api/users.ts`, `app/blog/route.ts`, ...) is a framework route
 * file — a file whose exports are invoked by the framework runtime
 * (Vercel / Next.js), never imported by repo code.
 *
 * Covered conventions:
 *   - Vercel serverless functions: `api/<name>` at the project root, and
 *     `apps/<name>/api/<name>` in monorepos.
 *   - Next.js Pages Router API routes: `pages/api/<name>` and
 *     `src/pages/api/<name>`.
 *   - Next.js App Router: `app/…/route.*` and `app/…/page.*`
 *     (including under `src/app/`).
 *
 * Files whose basename — or any parent directory — starts with `_` are
 * helpers, NOT routes — Vercel never treats `_lib.ts` as an endpoint,
 * and Next.js ignores underscore-prefixed segments. Those helpers stay
 * analysable, so a genuinely dead export in `api/_lib.ts` is still caught.
 */
export function isFrameworkRoute(relPosix: string): boolean {
  const segs = relPosix.split('/');
  const base = segs[segs.length - 1] ?? '';
  // Any `_`-prefixed segment (file or directory) is a helper, not a route:
  // Vercel never treats `_lib.ts` as an endpoint, and Next.js treats
  // underscore-prefixed folders as private.
  if (segs.some(s => s.startsWith('_'))) return false;
  const stem = base.replace(/\.[cm]?[jt]sx?$/, '');

  // Vercel: api/<name> at the project root, or apps/<name>/api/<name>.
  if (segs[0] === 'api') return true;
  if (segs[0] === 'apps' && segs[2] === 'api') return true;

  // Next.js Pages Router: pages/api/<name> or src/pages/api/<name>.
  const apiIdx = segs.indexOf('api');
  if (apiIdx !== -1 && segs[apiIdx - 1] === 'pages') return true;

  // Next.js App Router: app/**/route.* and app/**/page.*.
  if ((stem === 'route' || stem === 'page') && segs.includes('app')) return true;

  return false;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Resolve the main, bin, and exports fields of a package.json to absolute
 * source file paths.  Tries both the given path and common TS source
 * equivalents (e.g. dist/index.js → src/index.ts).
 */
function resolvePackageEntrypoints(
  pkg: Record<string, unknown>,
  pkgDir: string,
  sourceFiles: string[],
): string[] {
  const candidates: string[] = [];

  function addField(value: unknown): void {
    if (typeof value === 'string') candidates.push(value);
    else if (Array.isArray(value)) value.forEach(addField);
    else if (value && typeof value === 'object') {
      Object.values(value as Record<string, unknown>).forEach(addField);
    }
  }

  addField(pkg['main']);
  addField(pkg['bin']);
  addField(pkg['module']);
  addField(pkg['exports']);

  const resolved: string[] = [];
  for (const rel of candidates) {
    if (typeof rel !== 'string') continue;
    const abs = path.resolve(pkgDir, rel);
    // Direct match.
    if (sourceFiles.includes(abs)) {
      resolved.push(abs);
      continue;
    }
    // Try swapping dist/ → src/ and .js → .ts variants.
    for (const alt of srcAlternatives(abs)) {
      if (sourceFiles.includes(alt)) {
        resolved.push(alt);
        break;
      }
    }
  }
  return resolved;
}

/** Generate plausible TypeScript source paths from a compiled JS path. */
function srcAlternatives(absPath: string): string[] {
  const alts: string[] = [];
  // Swap extension.
  const swapped = absPath
    .replace(/\.js$/, '.ts')
    .replace(/\.mjs$/, '.mts')
    .replace(/\.cjs$/, '.cts');
  alts.push(swapped);
  // dist → src.
  alts.push(swapped.replace(path.sep + 'dist' + path.sep, path.sep + 'src' + path.sep));
  alts.push(swapped.replace(path.sep + 'lib' + path.sep, path.sep + 'src' + path.sep));
  return alts;
}
