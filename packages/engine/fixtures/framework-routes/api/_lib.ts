/**
 * _lib.ts — helper for the Vercel route. Its basename starts with `_`,
 * so it is NOT an endpoint itself (Vercel convention) — only the
 * handler is a route. Its live exports are used ONLY by api/handler.ts.
 */

/** Shared request type — used only by the route handler. */
export type HandlerReq = { body?: unknown };

/** Response helper — called only by the route handler. */
export function sendJson(status: number, body: unknown): void {
  console.log(status, body);
}

/** Truly dead type — never referenced anywhere. */
export type UnusedPayload = { never: true };
