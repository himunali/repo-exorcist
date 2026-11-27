/**
 * pr.test.ts — unit tests for openPr().
 *
 * All tests use vi.stubGlobal to replace global fetch — no real network calls
 * are made.  The GitHub token is passed explicitly in every test so the suite
 * is completely isolated from the environment.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { openPr } from '../src/pr.js';
import type { PatchResult } from '../src/patch.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** A minimal non-empty PatchResult for tests that need an actual patch. */
function makePatch(overrides: Partial<PatchResult> = {}): PatchResult {
  return {
    diff: '--- a/src/dead.ts\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-export const x = 1;\n',
    fileDeletions: ['src/dead.ts'],
    fileEdits: new Map(),
    ...overrides,
  };
}

/** Build a minimal Response-like object for vi.stubGlobal('fetch', ...). */
function mockResponse(status: number, body: unknown): Response {
  let consumed = false;
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      if (consumed) throw new Error('body already consumed');
      consumed = true;
      return body;
    },
  } as unknown as Response;
}

// ---------------------------------------------------------------------------
// No-token path
// ---------------------------------------------------------------------------

describe('openPr — no token', () => {
  beforeEach(() => {
    // Ensure GITHUB_TOKEN is not set for these tests.
    delete process.env['GITHUB_TOKEN'];
    // fetch should never be called when no token is configured.
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('fetch must not be called'); }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns not-configured when no token arg and no env var', async () => {
    const result = await openPr({
      repo: 'owner/repo',
      patch: makePatch(),
    });
    expect(result.status).toBe('not-configured');
  });

  it('reason mentions token / GITHUB_TOKEN', async () => {
    const result = await openPr({
      repo: 'owner/repo',
      patch: makePatch(),
    });
    if (result.status !== 'not-configured') throw new Error('unexpected status');
    expect(result.reason.toLowerCase()).toMatch(/token|github_token/i);
  });

  it('never throws — returns a value even with no token', async () => {
    await expect(
      openPr({ repo: 'owner/repo', patch: makePatch() }),
    ).resolves.toBeDefined();
  });

  it('does not call fetch when no token is present', async () => {
    // We stubbed fetch to throw; the promise should still resolve.
    const result = await openPr({ repo: 'owner/repo', patch: makePatch() });
    expect(result.status).toBe('not-configured');
    expect(vi.mocked(fetch as unknown as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Empty-patch path
// ---------------------------------------------------------------------------

describe('openPr — empty patch', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('fetch must not be called'); }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns skipped when the diff is empty', async () => {
    const result = await openPr({
      repo: 'owner/repo',
      patch: makePatch({ diff: '', fileDeletions: [], fileEdits: new Map() }),
      token: 'ghp_test',
    });
    expect(result.status).toBe('skipped');
  });

  it('returns skipped when the diff is only whitespace', async () => {
    const result = await openPr({
      repo: 'owner/repo',
      patch: makePatch({ diff: '   \n  ', fileDeletions: [], fileEdits: new Map() }),
      token: 'ghp_test',
    });
    expect(result.status).toBe('skipped');
  });
});

// ---------------------------------------------------------------------------
// Invalid repo format
// ---------------------------------------------------------------------------

describe('openPr — invalid repo format', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns error for a repo string without a slash', async () => {
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('should not be called'); }));
    const result = await openPr({
      repo: 'noslash',
      patch: makePatch(),
      token: 'ghp_test',
    });
    expect(result.status).toBe('error');
    if (result.status !== 'error') throw new Error('type guard');
    expect(result.reason).toMatch(/invalid repo/i);
  });
});

// ---------------------------------------------------------------------------
// Success path — full happy path with mocked GitHub API
// ---------------------------------------------------------------------------

describe('openPr — success path', () => {
  const TOKEN = 'ghp_mock_token_12345';
  const REPO  = 'acme/my-repo';
  const PR_URL = 'https://github.com/acme/my-repo/pull/42';

  /**
   * Build a fetch mock that sequences through the GitHub API calls that
   * openPr() makes for a patch with one file deletion:
   *
   *   1. GET  /repos/acme/my-repo                 → { default_branch: 'main' }
   *   2. GET  /repos/acme/my-repo/git/ref/heads/main → { object: { sha: 'abc123' } }
   *   3. POST /repos/acme/my-repo/git/refs         → 201 (branch created)
   *   4. GET  /repos/acme/my-repo/contents/src/dead.ts?ref=exorcist/... → { sha: 'blobsha' }
   *   5. DELETE /repos/acme/my-repo/contents/src/dead.ts → 200
   *   6. POST /repos/acme/my-repo/pulls            → { html_url: PR_URL }
   */
  function buildSuccessFetch() {
    let callCount = 0;
    return vi.fn(async (url: string, init?: RequestInit): Promise<Response> => {
      callCount++;
      const method = (init?.method ?? 'GET').toUpperCase();
      const u = String(url);

      // 1. Repo info
      if (method === 'GET' && u.endsWith(`/repos/${REPO}`)) {
        return mockResponse(200, { default_branch: 'main' });
      }
      // 2. Branch ref
      if (method === 'GET' && u.includes('/git/ref/heads/main')) {
        return mockResponse(200, { object: { sha: 'abc123' } });
      }
      // 3. Create branch
      if (method === 'POST' && u.includes('/git/refs')) {
        return mockResponse(201, { ref: 'refs/heads/exorcist/2024-10-31' });
      }
      // 4. GET contents for the file being deleted
      if (method === 'GET' && u.includes('/contents/src/dead.ts')) {
        return mockResponse(200, { sha: 'blobsha42' });
      }
      // 5. DELETE file
      if (method === 'DELETE' && u.includes('/contents/src/dead.ts')) {
        return mockResponse(200, { commit: { sha: 'commitsha' } });
      }
      // 6. Create PR
      if (method === 'POST' && u.includes('/pulls')) {
        return mockResponse(201, { html_url: PR_URL });
      }

      throw new Error(`Unexpected fetch call #${callCount}: ${method} ${u}`);
    });
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns opened with the PR URL on the happy path', async () => {
    vi.stubGlobal('fetch', buildSuccessFetch());

    const result = await openPr({
      repo: REPO,
      patch: makePatch(),
      token: TOKEN,
    });

    expect(result.status).toBe('opened');
    if (result.status !== 'opened') throw new Error('type guard');
    expect(result.prUrl).toBe(PR_URL);
  });

  it('never throws even on success path', async () => {
    vi.stubGlobal('fetch', buildSuccessFetch());
    await expect(
      openPr({ repo: REPO, patch: makePatch(), token: TOKEN }),
    ).resolves.toBeDefined();
  });

  it('calls fetch at least 4 times (repo info, ref, create branch, create PR)', async () => {
    const mockFetch = buildSuccessFetch();
    vi.stubGlobal('fetch', mockFetch);

    await openPr({ repo: REPO, patch: makePatch(), token: TOKEN });

    expect(mockFetch.mock.calls.length).toBeGreaterThanOrEqual(4);
  });

  it('sends Authorization header with the provided token', async () => {
    const mockFetch = buildSuccessFetch();
    vi.stubGlobal('fetch', mockFetch);

    await openPr({ repo: REPO, patch: makePatch(), token: TOKEN });

    const firstCall = mockFetch.mock.calls[0] as [string, RequestInit];
    const headers = firstCall[1]?.headers as Record<string, string>;
    expect(headers['Authorization']).toBe(`Bearer ${TOKEN}`);
  });

  it('uses the token from options even when GITHUB_TOKEN env var differs', async () => {
    process.env['GITHUB_TOKEN'] = 'ghp_should_be_ignored';
    const mockFetch = buildSuccessFetch();
    vi.stubGlobal('fetch', mockFetch);

    const result = await openPr({ repo: REPO, patch: makePatch(), token: TOKEN });

    const firstCall = mockFetch.mock.calls[0] as [string, RequestInit];
    const headers = firstCall[1]?.headers as Record<string, string>;
    expect(headers['Authorization']).toBe(`Bearer ${TOKEN}`);
    expect(result.status).toBe('opened');

    delete process.env['GITHUB_TOKEN'];
  });
});

// ---------------------------------------------------------------------------
// GitHub API error path — repo info fails
// ---------------------------------------------------------------------------

describe('openPr — GitHub API errors', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns error when repo-info request fails (404)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      mockResponse(404, { message: 'Not Found' }),
    ));

    const result = await openPr({
      repo: 'acme/missing-repo',
      patch: makePatch(),
      token: 'ghp_test',
    });

    expect(result.status).toBe('error');
    if (result.status !== 'error') throw new Error('type guard');
    expect(result.reason).toMatch(/404/);
  });

  it('returns error when branch creation fails (non-422 status)', async () => {
    let callCount = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      callCount++;
      const method = (init?.method ?? 'GET').toUpperCase();
      const u = String(url);

      if (method === 'GET' && u.endsWith('/repos/acme/my-repo')) {
        return mockResponse(200, { default_branch: 'main' });
      }
      if (method === 'GET' && u.includes('/git/ref/heads/main')) {
        return mockResponse(200, { object: { sha: 'abc123' } });
      }
      if (method === 'POST' && u.includes('/git/refs')) {
        return mockResponse(500, { message: 'Internal Server Error' });
      }
      throw new Error(`unexpected call ${callCount}: ${method} ${u}`);
    }));

    const result = await openPr({
      repo: 'acme/my-repo',
      patch: makePatch(),
      token: 'ghp_test',
    });

    expect(result.status).toBe('error');
    if (result.status !== 'error') throw new Error('type guard');
    expect(result.reason).toMatch(/500/);
  });

  it('returns error when PR creation fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      const u = String(url);

      if (method === 'GET' && u.endsWith('/repos/acme/my-repo')) {
        return mockResponse(200, { default_branch: 'main' });
      }
      if (method === 'GET' && u.includes('/git/ref/heads/main')) {
        return mockResponse(200, { object: { sha: 'abc123' } });
      }
      if (method === 'POST' && u.includes('/git/refs')) {
        return mockResponse(201, {});
      }
      if (method === 'GET' && u.includes('/contents/src/dead.ts')) {
        return mockResponse(200, { sha: 'blobsha42' });
      }
      if (method === 'DELETE' && u.includes('/contents/src/dead.ts')) {
        return mockResponse(200, {});
      }
      if (method === 'POST' && u.includes('/pulls')) {
        return mockResponse(422, { message: 'Validation Failed' });
      }
      throw new Error(`unexpected: ${method} ${u}`);
    }));

    const result = await openPr({
      repo: 'acme/my-repo',
      patch: makePatch(),
      token: 'ghp_test',
    });

    expect(result.status).toBe('error');
    if (result.status !== 'error') throw new Error('type guard');
    expect(result.reason).toMatch(/422/);
  });

  it('returns error (not throws) when fetch itself throws a network error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }));

    const result = await openPr({
      repo: 'acme/my-repo',
      patch: makePatch(),
      token: 'ghp_test',
    });

    expect(result.status).toBe('error');
    if (result.status !== 'error') throw new Error('type guard');
    expect(result.reason).toMatch(/failed to fetch/i);
  });
});

// ---------------------------------------------------------------------------
// File-edit path (patch has fileEdits instead of fileDeletions)
// ---------------------------------------------------------------------------

describe('openPr — file edits path', () => {
  const TOKEN = 'ghp_mock';
  const REPO  = 'acme/my-repo';
  const PR_URL = 'https://github.com/acme/my-repo/pull/7';

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('calls PUT /contents/:path for each file edit', async () => {
    const fileEdits = new Map([['src/utils.ts', 'export const x = 1;\n']]);
    const patch = makePatch({ diff: '--- a/src/utils.ts\n+++ b/src/utils.ts\n', fileDeletions: [], fileEdits });

    const mockFetch = vi.fn(async (url: string, init?: RequestInit): Promise<Response> => {
      const method = (init?.method ?? 'GET').toUpperCase();
      const u = String(url);

      if (method === 'GET' && u.endsWith(`/repos/${REPO}`)) {
        return mockResponse(200, { default_branch: 'main' });
      }
      if (method === 'GET' && u.includes('/git/ref/heads/main')) {
        return mockResponse(200, { object: { sha: 'abc123' } });
      }
      if (method === 'POST' && u.includes('/git/refs')) {
        return mockResponse(201, {});
      }
      // GET current file SHA for the edit
      if (method === 'GET' && u.includes('/contents/src/utils.ts')) {
        return mockResponse(200, { sha: 'existingsha' });
      }
      // PUT new content
      if (method === 'PUT' && u.includes('/contents/src/utils.ts')) {
        return mockResponse(200, { content: { sha: 'newsha' } });
      }
      if (method === 'POST' && u.includes('/pulls')) {
        return mockResponse(201, { html_url: PR_URL });
      }
      throw new Error(`unexpected: ${method} ${u}`);
    });

    vi.stubGlobal('fetch', mockFetch);

    const result = await openPr({ repo: REPO, patch, token: TOKEN });

    expect(result.status).toBe('opened');
    if (result.status !== 'opened') throw new Error('type guard');
    expect(result.prUrl).toBe(PR_URL);

    // Verify a PUT was made for the file edit.
    const puts = mockFetch.mock.calls.filter(
      ([, init]) => (init?.method ?? 'GET').toUpperCase() === 'PUT',
    );
    expect(puts.length).toBe(1);
  });
});
