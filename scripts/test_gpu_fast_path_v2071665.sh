#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node --check static/dynamic-fx/renderer.js
node --check static/offline/offline.js
node --check static/gpu-composer.js
node tests/test_gpu_fast_path_v2071665.mjs .
node tests/test_dynamic_aurora_visible_range.mjs
node tests/test_dynamic_fx_module_import_v181.mjs
node tests/test_dynamic_portrait_fall.mjs
node tests/test_boundary_light.mjs
sh scripts/test_pixi_uniform_hotfix_v2071662.sh
node tests/test_project_state_roundtrip.mjs .
printf '%s\n' 'PASS: V2071665 focused/regression tests; target GPU and MP4 quality require actual browser verification'
