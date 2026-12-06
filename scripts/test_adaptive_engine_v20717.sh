#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node --check static/batch-render-v20713.js
node --check static/app.js
node --check static/offline-export.js
node --check static/offline/offline.js
node --check static/offline/adaptive-quality-v20717.js
node tests/test_adaptive_engine_v20717.cjs .
node tests/test_adaptive_quality_v20717.mjs .
sh scripts/test_svg_resource_v2071666.sh
python3 scripts/check_i18n.py
python3 scripts/build_pages_static.py
test -f dist/static/offline/adaptive-quality-v20717.js
printf '%s\n' 'PASS: V20717 Adaptive Rendering Engine tests and static build. Actual GPU/WebCodecs performance and decoded-video parity require target-browser verification.'
