const assert=require('node:assert/strict'),path=require('node:path');
const root=path.resolve(process.argv[2]||'.'),p=require(path.join(root,'static/performance-sync.js')),e=require(path.join(root,'static/performance-editor.js'));
let sync=p.manual(null,2,2.3,12,1);const lock=sync.user_locks[0],original=JSON.stringify(sync);
const a=e.edit(sync,5,5.8,12,15),b=e.edit(a,8,9.4,12,15),c=e.edit(b,5,5.9,12,15);
assert.equal(JSON.stringify(sync),original);assert(p.validate(c));assert.equal(p.map(c.anchors,5),5.9);assert.equal(p.map(c.anchors,8),9.4);assert.deepEqual(c.user_locks,[lock]);assert.equal(c.anchors.length,b.anchors.length);
for(let i=0;i<=200;i++)assert.equal(p.map(c.anchors,i/100),p.map(sync.anchors,i/100));
assert.throws(()=>e.edit(c,2,2.4,12,15),/lockOrder/);assert.throws(()=>e.edit(c,1,1.2,12,15),/lockOrder/);assert.throws(()=>e.edit(c,5,10,12,15),/invalid/);assert.throws(()=>e.edit(c,8,17,12,15),/invalid/);assert.throws(()=>e.edit(c,-1,2,12,15),/invalid/);
for(let i=0;i<1200;i++){let x=i/100;assert(Math.abs(e.inverse(c.anchors,p.map(c.anchors,x))-x)<1e-9);}
const x=e.edit(null,4,4.4,10,12);assert(p.validate(x));assert.equal(x.anchors.length,3);assert.equal(p.map(x.anchors,4),4.4);
const locked=p.manual(c,5,5.9,12);assert(p.validate(locked));assert.equal(locked.user_locks.length,2);assert.throws(()=>e.edit(locked,4,4.3,12,15),/lockOrder/);
const channels=[Float32Array.from([0,.2,-.4,0,.7,0,-.1,0]),Float32Array.from([0,-.2,.6,0,-.9,0,.1,0])],wave=e.peaks({sampleRate:8,length:8,numberOfChannels:2,getChannelData:i=>channels[i]},2);assert(Math.abs(wave.lo[0]+.4)<1e-6);assert(Math.abs(wave.hi[0]-.6)<1e-6);assert(Math.abs(wave.lo[1]+.9)<1e-6);assert(Math.abs(wave.hi[1]-.7)<1e-6);assert.equal(wave.step,.5);
console.log('PASS local anchor edits, locked prefix exact, insertion/replacement, invalid crossing rejected, inverse map, stereo peak envelope');
