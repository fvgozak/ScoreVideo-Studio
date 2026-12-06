#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ "${1:-}" = '--dist' ]; then
  python3 scripts/build_journal.py --dist
elif [ "$#" -eq 0 ]; then
  python3 scripts/build_journal.py --check
  python3 scripts/test_journal_v207152.py
else
  echo 'FAIL: unknown argument' >&2; exit 1
fi
