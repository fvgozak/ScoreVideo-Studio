#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
for test in test_bit_removal_v20710.cjs test_performance_diagnostics_v2079.cjs test_impact_events_v2078.cjs test_impact_picker_v2077.cjs test_impact_settings_v2076.cjs test_impact_shake_v20531.cjs test_impact_preview_v2075.cjs test_impact_bit_v2074.cjs test_project_state_inventory.mjs test_project_state_roundtrip.mjs test_camera_raster_v20541.cjs test_gpu_composer_parity.js test_gpu_composer_glow.js test_bit_archive_v1.mjs test_score_editor_archive_v13.mjs; do
  node "tests/$test" .
done
python3 scripts/check_i18n.py
python3 scripts/build_pages_static.py
test ! -e dist/static/scoremotion-bit.js
test ! -e dist/static/scoremotion-bit.css
if grep -q 'scoremotion-bit' dist/index.html; then echo 'FAIL: BIT in deployment HTML'; exit 1; fi
echo 'PASS: V20710 regression suite and deployment build'
