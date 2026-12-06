#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
sh scripts/test_svg_pipeline_fix_v2071661.sh
node tests/test_camera_raster_v20541.cjs .
printf '%s\n' 'PASS: V2071662 camera and renderer regressions; actual target GPU/MP4 inspection required'
