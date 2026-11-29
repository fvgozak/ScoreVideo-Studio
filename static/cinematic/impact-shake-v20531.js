/* ScoreMotion 2.0.5.3.1 — deterministic full-frame note impact, independent of camera path. */
(function(root){'use strict';
 const version='2.0.5.3.1',duration=.85,damping=6,frequency=7,attack=.018,fade=.15;
 const finite=Number.isFinite,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x);};
 const identity=Object.freeze({x:0,y:0,scale:1,active:false});
 const cache=new WeakMap(),preview=new WeakMap();
 const autoRules=Object.freeze({bassMax:48,interval:12,minVelocity:78,peakVelocity:88,onsetWindow:.035,cooldown:.32});
 function automatic(attacks){
  const r=autoRules,notes=(attacks||[]).map(n=>({time:n.audio,pitch:n.soundingPitch??n.pitch,velocity:n.velocity})).filter(n=>finite(n.time)&&n.time>=0&&Number.isInteger(n.pitch)&&n.pitch>=0&&n.pitch<=127&&finite(n.velocity)&&n.velocity>=r.minVelocity&&n.velocity<=127).sort((a,b)=>a.time-b.time||a.pitch-b.pitch);
  const recent=new Map(),hits=[];
  // Sliding onset window avoids splitting an octave at an unrelated chord boundary.
  for(const n of notes){
   for(const otherPitch of [n.pitch-r.interval,n.pitch+r.interval]){
    const q=recent.get(otherPitch);if(!q||n.time-q.time>r.onsetWindow+1e-9)continue;
    const low=Math.min(n.pitch,q.pitch);if(low>r.bassMax||Math.max(n.velocity,q.velocity)<r.peakVelocity)continue;
    const velocity=Math.min(n.velocity,q.velocity),strength=clamp(.4+.5*(velocity-r.minVelocity)/(127-r.minVelocity)+.1*clamp((r.bassMax-low)/27,0,1),.4,1);
    const hit={time:n.time,strength,source:'auto',pitch:low,velocity};
    const last=hits.at(-1);
    if(last&&hit.time-last.groupStart<=r.onsetWindow){if(hit.strength>last.strength)hits[hits.length-1]={...hit,groupStart:last.groupStart};}
    else hits.push({...hit,groupStart:hit.time});
   }
   recent.set(n.pitch,n);
  }
  const events=[];for(const hit of hits){const last=events.at(-1);if(last&&hit.time-last.time<r.cooldown){continue;}const {groupStart,...event}=hit;events.push(event);}
  return {events,candidates:hits.length,suppressed:hits.length-events.length};
 }
 function build(points,attacks,auto=false){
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
  const autoPlan=auto?automatic(attacks):{events:[],candidates:0,suppressed:0};
  const manual=events.slice();let suppressedByManual=0;
  // Manual impulses take priority; never mutate saved point objects.
  let j=0;for(const hit of autoPlan.events){while(j<manual.length&&manual[j].time<hit.time-autoRules.onsetWindow)j++;if(j<manual.length&&Math.abs(manual[j].time-hit.time)<=autoRules.onsetWindow){suppressedByManual++;continue;}events.push(hit);}
  events.sort((a,b)=>a.time-b.time);
  return {events,skipped,merged,autoCandidates:autoPlan.candidates,autoSuppressed:autoPlan.suppressed,suppressedByManual};
 }
 function sample(plan,t,w,h){
  if(!plan?.events?.length||!finite(t)||!(w>0&&h>0))return identity;
  const a=plan.events;let l=0,r=a.length;while(l<r){const m=(l+r)>>>1;if(a[m].time<=t)l=m+1;else r=m;}
  let x=0,y=0,bound=0;
  for(let i=l-1;i>=0;i--){const age=t-a[i].time;if(age>=duration)break;if(age<=0)continue;
   const e=a[i].strength*smooth(age/attack)*Math.exp(-damping*age)*(1-smooth((age-duration+fade)/fade));
   // Sharp downward jolt, lower-frequency vertical recoil, smaller lateral wobble.
   x+=e*Math.sin(2*Math.PI*9*age+.35);y+=e*Math.sin(2*Math.PI*frequency*age);bound+=e;
  }
  if(bound<=1e-10)return identity;
  const unit=Math.min(w,h)/1080;
  // Saturate overlapping impacts smoothly. The envelope bounds the translation,
  // so the overscan changes with decay rather than oscillating at shake frequency.
  x=12*unit*Math.tanh(x);y=38*unit*Math.tanh(y);
  const envelope=Math.tanh(bound),overscan=1+2*Math.max(12*unit*envelope/w,38*unit*envelope/h);
  return {x,y,scale:overscan,active:true};
 }
 function planFor(stage){
  const f=stage?.follower;
  if(!f||f.scrollMode!=='horizontal'||!['smooth-flow','continuous-points'].includes(f.cameraMode))return null;
  const auto=stage.settings?.autoImpact===true,manual=f.cameraMode==='continuous-points',points=manual?f.cameraPoints:null;
  if(!auto&&!manual)return null;
  let c=cache.get(f);if(c&&c.points===f.cameraPoints&&c.attacks===f.noteTriggers&&c.auto===auto&&c.manual===manual)return c.plan;
  const plan=build(points,f.noteTriggers,auto);cache.set(f,{points:f.cameraPoints,attacks:f.noteTriggers,auto,manual,plan});return plan;
 }
 function pose(stage,t=stage?.time){return sample(planFor(stage),t,stage?.settings?.width,stage?.settings?.height);}
 function offset(p,w,h){return {x:p.x+(1-p.scale)*w/2,y:p.y+(1-p.scale)*h/2};}
 function clear(viewport){const old=viewport&&preview.get(viewport);if(!old)return;for(const key of Object.keys(old))viewport.style[key]=old[key];preview.delete(viewport);}
 function applyPreview(stage,t=stage?.time){
  const v=stage?.viewport;if(!v?.style)return identity;clear(v);
  // Editing overlays stay in unshaken geometry; the output path is independent.
  if(stage._impactPreviewDisabled||root.ScoreCameraPointEditor?.active?.()||root.document?.getElementById('scoreEditOverlay')?.hidden===false||root.document?.getElementById('scoreEditorOverlay')?.hidden===false)return identity;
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
  if(!plan)return {version,status:'inactive',reason:'horizontal Smooth Flow or Continuous View required; auto must be enabled for Smooth Flow'};
  return {version,status:'ok',events:plan.events.length,merged:plan.merged,skipped:plan.skipped,autoEnabled:stage.settings.autoImpact,manualEvents:plan.events.filter(e=>e.source==='manual').length,autoEvents:plan.events.filter(e=>e.source==='auto').length,autoCandidates:plan.autoCandidates,autoSuppressed:plan.autoSuppressed,suppressedByManual:plan.suppressedByManual,autoRules,width:w,height:h,frequency,damping,duration,pose:pose(stage),impacts:plan.events.map(e=>({...e})),notes:['Manual nonzero shake points and optional bass-octave impacts on mapped attacks. Zoom timing and duration do not shift impact onset.','Full-frame translation plus envelope-based edge coverage; no roll in this version.']};
 }
 const api={version,duration,identity,autoRules,automatic,build,sample,pose,offset,clear,applyPreview,applyGpu,report};root.ScoreImpactShakeV20531=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window==='undefined'?globalThis:window);
