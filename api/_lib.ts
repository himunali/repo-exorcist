/**
 * api/_lib.ts — shared helpers for the Vercel serverless API functions.
 *
 * Files starting with `_` in `api/` are NOT treated as endpoints by Vercel.
 *
 * The handlers here mirror `apps/web/server.ts` (same request shapes,
 * same validation, same engine calls) — server.ts is the single-port
 * local/production server, these are the same API split into serverless
 * functions for Vercel, where no long-lived Node process exists.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';

export type HandlerReq = IncomingMessage & { body?: unknown };
export type HandlerRes = ServerResponse;

// ---------------------------------------------------------------------------
// Response helper (plain node:http — works on Vercel and in local tests)
// ---------------------------------------------------------------------------

export function sendJson(res: HandlerRes, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
    'Access-Control-Allow-Origin': '*',
  });
  res.end(payload);
}

// ---------------------------------------------------------------------------
// Request body — Vercel pre-parses JSON into req.body; fall back to the stream
// ---------------------------------------------------------------------------

export async function readJsonBody(req: HandlerReq): Promise<Record<string, unknown>> {
  const raw = req.body;
  if (raw !== undefined && raw !== null) {
    if (typeof raw === 'string') return JSON.parse(raw) as Record<string, unknown>;
    if (typeof raw === 'object') return raw as Record<string, unknown>;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

// ---------------------------------------------------------------------------
// Repo path resolution
// ---------------------------------------------------------------------------
//
// The dashboard sends relative paths (prefilled: the demo fixture). On
// Vercel, included fixture files land at their project-relative paths
// under the function working directory, so a cwd-relative resolve works.
// The second candidate (relative to this file's parent = project root)
// covers runtimes where cwd differs from the deployment root.

const API_DIR = path.dirname(fileURLToPath(import.meta.url));

export function resolveRepoPath(
  repoPath: unknown,
): { abs: string } | { error: string; status: number } {
  if (typeof repoPath !== 'string' || !repoPath.trim()) {
    return { error: 'Missing required field: repoPath', status: 400 };
  }
  const trimmed = repoPath.trim();
  const candidates = path.isAbsolute(trimmed)
    ? [trimmed]
    : [path.resolve(trimmed), path.resolve(API_DIR, '..', trimmed)];
  for (const abs of candidates) {
    if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) {
      return { abs };
    }
  }
  return { error: `Repo path does not exist: ${path.resolve(trimmed)}`, status: 400 };
}
