/* Explicitly loaded diagnostics only. No renderer/encoder wrapping or automatic upload. */
(function(root){
 'use strict';
 if(root.ScoreStabilityV16)return;
 const doc=root.document, now=()=>performance.now(), stage=()=>root.__scoreVideoDebug?.getStage?.();
 const busy=()=>Boolean(root.ScoreOfflineExport?.running||doc.body.classList.contains('render-ui-active'));
 const finite=x=>typeof x==='number'&&Number.isFinite(x), num=x=>finite(x)?x:null;
 const round=x=>finite(x)?+x.toFixed(3):null;
 const heap=()=>num(performance.memory?.usedJSHeapSize);
 const q=(a,p)=>a.length?round([...a].sort((x,y)=>x-y)[Math.ceil(a.length*p)-1]):null;
 const pick=(o,keys)=>Object.fromEntries(keys.filter(k=>o&&Object.hasOwn(o,k)).map(k=>[k,o[k]]));
 const control=id=>{const el=doc.getElementById(id);return el?.type==='checkbox'?el.checked:el?.value??null;};
 function snapshot(){
   const s=stage();if(!s)throw Error('Load a score project first.');
   const c=s.container,f=s.follower,heads=c?[...c.querySelectorAll('svg .vf-notehead')]:[],triggers=f?.noteTriggers||[];
   return {time:num(s.time),dimensions:[num(s.settings?.width),num(s.settings?.height)],
     duration:num(s.meta?.audio_duration_sec),scorePresent:s.meta?.has_score!==false,
     measures:f?.measureStarts?.length??null,notes:triggers.length,missingHead:triggers.filter(n=>!n.headEl?.isConnected).length,
     svgRoots:c?.querySelectorAll('svg').length??null,svgNodes:c?.querySelectorAll('svg *').length??null,
     heads:heads.length,compactHeads:heads.filter(n=>n.localName==='path').length,
     mergeGroups:f?.osmd?.EngravingRules?.SVGMergeSingleChildGroups??null,
     settings:Object.fromEntries(['layoutMode','scoreSpacingPreset','notationStyle','engravingPresetV15','drawScore','minimalMode','pianoEnabled','resolution','fps','videoQuality','videoBitrate','mp4EncoderEngine','aspectRatio'].map(id=>[id,control(id)])),
     heapBytes:heap(),glyph:pick(root.ScoreMusicGlyphV11?.report?.(),['version','converted','skipped','errors'])};
 }
 function sameStage(a,b){return a===b&&a?.follower===b?.follower;}
 function summarize(samples,elapsed,updates){return {elapsedMs:round(elapsed),rafIntervals:samples.length,rafCallbacksPerSecond:elapsed>0?round(samples.length*1000/elapsed):null,rafP50Ms:q(samples,.5),rafP95Ms:q(samples,.95),rafOver25Ms:samples.filter(n=>n>25).length,observedStageTimeChanges:updates,observedStageUpdatesPerSecond:elapsed>0?round(updates*1000/elapsed):null};}
 let preview=null,watch=null,report={schema:'scoremotion-stability/1.6',createdAt:new Date().toISOString(),preview:[],exports:[],notes:['rAF callback cadence is not painted FPS; stage time changes are sampled, not every seek.','JS heap is Chromium JS heap only, not GPU/native/total process memory.','Export timings are existing encoder metrics, not a synthetic benchmark.','No score, audio, file names, or project identifiers included.']};
 async function measurePreview(seconds=10){
   if(preview||watch||busy())throw Error('Another diagnostic or export is active.');
   if(!finite(seconds)||seconds<2||seconds>10)throw Error('Use 2–10 seconds per sample (existing counters hold 600 samples).');
   if(doc.hidden)throw Error('Keep this tab visible.');
   const s=stage(),before=snapshot(),follower=s.follower,perf=root.ScoreEngravingPerfV16;
   perf?.resetMetrics?.();
   return new Promise((resolve,reject)=>{
     let raf=0,timer=0,done=false,last=null,first=null,lastTime=s.time,updates=0,jumps=0,backwards=0,hs=[],intervals=[],minTime=s.time,maxTime=s.time,lastHeap=-Infinity;
     const finish=(error)=>{
       if(done)return;done=true;cancelAnimationFrame(raf);clearTimeout(timer);doc.removeEventListener('visibilitychange',visibility);preview=null;
       if(error){reject(Error(error));return;}
       try{const after=snapshot(),p=perf?.report?.(),elapsed=last-first;
         const result={before,after,...summarize(intervals,elapsed,updates),musicAdvanceSeconds:round(maxTime-minTime),largeForwardSteps:jumps,backwardSteps:backwards,heapPeakSampledBytes:hs.length?Math.max(...hs):null,existingPreviewMetrics:pick(p,['version','enabled','frames','intervalSamples','previewUpdatesPerSecond','frameIntervalP50Ms','frameIntervalP95Ms','over25ms','stageSeekP95Ms','optimizationP95Ms','matched','eligible','culled','peakCulled','errors','reason']),warnings:[]};
         if(updates<2||maxTime-minTime<seconds*.5)result.warnings.push('Playback did not advance for most of this interval; not a valid continuous-playback benchmark.');
         if(jumps||backwards)result.warnings.push('Large time jump/stall or seek detected; repeat without seeking.');
         if(p?.intervalSamples>=599)result.warnings.push('Existing preview metrics use a rolling 600-sample window.');
         report.preview.push(result);resolve(result);
       }catch(e){reject(e);}
     };
     const visibility=()=>{if(doc.hidden)finish('Tab became hidden; sample discarded.');};
     function tick(t){
       if(done)return;
       if(busy()||!sameStage(s,stage())||s.follower!==follower){finish('Stage changed or export began; sample discarded.');return;}
       if(first===null)first=t;
       if(last!==null)intervals.push(t-last);last=t;
       if(finite(s.time)&&s.time!==lastTime){const d=s.time-lastTime;updates++;if(d>.5)jumps++;if(d<0)backwards++;lastTime=s.time;minTime=Math.min(minTime,s.time);maxTime=Math.max(maxTime,s.time);}
       if(t-lastHeap>=1000){const h=heap();if(h!==null)hs.push(h);lastHeap=t;}
       if(t-first>=seconds*1000)finish();else raf=requestAnimationFrame(tick);
     }
     preview={cancel:()=>finish('Sample cancelled.')};doc.addEventListener('visibilitychange',visibility);timer=setTimeout(()=>finish('Preview sample timed out.'),seconds*1000+5000);raf=requestAnimationFrame(tick);
   });
 }
 function exportMetrics(m){
   if(!m)return null;
   const o=pick(m,['mode','width','height','fps','seconds','frames','bytes','wallSec','videoEngine','encoderAcceleration','storage','audioMode','audioEncodedPackets','generatedAudio','audioEncodeMs','audioWaitMs','svgDecodes','svgCacheHits','visibleSvgTiles','rasterCachePeakBytes','jsHeapStart','jsHeapPeak','jsHeapEnd','encodeMaxInFlight','encodePeakInFlight','finalizeMs','videoDrainMs','readFileMs','finalStagesMs','scene','compose','score','effects','piano','background','svgDecode','encode','encodeBackpressure','encoderPacketWait']);
   o.encodedFramesPerWallSecond=m.wallSec>0?round(m.frames/m.wallSec):null;
   o.wallSecondsPerVideoSecond=m.seconds>0?round(m.wallSec/m.seconds):null;return o;
 }
 function armExport(){
   if(preview||watch||busy())throw Error('Another diagnostic or export is active.');
   const before=snapshot(),baselineMetrics=root.__offlineLastMetrics,baselineProgress=root.__offlineLastProgress,baselineRestore=root.__scoreMotionPreviewRestoreError,button=doc.getElementById('exportButton');
   if(!button||button.disabled)throw Error('Export button is not ready.');
   const w={before,baselineMetrics,baselineProgress,baselineRestore,projectId:stage()?.meta?.id,stageChanged:false,clickCount:0,started:null,observedBusy:false,phases:[],maxFrames:0,heaps:[],lastPhase:null,hidden:false};
   const sample=()=>{
     if(w.started===null)return;
     w.observedBusy ||= busy();w.hidden ||=doc.hidden;w.stageChanged ||= stage()?.meta?.id!==w.projectId;
     const h=heap();if(h!==null){w.heaps.push(h);if(w.heaps.length>3600)w.heaps.shift();}
     const p=root.__offlineProgress;
     if(p){w.maxFrames=Math.max(w.maxFrames,Number(p.completed)||0);if(p.phase!==w.lastPhase){w.lastPhase=p.phase;if(w.phases.length<100)w.phases.push({phase:p.phase,atMs:round(now()-w.started),completed:num(p.completed),frameCount:num(p.frameCount)});}}
     if(w.observedBusy&&!busy())w.idleAt??=now();
   };
   const click=()=>{w.clickCount++;if(w.started===null){w.projectId=stage()?.meta?.id;w.started=now();w.before=snapshot();w.baselineMetrics=root.__offlineLastMetrics;w.baselineProgress=root.__offlineLastProgress;w.baselineRestore=root.__scoreMotionPreviewRestoreError;queueMicrotask(sample);}};
   button.addEventListener('click',click,true);w.timer=setInterval(sample,1000);w.cleanup=()=>{clearInterval(w.timer);button.removeEventListener('click',click,true);};w.sample=sample;watch=w;
   return {armed:true,message:'Click the normal MP4 export button, then finishExport() after preview restoration.'};
 }
 function finishExport(){
   const w=watch;if(!w)throw Error('Call armExport() before exporting.');if(w.started===null)throw Error('Export button has not been clicked.');if(busy())throw Error('Export or preview restoration still active.');
   w.sample();const m=root.__offlineLastMetrics,p=root.__offlineLastProgress;
   const fresh=m&&m!==w.baselineMetrics?m:null,terminal=p&&p!==w.baselineProgress?p:null;
   if(!fresh&&!terminal&&!w.observedBusy)throw Error('No new export activity observed; use cancel() and retry.');
   w.cleanup();watch=null;
   const after=stage()?snapshot():null,restoreError=root.__scoreMotionPreviewRestoreError!==w.baselineRestore&&Boolean(root.__scoreMotionPreviewRestoreError);
   const checks={sameProject:!w.stageChanged,dimensionsRestored:after?JSON.stringify(w.before.dimensions)===JSON.stringify(after.dimensions):null,settingsRestored:after?JSON.stringify(w.before.settings)===JSON.stringify(after.settings):null,noteCountRestored:after?w.before.notes===after.notes:null,headCountRestored:after?w.before.heads===after.heads:null,previewRestoreError:restoreError};
   const result={before:w.before,after,checks,status:w.clickCount!==1||w.stageChanged?'unverified':fresh&&terminal?.phase==='completed'?'encoder-completed':terminal?.phase==='failed'?'failed-or-cancelled':fresh?'metrics-available':'unverified',clickToObservedIdleMs:w.idleAt?round(w.idleAt-w.started):null,observedBusy:w.observedBusy,tabWasHidden:w.hidden,phases:w.phases,maxFramesObserved:w.maxFrames,heapPeakRecentSamplesBytes:w.heaps.length?Math.max(...w.heaps):null,metrics:exportMetrics(fresh),terminal:pick(terminal,['phase','completed','frameCount']),warnings:[]};
   if(w.clickCount!==1||w.stageChanged)result.warnings.push('Multiple export clicks or project change; repeat with one export on the same project.');if(!fresh)result.warnings.push('No fresh completed encoder metrics.');if(!terminal)result.warnings.push('No fresh terminal progress record.');if(Object.entries(checks).some(([k,v])=>k==='previewRestoreError'?v:v===false))result.warnings.push('Preview restoration differs; investigate before deployment.');
   report.exports.push(result);return result;
 }
 function cancel(){if(preview)preview.cancel();if(watch){watch.cleanup();watch=null;}return 'Diagnostic stopped; application playback/export is not cancelled.';}
 function getReport(){return JSON.parse(JSON.stringify(report));}
 function save(){const blob=new Blob([JSON.stringify(getReport(),null,2)],{type:'application/json'}),u=URL.createObjectURL(blob),a=doc.createElement('a');a.href=u;a.download='scoremotion-stability-v16-report.json';doc.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);return 'Report download requested.';}
 root.ScoreStabilityV16={snapshot,measurePreview,armExport,finishExport,cancel,report:getReport,save,_test:{summarize,exportMetrics}};
})(window);
