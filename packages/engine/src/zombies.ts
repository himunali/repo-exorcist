/**
 * zombies.ts — Detect zombie dependencies: packages listed in
 * package.json that are never imported by any source file.
 *
 * Algorithm
 * ---------
 * For each package.json found by the collector:
 *   1. Read dependencies + devDependencies.
 *   2. Collect the set of package names actually used in the import graph
 *      (from resolved edges whose target is outside the repo, plus from
 *      unresolved specifiers — the latter covers packages that aren't
 *      installed in the analysis environment).
 *   3. A dependency is a zombie when no source file contains a specifier
 *      whose "package name" matches it.
 *
 * Package name matching handles:
 *   - Scoped packages:        @org/pkg  (specifier may be @org/pkg/subpath)
 *   - Subpath imports:        lodash/fp  → package name "lodash"
 *   - Node built-ins:         node:fs, node:path  → ignored (not in deps)
 */

import * as path from 'node:path';
import * as fs from 'node:fs';
import type { Ghost } from './types.js';
import type { ImportGraph } from './graph.js';

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface ZombieInput {
  graph: ImportGraph;
  repoRoot: string;
  packageJsonFiles: string[];
}

/**
 * Detect zombie dependencies across all package.json files.
 * Returns one Ghost per zombie dependency.
 */
export function detectZombieDeps(input: ZombieInput): Ghost[] {
  const { graph, repoRoot, packageJsonFiles } = input;

  // Collect all specifiers used anywhere in the import graph.
  // Both resolved (edge.specifier) and unresolved specifier strings are
  // package import candidates.
  const usedSpecifiers = new Set<string>();
  for (const edge of graph.edges) usedSpecifiers.add(edge.specifier);
  for (const u of graph.unresolved) usedSpecifiers.add(u.specifier);

  // Derive the set of package names actually imported.
  const importedPackages = new Set<string>();
  for (const spec of usedSpecifiers) {
    const pkg = packageNameFromSpecifier(spec);
    if (pkg) importedPackages.add(pkg);
  }

  const ghosts: Ghost[] = [];
  let idx = 0;

  for (const pkgPath of packageJsonFiles) {
    let pkg: Record<string, unknown>;
    try {
      pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as Record<string, unknown>;
    } catch {
      continue;
    }

    const pkgDir = path.dirname(pkgPath);
    const relPkgDir = path.relative(repoRoot, pkgDir) || '.';

    const allDeps: Record<string, string> = {
      ...(pkg['dependencies'] as Record<string, string> | undefined ?? {}),
      ...(pkg['devDependencies'] as Record<string, string> | undefined ?? {}),
    };

    for (const depName of Object.keys(allDeps)) {
      if (importedPackages.has(depName)) continue;

      ghosts.push({
        id: `zombie-dep-${idx++}`,
        type: 'zombie-dep',
        severity: 'medium',
        file: path.join(relPkgDir, 'package.json'),
        symbol: depName,
        epitaph:
          `\`${depName}\` is listed in ${relPkgDir}/package.json but never imported by any source file.`,
        safeToRemove: false,
      });
    }
  }

  return ghosts;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Extract the npm package name from an import specifier.
 *
 * Examples:
 *   "lodash"          → "lodash"
 *   "lodash/fp"       → "lodash"
 *   "@org/pkg"        → "@org/pkg"
 *   "@org/pkg/subpath"→ "@org/pkg"
 *   "./relative"      → null  (relative — not a package)
 *   "node:fs"         → null  (Node built-in)
 */
function packageNameFromSpecifier(specifier: string): string | null {
  // Relative imports.
  if (specifier.startsWith('.')) return null;
  // Node built-ins.
  if (specifier.startsWith('node:') || specifier.startsWith('bun:')) return null;

  // Scoped packages: @org/name[/subpath]
  if (specifier.startsWith('@')) {
    const parts = specifier.split('/');
    if (parts.length >= 2) return `${parts[0]}/${parts[1]}`;
    return null; // malformed scoped specifier
  }

  // Regular package: name[/subpath]
  const slash = specifier.indexOf('/');
  return slash === -1 ? specifier : specifier.slice(0, slash);
}
