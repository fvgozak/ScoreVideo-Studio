#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
for f in static/app.js static/stage-runtime.js static/offline-export.js static/batch-render-v20713.js; do node --check "$f"; done
for f in static/offline/offline.js static/offline/direct-video-encoder.js; do node --input-type=module --check < "$f"; done
node tests/test_cross_platform_diagnostics_v207161.cjs .
node tests/test_batch_diagnostics_v207132.cjs .
node tests/test_batch_render_v20713.cjs .
node tests/test_direct_video_encoder.mjs .
node tests/test_project_archive_roundtrip.mjs .
node tests/test_gpu_export_cleanup.mjs .
python3 scripts/check_i18n.py
printf '%s\n' 'PASS: V207161 focused tests; real GPU/MP4 test required on target machines'
