#!/usr/bin/env python3
"""Read-only preflight. Unzip adds independent diagnostic files only."""
from pathlib import Path
import argparse, subprocess, sys
p=argparse.ArgumentParser();p.add_argument('--dry-run',action='store_true');p.add_argument('--root',default='.');a=p.parse_args();root=Path(a.root)
checks={'static/score-core.js':['SVGMergeSingleChildGroups=true;','this.measureStarts.push','scoreBeatToMidi(beat)','midiToAudio(midiSeconds)'], 'static/app.js':['window.__scoreVideoDebug=','getStage:()=>stage'], 'static/cinematic/musical-structure-v201.js':['ScoreCinematicV201']}
for name,anchors in checks.items():
 f=root/name
 if not f.is_file():sys.exit(f'BLOCKED: missing {name}')
 t=f.read_text(encoding='utf-8')
 for anchor in anchors:
  if anchor not in t:sys.exit(f'BLOCKED: {name}: missing {anchor}')
subprocess.run(['node','--check',str(root/'static/cinematic/musical-structure-v201.js')],check=True)
print('PASS: V1.5.1 source anchors and V2.0.1 diagnostic module. No files modified.')
