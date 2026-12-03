/**
 * handler.ts — Vercel serverless function. Its default export is invoked
 * by the framework runtime, never imported by repo code — so it is an
 * entrypoint, and everything it alone references stays alive.
 */
import { sendJson } from './_lib.js';
import type { HandlerReq } from './_lib.js';

export default async function handler(req: HandlerReq): Promise<void> {
  sendJson(200, { body: req.body });
}
