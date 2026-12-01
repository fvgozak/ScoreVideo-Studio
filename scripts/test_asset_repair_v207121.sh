#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
for file in app.js local-projects.js project-io.js; do node --check "static/$file"; done
for test in test_asset_replacement_v207121.mjs test_project_state_inventory.mjs test_project_state_roundtrip.mjs test_project_archive_roundtrip.mjs test_project_palette_archive_v32.mjs test_project_audio_optional_musicxml.mjs test_performance_local_archive_v12.mjs test_performance_sync_archive_v1.mjs test_palette_photo_preservation_v17.mjs; do node "tests/$test" .; done
python3 scripts/check_i18n.py
python3 scripts/build_pages_static.py
printf '%s\n' 'PASS: V207121 focused regressions, i18n and static build'
