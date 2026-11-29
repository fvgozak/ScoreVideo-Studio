const assert=require('node:assert/strict'),path=require('node:path');
const root=path.resolve(process.argv[2]||'.'),P=require(path.join(root,'static/performance-sync.js')),L=require(path.join(root,'static/performance-local.js'));
const sync=P.manual(null,2,2,12),old=sync.anchors;const m=Array.from({length:23},(_,i)=>(i+1)*.5);const a=m.map(t=>t>4&&t<8?t+.18:t);
const measures=[0,2,4,6,8,10].map(midi=>({midi}));const d=L.diagnose(m,a,old,measures,12,2);assert(d[2].suspect&&d[3].suspect);assert(!d[1].suspect&&!d[4].suspect);assert(d[0].locked);
const r=L.repair(sync,old,m,a,4,8,12);assert(P.validate(r.sync));assert.deepEqual(r.sync.user_locks,sync.user_locks);assert(r.after.matched>r.before.matched);assert.equal(r.after.matched,7);
for(let i=0;i<=1200;i++){let t=i/100;if(t<=4||t>=8)assert(Math.abs(P.map(r.sync.anchors,t)-P.map(old,t))<1e-10);}
assert.throws(()=>L.repair(sync,old,m,a,0,8,12),/locked/);assert.throws(()=>L.repair(sync,old,m,m,4,8,12),/localNoGain/);assert.throws(()=>L.repair(sync,old,m,[4.2,4.5],4,8,12),/localWeak/);assert.throws(()=>L.repair(sync,old,m,a,4,8,7),/localLimit/);
assert.deepEqual(L.evidence([1,1.05],[1.02],old),{expected:2,matched:1,missed:1,extra:0});
assert.equal(L.attacks([{second:1},{second:.1},{second:.11},{second:NaN}]).length,2);
assert.deepEqual(sync.anchors,old);console.log('PASS suspect measures, one-to-one matching, local improvement, unchanged outside range and locks, weak/no gain rejection');
