// Executes the actual app's export UI/preflight functions with controlled dependencies.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(process.argv[2]||path.join(__dirname,'..'));
const src=fs.readFileSync(path.join(root,'static/app.js'),'utf8'),html=fs.readFileSync(path.join(root,'static/index.html'),'utf8');
function cut(a,b){const i=src.indexOf(a),j=src.indexOf(b,i+a.length);assert(i>=0&&j>i,`${a} / ${b}`);return src.slice(i,j);}
const code=cut(' function selectedExportMode()',' const renderEditTargets=')+cut(' async function startOfflineRender()',' $(\'exportButton\').addEventListener')+cut(' let offlineProbeEpoch=0,offlineProbePending=null;',' $(\'retryOfflineSupport\').addEventListener');
function harness(local=true){
 const nodes=new Map(),events=[],queue=[];const $=id=>{if(!nodes.has(id))nodes.set(id,{value:'',checked:false,disabled:false,hidden:false,textContent:'',style:{},replaceChildren(){},click(){events.push('download')},closest(){return this}});return nodes.get(id)};
 for(const [k,v] of Object.entries({resolution:'2560x1440',fps:'60',videoBitrate:'auto',zoom:'1',aspectRatio:'16:9'}))$(k).value=v;
 $('offline').checked=true;
 const document={querySelector(s){return s.includes('value="legacy"')?$('legacy'):s.includes(':checked')?($('legacy').checked?$('legacy'):$('offline')):$('offline')},createTextNode:t=>t,createElement:()=>({})};$('offline').value='offline';$('legacy').value='legacy';
 const c=vm.createContext({$,document,events,queue,console,performance,Promise,Blob,crypto:require('node:crypto').webcrypto,URL:{createObjectURL:()=> 'blob:fixture',revokeObjectURL(){}},localStorage:{getItem:()=>null},fmt:()=> '03:15',fmtHms:()=>'',message:(s,e)=>events.push(['message',s,e]),previewTime:()=>3,pausePreview:()=>events.push('pause'),seekTo:()=>events.push('seek'),ensureLocalAudioReady:async()=>events.push('audio'),prepareExportStage:async()=>events.push('prepare'),restorePreviewStage:async()=>events.push('restore'),exportFileName:()=> 'fixture.mp4',fetch:async()=>({}),window:{ScoreLocalProjects:{enabled:local},ScoreVisualEditor:{selectTab:t=>events.push(['tab',t])},ScoreOfflineExport:{probe:async(...args)=>{events.push(['probe',...args]);assert(queue.length,'unexpected probe');const v=queue.shift();return typeof v==='function'?v():v;},run:async()=>{events.push('run');return {file:new Blob(['test']),metrics:{frames:10}}},release:async()=>events.push('release')}}});
 vm.runInContext(`let project={id:'fixture',audio_filename:'audio.wav',audio_duration_sec:195},renderUiActive=false,offlineSupport=null,offlineActive=false,offlineCancelPending=false,offlineEpoch=0,offlineDownloadUrl=null,offlineReturnTime=0,exportChoiceExplicit=false,exportModeKey='mode',mp4MeasuredFps=0,applySerial=Promise.resolve(),attemptedDownloads=new Set();function setRenderUi(active){renderUiActive=active;events.push(['lock',active]);}\n`+code+'\nglobalThis.api={updateExportUi,startOfflineRender,refreshOfflineSupport,setSupport(v){offlineSupport=v;updateExportUi()},getSupport(){return offlineSupport},cancel(){offlineCancelPending=true},setProject(v){project=v;updateExportUi()}};',c);
 return {$,events,queue,api:c.api};
}
const tick=()=>new Promise(r=>setImmediate(r));
(async()=>{
 assert(/<section class="saved-video-presets" hidden aria-label=/.test(html));for(const id of ['saveVideoPreset','loadVideoPreset','deleteVideoPreset','videoPresetSelect'])assert(html.includes(`id="${id}"`));
 const fail={supported:false,reason:'module load failed'},ok={supported:true,reason:'ok'};
 for(const local of [true,false]){
   const h=harness(local);
   for(const resolution of ['1280x720','1920x1080','2560x1440','1080x1920'])for(const fps of ['30','60'])for(const zoom of ['1','1.5','2'])for(const draw of [false,true]){
     h.$('resolution').value=resolution;h.$('fps').value=fps;h.$('zoom').value=zoom;h.$('drawScore').checked=draw;
     h.api.setSupport(ok);assert.equal(h.$('offlineSupportText').textContent,'WebCodecs H.264/AAC · OPFS 지원 확인 완료');assert.equal(h.$('exportButton').disabled,false);
     h.api.setSupport(fail);assert(h.$('offlineSupportText').textContent.includes('module load failed'));assert.equal(h.$('offline').disabled,!local);
     h.api.setSupport(null);assert(h.$('offlineSupportText').textContent.includes('확인 중'));
   }
 }
 console.log('PASS: 96 settings/mode combinations; real failure and pending status retained');
 const a=harness();a.api.setSupport(fail);assert.equal(a.$('exportButton').disabled,false);assert(a.$('retryOfflineSupport').hidden);a.queue.push(ok);await a.api.startOfflineRender();assert.equal(a.events.filter(v=>v==='run').length,1);assert(a.events.findIndex(v=>v[0]==='probe')<a.events.indexOf('audio'));assert.equal(a.$('percent').textContent,'100%');assert.equal(a.$('exportButton').disabled,false);assert.equal(a.api.getSupport().supported,true);
 console.log('PASS: previous failed support -> one-click probe -> audio/stage/render/download');
 const b=harness();b.queue.push(fail);await b.api.startOfflineRender();assert(!b.events.includes('run')&&!b.events.includes('audio'));assert(b.$('statusText').textContent.includes('module load failed'));assert(b.events.some(x=>x[0]==='tab'&&x[1]==='export'));assert(!b.$('exportButton').disabled);b.queue.push(ok);await b.api.startOfflineRender();assert(b.events.includes('run'));console.log('PASS: failed probe leaves output tab and retry enabled; successful retry');
 const c=harness();let resolve;c.queue.push(()=>new Promise(r=>resolve=r));const background=c.api.refreshOfflineSupport();await tick();const run=c.api.startOfflineRender();await tick();assert(c.$('exportButton').disabled);await c.api.startOfflineRender();assert.equal(c.events.filter(x=>x[0]==='probe').length,1);c.api.cancel();resolve(ok);await Promise.all([background,run]);assert(!c.events.includes('run'));assert(!c.$('exportButton').disabled);console.log('PASS: pending background probe reused; duplicate start blocked; cancel before render');
 const d=harness();let oldResolve;d.queue.push(()=>new Promise(r=>oldResolve=r),ok);const old=d.api.refreshOfflineSupport();await tick();d.$('resolution').value='1280x720';await d.api.refreshOfflineSupport();oldResolve(fail);await old;assert.equal(d.api.getSupport().supported,true);assert.equal(d.events.filter(x=>x[0]==='probe')[1][1],1280);d.api.setProject(null);assert(d.$('exportButton').disabled);await d.api.startOfflineRender();assert(!d.events.includes('run'));console.log('PASS: stale probe ignored; current resolution checked; no project disabled');
 const e=harness(false);e.api.setSupport(fail);assert(!e.$('retryOfflineSupport').hidden);await e.api.startOfflineRender();assert(!e.events.includes('run'));assert(e.$('legacy').checked);console.log('PASS: legacy fallback behavior retained; preset data and DOM IDs retained');
})().catch(e=>{console.error(e);process.exitCode=1});
