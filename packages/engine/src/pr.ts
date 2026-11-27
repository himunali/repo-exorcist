/**
 * pr.ts — Open a GitHub pull request with the exorcism patch.
 *
 * Uses only Node's built-in fetch — no extra dependencies.
 *
 * Token source (in priority order):
 *   1. `token` argument passed explicitly
 *   2. GITHUB_TOKEN environment variable
 *
 * When no token is available, returns a "not-configured" result immediately
 * without making any network calls.  NEVER throws.
 *
 * Branch name: exorcist/YYYY-MM-DD  (uses today's UTC date)
 */

import type { PatchResult } from './patch.js';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type PrOutcome =
  | { status: 'opened';         prUrl: string }
  | { status: 'not-configured'; reason: string }
  | { status: 'skipped';        reason: string }
  | { status: 'error';          reason: string };

export interface OpenPrOptions {
  /**
   * GitHub repo in "owner/name" format, e.g. "acme/my-repo".
   */
  repo: string;
  /**
   * The patch to apply (from buildPatch()).
   */
  patch: PatchResult;
  /**
   * GitHub personal access token with `repo` scope.
   * Falls back to GITHUB_TOKEN env var when omitted.
   */
  token?: string;
  /**
   * Title for the pull request.
   * @default 'Exorcise haunted code'
   */
  prTitle?: string;
  /**
   * Body for the pull request.
   */
  prBody?: string;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Open a GitHub pull request with the exorcism patch.
 * Never throws — all errors are captured in the return value.
 */
export async function openPr(options: OpenPrOptions): Promise<PrOutcome> {
  const { repo, patch, prTitle = 'Exorcise haunted code', prBody } = options;
  const token = options.token ?? process.env['GITHUB_TOKEN'];

  if (!token) {
    return {
      status: 'not-configured',
      reason: 'No GitHub token provided. Set GITHUB_TOKEN or pass a token explicitly.',
    };
  }

  if (patch.diff.trim().length === 0) {
    return { status: 'skipped', reason: 'No safe ghosts to remove — patch is empty.' };
  }

  const [owner, name] = repo.split('/');
  if (!owner || !name) {
    return { status: 'error', reason: `Invalid repo format "${repo}" — expected "owner/name".` };
  }

  const headers = {
    'Authorization': `Bearer ${token}`,
    'Accept': 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'repo-exorcist/1.0',
  };

  try {
    // 1. Get the default branch SHA.
    const repoInfo = await ghFetch(`/repos/${owner}/${name}`, headers);
    if (!repoInfo.ok) {
      return { status: 'error', reason: await errorMessage(repoInfo, 'fetching repo info') };
    }
    const repoData = await repoInfo.json() as { default_branch: string };
    const defaultBranch = repoData.default_branch;

    const refResp = await ghFetch(`/repos/${owner}/${name}/git/ref/heads/${defaultBranch}`, headers);
    if (!refResp.ok) {
      return { status: 'error', reason: await errorMessage(refResp, 'fetching branch ref') };
    }
    const refData = await refResp.json() as { object: { sha: string } };
    const baseSha = refData.object.sha;

    // 2. Create the exorcist branch.
    const branchName = `exorcist/${utcDateString()}`;
    const createBranch = await ghFetch(`/repos/${owner}/${name}/git/refs`, headers, 'POST', {
      ref: `refs/heads/${branchName}`,
      sha: baseSha,
    });
    if (!createBranch.ok && createBranch.status !== 422) {
      // 422 = branch already exists, which is fine.
      return { status: 'error', reason: await errorMessage(createBranch, 'creating branch') };
    }

    // 3. Create blobs and a tree for each edited file, then a commit.
    // For simplicity and correctness, we commit each file change as a blob
    // using the Contents API (PUT /repos/:owner/:repo/contents/:path).
    for (const [relPath, newContent] of patch.fileEdits) {
      // Get the current file's SHA so we can update it.
      const getResp = await ghFetch(
        `/repos/${owner}/${name}/contents/${relPath}?ref=${branchName}`,
        headers,
      );
      const fileSha = getResp.ok
        ? ((await getResp.json()) as { sha: string }).sha
        : undefined;

      const body: Record<string, unknown> = {
        message: `exorcist: remove dead code in ${relPath}`,
        content: btoa(unescape(encodeURIComponent(newContent))),
        branch: branchName,
      };
      if (fileSha) body['sha'] = fileSha;

      const putResp = await ghFetch(
        `/repos/${owner}/${name}/contents/${relPath}`,
        headers, 'PUT', body,
      );
      if (!putResp.ok) {
        return { status: 'error', reason: await errorMessage(putResp, `updating ${relPath}`) };
      }
    }

    for (const relPath of patch.fileDeletions) {
      const getResp = await ghFetch(
        `/repos/${owner}/${name}/contents/${relPath}?ref=${branchName}`,
        headers,
      );
      if (!getResp.ok) continue; // already gone
      const fileSha = ((await getResp.json()) as { sha: string }).sha;

      const deleteResp = await ghFetch(
        `/repos/${owner}/${name}/contents/${relPath}`,
        headers, 'DELETE', {
          message: `exorcist: delete ghost file ${relPath}`,
          sha: fileSha,
          branch: branchName,
        },
      );
      if (!deleteResp.ok) {
        return { status: 'error', reason: await errorMessage(deleteResp, `deleting ${relPath}`) };
      }
    }

    // 4. Open the PR.
    const body = prBody ?? buildPrBody(patch);
    const prResp = await ghFetch(`/repos/${owner}/${name}/pulls`, headers, 'POST', {
      title: prTitle,
      body,
      head: branchName,
      base: defaultBranch,
    });
    if (!prResp.ok) {
      return { status: 'error', reason: await errorMessage(prResp, 'creating PR') };
    }
    const prData = await prResp.json() as { html_url: string };
    return { status: 'opened', prUrl: prData.html_url };

  } catch (err) {
    return {
      status: 'error',
      reason: `Unexpected error: ${(err as Error).message ?? String(err)}`,
    };
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const GH_API = 'https://api.github.com';

function ghFetch(
  path: string,
  headers: Record<string, string>,
  method = 'GET',
  body?: unknown,
): Promise<Response> {
  return fetch(`${GH_API}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

async function errorMessage(resp: Response, context: string): Promise<string> {
  let detail = '';
  try {
    const j = await resp.json() as { message?: string };
    detail = j.message ? `: ${j.message}` : '';
  } catch { /* ignore */ }
  return `GitHub API error while ${context} (HTTP ${resp.status})${detail}`;
}

function utcDateString(): string {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD
}

function buildPrBody(patch: PatchResult): string {
  const lines = [
    '## 👻 Repo Exorcist — Exorcism Patch',
    '',
    'This PR removes the following haunted code automatically identified by [Repo Exorcist](https://github.com/himunali/repo-exorcist).',
    '',
  ];
  if (patch.fileDeletions.length > 0) {
    lines.push('### 🗑️ Deleted files');
    for (const f of patch.fileDeletions) lines.push(`- \`${f}\``);
    lines.push('');
  }
  if (patch.fileEdits.size > 0) {
    lines.push('### ✂️ Edited files');
    for (const f of patch.fileEdits.keys()) lines.push(`- \`${f}\``);
    lines.push('');
  }
  lines.push('*Only dead-code and ghost-file removals are automated. Zombie deps and haunted TODOs require human judgement.*');
  return lines.join('\n');
}
