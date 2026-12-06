#!/usr/bin/env python3
"""Build the entirely static Cloudflare Pages distribution.

Replaces managed static/example assets. Existing root-level deployment files
are retained; a fresh build gets the versioned Pages headers.
"""
from pathlib import Path
import json
import re
import shutil

root = Path(__file__).resolve().parent.parent
source = root / 'static'
dest = root / 'dist'
# ScoreMotion journal v207152
from build_journal import build as build_public_journal, prune_dist as prune_journal_dist
build_public_journal(root)
headers = root / 'deployment' / 'cloudflare' / '_headers'
if not (source / 'index.html').is_file():
    raise SystemExit('Missing static/index.html')
dest.mkdir(exist_ok=True)
if not (dest / '_headers').exists():
    shutil.copy2(headers, dest / '_headers')
if (dest / 'static').exists():
    shutil.rmtree(dest / 'static')
shutil.copytree(source, dest / 'static')
shutil.copy2(source / 'index.html', dest / 'index.html')
manifest = root / 'examples' / 'manifest.json'
config = json.loads(manifest.read_text(encoding='utf-8'))
if (dest / 'examples').exists():
    shutil.rmtree(dest / 'examples')
(dest / 'examples').mkdir(exist_ok=True)
shutil.copy2(manifest, dest / 'examples' / 'manifest.json')
for example in config['examples']:
    item_id = example['id']
    if not re.fullmatch(r'[A-Za-z0-9_-]+', item_id):
        raise ValueError('Unsafe example id')
    target = dest / 'examples' / item_id
    target.mkdir(exist_ok=True)
    for kind in ('score', 'midi'):
        filename = example[kind]
        if not re.fullmatch(r'[A-Za-z0-9_.-]+', filename) or filename.startswith('.') or '..' in filename:
            raise ValueError('Unsafe example asset name')
        shutil.copy2(root / 'examples' / item_id / filename, target / filename)
# ScoreMotion SEO v20714: copy public crawler files
for filename in ('robots.txt', 'sitemap.xml'):
    shutil.copy2(root / 'seo' / filename, dest / filename)
# ScoreMotion public site v20715
for public_dir in ('about', 'features', 'guide', 'blog', 'ko', 'ja'):
    public_source = root / 'site' / public_dir
    for public_page in public_source.rglob('index.html'):
        public_target = dest / public_dir / public_page.relative_to(public_source)
        public_target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(public_page, public_target)
shutil.copy2(root / 'seo' / 'google52f9fb7d8e20cbb0.html', dest / 'google52f9fb7d8e20cbb0.html')
prune_journal_dist(root)
print(f'Static Pages build complete: {dest}')
