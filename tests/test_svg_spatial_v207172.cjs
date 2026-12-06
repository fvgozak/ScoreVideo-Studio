'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(process.argv[2]||'.');require(path.join(root,'static/vendor/flatbush-range-4.6.2.js'));const Index=globalThis.ScoreMotionFlatbushRange;
let seed=381;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const rect=()=>{let x=rand()*100000-50000,y=rand()*1000-500;return [x,y,x+rand()*5000,y+rand()*500];};
let queries=0;
for(const n of [1,2,15,16,17,255,256,257,4096,10000]){
 const boxes=Array.from({length:n},rect),index=new Index(n);boxes.forEach((b,i)=>assert.equal(index.add(...b),i));index.finish();
 const test=q=>{const expected=boxes.flatMap((b,i)=>b[0]<=q[2]&&b[2]>=q[0]&&b[1]<=q[3]&&b[3]>=q[1]?[i]:[]);assert.deepEqual(index.search(...q).sort((a,b)=>a-b),expected);queries++;};
 for(let i=0;i<150;i++)test(rect());test([-1e7,-1e7,1e7,1e7]);test([boxes[0][2],boxes[0][3],boxes[0][2],boxes[0][3]]);
}
const tiny=new Index(1);assert.throws(()=>tiny.search(0,0,1,1));assert.throws(()=>tiny.add(0,0,NaN,3));tiny.add(0,0,0,0);tiny.finish();assert.deepEqual(tiny.search(0,0,0,0),[0]);assert.throws(()=>tiny.add(1,1));
const {BASE17,validOptions17,safeCandidate17,runAdaptive17,reusable17,makeProfile17}=require(path.join(root,'static/batch-render-v20713.js'));
// Use the same existing deterministic fixture as the adaptive tests, then
// exercise the new candidate with real-shaped spatial evidence.
const vm=require('node:vm');const source=fs.readFileSync(path.join(root,'tests/test_adaptive_engine_v20717.cjs'),'utf8');const fixture=source.slice(source.indexOf('const MiB='),source.indexOf('async function scenario'));
const ctx={BASE17};vm.createContext(ctx);vm.runInContext(fixture+'\nthis.metric=metric;',ctx);const metric=(o,s=5,full=false)=>JSON.parse(JSON.stringify(ctx.metric(o,s,full)));
const opts={...BASE17,spatial:true};assert(validOptions17(opts));assert(!validOptions17({...opts,parallel:true}));assert(!validOptions17({...opts,prefetch:true}));assert(!validOptions17({...opts,spatial:'true'}));
const evidence=()=>({version:'2.0.7.17.2',enabled:true,templates:1,indexed:1,eligible:128,eligibleChars:1000000,culledTiles:100,culledObjects:12000,savedChars:90000000,checkedTiles:3,checkedPixels:3*1024*1024,mismatches:0});
const addEvidence=m=>{m.svgSliceStats={spatial172:evidence()};return m;};
const b=metric(BASE17),m=addEvidence(metric(opts));assert(safeCandidate17(b,m,opts,5));for(const bad of [s=>s.checkedTiles=0,s=>s.savedChars=0,s=>s.culledTiles=0,s=>s.indexed=0,s=>s.mismatches=1]){const c=structuredClone(m);bad(c.svgSliceStats.spatial172);assert(!safeCandidate17(b,c,opts,5));}assert(!safeCandidate17(b,metric(opts),opts,5));
async function trial({cached=null,diagnosticOnly=true,bad=false,fullBad=false}={}){
 let active=0,report;const calls=[];
 const runOne=async(sec,mode,direct,p,svg,o)=>{assert.equal(active,0);calls.push({sec,o});const options=o?Object.fromEntries(Object.entries(o).filter(([k])=>k!=='sampleSeconds')):{...BASE17};const m=metric(options,o?.sampleSeconds||5,!sec);if(options.spatial){addEvidence(m);m.wallSec*=.45;if(bad||(!sec&&fullBad))m.svgSliceStats.spatial172.mismatches=1;}active++;return {file:new Blob(['mock']),metrics:m,release:async()=>{active--;}};};
 const result=await runAdaptive17({runOne,seconds:5,cached,profileEnabled:true,diagnosticOnly,record:r=>report=r});if(!diagnosticOnly)await result.release();assert.equal(active,0);return {report,calls,result};
}
(async()=>{
 const r=await trial();assert(r.report.options.spatial);assert.equal(r.report.trials.length,13);assert.equal(r.result.file,null);assert(r.calls.every(x=>x.sec===5));const p=makeProfile17(r.report,r.result.metrics);assert(p&&reusable17(p,5));assert(p.winner.svgSliceStats.spatial172.savedChars>0);
 const reuse=await trial({cached:p,diagnosticOnly:false});assert.equal(reuse.calls.length,2);assert.equal(reuse.report.profile17.status,'reused');assert(reuse.calls[1].o.spatial);
 const fallback=await trial({cached:p,diagnosticOnly:false,fullBad:true});assert.equal(fallback.report.reason,'full-fallback');assert.equal(fallback.calls.length,3);assert.equal(fallback.calls.at(-1).o,null);
 const rejected=await trial({bad:true});assert(!rejected.report.options.spatial);assert.equal(rejected.report.trials.find(t=>t.label==='svg-spatial-flatbush').rejection,'spatial-no-verified-benefit');
 const old=await trial({bad:true});const prior=makeProfile17(old.report,old.result.metrics);assert(prior&&reusable17(prior,5));assert(!Object.hasOwn(prior.options,'spatial'));
 console.log(`PASS: Flatbush range adaptation vs brute-force (${queries} queries), boundary inclusion, new candidate evidence, diagnostic-only, profile reuse and failed full-export fallback`);
})().catch(e=>{console.error(e);process.exitCode=1;});
