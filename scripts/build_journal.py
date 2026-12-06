#!/usr/bin/env python3
"""Generate public journal HTML; source content lives outside the deployment tree."""
import argparse, datetime as dt, hashlib, html, json, os, re, tempfile
from pathlib import Path
from xml.etree import ElementTree as ET
from markdown_it import MarkdownIt
ROOT=Path(__file__).resolve().parent.parent
BASE='https://scoremotion.pages.dev'; LANGS=('en','ko','ja'); NS='http://www.sitemaps.org/schemas/sitemap/0.9'
ET.register_namespace('',NS)
MARK='<!-- ScoreMotion journal v207152 -->'; STATE='journal/.generated.json'
SLUG=re.compile(r'[a-z0-9]+(?:-[a-z0-9]+)*\Z'); COVER=re.compile(r'cover\.(png|jpg|jpeg|webp)\Z')
LABELS={'en':('Latest entries','Read the article','No published entries yet','Journal'), 'ko':('최근 글','글 읽기','아직 발행된 글이 없습니다','저널'), 'ja':('最新の記事','記事を読む','公開された記事はまだありません','ジャーナル')}
CATS={'composer':('Composer’s journal','작곡가 이야기','作曲家の記録'),'development':('Development','개발 기록','開発記録'),'tutorial':('Tutorial','튜토리얼','チュートリアル'),'design':('Design','디자인','デザイン'),'release':('Release notes','업데이트','リリースノート')}
LOCALE={'en':'en_US','ko':'ko_KR','ja':'ja_JP'}
MD=MarkdownIt('commonmark',{'html':False}).enable('table').enable('strikethrough')
def fail(s): raise ValueError(s)
def esc(s):return html.escape(str(s),quote=True)
def sha(b):return hashlib.sha256(b).hexdigest()
def read(root,r):
 p=root/r
 return p.read_bytes() if p.is_file() else None
def write(root,r,b):
 p=root/r
 if b is None:p.unlink(missing_ok=True);return
 p.parent.mkdir(parents=True,exist_ok=True)
 with tempfile.NamedTemporaryFile(dir=p.parent,delete=False) as f:f.write(b);tmp=Path(f.name)
 try:tmp.chmod(0o644);os.replace(tmp,p)
 finally:tmp.unlink(missing_ok=True)
def jbytes(v):return (json.dumps(v,ensure_ascii=False,indent=2,sort_keys=True)+'\n').encode()
def url(l,slug=None):return ('' if l=='en' else '/'+l)+'/blog/'+(slug+'/' if slug else '')
def rel(l,slug=None):return 'site'+url(l,slug)+'index.html'
def managed(r):return bool(re.fullmatch(r'site/(?:ko/|ja/)?blog/(?:[a-z0-9]+(?:-[a-z0-9]+)*/)?index\.html',r) or re.fullmatch(r'static/journal-media/[a-z0-9]+(?:-[a-z0-9]+)*/cover\.(?:png|jpg|jpeg|webp)',r))
def markdown(p):
 s=p.read_text(encoding='utf-8');parts=s.split('\n---\n',1)
 if len(parts)!=2 or not parts[0].startswith('---\n'):fail(f'{p}: expected --- metadata ---')
 fields={}
 for line in parts[0].splitlines()[1:]:
  k,sep,v=line.partition(':');v=v.strip()
  if not sep or k not in ('title','description','seo_title') or k in fields or not v:fail(f'{p}: invalid metadata line {line!r}')
  if v.startswith('"'):v=json.loads(v)
  if not isinstance(v,str) or not v.strip():fail(f'{p}: invalid {k}')
  fields[k]=v
 if not all(fields.get(k) for k in ('title','description')) or not parts[1].strip():fail(f'{p}: missing title, description or body')
 tokens=MD.parse(parts[1]);
 if any(t.type=='heading_open' and t.tag=='h1' for t in tokens):fail(f'{p}: use ## headings (title is H1)')
 fields['body']=MD.render(parts[1]);return fields

def posts(root):
 found=[];seen=set()
 for folder in sorted((root/'journal/posts').iterdir()):
  if not folder.is_dir() or folder.name.startswith('.'):continue
  p=folder/'post.json'
  if not p.is_file():fail(f'missing {p}')
  m=json.loads(p.read_text(encoding='utf-8')); slug=m.get('slug'); status=m.get('status')
  if m.get('schema_version')!=1 or not isinstance(slug,str) or not SLUG.fullmatch(slug) or slug in seen or folder.name!=slug:fail(f'invalid or duplicate slug: {p}')
  seen.add(slug)
  if status not in ('draft','published'):fail(f'invalid status: {p}')
  if status=='draft':continue
  date=m.get('date');author=m.get('author');category=m.get('category');tags=m.get('tags',[])
  if date is None and slug!='why-scoremotion':fail(f'publication date required: {p}')
  if date is not None and (not isinstance(date,str) or dt.date.fromisoformat(date).isoformat()!=date):fail(f'invalid date: {p}')
  if not isinstance(author,str) or not author.strip() or category not in CATS or not isinstance(tags,list) or not all(isinstance(t,str) and t.strip() for t in tags):fail(f'invalid author/category/tags: {p}')
  text={l:markdown(folder/f'{l}.md') for l in LANGS}
  cover=m.get('cover');asset=None
  if cover is not None:
   if not isinstance(cover,str) or not COVER.fullmatch(cover):fail(f'invalid cover filename: {p}')
   b=(folder/cover).read_bytes()
   if not b or len(b)>5*1024*1024:fail(f'cover must be 1 byte–5 MiB: {p}')
   if not (cover.endswith('.png') and b.startswith(b'\x89PNG\r\n\x1a\n') or cover.endswith(('.jpg','.jpeg')) and b.startswith(b'\xff\xd8\xff') or cover.endswith('.webp') and b[:4]==b'RIFF' and b[8:12]==b'WEBP'):fail(f'cover signature does not match extension: {p}')
   asset=(f'static/journal-media/{slug}/{cover}',b)
  found.append((m,text,asset))
 # Existing About pages link directly to this legacy article; keep the route available.
 if not any(m['slug']=='why-scoremotion' for m,_,_ in found):fail('why-scoremotion must remain published (linked by existing About pages)')
 return sorted(found,key=lambda x:(x[0].get('date') or '',x[0]['slug']),reverse=True)
def image(asset):return '/'+asset[0] if asset else '/static/og/scoremotion-share-1200x630.png'
def head(l,m,t,asset):
 slug=m['slug']; u=BASE+url(l,slug); title=t.get('seo_title',t['title'])+' | ScoreMotion';desc=t['description'];im=BASE+image(asset)
 schema={'@context':'https://schema.org','@type':'BlogPosting','headline':t['title'],'description':desc,'url':u,'mainEntityOfPage':u,'inLanguage':l,'image':im,'author':{'@type':'Organization' if m['author']=='ScoreMotion' else 'Person','name':m['author']},'publisher':{'@type':'Organization','name':'ScoreMotion'},'keywords':m.get('tags',[])}
 if m.get('date'):schema['datePublished']=m['date']
 def meta(k,v,prop=False):return f'<meta {"property" if prop else "name"}="{esc(k)}" content="{esc(v)}">'
 h=['<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',f'<title>{esc(title)}</title>',meta('description',desc),f'<link rel="canonical" href="{u}">']
 for k,v in [('type','article'),('site_name','ScoreMotion'),('title',title),('description',desc),('url',u),('image',im),('image:alt',t['title']),('locale',LOCALE[l])]:h.append(meta('og:'+k,v,True))
 for other in LANGS:
  if other!=l:h.append(meta('og:locale:alternate',LOCALE[other],True))
 if not asset:h.extend([meta('og:image:width','1200',True),meta('og:image:height','630',True)])
 if m.get('date'):h.append(meta('article:published_time',m['date'],True))
 for k,v in [('card','summary_large_image'),('title',title),('description',desc),('image',im),('image:alt',t['title'])]:h.append(meta('twitter:'+k,v))
 for other in (*LANGS,'x-default'):h.append(f'<link rel="alternate" hreflang="{other}" href="{BASE+url("en" if other=="x-default" else other,slug)}">')
 h.append('<script type="application/ld+json">'+json.dumps(schema,ensure_ascii=False).replace('<','\\u003c').replace('>','\\u003e').replace('&','\\u0026')+'</script>')
 h.append('<link rel="stylesheet" href="/static/site-v207151.css"><link rel="stylesheet" href="/static/journal-v207152.css">');return '\n'.join(h)
def category(l,m):return CATS[m['category']][LANGS.index(l)]
def date_html(m):return f'<time datetime="{m["date"]}">{m["date"]}</time> · ' if m.get('date') else ''
def article(root,l,m,t,asset):
 template=json.loads((root/f'journal/templates/{l}/article.json').read_text());slug=m['slug'];header=template['header'].replace('/blog/why-scoremotion/','/blog/'+slug+'/')
 cover=f'<img class="journal-cover" src="{image(asset)}" alt="{esc(t["title"])}">' if asset else ''
 body=f'<main class="container" id="main"><section class="page-hero"><a class="eyebrow" href="{url(l)}">← {esc(LABELS[l][3])}</a><h1>{esc(t["title"])}</h1><p class="lead">{esc(t["description"])}</p><p class="journal-meta">{esc(category(l,m))} · {date_html(m)}{esc(m["author"])}</p></section><article class="section journal-body">{cover}{t["body"]}</article>{template["closing"]}</main>'
 return ('<!DOCTYPE html>\n'+MARK+f'\n<html lang="{l}"><head>{head(l,m,t,asset)}</head><body>{header}{body}{template["footer"]}</body></html>\n').encode()
def listing(root,l,entries):
 label,cta,empty,_=LABELS[l]; cards=[]
 for m,text,asset in entries:
  t=text[l];cover=f'<img class="journal-cover" src="{image(asset)}" alt="" loading="lazy">' if asset else ''
  cards.append(f'<a class="tile article" href="{url(l,m["slug"])}">{cover}<span class="eyebrow">{esc(category(l,m))} · {date_html(m)}{esc(m["author"])}</span><h3>{esc(t.get("seo_title",t["title"]))}</h3><p>{esc(t["description"])}</p><span class="arrow">{esc(cta)} →</span></a>')
 body=f'<section class="section"><h2>{label}</h2><div class="journal-list">'+(''.join(cards) if cards else f'<p>{empty}</p>')+'</div></section>'
 template=(root/f'journal/templates/{l}/index.html').read_text();
 if template.count('<!-- JOURNAL_ENTRIES -->')!=1:fail('invalid index template')
 return template.replace('<html ',MARK+'\n<html ',1).replace('</head>','<link rel="stylesheet" href="/static/journal-v207152.css"></head>',1).replace('<!-- JOURNAL_ENTRIES -->',body).encode()
def plan(root,initial=None):
 entries=posts(root);generated={}
 for l in LANGS:
  generated[rel(l)]=listing(root,l,entries)
  for m,text,asset in entries:
   generated[rel(l,m['slug'])]=article(root,l,m,text[l],asset)
   if asset:generated[asset[0]]=asset[1]
 old=json.loads((root/STATE).read_text()) if (root/STATE).exists() else (initial or {})
 for r,h in old.items():
  if not managed(r):fail('unsafe generated manifest path: '+r)
  b=read(root,r)
  if b is None or sha(b)!=h:fail('generated file changed/missing; edit Markdown instead: '+r)
 for r in generated:
  if r not in old and read(root,r) is not None:fail('refusing to overwrite unmanaged file: '+r)
 sitemap=ET.fromstring((root/'seo/sitemap.xml').read_bytes());q=lambda n:'{'+NS+'}'+n
 if sitemap.tag!=q('urlset'):fail('unexpected sitemap format')
 # Only replace URLs owned by the journal, preserving all other entries and metadata.
 owned={BASE+r[4:-10] for r in old if r.startswith('site/')}
 for node in list(sitemap):
  if node.findtext(q('loc')) in owned:sitemap.remove(node)
 existing=[n.findtext(q('loc')) for n in sitemap];
 if len(existing)!=len(set(existing)):fail('duplicate sitemap URL')
 for r in sorted(generated):
  if not r.startswith('site/'):continue
  u=BASE+r[4:-10]
  if u in existing:fail('unmanaged sitemap collision: '+u)
  ET.SubElement(ET.SubElement(sitemap,q('url')),q('loc')).text=u
 changes={**generated,**{r:None for r in old if r not in generated},'seo/sitemap.xml':ET.tostring(sitemap,encoding='utf-8',xml_declaration=True)+b'\n',STATE:jbytes({r:sha(b) for r,b in generated.items()})}
 return changes

def apply(root,changes):
 before={r:read(root,r) for r in changes}
 try:
  for r,b in changes.items():
   if before[r]!=b:write(root,r,b)
 except BaseException:
  for r,b in before.items():write(root,r,b)
  raise

def build(root=ROOT,check=False,initial=None):
 changes=plan(root,initial)
 if check:
  for r,b in changes.items():
   if read(root,r)!=b:fail('generated output outdated: '+r+'; run build_journal.py')
 else:apply(root,changes)
 print('PASS: journal '+('check' if check else 'build')+f' ({len([r for r in changes if r.startswith("site/") and changes[r] is not None])} pages)')
def prune_dist(root=ROOT):
 for l in LANGS:
  d=root/('dist'+url(l));
  if not d.is_dir():continue
  for f in d.glob('*/index.html'):
   relative=f.relative_to(root/'dist').as_posix(); src=root/'site'/relative
   if not src.exists() and MARK.encode() in f.read_bytes():
    f.unlink()
    if not any(f.parent.iterdir()):f.parent.rmdir()
def check_dist(root=ROOT):
 build(root,check=True)
 state=json.loads((root/STATE).read_text())
 for r,h in state.items():
  target='dist/'+(r[5:] if r.startswith('site/') else r);b=read(root,target)
  if b is None or sha(b)!=h:fail('dist mismatch: '+target)
 for r in ('sitemap.xml','robots.txt','google52f9fb7d8e20cbb0.html'):
  if read(root,'dist/'+r)!=read(root,'seo/'+r) or read(root,'seo/'+r) is None:fail('dist mismatch: '+r)
 for l in LANGS:
  for f in (root/('dist'+url(l))).glob('*/index.html'):
   if MARK.encode() in f.read_bytes() and not (root/'site'/f.relative_to(root/'dist')).is_file():fail('stale dist journal page: '+str(f))
 print('PASS: journal static distribution and crawler files')
def main():
 p=argparse.ArgumentParser();g=p.add_mutually_exclusive_group();g.add_argument('--check',action='store_true');g.add_argument('--dist',action='store_true');a=p.parse_args()
 try:
  if a.dist:check_dist()
  else:build(check=a.check)
 except (ValueError,OSError,KeyError,TypeError) as e:raise SystemExit('FAIL: '+str(e))
if __name__=='__main__':main()
