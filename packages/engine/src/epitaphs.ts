/**
 * epitaphs.ts — Template epitaphs per ghost type, with an optional async
 * LLM rewrite via the OpenRouter free-tier API.
 *
 * Template epitaphs are deterministic, one-line, and spooky-but-professional.
 * The LLM path is completely optional:
 *   - Only called when OPENROUTER_API_KEY is set in env (or passed explicitly).
 *   - Uses only Node's built-in fetch — no extra dependencies.
 *   - Hard timeout of 8 seconds per request.
 *   - ANY failure (no key, network error, bad response, timeout, parse error)
 *     silently falls back to the template epitaph. Analysis never breaks.
 */

import type { Ghost } from './types.js';

// ---------------------------------------------------------------------------
// Template epitaphs
// ---------------------------------------------------------------------------

/**
 * Generate a deterministic template epitaph for a ghost.
 * Never throws.
 */
export function templateEpitaph(ghost: Pick<Ghost, 'type' | 'symbol' | 'file' | 'ageDays'>): string {
  const name = ghost.symbol ?? ghost.file;
  switch (ghost.type) {
    case 'dead-code':
      return `\`${name}\` has been dead since before anyone can remember — no reference found across the entire codebase.`;
    case 'zombie-dep':
      return `\`${name}\` stumbles through package.json like a zombie: installed, never called, consuming space.`;
    case 'haunted-todo':
      return ghost.ageDays !== undefined
        ? `This ${name.startsWith('TODO') ? 'TODO' : name.startsWith('FIXME') ? 'FIXME' : 'HACK'} has haunted the codebase for ${ghost.ageDays} days. The developer who wrote it may no longer be with us.`
        : `A ${name.startsWith('FIXME') ? 'FIXME' : name.startsWith('HACK') ? 'HACK' : 'TODO'} of unknown age lurks in \`${ghost.file}\`, its origins lost to time.`;
    case 'ghost-file':
      return `\`${ghost.file}\` floats through the repo unseen — nothing imports it, nobody claims it.`;
  }
}

// ---------------------------------------------------------------------------
// LLM rewrite (OpenRouter free tier, optional)
// ---------------------------------------------------------------------------

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
/** Free model suffix required by OpenRouter's free tier. */
const FREE_MODEL = 'meta-llama/llama-3.1-8b-instruct:free';
const LLM_TIMEOUT_MS = 8_000;

/**
 * Attempt to rewrite a template epitaph using OpenRouter's free LLM tier.
 *
 * Returns the rewritten string on success, or the original `fallback` on
 * ANY failure — no key, timeout, bad JSON, rate limit, etc.
 *
 * @param fallback   The template epitaph to return on failure.
 * @param ghost      The ghost being described.
 * @param apiKey     OpenRouter API key. Defaults to OPENROUTER_API_KEY env var.
 */
export async function rewriteEpitaph(
  fallback: string,
  ghost: Pick<Ghost, 'type' | 'symbol' | 'file' | 'ageDays'>,
  apiKey?: string,
): Promise<string> {
  const key = apiKey ?? process.env['OPENROUTER_API_KEY'];
  if (!key) return fallback;

  const prompt = buildPrompt(ghost, fallback);

  try {
    const result = await fetchWithTimeout(
      OPENROUTER_URL,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${key}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://github.com/himunali/repo-exorcist',
          'X-Title': 'Repo Exorcist',
        },
        body: JSON.stringify({
          model: FREE_MODEL,
          messages: [{ role: 'user', content: prompt }],
          max_tokens: 120,
          temperature: 0.7,
        }),
      },
      LLM_TIMEOUT_MS,
    );

    if (!result.ok) return fallback;

    const json = await result.json() as { choices?: { message?: { content?: string } }[] };
    const text = json.choices?.[0]?.message?.content?.trim();
    // Accept only non-empty single-ish lines (guard against runaway output).
    if (text && text.length > 0 && text.length < 300) return text;
    return fallback;
  } catch {
    return fallback;
  }
}

/**
 * Rewrite epitaphs for an entire list of ghosts in one batched LLM call.
 * Falls back to template epitaphs for the whole list on any failure.
 * Returns a new array; never mutates the input.
 */
export async function rewriteAllEpitaphs(
  ghosts: Ghost[],
  apiKey?: string,
): Promise<Ghost[]> {
  const key = apiKey ?? process.env['OPENROUTER_API_KEY'];
  if (!key || ghosts.length === 0) return ghosts;

  // Build a single prompt listing all ghosts; ask for one epitaph per line.
  const lines = ghosts.map((g, i) => {
    const name = g.symbol ?? g.file;
    return `${i + 1}. [${g.type}] ${name} in ${g.file}`;
  });

  const prompt =
    `You are helping a developer understand haunted code in a repository.\n` +
    `Write one short, spooky-but-professional epitaph (max 20 words) for each of the following ghosts.\n` +
    `Return ONLY numbered lines matching the input numbering, nothing else.\n\n` +
    lines.join('\n');

  try {
    const result = await fetchWithTimeout(
      OPENROUTER_URL,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${key}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://github.com/himunali/repo-exorcist',
          'X-Title': 'Repo Exorcist',
        },
        body: JSON.stringify({
          model: FREE_MODEL,
          messages: [{ role: 'user', content: prompt }],
          max_tokens: ghosts.length * 60,
          temperature: 0.7,
        }),
      },
      LLM_TIMEOUT_MS,
    );

    if (!result.ok) return ghosts;

    const json = await result.json() as { choices?: { message?: { content?: string } }[] };
    const text = json.choices?.[0]?.message?.content ?? '';
    const rewritten = parseNumberedLines(text, ghosts.length);

    return ghosts.map((g, i) => {
      const ep = rewritten[i];
      return ep && ep.length > 0 && ep.length < 300
        ? { ...g, epitaph: ep }
        : g;
    });
  } catch {
    return ghosts;
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function buildPrompt(
  ghost: Pick<Ghost, 'type' | 'symbol' | 'file' | 'ageDays'>,
  template: string,
): string {
  return (
    `You are helping a developer understand haunted code in a repository.\n` +
    `Write one short, spooky-but-professional epitaph (max 20 words) for this ghost.\n` +
    `Ghost type: ${ghost.type}\n` +
    `Name: ${ghost.symbol ?? ghost.file}\n` +
    `File: ${ghost.file}\n` +
    `Template epitaph: ${template}\n` +
    `Return ONLY the epitaph, no explanation.`
  );
}

/** Parse a numbered-list LLM response into an array indexed by position. */
function parseNumberedLines(text: string, count: number): (string | undefined)[] {
  const result: (string | undefined)[] = new Array(count).fill(undefined);
  for (const line of text.split('\n')) {
    const m = line.match(/^(\d+)\.\s+(.+)$/);
    if (m) {
      const idx = parseInt(m[1]!, 10) - 1;
      if (idx >= 0 && idx < count) result[idx] = m[2]!.trim();
    }
  }
  return result;
}

/** fetch() with an AbortController-based timeout. */
async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}
