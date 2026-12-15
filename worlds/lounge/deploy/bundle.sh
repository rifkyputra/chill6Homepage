#!/usr/bin/env bash
# Build the deploy bundle for deploy.sh: lounge.hyp + deploy/ + spawn.json and cowok.vrm (world:config).
# Usage: deploy/bundle.sh <out.tgz>   (needs node on PATH; run from anywhere)
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE/lounge/models/avatars"
node "$HERE/scripts/pack.mjs" "$HERE/apps/scene" "$STAGE/lounge/lounge.hyp" >/dev/null
cp -R "$HERE/deploy" "$STAGE/lounge/"
cp "$HERE/models/spawn.json" "$STAGE/lounge/models/"
cp "$HERE/models/avatars/cowok.vrm" "$STAGE/lounge/models/avatars/"
tar -C "$STAGE" -czf "$OUT" lounge
echo "$OUT"
