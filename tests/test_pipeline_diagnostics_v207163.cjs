'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(process.argv[2]||'.'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const {Queue,advise}=require(path.join(root,'static/batch-render-v20713.js'));
(async()=>{
 // Actual mirror function: default is the existing 2D copy; direct is instance-local and opt-in.
 let draws=0,clock=0;const fakeCanvas=()=>({width:0,height:0,getContext(){return {setTransform(){},drawImage(){draws++;}};}});
 const c={window:{},document:{createElement:fakeCanvas},performance:{now:()=>++clock}};
 vm.runInNewContext(read('static/gpu-composer.js'),c);const C=c.window.ScoreGpuComposer._test.GPUComposer;
 const composer=Object.assign(Object.create(C.prototype),{canvasMirrors:new WeakMap(),ownedSources:new Set()});
 const src={width:2560,height:1440};const mirror=composer.mirrorCanvas(src);assert.notEqual(mirror,src);assert.equal(draws,1);
 composer.setPipelineDiagnostic163(false);assert.equal(composer.mirrorCanvas(src),mirror);assert.equal(composer.pipeline163.bytes,2560*1440*4);assert.equal(composer.pipeline163.calls,1);
 composer.setPipelineDiagnostic163(true);assert.equal(composer.mirrorCanvas(src),src);assert.equal(draws,2);assert.equal(composer.pipeline163.directCalls,1);assert.equal(composer.pipeline163.bytes,0);
 const untouched=Object.assign(Object.create(C.prototype),{canvasMirrors:new WeakMap(),ownedSources:new Set()});assert.notEqual(untouched.mirrorCanvas(src),src);assert.equal(draws,3);
 // Wrapper must pass correct isolated mode/storage and return no file only for report-only modes.
 const calls=[];const w={Blob,setInterval,clearInterval,ScoreOfflinePrototype:{async run(mode,opts){calls.push({mode,...opts});w.__offlineResult=(mode==='compose'||opts.storage==='discard')?null:new Blob([new Uint8Array(5000)]);return {seconds:opts.seconds,pipelineDiagnostics:{mode:opts.pipelineMode}};},release:async()=>{}},__scoreVideoDebug:{getStage:()=>({meta:{audio_duration_sec:20}})}};w.window=w;
 vm.runInNewContext(read('static/offline-export.js').replace('import(path).catch','Promise.resolve().catch'),w);
 for(const mode of ['baseline','scene','compose','sync','discard','direct-transfer','parity']){
   const result=await w.ScoreOfflineExport.run({fps:60,benchmarkSeconds:10,pipelineMode:mode});const call=calls.at(-1);assert.equal(call.pipelineMode,mode);assert.equal(call.seconds,10);assert.equal(call.audioMode,'none');assert.equal(call.fullSong,false);
   const noVideo=['scene','compose','sync','parity'].includes(mode);assert.equal(call.mode,noVideo?'compose':'full');assert.equal(call.storage,mode==='discard'?'discard':'opfs');assert.equal(result.file===null,noVideo||mode==='discard');assert.equal(result.metrics.benchmark.audioIncluded,false);
 }
 await assert.rejects(w.ScoreOfflineExport.run({fps:60,pipelineMode:'direct-transfer'}),/Invalid pipeline/);await assert.rejects(w.ScoreOfflineExport.run({fps:60,benchmarkSeconds:10,pipelineMode:'invalid'}),/Invalid pipeline/);
 await w.ScoreOfflineExport.run({fps:60});assert.equal(calls.at(-1).pipelineMode,null);assert.equal(calls.at(-1).audioMode,'source');assert.equal(calls.at(-1).fullSong,true);
 // Actual no-encoder offline loop in a VM, with deterministic pixel fixtures.
 const source=read('static/offline/offline.js').replace(/^import .*;\s*$/gm,'');
 let seeks=0,composes=0,finishes=0,closes=0,corrupt=false,unstable=false,mirrorCalls=true;
 const gl={finish(){finishes++;},isContextLost(){return false;}};
 const stage={settings:{width:2,height:2},meta:{},seek(){seeks++;},piano:{dynamic:{renderer:{gl}}}};
 const makeComposer=()=>({canvas:{width:2,height:2,pixels:new Uint8ClampedArray(16)},app:{renderer:{gl}},setPipelineDiagnostic163(direct){this.pipeline163={direct,calls:0,directCalls:0,bytes:0,mirrorMs:0,renderMs:0};},async compose(){composes++;this.canvas.pixels.fill(0);if(this.pipeline163.direct&&corrupt)this.canvas.pixels[0]=20;if(unstable)this.canvas.pixels[1]=composes%2;if(mirrorCalls){this.pipeline163.calls++;if(this.pipeline163.direct)this.pipeline163.directCalls++;}return {};},close(){closes++;}});
 const doc={visibilityState:'visible',addEventListener(){},removeEventListener(){},createElement(){return {width:0,height:0,getContext(){let pixels;return {drawImage(src){pixels=new Uint8ClampedArray(src.pixels);},getImageData(){return {data:pixels};}};}};}};
 const ctx={console,performance,AbortController,setTimeout,clearTimeout,document:doc,navigator:{},Mp4Diagnostics:class{snapshot(){return {}; }},__scoreVideoDebug:{getStage:()=>stage},ScoreWebmRecorder:{createDiagnosticComposer:async()=>makeComposer()}};ctx.window=ctx;vm.runInNewContext(source,ctx);
 const api=ctx.ScoreOfflinePrototype;const run=mode=>api.run('compose',{fps:2,seconds:2,storage:'opfs',pipelineMode:mode});
 let r=await run('scene');assert.equal(r.frames,4);assert.equal(seeks,4);assert.equal(composes,0);assert.equal(r.videoEngine,null);assert.equal(r.pipelineDiagnostics.mirror,null);
 r=await run('compose');assert.equal(composes,4);assert.equal(r.pipelineDiagnostics.gpuCompletion,null);assert.equal(r.pipelineDiagnostics.mirror.calls,4);
 r=await run('sync');assert.equal(finishes,4);assert.equal(r.pipelineDiagnostics.gpuContexts,1);assert.equal(r.pipelineDiagnostics.gpuCompletion.totalMs>=0,true);
 r=await run('parity');assert.equal(r.pipelineDiagnostics.parity.length,4);assert.equal(r.pipelineDiagnostics.parityExact,true);assert(r.pipelineDiagnostics.parity.every(x=>x.control.exact&&x.directCalls===1));
 corrupt=true;r=await run('parity');assert.equal(r.pipelineDiagnostics.parityExact,false);assert.equal(r.pipelineDiagnostics.parity[0].pixelsOver8,1);assert.equal(r.pipelineDiagnostics.parity[0].maxChannelDelta,20);
 corrupt=false;unstable=true;r=await run('parity');assert.equal(r.pipelineDiagnostics.parityExact,false);assert(r.pipelineDiagnostics.parity.some(x=>!x.control.exact));
 unstable=false;mirrorCalls=false;r=await run('parity');assert.equal(r.pipelineDiagnostics.parityExact,null);assert.equal(closes,6);
 await assert.rejects(api.run('compose',{fps:2,seconds:11,storage:'opfs',pipelineMode:'compose'}),/Invalid isolated/);
 // Report-only job retains its metrics, bypasses file save, releases worker and can render full afterward.
 let mode='compose',saved=0,released=0;const q=new Queue({run:async()=>({file:mode==='compose'?null:new Blob(['video']),metrics:mode==='compose'?{benchmark:{seconds:10},pipelineDiagnostics:{mode},crossPlatformDiagnostics:{}}:{},release:async()=>{released++;}}),save:async()=>{saved++;return 'video.mp4';}});
 const j=q.add({name:'a.scoremotion'},'');await q.start(10);assert.equal(j.state,'diagnosed');assert.equal(saved,0);assert.equal(j.attempts[0].outputBytes,0);assert.deepEqual(advise(j.metrics),[]);mode='full';await q.start();assert.equal(j.state,'done');assert.equal(saved,1);assert.equal(released,2);assert.equal(j.attempts[0].metrics.pipelineDiagnostics.mode,'compose');
 const bad=new Queue({run:async()=>({file:null,metrics:{benchmark:{},pipelineDiagnostics:{mode:'compose'}},release:async()=>{}}),save:async()=>{throw Error('must not save');}});bad.add({name:'bad'},'');await bad.start();assert.equal(bad.jobs[0].state,'failed');
 // Three language keys and unchanged project state inventory relative to the patch.
 const html=read('static/index.html');assert.equal(html.split('id="batchPipeline207163"').length,2);assert(html.includes('pipeline207163=1'));
 const keys=[...html.matchAll(/data-i18n="(batch20713\.pipeline\w+)"/g)].map(x=>x[1]);
 for(const lang of ['ko','en','ja']){const messages=JSON.parse(read(`static/locales/${lang}.json`)).messages;for(const k of [...keys,...['Summary','Exact','Different','Warning','NotApplicable'].map(s=>'batch20713.pipeline'+s)])assert(messages[k],`${lang}: ${k}`);}
 console.log('PASS: mirror opt-in and accounting, isolated modes, default export, actual no-encoder loop, GPU finish, exact/different/unstable/not-applicable pixel cases, report-only queue and three locales');
})().catch(e=>{console.error(e);process.exitCode=1;});
