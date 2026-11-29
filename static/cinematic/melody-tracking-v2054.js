/* V2.0.5.4: read-only melodic framing; scroll/time and impact untouched. */
(function(root){'use strict';
 const version='2.0.5.4',finite=Number.isFinite,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 const defaults={target:'all',algorithm:'v2c',voice:'',strength:35};
 const EMPTY_OVERRIDES={}; const algorithms=['v1','v2a','v2b','v2c','v2d'],cache=new WeakMap();
 function normalize(v={}){v=v||{};return {target:['all','auto','voice','relay'].includes(v.target)?v.target:'all',algorithm:algorithms.includes(v.algorithm)?v.algorithm:defaults.algorithm,voice:typeof v.voice==='string'?v.voice.slice(0,240):'',strength:finite(Number(v.strength))?clamp(Number(v.strength),0,100):35};}
 function voiceKey(n){return `${n.groupKey||`${n.hand||'staff'}:${n.staffId??'unknown'}`} / ${n.voiceId??'?'}`;}
 function eligible(n){return n&&finite(n.audio)&&finite(n.pitch)&&finite(n.localY);}
 function catalog(notes){return [...new Set((notes||[]).filter(eligible).map(voiceKey))].sort();}
 function candidates(notes,settings,overrides={}){
  const s=normalize(settings),valid=notes.filter(eligible);if(!valid.length||valid.length>20000)return {valid,chosen:[],reason:'no-notes-or-limit'};
  if(s.target==='voice')return {valid,chosen:valid.filter(n=>voiceKey(n)===s.voice).map(n=>({n,weight:1})),reason:catalog(valid).includes(s.voice)?null:'voice-not-found'};
  if(!['auto','relay'].includes(s.target))return {valid,chosen:[],reason:'inactive'};
  if(!root.ScoreMelodyHighlight?.analyze)return {valid,chosen:[],reason:'engine-unavailable'};
  const clones=valid.map((n,i)=>({scoreKey:`m${i}`,audio:n.audio,endAudio:n.endAudio,midi:n.midi,midiEnd:n.midiEnd,pitch:n.pitch,beat:n.beat,velocity:n.velocity,groupKey:n.groupKey,staffId:n.staffId,hand:n.hand,voiceId:n.voiceId}));
  const manual={};valid.forEach((n,i)=>{const v=overrides[n.scoreKey];if(v==='melody'||v==='ornament')manual[`m${i}`]=v;});
  const result=root.ScoreMelodyHighlight.analyze(clones,{enabled:true,algorithm:s.algorithm,sensitivity:65,overrides:manual});
  const auto=valid.flatMap((n,i)=>{const rec=result.byKey[`m${i}`];return rec?.role==='melody'?[{n,weight:rec.manual?1:clamp(rec.confidence,.65,1)}]:[];});
  if(s.target==='relay'&&root.ScoreMelodyRelayV2055){const {chosen,relay}=root.ScoreMelodyRelayV2055.select(valid,auto,overrides);return {valid,chosen,reason:null,relay:root.ScoreMelodyRelayV2055.summary(relay)};}
  return {valid,chosen:auto,reason:null};
 }
 function blur(a,r){const b=new Float64Array(a.length);let sum=0;for(let i=0;i<Math.min(a.length,r+1);i++)sum+=a[i];for(let i=0;i<a.length;i++){b[i]=sum/(2*r+1);if(i-r>=0)sum-=a[i-r];if(i+r+1<a.length)sum+=a[i+r+1];}return b;}
 function build(notes,settings,h,overrides={}){
  const s=normalize(settings);if(s.target==='all'||!s.strength||!(h>0))return {status:'inactive'};
  const startClock=root.performance?.now?.()??Date.now(),{valid,chosen,reason,relay}=candidates(notes,s,overrides);
  if(reason||!chosen.length)return {status:'fallback',reason:reason||'no-melody-candidates',notes:valid.length,selected:0,relay};
  const start=Math.min(...valid.map(n=>n.audio))-2,end=Math.max(...valid.map(n=>Math.max(n.audio,finite(n.endAudio)?Math.min(n.endAudio,n.audio+8):n.audio)))+2,dt=.05,count=Math.ceil((end-start)/dt)+1;
  if(!finite(count)||count<2||count>180000)return {status:'fallback',reason:'duration-limit'};
  const w=new Float64Array(count+1),y=new Float64Array(count+1);
  for(const {n,weight} of chosen){const a=clamp(Math.floor((n.audio-.35-start)/dt),0,count-1),b=clamp(Math.ceil((Math.max(n.audio+.1,finite(n.endAudio)?Math.min(n.endAudio,n.audio+8):n.audio+.1)+.35-start)/dt),a+1,count);const target=clamp(.5-n.localY/h,-.12,.12);w[a]+=weight;w[b]-=weight;y[a]+=weight*target;y[b]-=weight*target;}
  for(let i=1;i<count;i++){w[i]+=w[i-1];y[i]+=y[i-1];}
  const ww=blur(blur(w.subarray(0,count),12),12),yy=blur(blur(y.subarray(0,count),12),12),path=new Float32Array(count);let peak=0,active=0;
  for(let i=0;i<count;i++){path[i]=s.strength/100*yy[i]/(Math.max(0,ww[i])+.3);if(Math.abs(path[i])>1e-5)active++;peak=Math.max(peak,Math.abs(path[i]));}
  return {status:'ok',start,dt,path,notes:valid.length,selected:chosen.length,active,peak,relay,voices:catalog(valid),elapsedMs:(root.performance?.now?.()??Date.now())-startClock};
 }
 function at(p,t){if(!p?.path||!finite(t))return 0;const u=(t-p.start)/p.dt;if(u<=0||u>=p.path.length-1)return 0;const i=Math.floor(u);return p.path[i]+(p.path[i+1]-p.path[i])*(u-i);}
 function invalidate(f){cache.delete(f);}
 function ensure(f,h){const s=normalize(f.effects?.cameraMelodyTracking),overrides=f.effects?.melodyHighlight?.overrides||EMPTY_OVERRIDES,key=JSON.stringify(s);let c=cache.get(f);
  if(c&&c.notes===f.noteTriggers&&c.key===key&&c.overrides===overrides&&c.h===h)return c;
  let plan;try{plan=build(f.noteTriggers||[],s,h,overrides);}catch(e){plan={status:'fallback',reason:'analysis-error',message:String(e.message||e)};}
  c={notes:f.noteTriggers,key,overrides,h,plan,maxApplied:0,lastShift:0};cache.set(f,c);return c;
 }
 function limit(raw,h,bounds,scale=1,pivot=0,cropTop=0){if(!bounds||!finite(bounds.top)||!finite(bounds.bottom)||bounds.bottom<=bounds.top)return 0;
  const top=pivot+(bounds.top-pivot)*scale,bottom=pivot+(bounds.bottom-pivot)*scale,margin=Math.min(4,h*.01);
  // Never worsen existing clipping. If both edges already clip, do not move.
  return clamp(raw,Math.min(0,cropTop+margin-top),Math.max(0,h-margin-bottom));
 }
 function shift(f,t,scale=1,pivot=0){const s=normalize(f.effects?.cameraMelodyTracking);if(s.target==='all'||!s.strength||f.scrollMode!=='horizontal'||!['smooth-flow','continuous-points'].includes(f.cameraMode))return 0;
  const h=f.viewport.clientHeight;if(!(h>0))return 0;const c=ensure(f,h);
  // Existing shot zoom and manual framing take precedence. Fade rather than cut.
  const fade=1-clamp((scale-1)/.05,0,1),raw=at(c.plan,t)*h*fade;
  const d=limit(raw,h,f._melodyTrackingBounds,scale,pivot,h*clamp(Number(f.effects?.cameraMelodyCropTop)||0,0,50)/100);c.lastShift=d;c.maxApplied=Math.max(c.maxApplied,Math.abs(d));return d;
 }
 function report(f=root.__scoreVideoDebug?.getStage?.()?.follower){if(!f)return {version,status:'no-score'};const s=normalize(f.effects?.cameraMelodyTracking);if(s.target==='all'||!s.strength)return {version,status:'inactive',settings:s};if(f.scrollMode!=='horizontal'||!['smooth-flow','continuous-points'].includes(f.cameraMode))return {version,status:'fallback',reason:'smooth-singleline-only',settings:s};const c=ensure(f,f.viewport.clientHeight),{path,...p}=c.plan;return {version,...p,settings:s,samples:path?.length||0,viewportHeight:c.h,maxRequestedPx:(p.peak||0)*c.h,maxAppliedPx:c.maxApplied,lastShiftPx:c.lastShift,bounds:f._melodyTrackingBounds||null,notesInfo:'Heuristic salience; mapped attacks only. Vertical framing; no scroll, zoom or score geometry changes. Existing zoom suppresses framing.'};}
 function syncUI(f){const d=root.document;if(!d)return;const get=id=>d.getElementById(id),target=get('cameraMelodyTargetV2054');if(!target)return;get('cameraMelodyAlgorithmWrapV2054').hidden=!['auto','relay'].includes(target.value);get('cameraMelodyVoiceWrapV2054').hidden=target.value!=='voice';get('cameraMelodyStrengthWrapV2054').hidden=target.value==='all';get('cameraMelodyStrengthValV2054').textContent=get('cameraMelodyStrengthV2054').value+'%';if(f){const list=get('cameraMelodyVoiceListV2054');list.replaceChildren(...catalog(f.noteTriggers).map(v=>{const o=d.createElement('option');o.value=v;return o;}));}}
 const api={version,defaults,normalize,voiceKey,catalog,candidates,build,at,limit,shift,invalidate,report,syncUI};root.ScoreMelodyTrackingV2054=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window==='undefined'?globalThis:window);
