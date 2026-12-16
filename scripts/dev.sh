#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

port="${NOTES_PORT:-9777}"
backend_url="${NOTES_BACKEND_URL:-http://127.0.0.1:${port}}"

python_bin="${PYTHON:-python}"
if [ -x "$root/server/.venv/Scripts/python.exe" ]; then
  python_bin="$root/server/.venv/Scripts/python.exe"
elif [ -x "$root/server/.venv/bin/python" ]; then
  python_bin="$root/server/.venv/bin/python"
fi

cd "$root/server"
"$python_bin" -m uvicorn app.main:app --reload --host 127.0.0.1 --port "$port" &
backend=$!
trap 'kill "$backend" 2>/dev/null || true' EXIT

cd "$root/web"
NOTES_BACKEND_URL="$backend_url" pnpm run dev
