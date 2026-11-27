#!/usr/bin/env bash
# setup-git.sh — initialise the haunted fixture as a git repo with two
# commits: one backdated to 2020-01-01 (for the TODO age test), and one
# at HEAD for the rest of the files.
#
# This script is called once by the test setup (fixtures/setup.ts).
# It is idempotent: if .git already exists, it exits early.

set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"

if [ -d "$DIR/.git" ]; then
  exit 0
fi

cd "$DIR"

git init -q
git config user.email "ghost@repo-exorcist.test"
git config user.name  "Repo Exorcist Test"

# First commit: add old-todos.ts backdated to 2020-01-01
# so TODO comments are >180 days old.
OLD_DATE="2020-01-01T00:00:00+00:00"
git add src/old-todos.ts package.json
GIT_AUTHOR_DATE="$OLD_DATE" GIT_COMMITTER_DATE="$OLD_DATE" \
  git commit -q -m "feat: add old-todos"

# Second commit: add the remaining files at current date.
git add .
git commit -q -m "feat: add rest of haunted fixture"
