#!/usr/bin/env python3
"""Regression tests in isolated temporary directory; never change real posts."""
import json, shutil, tempfile, subprocess, sys
from pathlib import Path
from xml.etree import ElementTree as ET
import build_journal as j
ROOT=j.ROOT
with tempfile.TemporaryDirectory() as tmp:
 r=Path(tmp);shutil.copytree(ROOT/'journal',r/'journal');shutil.copytree(ROOT/'seo',r/'seo')
 state=json.loads((ROOT/j.STATE).read_text())
 for path in state:j.write(r,path,(ROOT/path).read_bytes())
 # Use current user posts as a baseline, add an isolated fixture.
 slug='journal-regression-fixture'
 while (r/'journal/posts'/slug).exists():slug+='-x'
 p=r/'journal/posts'/slug;p.mkdir()
 meta={'schema_version':1,'slug':slug,'date':'2099-12-31','author':'Test','category':'development','tags':['test'],'status':'draft'}
 def save(): (p/'post.json').write_text(json.dumps(meta))
 def snapshot():return {f.relative_to(r).as_posix():f.read_bytes() for f in r.rglob('*') if f.is_file() and ('/site/' in str(f) or f.name in ('sitemap.xml','.generated.json'))}
 save();before=snapshot();j.build(r);assert snapshot()==before,'draft changed public output'
 meta['status']='published';save()
 for l in ('en','ko'):(p/f'{l}.md').write_text('---\ntitle: Test '+l+'\ndescription: Test & <description>\n---\n\n## Heading\n\n**Bold**\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n```python\nprint(1)\n```\n\n<script>alert(1)</script>\n\n[unsafe](javascript:alert%281%29)\n')
 try:j.build(r);raise AssertionError('missing translation accepted')
 except FileNotFoundError:pass
 assert snapshot()==before,'partial publication'
 shutil.copyfile(p/'en.md',p/'ja.md');j.build(r);j.build(r,check=True)
 for l in j.LANGS:
  page=(r/j.rel(l,slug)).read_text();idx=(r/j.rel(l)).read_text()
  assert '<table>' in page and '<strong>Bold</strong>' in page and '<pre><code class="language-python">' in page
  assert '<script>alert(1)</script>' not in page and 'href="javascript:' not in page
  assert 'BlogPosting' in page and 'href="'+j.BASE+j.url(l,slug)+'"' in page
  for other in j.LANGS:assert j.BASE+j.url(other,slug) in page
  assert j.url(l,slug) in idx and j.BASE+j.url(l,slug) in (r/'seo/sitemap.xml').read_text()
  j.write(r,'dist'+j.url(l,slug)+'index.html',page.encode())
 meta['status']='draft';save();j.build(r);j.prune_dist(r)
 for l in j.LANGS:
  assert not (r/j.rel(l,slug)).exists() and not (r/('dist'+j.url(l,slug)+'index.html')).exists()
  assert j.url(l,slug) not in (r/j.rel(l)).read_text() and j.BASE+j.url(l,slug) not in (r/'seo/sitemap.xml').read_text()
 assert snapshot()==before,'unpublish did not restore baseline'
 # A manual edit to an owned artifact must fail closed.
 rel=j.rel('en');j.write(r,rel,(r/rel).read_bytes()+b'<!-- manual edit -->')
 try:j.build(r);raise AssertionError('manual edit overwritten')
 except ValueError as e:assert 'changed/missing' in str(e)
 print('PASS: drafts, atomic validation, 3 languages, Markdown, HTML safety, SEO, unpublish and stale dist pruning, manual edit guard')
