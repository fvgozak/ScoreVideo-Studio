#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node tests/test_svg_pipeline_fix_v2071661.cjs .
sh scripts/test_adaptive_profile_v207166.sh
printf '%s\n' 'PASS: V2071661 focused and regression tests; actual browser/GPU and visual inspection required'
