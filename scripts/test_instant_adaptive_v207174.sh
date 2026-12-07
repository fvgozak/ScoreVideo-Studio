#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node --check static/offline/instant-adaptive-v207174.mjs
node tests/test_instant_adaptive_v207174.cjs .
sh scripts/test_batch_download_v207173.sh
test -f dist/static/offline/instant-adaptive-v207174.mjs
if [ "${SCOREMOTION_INSTANT_BROWSER_TESTS:-0}" = 1 ]; then
 python3 tests/validate_instant_adaptive_v207174.py .
fi
printf '%s\n' 'PASS: V207174 instant production rendering, zero trial excerpts, previous diagnostic/export/download and project-state regressions.'
