'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(process.argv[2]||'.'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const {runAdaptive164,adaptiveTrialValid,Queue}=require(path.join(root,'static/batch-render-v20713.js'));
const metric=(mode,seconds=5)=>({width:2560,height:1440,fps:60,frames:seconds*60,seconds,startSeconds:0,wallSec:mode==='baseline'?30:20,bytes:5000,videoEngine:'canvas',encoderAcceleration:'prefer-hardware',benchmark:{audioIncluded:false},crossPlatformDiagnostics:{environment:{gpu:{composer:{unmasked:true,renderer:'AMD'}}},visibility:{start:'visible',end:'visible',changes:0,hiddenFrames:0,unknownFrames:0}},mp4Diagnostics:{videoSamples:seconds*60,videoPackets:seconds*60,unencodedFrames:0,pendingPacketSamples:0,opfsWriteErrors:0},pipelineDiagnostics:{mode,mirror:{direct:mode==='direct-transfer',calls:600,directCalls:mode==='direct-transfer'?600:0,bytes:mode==='direct-transfer'?0:1},parityExact:true,parity:Array.from({length:5},(_,i)=>({frame:i,exact:true,control:{exact:true},pixels:2560*1440,differentPixels:0,directCalls:2}))}});
const fullMetric=direct=>({...metric('direct-transfer',20),benchmark:undefined,pipelineDiagnostics:undefined,audioMode:'source',storage:'opfs',adaptiveTextureTransfer:direct?{mode:'direct-transfer',mirror:{direct:true,calls:2400,directCalls:2400,bytes:0}}:undefined});
(async()=>{
 const file=new Blob(['full-video']);
 async function scenario(change=()=>{},opts={}){
  const calls=[];let active=0,report,stop=false;
  const runOne=async(seconds,mode,direct,progress)=>{
   assert.equal(active,0,'overlapping workspaces');calls.push([seconds,mode,direct]);const m=seconds?metric(mode,seconds):fullMetric(direct);
   change({seconds,mode,direct,m,stop:()=>{stop=true;}});active++;progress('rendering',50,'info','engine.rendering',{completed:50,frameCount:100});
   return {file:mode==='parity'?null:file,metrics:m,release:async()=>{active--;if(opts.cleanup===mode&&seconds)throw Error('cleanup failed');}};
  };
  let result,error;try{result=await runAdaptive164({runOne,seconds:opts.seconds||5,stopped:()=>stop,record:r=>{report=r;}});}catch(e){error=e;}
  if(result){assert.equal(active,1);await result.release();assert.equal(active,0);assert.equal(result.file,file);}
  return {calls,report,result,error};
 }
 let r=await scenario();assert.deepEqual(r.calls,[[5,'baseline',false],[5,'direct-transfer',false],[5,'parity',false],[0,null,true]]);assert.equal(r.report.selected,'direct-transfer');assert.equal(r.result.metrics.adaptiveRendering.reason,'faster-and-sample-exact');
 r=await scenario(({mode,m})=>{if(mode==='direct-transfer')m.wallSec=29;});assert.equal(r.report.reason,'gain-too-small');assert.deepEqual(r.calls.at(-1),[0,null,false]);assert.equal(r.calls.length,3);
 r=await scenario(({mode,m})=>{if(mode==='parity')m.pipelineDiagnostics.parity[4].differentPixels=1;});assert.equal(r.report.reason,'parity-failed');assert.deepEqual(r.calls.at(-1),[0,null,false]);
 r=await scenario(({mode,m})=>{if(mode==='direct-transfer')m.encoderAcceleration='no-preference';});assert.equal(r.report.reason,'candidate-invalid');
 r=await scenario(({mode,m})=>{if(mode==='baseline')m.crossPlatformDiagnostics.visibility.hiddenFrames=1;});assert.equal(r.report.reason,'baseline-invalid');assert.equal(r.calls.length,2);
 r=await scenario(({mode,m})=>{if(mode==='direct-transfer')m.mp4Diagnostics.videoPackets--;});assert.equal(r.report.reason,'candidate-invalid');
 r=await scenario(({mode,m})=>{if(mode==='direct-transfer')m.pipelineDiagnostics.mirror.directCalls--;});assert.equal(r.report.reason,'candidate-invalid');
 r=await scenario(({mode,m})=>{if(mode==='direct-transfer')m.crossPlatformDiagnostics.environment.gpu.composer.renderer='Intel';});assert.equal(r.report.reason,'candidate-invalid');
 r=await scenario(({mode,direct,seconds})=>{if(!seconds&&direct)throw Error('encoder failed');});assert.equal(r.report.reason,'full-direct-failed');assert.deepEqual(r.calls.slice(-2),[[0,null,true],[0,null,false]]);
 r=await scenario(({mode,direct,seconds,m})=>{if(!seconds&&direct)m.mp4Diagnostics.videoPackets--;});assert.equal(r.report.reason,'full-direct-failed');assert.deepEqual(r.calls.slice(-2),[[0,null,true],[0,null,false]]);
 r=await scenario(({mode,direct,seconds})=>{if(!seconds&&direct)throw Object.assign(Error('unsafe cleanup'),{cleanupUnconfirmed:true});});assert(r.error?.cleanupUnconfirmed);assert.deepEqual(r.calls.at(-1),[0,null,true]);
 r=await scenario(()=>{}, {cleanup:'baseline'});assert(r.error?.cleanupUnconfirmed);assert.equal(r.calls.length,1);
 r=await scenario(({mode,stop})=>{if(mode==='direct-transfer')stop();});assert.equal(r.error?.message,'Cancelled');assert.equal(r.calls.length,2);
 r=await scenario(()=>{}, {seconds:10});assert.equal(r.calls[0][0],10);assert.equal(r.calls.at(-1)[0],0);
 await assert.rejects(runAdaptive164({seconds:2}),/Invalid adaptive/);
 // Production Queue receives a full result only, saves exactly one video, never the trials.
 let saves=0,releases=0;const q=new Queue({run:async(j,progress)=>runAdaptive164({progress,seconds:5,runOne:async(seconds,mode,direct)=>({file:mode==='parity'?null:file,metrics:seconds?metric(mode,seconds):fullMetric(direct),release:async()=>{releases++;}})}),save:async(blob)=>{assert.equal(blob,file);saves++;return 'full.mp4';}});
 const job=q.add({name:'test.scoremotion'},'');await q.start();assert.equal(job.state,'done');assert.equal(saves,1);assert.equal(releases,4);assert.equal(job.metrics.adaptiveRendering.selected,'direct-transfer');assert(!job.metrics.benchmark);
 // Actual offline-export wrapper must forward the transfer flag only when requested and preserve source audio.
 const calls=[];const w={Blob,setInterval,clearInterval,ScoreOfflinePrototype:{async run(mode,opts){calls.push({mode,...opts});w.__offlineResult=new Blob([new Uint8Array(5000)]);return {seconds:opts.seconds};},release:async()=>{}},__scoreVideoDebug:{getStage:()=>({meta:{audio_duration_sec:20}})}};w.window=w;
 vm.runInNewContext(read('static/offline-export.js').replace('import(path).catch','Promise.resolve().catch'),w);
 await w.ScoreOfflineExport.run({fps:60,benchmarkSeconds:5,pipelineMode:'baseline'});assert.equal(calls.at(-1).seconds,5);assert.equal(calls.at(-1).audioMode,'none');assert.equal(calls.at(-1).adaptiveTransfer,false);
 await w.ScoreOfflineExport.run({fps:60,adaptiveTransfer:true});assert.equal(calls.at(-1).adaptiveTransfer,true);assert.equal(calls.at(-1).fullSong,true);assert.equal(calls.at(-1).audioMode,'source');assert.equal(calls.at(-1).pipelineMode,null);
 await w.ScoreOfflineExport.run({fps:60});assert.equal(calls.at(-1).adaptiveTransfer,false);
 const html=read('static/index.html');for(const id of ['batchAuto207164','batchAutoSeconds207164'])assert.equal(html.split(`id="${id}"`).length,2);
 for(const lang of ['ko','en','ja']){const messages=JSON.parse(read(`static/locales/${lang}.json`)).messages;for(const key of ['adaptiveStart','adaptiveLength','adaptiveHelp','adaptiveBaseline','adaptiveDirect','adaptiveParity','adaptiveFullDirect','adaptiveFullSafe','adaptiveResult','adaptiveReason.baseline-invalid','adaptiveReason.candidate-invalid','adaptiveReason.gain-too-small','adaptiveReason.parity-failed','adaptiveReason.faster-and-sample-exact','adaptiveReason.full-direct-failed'])assert(messages['batch20713.'+key]);}
 console.log('PASS: actual adaptive selection, quality gates, GPU/config matching, cancellation, cleanup, full fallback, single final file, wrapper and locales');
})().catch(e=>{console.error(e);process.exitCode=1;});
