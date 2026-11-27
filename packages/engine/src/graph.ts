/**
 * graph.ts — Build a TypeScript compiler Program and derive an import graph.
 *
 * Nodes  : absolute file paths of JS/TS sources.
 * Edges  : resolved imports (relative, tsconfig paths aliases, package
 *          imports).  Only edges that resolve to a file inside the repo are
 *          recorded as graph edges.
 *
 * Unresolved specifiers are recorded in `ImportGraph.unresolved` but are
 * never treated as ghosts.
 *
 * Uses only the public TypeScript compiler API — no regex over source code,
 * no internal TS APIs.
 *
 * Import forms handled by the AST walk:
 *   import x from './a'                   (ImportDeclaration)
 *   import { y } from './b'               (ImportDeclaration)
 *   import type { T } from './c'          (ImportDeclaration, isTypeOnly)
 *   export { z } from './d'               (ExportDeclaration with moduleSpecifier)
 *   export * from './e'                   (ExportDeclaration with moduleSpecifier)
 *   import f = require('./f')             (ImportEqualsDeclaration)
 *   const g = require('./g')              (CallExpression, callee = Identifier "require")
 *   const h = import('./h')               (CallExpression, callee = ImportKeyword)
 */

import * as path from 'node:path';
import * as fs from 'node:fs';
import * as ts from 'typescript';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** An edge in the import graph: one file importing another. */
export interface ImportEdge {
  /** Absolute path of the importing file. */
  from: string;
  /** Absolute path of the imported file. */
  to: string;
  /** The raw specifier string as it appears in source, e.g. `"./utils"`. */
  specifier: string;
}

/** A specifier that the TypeScript resolver could not resolve to a file. */
export interface UnresolvedImport {
  /** Absolute path of the file containing the import. */
  from: string;
  /** The raw specifier string, e.g. `"some-missing-package"`. */
  specifier: string;
}

/**
 * The full import graph for a repo.
 *
 * - `program`    – the `ts.Program` built over `sourceFiles`; reusable by
 *                  detectors for type information.
 * - `edges`      – every resolved import edge whose target is inside the repo.
 * - `unresolved` – specifiers that failed to resolve (external packages that
 *                  aren't installed, typos, etc.).
 * - `inDegree`   – map from absolute file path → number of files that import
 *                  it; used by the ghost-file detector.
 * - `outEdges`   – map from absolute file path → edges it imports; used by
 *                  the dead-code and ghost-file detectors.
 */
export interface ImportGraph {
  program: ts.Program;
  edges: ImportEdge[];
  unresolved: UnresolvedImport[];
  /** file → count of files that import it */
  inDegree: Map<string, number>;
  /** file → edges it declares */
  outEdges: Map<string, ImportEdge[]>;
}

// ---------------------------------------------------------------------------
// Program builder
// ---------------------------------------------------------------------------

/**
 * Load compiler options from the repo's tsconfig.json (if any).  Falls back
 * to a permissive default that accepts JS and TS without strict settings so
 * that analysed repos don't need a tsconfig.
 */
function loadCompilerOptions(repoRoot: string): ts.CompilerOptions {
  const tsconfigPath = ts.findConfigFile(repoRoot, ts.sys.fileExists, 'tsconfig.json');

  if (tsconfigPath) {
    const readResult = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
    if (!readResult.error) {
      const parsed = ts.parseJsonConfigFileContent(
        readResult.config,
        ts.sys,
        path.dirname(tsconfigPath),
      );
      if (!parsed.errors.length) {
        return parsed.options;
      }
    }
  }

  // Permissive fallback: analyse JS + TS without requiring .js extensions on
  // imports.  CommonJS resolution is the most compatible default for repos
  // that don't have a tsconfig.
  return {
    allowJs: true,
    allowSyntheticDefaultImports: true,
    esModuleInterop: true,
    module: ts.ModuleKind.CommonJS,
    moduleResolution: ts.ModuleResolutionKind.Node10,
    resolveJsonModule: true,
    skipLibCheck: true,
    strict: false,
    target: ts.ScriptTarget.ES2022,
  };
}

/**
 * Create a `ts.Program` over `sourceFiles`.
 *
 * When the repo has a tsconfig, we use its options (which carry baseUrl and
 * paths for alias resolution) while forcing the root file list to the full
 * set the collector found, so that files excluded by tsconfig are still
 * reachable as ghost candidates.
 */
export function buildProgram(
  repoRoot: string,
  sourceFiles: string[],
): ts.Program {
  const options = loadCompilerOptions(repoRoot);
  const host = ts.createCompilerHost(options);
  return ts.createProgram({ rootNames: sourceFiles, options, host });
}

// ---------------------------------------------------------------------------
// Graph builder
// ---------------------------------------------------------------------------

/**
 * Build the import graph from an already-constructed `ts.Program`.
 *
 * Walks the AST of every in-repo source file to collect import specifiers,
 * then resolves each specifier with `ts.resolveModuleName` using the same
 * options the Program was built with.  This ensures tsconfig path aliases
 * are honoured.
 *
 * @param program      A `ts.Program` whose root files cover the repo.
 * @param repoRoot     Absolute path to the repo root.
 * @param sourceFiles  The file list that was passed to `buildProgram`.
 */
export function buildImportGraph(
  program: ts.Program,
  repoRoot: string,
  sourceFiles: string[],
): ImportGraph {
  const edges: ImportEdge[] = [];
  const unresolved: UnresolvedImport[] = [];
  const inDegree = new Map<string, number>();
  const outEdges = new Map<string, ImportEdge[]>();

  // Seed every known source file so the ghost-file detector sees files with
  // in-degree 0 even if nothing imported them.
  for (const f of sourceFiles) {
    if (!inDegree.has(f)) inDegree.set(f, 0);
    if (!outEdges.has(f)) outEdges.set(f, []);
  }

  const options = program.getCompilerOptions();

  for (const sf of program.getSourceFiles()) {
    const fromFile = sf.fileName;

    // Only process files inside the repo; skip lib.d.ts and type stubs.
    if (!isInsideRepo(fromFile, repoRoot)) continue;

    const fileEdges: ImportEdge[] = outEdges.get(fromFile) ?? [];
    if (!outEdges.has(fromFile)) outEdges.set(fromFile, fileEdges);

    // Collect all specifiers from this file via AST walk (deduped).
    const specifiers = extractSpecifiers(sf);

    // Resolve each specifier and record the edge or the unresolved entry.
    for (const specifier of specifiers) {
      const result = ts.resolveModuleName(specifier, fromFile, options, ts.sys);
      const rm = result.resolvedModule;

      if (rm?.resolvedFileName) {
        const toFile = rm.resolvedFileName;
        if (isInsideRepo(toFile, repoRoot)) {
          const edge: ImportEdge = { from: fromFile, to: toFile, specifier };
          fileEdges.push(edge);
          edges.push(edge);
          inDegree.set(toFile, (inDegree.get(toFile) ?? 0) + 1);
        }
        // Resolved to an external package — not unresolved, just out-of-repo.
      } else {
        unresolved.push({ from: fromFile, specifier });
      }
    }
  }

  return { program, edges, unresolved, inDegree, outEdges };
}

// ---------------------------------------------------------------------------
// Specifier extraction
// ---------------------------------------------------------------------------

/**
 * Walk the AST of `sf` and return a deduplicated set of every module
 * specifier string referenced by the file.
 *
 * Covers all import forms:
 *   - `import x from './a'`
 *   - `import { y } from './b'`
 *   - `import type { T } from './c'`
 *   - `export { z } from './d'`
 *   - `export * from './e'`
 *   - `import f = require('./f')`
 *   - `const g = require('./g')`
 *   - `const h = import('./h')`
 */
function extractSpecifiers(sf: ts.SourceFile): Set<string> {
  const specifiers = new Set<string>();

  function visit(node: ts.Node): void {
    // import x from './a'  /  import { y } from './b'  /  import type ...
    if (ts.isImportDeclaration(node)) {
      if (ts.isStringLiteral(node.moduleSpecifier)) {
        specifiers.add(node.moduleSpecifier.text);
      }
      // No need to descend further — moduleSpecifier is a direct child.
      return;
    }

    // export { z } from './d'  /  export * from './e'
    if (ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        specifiers.add(node.moduleSpecifier.text);
      }
      return;
    }

    // import f = require('./f')
    if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      ts.isStringLiteral(node.moduleReference.expression)
    ) {
      specifiers.add(node.moduleReference.expression.text);
      return;
    }

    if (ts.isCallExpression(node)) {
      // const h = import('./h')  — callee kind is ImportKeyword (102)
      if (
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length === 1
      ) {
        const arg = node.arguments[0];
        if (arg !== undefined && ts.isStringLiteral(arg)) {
          specifiers.add(arg.text);
        }
        // descend into arguments in case of nested expressions
        ts.forEachChild(node, visit);
        return;
      }

      // const g = require('./g')
      if (
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'require' &&
        node.arguments.length === 1
      ) {
        const arg = node.arguments[0];
        if (arg !== undefined && ts.isStringLiteral(arg)) {
          specifiers.add(arg.text);
        }
        ts.forEachChild(node, visit);
        return;
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sf);
  return specifiers;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Returns true when `filePath` lives inside `repoRoot`.
 * Uses a normalised prefix check to avoid false matches on sibling paths
 * (e.g. `/repo-extra` vs `/repo`).
 */
function isInsideRepo(filePath: string, repoRoot: string): boolean {
  const normalFile = path.normalize(filePath);
  const normalRoot = path.normalize(repoRoot);
  return (
    normalFile === normalRoot ||
    normalFile.startsWith(normalRoot + path.sep)
  );
}

// ---------------------------------------------------------------------------
// Convenience entry point
// ---------------------------------------------------------------------------

/**
 * Build a `ts.Program` and the import graph for `repoRoot` in one step.
 *
 * ```ts
 * const { program, edges, unresolved, inDegree, outEdges } =
 *   buildGraph(repoRoot, sourceFiles);
 * ```
 */
export function buildGraph(
  repoRoot: string,
  sourceFiles: string[],
): ImportGraph {
  const program = buildProgram(repoRoot, sourceFiles);
  return buildImportGraph(program, repoRoot, sourceFiles);
}

// Re-export the ts module so callers can use the same instance without
// adding typescript as their own dependency.
export { ts };

// ---------------------------------------------------------------------------
// LOC counter
// ---------------------------------------------------------------------------

/**
 * Count total lines across the given source files.
 * Used by the scorer to normalise the hauntedness score.
 */
export function countLoc(sourceFiles: string[]): number {
  let total = 0;
  for (const f of sourceFiles) {
    try {
      const content = fs.readFileSync(f, 'utf8');
      total += content.split('\n').length;
    } catch {
      // Skip unreadable files.
    }
  }
  return total;
}
