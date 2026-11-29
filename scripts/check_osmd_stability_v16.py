#!/usr/bin/env python3
"""Read-only prerequisites check; unzip adds only diagnostic files."""
from pathlib import Path
import argparse, subprocess, sys
p=argparse.ArgumentParser();p.add_argument('--dry-run',action='store_true');p.add_argument('--root',default='.')
a=p.parse_args();root=Path(a.root)
checks={'static/app.js':['window.__scoreVideoDebug=','render-ui-active','exportButton'], 'static/score-core.js':['SVGMergeSingleChildGroups=true;'], 'static/offline/offline.js':['window.__offlineLastMetrics=result','window.__offlineLastProgress=window.__offlineProgress'], 'static/engraving-preview-perf-v16.js':['resetMetrics','report'], 'static/index.html':['id="exportButton"'], 'static/osmd-stability-v16.js':['ScoreStabilityV16']}
for path,anchors in checks.items():
 f=root/path
 if not f.is_file():sys.exit(f'BLOCKED: missing {path}')
 t=f.read_text(encoding='utf-8')
 for anchor in anchors:
  if anchor not in t:sys.exit(f'BLOCKED: {path}: missing {anchor}')
subprocess.run(['node','--check',str(root/'static/osmd-stability-v16.js')],check=True)
print('PASS: V1.5.1 compact SVG and existing diagnostic API anchors; JavaScript syntax')
print('Read-only check: no existing application files modified. Use console import to activate.')
