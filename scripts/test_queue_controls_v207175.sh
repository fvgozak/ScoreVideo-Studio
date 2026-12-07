#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node --check static/batch-render-v20713.js
node tests/test_queue_controls_v207175.cjs .
sh scripts/test_instant_adaptive_v207174.sh
if [ "${SCOREMOTION_QUEUE_BROWSER_TESTS:-0}" = 1 ]; then
 python3 tests/validate_queue_controls_v207175.py .
 python3 tests/validate_batch_ui_v20713.py .
 python3 tests/validate_instant_adaptive_v207174.py .
fi
printf '%s\n' 'PASS: V207175 queue resume, ordering, previous rendering and project-state regressions.'
