'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(process.argv[2]||'.'),api=require(path.join(root,'static/batch-render-v20713.js'));
const {BASE17,Queue,runInstant174,profileRows174,hints174,profileStore17,reusable17}=api;
const fixture=fs.readFileSync(path.join(root,'tests/test_comprehensive_diagnostic_v207171.cjs'),'utf8');
const ctx={BASE17};vm.createContext(ctx);vm.runInContext(fixture.slice(fixture.indexOf('const MiB='),fixture.indexOf('async function diagnostic'))+'\nthis.metric=metric;',ctx);
const metric=(o,sec=5,full=false)=>JSON.parse(JSON.stringify(ctx.metric(o,sec,full)));
const prof=(o={...BASE17,transfer:true},seconds=5)=>({schema:1,compat:'render-contract-1',verifiedAt:Date.now()-100,seconds,validationScope:'excerpt',options:o,base:metric(BASE17,seconds),winner:metric(o,seconds)});
const p=prof();assert(reusable17(p,5));
const nav={userAgent:'Test Chrome',platform:'macOS',hardwareConcurrency:8,deviceMemory:32};
const fakeStorage={data:new Map(),getItem(k){return this.data.get(k)||null},setItem(k,v){this.data.set(k,v)},removeItem(k){this.data.delete(k)}};
const store=profileStore17(fakeStorage),key=(name,s=5)=>JSON.stringify([name,nav.userAgent,nav.platform,8,32,s]);
store.put(key('A'),p);store.put(key('B',10),prof({...BASE17,transfer:true},10));
assert.equal(profileRows174(store,nav).length,2);assert.equal(hints174(profileRows174(store,nav)).length,1);
assert.equal(profileRows174(store,{...nav,hardwareConcurrency:16}).length,0);
assert.equal(hints174([{profile:{...p,options:{...p.options,spatial:true}}}]).length,0);
assert.equal(hints174([{profile:prof(BASE17)},{profile:p}]).length,0,'newer baseline overrides old direct hint');
assert.equal(profileRows174(store,nav,Date.now()+31*86400000).length,0);
const hints=hints174(profileRows174(store,nav));
async function scenario({cached=null,hints=[],mutate=()=>{},fail=false,cleanup=false,unsafe=false,cancel=false}={}){
 let active=0,calls=[],stopped=false,invalidated=0,record;
 const runOne=async(sec,mode,direct,progress,svg,o,instant)=>{assert.equal(active,0);assert.equal(sec,0,'production must never render an excerpt');calls.push({sec,o,instant,direct});if(calls.length===1&&unsafe)throw Object.assign(Error('unsafe guard'),{instantTransferUnsafe174:true});if(fail)throw Error('unrelated failure');const options=o?Object.fromEntries(Object.entries(o).filter(([k])=>k!=='sampleSeconds')):BASE17;const m=metric(options,o?.sampleSeconds||5,true);if(instant?.hints)m.instant174={transfer:true,reason:'three-inline-frames-exact'};mutate(m,calls.length);active++;if(cancel)stopped=true;return {file:new Blob(['video']),metrics:m,release:async()=>{active--;if(cleanup)throw Error('cleanup');}};};
 let result,error;try{result=await runInstant174({runOne,cached,hints,stopped:()=>stopped,invalidate:()=>invalidated++,record:r=>record=r});}catch(e){error=e;}
 if(result)await result.release();assert.equal(active,0);return {result,error,calls,record,invalidated};
}
(async()=>{
 const exact=await scenario({cached:p});assert.ifError(exact.error);assert.equal(exact.calls.length,1);assert.equal(exact.calls[0].instant.expected.length,5);assert.equal(exact.calls[0].instant.env,hints[0].env);assert.equal(exact.record.profile17.status,'instant-exact');assert.equal(exact.record.trials.length,0);
 const ten=await scenario({cached:prof({...BASE17,transfer:true},10)});assert.equal(ten.calls[0].o.sampleSeconds,10);
 const base=await scenario({cached:prof(BASE17),hints});assert.equal(base.calls.length,1);assert.equal(base.calls[0].instant,null);assert.equal(base.calls[0].o,null);
 const cross=await scenario({hints});assert.ifError(cross.error);assert.equal(cross.calls.length,1);assert.equal(cross.calls[0].o,null);assert.equal(cross.record.selected,'direct-transfer');
 const cold=await scenario();assert.equal(cold.calls.length,1);assert.equal(cold.calls[0].instant,null);assert.equal(cold.record.profile17.status,'instant-default');
 const fallback=await scenario({cached:p,mutate:(m,i)=>{if(i===1)m.mp4Diagnostics.videoPackets--;}});assert.ifError(fallback.error);assert.equal(fallback.calls.length,2);assert.equal(fallback.invalidated,1);assert.equal(fallback.calls[1].o,null);
 const unsafe=await scenario({hints,unsafe:true});assert.ifError(unsafe.error);assert.equal(unsafe.calls.length,2);assert.equal(unsafe.calls[1].instant,null);
 const ordinary=await scenario({hints,fail:true});assert(ordinary.error);assert.equal(ordinary.calls.length,1,'unrelated error must not silently rerender');
 const cancelled=await scenario({cached:p,cancel:true});assert.equal(cancelled.error.message,'Cancelled');assert.equal(cancelled.calls.length,1);
 const clean=await scenario({cached:p,cleanup:true,mutate:m=>m.mp4Diagnostics.videoPackets--});assert(clean.error.cleanupUnconfirmed);assert.equal(clean.calls.length,1);
 let renders=[],saves=0,releases=0;const queue=new Queue({run:async job=>runInstant174({hints,runOne:async(sec,mode,direct,progress,svg,o,instant)=>{renders.push([job.name,sec]);return {file:new Blob(['video']),metrics:metric(BASE17,5,true),release:async()=>{releases++;}};}}),save:async()=>{saves++;return 'out.mp4';}});
 for(let i=1;i<=6;i++)queue.add({name:'Song '+i+'.scoremotion'},'');await queue.start();assert.equal(saves,6);assert.equal(releases,6);assert.equal(renders.length,6);assert(renders.every(r=>r[1]===0));assert(queue.jobs.every(j=>j.state==='done'&&j.metrics.adaptiveRendering17.trials.length===0));
 const {environmentKey174,selectTransfer174,createTransferGuard174}=await import(path.join(root,'static/offline/instant-adaptive-v207174.mjs'));
 const env=p.winner.crossPlatformDiagnostics.environment,{env:_,transfer:__,...spec}=hints[0];assert.equal(environmentKey174(env),hints[0].env);assert(selectTransfer174(hints,env,spec));assert(!selectTransfer174(hints,{...env,gpu:{...env.gpu,composer:{...env.gpu.composer,renderer:'different'}}},spec));assert(!selectTransfer174(hints,env,{...spec,width:1920}));assert(!selectTransfer174(hints,{...env,gpu:{...env.gpu,composer:{...env.gpu.composer,unmasked:false}}},spec));
 function composer(bad=false,restoreBad=false){let composes=0;const c={canvas:{pixel:1},pipeline163:{direct:false,directCalls:0},async compose(){composes++;if(this.pipeline163.direct)this.pipeline163.directCalls++;this.canvas.pixel=this.pipeline163.direct&&bad?2:restoreBad&&composes>2?3:1;}};return c;}
 const snap=c=>c.pixel,compare=(a,b)=>({exact:a===b});let c=composer(),g=createTransferGuard174(c,snap,compare);assert(g.shouldCheck(0,60,300));await g.check(0,0);assert(!c.pipeline163.direct&&!g.finished);assert(!g.shouldCheck(29,60,300));await g.check(.5,30);assert(!c.pipeline163.direct&&!g.finished);await g.check(1,60);assert(c.pipeline163.direct&&g.finished&&g.report().transfer);assert.equal(g.report().checks.length,3);
 c=composer(true);g=createTransferGuard174(c,snap,compare);await g.check(0,0);assert(g.finished&&!c.pipeline163.direct);assert.equal(c.canvas.pixel,1);assert.equal(g.report().reason,'sample-mismatch');
 c=composer(true,true);g=createTransferGuard174(c,snap,compare);await assert.rejects(g.check(0,0),e=>e.instantTransferUnsafe174===true);assert(!c.pipeline163.direct);
 c=composer();g=createTransferGuard174(c,()=>{throw Error('read blocked');},compare);await g.check(0,0);assert(g.finished&&!c.pipeline163.direct);assert.equal(g.report().reason,'snapshot-unavailable');
 c=composer();g=createTransferGuard174(c,snap,compare);assert(!g.shouldCheck(0,60,2));assert(g.finished);
 console.log('PASS: zero trial renders across six projects; exact profile, compatible device hint, baseline, early guard, fallback, cancellation, cleanup, profile TTL and output compatibility');
})().catch(e=>{console.error(e);process.exitCode=1;});
