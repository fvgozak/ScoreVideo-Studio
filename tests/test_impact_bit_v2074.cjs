const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const r=path.resolve(process.argv[2]||'.'),A=require(path.join(r,'static/cinematic/impact-shake-v20531.js'));
const f={cameraMode:'follow',scrollMode:'vertical',noteTriggers:[],cameraPoints:[],offsetSec:0,sync:null,noteEvents:[{second:1,pitch:36,velocity:110},{second:1.01,pitch:48,velocity:105}],midiToAudio(t){return t+this.offsetSec+(this.sync?.shift||0);}};
const stage={follower:f,settings:{autoImpact:true,width:1920,height:1080,piano:{offsetSec:0}},time:1.05};
for(const mode of ['follow','fixed','points','smooth-flow','continuous-points','cinematic']){f.cameraMode=mode;assert.equal(A.report(stage).autoEvents,1);assert.equal(A.report(stage).attackSource,'performed-midi');assert(A.pose(stage).active);}
// Octave need not have any mapped score head, and is available to MIDI-only stages.
f.scrollMode=undefined;assert.equal(A.report(stage).autoEvents,1);
assert.equal(A.report(stage).impacts[0].time,1.01);stage.settings.piano.offsetSec=.3;assert(Math.abs(A.report(stage).impacts[0].time-1.31)<1e-9);
f.sync={shift:.5};assert(Math.abs(A.report(stage).impacts[0].time-1.81)<1e-9);f.sync.shift=.7;A.invalidate(f);assert(Math.abs(A.report(stage).impacts[0].time-2.01)<1e-9);
stage.settings.piano.offsetSec=0;f.sync=null;f.noteEvents=[...Array.from({length:20},(_,i)=>({second:i*.2,pitch:65,velocity:40+i})),{second:5,pitch:36,velocity:75},{second:5.01,pitch:48,velocity:72}];
let rep=A.report(stage);assert(rep.effectiveRules.relative);assert.equal(rep.autoEvents,1);assert.equal(rep.impacts[0].time,5.01);
f.noteEvents=Array.from({length:20},(_,i)=>({second:i*.4,pitch:i%2?48:36,velocity:65}));assert(!A.report(stage).effectiveRules.relative);assert.equal(A.report(stage).autoEvents,0);
f.noteEvents=[{second:1,pitch:36,velocity:110},{second:1,pitch:43,velocity:110}];assert.equal(A.report(stage).autoEvents,0);
stage.settings.autoImpact=false;assert.equal(A.report(stage).status,'inactive');
const app=fs.readFileSync(path.join(r,'static/app.js'),'utf8');assert(!app.includes('ScoreMotionBit'));assert(app.includes('else stage?.seek(t);'));
console.log('PASS: performed MIDI incl. unmapped notes, all camera modes, piano offset and sync invalidation, quiet expressive dynamics, flat velocities and non-octaves excluded, normal preview integration');
