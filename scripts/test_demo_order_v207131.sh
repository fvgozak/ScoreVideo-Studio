#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
python3 tests/test_demo_order_v207131.py .
python3 scripts/check_i18n.py
python3 scripts/build_pages_static.py
