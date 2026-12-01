#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node --check static/app.js
node --check static/local-projects.js
node --check static/staff-colors.js
node --check static/batch-render-v20713.js
node tests/test_batch_render_v20713.cjs .
node tests/test_project_archive_roundtrip.mjs .
node tests/test_gpu_export_cleanup.mjs .
python3 scripts/check_i18n.py
if [ "${SCOREMOTION_TEST_CHROMIUM:-0}" = 1 ]; then
  python3 tests/validate_batch_ui_v20713.py .
fi
if [ "${SCOREMOTION_TEST_OPFS:-0}" = 1 ]; then
  python3 tests/validate_batch_render_v20713.py .
fi
python3 scripts/build_pages_static.py
printf '%s\n' 'PASS: V20713 focused regression checks (full MP4 integration still requires real smoke test)'
