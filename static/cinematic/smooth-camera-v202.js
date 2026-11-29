/* ScoreMotion V2.0.2: deterministic, bounded horizontal camera. No DOM mutation. */
(function(root){'use strict';
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),mix=(a,b,p)=>a+(b-a)*p;
 const finite=Number.isFinite, caches=new WeakMap(), HZ=60, MAX=300000;
 function at(p,t){let l=0,h=p.length;while(l<h){const m=(l+h)>>>1;if(p[m].audio<=t)l=m+1;else h=m;}return Math.max(0,l-1);}
 function linear(p,t){const i=at(p,t),a=p[i],b=p[Math.min(i+1,p.length-1)];return b.audio>a.audio?mix(a.x,b.x,clamp((t-a.audio)/(b.audio-a.audio),0,1)):a.x;}
 function bounds(x,w,max){return [clamp(x-w*.90,0,max),clamp(x-w*.10,0,max)];}
 function avg(a,r){const n=a.length,out=new Float64Array(n),prefix=new Float64Array(n+1);for(let i=0;i<n;i++)prefix[i+1]=prefix[i]+a[i];for(let i=0;i<n;i++){const lo=Math.max(0,i-r),hi=Math.min(n-1,i+r);out[i]=(prefix[hi+1]-prefix[lo])/(hi-lo+1);}return out;}
 function metrics(a,dt){let sum=0,peak=0,backward=0,vel=0;const acc=[];for(let i=1;i<a.length;i++){const v=(a[i]-a[i-1])/dt;if(v<-.001)backward++;if(i>1){const z=Math.abs(v-vel)/dt;sum+=z*z;peak=Math.max(peak,z);acc.push(z);}vel=v;}acc.sort((a,b)=>a-b);return {accelerationRms:Math.sqrt(sum/Math.max(1,a.length-2)),accelerationP95:acc[Math.floor((acc.length-1)*.95)]||0,accelerationPeak:peak,backwardSamples:backward};}
 function attackGroups(notes,origin){
  const sorted=(notes||[]).filter(n=>finite(n.audio)&&finite(n.noteX)).map(n=>({audio:n.audio,x:n.noteX+origin})).sort((a,b)=>a.audio-b.audio),groups=[];
  for(const n of sorted){const g=groups.at(-1);if(g&&n.audio-g.audio<.001){g.min=Math.min(g.min,n.x);g.max=Math.max(g.max,n.x);}else groups.push({audio:n.audio,min:n.x,max:n.x});}return groups;
 }
 function guard(p,t,lo,hi){const g=p.attacks;if(!g?.length)return [lo,hi];let l=0,h=g.length;while(l<h){const m=(l+h)>>>1;if(g[m].audio<t-.06)l=m+1;else h=m;}let low=lo,high=hi;for(let i=l;i<g.length&&g[i].audio<=t+.06;i++){low=Math.max(low,bounds(g[i].max,p.w,p.max)[0]);high=Math.min(high,bounds(g[i].min,p.w,p.max)[1]);}return low<=high?[low,high]:[lo,hi];}
 function build(positions,w,content,anchor=.38,options={}){
  const fail=reason=>({status:'fallback',reason});
  if(!Array.isArray(positions)||positions.length<2||!finite(w)||w<=0||!finite(content)||content<w||!finite(anchor))return fail('invalid-geometry');
  if(positions.some((p,i)=>!finite(p.audio)||!finite(p.x)||(i&&(p.audio<positions[i-1].audio||p.x<positions[i-1].x-6||Math.abs(p.y-positions[i-1].y)>Math.max(24,Math.min(p.height||120,positions[i-1].height||120)*.4)))))return fail('nonsequential-axis');
  const start=positions[0].audio,end=positions.at(-1).audio,duration=end-start,n=Math.ceil(duration*HZ)+1;
  if(!finite(duration)||duration<=0||n>MAX)return fail('duration-limit');
  const dt=duration/(n-1),max=Math.max(0,content-w),base=new Float64Array(n),raw=new Float64Array(n),lower=new Float64Array(n),upper=new Float64Array(n);
  const strength=clamp(finite(options.strength)?options.strength:.7,0,1),ahead=clamp(finite(options.lookAhead)?options.lookAhead:1,0,2),safeAnchor=clamp(anchor,.1,.9);
  for(let i=0;i<n;i++){const t=start+i*dt,x=linear(positions,t);base[i]=clamp(x-w*anchor,0,max);const [lo,hi]=bounds(x,w,max);lower[i]=lo;upper[i]=hi;
   const edge=clamp(Math.min(t-start,end-t)/Math.max(.01,ahead+.5),0,1);
   // Preview a fraction of the upcoming displacement, not the full future cursor.
   raw[i]=clamp(x-w*safeAnchor+strength*.35*edge*(linear(positions,Math.min(end,t+ahead))-x),0,max);
  }
  const r=Math.max(1,Math.round(.48/dt)),smoothed=avg(avg(raw,r),r),path=new Float64Array(n);
  for(let i=0;i<n;i++){const edge=clamp(Math.min(i*dt,(n-1-i)*dt)/.9,0,1);path[i]=clamp(mix(base[i],smoothed[i],strength*edge),lower[i],upper[i]);}
  // Respect the original first/last positions whenever they are inside the safe corridor.
  path[0]=clamp(base[0],lower[0],upper[0]);path[n-1]=clamp(base[n-1],lower[n-1],upper[n-1]);
  // Keep forward motion when feasible. If constraints conflict, preserving visibility wins.
  for(let i=1;i<n-1;i++)path[i]=clamp(Math.max(path[i-1],Math.min(path[i],path[n-1])),lower[i],upper[i]);
  return {status:'ok',start,end,dt,w,max,path,base,positions,attacks:options.attacks||[],options:{strength,lookAhead:ahead},metrics:null};
 }
 function sample(p,t,cursorX){if(p?.status!=='ok'||!finite(t))return null;const f=clamp((t-p.start)/p.dt,0,p.path.length-1),i=Math.floor(f),x=mix(p.path[i],p.path[Math.min(i+1,p.path.length-1)],f-i);const reference=linear(p.positions,t);let [lo,hi]=bounds(reference,p.w,p.max);if(finite(cursorX)){const [l,h]=bounds(cursorX,p.w,p.max);if(Math.max(lo,l)<=Math.min(hi,h)){lo=Math.max(lo,l);hi=Math.min(hi,h);}else{lo=l;hi=h;}}[lo,hi]=guard(p,t,lo,hi);return clamp(x,lo,hi);}
 function invalidate(f){caches.delete(f);}
 function ensure(f,w,content,anchor){let c=caches.get(f);if(!c||c.positions!==f.positions||c.w!==w||c.content!==content||c.anchor!==anchor){let plan;try{let origin=0;if(finite(f._continuityOriginX)){origin=f._continuityOriginX;}else if(f.container&&f.viewport){const a=f.container.getBoundingClientRect(),b=f.viewport.getBoundingClientRect(),scale=b.width/w||1;origin=(a.left-b.left)/scale+f.viewport.scrollLeft;}plan=build(f.positions,w,content,anchor,{attacks:attackGroups(f.noteTriggers,origin)});}catch(e){plan={status:'fallback',reason:'planner-error'};}c={positions:f.positions,w,content,anchor,plan};caches.set(f,c);}return c.plan;}
 function scroll(f,t,w,content,anchor,cursorX){const p=ensure(f,w,content,anchor);return sample(p,t,cursorX);}
 function report(f){f=f||root.__scoreVideoDebug?.getStage?.()?.follower;const c=f&&caches.get(f);if(!c)return {status:'inactive',reason:'Select Smooth Flow and singleline first.'};const p=c.plan;if(p.status!=='ok')return {status:p.status,reason:p.reason};if(!p.metrics||p.metricsCursorMode!==f.effects?.cursorMotion){p.metricsCursorMode=f.effects?.cursorMotion;const actual=new Float64Array(p.path.length);let maxShift=0,edgeLimited=0;for(let i=0;i<actual.length;i++){const t=p.start+i*p.dt;const cursor=root.ScoreFollower?.cursorAt?.(t,p.positions,f.effects?.cursorMotion);actual[i]=sample(p,t,cursor?.x);maxShift=Math.max(maxShift,Math.abs(actual[i]-p.base[i]));const x=cursor?.x??linear(p.positions,t);if(x-actual[i]<p.w*.1-1e-6||x-actual[i]>p.w*.9+1e-6)edgeLimited++;}p.metrics={follow:metrics(p.base,p.dt),smooth:metrics(actual,p.dt),maxShiftViewport:maxShift/p.w,edgeLimitedSamples:edgeLimited,mappedAttackGroups:p.attacks.length};}return {version:'2.0.2',status:'ok',mode:f.cameraMode,layout:f.scrollMode,samples:p.path.length,duration:p.end-p.start,viewportWidth:p.w,options:p.options,metrics:p.metrics,notes:['Acceleration uses scroll-content pixels/sec². Safe zone uses cursor and mapped attack heads near onset when feasible; scroll boundaries and conflicting constraints can limit it. Sustained heads are not guaranteed.','No SVG or audio modifications.']};}
 root.ScoreSmoothCameraV202={build,sample,scroll,invalidate,report};if(typeof module!=='undefined'&&module.exports)module.exports=root.ScoreSmoothCameraV202;
})(typeof window==='undefined'?globalThis:window);
