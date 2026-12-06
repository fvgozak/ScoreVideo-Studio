#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
case "${1:-}" in
  --dist) python3 scripts/build_pages_static.py; python3 scripts/check_public_site.py --dist;;
  '') python3 scripts/check_public_site.py;;
  *) echo 'Usage: test_site_v20715.sh [--dist]' >&2; exit 2;;
esac
python3 -m py_compile app.py scripts/build_pages_static.py scripts/check_public_site.py
printf '%s\n' 'PASS: Python syntax checks'
