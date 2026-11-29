#!/usr/bin/env python3
import argparse, pathlib, sys
p=argparse.ArgumentParser();p.add_argument('--dry-run',action='store_true');p.add_argument('--root',default='.');args=p.parse_args();r=pathlib.Path(args.root)
files=['tools/cinematic-spacing-v203/index.html','tools/cinematic-spacing-v203/lab.js','tests/test_adaptive_spacing_v203.cjs','static/vendor/opensheetmusicdisplay.min.js']
missing=[f for f in files if not (r/f).is_file()]
if missing:sys.exit('FAIL: missing '+', '.join(missing))
s=(r/files[-1]).read_text();
if not all(x in s for x in ['WidthFactor','minimumStaffEntriesWidth','SVGMergeSingleChildGroups']):sys.exit('FAIL: OSMD native spacing/compact markers missing')
print('PASS: lab files and OSMD native width-factor markers present; no files changed')
