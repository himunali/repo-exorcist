#!/usr/bin/env node
/**
 * e2e-smoke.mjs — end-to-end smoke test: CLI + web API on the haunted fixture.
 *
 * Usage:  node scripts/e2e-smoke.mjs        (from the repo root)
 * Requires a built tree: `npm run build` first (checks dist files exist).
 *
 * Checks:
 *   1. CLI --json on the haunted fixture → score 36, 12 ghosts.
 *   2. POST /api/analyze on a live API server → 200, score 36, 12 ghosts.
 *   3. POST /api/patch → 200, non-empty unified diff.
 *   4. POST /api/analyze with an empty body → 400.
 *
 * Exits 0 when every check passes, 1 otherwise. The API server is started
 * on a scratch port (3101) and always stopped again.
 */

import { spawn, execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = path.join(ROOT, 'packages/engine/fixtures/haunted');
const CLI = path.join(ROOT, 'packages/cli/dist/cli.js');
const PORT = 3101;
const BASE = `http://localhost:${PORT}`;

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? '  PASS' : '  FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd: ROOT, timeout: 60_000, ...opts }, (err, stdout, stderr) => {
      resolve({ code: err ? (err.code ?? 1) : 0, stdout, stderr });
    });
  });
}

async function waitForServer(deadlineMs = 20_000) {
  const start = Date.now();
  while (Date.now() - start < deadlineMs) {
    try {
      const res = await fetch(`${BASE}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (res.status === 400) return true; // server is up (400 = validation, not a crash)
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

async function main() {
  console.log('👻 Repo Exorcist — E2E smoke (haunted fixture)');

  // 0. Preconditions: built tree.
  const missing = [CLI, path.join(ROOT, 'apps/web/dist/index.html')].filter((f) => !fs.existsSync(f));
  if (missing.length > 0) {
    console.log(`  FAIL  built tree missing: ${missing.join(', ')} (run: npm run build)`);
    process.exit(1);
  }

  // 1. CLI --json.
  const cli = await run('node', [CLI, FIXTURE, '--json']);
  let cliReport = null;
  try { cliReport = JSON.parse(cli.stdout); } catch { /* handled by the check */ }
  check('CLI --json exits 0', cli.code === 0, `exit ${cli.code}`);
  check('CLI score is 36', cliReport?.score === 36, `got ${cliReport?.score}`);
  check('CLI finds 12 ghosts', cliReport?.ghosts?.length === 12, `got ${cliReport?.ghosts?.length}`);

  // 2-4. Live API server.
  const server = spawn('npx', ['--yes', 'tsx', 'apps/web/server.ts'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT) },
    stdio: 'ignore',
  });
  try {
    check('API server starts', await waitForServer(), `port ${PORT}`);

    const analyzeRes = await fetch(`${BASE}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repoPath: FIXTURE }),
    });
    const analyzeBody = await analyzeRes.json().catch(() => null);
    check('POST /api/analyze → 200', analyzeRes.status === 200, `got ${analyzeRes.status}`);
    check('API score is 36', analyzeBody?.score === 36, `got ${analyzeBody?.score}`);
    check('API finds 12 ghosts', analyzeBody?.ghosts?.length === 12, `got ${analyzeBody?.ghosts?.length}`);

    const patchRes = await fetch(`${BASE}/api/patch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repoPath: FIXTURE }),
    });
    const patchBody = await patchRes.json().catch(() => null);
    check('POST /api/patch → 200', patchRes.status === 200, `got ${patchRes.status}`);
    check('patch diff is a non-empty unified diff',
      typeof patchBody?.diff === 'string' && patchBody.diff.length > 100 && patchBody.diff.includes('--- a/'),
      `${patchBody?.diff?.length ?? 0} bytes`);

    const badRes = await fetch(`${BASE}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    check('POST /api/analyze {} → 400', badRes.status === 400, `got ${badRes.status}`);
  } finally {
    server.kill('SIGTERM');
  }

  console.log(failures === 0 ? '✅ E2E smoke: ALL PASS' : `❌ E2E smoke: ${failures} FAILURE(S)`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('❌ E2E smoke crashed:', err.message);
  process.exit(1);
});
