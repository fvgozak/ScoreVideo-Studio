#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
sh scripts/test_svg_slice_v20711.sh
for test in test_pipeline_v20712.mjs test_video_encode_queue.mjs test_encoder_packet_backpressure.mjs test_mp4_diagnostics.mjs test_mp4_final_phase.mjs test_direct_video_encoder.mjs test_gpu_export_cleanup.mjs; do
  node "tests/$test"
done
printf '%s\n' 'PASS: V20712 pipeline regression suite (optional Chromium parity: python3 tests/validate_svg_prefetch_v20712.py)'
