#!/usr/bin/env python3
"""Allow same-origin frames in the deployed Pages headers, preserving other headers."""
import argparse, hashlib, json, os, re, tempfile
from pathlib import Path
p=argparse.ArgumentParser(); g=p.add_mutually_exclusive_group();g.add_argument('--dry-run',action='store_true');g.add_argument('--rollback',action='store_true');a=p.parse_args()
root=Path(__file__).resolve().parent.parent
f=root/'dist/_headers'; backup=root/'artifacts/batch-cloudflare-frame-v207133-backup'; original=backup/'_headers'; manifest=backup/'manifest.json'
def fail(msg):raise SystemExit('FAIL: '+msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def atomic(path,data):
 path.parent.mkdir(parents=True,exist_ok=True)
 mode=path.stat().st_mode & 0o777 if path.exists() else 0o644
 with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as out:out.write(data);tmp=Path(out.name)
 try:tmp.chmod(mode);os.replace(tmp,path)
 finally:tmp.unlink(missing_ok=True)
if not f.is_file():fail('dist/_headers not found; restore deployment header file before proceeding')
old=f.read_bytes()
if a.rollback:
 if not manifest.is_file() or not original.is_file():fail('backup not found')
 m=json.loads(manifest.read_text()); saved=original.read_bytes()
 if sha(saved)!=m['before'] or sha(old) not in (m['before'],m['after']):fail('headers or backup changed; refusing rollback')
 atomic(f,saved);manifest.unlink();original.unlink();backup.rmdir();print('PASS: original headers restored');raise SystemExit(0)
if not (root/'static/batch-render-v20713.js').is_file():fail('batch module missing')
if not (root/'scripts/build_pages_static.py').is_file():fail('Pages build script missing')
# Do not guess around multiple policies, route overrides or incompatible CSP.
text=old.decode('utf-8'); lines=text.splitlines(); active=[(i,l) for i,l in enumerate(lines) if re.match(r'^\s*X-Frame-Options\s*:',l,re.I)]
if len(active)!=1:fail('expected exactly one X-Frame-Options header; review policies manually')
i,line=active[0]; route=next((l.strip() for l in reversed(lines[:i]) if l.strip() and not l[0].isspace() and not l.startswith('#')),None)
if route!='/*':fail('expected X-Frame-Options under /*')
if re.search(r'(?i)\bframe-ancestors\b',text):fail('CSP frame-ancestors present; review separately')
if not re.fullmatch(r'\s*X-Frame-Options\s*:\s*(DENY|SAMEORIGIN)\s*',line,re.I):fail('unexpected framing policy')
if re.search(r'(?i)SAMEORIGIN\s*$',line):
 print('PASS: SAMEORIGIN already configured; no changes');raise SystemExit(0)
new,n=re.subn(rb'(?im)^([ \t]*X-Frame-Options[ \t]*:[ \t]*)DENY([ \t]*\r?)$',rb'\g<1>SAMEORIGIN\g<2>',old)
if n!=1:fail('header replacement is ambiguous')
if manifest.exists() or original.exists():fail('existing backup; use rollback or inspect manually')
if a.dry_run:print('PASS: preflight; only dist/_headers X-Frame-Options DENY -> SAMEORIGIN; no writes');raise SystemExit(0)
backup.mkdir(parents=True,exist_ok=True)
try:
 atomic(original,old);atomic(manifest,json.dumps({'before':sha(old),'after':sha(new)},indent=2).encode());atomic(f,new)
except BaseException:
 if f.read_bytes()!=old:atomic(f,old)
 original.unlink(missing_ok=True);manifest.unlink(missing_ok=True);raise
print('PASS: same-origin framing enabled; external framing remains blocked; no deployment performed')
