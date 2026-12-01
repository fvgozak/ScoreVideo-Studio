#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
python3 tests/test_project_panel_order_v2071222.py .
if [ "${SCOREMOTION_TEST_CHROMIUM:-0}" = 1 ]; then
  python3 tests/test_project_panel_order_v2071222.py . --chromium
fi
python3 scripts/check_i18n.py
printf '%s\n' 'PASS: V2071222 project panel order checks'
