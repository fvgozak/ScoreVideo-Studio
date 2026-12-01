#!/usr/bin/env python3
"""Verify panel order without any third-party dependencies; optional real browser check."""
import argparse, re, shutil, json
from pathlib import Path
from html.parser import HTMLParser
p=argparse.ArgumentParser();p.add_argument('root',nargs='?',default='.');p.add_argument('--chromium',action='store_true');a=p.parse_args()
root=Path(a.root).resolve();html=(root/'static/index.html').read_text(encoding='utf-8')
class Tree(HTMLParser):
    def __init__(self):
        super().__init__(); self.stack=[];self.nodes=[]
    def handle_starttag(self,tag,attrs):
        node={'tag':tag,'attrs':dict(attrs),'parent':self.stack[-1] if self.stack else None,'children':[]};self.nodes.append(node)
        if node['parent'] is not None:node['parent']['children'].append(node)
        if tag not in {'area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr'}:self.stack.append(node)
    def handle_startendtag(self,tag,attrs):
        self.handle_starttag(tag,attrs)
        if self.stack and self.stack[-1]['tag']==tag:self.stack.pop()
    def handle_endtag(self,tag):
        for i in range(len(self.stack)-1,-1,-1):
            if self.stack[i]['tag']==tag:del self.stack[i:];break
    def one(self,key,value):
        nodes=[n for n in self.nodes if n['attrs'].get(key)==value];assert len(nodes)==1,(key,value,len(nodes));return nodes[0]
t=Tree();t.feed(html)
project=t.one('data-editor-panel','project');form=t.one('id','uploadForm');create=t.one('id','uploadButton');portable=t.one('class','panel portable-project-panel');setup=t.one('class','panel project-setup-options')
assert len(project['children'])==3 and all(x is y for x,y in zip(project['children'],[form['parent'],portable,setup]))
assert form['parent']['children'][-2:] == [form,t.one('id','demoButton')] and form['children'][-1] is create
for id in ('savePortableProject','savePortableCopy','openPortableProject','portableReplaceButton','portableReplaceInput','portableUndoReplace'):
    n=t.one('id',id)
    while n is not None and n is not portable:n=n['parent']
    assert n is portable,id
for id in ('scoreAlignmentPanel','performanceSyncPanel'):assert t.one('id',id)['parent'] is setup,id
help=t.one('class','compact-details file-help');assert help['parent'] is setup and 'open' not in help['attrs'];assert len([n for n in help['children'] if n['tag']=='p'])==3
assert t.one('id','openPortableProject')['attrs']['accept']=='.scoremotion'
print('PASS: upload -> save/open -> synchronization/demo, all controls and collapsed help preserved')
if a.chromium:
    from playwright.sync_api import sync_playwright
    styles=re.findall(r'<link\b[^>]*href="(/static/[^"?]+\.css)(?:\?[^" ]*)?"[^>]*>',html)
    markup=re.sub(r'<script\b[^>]*>[\s\S]*?</script>|<link\b[^>]*>','',html,flags=re.I)
    with sync_playwright() as p:
        exe=shutil.which('chromium') or shutil.which('chromium-browser')
        browser=p.chromium.launch(headless=True,**({'executable_path':exe} if exe else {}),args=['--no-sandbox'])
        page=browser.new_page(viewport={'width':1200,'height':1000});page.set_content(markup)
        for path in styles:
            css=root/path.lstrip('/')
            if not css.exists() and path.startswith('/static/cinematic/'):
                print('NOTE: unrelated cinematic stylesheet absent from fixture: '+path);continue
            page.add_style_tag(path=str(css))
        page.add_script_tag(path=str(root/'static/workspace-ui.js'))
        assert page.evaluate('!!window.ScoreWorkspaceUi'),'workspace script did not execute fully'
        for lang in ('ko','en','ja'):
            messages=json.loads((root/f'static/locales/{lang}.json').read_text())['messages']
            page.evaluate('''messages=>{for(const n of document.querySelectorAll('[data-i18n]'))if(messages[n.dataset.i18n])n.textContent=messages[n.dataset.i18n]}''',messages)
            page.evaluate('''()=>{const q=s=>document.querySelector(s),p=q('[data-editor-panel="project"]'),f=q('#uploadForm'),a=q('.portable-project-panel'),s=q('.project-setup-options'),c=q('#uploadButton'),h=a.querySelector('h2'),d=q('#scoreAlignmentPanel');if(f.parentElement.nextElementSibling!==a||a.nextElementSibling!==s||p.querySelectorAll('.file-help').length!==1)throw Error('DOM order');if(!(c.getBoundingClientRect().bottom<h.getBoundingClientRect().top&&h.getBoundingClientRect().top<d.getBoundingClientRect().top))throw Error('visual order');if(a.querySelector('#openPortableProject').form)throw Error('archive picker inside creation form');}''')
        page.add_script_tag(path=str(root/'static/file-drop-v207122.js'))
        page.evaluate('''()=>{const get=id=>document.getElementById(id);window.events=[];get('openPortableProject').addEventListener('change',e=>events.push(e.target.files[0].name));ScoreFileDropV207122.mount({get,blocked:()=>false});const zone=document.querySelector('[data-file-drop="openPortableProject"]');for(const name of ['ok.scoremotion','bad.mid']){const dt=new DataTransfer();dt.items.add(new File(['x'],name));zone.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));}if(events.join()!=='ok.scoremotion')throw Error('drop validation regression');}''')
        browser.close()
    print('PASS: actual Chromium layout after workspace initialization in ko/en/ja; valid and invalid drops')
