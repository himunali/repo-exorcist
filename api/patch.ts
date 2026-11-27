/**
 * api/patch.ts — Vercel serverless function: POST /api/patch
 *
 *   { repoPath: string } → 200 { diff: string } | 400 { error } | 500 { error }
 *
 * Mirrors the /api/patch route in apps/web/server.ts.
 */

import { analyze, buildPatch } from '@repo-exorcist/engine';
import { readJsonBody, resolveRepoPath, sendJson } from './_lib.js';
import type { HandlerReq, HandlerRes } from './_lib.js';

export default async function handler(req: HandlerReq, res: HandlerRes): Promise<void> {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end();
    return;
  }
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method Not Allowed' });
    return;
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON body' });
    return;
  }

  const validated = resolveRepoPath(body['repoPath']);
  if ('error' in validated) {
    sendJson(res, validated.status, { error: validated.error });
    return;
  }

  try {
    const report = await analyze({ repoRoot: validated.abs });
    const patch = buildPatch(report, validated.abs);
    sendJson(res, 200, { diff: patch.diff });
  } catch (err) {
    const msg = (err as Error).message ?? String(err);
    console.error('[/api/patch] Patch build failed:', msg);
    sendJson(res, 500, { error: `Patch build failed: ${msg}` });
  }
}
