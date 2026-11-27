/**
 * server.ts — tiny Node API server for the Repo Exorcist web dashboard.
 *
 * Endpoints:
 *   POST /api/analyze  { repoPath: string }
 *     → 200 Report | 400 { error } | 500 { error }
 *
 *   POST /api/patch    { repoPath: string }
 *     → 200 { diff: string } | 400 { error } | 500 { error }
 *
 *   POST /api/pr       { repoPath: string; ownerRepo: string; token: string }
 *     → 200 PrOutcome | 400 { error } | 500 { error }
 *
 * The token is used in memory for the duration of the request and never
 * written to disk, logged, or included in any response.
 *
 * In production the same server also serves the built dashboard from
 * apps/web/dist — GET / and static assets fall through to serveStatic()
 * below; /api/* routes always win. In dev the Vite dev server serves the
 * frontend instead (proxy /api → :3001). On Vercel the same three routes
 * are served by serverless functions in api/ instead (see vercel.json);
 * server.ts stays for local use and for hosts that run a long-lived
 * Node process (Render's free tier is blocked for this account, Nov 2026).
 *
 * Run with:  npx tsx apps/web/server.ts
 */

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze, buildPatch, openPr } from '@repo-exorcist/engine';

const PORT = process.env['PORT'] ?? 3001;

// Built dashboard (vite build output). Resolved from this file's location
// so it works regardless of the process working directory.
const DIST_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'dist');

// ---------------------------------------------------------------------------
// Request body reader
// ---------------------------------------------------------------------------

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// ---------------------------------------------------------------------------
// Response helpers
// ---------------------------------------------------------------------------

function json(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
    'Access-Control-Allow-Origin': '*',
  });
  res.end(payload);
}

function methodNotAllowed(res: ServerResponse): void {
  json(res, 405, { error: 'Method Not Allowed' });
}

function notFound(res: ServerResponse): void {
  json(res, 404, { error: 'Not Found' });
}

// ---------------------------------------------------------------------------
// Path validation — shared by all endpoints
// ---------------------------------------------------------------------------

function validateRepoPath(repoPath: unknown): { abs: string } | { error: string; status: number } {
  if (typeof repoPath !== 'string' || !repoPath.trim()) {
    return { error: 'Missing required field: repoPath', status: 400 };
  }
  const abs = path.resolve(repoPath.trim());
  if (!fs.existsSync(abs)) {
    return { error: `Repo path does not exist: ${abs}`, status: 400 };
  }
  if (!fs.statSync(abs).isDirectory()) {
    return { error: `Repo path is not a directory: ${abs}`, status: 400 };
  }
  return { abs };
}

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------

async function handleAnalyze(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') { methodNotAllowed(res); return; }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(await readBody(req)) as Record<string, unknown>;
  } catch {
    json(res, 400, { error: 'Invalid JSON body' });
    return;
  }

  const validated = validateRepoPath(body['repoPath']);
  if ('error' in validated) {
    json(res, validated.status, { error: validated.error });
    return;
  }

  try {
    const report = await analyze({ repoRoot: validated.abs });
    json(res, 200, report);
  } catch (err) {
    const msg = (err as Error).message ?? String(err);
    console.error('[/api/analyze] Analysis failed:', msg);
    json(res, 500, { error: `Analysis failed: ${msg}` });
  }
}

async function handlePatch(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') { methodNotAllowed(res); return; }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(await readBody(req)) as Record<string, unknown>;
  } catch {
    json(res, 400, { error: 'Invalid JSON body' });
    return;
  }

  const validated = validateRepoPath(body['repoPath']);
  if ('error' in validated) {
    json(res, validated.status, { error: validated.error });
    return;
  }

  try {
    const report = await analyze({ repoRoot: validated.abs });
    const patch  = buildPatch(report, validated.abs);
    json(res, 200, { diff: patch.diff });
  } catch (err) {
    const msg = (err as Error).message ?? String(err);
    console.error('[/api/patch] Patch build failed:', msg);
    json(res, 500, { error: `Patch build failed: ${msg}` });
  }
}

async function handlePr(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') { methodNotAllowed(res); return; }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(await readBody(req)) as Record<string, unknown>;
  } catch {
    json(res, 400, { error: 'Invalid JSON body' });
    return;
  }

  const validated = validateRepoPath(body['repoPath']);
  if ('error' in validated) {
    json(res, validated.status, { error: validated.error });
    return;
  }

  const ownerRepo = body['ownerRepo'];
  const token     = body['token'];

  if (typeof ownerRepo !== 'string' || !ownerRepo.trim()) {
    json(res, 400, { error: 'Missing required field: ownerRepo (owner/repo format)' });
    return;
  }
  if (typeof token !== 'string' || !token.trim()) {
    json(res, 400, { error: 'Missing required field: token' });
    return;
  }

  // Token is used in memory only — never logged, never written to disk.
  try {
    const report  = await analyze({ repoRoot: validated.abs });
    const patch   = buildPatch(report, validated.abs);
    const outcome = await openPr({
      repo:  ownerRepo.trim(),
      patch,
      token: token.trim(),
    });
    // Return the outcome object; token is NOT included in the response.
    json(res, 200, outcome);
  } catch (err) {
    const msg = (err as Error).message ?? String(err);
    console.error('[/api/pr] PR open failed:', msg);
    json(res, 500, { error: `PR open failed: ${msg}` });
  }
}

// ---------------------------------------------------------------------------
// CORS preflight
// ---------------------------------------------------------------------------

function handleOptions(res: ServerResponse): void {
  res.writeHead(204, {
    'Access-Control-Allow-Origin':  '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end();
}

// ---------------------------------------------------------------------------
// Static dashboard (production) — serves apps/web/dist on the same port
// ---------------------------------------------------------------------------

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'text/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png':  'image/png',
  '.svg':  'image/svg+xml',
  '.ico':  'image/x-icon',
};

function serveStatic(req: IncomingMessage, res: ServerResponse): void {
  // No built dashboard (dev without `npm run build`) — keep the old 404.
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    notFound(res);
    return;
  }
  const rawPath = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/');
  const rel = rawPath === '/' ? 'index.html' : rawPath.replace(/^\/+/, '');
  const abs = path.resolve(DIST_DIR, rel);
  // Never escape the dist directory (path traversal).
  if (!abs.startsWith(DIST_DIR + path.sep) && abs !== DIST_DIR) {
    notFound(res);
    return;
  }
  // SPA fallback: unknown paths show the dashboard, not a 404.
  const file = fs.existsSync(abs) && fs.statSync(abs).isFile()
    ? abs
    : path.join(DIST_DIR, 'index.html');
  const ext = path.extname(file);
  res.writeHead(200, {
    'Content-Type': CONTENT_TYPES[ext] ?? 'application/octet-stream',
    'Content-Length': fs.statSync(file).size,
  });
  fs.createReadStream(file).pipe(res);
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

const server = createServer((req, res) => {
  if (req.method === 'OPTIONS') { handleOptions(res); return; }

  const url = req.url ?? '/';
  if (url === '/api/analyze') { void handleAnalyze(req, res); return; }
  if (url === '/api/patch')   { void handlePatch(req, res);   return; }
  if (url === '/api/pr')      { void handlePr(req, res);      return; }
  if (req.method === 'GET')   { serveStatic(req, res);        return; }
  notFound(res);
});

server.listen(PORT, () => {
  console.log(`👻 Repo Exorcist API server listening on http://localhost:${PORT}`);
});
