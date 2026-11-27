/**
 * old-todos.ts — contains TODO/FIXME comments that will be aged via git.
 * The git setup script backdates these commits to 2020-01-01.
 */

// TODO: refactor this entire module — it was a quick hack
export function legacyParser(input: string): string[] {
  // FIXME: this does not handle Unicode properly
  return input.split(',');
}

// HACK: temporary workaround for missing API
export const API_TIMEOUT = 5000;
