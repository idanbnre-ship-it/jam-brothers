#!/bin/bash
# Deploy version 6 to the live site.
# usage: scripts/deploy-v6.sh <build> <sw-number> "<message>"     e.g. scripts/deploy-v6.sh v6-17 292 "Fix X"
# Commits to stage, pushes branches stage and v6, copies the app into main/stage and main/v6, waits for Pages.
# Set CLAUDE_SESSION to this session's URL so the commits carry the right Claude-Session line.
set -e
cd "$(dirname "$0")/.."
WT=$(mktemp -d)/mainwt
TRAILER="Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>${CLAUDE_SESSION:+
Claude-Session: $CLAUDE_SESSION}"
sed -i -E "s/BUILD = '[^']+'/BUILD = '$1'/" js/config.js
sed -i -E "s/PREFIX \+ '[0-9]+'/PREFIX + '$2'/" sw.js
git add -A styles.css stage.css index.html js sw.js assets manifest.webmanifest
git commit -qm "$3

$TRAILER"
git push -q -u origin stage
git push -q origin HEAD:refs/heads/v6
git fetch -q origin main
git worktree add -q "$WT" origin/main
for d in stage v6; do mkdir -p "$WT/$d" && cp -r index.html styles.css stage.css sw.js manifest.webmanifest js icons assets "$WT/$d/"; done
sed -i 's/"name": "ג׳אם אחים · במה"/"name": "ג׳אם אחים · 6"/; s/"short_name": "ג׳אם במה"/"short_name": "ג׳אם 6"/' "$WT/v6/manifest.webmanifest"
cd "$WT"
git add -A
git commit -qm "Deploy version 6 ($1), and the stage copy

$TRAILER"
git push -q origin HEAD:main
SHA=$(git rev-parse HEAD)
for i in $(seq 1 30); do r=$(gh api "repos/idanbnre-ship-it/jam-brothers/actions/runs?head_sha=$SHA" --jq '.workflow_runs[0] | "\(.status) \(.conclusion)"' 2>/dev/null); case "$r" in completed*) echo "$r"; break;; esac; sleep 10; done
cd - >/dev/null && git worktree remove --force "$WT"
