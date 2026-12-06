#!/usr/bin/env python3
"""Check the current public pages and Pages build without installer payloads."""
import argparse
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parent.parent
BASE = 'https://scoremotion.pages.dev'


class Page(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.h1 = 0
        self.lang = None
        self.canonical = []
        self.links = []
        self.og_url = []
        self.og_image = []
        self.feed(source)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'html':
            self.lang = a.get('lang')
        elif tag == 'h1':
            self.h1 += 1
        elif tag == 'link' and a.get('rel') == 'canonical':
            self.canonical.append(a.get('href'))
        elif tag == 'meta' and a.get('property') == 'og:url':
            self.og_url.append(a.get('content'))
        elif tag == 'meta' and a.get('property') == 'og:image':
            self.og_image.append(a.get('content'))
        elif tag == 'a' and a.get('href'):
            self.links.append(a['href'])


def check(dist=False):
    pages = sorted((ROOT / 'site').rglob('index.html'))
    assert pages, 'No public pages'
    routes = {'/'}
    for path in pages:
        route = '/' + path.relative_to(ROOT / 'site').parent.as_posix() + '/'
        routes.add(route)
        page = Page(path.read_text(encoding='utf-8'))
        expected = BASE + route
        assert page.lang in ('en', 'ko', 'ja'), path
        assert page.h1 == 1, path
        assert page.canonical == [expected] and page.og_url == [expected], path
        assert len(page.og_image) == 1 and page.og_image[0].startswith(BASE + '/static/'), path
        for href in page.links:
            url = urlparse(href)
            if url.scheme or url.netloc or not url.path.startswith('/'):
                continue
            if url.path != '/' and url.path.endswith('/'):
                assert url.path in routes or (ROOT / 'site' / url.path.lstrip('/') / 'index.html').is_file(), (path, href)
        if dist:
            built = ROOT / 'dist' / route.lstrip('/') / 'index.html'
            assert built.read_bytes() == path.read_bytes(), built

    app = Page((ROOT / 'static/index.html').read_text(encoding='utf-8'))
    assert app.canonical == [BASE + '/'] and app.og_url == [BASE + '/']
    assert (ROOT / 'static/og/scoremotion-share-1200x630.png').is_file()
    sitemap = ET.parse(ROOT / 'seo/sitemap.xml').getroot()
    urls = [n.text for n in sitemap.findall('.//{*}loc')]
    assert len(urls) == len(set(urls)) and set(urls) == {BASE + route for route in routes}, 'Sitemap routes differ from pages'
    assert BASE + '/sitemap.xml' in (ROOT / 'seo/robots.txt').read_text()
    assert (ROOT / 'seo/google52f9fb7d8e20cbb0.html').is_file()
    if dist:
        for source, target in [('seo/robots.txt', 'dist/robots.txt'), ('seo/sitemap.xml', 'dist/sitemap.xml'),
                               ('seo/google52f9fb7d8e20cbb0.html', 'dist/google52f9fb7d8e20cbb0.html'),
                               ('static/index.html', 'dist/index.html')]:
            assert (ROOT / source).read_bytes() == (ROOT / target).read_bytes(), target
    print(f'PASS: {len(pages)} public pages, SEO routes and links' + (', Pages build' if dist else ''))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--dist', action='store_true')
    check(parser.parse_args().dist)
