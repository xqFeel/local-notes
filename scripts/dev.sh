#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

port="${NOTES_PORT:-9777}"
backend_url="${NOTES_BACKEND_URL:-http://127.0.0.1:${port}}"

cd "$root"
pnpm --filter @local-notes/server dev &
backend=$!
trap 'kill "$backend" 2>/dev/null || true' EXIT

NOTES_BACKEND_URL="$backend_url" pnpm run dev
