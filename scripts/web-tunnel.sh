#!/usr/bin/env bash
# Live public web link: Cloudflare quick tunnel → Vite HMR on :1420.
# Usage: npm run web:tunnel
# Optional: RELAY_URL=https://….trycloudflare.com npm run web:tunnel
# Optional: VITE_MASTER_URL=https://….trycloudflare.com npm run web:tunnel
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

VITE_PORT="${VITE_PORT:-1420}"
LOG_DIR="${TMPDIR:-/tmp}/ramko-web-tunnel"
mkdir -p "$LOG_DIR"
VITE_LOG="$LOG_DIR/vite.log"
TUNNEL_LOG="$LOG_DIR/cloudflared-ui.log"
PID_FILE="$LOG_DIR/pids"
URLS_FILE="$LOG_DIR/urls.txt"

# Detach a process in its own session (macOS has no setsid(1)).
detach() {
  local logpath="$1"
  shift
  python3 - "$logpath" "$@" <<'PY'
import os, subprocess, sys
logpath = sys.argv[1]
cmd = sys.argv[2:]
log = open(logpath, "ab", buffering=0)
p = subprocess.Popen(
    cmd,
    stdin=subprocess.DEVNULL,
    stdout=log,
    stderr=subprocess.STDOUT,
    start_new_session=True,
    cwd=os.environ.get("PWD") or os.getcwd(),
    env=os.environ.copy(),
)
print(p.pid)
PY
}

shorten() {
  local url="$1"
  local enc short
  enc="$(python3 -c 'import urllib.parse,sys; print(urllib.parse.quote(sys.argv[1], safe=""))' "$url")"
  # Prefer non-captcha shorteners. Most blacklist *.trycloudflare.com — try anyway.
  # Avoid clck.ru: it often serves a Yandex SmartCaptcha wall ("Вы не робот?").
  short="$(curl -fsS --max-time 12 "https://is.gd/create.php?format=simple&url=${enc}" 2>/dev/null || true)"
  if [[ -z "$short" || "$short" != https://* ]]; then
    short="$(curl -fsS --max-time 12 "https://tinyurl.com/api-create.php?url=${enc}" 2>/dev/null || true)"
  fi
  if [[ -z "$short" || "$short" != https://* ]]; then
    short="$(curl -fsS --max-time 12 "https://v.gd/create.php?format=simple&url=${enc}" 2>/dev/null || true)"
  fi
  if [[ "$short" == https://* ]]; then
    printf '%s' "$short"
  fi
}

is_listening() {
  local port="$1"
  if command -v lsof >/dev/null 2>&1; then
    lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1
  else
    curl -sf "http://127.0.0.1:${port}/" >/dev/null 2>&1
  fi
}

echo "==> Ramko Track live web tunnel (Vite :${VITE_PORT})"

# Always restart Vite with VITE_TUNNEL so Host header / HMR work via Cloudflare.
if is_listening "$VITE_PORT"; then
  echo "==> Restarting Vite on :${VITE_PORT} with VITE_TUNNEL=1"
  if command -v lsof >/dev/null 2>&1; then
    lsof -nP -iTCP:"$VITE_PORT" -sTCP:LISTEN -t 2>/dev/null | xargs kill 2>/dev/null || true
  fi
  pkill -f "node_modules/.bin/vite" 2>/dev/null || true
  sleep 1
fi

echo "==> Starting Vite (HMR) on http://127.0.0.1:${VITE_PORT}"
: >"$VITE_LOG"
{
  echo "VITE_TUNNEL=1"
  [[ -n "${VITE_MASTER_URL:-}" ]] && echo "VITE_MASTER_URL=${VITE_MASTER_URL}"
} >>"$VITE_LOG"
# shellcheck disable=SC2094
export VITE_TUNNEL=1
export VITE_MASTER_URL="${VITE_MASTER_URL:-}"
VITE_PID="$(detach "$VITE_LOG" npm run dev -- --host 127.0.0.1 --port "$VITE_PORT")"
echo "$VITE_PID" >>"$PID_FILE"
echo "    Vite pid $VITE_PID"

for _ in $(seq 1 40); do
  if curl -sf "http://127.0.0.1:${VITE_PORT}/" >/dev/null 2>&1; then
    break
  fi
  sleep 0.25
done
if ! curl -sf "http://127.0.0.1:${VITE_PORT}/" >/dev/null 2>&1; then
  echo "Vite failed to start — see $VITE_LOG" >&2
  exit 1
fi
echo "    Vite ready"

# Drop any prior UI quick-tunnel aimed at :4173 / :1420 (leave relay alone).
echo "==> Starting Cloudflare quick tunnel → http://localhost:${VITE_PORT}"
pkill -f "cloudflared tunnel --url http://localhost:4173" 2>/dev/null || true
pkill -f "cloudflared tunnel --url http://localhost:${VITE_PORT}" 2>/dev/null || true
pkill -f "cloudflared tunnel --url http://127.0.0.1:${VITE_PORT}" 2>/dev/null || true
sleep 0.5

: >"$TUNNEL_LOG"
CF_PID="$(detach "$TUNNEL_LOG" cloudflared tunnel --url "http://localhost:${VITE_PORT}")"
echo "$CF_PID" >>"$PID_FILE"

APP_URL=""
for _ in $(seq 1 60); do
  APP_URL="$(grep -oE 'https://[a-zA-Z0-9.-]+\.trycloudflare\.com' "$TUNNEL_LOG" | head -1 || true)"
  if [[ -n "$APP_URL" ]]; then
    break
  fi
  sleep 0.5
done

if [[ -z "$APP_URL" ]]; then
  echo "Tunnel URL not found yet — see $TUNNEL_LOG" >&2
  echo "Vite is still at http://127.0.0.1:${VITE_PORT}"
  exit 1
fi

SHORT="$(shorten "$APP_URL" || true)"

{
  echo "APP_FULL=$APP_URL"
  echo "APP_TINY=${SHORT:-}"
  echo "LOCAL=http://127.0.0.1:${VITE_PORT}"
  [[ -n "${RELAY_URL:-}" ]] && echo "RELAY_FULL=$RELAY_URL"
  date -u +"updated=%Y-%m-%dT%H:%M:%SZ"
} >"$URLS_FILE"

echo ""
echo "----------------------------------------"
if [[ -n "$SHORT" ]]; then
  echo "  App (tiny):  $SHORT"
else
  echo "  App (tiny):  (unavailable — is.gd/tinyurl/v.gd blacklist trycloudflare;"
  echo "               clck.ru captcha-walls users — share the full URL)"
  echo "  Permanent:   deploy Vercel or a named Cloudflare tunnel for a stable short link"
fi
echo "  App (full):  $APP_URL"
echo "  Local Vite:  http://127.0.0.1:${VITE_PORT}"
if [[ -n "${RELAY_URL:-}" ]]; then
  RELAY_SHORT="$(shorten "$RELAY_URL" || true)"
  echo "  Master/relay (tiny): ${RELAY_SHORT:-"(shorten failed — use full URL)"}"
  echo "  Master/relay (full): $RELAY_URL"
fi
echo "----------------------------------------"
echo "Edits under src/ hot-update the public link (HMR)."
echo "Logs: $VITE_LOG  |  $TUNNEL_LOG"
echo "cloudflared pid $CF_PID — Ctrl+C here does not stop detached children;"
echo "stop with: kill \$(lsof -t -iTCP:${VITE_PORT} -sTCP:LISTEN); pkill -f 'cloudflared tunnel --url http://localhost:${VITE_PORT}'"
echo ""

# Keep attached so the npm script stays "running"; still exit cleanly on Ctrl+C
# without killing the detached tunnel (user asked for processes that stay up).
tail -n 0 -F "$TUNNEL_LOG" &
TAIL_PID=$!
trap 'kill '"$TAIL_PID"' 2>/dev/null || true; exit 0' INT TERM
wait "$TAIL_PID"
