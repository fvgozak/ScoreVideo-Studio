#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
sh scripts/test_file_drop_v207122.sh
if [ "${SCOREMOTION_TEST_CHROMIUM:-0}" = 1 ]; then
  python3 tests/validate_project_drop_ui_v2071221.py .
fi
printf '%s\n' 'PASS: V2071221 project drop UI regression suite'
