import assert from 'node:assert/strict';
import {VideoEncodeQueue} from '../static/offline/video-encode-queue.js';
import fs from 'node:fs';import vm from 'node:vm';
const defer=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject};};
for(const limit of [2,4,6,8]){
 const gates=[],frames=[],expected=[],completed=[];let drawn=0;
 const q=new VideoEncodeQueue({add(time,duration){const gate=defer();gates.push(gate);frames.push({drawn,time,duration});return gate.promise;}},{maxInFlight:limit,onComplete(i,ms,ok){assert(ok);completed.push(i);}});
 let p=q.add(0,1/60,0);gates[0].resolve();await p;
 for(let i=1;i<=limit;i++){drawn=i;await q.add(i/60,1/60,i);}
 assert.equal(q.inFlight,limit);drawn=limit+1;p=q.add(drawn/60,1/60,drawn);assert.equal(gates.length,limit+1);
 gates[1].resolve();await p;assert.equal(gates.length,limit+2);
 for(const g of gates)g.resolve();await q.drain();assert.equal(q.peakInFlight,limit);assert.equal(q.inFlight,0);
 for(let i=0;i<limit+2;i++)expected.push({drawn:i,time:i/60,duration:1/60});
 assert.deepEqual(frames,expected);assert.deepEqual(completed.sort((a,b)=>a-b),expected.map(x=>x.drawn));
}
assert.throws(()=>new VideoEncodeQueue({add(){}},{maxInFlight:9}),/between 1 and 8/);
const ctx={window:{},performance};vm.createContext(ctx);vm.runInContext(fs.readFileSync('static/gpu-composer.js','utf8'),ctx);
const C=ctx.window.ScoreGpuComposer._test.GPUComposer;
const c=Object.create(C.prototype);Object.assign(c,{prefetchPool:new Map(),prefetchBytes:0,prefetchStats:{discarded:0,waitMs:0,used:0,readyHits:0,joined:0,uniqueKeys:0,repeatKeyMisses:0,evictedKeyMisses:0},rasterSeen:new Set(),rasterEvicted:new Set()});
const stage={settings:{effects:{drawScore:false}}};
const item=(key,ready=false)=>{const gate=defer(),x={signature:'sig',settings:stage.settings,ready,bytes:4,promise:gate.promise};c.prefetchPool.set(key,x);c.prefetchBytes+=4;return {gate,x};};
let {gate,x}=item('a');let p=c.takePrefetch('a','sig',stage,0);gate.resolve({image:{}});assert(await p);assert.equal(c.prefetchStats.joined,1);assert.equal(c.prefetchBytes,0);
({gate,x}=item('b',true));gate.resolve(null);assert.equal(await c.takePrefetch('b','sig',stage,0),null);assert.equal(c.prefetchBytes,0);
({gate,x}=item('c'));p=c.takePrefetch('c','sig',stage,0);c.dropPrefetch('c');assert(x.discarded);gate.resolve(null);assert.equal(await p,null);assert.equal(c.prefetchBytes,0);
({gate,x}=item('d',true));let closed=0;x.result={image:{close(){closed++;}}};gate.resolve(x.result);assert.equal(await c.takePrefetch('d','different',stage,0),null);assert.equal(closed,1);
c.recordRasterMiss('a');c.rasterEvicted.add('a');c.recordRasterMiss('a');assert.equal(c.prefetchStats.uniqueKeys,1);assert.equal(c.prefetchStats.repeatKeyMisses,1);assert.equal(c.prefetchStats.evictedKeyMisses,1);
console.log('PASS: queues 2/4/6/8, frame snapshots/order, hard bound, prefetch pending join, failed fallback, close race, stale signature and eviction tracking');
