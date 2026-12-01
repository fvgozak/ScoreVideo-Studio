const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(process.argv[2]||'.'),A=require(path.join(root,'static/cinematic/impact-shake-v20531.js'));
const n=(second,pitch,velocity=110)=>({second,pitch,velocity});
const f={cameraMode:'follow',scrollMode:'horizontal',noteTriggers:[],cameraPoints:[],noteEvents:[n(1,36),n(2,36),n(2.01,48),n(3,36),n(3.01,43),n(3.02,52),n(4,72),n(5,36,70),n(6,36),n(6.06,43),n(6.07,52)],midiToAudio:t=>t};
const stage={follower:f,settings:{width:1920,height:1080,autoImpact:true},time:2.06};
const set=s=>stage.settings.impactSettings=A.normalizeSettings({...s,relative:false});
const times=()=>A.report(stage).impacts.map(e=>e.time);
set({trigger:'octave'});assert.deepEqual(times(),[2.01]);
set({trigger:'bass'});assert.deepEqual(times(),[1,2,3,6]);
set({trigger:'chord'});assert.deepEqual(times(),[3.02]);
set({trigger:'any'});assert.deepEqual(times(),[1,2,3,4,6]);
set({trigger:'note',pitch:48});assert.deepEqual(times(),[2.01]);
set({trigger:'note',pitch:36,velocity:65});assert.deepEqual(times(),[1,2,3,5,6]);
set({trigger:'note',pitch:36,velocity:120});assert.deepEqual(times(),[]);
set({trigger:'note',pitch:36,strength:0});assert.deepEqual(times(),[]);
set({trigger:'octave',strength:100});const max=A.report(stage).impacts[0].strength;
set({trigger:'octave',strength:50});assert.equal(A.report(stage).impacts[0].strength,max*.5);
const peaks={};for(const style of Object.keys(A.styles)){
 set({style});assert.equal(A.report(stage).style,style);let peak=0;const samples=[];
 for(let i=0;i<900;i++){const t=2.01+i/600;const p=A.pose(stage,t);samples.push(p);peak=Math.max(peak,Math.abs(p.y));for(const [w,h] of [[1920,1080],[1080,1920],[1080,1080],[2560,1440]]){const q=A.sample({style,events:A.report(stage).impacts},t,w,h),o=A.offset(q,w,h);assert(o.x<=1e-8&&o.y<=1e-8);assert(o.x+q.scale*w>=w-1e-8&&o.y+q.scale*h>=h-1e-8);}}
 assert.deepEqual(A.pose(stage,2.01+A.styles[style].duration+.001),A.identity);assert.deepEqual(A.pose(stage,2),A.identity);assert.deepEqual(samples.slice().reverse(),samples.map((_,i)=>A.pose(stage,2.01+(899-i)/600)));peaks[style]=peak;
}
assert(peaks.soft<peaks.heavy&&peaks.heavy<peaks.earthquake);
// Manual points retain their existing strength, even if automatic strength is zero.
f.cameraMode='continuous-points';f.noteTriggers=[{scoreKey:'m1',audio:1,pitch:36,velocity:110}];f.cameraPoints=[{key:'m1',time:1,shake:.7}];set({style:'earthquake',strength:0});assert.deepEqual(A.report(stage).impacts,[{time:1,strength:.7,source:'manual'}]);
assert.deepEqual(A.normalizeSettings({trigger:'x',pitch:-20,velocity:900,style:'__proto__',strength:-1}),{trigger:'octave',pitch:0,velocity:127,relative:true,style:'heavy',strength:0});assert.deepEqual(A.normalizeSettings(null),A.defaults);
// Stage config uses shared settings in normal, BIT and offline modes.
const app=fs.readFileSync(path.join(root,'static/app.js'),'utf8'),runtime=fs.readFileSync(path.join(root,'static/stage-runtime.js'),'utf8');
assert(app.includes('camera_impact_settings:{trigger:'));assert(runtime.includes('normalizeSettings(s.camera_impact_settings)'));
console.log('PASS: five trigger modes, exact pitch, threshold, strength, cache refresh, manual priority, 3 shake styles, causal/reverse sampling, 4 resolutions, shared config. Peak Y:',peaks);
