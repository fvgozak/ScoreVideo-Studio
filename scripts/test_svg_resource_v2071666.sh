#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node --check static/gpu-composer.js
node tests/test_svg_resource_audit_v2071666.cjs .
sh scripts/test_gpu_fast_path_v2071665.sh
printf '%s\n' 'PASS: V2071666 SVG resource diagnostics and regressions; real GPU/MP4 and performance still require target tests'
