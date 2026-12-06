#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node --check static/batch-render-v20713.js
node tests/test_adaptive_profile_v207166.cjs .
sh scripts/test_svg_optimization_v207165.sh
printf '%s\n' 'PASS: V207166 focused tests; real browser/GPU and visual inspection required'
