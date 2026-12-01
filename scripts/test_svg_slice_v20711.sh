#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node --check static/gpu-composer.js
node --check static/offline-export.js
node --check static/cinematic/performance-diagnostics-v2079.js
node --input-type=module --check < static/offline/offline.js
sh scripts/test_bit_removal_v20710.sh
printf '%s\n' 'PASS: V20711 syntax and regression suite (optional real-browser SVG test: python3 tests/validate_svg_slice_v20711.py)'
