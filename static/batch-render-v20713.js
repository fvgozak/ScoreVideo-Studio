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
 catch(e){try{await writer?.abort();}catch(_){}try{await dir.removeEntry(candidate);}catch(_){}throw e;}
}
class Queue{
 constructor({run,save,changed=()=>{}}){this.run=run;this.save=save;this.changed=changed;this.jobs=[];this.running=false;this.pause=false;this.stop=false;this.active=null;}
 add(file,info){const job={file,name:file.name,info,state:'waiting',progress:0};this.jobs.push(job);this.changed();return job;}
 async start(){if(this.running)return;this.running=true;this.pause=false;this.stop=false;this.changed();
 try{for(const job of this.jobs){if(this.stop||this.pause)break;if(job.state!=='waiting')continue;
  this.active=job;job.state='loading';job.progress=0;job.error='';const start=Date.now();let session;
  try{this.changed();session=await this.run(job,(state,progress,info)=>{job.state=state;job.progress=progress;if(info)job.info=info;this.changed();});
   if(this.stop)throw Error('Cancelled');job.state='saving';job.progress=99;this.changed();
   job.output=await this.save(session.file,job.name);job.metrics=session.metrics;job.state='done';job.progress=100;
  }catch(e){job.state=this.stop&&job.state!=='saving'?'cancelled':'failed';job.error=String(e?.message||e);}
  finally{try{await session?.release();}catch(e){job.cleanupError=String(e?.message||e);this.stop=true;}job.elapsed=(Date.now()-start)/1000;this.active=null;this.changed();}
 }}finally{this.running=false;this.active=null;this.changed();}}
 retry(){if(this.running)return;for(const j of this.jobs)if(['failed','cancelled'].includes(j.state)){j.state='waiting';j.progress=0;j.error='';}this.changed();}
}
function mount({blocked,pauseEditor,report}){
 const $=id=>document.getElementById(id),d=$('batchDialog20713'),drop=$('batchDrop20713'),input=$('batchFiles20713'),host=$('batchFrame20713');
 let dir=null,worker=null,adding=false,starting=false,notice='',wake=null;
 const t=(k,v={})=>root.ScoreI18n?.t('batch20713.'+k,v)||k;
 const stateLabel=j=>t(j.state);
 const notify=(str)=>{notice=str;draw();};
 function draw(){
  const q=queue,jobs=q.jobs;const list=$('batchList20713');list.replaceChildren();
  for(const j of jobs){const row=document.createElement('li'),left=document.createElement('div'),name=document.createElement('strong'),spec=document.createElement('small'),status=document.createElement('span');
   name.textContent=j.name;spec.textContent=[j.info,j.output,j.error,j.cleanupError].filter(Boolean).join(' · ');left.append(name,spec);status.textContent=stateLabel(j)+(j.state==='rendering'?` ${j.progress}%`:'');status.className='batch-status '+j.state;
   row.append(left,status);if(!q.running&&!adding&&!starting){const b=document.createElement('button');b.type='button';b.textContent='×';b.title=t('remove');b.setAttribute('aria-label',t('remove')+' '+j.name);b.onclick=()=>{q.jobs.splice(q.jobs.indexOf(j),1);draw();};row.append(b);}list.append(row);
  }
  $('batchCount20713').textContent=t('count',{done:jobs.filter(j=>j.state==='done').length,total:jobs.length});
  const progress=jobs.length?Math.round(jobs.reduce((s,j)=>s+(['done','failed'].includes(j.state)?100:['loading','rendering','saving'].includes(j.state)?j.progress:0),0)/jobs.length):0;
  $('batchProgress20713').value=progress;$('batchPercent20713').textContent=progress+'%';
  $('batchFolderName20713').textContent=dir?.name||t('noFolder');$('batchNotice20713').textContent=notice;
  $('batchStart20713').disabled=q.running||adding||starting||!dir||!jobs.some(j=>j.state==='waiting');
  $('batchPause20713').disabled=!q.running||q.pause||q.stop;$('batchStop20713').disabled=!q.running||q.stop;
  $('batchRetry20713').disabled=q.running||adding||starting||!jobs.some(j=>['failed','cancelled'].includes(j.state));
  $('batchClear20713').disabled=q.running||adding||starting||!jobs.length;$('batchClose20713').disabled=q.running||adding||starting;
  $('batchFolder20713').disabled=q.running||adding||starting;input.disabled=q.running||adding||starting;drop.classList.toggle('disabled',input.disabled);
  $('batchReport20713').disabled=q.running||!jobs.some(j=>['done','failed','cancelled'].includes(j.state));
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
  let api;
  const dispose=async()=>{let failure;try{await api?.dispose();}catch(e){failure=e;}finally{frame.remove();host.hidden=true;if(worker===frame)worker=null;}if(failure)throw failure;};
  try{
   const deadline=Date.now()+60000;while(!(api=frame.contentWindow?.ScoreBatchWorkerV20713)){if(queue.stop)throw Error('Cancelled');if(Date.now()>deadline)throw Error(t('workerTimeout'));await new Promise(r=>setTimeout(r,100));}
   if(queue.stop)throw Error('Cancelled');
   const file=new frame.contentWindow.File([job.file],job.name,{type:job.file.type,lastModified:job.file.lastModified});
   const result=await api.render(file,(s,p,info)=>progress(s,p,info));return {file:result.file,metrics:result.metrics,release:dispose};
  }catch(e){try{await dispose();}catch(clean){e=new Error(`${e.message}; cleanup: ${clean.message}`);queue.stop=true;}throw e;}
 }
 const queue=new Queue({run,save:(blob,name)=>saveVideo(dir,blob,name),changed:draw});
 $('openBatch20713').addEventListener('click',()=>{if(blocked()){report?.(t('busy'),true);return;}pauseEditor();d.showModal();draw();});
 $('batchClose20713').onclick=()=>{if(!queue.running&&!adding&&!starting)d.close();};d.addEventListener('cancel',e=>{if(queue.running||adding||starting)e.preventDefault();});
 input.addEventListener('change',()=>{const files=Array.from(input.files||[]);input.value='';void add(files);});
 for(const ev of ['dragenter','dragover','dragleave','drop'])drop.addEventListener(ev,e=>{e.preventDefault();e.stopPropagation();if(input.disabled)return;drop.classList.toggle('dragging',ev==='dragenter'||ev==='dragover');if(ev==='dragover'&&e.dataTransfer)e.dataTransfer.dropEffect='copy';if(ev==='drop')void add(Array.from(e.dataTransfer?.files||[]));});
 d.addEventListener('dragover',e=>e.preventDefault());d.addEventListener('drop',e=>e.preventDefault());
 $('batchFolder20713').onclick=async()=>{try{if(!root.showDirectoryPicker)throw Error(t('unsupported'));dir=await root.showDirectoryPicker({mode:'readwrite'});notice='';draw();}catch(e){if(e.name!=='AbortError')notify(e.message);}};
 $('batchStart20713').onclick=async()=>{if(queue.running||!dir||adding||starting)return;starting=true;notice='';draw();try{if(await dir.queryPermission({mode:'readwrite'})!=='granted'&&await dir.requestPermission({mode:'readwrite'})!=='granted')throw Error(t('permission'));
  // Wake lock is opportunistic, not a promise of background execution.
  try{wake=await navigator.wakeLock?.request('screen');}catch(_){}await queue.start();
 }catch(e){notify(e.message);}finally{try{await wake?.release();}catch(_){}wake=null;starting=false;draw();}};
 $('batchPause20713').onclick=()=>{queue.pause=true;notify(t('pauseRequested'));};
 $('batchStop20713').onclick=()=>{queue.stop=true;if(queue.active?.state!=='saving')worker?.contentWindow?.ScoreBatchWorkerV20713?.cancel();notify(t('stopRequested'));};
 $('batchRetry20713').onclick=()=>{notice='';queue.retry();};$('batchClear20713').onclick=()=>{queue.jobs=[];notice='';draw();};
 $('batchReport20713').onclick=()=>{const data=queue.jobs.map(({name,info,state,output,error,cleanupError,elapsed,metrics})=>({name,info,state,output,error,cleanupError,elapsed,metrics}));const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='ScoreMotion-batch-report.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 document.addEventListener('scorevideo:languagechange',draw);root.addEventListener('beforeunload',e=>{if(queue.running){e.preventDefault();e.returnValue='';}});draw();
 return {get open(){return d.open;},get running(){return queue.running;}};
}
const api={Queue,saveVideo,safeStem,mount};root.ScoreBatchV20713=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
