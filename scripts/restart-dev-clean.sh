#!/bin/bash
# Kill stale Vite processes and start a proxy-aware dev server on 5173.
set -e
cd "$(dirname "$0")/.."

echo "Stopping listeners on 5173-5190..."
for p in $(lsof -tiTCP:5173-5190 -sTCP:LISTEN 2>/dev/null); do
  kill -9 "$p" 2>/dev/null && echo "  killed $p" || true
done
pkill -9 -f "vite" 2>/dev/null || true
sleep 1
lsof -iTCP:5173-5190 -sTCP:LISTEN 2>/dev/null && echo "WARNING: some ports still busy" || echo "Ports free."

echo "Starting Vite on http://localhost:5173 ..."
export NODE_USE_ENV_PROXY=1
exec npm run dev -- --port 5173 --strictPort
