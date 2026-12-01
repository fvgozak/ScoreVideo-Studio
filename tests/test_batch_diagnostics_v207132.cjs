'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const root=path.resolve(process.argv[2]||'.');
const {Queue,saveVideo,bounded}=require(path.join(root,'static/batch-render-v20713.js'));
const file=new Blob(['video']);
(async()=>{
 let t=0,heap=100,stale,attempt=0;const q=new Queue({clock:()=>t,sample:()=>heap,run:async(j,update)=>{
  stale=update;attempt++;t+=1000;update('loading',0,null,'archiveRead');t+=1000;update('rendering',0,null,'engine.rendering',{completed:1,frameCount:1000});
  t+=120000;update('rendering',0,null,'engine.rendering',{completed:1,frameCount:1000});q.tick();assert.equal(j.attempts.at(-1).idleMs,120000);
  t+=200;update('rendering',0,null,'engine.rendering',{completed:2,frameCount:1000});q.tick();assert.equal(j.attempts.at(-1).idleMs,0);heap=300;q.tick();
  if(attempt===1)throw Error('test encoder failure');return {file,metrics:{frames:10},release:async()=>{t+=100;heap=150;}};
 },save:async()=>{t+=500;return 'a.mp4';}});
 const j=q.add({name:'a.scoremotion'},'16:9');await q.start();assert.equal(j.state,'failed');assert.equal(j.attempts[0].failureStage,'rendering');assert.equal(j.attempts[0].heap.peak,300);
 stale('rendering',70);assert.equal(j.state,'failed');q.retry();await q.start();assert.equal(j.state,'done');assert.equal(j.attempts.length,2);assert.equal(j.attempts[0].error,'test encoder failure');assert.equal(j.attempts[1].outputBytes,5);assert.equal(j.attempts[1].cleanup,'released');assert.equal(j.attempts[1].heap.after,150);assert.equal(j.attempts[1].metrics.frames,10);assert.equal(j.attempts[1].phases.at(-1).stage,'cleanup');assert.equal(j.attempts[1].frames.completed,2);assert.equal(q.report().jobs[0].attempts.length,2);assert.equal(q.report().totalElapsedMs,t);assert.doesNotThrow(()=>JSON.stringify(q.report()));
 const h=new Queue({run:async()=>{throw Object.assign(Error('cancel timeout'),{cleanupUnconfirmed:true});},save:async()=>{throw Error('should not save');}});h.add({name:'a'},'');h.add({name:'b'},'');await h.start();assert.equal(h.jobs[0].state,'failed');assert.equal(h.jobs[0].attempts[0].cleanup,'unconfirmed');assert(h.haltReason);h.retry();await h.start();assert.equal(h.jobs[1].state,'waiting');
 const c=new Queue({run:async()=>({file,release:async()=>{throw Error('release timeout');}}),save:async()=> 'ok.mp4'});c.add({name:'a'},'');c.add({name:'b'},'');await c.start();assert.equal(c.jobs[0].output,'ok.mp4');assert.equal(c.jobs[0].state,'done');assert(c.haltReason);assert.equal(c.jobs[1].state,'waiting');
 let release=false;const s=new Queue({run:async()=>({file,release:async()=>{release=true;}}),save:async()=>{s.stop=true;return 'written.mp4';}});s.add({name:'a'},'');s.add({name:'b'},'');await s.start();assert(release);assert.deepEqual(s.jobs.map(x=>x.state),['done','waiting']);
 const dir={async *entries(){},async getFileHandle(name,{create=false}={}){if(!create)throw new DOMException('missing','NotFoundError');return {async createWritable(){throw Error('disk error');}};},async removeEntry(){throw Error('no permission');}};await assert.rejects(saveVideo(dir,file,'a'),e=>e.cleanupUnconfirmed&&e.message.includes('partial output removal failed'));
 await assert.rejects(bounded(new Promise(()=>{}),10,'timeout'),/timeout/);assert.equal(await bounded(Promise.resolve(123),100,'timeout'),123);
 const html=fs.readFileSync(path.join(root,'static/index.html'),'utf8');for(const id of ['batchDiag207132','batchElapsed207132','batchPhase207132','batchHeap207132','batchWarning207132'])assert.equal(html.split(`id="${id}"`).length,2);
 assert(html.indexOf('id="uploadButton"')<html.indexOf('id="savePortableProject"'));assert(html.includes('batch-render-v20713.js?v=207132'));
 console.log('PASS: diagnostics, monotonic timings, frame heartbeat, retry history, late progress rejection, cleanup safety halt, save-stop boundary, partial file warning, timeout, UI anchors');
})().catch(e=>{console.error(e);process.exitCode=1;});
