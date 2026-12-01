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
// Diagnostic times are monotonic; heap readings are Chromium JS heap only.
const now=()=>globalThis.performance?.now?.()??Date.now();
function heap(){const v=globalThis.performance?.memory?.usedJSHeapSize;return Number.isFinite(v)?v:null;}
function errorText(e){return String(e?.message||e).slice(0,4000);}
function bounded(p,ms,label){let timer;return Promise.race([Promise.resolve(p),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label)),ms);})]).finally(()=>clearTimeout(timer));}
class Queue{
 constructor({run,save,changed=()=>{},clock=now,sample=heap}){this.run=run;this.save=save;this.changed=changed;this.clock=clock;this.sample=sample;this.jobs=[];this.running=false;this.pause=false;this.stop=false;this.active=null;this.haltReason='';this.totalMs=0;this.started=null;}
 add(file,info){const job={file,name:file.name,info,state:'waiting',progress:0,attempts:[]};this.jobs.push(job);this.changed();return job;}
 phase(job,stage,progress,detail,frames){const a=job.attempts.at(-1),t=this.clock();if(!a)return;
  if(a.stage!==stage){a.phases.push({stage,atMs:Math.max(0,t-a.startMs)});a.stage=stage;a.detail=null;a.lastAdvanceMs=t;}
  if(Number.isFinite(progress)&&progress>job.progress){job.progress=Math.min(100,Math.max(0,progress));a.lastAdvanceMs=t;}
  if(frames&&Number.isFinite(frames.completed)&&Number.isFinite(frames.frameCount)&&frames.frameCount>0){const completed=Math.max(0,Math.min(frames.frameCount,frames.completed));if(completed>(a.frames?.completed??0))a.lastAdvanceMs=t;a.frames={completed,frameCount:frames.frameCount};}
  if(detail&&detail!==a.detail){a.detail=detail;a.details??=[];if(a.details.length<200)a.details.push({stage,detail,atMs:Math.max(0,t-a.startMs)});a.lastAdvanceMs=t;}
 }
 recordHeap(a,key){try{const v=this.sample();if(Number.isFinite(v)){a.heap[key]=v;a.heap.peak=Math.max(a.heap.peak||0,v);}}catch(_){} }
 tick(){const j=this.active,a=j?.attempts.at(-1);if(a){this.recordHeap(a,'latest');a.elapsedMs=Math.max(0,this.clock()-a.startMs);a.idleMs=Math.max(0,this.clock()-a.lastAdvanceMs);} }
 async start(){if(this.running||this.haltReason)return;this.running=true;this.pause=false;this.stop=false;this.started=this.clock();
 try{this.changed();for(const job of this.jobs){if(this.stop||this.pause||this.haltReason)break;if(job.state!=='waiting')continue;
  this.active=job;job.state='loading';job.progress=0;job.error='';job.cleanupError='';delete job.output;delete job.metrics;delete job.elapsed;
  const t=this.clock(),a={number:job.attempts.length+1,startedAt:new Date().toISOString(),startMs:t,lastAdvanceMs:t,stage:'loading',phases:[{stage:'loading',atMs:0}],heap:{},cleanup:'pending'};job.attempts.push(a);this.recordHeap(a,'before');let session,accept=true;
  try{this.changed();session=await this.run(job,(state,progress,info,detail,frames)=>{if(!accept||this.active!==job)return;job.state=state;this.phase(job,state,progress,detail,frames);if(info)job.info=info;this.changed();});accept=false;
   if(this.stop)throw Error('Cancelled');if(!session?.file||!Number.isFinite(session.file.size)||session.file.size===0)throw Error('Empty render result');job.metrics=session.metrics;a.metrics=session.metrics;a.outputBytes=session.file.size;job.state='saving';this.phase(job,'saving',99);this.changed();
   job.output=await this.save(session.file,job.name);job.state='done';job.progress=100;
  }catch(e){accept=false;a.failureStage=a.stage;a.error=job.error=errorText(e);job.state=this.stop&&job.state!=='saving'&&!e?.cleanupUnconfirmed?'cancelled':'failed';if(e?.cleanupUnconfirmed){job.cleanupError=errorText(e);a.cleanup='unconfirmed';this.haltReason=job.cleanupError;this.stop=true;}}
  finally{accept=false;const terminal=job.state;this.phase(job,'cleanup');this.changed();try{if(session){await session.release();if(a.cleanup!=='unconfirmed')a.cleanup='released';}else if(a.cleanup!=='unconfirmed'){a.cleanup='workspace disposed by runner or not created';}}catch(e){job.cleanupError=errorText(e);a.cleanup='unconfirmed';this.haltReason=job.cleanupError;this.stop=true;}finally{session=null;this.recordHeap(a,'after');a.result=terminal;a.output=job.output||null;a.cleanupError=job.cleanupError||null;a.elapsedMs=Math.max(0,this.clock()-t);a.finishedAt=new Date().toISOString();delete a.startMs;delete a.lastAdvanceMs;delete a.idleMs;job.elapsed=a.elapsedMs/1000;this.active=null;this.changed();}}
 }}finally{this.totalMs+=Math.max(0,this.clock()-this.started);this.started=null;this.running=false;this.active=null;this.changed();}}
 retry(){if(this.running||this.haltReason)return;for(const j of this.jobs)if(['failed','cancelled'].includes(j.state)){j.state='waiting';j.progress=0;j.error='';j.cleanupError='';}this.changed();}
 report(){return {version:'2.0.7.13.2',createdAt:new Date().toISOString(),totalElapsedMs:Math.round(this.totalMs+(this.started===null?0:Math.max(0,this.clock()-this.started))),haltReason:this.haltReason||null,heapScope:'Chromium JavaScript heap only; not GPU, native, or total process memory; GC is not forced',jobs:this.jobs.map(({name,info,state,progress,output,error,cleanupError,elapsed,metrics,attempts})=>({name,info,state,progress,output,error,cleanupError,elapsed,metrics,attempts:attempts.map(({startMs,lastAdvanceMs,...rest})=>rest)}))};}
}
function mount({blocked,pauseEditor,report}){
 const $=id=>document.getElementById(id),d=$('batchDialog20713'),drop=$('batchDrop20713'),input=$('batchFiles20713'),host=$('batchFrame20713');
 let dir=null,worker=null,adding=false,starting=false,notice='',wake=null,ticker=null;
 const fmt=ms=>{const sec=Math.max(0,Math.floor((ms||0)/1000));return `${Math.floor(sec/3600)}:${String(Math.floor(sec/60)%60).padStart(2,'0')}:${String(sec%60).padStart(2,'0')}`;};
 const mib=v=>Number.isFinite(v)?(v/1048576).toFixed(1)+' MiB':'—';
 function drawDiag(){queue.tick();const j=queue.active,a=j?.attempts.at(-1);$('batchElapsed207132').textContent=fmt(queue.totalMs+(queue.started===null?0:now()-queue.started));$('batchPhase207132').textContent=a?t(a.stage)+(a.detail?' · '+t(a.detail):'')+(a.stage==='rendering'&&a.frames?` · ${a.frames.completed}/${a.frames.frameCount} frames`:''):'—';$('batchJobTime207132').textContent=a?fmt(a.elapsedMs):'—';$('batchHeap207132').textContent=a?mib(a.heap.latest):'—';$('batchIdle207132').textContent=a?fmt(a.idleMs):'—';$('batchWarning207132').textContent=queue.haltReason?t('halted')+' '+queue.haltReason:a?.idleMs>120000?t('slow'):'';}
 const t=(k,v={})=>root.ScoreI18n?.t('batch20713.'+k,v)||k;
 const stateLabel=j=>t(j.state);
 const notify=(str)=>{notice=str;draw();};
 function draw(){
  const q=queue,jobs=q.jobs;const list=$('batchList20713');list.replaceChildren();
  for(const j of jobs){const row=document.createElement('li'),left=document.createElement('div'),name=document.createElement('strong'),spec=document.createElement('small'),status=document.createElement('span');
   name.textContent=j.name;spec.textContent=[j.info,j.output,j.elapsed!==undefined?fmt(j.elapsed*1000):'',j.error,j.cleanupError].filter(Boolean).join(' · ');left.append(name,spec);status.textContent=stateLabel(j)+(j.state==='rendering'?` ${j.progress}%`:'');status.className='batch-status '+j.state;
   row.append(left,status);if(!q.haltReason&&!q.running&&!adding&&!starting){const b=document.createElement('button');b.type='button';b.textContent='×';b.title=t('remove');b.setAttribute('aria-label',t('remove')+' '+j.name);b.onclick=()=>{q.jobs.splice(q.jobs.indexOf(j),1);draw();};row.append(b);}list.append(row);
  }
  $('batchCount20713').textContent=t('count',{done:jobs.filter(j=>j.state==='done').length,total:jobs.length});
  const progress=jobs.length?Math.round(jobs.reduce((s,j)=>s+(['done','failed'].includes(j.state)?100:['loading','rendering','saving'].includes(j.state)?j.progress:0),0)/jobs.length):0;
  $('batchProgress20713').value=progress;$('batchPercent20713').textContent=progress+'%';
  $('batchFolderName20713').textContent=dir?.name||t('noFolder');$('batchNotice20713').textContent=notice;
  $('batchStart20713').disabled=!!q.haltReason||q.running||adding||starting||!dir||!jobs.some(j=>j.state==='waiting');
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
 async function run(job,progress){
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
   let result;try{result=await Promise.race([api.render(file,(s,p,info,detail,frames)=>progress(s,p,info,detail,frames)),cancelled]);}finally{clearInterval(poll);}
   return {file:result.file,metrics:result.metrics,release:dispose};
  }catch(e){try{await dispose();}catch(clean){e=uncertain(`${errorText(e)}; cleanup: ${errorText(clean)}`);}throw e;}
 }
 const queue=new Queue({run,save:(blob,name)=>saveVideo(dir,blob,name),changed:draw});
 $('openBatch20713').addEventListener('click',()=>{if(blocked()){report?.(t('busy'),true);return;}pauseEditor();d.showModal();draw();});
 $('batchClose20713').onclick=()=>{if(!queue.running&&!adding&&!starting)d.close();};d.addEventListener('cancel',e=>{if(queue.running||adding||starting)e.preventDefault();});
 input.addEventListener('change',()=>{const files=Array.from(input.files||[]);input.value='';void add(files);});
 for(const ev of ['dragenter','dragover','dragleave','drop'])drop.addEventListener(ev,e=>{e.preventDefault();e.stopPropagation();if(input.disabled)return;drop.classList.toggle('dragging',ev==='dragenter'||ev==='dragover');if(ev==='dragover'&&e.dataTransfer)e.dataTransfer.dropEffect='copy';if(ev==='drop')void add(Array.from(e.dataTransfer?.files||[]));});
 d.addEventListener('dragover',e=>e.preventDefault());d.addEventListener('drop',e=>e.preventDefault());
 $('batchFolder20713').onclick=async()=>{try{if(!root.showDirectoryPicker)throw Error(t('unsupported'));dir=await root.showDirectoryPicker({mode:'readwrite'});notice='';draw();}catch(e){if(e.name!=='AbortError')notify(e.message);}};
 $('batchStart20713').onclick=async()=>{if(queue.running||queue.haltReason||!dir||adding||starting)return;if(blocked()){notify(t('busy'));return;}starting=true;notice='';draw();try{if(await dir.queryPermission({mode:'readwrite'})!=='granted'&&await dir.requestPermission({mode:'readwrite'})!=='granted')throw Error(t('permission'));
  // Wake lock is opportunistic, not a promise of background execution.
  try{wake=await navigator.wakeLock?.request('screen');}catch(_){}ticker=setInterval(drawDiag,1000);await queue.start();
 }catch(e){notify(e.message);}finally{clearInterval(ticker);ticker=null;try{await wake?.release();}catch(_){}wake=null;starting=false;draw();}};
 $('batchPause20713').onclick=()=>{queue.pause=true;notify(t('pauseRequested'));};
 $('batchStop20713').onclick=()=>{queue.stop=true;if(queue.active?.state!=='saving'&&queue.active?.attempts.at(-1)?.stage!=='cleanup')try{worker?.contentWindow?.ScoreBatchWorkerV20713?.cancel();}catch(e){console.warn('Batch cancel request failed',e);}notify(t('stopRequested'));};
 $('batchRetry20713').onclick=()=>{notice='';queue.retry();};$('batchClear20713').onclick=()=>{queue.jobs=[];notice='';draw();};
 $('batchReport20713').onclick=()=>{queue.tick();const data=queue.report();const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='ScoreMotion-batch-report.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 document.addEventListener('scorevideo:languagechange',draw);root.addEventListener('beforeunload',e=>{if(queue.running){e.preventDefault();e.returnValue='';}});draw();
 return {get open(){return d.open;},get running(){return queue.running;}};
}
const api={Queue,saveVideo,safeStem,mount,bounded};root.ScoreBatchV20713=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
