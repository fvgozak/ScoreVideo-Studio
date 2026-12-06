#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
case "${1:-}" in
  '') python3 scripts/check_public_site.py ;;
  --dist) python3 scripts/build_pages_static.py; python3 scripts/check_public_site.py --dist ;;
  *) echo 'FAIL: use --dist or no argument'; exit 1 ;;
esac
