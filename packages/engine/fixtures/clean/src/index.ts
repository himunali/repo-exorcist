/**
 * index.ts — clean fixture entry point.
 * Every export is used, every dep is imported, no TODOs.
 */
import { greet } from './greet.js';
import { formatName } from './format.js';

export function run(name: string): void {
  console.log(greet(formatName(name)));
}
