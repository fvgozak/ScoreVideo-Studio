"""Chromium UI + genuine ZIP and OPFS writes; render worker intentionally mocked."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import sys, re, json, shutil, threading
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
root=Path(sys.argv[1] if len(sys.argv)>1 else '.').resolve()
html=(root/'static/index.html').read_text();html=re.sub(r'<script\b[^>]*>[\s\S]*?</script>|<link\b[^>]*>','',html,flags=re.I)
css=(root/'static/batch-render-v20713.css').read_text();js=(root/'static/batch-render-v20713.js').read_text();archive=(root/'static/project-archive.js').read_text();messages=json.loads((root/'static/locales/ko.json').read_text())['messages']
worker='''<!doctype html><script>window.ScoreBatchWorkerV20713={async render(file,progress){if(!(file instanceof File))throw Error('wrong realm');parent.workerCalls.push('render:'+file.name);progress('rendering',40,'9:16 · 1080×1920 · 60 fps');await new Promise(r=>setTimeout(r,100));if(file.name.startsWith('fail'))throw Error('mock encode failure');return {file:new Blob(['test-video:'+file.name],{type:'video/mp4'}),metrics:{frames:60}};},cancel(){},async dispose(){parent.workerCalls.push('dispose');}};</script>'''
class Handler(BaseHTTPRequestHandler):
 def do_GET(self):
  body=worker if 'scoremotion-batch-worker' in self.path else html
  self.send_response(200);self.send_header('Content-Type','text/html; charset=utf-8');self.end_headers();self.wfile.write(body.encode())
 def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
 b=p.chromium.launch(headless=True,executable_path=shutil.which('chromium') or None,args=['--no-sandbox']);page=b.new_page(viewport={'width':1360,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto(f'http://127.0.0.1:{server.server_port}/');page.add_style_tag(content=css);page.add_script_tag(content=archive);page.add_script_tag(content=js)
 page.evaluate('''async messages=>{window.workerCalls=[];window.ScoreI18n={t:(k,v={})=>(messages[k]||k).replace(/\\{(\\w+)\\}/g,(_,x)=>v[x]??'')};const root=await navigator.storage.getDirectory();const dir=await root.getDirectoryHandle('batch-test',{create:true});window.testDir=dir;const file=await dir.getFileHandle('A (16x9).mp4',{create:true});const wr=await file.createWritable();await wr.write('preexisting');await wr.close();window.showDirectoryPicker=async()=>({name:'batch-test',entries:()=>dir.entries(),getFileHandle:(...a)=>dir.getFileHandle(...a),removeEntry:(...a)=>dir.removeEntry(...a),queryPermission:async()=> 'granted',requestPermission:async()=> 'granted'});ScoreBatchV20713.mount({blocked:()=>false,pauseEditor:()=>{}});}''',messages)
 page.locator('#openBatch20713').click();assert page.locator('#batchDialog20713').is_visible();assert page.locator('#batchStart20713').is_disabled();
 page.evaluate('''async()=>{const m={format:'scoremotion-project',schema_version:1,project_id:'a'.repeat(32),project_name:'test',assets:{entries:{m:{path:'assets/m.mid',byte_size:1,sha256:'a'.repeat(64)}},bindings:{midi:'m'}},settings:{controls:{aspectRatio:'16:9',resolution:'1920x1080',fps:'60'}},timeline:{}};const zip=await ScoreProjectArchive.build([{path:'project.json',json:m}]);const dt=new DataTransfer();for(const name of ['A (16x9).scoremotion','fail.scoremotion','B (9x16).scoremotion'])dt.items.add(new File([zip],name));dt.items.add(new File(['bad'],'bad.mid'));dt.items.add(new File(['bad'],'damaged.scoremotion'));const ev=new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true});document.getElementById('batchDrop20713').dispatchEvent(ev);if(!ev.defaultPrevented)throw Error('navigation not prevented');}''')
 page.wait_for_function('document.querySelectorAll("#batchList20713 li").length===3 && !document.getElementById("batchFolder20713").disabled');assert 'bad.mid' in page.locator('#batchNotice20713').inner_text();assert 'damaged.scoremotion' in page.locator('#batchNotice20713').inner_text()
 page.locator('#batchFolder20713').click();page.locator('#batchStart20713').click();page.wait_for_function('document.getElementById("batchClose20713").disabled===false && document.querySelectorAll("#batchList20713 .done").length===2',timeout=30000)
 result=page.evaluate('''async()=>{const files={};for await(const [name,h] of testDir.entries())files[name]=await (await h.getFile()).text();return {files,calls:workerCalls,frames:document.querySelectorAll('#batchFrame20713 iframe').length};}''')
 assert result['files']['A (16x9).mp4']=='preexisting',result
 assert result['files']['A (16x9) (2).mp4']=='test-video:A (16x9).scoremotion',result
 assert result['files']['B (9x16).mp4']=='test-video:B (9x16).scoremotion',result
 assert result['calls']==['render:A (16x9).scoremotion','dispose','render:fail.scoremotion','dispose','render:B (9x16).scoremotion','dispose'],result
 assert result['frames']==0 and not errors,(result,errors)
 assert page.locator('#batchList20713 .failed').count()==1
 page.locator('#batchRetry20713').click();assert page.locator('#batchList20713 .waiting').count()==1;assert page.locator('#batchList20713 .done').count()==2
 page.locator('#batchClose20713').click();assert not page.locator('#batchDialog20713').is_visible();b.close()
server.shutdown()
print('PASS: Chromium multi-file drop, wrong formats, corrupt ZIP, queue UI, iframe disposal, actual OPFS streaming, existing-file protection, failure retry (mock renderer)')
