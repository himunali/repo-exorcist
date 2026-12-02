# Privacy Policy — Repo Exorcist

Last updated: 2 December 2026

Repo Exorcist is a Forge app for Bitbucket by Moh Himmun Aliyil Karim
(individual developer, Indonesia). Contact: lrdvldmort@gmail.com.

## What the app does

Repo Exorcist analyses the repository you open in Bitbucket and reports a
"hauntedness" score, lists dead code, zombie dependencies, haunted TODOs and
ghost files, and offers an exorcism patch (a unified diff) for safe removals.
Its optional MCP server ("Repo Exorcist MCP") exposes the same analysis as
three tools: get-repo-hauntedness, list-ghosts, and get-exorcism-patch.

## Data the app collects

**None.** The app does not collect, store, or transmit any personal data.

- It reads repository contents only through the Bitbucket REST API, using
  the minimum scope `read:repository:bitbucket`, and only for the repository
  you are viewing.
- Analysis runs in memory inside the Forge function and the result is shown
  to you in the app card. Repository contents are not saved to any database,
  not sent to any third party, and not kept after the analysis finishes.
- The app sets no cookies, runs no analytics, and loads no third-party
  trackers.

## Data you provide

Nothing is required from you beyond opening a repository page in Bitbucket
while the app is installed. No account, email address, or API key is asked
for by the app itself.

## Third parties

The app does not share data with any third party. It runs entirely on
Atlassian Forge infrastructure and reads only from the Bitbucket API.

## Changes

If this policy changes, the updated version will replace this file in the
repository. Questions: lrdvldmort@gmail.com.
