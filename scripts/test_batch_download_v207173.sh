#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node --check static/batch-render-v20713.js
node --check static/i18n.js
node tests/test_batch_download_v207173.cjs .
# The previous renderer/quality and project-state checks remain unchanged.
sh scripts/test_svg_spatial_v207172.sh
if [ "${SCOREMOTION_DOWNLOAD_BROWSER_TESTS:-0}" = 1 ]; then
 python3 tests/validate_batch_ui_v20713.py .
 python3 tests/validate_comprehensive_diagnostic_v207171.py .
 python3 tests/validate_batch_download_v207173.py .
fi
printf '%s\n' 'PASS: V207173 optional destination, browser download and existing render regressions.'
