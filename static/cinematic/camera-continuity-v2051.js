/* ScoreMotion 2.0.5.1 — opt-in moving-base camera, deterministic shot envelopes. */
(function(root){'use strict';
 const clamp=(x,a,b)=>Math.min(b,Math.max(a,x)),finite=Number.isFinite,num=(x,d)=>finite(Number(x))?Number(x):d;
 const caches=new WeakMap(),version='2.0.5.1';
 function ease(x){x=clamp(x,0,1);return x*x*x*(10+x*(-15+6*x));}
 function envelope(e,t){if(t<=e.start||t>=e.end)return 0;return t<e.peak?ease((t-e.start)/(e.peak-e.start)):1-ease((t-e.peak)/(e.end-e.peak));}
 function lower(a,t,key){let l=0,h=a.length;while(l<h){const m=(l+h)>>>1;if(a[m][key]<t)l=m+1;else h=m;}return l;}
 function build(points,w,anchor,origin,base,attacks=[]){
  const notes=attacks.filter(n=>finite(n.audio)&&finite(n.noteX)).sort((a,b)=>a.audio-b.audio),events=[];
  for(const p of points.slice(0,500)){
   if(!finite(p.time)||!finite(p.x))continue;
   const start=p.time+clamp(num(p.timing,-.6),-2,1.5),peak=start+.85,end=peak+.45+clamp(num(p.duration,1.6),.4,5)+1.18;
   const x=base(peak);if(!finite(x))return null;
   const requested=clamp(num(p.zoom,1.3),1.05,1.6),auto=p.auto===true;
   let shift=auto?0:clamp(p.x+origin-(x+w*anchor),-w*.025,w*.025),zoom=requested;
   // Constant per-shot safety cap, not a per-frame clamp on zoom (which would create new jerks).
   // Reserve worst-case combined manual shift + shake + head-centre margin.
   const margin=Math.min(w*.08,w*.025+7),left=margin,right=w-margin;
   for(let j=lower(notes,start-.06,'audio');j<notes.length&&notes[j].audio<=end+.06;j++){
    const n=notes[j],b=base(n.audio);if(!finite(b))return null;
    const d=n.noteX+origin-b-w*anchor;
    if(d<0)zoom=Math.min(zoom,(w*anchor-left)/-d);
    if(d>0)zoom=Math.min(zoom,(right-w*anchor)/d);
    // If the base already puts an attack close to a boundary, don't add manual drift.
    if(n.noteX+origin-b<left||n.noteX+origin-b>right)shift=0;
   }
   events.push({start,peak,end,requested,zoom:clamp(zoom,1,requested),shift,shake:clamp(num(p.shake,0),0,1),auto});
  }
  events.sort((a,b)=>a.start-b.start||a.peak-b.peak);let end=-Infinity;for(const e of events){end=Math.max(end,e.end);e.prefixEnd=end;}
  return {events,w,anchor};
 }
 function sample(plan,t){
  let lo=0,hi=plan.events.length;while(lo<hi){const m=(lo+hi)>>>1;if(plan.events[m].start<=t)lo=m+1;else hi=m;}
  let manualMask=1,autoMask=1,manualZoom=0,autoZoom=0,manualShift=0,manualWeight=0,autoWeight=0,shakeX=0,shakeY=0,autoShakeX=0,autoShakeY=0;
  for(let i=lo-1;i>=0;i--){const e=plan.events[i];if(e.prefixEnd<t)break;const v=envelope(e,t);if(!v)continue;
   const z=v*(e.zoom-1),phase=(t-e.start)*Math.PI*2*1.25,legacyShake=root.ScoreImpactShakeV20531?0:e.shake,sx=Math.sin(phase)*1.8*legacyShake*v,sy=Math.sin(phase*1.08+.45)*1.25*legacyShake*v;
   if(e.auto){autoZoom+=z;autoMask*=1-v;autoWeight+=v;autoShakeX+=sx;autoShakeY+=sy;}else{manualMask*=1-v;manualZoom+=z;manualShift+=e.shift*v;manualWeight+=v;shakeX+=sx;shakeY+=sy;}
  }
  // Manual shots smoothly suppress auto shots, rather than cutting at boundaries.
  const scale=1+(manualZoom+manualMask*autoZoom)/Math.max(1e-9,manualWeight+manualMask*autoWeight+manualMask*autoMask);
  // Smooth saturation bounds combined manual bias and shake even for overlapping points.
  const limit=plan.w*.025;
  return {scale,shift:limit*Math.tanh(manualShift/Math.max(limit,1e-6)),x:1.8*Math.tanh((shakeX+manualMask*autoShakeX)/1.8),y:1.25*Math.tanh((shakeY+manualMask*autoShakeY)/1.25)};
 }
 function invalidate(f){caches.delete(f);}
 function ensure(f,w,content,anchor){
  let c=caches.get(f);if(c&&c.axis===f.positions&&c.points===f.cameraPoints&&c.w===w&&c.content===content&&c.anchor===anchor&&c.motion===f.effects.cursorMotion)return c;
  const base=t=>root.ScoreSmoothCameraV202?.scroll(f,t,w,content,anchor,root.ScoreFollower?.cursorAt(t,f.positions,f.effects.cursorMotion)?.x);
  const origin=finite(f._continuityOriginX)?f._continuityOriginX:0;
  const reason=f.scrollMode!=='horizontal'?'horizontal-only':!finite(base(f.positions?.[0]?.audio))?'base-unavailable':null;
  const plan=reason?null:build(f.cameraPoints||[],w,anchor,origin,base,f.noteTriggers||[]);
  c={axis:f.positions,points:f.cameraPoints,w,content,anchor,motion:f.effects.cursorMotion,base,plan,reason:reason||(!plan?'planner-error':null)};caches.set(f,c);return c;
 }
 function pose(f,t,w,content,anchor){
  const c=ensure(f,w,content,anchor);if(!c.plan)return null;
  const base=c.base(t);if(!finite(base))return null;
  const s=sample(c.plan,t),scroll=clamp(base+s.shift,0,Math.max(0,content-w));
  return {...s,base,scroll,pivotX:scroll+w*anchor};
 }
 function report(f=root.__scoreVideoDebug?.getStage?.()?.follower){
  if(!f||f.cameraMode!=='continuous-points')return {version,status:'inactive'};
  const c=caches.get(f);if(!c?.plan)return {version,status:'fallback',reason:c?.reason||'horizontal-only-or-not-ready'};
  const events=c.plan.events,start=f.positions[0].audio,end=f.positions.at(-1).audio,n=Math.min(300000,Math.max(2,Math.ceil((end-start)*60)+1)),dt=(end-start)/(n-1);
  let baseRms=0,rms=0,peak=0,basePrev=0,prev=0,bv=0,v=0,maxZoom=1,backward=0,maxShift=0;
  for(let i=0;i<n;i++){const t=start+i*dt,p=pose(f,t,c.w,c.content,c.anchor);if(!p)return {version,status:'fallback',reason:'sample-failed'};maxZoom=Math.max(maxZoom,p.scale);maxShift=Math.max(maxShift,Math.abs(p.scroll-p.base));if(i){const nb=(p.base-basePrev)/dt,nv=(p.scroll-prev)/dt;if(nv<-.001)backward++;if(i>1){baseRms+=((nb-bv)/dt)**2;const a=(nv-v)/dt;rms+=a*a;peak=Math.max(peak,Math.abs(a));}bv=nb;v=nv;}basePrev=p.base;prev=p.scroll;}
  return {version,status:'ok',mode:f.cameraMode,layout:f.scrollMode,samples:n,points:events.length,autoPoints:events.filter(e=>e.auto).length,zoomLimitedPoints:events.filter(e=>e.zoom<e.requested-1e-7).length,maxZoom,maxShiftViewport:maxShift/c.w,baseAccelerationRms:Math.sqrt(baseRms/Math.max(1,n-2)),scrollAccelerationRms:Math.sqrt(rms/Math.max(1,n-2)),scrollAccelerationPeak:peak,backwardSamples:backward,notes:['Computed scroll path, not painted frames. Zoom and shake have smooth envelopes; base path and clipping are not globally C2. Attack safety caps are conservative, not a guarantee for all sustained notes or overlapping shots.']};
 }
 const api={version,ease,envelope,build,sample,pose,invalidate,report};root.ScoreCameraContinuityV2051=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window==='undefined'?globalThis:window);
