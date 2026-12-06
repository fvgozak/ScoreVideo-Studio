#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node --check static/batch-render-v20713.js
node --check static/i18n.js
node tests/test_comprehensive_diagnostic_v207171.cjs .
node tests/test_batch_render_v20713.cjs .
node tests/test_batch_diagnostics_v207132.cjs .
sh scripts/test_adaptive_engine_v20717.sh
printf '%s\n' 'PASS: comprehensive diagnostic, existing adaptive export, regressions and static build.'
