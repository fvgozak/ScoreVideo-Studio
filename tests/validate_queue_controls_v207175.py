"""Real Chromium download and UI integration, simulated renderer; no GPU required."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import sys,re,json,shutil
root=Path(sys.argv[1] if len(sys.argv)>1 else '.').resolve()
html=re.sub(r'<script\b[^>]*>[\s\S]*?</script>|<link\b[^>]*>','',(root/'static/index.html').read_text(),flags=re.I)
fixture=(root/'tests/test_comprehensive_diagnostic_v207171.cjs').read_text().split('const MiB=')[1].split('async function diagnostic(')[0]
worker='''<!doctype html><script>let rejectRun;window.ScoreBatchWorkerV20713={async render(file,progress,sec,mode,direct,svg,options){parent.calls.push([file.name,sec]);progress('rendering',30);if(parent.hold===file.name){await new Promise((resolve,reject)=>{rejectRun=reject;});}if(file.name.startsWith('fail'))throw Error('mock failure');const o=options?Object.fromEntries([...Object.keys(parent.testBase),...(Object.hasOwn(options,'spatial')?['spatial']:[])].map(k=>[k,options[k]])):parent.testBase;return {file:new File(['video:'+file.name],file.name+'.mp4',{type:'video/mp4'}),metrics:parent.testMetric(o,sec||5,!sec)};},dispose:async()=>{parent.released++;},cancel(){rejectRun?.(Error('Cancelled'));}};</script>'''
add='''async names=>{const m={format:'scoremotion-project',schema_version:1,project_id:'a'.repeat(32),project_name:'test',assets:{entries:{m:{path:'assets/m.mid',byte_size:1,sha256:'a'.repeat(64)}},bindings:{midi:'m'}},settings:{controls:{aspectRatio:'16:9',resolution:'2560x1440',fps:'60'}},timeline:{}};const dt=new DataTransfer();for(const n of names){const zip=await ScoreProjectArchive.build([{path:'project.json',json:{...m,project_name:n}}]);dt.items.add(new File([zip],n));}document.getElementById('batchDrop20713').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));}'''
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
 # Reorder using both controls; cancellation with no waiting items must enable both start buttons.
 register(['A.scoremotion','B.scoremotion','C.scoremotion']);rows=page.locator('#batchList20713 li')
 def order():return rows.locator('strong').all_text_contents()
 assert order()==['A.scoremotion','B.scoremotion','C.scoremotion']
 assert rows.nth(0).locator('[data-queue-action=up]').is_disabled()
 rows.nth(2).locator('[data-queue-action=up]').click();assert order()==['A.scoremotion','C.scoremotion','B.scoremotion']
 rows.nth(2).locator('.batch-grip175').drag_to(rows.nth(0),target_position={'x':20,'y':15});assert order()==['B.scoremotion','A.scoremotion','C.scoremotion'],order()
 assert rows.locator('.batch-order175').all_text_contents()==['1','2','3']
 page.evaluate("window.hold='A.scoremotion'");page.locator('#batchAuto207164').click();page.wait_for_function("calls.some(c=>c[0]==='A.scoremotion')")
 assert rows.locator('[data-queue-action=up]').count()==0
 page.locator('#batchStop20713').click();idle();assert rows.locator('.cancelled').count()==1;assert rows.locator('.done').count()==1
 assert not page.locator('#batchStart20713').is_disabled();assert not page.locator('#batchAuto207164').is_disabled();assert '처음부터' in page.locator('#batchStartHint207173').inner_text()
 rows.nth(2).locator('[data-queue-action=up]').click();assert order()==['B.scoremotion','C.scoremotion','A.scoremotion']
 page.evaluate("window.hold=null");page.locator('#batchAuto207164').click();idle();assert rows.locator('.done').count()==3
 assert page.evaluate('calls')==[['B.scoremotion',0],['A.scoremotion',0],['C.scoremotion',0],['A.scoremotion',0]],page.evaluate('calls')
 with page.expect_download() as report:page.locator('#batchReport20713').click()
 data=json.loads(report.value.path().read_text());assert [j['name'] for j in data['jobs']]==order();assert [len(j['attempts']) for j in data['jobs']]==[1,1,2];assert data['jobs'][2]['attempts'][0]['result']=='cancelled';assert data['jobs'][2]['metrics']['adaptiveRendering17']['trials']==[]
 page.locator('#batchClear20713').click();register(['only.scoremotion']);page.evaluate("window.hold='only.scoremotion'");page.locator('#batchStart20713').click();page.wait_for_function("calls.some(c=>c[0]==='only.scoremotion')");page.locator('#batchStop20713').click();idle();assert rows.locator('.cancelled').count()==1;assert not page.locator('#batchStart20713').is_disabled();assert not page.locator('#batchAuto207164').is_disabled()
 page.evaluate('window.hold=null');page.locator('#batchStart20713').click();idle();assert rows.locator('.done').count()==1
 page.locator('#batchClear20713').click();register(['fail-a.scoremotion','fail-b.scoremotion']);page.locator('#batchStart20713').click();idle();assert rows.locator('.failed').count()==2;assert page.locator('#batchStart20713').is_disabled();rows.nth(1).locator('[data-queue-action=retry]').click();assert rows.locator('.waiting').count()==1;assert rows.locator('.failed').count()==1;assert not page.locator('#batchStart20713').is_disabled();assert not errors,errors
 b.close()
print('PASS: Chromium queue arrows and drag, cancel/resume single and multi-job, ordered output, completed job preservation, per-item retry, zero instant trials')
