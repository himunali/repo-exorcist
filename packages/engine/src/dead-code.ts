/**
 * dead-code.ts — Detect exported and top-level local symbols that are never
 * referenced anywhere in the repo.
 *
 * Algorithm
 * ---------
 * 1. Walk every in-repo source file with the TypeScript type checker.
 *    For each identifier node that is NOT a declaration site, resolve it to
 *    its aliased symbol and record (symbol → set of referencing files).
 *
 * 2. For each in-repo source file (excluding entrypoints):
 *    a. Collect exported symbols via checker.getExportsOfModule.
 *    b. Collect top-level non-exported functions/classes/variables.
 *    c. Mark a symbol as directly dead when the only file in its reference
 *       set is its own declaration file (i.e. zero external references).
 *
 * 3. Transitive pass: a symbol is transitively dead when every file that
 *    references it is itself a "dead file" — a file whose own exports are all
 *    dead and that only imports from other dead files.
 *    Repeat until stable (fixpoint).
 *
 * Entrypoint files (index.*, test files, config files, package.json
 * main/bin) are excluded entirely — their exports are intentionally public.
 */

import * as path from 'node:path';
import * as ts from 'typescript';
import type { Ghost } from './types.js';
import type { ImportGraph } from './graph.js';
import { buildEntrypointSet } from './entrypoints.js';

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface DeadCodeInput {
  program: ts.Program;
  graph: ImportGraph;
  repoRoot: string;
  packageJsonFiles: string[];
  sourceFiles: string[];
}

/**
 * Detect dead exported and top-level local symbols.
 * Returns one Ghost per dead symbol.
 */
export function detectDeadCode(input: DeadCodeInput): Ghost[] {
  const { program, graph, repoRoot, packageJsonFiles, sourceFiles } = input;
  const checker = program.getTypeChecker();

  const entrypoints = buildEntrypointSet(repoRoot, packageJsonFiles, sourceFiles);

  // -------------------------------------------------------------------------
  // Step 1: Build a map of  Symbol → Set<files that reference it externally>
  // "Externally" means: the referencing file is different from the file that
  // declares the symbol.
  // -------------------------------------------------------------------------
  const externalRefs = buildExternalRefMap(program, checker, repoRoot);

  // -------------------------------------------------------------------------
  // Step 2: Identify directly dead symbols
  // -------------------------------------------------------------------------
  // dead: symbol name → { file, line }
  const deadSymbols = new Map<ts.Symbol, { file: string; line: number; name: string }>();

  for (const sf of program.getSourceFiles()) {
    const filePath = sf.fileName;
    if (!isInsideRepo(filePath, repoRoot)) continue;
    if (entrypoints.has(filePath)) continue;

    const modSym = checker.getSymbolAtLocation(sf);

    // Exported symbols.
    if (modSym) {
      for (const exp of checker.getExportsOfModule(modSym)) {
        if (isDirectlyDead(exp, filePath, externalRefs)) {
          const { line, name } = getDeclInfo(exp, sf, checker);
          deadSymbols.set(exp, { file: filePath, line, name });
        }
      }
    }

    // Top-level non-exported functions and classes.
    for (const stmt of sf.statements) {
      if (
        (ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt)) &&
        stmt.name &&
        !hasExportModifier(stmt)
      ) {
        const sym = checker.getSymbolAtLocation(stmt.name);
        if (sym && isDirectlyDead(sym, filePath, externalRefs)) {
          const { line } = sf.getLineAndCharacterOfPosition(stmt.getStart());
          deadSymbols.set(sym, { file: filePath, line: line + 1, name: stmt.name.text });
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // Step 3: Transitive dead-code closure
  // A symbol is transitively dead when EVERY file that references it is a
  // "dead file" (a file whose own exports are all dead AND the file is not an
  // entrypoint).  Repeat until stable.
  // -------------------------------------------------------------------------
  transitiveClose(deadSymbols, program, checker, repoRoot, entrypoints, externalRefs);

  // -------------------------------------------------------------------------
  // Step 4: Build Ghost[] from the dead symbol map
  // -------------------------------------------------------------------------
  const ghosts: Ghost[] = [];
  let idx = 0;
  for (const [, info] of deadSymbols) {
    const relFile = path.relative(repoRoot, info.file);
    ghosts.push({
      id: `dead-code-${idx++}`,
      type: 'dead-code',
      severity: 'high',
      file: relFile,
      line: info.line,
      symbol: info.name,
      epitaph: `\`${info.name}\` is exported but never referenced anywhere in the repo.`,
      safeToRemove: true,
    });
  }

  return ghosts;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Walk every in-repo source file and build a map:
 *   aliased symbol → Set<fileName of the referencing node>
 *
 * We only record references that are NOT the symbol's own declaration name,
 * i.e. the symbol actually being *used*, not just declared.
 */
function buildExternalRefMap(
  program: ts.Program,
  checker: ts.TypeChecker,
  repoRoot: string,
): Map<ts.Symbol, Set<string>> {
  const refMap = new Map<ts.Symbol, Set<string>>();

  function addRef(sym: ts.Symbol, fileName: string): void {
    let s = sym;
    try { s = checker.getAliasedSymbol(sym); } catch { /* not an alias */ }
    if (!refMap.has(s)) refMap.set(s, new Set());
    refMap.get(s)!.add(fileName);
  }

  for (const sf of program.getSourceFiles()) {
    if (!isInsideRepo(sf.fileName, repoRoot)) continue;

    function walk(node: ts.Node): void {
      if (ts.isIdentifier(node)) {
        // Skip pure declaration names — we only want usage sites.
        if (isDeclarationName(node)) {
          ts.forEachChild(node, walk);
          return;
        }
        const sym = checker.getSymbolAtLocation(node);
        if (sym) addRef(sym, sf.fileName);
      }
      ts.forEachChild(node, walk);
    }
    walk(sf);
  }

  return refMap;
}

/**
 * Returns true when a symbol has no references outside its own declaration
 * file (i.e. it is directly dead).
 */
function isDirectlyDead(
  sym: ts.Symbol,
  declFile: string,
  refMap: Map<ts.Symbol, Set<string>>,
): boolean {
  let resolved = sym;
  try { resolved = resolved; } catch { /* not an alias */ }
  const refs = refMap.get(resolved) ?? new Set();
  // Remove refs that come from the declaration file itself.
  const external = [...refs].filter(f => f !== declFile);
  return external.length === 0;
}

/**
 * Expand `deadSymbols` transitively: if a symbol's only references come
 * from files that are themselves entirely dead (all their own exports are
 * dead or already in deadSymbols), mark those symbols dead too.
 * Repeats until no new dead symbols are found (fixpoint).
 */
function transitiveClose(
  deadSymbols: Map<ts.Symbol, { file: string; line: number; name: string }>,
  program: ts.Program,
  checker: ts.TypeChecker,
  repoRoot: string,
  entrypoints: Set<string>,
  refMap: Map<ts.Symbol, Set<string>>,
): void {
  // Build a map: file → all exported symbols from that file.
  const fileExports = new Map<string, ts.Symbol[]>();
  for (const sf of program.getSourceFiles()) {
    if (!isInsideRepo(sf.fileName, repoRoot)) continue;
    if (entrypoints.has(sf.fileName)) continue;
    const modSym = checker.getSymbolAtLocation(sf);
    if (modSym) {
      fileExports.set(sf.fileName, checker.getExportsOfModule(modSym));
    }
  }

  let changed = true;
  while (changed) {
    changed = false;

    for (const sf of program.getSourceFiles()) {
      const filePath = sf.fileName;
      if (!isInsideRepo(filePath, repoRoot)) continue;
      if (entrypoints.has(filePath)) continue;

      const modSym = checker.getSymbolAtLocation(sf);
      if (!modSym) continue;

      for (const exp of checker.getExportsOfModule(modSym)) {
        if (deadSymbols.has(exp)) continue;

        // Check: are ALL external references to this symbol from dead files?
        const refs = refMap.get(exp) ?? new Set();
        const external = [...refs].filter(f => f !== filePath);
        if (external.length === 0) continue; // already directly dead, handled above

        const allRefsFromDeadFiles = external.every(refFile =>
          isFileEffectivelyDead(refFile, fileExports, deadSymbols, entrypoints),
        );

        if (allRefsFromDeadFiles) {
          const { line, name } = getDeclInfo(exp, sf, checker);
          deadSymbols.set(exp, { file: filePath, line, name });
          changed = true;
        }
      }
    }
  }
}

/**
 * A file is "effectively dead" for transitive purposes when:
 * - It is not an entrypoint, AND
 * - Every symbol it exports is already in deadSymbols.
 */
function isFileEffectivelyDead(
  filePath: string,
  fileExports: Map<string, ts.Symbol[]>,
  deadSymbols: Map<ts.Symbol, unknown>,
  entrypoints: Set<string>,
): boolean {
  if (entrypoints.has(filePath)) return false;
  const exports = fileExports.get(filePath);
  if (!exports || exports.length === 0) return true; // no exports → effectively a leaf
  return exports.every(sym => deadSymbols.has(sym));
}

/** True when this identifier node is the name in a declaration (not a usage). */
function isDeclarationName(node: ts.Identifier): boolean {
  const p = node.parent;
  if (!p) return false;
  return (
    (ts.isVariableDeclaration(p) && p.name === node) ||
    (ts.isFunctionDeclaration(p) && p.name === node) ||
    (ts.isClassDeclaration(p) && p.name === node) ||
    (ts.isMethodDeclaration(p) && p.name === node) ||
    (ts.isPropertyDeclaration(p) && p.name === node) ||
    (ts.isImportSpecifier(p) && p.name === node) ||
    (ts.isExportSpecifier(p) && p.name === node) ||
    (ts.isImportClause(p) && p.name === node) ||
    (ts.isNamespaceImport(p) && p.name === node) ||
    (ts.isBindingElement(p) && p.name === node) ||
    (ts.isTypeAliasDeclaration(p) && p.name === node) ||
    (ts.isInterfaceDeclaration(p) && p.name === node) ||
    (ts.isEnumDeclaration(p) && p.name === node) ||
    (ts.isEnumMember(p) && p.name === node) ||
    (ts.isPropertySignature(p) && p.name === node) ||
    (ts.isParameter(p) && p.name === node)
  );
}

/** Extract line number and name from a symbol's first declaration. */
function getDeclInfo(
  sym: ts.Symbol,
  sf: ts.SourceFile,
  checker: ts.TypeChecker,
): { line: number; name: string } {
  const decls = sym.getDeclarations() ?? [];
  const decl = decls[0];
  if (!decl) return { line: 1, name: checker.symbolToString(sym) };
  const pos = decl.getStart
    ? decl.getStart()
    : decl.pos;
  const { line } = sf.getLineAndCharacterOfPosition(pos);
  return { line: line + 1, name: sym.getName() };
}

function hasExportModifier(node: ts.FunctionDeclaration | ts.ClassDeclaration): boolean {
  return node.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword) ?? false;
}

function isInsideRepo(filePath: string, repoRoot: string): boolean {
  const nf = path.normalize(filePath);
  const nr = path.normalize(repoRoot);
  return nf === nr || nf.startsWith(nr + path.sep);
}
