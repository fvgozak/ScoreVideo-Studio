'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(process.argv[2]||'.');const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const {Queue,advise,safeStem}=require(path.join(root,'static/batch-render-v20713.js'));
function fixture(platform,renderer,extra={}){return {fps:60,frames:600,wallSec:60,encoderAcceleration:'prefer-hardware',crossPlatformDiagnostics:{environment:{platform,gpu:{piano:{unmasked:!!renderer,renderer}}},visibility:{hiddenFrames:0}},...extra};}
(async()=>{
 const win=fixture('Windows','ANGLE NVIDIA GeForce RTX 3070',{encoderAcceleration:'no-preference',scene:{totalMs:47000},encoderPacketWait:{totalMs:5000}});
 assert.deepEqual(advise(win),['encoderDefault','sceneSlow','optionalResolution']);
 const intel=fixture('MacIntel','ANGLE Metal Renderer: Intel(R) UHD Graphics 630',{compose:{totalMs:17000},svgDecode:{totalMs:12000},encoderPacketWait:{totalMs:35000}});
 assert.deepEqual(advise(intel),['intelMac','encoderSlow','svgSlow','composeSlow','optionalResolution']);
 assert(advise(fixture('Windows','SwiftShader')).includes('softwareGpu'));
 assert(advise(fixture('MacIntel',null)).includes('gpuUnknown'));
 const fast=fixture('macOS','Apple M1 Max',{wallSec:7});assert.deepEqual(advise(fast),['noMajorIssue']);
 fast.crossPlatformDiagnostics.visibility.hiddenFrames=2;assert(advise(fast).includes('backgroundTab'));assert.deepEqual(advise({}),[]);
 const blob=new Blob(['mp4']);let diag=true,releases=0,outputs=[];
 const q=new Queue({run:async()=>({file:blob,metrics:{...intel,...(diag?{benchmark:{kind:'video-only-excerpt',seconds:10}}:{})},release:async()=>{releases++;}}),save:async(b,n,m)=>{const out=(m.benchmark?'benchmark-10s - ':'')+safeStem(n)+'.mp4';outputs.push(out);return out;}});
 const j=q.add({name:'test.scoremotion'},'16:9');await q.start(10);assert.equal(j.state,'diagnosed');assert.equal(j.attempts[0].kind,'diagnostic');assert(j.metrics.crossPlatformDiagnostics.recommendations.includes('encoderSlow'));
 diag=false;await q.start();assert.equal(j.state,'done');assert.equal(j.attempts[1].kind,'full');assert.equal(j.attempts[0].metrics.benchmark.seconds,10);assert.equal(releases,2);assert.deepEqual(outputs,['benchmark-10s - test.mp4','test.mp4']);assert.equal(q.report().version,'2.0.7.16.1');
 // Compare real Stage.seek method with/without profiling using fake dependencies.
 const source=read('static/stage-runtime.js');
 const shake=source.includes('profile.impactShakeClear.push(');
 const calls=[];let clock=0;const viewport={};
 const c={performance:{now:()=>++clock},ScoreMotionBit:{mark:()=>calls.push('bit')},ScoreEditor:{onSeek:()=>calls.push('editor')},ScoreImpactShakeV20531:{clear:v=>{assert.equal(v,viewport);calls.push('clear');},applyPreview:(s,t)=>calls.push(['shake',t])}};c.window=c;
 vm.runInNewContext(source,c);const stage={viewport,follower:{seek:(t,force)=>calls.push(['follower',t,force])},layer:{draw:t=>calls.push(['layer',t])},settings:{gpuEffects:true},piano:{draw:t=>calls.push(['piano',t])},drawScoreGpu:()=>calls.push('gpu')};
 const seek=c.ScoreStage.Stage.prototype.seek;
 const expected=[...(shake?['clear']:[]),['follower',3,true],['layer',3],['piano',3],'gpu',...(!shake?['bit']:[]),'editor',...(shake?[['shake',3]]:[])];
 seek.call(stage,3);assert.deepEqual(calls,expected);calls.length=0;
 const keys=['followerSeek','layerDraw','pianoDraw','scoreGpuDraw','bitMark','scoreEditorSeek','impactShakeClear','impactShakeApply'];
 const fresh=()=>Object.fromEntries(keys.map(k=>[k,[]]));
 const profile=fresh();seek.call(stage,3,profile);assert.deepEqual(calls,expected);assert.equal(stage.layer.gpuEffects,true);assert.equal(stage.time,3);
 for(const k of keys){const active=k==='bitMark'?!shake:k.startsWith('impactShake')?shake:true;assert.deepEqual(profile[k],active?[1]:[],k);}
 calls.length=0;const missing=fresh();seek.call({...stage,follower:null},4,missing);assert.deepEqual(calls,shake?['clear']:[]);assert.deepEqual(missing.impactShakeClear,shake?[1]:[]);assert.deepEqual(missing.impactShakeApply,[]);
 console.log('PASS: Stage call order, missing follower, '+(shake?'Impact Shake variant without BIT':'original BIT variant'));
 // Mock module load only, exercise the actual offline export wrapper.
 const args=[];const ctx={Blob,setInterval,clearInterval,ScoreOfflinePrototype:{async run(mode,opts){args.push(opts);ctx.__offlineResult=new Blob([new Uint8Array(5000)]);return {seconds:opts.fullSong?100:opts.seconds};},release:async()=>{}},__scoreVideoDebug:{getStage:()=>({meta:{audio_duration_sec:100}})}};ctx.window=ctx;
 vm.runInNewContext(read('static/offline-export.js').replace('import(path).catch','Promise.resolve().catch'),ctx);
 let r=await ctx.ScoreOfflineExport.run({fps:60,benchmarkSeconds:10});assert.equal(args[0].seconds,10);assert.equal(args[0].fullSong,false);assert.equal(args[0].audioMode,'none');assert.equal(r.metrics.benchmark.audioIncluded,false);
 ctx.__scoreVideoDebug.getStage=()=>({meta:{audio_duration_sec:3}});r=await ctx.ScoreOfflineExport.run({fps:60,benchmarkSeconds:10});assert.equal(args[1].seconds,3);
 r=await ctx.ScoreOfflineExport.run({fps:60});assert.equal(args[2].fullSong,true);assert.equal(args[2].audioMode,'source');assert(!r.metrics.benchmark);await assert.rejects(ctx.ScoreOfflineExport.run({fps:60,benchmarkSeconds:20}),/Invalid diagnostic/);
 const html=read('static/index.html');assert.equal(html.split('id="batchBenchmark207161"').length,2);assert(html.includes('crossDiag207161=1'));
 for(const lang of ['ko','en','ja']){const m=JSON.parse(read(`static/locales/${lang}.json`)).messages;for(const key of [...advise(win),...advise(intel),'softwareGpu','gpuUnknown','backgroundTab','noMajorIssue','adviceTitle','adviceScope','adviceTimings','adviceScene','benchmark','benchmarkHelp','diagnosed'])assert(m['batch20713.'+key],lang+' '+key);}
 console.log('PASS: Windows/Intel/M1 guidance, GPU uncertainty, hidden tab, diagnostic-to-full queue, report history, Stage call parity, excerpt limits and audio settings, three locales');
})().catch(e=>{console.error(e);process.exitCode=1;});
