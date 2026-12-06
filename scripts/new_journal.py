#!/usr/bin/env python3
"""Scaffold a multilingual draft without touching public output."""
import argparse, datetime, json, re
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent

def main():
 p=argparse.ArgumentParser();p.add_argument('--slug',required=True);p.add_argument('--category',choices=['composer','development','tutorial','design','release'],default='composer');p.add_argument('--author',default='Hemio');p.add_argument('--date',default=datetime.date.today().isoformat());a=p.parse_args()
 if not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*',a.slug):p.error('slug must be lowercase ASCII words separated by hyphens')
 try:date=datetime.date.fromisoformat(a.date).isoformat()
 except ValueError:p.error('date must be YYYY-MM-DD')
 if date!=a.date or not a.author.strip():p.error('invalid date or author')
 folder=ROOT/'journal/posts'/a.slug
 try:folder.mkdir(parents=False,exist_ok=False)
 except FileExistsError:p.error('post already exists: '+str(folder))
 (folder/'post.json').write_text(json.dumps({'schema_version':1,'slug':a.slug,'date':date,'author':a.author,'category':a.category,'tags':[],'status':'draft'},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
 for l in ('ko','en','ja'):(folder/f'{l}.md').write_text('---\ntitle: \ndescription: \n---\n\n',encoding='utf-8')
 print('PASS: draft created at '+str(folder.relative_to(ROOT)))
if __name__=='__main__':main()
