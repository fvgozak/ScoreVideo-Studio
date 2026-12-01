/* ScoreMotion 2.0.5.3.1 — deterministic full-frame note impact, independent of camera path. */
(function(root){'use strict';
 const version='2.0.7.10',duration=.85,damping=6,frequency=7,attack=.018,fade=.15;
 const finite=Number.isFinite,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x);};
 const identity=Object.freeze({x:0,y:0,scale:1,active:false});
 const cache=new WeakMap(),preview=new WeakMap();
 const autoRules=Object.freeze({bassMax:48,interval:12,minVelocity:78,peakVelocity:88,onsetWindow:.035,cooldown:.32});
 const styles=Object.freeze({soft:Object.freeze({duration:.36,damping:12,frequency:11,lateral:13,x:5,y:13,attack:.012,fade:.08}),heavy:Object.freeze({duration,damping,frequency,lateral:9,x:12,y:38,attack,fade}),earthquake:Object.freeze({duration:1.35,damping:3.6,frequency:4.5,lateral:5.7,x:22,y:58,attack:.024,fade:.22})});
 const defaults=Object.freeze({trigger:'octave',pitch:48,velocity:88,relative:true,style:'heavy',strength:100});
 function normalizePitches(value){
  if(typeof value==='string'){if(!value.trim())return null;try{value=JSON.parse(value);}catch(_){return null;}}
  if(!Array.isArray(value))return null;
  return [...new Set(value.filter(p=>Number.isInteger(p)&&p>=0&&p<=127))].sort((a,b)=>a-b);
 }
 // Saved edits are sparse, project-scoped, and never keyed by audio time.
 const MAX_EDITS=5000,MAX_JSON=1000000;
 function normalizeEdits(value){
  if(typeof value==='string'){if(value.length>MAX_JSON)return {version:1,edits:{},manual:{}};try{value=JSON.parse(value);}catch(_){value=null;}}
  const result={version:1,edits:{},manual:{}};
  if(!value||value.version!==1)return result;
  for(const kind of ['edits','manual']){
   const obj=value[kind];if(!obj||typeof obj!=='object'||Array.isArray(obj))continue;
   for(const [id,entry] of Object.entries(obj).slice(0,MAX_EDITS)){
    if(!/^[mr]:[0-9a-f]{16}:\d+:\d{1,3}$/.test(id)||!entry||typeof entry!=='object')continue;
    const e={};if(entry.disabled===true)e.disabled=true;
    if(typeof entry.style==='string'&&Object.hasOwn(styles,entry.style))e.style=entry.style;
    if(finite(entry.strength))e.strength=clamp(entry.strength,0,1);
    if(finite(entry.duration))e.duration=clamp(entry.duration,.1,2.5);
    if(finite(entry.offset))e.offset=clamp(entry.offset,-.25,.25);
    if(kind==='manual'||Object.keys(e).length)result[kind][id]=e;
   }
  }
  return result;
 }
 // Fingerprint the actual performance, not the project ID or mapped audio axis.
 // Two 32-bit accumulators avoid accidental reuse after MIDI replacement.
 function fingerprint(notes){let a=2166136261,b=0x9e3779b9;for(const n of notes){const v=[n.midi,n.pitch,n.velocity,n.track??'',n.channel??'',n.key??''].join('|')+';';for(let i=0;i<v.length;i++){a=Math.imul(a^v.charCodeAt(i),16777619);b=Math.imul(b^v.charCodeAt(i),1597334677);}}return (a>>>0).toString(16).padStart(8,'0')+(b>>>0).toString(16).padStart(8,'0');}
 function normalizeSettings(s={}){s=s||{};const num=(v,d,a,b)=>v==null||v===''||!finite(Number(v))?d:clamp(Math.round(Number(v)),a,b);const pitches=normalizePitches(s.pitches);return Object.freeze({...(typeof s.eventEdits==='string'&&s.eventEdits.length<=MAX_JSON?{eventEdits:s.eventEdits}:{}),...(pitches===null?{}:{pitches:Object.freeze(pitches)}),trigger:['octave','bass','chord','any','note'].includes(s.trigger)?s.trigger:defaults.trigger,pitch:num(s.pitch,48,0,127),velocity:num(s.velocity,88,1,127),relative:s.relative!==false,style:Object.hasOwn(styles,s.style)?s.style:'heavy',strength:num(s.strength,100,0,100)});}
 function automatic(attacks,r=autoRules){
  const notes=(attacks||[]).map(n=>({time:n.audio,pitch:n.soundingPitch??n.pitch,velocity:n.velocity,id:n.id})).filter(n=>finite(n.time)&&n.time>=0&&Number.isInteger(n.pitch)&&n.pitch>=0&&n.pitch<=127&&finite(n.velocity)&&n.velocity>=r.minVelocity&&n.velocity<=127).sort((a,b)=>a.time-b.time||a.pitch-b.pitch);
  const recent=new Map(),hits=[],trigger=r.trigger||'octave';
  const emit=(time,low,velocity,anchor)=>{
   const strength=clamp(.4+.5*(velocity-r.minVelocity)/Math.max(1,127-r.minVelocity)+.1*clamp((r.bassMax-low)/27,0,1),.4,1)*(r.strength??100)/100;
   if(!strength)return;
   const hit={time,strength,source:'auto',pitch:low,velocity,...(anchor?.id?{id:anchor.id}:{})};
   const last=hits.at(-1);
   if(last&&hit.time-last.groupStart<=r.onsetWindow){if(hit.strength>last.strength)hits[hits.length-1]={...hit,groupStart:last.groupStart};}
   else hits.push({...hit,groupStart:hit.time});
  };
  for(const n of notes){
   if(trigger==='octave'){
    for(const otherPitch of [n.pitch-r.interval,n.pitch+r.interval]){
     const q=recent.get(otherPitch);if(!q||n.time-q.time>r.onsetWindow+1e-9)continue;
     const low=Math.min(n.pitch,q.pitch);if(low>r.bassMax||Math.max(n.velocity,q.velocity)<r.peakVelocity)continue;
     emit(n.time,low,Math.min(n.velocity,q.velocity),n.pitch<=q.pitch?n:q);
    }
   }else if(trigger==='chord'){
    recent.set(n.pitch,n);
    const group=[...recent.values()].filter(q=>n.time-q.time<=r.onsetWindow+1e-9);
    if(group.length>=3&&Math.min(...group.map(q=>q.pitch))<=r.bassMax&&Math.max(...group.map(q=>q.velocity))>=r.peakVelocity)
     emit(n.time,Math.min(...group.map(q=>q.pitch)),Math.min(...group.map(q=>q.velocity)),group.reduce((a,b)=>a.pitch<=b.pitch?a:b));
   }else if(n.velocity>=r.peakVelocity&&(trigger==='any'||(trigger==='bass'&&n.pitch<=r.bassMax)||(trigger==='note'&&(r.pitches? r.pitches.includes(n.pitch):n.pitch===r.bassMax))))emit(n.time,n.pitch,n.velocity,n);
   recent.set(n.pitch,n);
  }
  const events=[];for(const hit of hits){const last=events.at(-1);if(last&&hit.time-last.time<r.cooldown){continue;}const {groupStart,...event}=hit;events.push(event);}
  return {events,candidates:hits.length,suppressed:hits.length-events.length};
 }
 function build(points,attacks,auto=false,autoAttacks=attacks,rules=autoRules,edits=null){
  const attackKeys=new Set((attacks||[]).map(n=>n.scoreKey).filter(Boolean));
  const raw=[];let skipped=0;
  for(const p of (points||[]).slice(0,500)){
   const strength=clamp(Number(p.shake)||0,0,1);if(!strength)continue;
   if(!finite(p.time)||!attackKeys.has(p.key)){skipped++;continue;}
   raw.push({time:p.time,strength,source:"manual"});
  }
  raw.sort((a,b)=>a.time-b.time);const events=[];
  for(const p of raw){const last=events.at(-1);if(last&&p.time-last.time<=.001){last.strength=Math.max(last.strength,p.strength);}else events.push({...p});}
  const merged=raw.length-events.length;
  const autoPlan=auto?automatic(autoAttacks,rules):{events:[],candidates:0,suppressed:0};
  const manual=events.slice();let suppressedByManual=0;
  const rows=[],active=[],byId=new Map();
  const stored=edits||{edits:{},manual:{}};
  // Manual additions are anchored to actual performed notes and bypass auto gates.
  for(const hit of autoPlan.events){if(hit.id)byId.set(hit.id,hit);else active.push(hit);}
  if(auto&&edits){
   for(const n of autoAttacks||[]){if(!n.id||!Object.hasOwn(stored.manual,n.id)||!finite(n.audio)||n.audio<0)continue;
    const hit=byId.get(n.id)||{id:n.id,time:n.audio,pitch:n.pitch??n.soundingPitch,velocity:n.velocity,strength:1,source:'added'};
    byId.set(n.id,{...hit,source:'added'});
   }
  }
  for(const hit of byId.values()){
   const e=hit.source==='added'?{...stored.edits[hit.id],...stored.manual[hit.id]}:stored.edits[hit.id]||{};
   const row={...hit,baseTime:hit.time,baseStrength:hit.strength,edited:Object.keys(e).length>0,disabled:e.disabled===true};
   if(e.style)row.style=e.style;if(finite(e.strength))row.strength=e.strength;
   if(finite(e.duration))row.duration=e.duration;if(finite(e.offset))row.time=Math.max(0,hit.time+e.offset);
   // Keep excluded and suppressed rows visible for restoration.
   row.suppressed=manual.some(p=>Math.abs(p.time-row.time)<=autoRules.onsetWindow);
   if(row.suppressed&&!row.disabled)suppressedByManual++;
   rows.push(row);
   if(!row.disabled&&!row.suppressed&&row.strength>0){const {baseTime,baseStrength,edited,disabled,suppressed,...event}=row;events.push(event);}
  }
  for(const hit of active){if(manual.some(p=>Math.abs(p.time-hit.time)<=autoRules.onsetWindow)){suppressedByManual++;continue;}events.push(hit);}
  events.sort((a,b)=>a.time-b.time);rows.sort((a,b)=>a.baseTime-b.baseTime||a.pitch-b.pitch);
  return {events,editorEvents:rows,skipped,merged,autoCandidates:autoPlan.candidates,autoSuppressed:autoPlan.suppressed,suppressedByManual};
 }
 function sampleLegacy(plan,t,w,h){
  if(!plan?.events?.length||!finite(t)||!(w>0&&h>0))return identity;
  const style=styles[plan.style]||styles.heavy;
  const a=plan.events;let l=0,r=a.length;while(l<r){const m=(l+r)>>>1;if(a[m].time<=t)l=m+1;else r=m;}
  let x=0,y=0,bound=0;
  for(let i=l-1;i>=0;i--){const age=t-a[i].time;if(age>=style.duration)break;if(age<=0)continue;
   const e=a[i].strength*smooth(age/style.attack)*Math.exp(-style.damping*age)*(1-smooth((age-style.duration+style.fade)/style.fade));
   // Sharp downward jolt, lower-frequency vertical recoil, smaller lateral wobble.
   x+=e*Math.sin(2*Math.PI*style.lateral*age+.35);y+=e*Math.sin(2*Math.PI*style.frequency*age);bound+=e;
  }
  if(bound<=1e-10)return identity;
  const unit=Math.min(w,h)/1080;
  // Saturate overlapping impacts smoothly. The envelope bounds the translation,
  // so the overscan changes with decay rather than oscillating at shake frequency.
  x=style.x*unit*Math.tanh(x);y=style.y*unit*Math.tanh(y);
  const envelope=Math.tanh(bound),overscan=1+2*Math.max(style.x*unit*envelope/w,style.y*unit*envelope/h);
  return {x,y,scale:overscan,active:true};
 }
 function sample(plan,t,w,h){
  if(!(plan?.hasEventStyleOverrides??plan?.events?.some(e=>e.style||e.duration)))return sampleLegacy(plan,t,w,h);
  if(!plan?.events?.length||!finite(t)||!(w>0&&h>0))return identity;
  const base=styles[plan.style]||styles.heavy;
  const a=plan.events;let l=0,r=a.length;while(l<r){const m=(l+r)>>>1;if(a[m].time<=t)l=m+1;else r=m;}
  const groups=new Map();
  for(let i=l-1;i>=0;i--){const hit=a[i],age=t-hit.time;if(age>=2.5)break;if(age<=0)continue;
   const style=styles[hit.style]||base,d=hit.duration??style.duration,ratio=d/style.duration,u=age/ratio;
   if(age>=d)continue;
   const e=hit.strength*smooth(u/style.attack)*Math.exp(-style.damping*u)*(1-smooth((u-style.duration+style.fade)/style.fade));
   let g=groups.get(style);if(!g){g={x:0,y:0,bound:0};groups.set(style,g);}
   g.x+=e*Math.sin(2*Math.PI*style.lateral*u+.35);g.y+=e*Math.sin(2*Math.PI*style.frequency*u);g.bound+=e;
  }
  let x=0,y=0,bx=0,by=0;
  for(const [style,g] of groups){if(g.bound<=1e-10)continue;const envelope=Math.tanh(g.bound);x+=style.x*Math.tanh(g.x);y+=style.y*Math.tanh(g.y);bx+=style.x*envelope;by+=style.y*envelope;}
  if(bx+by<=0)return identity;
  const unit=Math.min(w,h)/1080;
  // Per-style saturation preserves isolated events exactly, even if other styles
  // occur elsewhere in the song. Mixed overlapping impacts have a fixed cap.
  x=unit*clamp(x,-22,22);y=unit*clamp(y,-58,58);
  const overscan=1+2*Math.max(unit*Math.min(bx,22)/w,unit*Math.min(by,58)/h);
  return {x,y,scale:overscan,active:true};
 }
 // Use the performed MIDI attacks, not the subset mapped to engraved heads.
 // Use the same time axis as the keyboard, including its independent offset.
 function performedAttacks(stage){
  const f=stage.follower,raw=f.noteEvents;
  const fallback=!Array.isArray(raw)||!raw.length||typeof f.midiToAudio!=='function';
  const trim=(Number(stage.settings?.piano?.offsetSec??f.offsetSec)||0)-(Number(f.offsetSec)||0);
  const notes=fallback?(f.noteTriggers||[]).map(n=>({...n,midi:n.midi??n.beat??0,pitch:n.soundingPitch??n.pitch,key:n.scoreKey})):raw.map(n=>{const midi=finite(n.second)?n.second:(finite(n.beat)?f.beatToSeconds?.(n.beat):NaN);return {midi,audio:finite(midi)?f.midiToAudio(midi)+trim:NaN,pitch:n.pitch,velocity:n.velocity,track:n.track,channel:n.channel};});
  const hash=fingerprint(notes);
  notes.forEach((n,i)=>{n.id=`${fallback?'r':'m'}:${hash}:${i}:${n.pitch}`;});
  return {notes,source:fallback?'mapped-fallback':'performed-midi'};
 }
 function effectiveRules(notes,settings=defaults){
  const base={...autoRules,bassMax:settings.pitch,peakVelocity:settings.velocity,minVelocity:Math.max(1,settings.velocity-10),trigger:settings.trigger,strength:settings.strength,...(settings.pitches?{pitches:settings.pitches}:{})};
  if(!settings.relative)return base;
  // Quietly recorded but expressive performances can have no velocity >=88.
  // Preserve absolute gates for loud performances; adapt only to genuine dynamics.
  const counts=new Uint32Array(128);let count=0,min=127,max=0;
  for(const n of notes){const v=n.velocity;if(!Number.isInteger(v)||v<1||v>127)continue;counts[v]++;count++;min=Math.min(min,v);max=Math.max(max,v);}
  const percentile=q=>{let total=0;for(let v=1;v<=127;v++){total+=counts[v];if(total>=Math.ceil(count*q))return v;}return 127;};
  if(count<8||max-min<12)return base;
  const p75=percentile(.75),p90=percentile(.90);
  if(p90>=base.peakVelocity||max<60)return base;
  const peakVelocity=clamp(p90,60,base.peakVelocity),minVelocity=clamp(Math.min(p75,peakVelocity-5),Math.min(48,base.minVelocity),base.minVelocity);
  return {...base,minVelocity,peakVelocity,relative:true};
 }
 function invalidate(follower){if(follower)cache.delete(follower);}
 function planFor(stage){
  const f=stage?.follower;if(!f)return null;
  const auto=stage.settings?.autoImpact===true,manual=f.scrollMode==='horizontal'&&f.cameraMode==='continuous-points',points=manual?f.cameraPoints:null;
  if(!auto&&!manual)return null;
  const pianoOffset=stage.settings?.piano?.offsetSec,settings=stage.settings?.impactSettings;
  const configKey=settings?`${settings.trigger}|${settings.pitch}|${settings.velocity}|${settings.relative}|${settings.style}|${settings.strength}|${JSON.stringify(settings.pitches??null)}`:"default";
  let c=cache.get(f);if(c&&c.points===f.cameraPoints&&c.attacks===f.noteTriggers&&c.raw===f.noteEvents&&c.auto===auto&&c.manual===manual&&c.sync===f.sync&&c.offset===f.offsetSec&&c.pianoOffset===pianoOffset&&c.configKey===configKey&&c.eventEdits===settings?.eventEdits)return c.plan;
  const performed=auto?performedAttacks(stage):{notes:[],source:'disabled'};
  const config=normalizeSettings(settings);
  const rules=effectiveRules(performed.source==='performed-midi'?performed.notes:[],config);
  const edits=normalizeEdits(config.eventEdits);
  const plan=build(points,f.noteTriggers,auto,performed.notes,rules,edits);
  plan.editorAttacks=performed.notes;plan.editCount=Object.keys(edits.edits).length+Object.keys(edits.manual).length;
  const measures=(f.measureStarts||[]).filter(m=>finite(m.midi)).slice().sort((a,b)=>a.midi-b.midi);
  const lookup=new Map(performed.notes.map(n=>[n.id,n]));
  for(const row of plan.editorEvents){const n=lookup.get(row.id);row.measure=n?measureAt(measures,n.midi):null;}
  plan.editorMeasures=measures;
  plan.attackSource=performed.source;plan.attackCount=performed.notes.length;plan.effectiveRules=rules;plan.style=config.style;plan.settings=config;plan.hasEventStyleOverrides=plan.events.some(e=>e.style||e.duration);
  const represented=new Set(plan.editorEvents.map(e=>e.id));plan.unmatched=[...new Set([...Object.keys(edits.edits),...Object.keys(edits.manual)])].filter(id=>!represented.has(id)).length;
  cache.set(f,{points:f.cameraPoints,attacks:f.noteTriggers,raw:f.noteEvents,auto,manual,sync:f.sync,offset:f.offsetSec,pianoOffset,configKey,eventEdits:settings?.eventEdits,plan});return plan;
 }
 function measureAt(measures,midi){let l=0,r=measures.length;while(l<r){const m=(l+r)>>>1;if(measures[m].midi<=midi+1e-6)l=m+1;else r=m;}return l?measures[l-1].number:null;}
 function editor(stage){const plan=planFor(stage);return {events:plan?.editorEvents?.map(e=>({...e}))||[],editCount:plan?.editCount||0,unmatched:plan?.unmatched||0};}
 function nearby(stage,t){const p=planFor(stage);return (p?.editorAttacks||[]).filter(n=>finite(n.audio)&&n.audio>=0&&Number.isInteger(n.pitch)&&n.pitch>=0&&n.pitch<=127&&finite(n.velocity)&&Math.abs(n.audio-t)<=.25).sort((a,b)=>Math.abs(a.audio-t)-Math.abs(b.audio-t)||a.pitch-b.pitch).slice(0,64).map(n=>({id:n.id,time:n.audio,pitch:n.pitch,velocity:n.velocity,measure:measureAt(p.editorMeasures,n.midi)}));}
 function pose(stage,t=stage?.time){return sample(planFor(stage),t,stage?.settings?.width,stage?.settings?.height);}
 function offset(p,w,h){return {x:p.x+(1-p.scale)*w/2,y:p.y+(1-p.scale)*h/2};}
 function clear(viewport){const old=viewport&&preview.get(viewport);if(!old)return;for(const key of Object.keys(old))viewport.style[key]=old[key];preview.delete(viewport);}
 function previewBlockReason(stage){
  if(stage?._impactPreviewDisabled)return 'export-composer';
  if(root.ScoreCameraPointEditor?.active?.())return 'camera-point-editing';
  // The notation overlay also displays passive engraving overflow warnings.
  // Its visibility alone does not mean the user is editing.
  const doc=root.document;
  if(doc?.getElementById('scoreEditOverlay')?.hidden===false||doc?.getElementById('scoreEditorToggle')?.getAttribute('aria-pressed')==='true')return 'score-editing';
  return null;
 }
 function applyPreview(stage,t=stage?.time){
  const v=stage?.viewport;if(!v?.style)return identity;clear(v);
  // Editing overlays stay in unshaken geometry; the output path is independent.
  if(previewBlockReason(stage))return identity;
  const p=pose(stage,t);if(!p.active)return p;
  const {width:w,height:h}=stage.settings,b=v.getBoundingClientRect(),o=offset(p,w,h);
  if(!(b.width>0&&b.height>0))return identity;
  preview.set(v,{translate:v.style.translate,scale:v.style.scale,transformOrigin:v.style.transformOrigin});
  // Individual CSS transforms are in display pixels, before the existing editor
  // transform:scale(previewScale). Keep the latter untouched.
  v.style.transformOrigin='0 0';v.style.translate=`${o.x*b.width/w}px ${o.y*b.height/h}px`;v.style.scale=String(p.scale);
  return p;
 }
 function applyGpu(container,p,w,h){
  if(!container?.position?.set||!container?.scale?.set)return;
  const o=offset(p,w,h);container.position.set(o.x,o.y);container.scale.set(p.scale);
 }
 function report(stage=root.__scoreVideoDebug?.getStage?.()){
  const plan=planFor(stage),w=stage?.settings?.width,h=stage?.settings?.height;
  if(!plan)return {version,status:'inactive',reason:'automatic impact off and no continuous manual camera points (or no stage)'};
  return {version,status:'ok',events:plan.events.length,merged:plan.merged,skipped:plan.skipped,autoEnabled:stage.settings.autoImpact,manualEvents:plan.events.filter(e=>e.source==='manual').length,autoEvents:plan.events.filter(e=>e.source==='auto').length,autoCandidates:plan.autoCandidates,autoSuppressed:plan.autoSuppressed,suppressedByManual:plan.suppressedByManual,autoRules,effectiveRules:plan.effectiveRules,attackSource:plan.attackSource,attackCount:plan.attackCount,previewBlockReason:previewBlockReason(stage),width:w,height:h,settings:plan.settings,style:plan.style,frequency:styles[plan.style].frequency,damping:styles[plan.style].damping,duration:styles[plan.style].duration,pose:pose(stage),impacts:plan.events.map(e=>({...e})),editorEvents:plan.editorEvents.map(e=>({...e})),unmatchedEdits:plan.unmatched,notes:['Manual nonzero shake points and optional bass-octave impacts on performed MIDI attacks (mapped fallback for older projects). Zoom timing and duration do not shift impact onset.','Full-frame translation plus envelope-based edge coverage; no roll in this version.']};
 }
 const api={version,duration,identity,autoRules,styles,defaults,normalizePitches,normalizeSettings,normalizeEdits,editor,nearby,automatic,build,sample,pose,offset,clear,invalidate,performedAttacks,effectiveRules,applyPreview,applyGpu,report};root.ScoreImpactShakeV20531=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window==='undefined'?globalThis:window);
