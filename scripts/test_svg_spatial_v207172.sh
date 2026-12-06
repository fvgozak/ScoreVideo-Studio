#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node --check static/vendor/flatbush-range-4.6.2.js
node --check static/gpu-composer.js
node --check static/offline/offline.js
node --check static/batch-render-v20713.js
node tests/test_svg_spatial_v207172.cjs .
sh scripts/test_comprehensive_diagnostic_v207171.sh
test -f dist/static/vendor/flatbush-range-4.6.2.js
test -f dist/static/vendor/flatbush-LICENSE.txt
if [ "${SCOREMOTION_BROWSER_TESTS:-0}" = 1 ]; then
 python3 tests/validate_svg_spatial_v207172.py
fi
printf '%s\n' 'PASS: V207172 spatial SVG, adaptive/comprehensive diagnostic, project state and static build. Real target Mac/Windows MP4 performance requires comprehensive diagnostic.'
