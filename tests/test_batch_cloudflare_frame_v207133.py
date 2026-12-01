#!/usr/bin/env python3
"""Installer regression and installed policy check; no network or deployment."""
import subprocess, tempfile, shutil, sys, re
from pathlib import Path
root=Path(__file__).resolve().parent.parent
script='scripts/configure_batch_cloudflare_frame_v207133.py'
template=(root/'deployment/cloudflare/_headers').read_text()
assert re.findall(r'(?im)^\s*X-Frame-Options\s*:\s*(\w+)\s*$',template)==['SAMEORIGIN'], 'Expected versioned SAMEORIGIN'
policy=(root/'dist/_headers').read_text()
assert re.findall(r'(?im)^\s*X-Frame-Options\s*:\s*(\w+)\s*$',policy)==['SAMEORIGIN'], 'Expected SAMEORIGIN'
assert not re.search(r'(?i)\bframe-ancestors\b',policy),'Review CSP separately'
with tempfile.TemporaryDirectory() as td:
 r=Path(td);(r/'scripts').mkdir();(r/'static').mkdir();(r/'dist').mkdir();shutil.copy2(root/script,r/script)
 (r/'static/batch-render-v20713.js').write_text('// fixture');(r/'scripts/build_pages_static.py').write_text('# fixture')
 f=r/'dist/_headers';old=b'/*\r\n  X-Content-Type-Options: nosniff\r\n  X-Frame-Options: DENY\r\n  Cache-Control: no-cache\r\n';f.write_bytes(old)
 def call(*args,ok=True):
  result=subprocess.run([sys.executable,str(r/script),*args],capture_output=True,text=True);assert (result.returncode==0)==ok,result.stdout+result.stderr
 call('--dry-run');assert f.read_bytes()==old;assert not (r/'artifacts').exists()
 call();assert f.read_bytes()==old.replace(b'DENY',b'SAMEORIGIN');call();call('--rollback');assert f.read_bytes()==old
 f.write_bytes(old+b'  X-Frame-Options: DENY\r\n');call('--dry-run',ok=False)
 f.write_bytes(old+b"  Content-Security-Policy: frame-ancestors 'none'\r\n");call('--dry-run',ok=False)
with tempfile.TemporaryDirectory() as td:
 r=Path(td);(r/'scripts').mkdir();(r/'static').mkdir();(r/'examples').mkdir();(r/'deployment/cloudflare').mkdir(parents=True)
 shutil.copy2(root/'scripts/build_pages_static.py',r/'scripts/build_pages_static.py')
 shutil.copy2(root/'deployment/cloudflare/_headers',r/'deployment/cloudflare/_headers')
 (r/'static/index.html').write_text('<html></html>')
 (r/'examples/manifest.json').write_text('{"examples":[]}')
 subprocess.run([sys.executable,str(r/'scripts/build_pages_static.py')],check=True,capture_output=True)
 assert (r/'dist/_headers').read_text()==template
print('PASS: installed policy, dry-run, minimal byte change, idempotence, rollback, conflicting headers and CSP rejection')
