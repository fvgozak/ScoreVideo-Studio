#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node --check static/gpu-composer.js
node --input-type=module --check < static/offline/offline.js
node --check static/offline-export.js
node --check static/app.js
node --check static/batch-render-v20713.js
node tests/test_pipeline_diagnostics_v207163.cjs .
node tests/test_gpu_composer_parity.js
node tests/test_gpu_composer_glow.js
node tests/test_gpu_export_cleanup.mjs .
node tests/test_direct_video_encoder.mjs .
node tests/test_cross_platform_diagnostics_v207161.cjs .
node tests/test_batch_diagnostics_v207132.cjs .
node tests/test_encoder_benchmark_v207162.mjs .
node tests/test_project_state_inventory.mjs .
printf '%s\n' 'PASS: V207163 focused tests; actual GPU/MP4 verification required'
