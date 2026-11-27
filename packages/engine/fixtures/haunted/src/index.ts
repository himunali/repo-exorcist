/**
 * index.ts — entry point for the haunted fixture.
 * Imports only `add` from utils, leaving other exports unreferenced.
 */
import { add } from './utils.js';

export function main(): void {
  console.log(add(1, 2));
}
