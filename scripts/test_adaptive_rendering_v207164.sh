#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node --check static/batch-render-v20713.js
node --check static/offline-export.js
node --check static/app.js
node --input-type=module --check < static/offline/offline.js
node tests/test_adaptive_rendering_v207164.cjs .
sh scripts/test_pipeline_diagnostics_v207163.sh
printf '%s\n' 'PASS: V207164 focused tests; actual browser/GPU export still needs verification'
