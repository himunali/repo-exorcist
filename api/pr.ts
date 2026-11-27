/**
 * api/pr.ts — Vercel serverless function: POST /api/pr
 *
 *   { repoPath: string; ownerRepo: string; token: string }
 *     → 200 PrOutcome | 400 { error } | 500 { error }
 *
 * Mirrors the /api/pr route in apps/web/server.ts. The token is used in
 * memory for the duration of the request and never written to disk,
 * logged, or included in any response.
 */

import { analyze, buildPatch, openPr } from '@repo-exorcist/engine';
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

  const ownerRepo = body['ownerRepo'];
  const token = body['token'];
  if (typeof ownerRepo !== 'string' || !ownerRepo.trim()) {
    sendJson(res, 400, { error: 'Missing required field: ownerRepo (owner/repo format)' });
    return;
  }
  if (typeof token !== 'string' || !token.trim()) {
    sendJson(res, 400, { error: 'Missing required field: token' });
    return;
  }

  try {
    const report = await analyze({ repoRoot: validated.abs });
    const patch = buildPatch(report, validated.abs);
    const outcome = await openPr({
      repo: ownerRepo.trim(),
      patch,
      token: token.trim(),
    });
    sendJson(res, 200, outcome);
  } catch (err) {
    const msg = (err as Error).message ?? String(err);
    console.error('[/api/pr] PR open failed:', msg);
    sendJson(res, 500, { error: `PR open failed: ${msg}` });
  }
}
