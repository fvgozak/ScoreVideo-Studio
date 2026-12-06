#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node --check static/pixi-fx.js
node tests/test_pixi_uniform_hotfix_v2071662.cjs .
node tests/test_light_settings.js
node tests/test_score_particles.mjs .
sh scripts/test_svg_camera_fix_v2071662.sh
