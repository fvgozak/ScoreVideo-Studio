#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node --check static/encoder-benchmark-v207162.mjs
node --check static/encoder-benchmark-ui-v207162.mjs
node --check static/batch-render-v20713.js
node tests/test_encoder_benchmark_v207162.mjs .
node tests/test_cross_platform_diagnostics_v207161.cjs .
node tests/test_batch_diagnostics_v207132.cjs .
node tests/test_batch_render_v20713.cjs .
node tests/test_direct_video_encoder.mjs .
python3 scripts/check_i18n.py
printf '%s\n' 'PASS: V207162 focused tests; real target GPU benchmark still required'
