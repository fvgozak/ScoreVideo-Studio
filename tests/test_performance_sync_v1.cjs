'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(process.argv[2]||'.'),p=require(path.join(root,'static/performance-sync.js'));
const m=Array.from({length:60},(_,i)=>i*.36+Math.sin(i*.61)*.07+.12),a=m.map(t=>.4+t*.85+.009*t*t),events=m.flatMap((second,i)=>[{second,pitch:60+i%12},{second,pitch:48+i%12}]);
const sr=12000,buf=new Float32Array(Math.ceil((a.at(-1)+1)*sr));
for(let k=0;k<a.length;k++){const t=a[k],f=220*2**((k%12)/12);for(let j=0;j<sr*.22;j++){const s=j/sr;buf[Math.round(t*sr)+j]+=.1*Math.min(1,s/.005)*Math.exp(-s*16)*(Math.sin(2*Math.PI*f*s)+.4*Math.sin(4*Math.PI*f*s));}}
const before=JSON.stringify(events),onset=p.onsets([new Float32Array(buf.length),buf],sr),end=m.at(-1)+.4;
const sync=p.analyze(events,onset,null,end),err=Math.max(...m.map((t,i)=>Math.abs(p.map(sync.anchors,t)-a[i])));
assert(p.validate(sync));assert(err<.06,`synthetic max timing error ${err}`);assert.equal(JSON.stringify(events),before);assert.equal(p.groups(events).length,m.length);
console.log('PASS stereo separate-channel spectral flux + variable tempo, synthetic max error ms:',(err*1000).toFixed(2));
const first=p.manual(sync,m[12],a[12],end,12),second=p.manual(first,m[32],a[32],end,32);
assert(p.validate(second));assert.equal(second.user_locks.length,2);assert.equal(p.map(second.anchors,second.user_locks[1].midi_sec),second.user_locks[1].audio_sec); // source times rounded to 6 decimals
for(let i=0;i<=120;i++){let t=first.user_locks[0].midi_sec*i/120;assert(Math.abs(p.map(first.anchors,t)-p.map(second.anchors,t))<1e-9);}
const redo=p.analyze(events,onset,second,end);assert.deepEqual(redo.user_locks,second.user_locks);assert.deepEqual(redo.anchors.filter(x=>x.midi<=second.user_locks.at(-1).midi_sec),second.anchors.filter(x=>x.midi<=second.user_locks.at(-1).midi_sec));
for(let i=0;i<=100;i++){let t=second.user_locks.at(-1).midi_sec*i/100;assert(Math.abs(p.map(second.anchors,t)-p.map(redo.anchors,t))<1e-9);}
assert.throws(()=>p.manual(second,m[10],a[10],end),/lockOrder/);assert.throws(()=>p.manual(second,m[40],a[5],end),/lockOrder/);assert.throws(()=>p.onsets([new Float32Array(sr*2)],sr),/weak/);assert.throws(()=>p.analyze(events,[.1,.4,.8,1.2],null,end),/weak/);
assert(!p.validate({...sync,anchors:[{midi:0,audio:1},{midi:1,audio:0}]}));assert(!p.validate({...second,user_locks:[{midi_sec:2,audio_sec:2}]}));
console.log('PASS manual locks, previous prefix exact, suffix reanalysis, monotonicity, invalid/weak input refusal');
// Ground-truth fixture: bundled generated piano WAV and corresponding MIDI.
const ctx={};ctx.self=ctx;ctx.window=ctx;vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(root,'static/local-project-codec.js'),'utf8'),ctx);
const timing=ctx.ScoreLocalCodec.midiTiming(fs.readFileSync(path.join(root,'examples/small_morning.mid'))),wav=fs.readFileSync(path.join(root,'examples/small_morning.wav'));
let dataOffset=0,dataSize=0,rate=0,channels=0,bits=0;for(let o=12;o+8<=wav.length;){let tag=wav.toString('ascii',o,o+4),size=wav.readUInt32LE(o+4);if(tag==='fmt '){assert.equal(wav.readUInt16LE(o+8),1);channels=wav.readUInt16LE(o+10);rate=wav.readUInt32LE(o+12);bits=wav.readUInt16LE(o+22);}if(tag==='data'){dataOffset=o+8;dataSize=size;break;}o+=8+size+(size%2);}
assert.equal(channels,1);assert.equal(bits,16);assert.equal(rate,24000);const samples=new Float32Array(Math.floor(dataSize/4));for(let i=0;i<samples.length;i++)samples[i]=(wav.readInt16LE(dataOffset+i*4)+wav.readInt16LE(dataOffset+i*4+2))/65536;
const fitted=p.analyze(timing.note_events,p.onsets([samples],12000),null,timing.midi_duration_sec),fixtureError=Math.max(...timing.note_events.map(e=>Math.abs(p.map(fitted.anchors,e.second)-e.second)));assert(fixtureError<.06,`fixture error ${fixtureError}`);console.log('PASS bundled WAV+MIDI timing, max error ms:',(fixtureError*1000).toFixed(2));
// Actual score follower interpolation code: same mapping including endpoint extrapolation.
vm.runInContext(fs.readFileSync(path.join(root,'static/score-core.js'),'utf8'),ctx);const follower={sync:redo,offsetSec:0};for(let i=0;i<300;i++){const t=end*i/280;assert(Math.abs(ctx.ScoreFollower.prototype.midiToAudio.call(follower,t)-p.map(redo.anchors,t))<1e-8);}
console.log('PASS existing ScoreFollower interpolation parity');
