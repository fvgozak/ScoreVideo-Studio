#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node --check static/app.js
node --check static/file-drop-v207122.js
node tests/test_file_drop_v207122.cjs .
sh scripts/test_asset_repair_v207121.sh
printf '%s\n' 'PASS: V207122 filename, file input preflight, project regressions, i18n and build'
