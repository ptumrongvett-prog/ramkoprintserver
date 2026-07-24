#!/usr/bin/env bash
# Live check against a running desktop app (Print API enabled in Batch panel).
# Usage: ./scripts/test-api-live.sh [port]
set -euo pipefail
PORT="${1:-17890}"
BASE="http://127.0.0.1:${PORT}"
fail=0

check() {
  local name="$1"
  shift
  if "$@"; then
    echo "  ✓ $name"
  else
    echo "  ✗ $name"
    fail=$((fail + 1))
  fi
}

echo "Live print API on ${BASE}"
echo "(Start Ramko desktop → Automation → enable Print API on port ${PORT})"
echo

body="$(curl -sf "${BASE}/v1/health" || true)"
check "GET /v1/health" test -n "$body" && echo "$body" | grep -q ramko-track

body="$(curl -sf "${BASE}/health" || true)"
check "GET /health" test -n "$body"

code="$(curl -s -o /dev/null -w '%{http_code}' "${BASE}/v1/nope" || true)"
check "GET unknown → 404" test "$code" = "404"

code="$(curl -s -o /tmp/ramko-print.json -w '%{http_code}' -X POST \
  -H 'Content-Type: application/json' \
  -d '{}' \
  "${BASE}/v1/print" || true)"
check "POST empty JSON → 400" test "$code" = "400"

code="$(curl -s -o /tmp/ramko-print.json -w '%{http_code}' -X POST \
  -H 'Content-Type: application/json' \
  -d '{"zpl":"^XA^FO10,10^FDAPI test^FS^XZ","host":"127.0.0.1","port":1}' \
  "${BASE}/v1/print" || true)"
check "POST bad ZPL target → 502 or 200" test "$code" = "502" -o "$code" = "200"

echo
if [ "$fail" -eq 0 ]; then
  echo "Live API checks passed."
  exit 0
fi
echo "Failed: $fail (is the desktop API running?)"
exit 1
