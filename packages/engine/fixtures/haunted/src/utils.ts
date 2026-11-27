/**
 * utils.ts — has one live export (add) and one dead export (multiply).
 */

/** Used by index.ts — NOT a ghost. */
export function add(a: number, b: number): number {
  return a + b;
}

/** Never imported anywhere — dead export. */
export function multiply(a: number, b: number): number {
  // TODO: add overflow protection
  return a * b;
}
