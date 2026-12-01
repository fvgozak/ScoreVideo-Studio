#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node --check static/batch-render-v20713.js
python3 scripts/build_pages_static.py
python3 tests/test_batch_cloudflare_frame_v207133.py
printf '%s\n' 'PASS: static build retained SAMEORIGIN; no deployment performed'
