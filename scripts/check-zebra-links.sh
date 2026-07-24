#!/usr/bin/env bash
# Fail if any shipped Zebra support URL is dead (non-200 after redirects).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp)"
rg -No --no-filename 'https://[^"'\'' )>#]+' \
  "$ROOT/src/lib/zebraSetup.ts" \
  "$ROOT/vendor/zebra-drivers/LINKS.md" \
  | sed 's/[.,;)]$//' | sort -u > "$TMP"

bad=0
ok=0
while IFS= read -r u; do
  [[ -z "$u" ]] && continue
  code=$(curl -sL -o /dev/null -w "%{http_code}" --max-time 25 -A "Mozilla/5.0" "$u" || echo "000")
  if [[ "$code" == "200" || "$code" == "204" ]]; then
    echo "OK  $code $u"
    ok=$((ok + 1))
  else
    echo "BAD $code $u" >&2
    bad=$((bad + 1))
  fi
done < "$TMP"
rm -f "$TMP"
echo "——— OK=$ok BAD=$bad ———"
[[ "$bad" -eq 0 ]]
