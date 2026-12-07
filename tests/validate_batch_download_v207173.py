"""Real Chromium download and UI integration, simulated renderer; no GPU required."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import sys,re,json,shutil
root=Path(sys.argv[1] if len(sys.argv)>1 else '.').resolve()
html=re.sub(r'<script\b[^>]*>[\s\S]*?</script>|<link\b[^>]*>','',(root/'static/index.html').read_text(),flags=re.I)
fixture=(root/'tests/test_comprehensive_diagnostic_v207171.cjs').read_text().split('const MiB=')[1].split('async function diagnostic(')[0]
worker='''<!doctype html><script>window.ScoreBatchWorkerV20713={async render(file,progress,sec,mode,direct,svg,options){parent.calls.push([file.name,sec]);progress('rendering',90);if(file.name.startsWith('fail'))throw Error('mock failure');const o=options?Object.fromEntries([...Object.keys(parent.testBase),...(Object.hasOwn(options,'spatial')?['spatial']:[])].map(k=>[k,options[k]])):parent.testBase;const m=parent.testMetric(o,sec||5,!sec);if(!options&&sec){m.benchmark={audioIncluded:false};m.pipelineDiagnostics.mode=mode||'baseline';}return {file:new File(['video:'+file.name],file.name+'.mp4',{type:'video/mp4'}),metrics:m};},dispose:async()=>{parent.released++;},cancel(){}};</script>'''
add='''async names=>{const m={format:'scoremotion-project',schema_version:1,project_id:'a'.repeat(32),project_name:'test',assets:{entries:{m:{path:'assets/m.mid',byte_size:1,sha256:'a'.repeat(64)}},bindings:{midi:'m'}},settings:{controls:{aspectRatio:'16:9',resolution:'2560x1440',fps:'60'}},timeline:{}};const zip=await ScoreProjectArchive.build([{path:'project.json',json:m}]);const dt=new DataTransfer();for(const n of names)dt.items.add(new File([zip],n));document.getElementById('batchDrop20713').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));}'''
with sync_playwright() as p:
 b=p.chromium.launch(headless=True,executable_path=shutil.which('chromium') or None,args=['--no-sandbox']);page=b.new_page(viewport={'width':1360,'height':900},accept_downloads=True);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content(html)
 page.evaluate('''worker=>{const values=new Map();Object.defineProperty(window,'localStorage',{value:{getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k),clear:()=>values.clear()}});const desc=Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype,'src');Object.defineProperty(HTMLIFrameElement.prototype,'src',{configurable:true,get:desc.get,set:function(url){this.srcdoc=worker;}});window.calls=[];window.released=0;window.writes={};window.perm='granted';window.showDirectoryPicker=async()=>({name:'Test folder',queryPermission:async()=>perm,requestPermission:async()=>perm,async *entries(){yield*Object.entries(writes)},async getFileHandle(n,{create=false}={}){if(!create&&!Object.hasOwn(writes,n))throw new DOMException('missing','NotFoundError');return {createWritable:async()=>new WritableStream({write(c){writes[n]=(writes[n]||'')+new TextDecoder().decode(c)}})}},removeEntry:async n=>{delete writes[n]}});}''',worker)
 page.add_style_tag(path=str(root/'static/batch-render-v20713.css'));page.add_script_tag(path=str(root/'static/project-archive.js'));page.add_script_tag(path=str(root/'static/batch-render-v20713.js'))
 page.add_script_tag(content='window.testBase=ScoreBatchV20713.BASE17;const MiB='+fixture+'\nwindow.testMetric=metric;')
 messages=json.loads((root/'static/locales/ko.json').read_text())['messages'];page.evaluate(r'''messages=>{window.ScoreI18n={t:(k,v={})=>(messages[k]||k).replace(/\{(\w+)\}/g,(_,x)=>v[x]??'')};ScoreBatchV20713.mount({blocked:()=>false,pauseEditor:()=>{}});}''',messages)
 page.locator('#openBatch20713').click();assert page.locator('#batchStart20713').is_disabled();assert '먼저' in page.locator('#batchStartHint207173').inner_text();assert '기본 다운로드' in page.locator('#batchFolderName20713').inner_text()
 def register(names):
  page.evaluate(add,names);page.wait_for_function('!document.getElementById("batchStart20713").disabled')
 def idle():page.wait_for_function('!document.getElementById("batchClose20713").disabled',timeout=30000)
 def check_download(d,content,name):
  assert d.suggested_filename==name,(d.suggested_filename,name);assert d.failure() is None;assert d.path().read_bytes()==content
 register(['A.scoremotion','fail.scoremotion','B.scoremotion']);assert page.locator('#batchAuto207164').is_enabled();assert page.locator('#batchBenchmark207161').is_enabled();assert page.locator('#batchSingleBenchmark207171').is_enabled()
 with page.expect_download(timeout=30000) as first:page.locator('#batchStart20713').click()
 check_download(first.value,b'video:A.scoremotion','A.mp4');idle();assert page.locator('#batchList20713 .done').count()==2;assert page.locator('#batchList20713 .failed').count()==1;assert page.evaluate('released')==3
 links=page.locator('#batchList20713 .batch-download-link');assert links.count()==2;assert page.evaluate('''async()=>Promise.all([...document.querySelectorAll('.batch-download-link')].map(async a=>await (await fetch(a.href)).text()))''')==['video:A.scoremotion','video:B.scoremotion']
 # Real manual re-download after worker release and all jobs complete.
 with page.expect_download(timeout=30000) as manual:links.last.click()
 check_download(manual.value,b'video:B.scoremotion','B.mp4');url=links.first.get_attribute('href');page.locator('#batchClear20713').click();assert page.evaluate('''async url=>{try{await fetch(url);return false}catch{return true}}''',url)
 # Explicit folder, denial, reset and direct writing; no folder is required.
 register(['C.scoremotion']);page.locator('#batchFolder20713').click();idle();assert 'Test folder' in page.locator('#batchFolderName20713').inner_text();assert page.locator('#batchDefault207173').is_visible();page.evaluate("perm='denied'");page.locator('#batchStart20713').click();idle();assert '폴더 쓰기 권한' in page.locator('#batchNotice20713').inner_text();assert page.locator('#batchStart20713').is_enabled();page.evaluate("perm='granted'");page.locator('#batchStart20713').click();idle();assert page.evaluate('writes')=={'C.mp4':'video:C.scoremotion'};assert page.locator('.batch-download-link').count()==0
 page.locator('#batchClear20713').click();page.locator('#batchDefault207173').click();assert '기본 다운로드' in page.locator('#batchFolderName20713').inner_text()
 # Legacy diagnostic output still works without a folder.
 register(['D.scoremotion']);page.locator('#batchDialog20713 details summary').first.click()
 with page.expect_download(timeout=30000) as diag:page.locator('#batchSingleBenchmark207171').click()
 check_download(diag.value,b'video:D.scoremotion','D (benchmark-10s).mp4');idle();assert page.locator('#batchList20713 .diagnosed').count()==1;page.locator('#batchClear20713').click()
 # Adaptive full export without a selected folder: MP4 and JSON download requests.
 register(['E.scoremotion']);downloads=[];page.on('download',lambda d:downloads.append(d));page.locator('#batchAuto207164').click();idle();page.wait_for_function('document.querySelectorAll(".batch-download-link").length===1');assert page.locator('#batchList20713 .done').count()==1;assert page.evaluate('calls.at(-1)')==['E.scoremotion',0];assert page.evaluate('''async()=>await (await fetch(document.querySelector('.batch-download-link').href)).text()''')=='video:E.scoremotion';assert 'JSON' in page.locator('#batchNotice20713').inner_text();assert not errors,errors
 # Inspect report via an explicit real download; browser automatic-download policy may vary.
 with page.expect_download(timeout=30000) as report:page.locator('#batchReport20713').click()
 data=json.loads(report.value.path().read_text());assert data['jobs'][0]['outputDelivery']=='browser-download-requested';assert data['jobs'][0]['attempts'][0]['cleanup']=='released';assert data['jobs'][0]['output']=='E.mp4'
 b.close()
print('PASS: actual Chromium MP4-byte downloads (mock renderer), multiple-file queue, failed job continuation, manual re-download after disposal, URL revocation, folder permission and reset, legacy diagnostic, adaptive full export + JSON report')
