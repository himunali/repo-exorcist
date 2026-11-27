/**
 * format.ts — used by index.ts. No ghosts here.
 */
export function formatName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}
