'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {Queue}=require(path.resolve(process.argv[2]||'.','static/batch-render-v20713.js'));
(async()=>{
 let stopOnce=true;const calls=[],saved=[],released=[];
 const q=new Queue({run:async(j)=>{calls.push(j.name);assert.equal(q.move(j,0),false);assert.equal(q.retry(j),false);if(j.name==='B'&&stopOnce){stopOnce=false;q.stop=true;}if(j.name==='bad')throw Error('failure');return {file:new Blob(['v']),metrics:{},release:async()=>released.push(j.name)};},save:async(b,n)=>{saved.push(n);return n+'.mp4';}});
 const [a,b,c,d]=['A','B','C','bad'].map(name=>q.add({name},''));
 await q.start();assert.deepEqual(q.jobs.map(j=>j.state),['done','cancelled','waiting','waiting']);assert.deepEqual(saved,['A']);assert.deepEqual(released,['A','B']);assert.equal(b.attempts[0].result,'cancelled');
 assert(q.move(c,1));assert.deepEqual(q.jobs.map(j=>j.name),['A','C','B','bad']);assert(!q.move(c,-1));assert(!q.move({},0));assert(!q.move(c,1));
 await q.start();assert.deepEqual(calls,['A','B','C','B','bad']);assert.deepEqual(saved,['A','C','B']);assert.equal(b.attempts.length,2);assert.equal(b.attempts[1].result,'done');assert.equal(d.state,'failed');assert.equal(a.attempts.length,1);assert(q.retry(d));assert.equal(d.state,'waiting');assert.equal(a.state,'done');assert.equal(q.report().jobs[1].name,'C');
 let n=0;const single=new Queue({run:async()=>{if(!n++)single.stop=true;return {file:new Blob(['v']),metrics:{},release:async()=>{}}},save:async()=> 'single.mp4'});const j=single.add({name:'only'},'');await single.start();assert.equal(j.state,'cancelled');await single.start();assert.equal(j.state,'done');assert.equal(n,2);
 const barrier=new Queue({run:async()=>{barrier.stop=true;return {file:new Blob(['v']),metrics:{},release:async()=>{throw Error('unsafe cleanup')}}},save:async()=> 'never'});const k=barrier.add({name:'bad'},'');barrier.add({name:'other'},'');await barrier.start();assert(barrier.haltReason);assert(!barrier.move(k,1));assert(!barrier.retry(k));await barrier.start();assert.equal(k.attempts.length,1);
 console.log('PASS: cancelled-only resume, ordered restart, no duplicate completed outputs, explicit per-item retry, history and cleanup barrier');
})().catch(e=>{console.error(e);process.exitCode=1});
