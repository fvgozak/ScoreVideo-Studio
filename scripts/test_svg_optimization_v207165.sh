#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node --check static/gpu-composer.js
node --input-type=module --check < static/offline/offline.js
node --check static/offline-export.js
node --check static/app.js
node --check static/batch-render-v20713.js
node tests/test_svg_optimization_v207165.cjs .
sh scripts/test_adaptive_rendering_v207164.sh
printf '%s\n' 'PASS: V207165 focused tests; actual browser/GPU export still needs verification'
