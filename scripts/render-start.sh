#!/usr/bin/env bash
# Render start command: the website and the API in one service, at one public address.
#   Public  :$PORT        Next.js website (apps/web); /api/* is proxied to the API below
#   Private 127.0.0.1:4000 Fastify API (apps/api); never exposed directly
set -euo pipefail
cd "$(dirname "$0")/.."

# Render provides this service's public URL; the website and the API's CORS both use it.
export PUBLIC_WEB_ORIGIN="${PUBLIC_WEB_ORIGIN:-${RENDER_EXTERNAL_URL:-http://localhost:${PORT:-10000}}}"
export CORS_ORIGINS="${CORS_ORIGINS:-$PUBLIC_WEB_ORIGIN}"
# The website proxies /api/* to the API in this same service (also read by the /status page).
export API_ORIGIN="${API_ORIGIN:-http://127.0.0.1:4000}"
WEB_PORT="${PORT:-10000}"
# The API's mode (demo = development: console emails, fake payments). The website is always production.
API_ENV="${PLAAKA_API_MODE:-development}"
api() { NODE_ENV="$API_ENV" node "$@"; }

echo "Plaaka: preparing the database…"
api apps/api/dist/db/migrate.js
api apps/api/dist/scripts/import-shows.js config/show-sources.dev.json > /dev/null

echo "Plaaka: starting the API (private)…"
PORT=4000 HOST=127.0.0.1 api apps/api/dist/server.js &
API_PID=$!
node -e '
  const until = Date.now() + 60000;
  (async function wait() {
    try { if ((await fetch("http://127.0.0.1:4000/health")).ok) process.exit(0); } catch {}
    if (Date.now() > until) { console.error("API did not start"); process.exit(1); }
    setTimeout(wait, 500);
  })();'

echo "Plaaka: starting the website on port ${WEB_PORT} (${PUBLIC_WEB_ORIGIN})…"
(cd apps/web && NODE_ENV=production PORT="$WEB_PORT" HOSTNAME=0.0.0.0 node ../../node_modules/next/dist/bin/next start) &
WEB_PID=$!

# If either process stops, stop the service so Render restarts it.
trap 'kill $API_PID $WEB_PID 2>/dev/null || true' TERM INT
wait -n "$API_PID" "$WEB_PID"
status=$?
kill "$API_PID" "$WEB_PID" 2>/dev/null || true
exit "$status"
