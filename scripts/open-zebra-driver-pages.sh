#!/usr/bin/env bash
# Open official Zebra driver / setup pages (industrial + software from Printers Support).
# The .exe packages themselves are EULA-gated — download after Accept in the browser.
set -euo pipefail

PAGES=(
  # Software Related
  "https://www.zebra.com/us/en/support-downloads/printers/printer-drivers.html"
  "https://www.zebra.com/setup"
  "https://www.zebra.com/us/en/support-downloads/software/printer-software/zebra-nucleus-connector.html"
  "https://www.zebra.com/us/en/support-downloads/software/printer-software/zebra-designer-3-downloads.html"
  "https://www.zebra.com/us/en/software/printer-software.html"
  "https://supportcommunity.zebra.com/s/license-reset"
  "https://www.zebra.com/us/en/support-downloads/software/printer-software/browser-print.html"
  # Industrial models
  "https://www.zebra.com/us/en/support-downloads/printers/industrial/220xi4.html"
  "https://www.zebra.com/us/en/support-downloads/printers/industrial/zt111.html"
  "https://www.zebra.com/us/en/support-downloads/printers/industrial/zt220.html"
  "https://www.zebra.com/us/en/support-downloads/printers/industrial/zt230.html"
  "https://www.zebra.com/us/en/support-downloads/printers/industrial/zt231.html"
  "https://www.zebra.com/us/en/support-downloads/printers/industrial/zt411.html"
  "https://www.zebra.com/us/en/support-downloads/printers/industrial/zt411-linerless.html"
  "https://www.zebra.com/us/en/support-downloads/printers/industrial/zt421.html"
  "https://www.zebra.com/us/en/support-downloads/printers/industrial/zt510.html"
  "https://www.zebra.com/us/en/support-downloads/printers/industrial/zt610.html"
  "https://www.zebra.com/us/en/support-downloads/printers/industrial/zt620.html"
  # Desktop / mobile
  "https://www.zebra.com/us/en/support-downloads/printers/desktop/zd421.html"
  "https://www.zebra.com/us/en/support-downloads/printers/desktop/zd620d.html"
  "https://www.zebra.com/us/en/support-downloads/printers/desktop/zd620t.html"
  "https://www.zebra.com/us/en/support-downloads/printers/mobile/zq600.html"
)

echo "Opening ${#PAGES[@]} Zebra pages…"
echo "Full list: vendor/zebra-drivers/LINKS.md"
echo

if [[ "${1:-}" == "--print" ]]; then
  printf '%s\n' "${PAGES[@]}"
  exit 0
fi

if command -v open >/dev/null 2>&1; then
  for u in "${PAGES[@]}"; do
    open "$u"
    sleep 0.35
  done
elif command -v xdg-open >/dev/null 2>&1; then
  for u in "${PAGES[@]}"; do
    xdg-open "$u"
    sleep 0.35
  done
else
  printf '%s\n' "${PAGES[@]}"
fi
