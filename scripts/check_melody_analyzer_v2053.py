#!/usr/bin/env python3
"""Read-only preflight; no production changes."""
import argparse, pathlib, subprocess
p=argparse.ArgumentParser();p.add_argument('--dry-run',action='store_true');p.add_argument('root',nargs='?',default='.');a=p.parse_args();r=pathlib.Path(a.root)
for file in ['static/melody-highlight.js','static/cinematic/melody-analyzer-v2053.js','tools/melody-analyzer-v2053/index.html','tests/test_melody_analyzer_v2053.cjs']:
 assert (r/file).is_file(),file
for token in ['algorithmScores','inferVoices','pathScores','ScoreMelodyHighlight','function analyze(']:assert token in (r/'static/melody-highlight.js').read_text(),token
assert '__scoreVideoDebug' in (r/'static/app.js').read_text()
subprocess.run(['node','--check',str(r/'static/cinematic/melody-analyzer-v2053.js')],check=True)
print('PASS: V2053 preflight — read-only lab, existing melody engine available')
