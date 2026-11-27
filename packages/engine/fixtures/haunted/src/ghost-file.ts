/**
 * ghost-file.ts — nothing imports this file and it is not an entrypoint.
 * It should be detected as a ghost file.
 */

export function neverCalled(): string {
  return 'boo';
}
