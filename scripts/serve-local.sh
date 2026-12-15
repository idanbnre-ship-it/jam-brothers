#!/bin/bash
# Serve the app locally the way the live site lays it out: http://localhost:8872/stage/ and /v6/.
# usage: scripts/serve-local.sh [dir]   (re-run after each change to copy the files again)
set -e
cd "$(dirname "$0")/.."
D=${1:-/tmp/jb-www}
for d in stage v6; do mkdir -p "$D/$d" && cp -r index.html styles.css stage.css sw.js manifest.webmanifest js icons assets "$D/$d/"; done
curl -s -o /dev/null localhost:8872/ || (cd "$D" && nohup python3 -m http.server 8872 >/dev/null 2>&1 &)
echo "serving $D on http://localhost:8872/  (stage/ and v6/)"
