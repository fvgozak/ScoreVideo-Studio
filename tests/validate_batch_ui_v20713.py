"""Network-independent Chromium HTML/CSS, ZIP registration and actual drag/drop test."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import sys,re,json,shutil
root=Path(sys.argv[1] if len(sys.argv)>1 else '.').resolve()
html=(root/'static/index.html').read_text();html=re.sub(r'<script\b[^>]*>[\s\S]*?</script>|<link\b[^>]*>','',html,flags=re.I)
with sync_playwright() as p:
 b=p.chromium.launch(headless=True,executable_path=shutil.which('chromium') or None,args=['--no-sandbox']);page=b.new_page(viewport={'width':1360,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content(html);page.add_style_tag(path=str(root/'static/batch-render-v20713.css'));page.add_script_tag(path=str(root/'static/project-archive.js'));page.add_script_tag(path=str(root/'static/batch-render-v20713.js'))
 messages=json.loads((root/'static/locales/ko.json').read_text())['messages']
 page.evaluate(r'''messages=>{window.ScoreI18n={t:(k,v={})=>(messages[k]||k).replace(/\{(\w+)\}/g,(_,x)=>v[x]??'')};ScoreBatchV20713.mount({blocked:()=>false,pauseEditor:()=>{}});}''',messages)
 page.locator('#openBatch20713').click();assert page.locator('#batchDialog20713').is_visible();assert page.locator('#batchStart20713').is_disabled();assert page.locator('#batchDrop20713').evaluate('e=>getComputedStyle(e).borderTopStyle')=='dashed'
 with page.expect_file_chooser() as chooser:page.locator('#batchFiles20713').click()
 assert chooser.value.is_multiple()
 page.evaluate('''async()=>{const m={format:'scoremotion-project',schema_version:1,project_id:'a'.repeat(32),project_name:'test',assets:{entries:{m:{path:'assets/m.mid',byte_size:1,sha256:'a'.repeat(64)}},bindings:{midi:'m'}},settings:{controls:{aspectRatio:'16:9',resolution:'1920x1080',fps:'60'}},timeline:{}};const zip=await ScoreProjectArchive.build([{path:'project.json',json:m}]);const dt=new DataTransfer();for(const name of ['A (16x9).scoremotion','B (9x16).scoremotion'])dt.items.add(new File([zip],name));dt.items.add(new File(['bad'],'bad.mid'));dt.items.add(new File(['bad'],'damaged.scoremotion'));const zone=document.getElementById('batchDrop20713');const over=new DragEvent('dragover',{dataTransfer:dt,bubbles:true,cancelable:true});zone.dispatchEvent(over);if(!zone.classList.contains('dragging')||!over.defaultPrevented)throw Error('missing drag highlight');const ev=new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true});zone.dispatchEvent(ev);if(!ev.defaultPrevented||zone.classList.contains('dragging'))throw Error('drop did not reset');}''')
 page.wait_for_function('document.querySelectorAll("#batchList20713 li").length===2 && !document.getElementById("batchFolder20713").disabled');assert 'bad.mid' in page.locator('#batchNotice20713').inner_text();assert 'damaged.scoremotion' in page.locator('#batchNotice20713').inner_text();assert '1920x1080' in page.locator('#batchList20713').inner_text();assert page.locator('#batchStart20713').is_enabled()
 page.locator('#batchList20713 [data-queue-action=remove]').first.click();assert page.locator('#batchList20713 li').count()==1
 page.locator('#batchClear20713').click();assert page.locator('#batchList20713 li').count()==0;page.locator('#batchClose20713').click();assert not page.locator('#batchDialog20713').is_visible();assert not errors,errors;b.close()
print('PASS: Chromium dialog, native multiple-file chooser, actual drag/drop, ZIP manifest preflight, invalid-file feedback, queue removal and clear')
