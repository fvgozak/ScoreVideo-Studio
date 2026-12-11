/* Sequential local MP4 queue. Each job owns a disposable editor iframe. */
(function(root){
'use strict';
const cleanStem=name=>{const chars=Array.from(String(name).replace(/\.scoremotion$/i,'').replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g,'_').trim().replace(/^[. ]+|[. ]+$/g,''));let stem='';for(const ch of chars){if(new TextEncoder().encode(stem+ch).length>200)break;stem+=ch;}return stem||'ScoreMotion';};
const safeStem=name=>/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(cleanStem(name))?'ScoreMotion':cleanStem(name);
function key(name){return name.normalize('NFC').toLowerCase();}
async function saveVideo(dir,blob,name){
 const used=new Set();for await(const [entry] of dir.entries())used.add(key(entry));
 let candidate=safeStem(name)+'.mp4',n=2;while(used.has(key(candidate)))candidate=`${safeStem(name)} (${n++}).mp4`;
 // Check again before creating; avoid overwriting any pre-existing file.
 try{await dir.getFileHandle(candidate);throw Error('Output name appeared during save; retry.');}catch(e){if(e.name!=='NotFoundError')throw e;}
 const handle=await dir.getFileHandle(candidate,{create:true});let writer;
 try{writer=await handle.createWritable();await blob.stream().pipeTo(writer);return candidate;}
 catch(e){try{await writer?.abort();}catch(_){}try{await dir.removeEntry(candidate);}catch(clean){throw Object.assign(Error(`${errorText(e)}; partial output removal failed: ${candidate}: ${errorText(clean)}`),{cleanupUnconfirmed:true});}throw e;}
}
// OPFS results are removed by worker.dispose(). Materialize a browser-managed
// Blob before releasing the worker; a File referencing the removed path is unsafe.
async function prepareDownload173(blob,name){
 const stable=await new Response(blob.stream(),{headers:{'Content-Type':'video/mp4'}}).blob();
 if(stable.size!==blob.size||!stable.size)throw Error('Incomplete browser download preparation');
 return {name:safeStem(name)+'.mp4',url:URL.createObjectURL(stable)};
}
function requestDownload173(entry){const a=document.createElement('a');a.href=entry.url;a.download=entry.name;document.body.append(a);try{a.click();}finally{a.remove();}}
// Diagnostic times are monotonic; heap readings are Chromium JS heap only.
const now=()=>globalThis.performance?.now?.()??Date.now();
function heap(){const v=globalThis.performance?.memory?.usedJSHeapSize;return Number.isFinite(v)?v:null;}
function errorText(e){return String(e?.message||e).slice(0,4000);}
function bounded(p,ms,label){let timer;return Promise.race([Promise.resolve(p),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label)),ms);})]).finally(()=>clearTimeout(timer));}
// Cancelled jobs are resumable from frame zero; failed jobs require explicit retry.
function pending175(job,comprehensive=false){return ['waiting','diagnosed','cancelled'].includes(job.state)||(comprehensive&&job.state==='done');}
class Queue{
 constructor({run,save,changed=()=>{},clock=now,sample=heap,completed=()=>{}}){this.run=run;this.save=save;this.completed=completed;this.changed=changed;this.clock=clock;this.sample=sample;this.jobs=[];this.running=false;this.pause=false;this.stop=false;this.active=null;this.haltReason='';this.totalMs=0;this.started=null;}
 add(file,info){const job={file,name:file.name,info,state:'waiting',progress:0,attempts:[]};this.jobs.push(job);this.changed();return job;}
 phase(job,stage,progress,detail,frames){const a=job.attempts.at(-1),t=this.clock();if(!a)return;
  if(a.stage!==stage){a.phases.push({stage,atMs:Math.max(0,t-a.startMs)});a.stage=stage;a.detail=null;a.lastAdvanceMs=t;}
  if(Number.isFinite(progress)&&progress>job.progress){job.progress=Math.min(100,Math.max(0,progress));a.lastAdvanceMs=t;}
  if(frames&&Number.isFinite(frames.completed)&&Number.isFinite(frames.frameCount)&&frames.frameCount>0){const completed=Math.max(0,Math.min(frames.frameCount,frames.completed));if(completed>(a.frames?.completed??0))a.lastAdvanceMs=t;a.frames={completed,frameCount:frames.frameCount};}
  if(detail&&detail!==a.detail){a.detail=detail;a.details??=[];if(a.details.length<200)a.details.push({stage,detail,atMs:Math.max(0,t-a.startMs)});a.lastAdvanceMs=t;}
 }
 recordHeap(a,key){try{const v=this.sample();if(Number.isFinite(v)){a.heap[key]=v;a.heap.peak=Math.max(a.heap.peak||0,v);}}catch(_){} }
 tick(){const j=this.active,a=j?.attempts.at(-1);if(a){this.recordHeap(a,'latest');a.elapsedMs=Math.max(0,this.clock()-a.startMs);a.idleMs=Math.max(0,this.clock()-a.lastAdvanceMs);} }
 async start(benchmarkSeconds=0,{comprehensive=false}={}){if(this.running||this.haltReason)return;this.running=true;this.pause=false;this.stop=false;this.started=this.clock();
 try{this.changed();for(const job of this.jobs){if(this.stop||this.pause||this.haltReason)break;if(!pending175(job,comprehensive))continue;
  this.active=job;job.state='loading';job.progress=0;job.error='';job.cleanupError='';delete job.output;delete job.outputDelivery;delete job.metrics;delete job.elapsed;
  const t=this.clock(),a={kind:comprehensive?'comprehensive-diagnostic':benchmarkSeconds?'diagnostic':'full',number:job.attempts.length+1,startedAt:new Date().toISOString(),startMs:t,lastAdvanceMs:t,stage:'loading',phases:[{stage:'loading',atMs:0}],heap:{},cleanup:'pending'};job.attempts.push(a);this.recordHeap(a,'before');let session,accept=true;
  try{this.changed();session=await this.run(job,(state,progress,info,detail,frames)=>{if(!accept||this.active!==job)return;job.state=state;this.phase(job,state,progress,detail,frames);if(info)job.info=info;this.changed();});accept=false;
   if(this.stop)throw Error('Cancelled');const reportOnly=comprehensive?session?.file===null&&session?.metrics?.comprehensiveDiagnostic17?.reportOnly===true&&!!session.metrics.adaptiveRendering17:!!benchmarkSeconds&&!!session?.metrics?.benchmark&&['scene','compose','sync','discard','parity'].includes(session.metrics.pipelineDiagnostics?.mode)&&session.file===null;
   if(comprehensive&&!reportOnly)throw Error('Comprehensive diagnostic must not return a full video');
   if(!reportOnly&&(!session?.file||!Number.isFinite(session.file.size)||session.file.size===0))throw Error('Empty render result');job.metrics=session.metrics;if(job.metrics?.crossPlatformDiagnostics)job.metrics.crossPlatformDiagnostics.recommendations=advise(job.metrics);a.metrics=session.metrics;a.outputBytes=session.file?.size||0;
   if(!reportOnly){job.state='saving';this.phase(job,'saving',99);this.changed();job.output=await this.save(session.file,job.name,session.metrics,job);}job.state=reportOnly||session.metrics?.benchmark?'diagnosed':'done';job.progress=100;
  }catch(e){accept=false;a.failureStage=a.stage;a.error=job.error=errorText(e);job.state=this.stop&&job.state!=='saving'&&!e?.cleanupUnconfirmed?'cancelled':'failed';if(e?.cleanupUnconfirmed){job.cleanupError=errorText(e);a.cleanup='unconfirmed';this.haltReason=job.cleanupError;this.stop=true;}}
  finally{accept=false;const terminal=job.state;this.phase(job,'cleanup');this.changed();try{if(session){await session.release();if(a.cleanup!=='unconfirmed')a.cleanup='released';}else if(a.cleanup!=='unconfirmed'){a.cleanup='workspace disposed by runner or not created';}}catch(e){job.cleanupError=errorText(e);a.cleanup='unconfirmed';this.haltReason=job.cleanupError;this.stop=true;}finally{session=null;this.recordHeap(a,'after');a.result=terminal;a.output=job.output||null;a.outputDelivery=job.outputDelivery||null;a.cleanupError=job.cleanupError||null;a.elapsedMs=Math.max(0,this.clock()-t);a.finishedAt=new Date().toISOString();delete a.startMs;delete a.lastAdvanceMs;delete a.idleMs;job.elapsed=a.elapsedMs/1000;if((terminal==='done'||(terminal==='diagnosed'&&a.kind==='comprehensive-diagnostic'))&&a.cleanup==='released'&&!job.cleanupError){try{this.completed(job);}catch(_){}}this.active=null;this.changed();}}
 }}finally{this.totalMs+=Math.max(0,this.clock()-this.started);this.started=null;this.running=false;this.active=null;this.changed();}}
 retry(job=null){if(this.running||this.haltReason||job&&!this.jobs.includes(job))return false;let changed=false;for(const j of job?[job]:this.jobs)if(['failed','cancelled'].includes(j.state)){j.state='waiting';j.progress=0;j.error='';j.cleanupError='';changed=true;}if(changed)this.changed();return changed;}
 move(job,targetIndex){if(this.running||this.haltReason||!Number.isInteger(targetIndex)||targetIndex<0||targetIndex>=this.jobs.length)return false;const from=this.jobs.indexOf(job);if(from<0||from===targetIndex)return false;this.jobs.splice(from,1);this.jobs.splice(targetIndex,0,job);this.changed();return true;}
 report(){return {version:'2.0.7.16.1',createdAt:new Date().toISOString(),totalElapsedMs:Math.round(this.totalMs+(this.started===null?0:Math.max(0,this.clock()-this.started))),haltReason:this.haltReason||null,heapScope:'Chromium JavaScript heap only; not GPU, native, or total process memory; GC is not forced',jobs:this.jobs.map(({name,info,state,progress,output,outputDelivery,error,cleanupError,elapsed,metrics,attempts})=>({name,info,state,progress,output,outputDelivery,error,cleanupError,elapsed,metrics,attempts:attempts.map(({startMs,lastAdvanceMs,...rest})=>rest)}))};}
}
function advise(m){
 const d=m?.crossPlatformDiagnostics;if(!d||['scene','compose','sync','parity'].includes(m.pipelineDiagnostics?.mode))return [];
 const out=[],add=(id)=>{if(!out.includes(id))out.push(id);};
 const gpu=Object.values(d.environment?.gpu||{}).filter(x=>x?.unmasked&&x.renderer).map(x=>x.renderer);
 if(gpu.some(x=>/SwiftShader|llvmpipe|software rasterizer|Microsoft Basic Render/i.test(x)))add('softwareGpu');
 if(gpu.some(x=>/Intel.*(?:UHD|HD Graphics|Iris)/i.test(x)))add(/Mac/i.test(d.environment?.platform||'')?'intelMac':'intelGpuHint');
 if(!gpu.length)add('gpuUnknown');
 if((d.visibility?.hiddenFrames||0)>0)add('backgroundTab');
 if(m.encoderAcceleration==='no-preference')add('encoderDefault');
 const wall=Number(m.wallSec)*1000;
 if(wall>0){
   if((m.scene?.totalMs||0)/wall>=.25)add('sceneSlow');
   if((m.encoderPacketWait?.totalMs||0)/wall>=.25)add(m.videoEngine==='direct'?'encoderSlowDirect':'encoderSlow');
   if((m.svgDecode?.totalMs||0)/wall>=.15)add('svgSlow');
   if((m.compose?.totalMs||0)/wall>=.25)add('composeSlow');
 }
 if(m.frames>0&&m.wallSec>0&&m.fps>0&&m.frames/m.wallSec<m.fps*.8)add('optionalResolution');
 if(!out.length)add('noMajorIssue');
 return out;
}
// Adaptive V207164: each trial and final output owns a NEW disposable workspace.
function adaptiveTrialValid(m,mode,seconds){
 const vis=m?.crossPlatformDiagnostics?.visibility,mp4=m?.mp4Diagnostics;
 if(m?.pipelineDiagnostics?.mode!==mode||!m.benchmark||!Number.isFinite(m.wallSec)||m.wallSec<=0||!Number.isInteger(m.frames)||m.frames<5||m.frames!==Math.round(m.seconds*m.fps)||m.seconds>seconds||m.seconds<=0||m.benchmark.audioIncluded!==false||vis?.start!=='visible'||vis?.end!=='visible'||vis.hiddenFrames!==0||vis.unknownFrames!==0||vis.changes!==0)return false;
 if(mode==='parity')return m.pipelineDiagnostics.parityExact===true&&m.pipelineDiagnostics.parity?.length===5&&m.pipelineDiagnostics.parity.every(x=>x.exact===true&&x.control?.exact===true&&x.directCalls>0&&x.pixels===m.width*m.height&&x.differentPixels===0);
 if(!m.bytes||mp4?.videoSamples!==m.frames||mp4?.videoPackets!==m.frames||mp4?.unencodedFrames!==0||mp4?.pendingPacketSamples!==0||mp4?.opfsWriteErrors!==0)return false;
 const mirror=m.pipelineDiagnostics.mirror;
 return mode==='direct-transfer'?mirror?.direct===true&&mirror.calls>0&&mirror.directCalls===mirror.calls&&mirror.bytes===0:mirror?.direct===false&&mirror.calls>0&&mirror.directCalls===0;
}
function adaptiveGpu(m){return Object.values(m?.crossPlatformDiagnostics?.environment?.gpu||{}).filter(x=>x?.unmasked&&x.renderer).map(x=>x.renderer).sort().join('|');}
function sameAdaptiveConfig(a,b,{parity=false,full=false}={}){
 if(!a||!b||!(full?['width','height','fps','startSeconds']:['width','height','fps','frames','seconds','startSeconds']).every(k=>a[k]===b[k]))return false;
 if(!adaptiveGpu(a)||adaptiveGpu(a)!==adaptiveGpu(b))return false;
 return parity||(a.videoEngine===b.videoEngine&&a.encoderAcceleration===b.encoderAcceleration);
}
function validFullAdaptive(m,reference){
 const mirror=m?.adaptiveTextureTransfer?.mirror,p=m?.mp4Diagnostics;
 return sameAdaptiveConfig(reference,m,{full:true})&&m.audioMode==='source'&&m.storage==='opfs'&&m.seconds>0&&m.frames===Math.ceil(m.seconds*m.fps)&&m.bytes>0&&p?.videoSamples===m.frames&&p?.videoPackets===m.frames&&p?.unencodedFrames===0&&p?.pendingPacketSamples===0&&p?.opfsWriteErrors===0&&m.adaptiveTextureTransfer?.mode==='direct-transfer'&&mirror?.direct===true&&mirror.calls>0&&mirror.directCalls===mirror.calls&&mirror.bytes===0;
}
async function runAdaptive164({runOne,progress=()=>{},stopped=()=>false,seconds=5,record=()=>{},clock=now}){
 if(![5,10].includes(seconds))throw Error('Invalid adaptive duration');
 const report={version:'2.0.7.16.4',seconds,policy:'exact-sample-parity; minimum 8% throughput gain; preserve project output settings',trials:[],selected:'baseline',reason:'not-tested',elapsedMs:0};
 let reference=null;
 const started=clock();const check=()=>{if(stopped())throw Error('Cancelled');};
 const update=()=>{report.elapsedMs=Math.max(0,clock()-started);record(report);};
 const fatal=e=>stopped()||e?.cleanupUnconfirmed||e?.message==='Cancelled';
 async function trial(mode,step){
  check();const detail='adaptive'+({baseline:'Baseline','direct-transfer':'Direct',parity:'Parity'}[mode]);
  progress('rendering',step,null,detail);
  let session;
  const entry={mode};report.trials.push(entry);update();
  try{
   session=await runOne(seconds,mode,false,(state,p,info,d,frames)=>progress('rendering',step,info,detail,frames));
   check();const m=structuredClone(session.metrics);entry.valid=adaptiveTrialValid(m,mode,seconds);entry.metrics=m;entry.fps=m?.wallSec>0?m.frames/m.wallSec:null;return m;
  }catch(e){entry.error=errorText(e);entry.valid=false;if(fatal(e))throw e;return null;}
  finally{if(session){try{await session.release();}catch(e){throw Object.assign(Error(errorText(e)),{cleanupUnconfirmed:true});}}update();}
 }
 try{
  const base=await trial('baseline',1);check();
  if(!report.trials.at(-1).valid)report.reason='baseline-invalid';
  else{
   const direct=await trial('direct-transfer',4);check();
   if(!report.trials.at(-1).valid||!sameAdaptiveConfig(base,direct))report.reason='candidate-invalid';
   else if(base.wallSec/direct.wallSec<1.08)report.reason='gain-too-small';
   else{
    const parity=await trial('parity',7);check();
    if(!report.trials.at(-1).valid||!sameAdaptiveConfig(base,parity,{parity:true}))report.reason='parity-failed';
    else{reference=direct;report.selected='direct-transfer';report.reason='faster-and-sample-exact';}
   }
  }
 }catch(e){update();throw e;}
 check();report.optimizationMs=Math.max(0,clock()-started);update();
 async function full(direct){
  check();const detail=direct?'adaptiveFullDirect':'adaptiveFullSafe';progress('rendering',10,null,detail);
  const session=await runOne(0,null,direct,(state,p,info,d,frames)=>progress(state==='loading'?'rendering':state,10+Math.floor(Math.max(0,Math.min(98,p||0))*.89),info,d?.startsWith('engine.')?d:detail,frames));
  if(direct&&!validFullAdaptive(session?.metrics,reference)){
    try{await session?.release();}catch(e){throw Object.assign(Error(errorText(e)),{cleanupUnconfirmed:true});}
    throw Error('Adaptive full output failed engine, GPU or frame accounting validation');
  }
  return session;
 }
 let result;
 try{result=await full(report.selected==='direct-transfer');}
 catch(e){if(report.selected!=='direct-transfer'||fatal(e))throw e;
  report.fallbackError=errorText(e);report.selected='baseline';report.reason='full-direct-failed';update();result=await full(false);}
 // Caller retains ownership of the final worker until the normal file-save path completes.
 if(result?.metrics){result.metrics=structuredClone(result.metrics);result.metrics.adaptiveRendering={...report,elapsedMs:Math.max(0,clock()-started)};}
 update();return result;
}
// V207165 uses independently rendered pre-encode hashes at identical frame
// indices. Readback overhead is included equally in candidate timings.
function validSamples165(m){
 const v=m?.svgOptimization165,s=v?.samples,frames=m?.frames;
 if(!Number.isInteger(frames)||frames<5||!Array.isArray(s)||s.length!==5||!Number.isFinite(v.sampleMs)||v.sampleMs<0)return false;
 const expected=[0,Math.floor(frames/4),Math.floor(frames/2),Math.floor(frames*3/4),frames-1];
 return s.every((x,i)=>x.frame===expected[i]&&Math.abs(x.time-(m.startSeconds+x.frame/m.fps))<1e-7&&x.pixels===m.width*m.height&&/^[a-f0-9]{64}$/.test(x.sha256));
}
function equalSamples165(a,b){return validSamples165(a)&&validSamples165(b)&&a.svgOptimization165.samples.every((x,i)=>x.sha256===b.svgOptimization165.samples[i].sha256);}
function validSvg165(m){
 const v=m?.svgOptimization165,s=v?.stats;
 const count=x=>Number.isSafeInteger(x)&&x>=0;
 return m?.svgPrefetchStats?.enabled!==true&&v?.version==='2.0.7.16.6.2'&&v?.enabled===true&&s?.enabled===true&&s.pipelineRevision==='2.0.7.16.6.2'&&
  Number.isFinite(s.originalBudgetBytes)&&s.originalBudgetBytes>0&&Number.isFinite(s.budgetBytes)&&s.budgetBytes>=s.originalBudgetBytes&&s.budgetBytes<=Math.max(s.originalBudgetBytes,512*1048576)&&
  count(s.batches)&&count(s.requests)&&count(s.misses)&&s.requests===s.batches*2&&s.misses<=s.requests&&s.maxConcurrent===(s.batches?2:0)&&Number.isFinite(s.decodeWallMs)&&s.decodeWallMs>=0&&
  count(s.cameraScans)&&count(s.oversizedScans)&&s.cameraScans+s.oversizedScans===s.scans&&count(s.cameraBatches)&&count(s.oversizedBatches)&&s.cameraBatches+s.oversizedBatches===s.batches&&count(s.skippedFuturePrefetch)&&s.skippedFuturePrefetch===0&&
  count(s.scans)&&count(s.eligibleMisses)&&s.eligibleMisses>=s.requests&&count(s.prepared)&&count(s.reused)&&s.reused<=s.prepared&&s.prepared<=s.misses&&count(s.unverified)&&
  count(s.pruneCalls)&&s.actualBudgetBytes===s.budgetBytes&&s.budgetMismatches===0&&count(s.peakBeforePruneBytes)&&count(s.peakAfterPruneBytes)&&count(s.overBudgetPruneCalls)&&s.overBudgetPruneCalls<=s.pruneCalls&&
  Number.isFinite(m.svgDecodes)&&m.svgDecodes>=s.misses&&Number.isFinite(m.rasterCachePeakBytes)&&m.rasterCachePeakBytes>=s.peakAfterPruneBytes;
}
function svgExercised165(m){
 if(!validSvg165(m))return false;
 const s=m.svgOptimization165.stats;
 // Budget changes and cache peaks alone do not prove actual optimization.
 return s.scans>0&&s.pruneCalls>0&&s.batches>0&&s.misses===s.requests&&s.prepared===s.misses&&s.reused===s.prepared&&s.unverified===0;
}
function validFull165(m,reference,direct,optimize){
 const p=m?.mp4Diagnostics;
 if(!sameAdaptiveConfig(reference,m,{full:true})||m.audioMode!=='source'||m.storage!=='opfs'||!(m.seconds>0)||m.frames!==Math.ceil(m.seconds*m.fps)||!(m.bytes>0)||p?.videoSamples!==m.frames||p?.videoPackets!==m.frames||p?.unencodedFrames!==0||p?.pendingPacketSamples!==0||p?.opfsWriteErrors!==0)return false;
 if(direct&&!validFullAdaptive(m,reference))return false;
 if(optimize&&(!validSvg165(m)||!svgExercised165(m)||m.svgOptimization165.stats.budgetBytes!==reference.svgOptimization165.stats.budgetBytes))return false;
 return true;
}
// V207166: local, bounded, exact-project profiles; never bypass a fresh trial.
const PROFILE166_KEY='scoremotion.adaptive-profile.v207166',PROFILE166_TTL=7*24*60*60*1000,PROFILE166_MAX=16;
function gpuRoles166(m){
 const gpu=m?.crossPlatformDiagnostics?.environment?.gpu;
 if(!gpu?.composer?.webgl||!gpu.composer.unmasked||!gpu.composer.renderer)return null;
 const roles=['piano','score','composer'].map(k=>{const x=gpu[k];return x?.webgl===true?(x.unmasked&&typeof x.renderer==='string'&&x.renderer?x.renderer:null):x?.webgl===false&&!x.error?'inactive':null;});
 return roles.some(x=>x===null)?null:JSON.stringify(roles);
}
function env166(m){const e=m?.crossPlatformDiagnostics?.environment;return e&&typeof e.userAgent==='string'&&e.userAgent&&e.platform&&gpuRoles166(m)?JSON.stringify([e.platform,e.userAgent,e.logicalCores??null,e.deviceMemoryGiB??null,gpuRoles166(m)]):null;}
function encoder166(m){const p=m?.crossPlatformDiagnostics?.encoderProbes;if(!Array.isArray(p))return null;const c=p.find(x=>x.supported===true&&x.config)?.config;if(!c||!c.codec||!Number.isFinite(c.bitrate)||!Number.isFinite(c.width)||!Number.isFinite(c.height)||!Number.isFinite(c.framerate))return null;return JSON.stringify([c.codec,c.width,c.height,c.framerate,c.bitrate,c.hardwareAcceleration??null,m.videoEngine,m.encoderAcceleration]);}
function sameProfileConfig166(a,b){return !!env166(a)&&env166(a)===env166(b)&&!!encoder166(a)&&encoder166(a)===encoder166(b);}
function snapshotProfile166(m){
 const keys=['width','height','fps','frames','seconds','startSeconds','wallSec','bytes','videoEngine','encoderAcceleration','benchmark','mp4Diagnostics','pipelineDiagnostics','svgOptimization165','svgPrefetchStats','rasterCachePeakBytes','svgDecodes'];
 const r=Object.fromEntries(keys.map(k=>[k,m[k]]));const d=m.crossPlatformDiagnostics;
 r.crossPlatformDiagnostics={environment:d.environment,visibility:d.visibility,encoderProbes:d.encoderProbes};
 return JSON.parse(JSON.stringify(r));
}
function mode166(selected){return {direct:selected==='direct-transfer'||selected==='direct-svg',optimize:selected==='svg'||selected==='direct-svg'};}
function validProfile166(p,seconds,time=Date.now()){
 try{
  if(p?.version!=='2.0.7.16.6.2'||p.seconds!==seconds||![5,10].includes(seconds)||!['direct-transfer','svg','direct-svg'].includes(p.selected)||!Number.isFinite(p.createdAt)||p.createdAt>time||time-p.createdAt>=PROFILE166_TTL)return false;
  const {direct,optimize}=mode166(p.selected),base=p.base,w=p.winner;
  return adaptiveTrialValid(base,'baseline',seconds)&&base.svgOptimization165?.enabled===false&&adaptiveTrialValid(w,direct?'direct-transfer':'baseline',seconds)&&validSamples165(base)&&validSamples165(w)&&equalSamples165(base,w)&&sameAdaptiveConfig(base,w)&&sameProfileConfig166(base,w)&&base.wallSec/w.wallSec>=1.08&&(optimize?validSvg165(w)&&svgExercised165(w):w.svgOptimization165?.enabled===false);
 }catch(_){return false;}
}
function makeProfile166(report,full,time=Date.now()){
 try{
  if(report?.profile166?.status==='reused'||report?.fallbackError||!['direct-transfer','svg','direct-svg'].includes(report?.selected))return null;
  const base=report.trials.filter(x=>x.mode==='baseline'&&x.valid&&!x.revalidation).at(-1)?.metrics,winner=report.trials.filter(x=>x.mode===report.selected&&x.valid&&!x.revalidation).at(-1)?.metrics;
  if(!base||!winner)return null;
  const {direct,optimize}=mode166(report.selected);
  if(!validFull165(full,winner,direct,optimize)||!sameProfileConfig166(winner,full))return null;
  const p={version:'2.0.7.16.6.2',createdAt:time,seconds:report.seconds,selected:report.selected,base:snapshotProfile166(base),winner:snapshotProfile166(winner)};
  return validProfile166(p,p.seconds,time)?p:null;
 }catch(_){return null;}
}
async function profileKey166(file,archive,nav,seconds){
 if(!archive?.checksums||!nav?.userAgent||![5,10].includes(seconds))return null;
 const hash=(await archive.checksums(file)).sha256;if(!/^[a-f0-9]{64}$/.test(hash))return null;
 return JSON.stringify(['2.0.7.16.6.2',hash,nav.userAgent,nav.userAgentData?.platform||nav.platform||null,nav.hardwareConcurrency??null,nav.deviceMemory??null,seconds]);
}
function profileStore166(storage,time=()=>Date.now()){
 function read(){try{const raw=storage?.getItem(PROFILE166_KEY);if(!raw||raw.length>512*1024)return [];const rows=JSON.parse(raw);if(!Array.isArray(rows))return [];return rows.filter(x=>typeof x?.key==='string'&&x.key.length<2048&&validProfile166(x.profile,x.profile?.seconds,time())).slice(0,PROFILE166_MAX);}catch(_){return [];}}
 function write(rows){try{if(!storage)return false;storage.setItem(PROFILE166_KEY,JSON.stringify(rows.slice(0,PROFILE166_MAX)));return true;}catch(_){return false;}}
 return {get(key){return read().find(x=>x.key===key)?.profile||null;},put(key,p){return !!key&&validProfile166(p,p?.seconds,time())&&write([{key,profile:p},...read().filter(x=>x.key!==key)]);},remove(key){return write(read().filter(x=>x.key!==key));},clear(){try{if(!storage)return false;storage.removeItem(PROFILE166_KEY);return true;}catch(_){return false;}},count(){return read().length;}};
}

async function runAdaptive165({runOne,progress=()=>{},stopped=()=>false,seconds=5,record=()=>{},clock=now,cached=null,profileEnabled=false,invalidate=()=>{}}){
 if(![5,10].includes(seconds))throw Error('Invalid adaptive duration');
 const report={version:'2.0.7.16.6.2',seconds,policy:'5 independent raw-frame SHA-256 samples; minimum 8% incremental gain; identical output configuration; verified native SVG decode/reuse and prune; exact-project local profile revalidation',trials:[],selected:'baseline',reason:'not-tested',elapsedMs:0,profile166:{status:profileEnabled?'miss':'disabled'}};
 const started=clock(),check=()=>{if(stopped())throw Error('Cancelled');},update=()=>{report.elapsedMs=Math.max(0,clock()-started);record(report);};
 const fatal=e=>stopped()||e?.cleanupUnconfirmed||e?.message==='Cancelled';
 let chosen=null,chosenDirect=false,chosenSvg=false;
 async function trial(mode,optimize,step,revalidation=false){
  check();const id=optimize?(mode==='direct-transfer'?'direct-svg':'svg'):mode;
  const detail=revalidation?'profileCheck166':optimize?'adaptiveSvg165':mode==='baseline'?'adaptiveBaseline':'adaptiveDirect';
  const entry={mode:id,transfer:mode,optimize};report.trials.push(entry);update();progress('rendering',step,null,detail);
  let session;
  try{
   session=await runOne(seconds,mode,false,(state,p,info,d,frames)=>progress('rendering',step,info,detail,frames),{optimize,sample:true});check();
   const m=structuredClone(session.metrics);entry.metrics=m;entry.fps=m?.wallSec>0?m.frames/m.wallSec:null;
   entry.valid=adaptiveTrialValid(m,mode,seconds)&&validSamples165(m)&&(optimize?validSvg165(m)&&svgExercised165(m):m.svgOptimization165?.enabled===false);
   return entry.valid?m:null;
  }catch(e){entry.error=errorText(e);entry.valid=false;if(fatal(e))throw e;return null;}
  finally{if(session){try{await session.release();}catch(e){throw Object.assign(Error(errorText(e)),{cleanupUnconfirmed:true});}}update();}
 }
 // A cache hit is only a hint. Run the same real excerpt again, with fresh
 // GPU/encoder measurements and five raw-frame hashes, before using it.
 if(profileEnabled&&cached&&validProfile166(cached,seconds)){
  const {direct,optimize}=mode166(cached.selected);report.profile166={status:'checking',ageMs:Date.now()-cached.createdAt,previousFps:cached.winner.frames/cached.winner.wallSec};
  const fresh=await trial(direct?'direct-transfer':'baseline',optimize,1,true);check();
  const entry=report.trials.at(-1);entry.revalidation=true;entry.sameConfig=!!fresh&&sameAdaptiveConfig(cached.winner,fresh)&&sameProfileConfig166(cached.winner,fresh);
  entry.sampleExact=!!fresh&&equalSamples165(cached.base,fresh);
  const budgetOK=!optimize||fresh?.svgOptimization165?.stats?.budgetBytes===cached.winner.svgOptimization165.stats.budgetBytes;
  if(entry.sameConfig&&entry.sampleExact&&budgetOK&&fresh.wallSec<=cached.winner.wallSec*1.25&&cached.base.wallSec/fresh.wallSec>=1.08){
   chosen=fresh;chosenDirect=direct;chosenSvg=optimize;report.selected=cached.selected;report.reason='profile-revalidated166';report.profile166.status='reused';
  }else{report.profile166.status='retuned';report.profile166.reason=!fresh?'invalid-trial':!entry.sameConfig?'environment-or-config':!entry.sampleExact?'sample-mismatch':!budgetOK?'cache-budget':'performance-regression';invalidate();}
 }else if(profileEnabled&&cached){invalidate();}
 if(!chosen){
 const base=await trial('baseline',false,1);check();
 if(!base)report.reason='baseline-invalid';
 else{
  chosen=base;report.reason='gain-too-small';
  const direct=await trial('direct-transfer',false,3);check();
  const directEntry=report.trials.at(-1);
  directEntry.sameConfig=!!direct&&sameAdaptiveConfig(base,direct);directEntry.sampleExact=!!direct&&equalSamples165(base,direct);
  if(directEntry.sameConfig&&directEntry.sampleExact&&base.wallSec/direct.wallSec>=1.08){chosen=direct;chosenDirect=true;report.selected='direct-transfer';report.reason='faster-and-sample-exact';}
  else if(!directEntry.sameConfig)report.reason='candidate-invalid';else if(!directEntry.sampleExact)report.reason='parity-failed';
  // Coordinate search, not exhaustive: add SVG to the best safe transfer.
  const svg=await trial(chosenDirect?'direct-transfer':'baseline',true,6);check();
  const svgEntry=report.trials.at(-1);svgEntry.sameConfig=!!svg&&sameAdaptiveConfig(base,svg);svgEntry.sampleExact=!!svg&&equalSamples165(base,svg);
  if(svgEntry.sameConfig&&svgEntry.sampleExact&&chosen.wallSec/svg.wallSec>=1.08){chosen=svg;chosenSvg=true;report.selected=chosenDirect?'direct-svg':'svg';report.reason='svg-faster-exact165';}
  else if(svg&&!svgEntry.sampleExact)svgEntry.rejection='sample-mismatch';else if(svg&&!svgEntry.sameConfig)svgEntry.rejection='config-mismatch';else svgEntry.rejection=svg?'gain-too-small':svgEntry.metrics?.svgOptimization165?.enabled&&!svgExercised165(svgEntry.metrics)?'svg-no-verified-work1661':'invalid-or-not-exercised';
 }
 }
 check();report.optimizationMs=Math.max(0,clock()-started);update();
 async function full(direct,optimize){
  check();const detail=optimize?'adaptiveFullSvg165':direct?'adaptiveFullDirect':'adaptiveFullSafe';progress('rendering',10,null,detail);
  const session=await runOne(0,null,direct,(state,p,info,d,frames)=>progress(state==='loading'?'rendering':state,10+Math.floor(Math.max(0,Math.min(98,p||0))*.89),info,d?.startsWith('engine.')?d:detail,frames),optimize?{optimize:true,sample:false}:null);
  if((direct||optimize)&&(!validFull165(session?.metrics,chosen,direct,optimize)||(report.profile166.status==='reused'&&!sameProfileConfig166(chosen,session?.metrics)))){
   try{await session?.release();}catch(e){throw Object.assign(Error(errorText(e)),{cleanupUnconfirmed:true});}
   throw Error('Adaptive full output failed SVG/transfer/config/frame validation');
  }
  return session;
 }
 let result;
 try{result=await full(chosenDirect,chosenSvg);}
 catch(e){if(chosenDirect||chosenSvg)invalidate();if(!(chosenDirect||chosenSvg)||fatal(e))throw e;report.fallbackError=errorText(e);report.selected='baseline';report.reason='svg-full-fallback165';if(report.profile166.status==='reused')report.profile166.status='fallback';update();result=await full(false,false);}
 if(result?.metrics){result.metrics=structuredClone(result.metrics);result.metrics.adaptiveRendering={...report,elapsedMs:Math.max(0,clock()-started)};}
 update();return result;
}
// Adaptive Rendering Engine V20717. Keep legacy diagnostic/test APIs intact.
// This compatibility revision is independent of the application patch number.
const COMPAT17='render-contract-1',STORE17='scoremotion.adaptive-profile.v20717',TTL17=30*86400000;
const BASE17=Object.freeze({transfer:false,engine:'project',acceleration:'project',queue:2,backlog:48,cache:0,prefetch:false,parallel:false});
const FIELDS17=Object.keys(BASE17);
function validOptions17(o){return !!o&&FIELDS17.every(k=>Object.hasOwn(o,k))&&Object.keys(o).length===FIELDS17.length+(Object.hasOwn(o,'spatial')?1:0)&&(!Object.hasOwn(o,'spatial')||typeof o.spatial==='boolean'&&!(o.spatial&&(o.prefetch||o.parallel)))&&typeof o.transfer==='boolean'&&['project','canvas','direct'].includes(o.engine)&&['project','prefer-hardware','no-preference'].includes(o.acceleration)&&[1,2,3,4].includes(o.queue)&&[16,32,48,64].includes(o.backlog)&&[0,512].includes(o.cache)&&typeof o.prefetch==='boolean'&&typeof o.parallel==='boolean'&&!(o.prefetch&&o.parallel);}
function sameOptions17(a,b){return validOptions17(a)&&validOptions17(b)&&FIELDS17.every(k=>a[k]===b[k])&&!!a.spatial===!!b.spatial;}
function trialMode17(o){return o.transfer?'direct-transfer':'baseline';}
function qualityValid17(m){const q=m?.adaptive17?.quality,s=m?.adaptive17?.samples;return q?.ok===true&&q.codec==='avc'&&q.width===m.width&&q.height===m.height&&Array.isArray(s)&&s.length===5&&Array.isArray(q.samples)&&q.samples.length===5&&q.samples.every((x,i)=>x.frame===s[i].frame&&Number.isFinite(x.psnr)&&x.psnr>=0&&Number.isFinite(x.mae)&&x.mae>=0&&Number.isFinite(x.timestamp)&&Math.abs(x.timestamp-s[i].time)<.0015&&Number.isFinite(x.duration)&&Math.abs(x.duration-1/m.fps)<.0015);}
function qualityOK17(base,m){return qualityValid17(base)&&qualityValid17(m)&&base.adaptive17.quality.samples.every((b,i)=>{const q=m.adaptive17.quality.samples[i];return q.psnr>=b.psnr-.25&&q.mae<=b.mae+.15;});}
function rawEqual17(a,b){const x=a?.adaptive17?.samples,y=b?.adaptive17?.samples;return Array.isArray(x)&&Array.isArray(y)&&x.length===5&&y.length===5&&x.every((s,i)=>/^[a-f0-9]{64}$/.test(s.sha256)&&s.sha256===y[i].sha256&&s.frame===y[i].frame&&s.time===y[i].time&&s.pixels===a.width*a.height&&y[i].pixels===b.width*b.height);}
function spatialEvidence172(m,o){const s=m?.svgSliceStats?.spatial172;if(!o.spatial)return !s?.enabled;return s?.version==='2.0.7.17.2'&&s.enabled===true&&s.indexed>0&&s.eligible>0&&s.culledTiles>0&&s.savedChars>0&&s.checkedTiles>=Math.min(3,s.culledTiles)&&s.checkedPixels>0&&s.mismatches===0;}
function actual17(m,o){const a=m?.adaptive17;return a?.compat===COMPAT17&&sameOptions17(a.options,o)&&spatialEvidence172(m,o)&&m.encodeMaxInFlight===o.queue&&m.encoderBacklogLimit===o.backlog&&m.svgPrefetchStats?.enabled===o.prefetch&&Number.isFinite(a.nativeCache)&&a.cacheBytes===(o.cache?Math.max(a.nativeCache,o.cache*1048576):a.nativeCache)&&m.videoEngine===(o.engine==='project'?a.projectEngine:o.engine)&&(['project',m.encoderAcceleration].includes(o.acceleration))&&(!o.parallel||(validSvg165(m)&&m.svgOptimization165.stats.unverified===0))&&(!o.transfer||(()=>{const x=m.pipelineDiagnostics?.mirror||m.adaptiveTextureTransfer?.mirror;return x?.direct===true&&x.calls>0&&x.directCalls===x.calls&&x.bytes===0;})());}
function coreConfig17(a,b,full=false){return !!a&&!!b&&!!env166(a)&&env166(a)===env166(b)&&['width','height','fps','startSeconds'].every(k=>a[k]===b[k])&&(full||['frames','seconds'].every(k=>a[k]===b[k]))&&['fxRendererPiano','fxRendererScore','fxRendererRequested','scoreGlow'].every(k=>a[k]===b[k])&&['projectEngine','qualitySetting','bitrateSetting','nativeCache'].every(k=>a.adaptive17?.[k]===b.adaptive17?.[k]);}
function validTrial17(m,o,seconds){return adaptiveTrialValid(m,trialMode17(o),seconds)&&actual17(m,o)&&validSamples165(m)&&rawEqual17(m,m)&&qualityValid17(m)&&!!env166(m)&&(!o.parallel||svgExercised165(m))&&(!o.prefetch||(m.svgPrefetchStats.used>0&&m.svgPrefetchStats.failed===0));}
function safeCandidate17(base,m,o,seconds){return validTrial17(m,o,seconds)&&coreConfig17(base,m)&&rawEqual17(base,m)&&qualityOK17(base,m)&&m.bytes<=base.bytes*1.5;}
function fullValid17(m,ref,o){const p=m?.mp4Diagnostics,v=m?.crossPlatformDiagnostics?.visibility;return !!m&&coreConfig17(ref,m,true)&&actual17(m,o)&&m.videoEngine===ref.videoEngine&&m.encoderAcceleration===ref.encoderAcceleration&&m.audioMode==='source'&&m.storage==='opfs'&&m.seconds>0&&m.frames===Math.ceil(m.seconds*m.fps)&&m.bytes>0&&p?.videoSamples===m.frames&&p?.videoPackets===m.frames&&p?.unencodedFrames===0&&p?.pendingPacketSamples===0&&p?.opfsWriteErrors===0&&m.audioEncodedPackets>0&&v?.start==='visible'&&v?.end==='visible'&&v.hiddenFrames===0&&v.unknownFrames===0&&v.changes===0&&rawEqual17(ref,m)&&qualityOK17(ref,m);}
function profileSnapshot17(m){const r=snapshotProfile166(m);for(const k of ['adaptive17','fxRendererPiano','fxRendererScore','fxRendererRequested','scoreGlow','encodeMaxInFlight','encoderBacklogLimit'])r[k]=m[k];if(m.svgSliceStats?.spatial172)r.svgSliceStats={spatial172:m.svgSliceStats.spatial172};return JSON.parse(JSON.stringify(r));}
function profileStore17(storage){
 function read(){try{const raw=storage?.getItem(STORE17);if(!raw||raw.length>4*1024*1024)return [];const rows=JSON.parse(raw);return Array.isArray(rows)?rows.filter(x=>typeof x?.key==='string'&&x.key.length<2048&&x.profile?.schema===1).slice(0,100):[];}catch(_){return [];}}
 function write(rows){try{if(!storage)return false;const data=JSON.stringify(rows.slice(0,100));if(data.length>4*1024*1024)return false;storage.setItem(STORE17,data);return true;}catch(_){return false;}}
 return {count:()=>read().length,entries:read,get:k=>read().find(x=>x.key===k)?.profile||null,put(k,p){return !!k&&p?.schema===1&&write([{key:k,profile:p},...read().filter(x=>x.key!==k)]);},markStale(k,reason){const rows=read();const row=rows.find(x=>x.key===k);if(!row)return false;row.profile={...row.profile,needsRetune:true,reason};return write(rows);},clear(){try{if(!storage)return false;storage.removeItem(STORE17);return true;}catch(_){return false;}}};
}
async function profileKey17(file,archive,nav,seconds){if(!archive?.checksums||!nav?.userAgent||![5,10].includes(seconds))return null;const hash=(await archive.checksums(file)).sha256;if(!/^[a-f0-9]{64}$/.test(hash))return null;return JSON.stringify([hash,nav.userAgent,nav.userAgentData?.platform||nav.platform||null,nav.hardwareConcurrency??null,nav.deviceMemory??null,seconds]);}
function reusable17(p,seconds,time=Date.now()){try{return p?.schema===1&&!p.needsRetune&&p.compat===COMPAT17&&p.seconds===seconds&&Number.isFinite(p.verifiedAt)&&p.verifiedAt<=time&&time-p.verifiedAt<TTL17&&validTrial17(p.base,BASE17,seconds)&&validOptions17(p.options)&&safeCandidate17(p.base,p.winner,p.options,seconds)&&(sameOptions17(p.options,BASE17)||p.base.wallSec/p.winner.wallSec>=1.08);}catch(_){return false;}}
function makeProfile17(report,m,time=Date.now()){try{
 if(report?.fallbackError||!report?.reference||!report?.winner)return null;
 const diagnostic=report.diagnosticOnly===true;
 if(diagnostic){if(m?.comprehensiveDiagnostic17?.reportOnly!==true||m.comprehensiveDiagnostic17.status!=='verified'||!validTrial17(report.reference,BASE17,report.seconds)||!safeCandidate17(report.reference,m,report.options,report.seconds)||!rawEqual17(report.winner,m)||m.wallSec!==report.winner.wallSec||m.videoEngine!==report.winner.videoEngine||m.encoderAcceleration!==report.winner.encoderAcceleration)return null;}
 else if(!fullValid17(m,report.winner,report.options))return null;
 const p={schema:1,compat:COMPAT17,verifiedAt:time,seconds:report.seconds,validationScope:diagnostic?'excerpt':'full',options:{...report.options},base:profileSnapshot17(report.reference),winner:profileSnapshot17(report.winner)};return reusable17(p,p.seconds,time)?p:null;
 }catch(_){return null;}}
async function runAdaptive17({runOne,progress=()=>{},stopped=()=>false,seconds=5,record=()=>{},clock=now,cached=null,profileEnabled=false,invalidate=()=>{},diagnosticOnly=false}){
 if(![5,10].includes(seconds))throw Error('Invalid adaptive duration');
 const start=clock(),report={version:'2.0.7.17.2',compat:COMPAT17,diagnosticOnly,seconds,trials:[],selected:'baseline',options:{...BASE17},profile17:{status:profileEnabled?'miss':'disabled',saved:false},policy:'Bounded coordinate search (up to 13 trials including Flatbush spatial slicing), two baseline and winner runs for optimized choices; >=8% conservative gain; five exact pre-encode hashes and decoded RGB sample PSNR/MAE; max 1.5x excerpt bytes; local exact-project revalidation; no resolution/FPS/effect changes.'};
 const check=()=>{if(stopped())throw Error('Cancelled');},update=()=>{report.elapsedMs=Math.max(0,clock()-start);record(report);},fatal=e=>stopped()||e?.cleanupUnconfirmed||e?.message==='Cancelled';
 let base=null,best=null,opts={...BASE17};
 async function trial(label,o){check();const entry={label,mode:trialMode17(o),options:{...o}};report.trials.push(entry);update();const span=diagnosticOnly?98:20,step=Math.min(span,Math.floor((report.trials.length-1)*span/13));progress('rendering',step,null,'auto17Trial');let session;
  try{session=await runOne(seconds,trialMode17(o),false,(state,p,info,d,frames)=>progress('rendering',Math.min(span,step+Math.floor(Math.max(0,Math.min(100,p||0))*span/1300)),info,'auto17Trial',frames),{optimize:o.parallel,sample:true},{...o,sampleSeconds:seconds});check();const m=structuredClone(session.metrics);entry.metrics=m;entry.fps=m?.wallSec>0?m.frames/m.wallSec:null;entry.valid=validTrial17(m,o,seconds);if(!entry.valid)entry.rejection=o.spatial&&!spatialEvidence172(m,o)?'spatial-no-verified-benefit':'invalid-trial';return entry.valid?m:null;}
  catch(e){entry.error=errorText(e);entry.valid=false;entry.rejection='trial-error';if(fatal(e))throw e;return null;}
  finally{if(session)try{await session.release();}catch(e){throw Object.assign(Error(errorText(e)),{cleanupUnconfirmed:true});}update();}
 }
 if(!diagnosticOnly&&profileEnabled&&reusable17(cached,seconds)){
  report.profile17.status='checking';const m=await trial('profile-revalidation',cached.options);
  if(m&&safeCandidate17(cached.base,m,cached.options,seconds)&&m.videoEngine===cached.winner.videoEngine&&m.encoderAcceleration===cached.winner.encoderAcceleration&&m.wallSec<=cached.winner.wallSec*1.25&&(sameOptions17(cached.options,BASE17)||cached.base.wallSec/m.wallSec>=1.08)){base=cached.base;best=m;opts={...cached.options};report.profile17.status='reused';}else{report.profile17.status='retuned';invalidate('revalidation-failed');}
 }else if(!diagnosticOnly&&cached){report.profile17.status='retuned';invalidate('stale-or-incompatible');}
 if(!best){
  base=await trial('baseline',BASE17);best=base;
  if(base){
   const seen=new Set([JSON.stringify(BASE17)]);
   async function candidate(label,change){const o={...opts,...change};const k=JSON.stringify(o);if(seen.has(k))return;seen.add(k);const m=await trial(label,o),entry=report.trials.at(-1);
    if(!m)return;
    entry.sampleExact=rawEqual17(base,m);entry.qualityOK=qualityOK17(base,m);entry.valid=safeCandidate17(base,m,o,seconds);
    if(!entry.valid){entry.rejection='config-pixel-quality-or-size';return;}
    if(change.cache&&!(m.svgPrefetchStats.repeatKeyMisses<best.svgPrefetchStats.repeatKeyMisses||m.svgPrefetchStats.tileEvictions<best.svgPrefetchStats.tileEvictions)){entry.rejection='cache-no-verified-benefit';return;}
    if(best.wallSec/m.wallSec>=1.08){best=m;opts=o;entry.accepted=true;}else entry.rejection='gain-too-small';update();
   }
   await candidate('direct-transfer',{transfer:true});
   await candidate('alternate-encoder',{engine:best.videoEngine==='canvas'?'direct':'canvas'});
   await candidate('alternate-acceleration',{acceleration:best.encoderAcceleration==='prefer-hardware'?'no-preference':'prefer-hardware'});
   await candidate('backlog-32',{backlog:32});
   const mem=base.crossPlatformDiagnostics.environment.deviceMemoryGiB||0,area=base.width*base.height;
   if(mem>=8&&area<=2560*1440)await candidate('backlog-64',{backlog:64});
   if(mem>=8&&area<=2560*1440)await candidate('queue-3',{queue:3});else await candidate('queue-1',{queue:1});
   if(mem>=8)await candidate('svg-cache-512',{cache:512});
   await candidate('svg-future-prefetch',{prefetch:true,parallel:false});
   await candidate('svg-frame-parallel',{prefetch:false,parallel:true});
   await candidate('svg-spatial-flatbush',{prefetch:false,parallel:false,spatial:true});
   // Conservative remeasurement: the slower winner must beat the faster baseline.
   if(!sameOptions17(opts,BASE17)){
    const secondBase=await trial('baseline-confirm',BASE17);
    const secondBest=await trial('winner-confirm',opts);
    if(secondBase&&safeCandidate17(base,secondBase,BASE17,seconds)&&secondBase.videoEngine===base.videoEngine&&secondBase.encoderAcceleration===base.encoderAcceleration&&secondBest&&safeCandidate17(base,secondBest,opts,seconds)&&secondBest.videoEngine===best.videoEngine&&secondBest.encoderAcceleration===best.encoderAcceleration){
     if(secondBase.wallSec<base.wallSec)base=secondBase;if(secondBest.wallSec>best.wallSec)best=secondBest;
     if(!safeCandidate17(base,best,opts,seconds)||base.wallSec/best.wallSec<1.08){best=base;opts={...BASE17};report.reason='confirmation-gain-too-small';}
    }else{best=base;opts={...BASE17};report.reason='confirmation-invalid';}
   }
  }else report.reason='baseline-invalid';
 }
 check();report.optimizationMs=Math.max(0,clock()-start);report.options={...opts};report.selected=best?(sameOptions17(opts,BASE17)?'baseline':`${trialMode17(opts)}/${best.videoEngine}/${best.encoderAcceleration}/q${opts.queue}/b${opts.backlog}/cache${opts.cache}/prefetch${+opts.prefetch}/parallel${+opts.parallel}/spatial${+!!opts.spatial}`):'baseline';
 report.reason??=report.profile17.status==='reused'?'profile-revalidated':sameOptions17(opts,BASE17)?'baseline-best':'confirmed-faster';
 // Compact profile evidence; no raw pixels, file content, or project hash in report.
 if(base&&best){report.reference=profileSnapshot17(base);report.winner=profileSnapshot17(best);}update();
 if(diagnosticOnly){
  // Trial sessions have already been released. Never call full(), never retain a trial MP4.
  if(!best)report.selected='unverified';
  const metrics=structuredClone(best||report.trials.find(x=>x.metrics)?.metrics||{});
  metrics.comprehensiveDiagnostic17={reportOnly:true,status:best?'verified':'no-verified-candidate',scope:'excerpt-only',fullRender:false};
  metrics.adaptiveRendering17=report;update();check();
  return {file:null,metrics,release:async()=>{}};
 }
 async function full(optimized){check();const o=optimized?opts:BASE17;let session;
  try{session=await runOne(0,null,optimized&&o.transfer,(state,p,info,d,frames)=>progress('rendering',20+Math.floor(Math.max(0,Math.min(98,p||0))*.79),info,d?.startsWith('engine.')?d:'auto17Full',frames),optimized&&o.parallel?{optimize:true,sample:false}:null,optimized?{...o,sampleSeconds:seconds}:null);check();
   if(optimized&&!fullValid17(session.metrics,best,o))throw Error('Final adaptive output failed configuration, audio, packet or sample quality validation');
   const p=session?.metrics?.mp4Diagnostics,m=session?.metrics;if(!m||m.audioMode!=='source'||m.storage!=='opfs'||m.frames!==Math.ceil(m.seconds*m.fps)||!(m.bytes>0)||p?.videoSamples!==m.frames||p?.videoPackets!==m.frames||p?.unencodedFrames!==0||p?.pendingPacketSamples!==0||p?.opfsWriteErrors!==0||!(m.audioEncodedPackets>0))throw Error('Full output failed structural validation');
   return session;
  }catch(e){if(session)try{await session.release();}catch(clean){throw Object.assign(Error(errorText(clean)),{cleanupUnconfirmed:true});}throw e;}
 }
 let result;
 try{result=await full(!!best);}
 catch(e){if(!best||fatal(e))throw e;report.fallbackError=errorText(e);report.selected='baseline';report.options={...BASE17};report.reason='full-fallback';report.profile17.status='fallback';invalidate('full-fallback');update();result=await full(false);}
 result.metrics=structuredClone(result.metrics);result.metrics.adaptiveRendering17=report;update();return result;
}
// V207174: production export never invokes the diagnostic search. Existing
// exact-project evidence is reused without an excerpt; transferable hints only
// cover the isolated texture transport, not codecs or score-specific changes.
function profileRows174(store,nav,time=Date.now()){
 const identity=[nav?.userAgent,nav?.userAgentData?.platform||nav?.platform||null,nav?.hardwareConcurrency??null,nav?.deviceMemory??null];
 return store.entries().filter(r=>{try{const k=JSON.parse(r.key);return Array.isArray(k)&&k.length===6&&k.slice(1,5).every((v,i)=>v===identity[i])&&reusable17(r.profile,r.profile.seconds,time);}catch(_){return false;}}).sort((a,b)=>b.profile.verifiedAt-a.profile.verifiedAt);
}
function hints174(rows){
 const seen=new Set(),out=[];
 for(const {profile:p} of rows){const w=p.winner;if(!sameOptions17(p.options,{...BASE17,transfer:p.options.transfer}))continue;
  const h={env:env166(w),width:w.width,height:w.height,fps:w.fps,fxRendererPiano:w.fxRendererPiano,fxRendererScore:w.fxRendererScore,fxRendererRequested:w.fxRendererRequested,scoreGlow:w.scoreGlow,projectEngine:w.adaptive17.projectEngine,qualitySetting:w.adaptive17.qualitySetting,bitrateSetting:w.adaptive17.bitrateSetting,transfer:p.options.transfer};
  const {transfer,...signature}=h,k=JSON.stringify(signature);if(seen.has(k))continue;seen.add(k);out.push(h);if(out.length>=16)break;
 }return out.filter(h=>h.transfer);
}
function fullStructure174(m){const p=m?.mp4Diagnostics;return !!m&&m.audioMode==='source'&&m.storage==='opfs'&&m.seconds>0&&m.frames===Math.ceil(m.seconds*m.fps)&&m.bytes>0&&p?.videoSamples===m.frames&&p?.videoPackets===m.frames&&p?.unencodedFrames===0&&p?.pendingPacketSamples===0&&p?.opfsWriteErrors===0&&m.audioEncodedPackets>0;}
async function runInstant174({runOne,cached=null,hints=[],stopped=()=>false,progress=()=>{},record=()=>{},invalidate=()=>{},clock=now}){
 const start=clock(),exact=!!cached&&reusable17(cached,cached.seconds),opt=exact&&!sameOptions17(cached.options,BASE17),seconds=exact?cached.seconds:5;
 const report={version:'2.0.7.17.4',compat:COMPAT17,diagnosticOnly:false,instant174:true,seconds,trials:[],selected:'baseline',options:{...BASE17},profile17:{status:exact?'instant-exact':hints.length?'instant-device':'instant-default',saved:false},optimizationMs:0,reason:exact?'exact-profile-no-trial':hints.length?'device-hint-no-trial':'no-profile-no-trial',policy:'No excerpt renders. Exact profile: early raw hash checks and final quality validation. Cross-project: only verified direct-transfer hints, checked inside the actual export. No automatic search.'};
 const check=()=>{if(stopped())throw Error('Cancelled');};const update=()=>{report.elapsedMs=Math.max(0,clock()-start);record(report);};
 let session;
 async function full(useExact,useHints){check();const o=useExact?cached.options:BASE17;report.options={...o};report.selected=useExact?'exact-profile':'baseline';update();
  try{session=await runOne(0,null,useExact&&o.transfer,progress,useExact&&o.parallel?{optimize:true,sample:false}:null,useExact?{...o,sampleSeconds:seconds}:null,useExact?{expected:cached.winner.adaptive17.samples,env:env166(cached.winner),width:cached.winner.width,height:cached.winner.height,fps:cached.winner.fps}:useHints?{hints}:null);check();
   if(!fullStructure174(session.metrics)||useExact&&!fullValid17(session.metrics,cached.winner,o))throw Object.assign(Error('Instant export validation failed'),{instantTransferUnsafe174:useHints&&session.metrics?.instant174?.transfer===true});
   if(useHints&&session.metrics.instant174?.transfer===true){report.selected='direct-transfer';report.options={...BASE17,transfer:true};}
   return session;
  }catch(e){if(session){const s=session;session=null;try{await s.release();}catch(clean){throw Object.assign(Error(errorText(clean)),{cleanupUnconfirmed:true});}}throw e;}
 }
 try{await full(opt,!exact&&hints.length>0);}catch(e){if(stopped()||e?.cleanupUnconfirmed||e?.message==='Cancelled'||(!opt&&!e?.instantTransferUnsafe174))throw e;if(opt)invalidate('instant-validation-failed');report.fallbackError=errorText(e);report.profile17.status='fallback';report.reason='instant-safe-fallback';await full(false,false);}
 session.metrics=structuredClone(session.metrics);session.metrics.adaptiveRendering17=report;update();return session;
}
async function saveReport17(dir,data){const used=new Set();for await(const [entry] of dir.entries())used.add(key(entry));const stem='ScoreMotion-batch-report-'+new Date().toISOString().replace(/[:.]/g,'-');let name=stem+'.json',i=2;while(used.has(key(name)))name=`${stem} (${i++}).json`;
 try{await dir.getFileHandle(name);throw Error('Report filename already exists');}catch(e){if(e.name!=='NotFoundError')throw e;}
 const handle=await dir.getFileHandle(name,{create:true});let writer;try{writer=await handle.createWritable();await writer.write(JSON.stringify(data,null,2));await writer.close();return name;}catch(e){try{await writer?.abort();}catch(_){}try{await dir.removeEntry(name);}catch(_){}throw e;}
}

function mount({blocked,pauseEditor,report,onBatchStart=()=>{},onBatchEnd=()=>{}}){
 const $=id=>document.getElementById(id),d=$('batchDialog20713'),drop=$('batchDrop20713'),input=$('batchFiles20713'),host=$('batchFrame20713');
 let dir=null,worker=null,adding=false,starting=false,notice='',wake=null,ticker=null,benchmarkRun=0,pipelineRun=null,adaptiveRun=0,comprehensiveRun=false,disableDeviceHints174=false,dragJob175=null;
 let storage=null;try{storage=root.localStorage;}catch(_){}const profiles166=profileStore17(storage);let profileCount166=profiles166.count();
 const fmt=ms=>{const sec=Math.max(0,Math.floor((ms||0)/1000));return `${Math.floor(sec/3600)}:${String(Math.floor(sec/60)%60).padStart(2,'0')}:${String(sec%60).padStart(2,'0')}`;};
 const mib=v=>Number.isFinite(v)?(v/1048576).toFixed(1)+' MiB':'—';
 function drawDiag(){queue.tick();const j=queue.active,a=j?.attempts.at(-1);$('batchElapsed207132').textContent=fmt(queue.totalMs+(queue.started===null?0:now()-queue.started));$('batchPhase207132').textContent=a?t(a.stage)+(a.detail?' · '+t(a.detail):'')+(a.stage==='rendering'&&a.frames?` · ${a.frames.completed}/${a.frames.frameCount} frames`:''):'—';$('batchJobTime207132').textContent=a?fmt(a.elapsedMs):'—';$('batchHeap207132').textContent=a?mib(a.heap.latest):'—';$('batchIdle207132').textContent=a?fmt(a.idleMs):'—';$('batchWarning207132').textContent=queue.haltReason?t('halted')+' '+queue.haltReason:a?.idleMs>120000?t('slow'):'';}
 const t=(k,v={})=>root.ScoreI18n?.t('batch20713.'+k,v)||k;
 const downloads=new Map();
 const forgetDownload=j=>{const entry=downloads.get(j);if(entry){URL.revokeObjectURL(entry.url);downloads.delete(j);}};
 const stateLabel=j=>t(j.state==='done'&&j.outputDelivery==='browser-download-requested'?'downloadRequested173':j.state==='done'&&j.outputDelivery==='browser-download-ready'?'downloadReady173':j.state);
 const notify=(str)=>{notice=str;draw();};
 function draw(){
  const q=queue,jobs=q.jobs;const list=$('batchList20713'),scroll=list.scrollTop;dragJob175=null;list.replaceChildren();
  const editable=()=>!q.haltReason&&!q.running&&!adding&&!starting;
  const move=(j,to,action)=>{if(!editable()||!q.move(j,to))return;if(action){const row=list.children[q.jobs.indexOf(j)];row?.querySelector(`[data-queue-action="${action}"]`)?.focus({preventScroll:true});row?.scrollIntoView({block:'nearest'});}};
  for(const [index,j] of jobs.entries()){ const row=document.createElement('li'),left=document.createElement('div'),name=document.createElement('strong'),spec=document.createElement('small'),status=document.createElement('span');
   name.textContent=j.name;const gpu=j.metrics?.crossPlatformDiagnostics?.environment?.gpu;
   const gpuName=[gpu?.piano,gpu?.composer,gpu?.score].find(x=>x?.unmasked&&x.renderer)?.renderer;
   const gpuHint='';
   spec.textContent=[j.info,j.output,gpuName,j.metrics?.pipelineDiagnostics?.mode?'Pipeline: '+j.metrics.pipelineDiagnostics.mode:null,j.metrics?.videoEngine?'Engine: '+j.metrics.videoEngine:null,j.metrics?.encoderAcceleration?'Acceleration: '+j.metrics.encoderAcceleration:null,gpuHint,j.elapsed!==undefined?fmt(j.elapsed*1000):'',j.error,j.cleanupError].filter(Boolean).join(' · ');left.append(name,spec);
   if(j.metrics?.crossPlatformDiagnostics||j.metrics?.comprehensiveDiagnostic17){const details=document.createElement('details'),heading=document.createElement('summary'),body=document.createElement('div');
    const m=j.metrics,fps=m.wallSec>0?(m.frames/m.wallSec).toFixed(1):'—';
    heading.textContent=(m.comprehensiveDiagnostic17?t(m.comprehensiveDiagnostic17.status==='verified'?'comprehensiveVerified171':'comprehensiveUnverified171'):t('adviceTitle'))+' · '+fps+' fps';details.className='batch-advice';
    details.open=!q.running;body.className='batch-advice-body';
    const modern=m.adaptiveRendering17;
    if(modern){const line=document.createElement('p');line.textContent=t('auto17Result',{mode:modern.selected,count:modern.trials.length,seconds:Math.round(modern.optimizationMs/1000)});body.append(line);const status=document.createElement('small');status.textContent=t('profileStatus166.'+modern.profile17.status)+(modern.profile17.saved?' · '+t('profileSaved166'):'')+' · '+modern.reason;body.append(status);}
    const adaptive=m.adaptiveRendering;
    if(adaptive){const line=document.createElement('p');const base=adaptive.trials.find(x=>x.mode==='baseline'),direct=adaptive.trials.find(x=>x.mode==='direct-transfer');
      line.textContent=t('adaptiveResult',{mode:adaptive.selected,baseline:base?.fps?.toFixed(1)||'—',direct:direct?.fps?.toFixed(1)||'—',seconds:Math.round(adaptive.optimizationMs/1000)});body.append(line);
      const reason=document.createElement('small');reason.textContent=t('adaptiveReason.'+adaptive.reason);body.append(reason);
      if(adaptive.profile166){const line=document.createElement('p');line.textContent=t('profileStatus166.'+adaptive.profile166.status)+(adaptive.profile166.saved?' · '+t('profileSaved166'):'');body.append(line);}
      const svg=adaptive.trials.find(x=>x.optimize);if(svg){const line=document.createElement('p');line.textContent=t('adaptiveSvgResult165',{mode:svg.mode,fps:svg.fps?.toFixed(1)||'—',quality:t(svg.sampleExact?'svgExact165':'svgNotExact165'),misses:svg.metrics?.svgOptimization165?.stats?.reused??'—'});body.append(line);if(svg.rejection==='svg-no-verified-work1661'){const why=document.createElement('small');why.textContent=t('svgInactive1661');body.append(why);}}}
    const pipe=m.pipelineDiagnostics;
    for(const id of (!pipe||['baseline','direct-transfer','discard'].includes(pipe.mode)?advise(m):[])){const item=document.createElement('p');item.textContent=t(id);body.append(item);}
    const timings=document.createElement('small');const ms=v=>Number.isFinite(v)?v.toFixed(1)+' ms':'—';
    timings.textContent=t('adviceTimings',{scene:ms(m.scene?.avgMs),compose:ms(m.compose?.avgMs),wait:ms(m.encoderPacketWait?.avgMs),svg:ms(m.svgDecode?.avgMs)});body.append(timings);
    const slowest=Object.entries(m.crossPlatformDiagnostics?.scene||{}).filter(([,v])=>v.samples>0).sort((a,b)=>b[1].avgMs-a[1].avgMs)[0];
    if(slowest){const line=document.createElement('small');line.textContent=t('adviceScene',{name:slowest[0],time:ms(slowest[1].avgMs)});body.append(line);}
    if(pipe){const line=document.createElement('p');const p=pipe.mirror;line.textContent=t('pipelineSummary',{mode:pipe.mode,mirror:ms(p?.mirrorMs/Math.max(1,m.frames)),render:ms(p?.renderMs/Math.max(1,m.frames)),sync:ms(pipe.gpuCompletion?.avgMs)});body.append(line);
      if(pipe.parity?.length){const check=document.createElement('p');check.textContent=t(pipe.parityExact===null?'pipelineNotApplicable':pipe.parityExact?'pipelineExact':'pipelineDifferent',{count:pipe.parity.length});body.append(check);}
      if(pipe.mode==='direct-transfer'){const warning=document.createElement('p');warning.textContent=t('pipelineWarning');body.append(warning);}}
    const scope=document.createElement('small');scope.textContent=t('adviceScope');body.append(scope);details.append(heading,body);left.append(details);
    }
   const entry=downloads.get(j);if(entry){const link=document.createElement('a');link.href=entry.url;link.download=entry.name;link.className='batch-download-link';link.textContent=t('downloadAgain173');link.setAttribute('aria-label',t('downloadAgain173')+' '+entry.name);left.append(link);}
   status.textContent=stateLabel(j)+(j.state==='rendering'?` ${j.progress}%`:'');status.className='batch-status '+j.state;
   const ordinal=document.createElement('span');ordinal.className='batch-order175';ordinal.textContent=String(index+1);row.append(ordinal,left,status);
   if(editable()){
    const actions=document.createElement('div');actions.className='batch-actions175';
    const button=(action,label,caption,handler,disabled=false)=>{const b=document.createElement('button');b.type='button';b.dataset.queueAction=action;b.textContent=caption;b.title=t(label);b.setAttribute('aria-label',t(label)+' '+j.name);b.disabled=disabled;b.onclick=()=>{if(editable())handler();};actions.append(b);return b;};
    const grip=document.createElement('span');grip.textContent='⠿';grip.title=t('drag175');grip.setAttribute('aria-hidden','true');grip.draggable=jobs.length>1;grip.className='batch-grip175';actions.append(grip);grip.addEventListener('dragstart',e=>{if(!editable()||jobs.length<2){e.preventDefault();return;}dragJob175=j;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain','scoremotion-queue-reorder');});
    const clearDrag=()=>{dragJob175=null;for(const item of list.children)item.classList.remove('batch-drop-before175','batch-drop-after175');};
    grip.addEventListener('dragend',clearDrag);
    row.addEventListener('dragover',e=>{if(!editable()||!dragJob175||dragJob175===j)return;e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='move';for(const item of list.children)item.classList.remove('batch-drop-before175','batch-drop-after175');row.classList.add(q.jobs.indexOf(dragJob175)<index?'batch-drop-after175':'batch-drop-before175');});
    row.addEventListener('dragleave',e=>{if(!row.contains(e.relatedTarget))row.classList.remove('batch-drop-before175','batch-drop-after175');});
    row.addEventListener('drop',e=>{if(!editable()||!dragJob175)return;e.preventDefault();e.stopPropagation();const source=dragJob175;clearDrag();move(source,index);});
    button('up','moveUp175','↑',()=>move(j,index-1,'up'),index===0);
    button('down','moveDown175','↓',()=>move(j,index+1,'down'),index===jobs.length-1);
    if(['failed','cancelled'].includes(j.state))button('retry','retryOne175',t('retryOne175'),()=>{notice='';q.retry(j);});
    button('remove','remove','×',()=>{forgetDownload(j);q.jobs.splice(q.jobs.indexOf(j),1);draw();});row.append(actions);
   }list.append(row);
  }list.scrollTop=scroll;
  $('batchQueueHint207175').textContent=jobs.length?t(editable()?'queueOrder175':'queueLocked175'):'';
  $('batchQueueHint207175').hidden=!jobs.length;
  $('batchCount20713').textContent=t('count',{done:jobs.filter(j=>j.state==='done'||j.state==='diagnosed').length,total:jobs.length});
  const progress=jobs.length?Math.round(jobs.reduce((s,j)=>s+(['done','diagnosed','failed'].includes(j.state)?100:['loading','rendering','saving'].includes(j.state)?j.progress:0),0)/jobs.length):0;
  $('batchProgress20713').value=progress;$('batchPercent20713').textContent=progress+'%';
  $('batchFolderName20713').textContent=dir?t('chosenFolder173',{name:dir.name}):t('noFolder');$('batchNotice20713').textContent=notice;
  $('batchDestinationHint207173').textContent=t(dir?'folderHint173':'downloadHint173');
  $('batchDefault207173').hidden=!dir;$('batchDefault207173').disabled=q.running||adding||starting;
  const reason=q.haltReason?t('halted'):q.running||adding||starting?t('batchWorking173'):!jobs.length?t('addFirst173'):!jobs.some(j=>pending175(j))?t('noPending173'):jobs.some(j=>j.state==='cancelled')?t('resumeCancelled175'):'';
  $('batchStartHint207173').textContent=reason;$('batchStartHint207173').hidden=!reason;
  $('batchStart20713').disabled=!!q.haltReason||q.running||adding||starting||!jobs.some(j=>pending175(j));
  $('batchBenchmark207161').disabled=!!q.haltReason||q.running||adding||starting||!jobs.some(j=>pending175(j,true));
  $('batchSingleBenchmark207171').disabled=$('batchStart20713').disabled;
  $('batchAuto207164').disabled=$('batchStart20713').disabled;
  $('batchAutoSeconds207164').disabled=q.running||starting||adding;
  $('batchRemember166').disabled=q.running||starting||adding;
  $('batchClearProfiles166').disabled=q.running||starting||adding;
  $('batchProfileCount166').textContent=t('profileCount166',{count:profileCount166});
  $('batchPipeline207163').disabled=q.running||starting||adding;
  $('batchPause20713').disabled=!q.running||q.pause||q.stop;$('batchStop20713').disabled=!q.running||q.stop;
  $('batchRetry20713').disabled=!!q.haltReason||q.running||adding||starting||!jobs.some(j=>['failed','cancelled'].includes(j.state));
  $('batchClear20713').disabled=!!q.haltReason||q.running||adding||starting||!jobs.length;$('batchClose20713').disabled=q.running||adding||starting;
  $('batchFolder20713').disabled=q.running||adding||starting;input.disabled=q.running||adding||starting;drop.classList.toggle('disabled',input.disabled);
  $('batchReport20713').disabled=!jobs.some(j=>j.attempts.length);drawDiag();
 }
 async function add(files){if(queue.running||adding||starting)return;adding=true;notice='';draw();const errors=[];
  try{for(const file of files){if(!/\.scoremotion$/i.test(file.name)){errors.push(file.name+': '+t('wrongFormat'));continue;}
   if(queue.jobs.length>=100){errors.push(t('limit'));break;}

   try{const zip=await root.ScoreProjectArchive.inspect(file),m=root.ScoreProjectArchive.validateManifest(await zip.json('project.json')),c=m.settings.controls;
    const ratio=c.aspectRatio==='custom'?`${c.customAspectWidth}:${c.customAspectHeight}`:c.aspectRatio;const info=[ratio,c.resolution|| (c.outputQuality?c.outputQuality+'p':''),c.fps?c.fps+' fps':''].filter(Boolean).join(' · ');queue.add(file,info);
   }catch(e){errors.push(file.name+': '+String(e?.message||e));}
  }}finally{adding=false;notice=errors.join('\n');draw();}}
 async function runOne(job,progress,seconds=benchmarkRun,pipeline=pipelineRun,adaptiveTransfer=false,svgProfile165=null,adaptive17=null,instant174=null){
  const frame=document.createElement('iframe');frame.title='ScoreMotion batch render';frame.tabIndex=-1;frame.setAttribute('aria-hidden','true');
  const url=new URL(location.href);url.search='?browser-local=1&scoremotion-batch-worker=1';url.hash='';frame.src=url.href;host.hidden=false;host.append(frame);worker=frame;
  let api,disposed=false;
  const uncertain=e=>Object.assign(Error(errorText(e)),{cleanupUnconfirmed:true});
  const dispose=async()=>{if(disposed)return;disposed=true;let failure;try{await bounded(Promise.resolve().then(()=>api?.dispose()),30000,t('cleanupTimeout'));}catch(e){failure=e;}finally{frame.remove();host.hidden=true;if(worker===frame)worker=null;}if(failure)throw uncertain(failure);};
  try{
   const deadline=Date.now()+60000;while(!(api=frame.contentWindow?.ScoreBatchWorkerV20713)){if(queue.stop)throw Error('Cancelled');if(Date.now()>deadline)throw Error(t('workerTimeout'));await new Promise(r=>setTimeout(r,100));}
   if(queue.stop)throw Error('Cancelled');
   const file=new frame.contentWindow.File([job.file],job.name,{type:job.file.type,lastModified:job.file.lastModified});
   // Stop is cooperative. If it does not settle, destroy the workspace and
   // halt the queue rather than overlap another encoder with an uncertain cleanup.
   let poll,stopAt=null;
   const cancelled=new Promise((_,reject)=>{poll=setInterval(()=>{if(queue.stop){stopAt??=now();if(now()-stopAt>=30000)reject(uncertain(t('cancelTimeout')));}},250);});
   let result;try{result=await Promise.race([api.render(file,(s,p,info,detail,frames)=>progress(s,p,info,detail,frames),seconds,pipeline,adaptiveTransfer,svgProfile165,adaptive17,instant174),cancelled]);}finally{clearInterval(poll);}
   return {file:result.file,metrics:result.metrics,release:dispose};
  }catch(e){try{await dispose();}catch(clean){e=uncertain(`${errorText(e)}; cleanup: ${errorText(clean)}`);}throw e;}
 }
 async function run(job,progress){
  delete job.profileKey17;
  if(!adaptiveRun)return runOne(job,progress);
  const remember=$('batchRemember166').checked,nav=root.navigator,rows=remember?profileRows174(profiles166,nav):[];
  // Only hash when there is an exact candidate to look up, or when explicitly diagnosing.
  let cached=null;
  if(remember&&(comprehensiveRun||rows.some(r=>!sameOptions17(r.profile.options,BASE17)))){progress('loading',0,null,'profileHash166');try{
   const k=await profileKey17(job.file,root.ScoreProjectArchive,nav,adaptiveRun);job.profileKey17=k;
   if(!comprehensiveRun&&k){const parts=JSON.parse(k);const found=rows.find(r=>JSON.parse(r.key).slice(0,5).every((v,i)=>v===parts[i]));if(found){cached=found.profile;job.profileKey17=found.key;}}
  }catch(_){} }
  if(queue.stop)throw Error('Cancelled');
  const args={stopped:()=>queue.stop,progress,cached,invalidate:reason=>{if(job.profileKey17)profiles166.markStale(job.profileKey17,reason);},record:data=>{job.attempts.at(-1).adaptiveRendering17=data;},runOne:(seconds,mode,direct,update,svg,options,instant)=>runOne(job,update,seconds,mode,direct,svg,options,instant)};
  if(!comprehensiveRun){const result=await runInstant174({...args,hints:disableDeviceHints174?[]:hints174(rows)});if(result.metrics?.adaptiveRendering17?.fallbackError)disableDeviceHints174=true;return result;}
  return runAdaptive17({...args,seconds:adaptiveRun,diagnosticOnly:true,profileEnabled:!!job.profileKey17});
 }
 const queue=new Queue({run,save:async(blob,name,metrics,job)=>{const outputName=metrics?.benchmark?(metrics.pipelineDiagnostics?.mode==='direct-transfer'?Array.from(cleanStem(name)).slice(0,40).join('')+' (benchmark-10s-direct-transfer).scoremotion':cleanStem(name)+' (benchmark-10s).scoremotion'):name;
  if(dir){const saved=await saveVideo(dir,blob,outputName);forgetDownload(job);job.outputDelivery='folder-saved';return saved;}
  const entry=await prepareDownload173(blob,outputName);forgetDownload(job);downloads.set(job,entry);job.outputDelivery='browser-download-ready';
  try{requestDownload173(entry);job.outputDelivery='browser-download-requested';}catch(e){console.warn('Batch download request failed; manual link retained',e);}return entry.name;},changed:draw,completed:job=>{const key=job.profileKey17,r=job.metrics?.adaptiveRendering17;if(!key||!r||r.instant174)return;const p=makeProfile17(r,job.metrics);if(p){r.profile17.saved=profiles166.put(key,p);profileCount166=profiles166.count();const a=job.attempts.at(-1);if(a.adaptiveRendering17?.profile17)a.adaptiveRendering17.profile17.saved=r.profile17.saved;}}});
 $('openBatch20713').addEventListener('click',()=>{if(blocked()){report?.(t('busy'),true);return;}pauseEditor();d.showModal();draw();});
 $('batchClose20713').onclick=()=>{if(!queue.running&&!adding&&!starting)d.close();};d.addEventListener('cancel',e=>{if(queue.running||adding||starting)e.preventDefault();});
 input.addEventListener('change',()=>{const files=Array.from(input.files||[]);input.value='';void add(files);});
 for(const ev of ['dragenter','dragover','dragleave','drop'])drop.addEventListener(ev,e=>{e.preventDefault();e.stopPropagation();if(input.disabled)return;drop.classList.toggle('dragging',ev==='dragenter'||ev==='dragover');if(ev==='dragover'&&e.dataTransfer)e.dataTransfer.dropEffect='copy';if(ev==='drop')void add(Array.from(e.dataTransfer?.files||[]));});
 d.addEventListener('dragover',e=>e.preventDefault());d.addEventListener('drop',e=>e.preventDefault());
 $('batchFolder20713').onclick=async()=>{if(queue.running||adding||starting)return;starting=true;draw();try{if(!root.showDirectoryPicker)throw Error(t('folderUnsupported173'));dir=await root.showDirectoryPicker({mode:'readwrite'});notice='';}catch(e){if(e.name!=='AbortError')notify(e.message);}finally{starting=false;draw();}};
 $('batchDefault207173').onclick=()=>{if(queue.running||adding||starting)return;dir=null;notice='';draw();};
 function downloadReport171(data){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='ScoreMotion-batch-report.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 async function startBatch(benchmarkSeconds,pipelineMode=null,adaptiveSeconds=0,comprehensive=false){if(queue.running||queue.haltReason||adding||starting)return;if(blocked()){notify(t('busy'));return;}starting=true;notice='';draw();try{
  let reportDir=dir;
  if(dir){try{if(await dir.queryPermission({mode:'readwrite'})!=='granted'&&await dir.requestPermission({mode:'readwrite'})!=='granted')throw Error(t('permission'));}catch(e){if(!comprehensive)throw Error(t('folderPermission173')+' · '+errorText(e));reportDir=null;}}

  // Wake lock is opportunistic, not a promise of background execution.
  try{wake=await navigator.wakeLock?.request('screen');}catch(_){}try{await onBatchStart();}catch(_){}ticker=setInterval(drawDiag,1000);benchmarkRun=benchmarkSeconds;pipelineRun=pipelineMode;adaptiveRun=adaptiveSeconds;comprehensiveRun=comprehensive;disableDeviceHints174=false;await queue.start(benchmarkSeconds,{comprehensive});if(adaptiveRun){const data=queue.report();try{if(!reportDir){downloadReport171(data);notify(t(comprehensive?'comprehensiveDownload171':'reportDownload173'));}else{const name=await saveReport17(reportDir,data);notify(t('auto17ReportSaved',{name}));}}catch(e){if(comprehensive){try{downloadReport171(data);notify(t('comprehensiveDownload171'));}catch(_){notify(t('auto17ReportFailed')+' · '+errorText(e));}}else notify(t('auto17ReportFailed')+' · '+errorText(e));}}else if(!dir&&queue.jobs.some(j=>downloads.has(j))){notify(t('downloadsNotice173'));}
 }catch(e){notify(e.message);}finally{clearInterval(ticker);ticker=null;try{await wake?.release();}catch(_){}wake=null;benchmarkRun=0;pipelineRun=null;adaptiveRun=0;comprehensiveRun=false;starting=false;try{await onBatchEnd();}catch(_){}if(queue.stop&&!queue.haltReason&&queue.jobs.some(j=>j.state==='cancelled'))notice=t('stoppedResume175')+(notice?' · '+notice:'');draw();}}
 $('batchStart20713').onclick=()=>startBatch(0);
 $('batchAuto207164').onclick=()=>startBatch(0,null,5);
 $('batchClearProfiles166').onclick=()=>{const ok=profiles166.clear();profileCount166=profiles166.count();notify(t(ok?'profileCleared166':'profileUnavailable166'));};
 $('batchBenchmark207161').onclick=()=>startBatch(0,null,Number($('batchAutoSeconds207164').value),true);
 $('batchSingleBenchmark207171').onclick=()=>startBatch(10,$('batchPipeline207163').value);
 $('batchPause20713').onclick=()=>{queue.pause=true;notify(t('pauseRequested'));};
 $('batchStop20713').onclick=()=>{queue.stop=true;if(queue.active?.state!=='saving'&&queue.active?.attempts.at(-1)?.stage!=='cleanup')try{worker?.contentWindow?.ScoreBatchWorkerV20713?.cancel();}catch(e){console.warn('Batch cancel request failed',e);}notify(t('stopRequested'));};
 $('batchRetry20713').onclick=()=>{notice='';queue.retry();};$('batchClear20713').onclick=()=>{for(const j of downloads.keys())forgetDownload(j);queue.jobs=[];notice='';draw();};
 $('batchReport20713').onclick=()=>{queue.tick();downloadReport171(queue.report());};
 document.addEventListener('scorevideo:languagechange',draw);root.addEventListener('beforeunload',e=>{if(queue.running){e.preventDefault();e.returnValue='';}});draw();
 return {get open(){return d.open;},get running(){return queue.running;}};
}
const api={Queue,saveVideo,prepareDownload173,requestDownload173,safeStem,mount,bounded,advise,runAdaptive164,adaptiveTrialValid,sameAdaptiveConfig,runAdaptive165,validSamples165,equalSamples165,validSvg165,profileStore166,profileKey166,validProfile166,makeProfile166,sameProfileConfig166,svgExercised165,runAdaptive17,validOptions17,validTrial17,fullValid17,safeCandidate17,profileStore17,profileKey17,reusable17,makeProfile17,BASE17,saveReport17,runInstant174,profileRows174,hints174,fullStructure174};root.ScoreBatchV20713=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
