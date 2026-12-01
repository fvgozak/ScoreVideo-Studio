#!/usr/bin/env python3
import sys, re, importlib.util
from pathlib import Path
from html.parser import HTMLParser
root=Path(sys.argv[1] if len(sys.argv)>1 else '.').resolve()
spec=importlib.util.spec_from_file_location('installer',root/'scripts/install_demo_order_v207131.py');mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
s=(root/'static/index.html').read_bytes().decode();assert mod.transform(s)==s,'not installed or wrong order'
class Tree(HTMLParser):
    def __init__(self):super().__init__();self.stack=[];self.nodes=[]
    def handle_starttag(self,tag,attrs):
        n={'tag':tag,'attrs':dict(attrs),'parent':self.stack[-1] if self.stack else None,'children':[]};self.nodes.append(n)
        if n['parent'] is not None:n['parent']['children'].append(n)
        if tag not in {'area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr'}:self.stack.append(n)
    def handle_startendtag(self,tag,attrs):
        self.handle_starttag(tag,attrs)
        if self.stack and self.stack[-1]['tag']==tag:self.stack.pop()
    def handle_endtag(self,tag):
        for i in range(len(self.stack)-1,-1,-1):
            if self.stack[i]['tag']==tag:del self.stack[i:];break
    def one(self,k,v):
        nodes=[n for n in self.nodes if n['attrs'].get(k)==v];assert len(nodes)==1,(k,v);return nodes[0]
t=Tree();t.feed(s);f=t.one('id','uploadForm');c=t.one('id','uploadButton');d=t.one('id','demoButton');p=t.one('class','panel portable-project-panel');setup=t.one('class','panel project-setup-options')
assert c['parent'] is f and f['children'][-1] is c
assert d['parent'] is f['parent'] and f['parent']['children'][-2] is f and f['parent']['children'][-1] is d
assert d['attrs']['type']=='button' and t.one('id','demoButtonTitle')['parent'] is d
assert p['parent'] is f['parent']['parent'];assert p['parent']['children'][1] is p and p['parent']['children'][2] is setup
assert t.one('id','scoreAlignmentPanel')['parent'] is setup and t.one('class','compact-details file-help')['parent'] is setup
assert t.one('id','openPortableProject')['attrs']['accept']=='.scoremotion'
if 'batch-render-v20713.js' in s: t.one('id','openBatch20713');t.one('id','batchDialog20713')
backup=root/'artifacts/demo-order-v207131-backup/index.html'
if backup.exists():assert mod.transform(backup.read_bytes().decode())==s,'unexpected changes beyond button movement'
print('PASS: create -> demo -> save/open -> sync; existing controls and optional batch UI preserved')
