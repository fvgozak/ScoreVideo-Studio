/* ScoreMotion V1.6.1: conservative preview-only luminous filter culling.
 * The SVG source and export engine remain authoritative. No raster substitution. */
(function(root){
 'use strict';
 const MARK='data-sm-v16-offscreen', MAX_TARGETS=6000, BATCH=32, MAX_SAMPLES=600;
 const finite=Number.isFinite;
 const urlId=value=>/^url\(\s*['"]?#([^\s'"()]+)['"]?\s*\)$/i.exec(String(value||'').trim())?.[1]||null;
 function luminous(filter){
   if(!filter||filter.localName!=='filter')return false;
   const nodes=[...filter.children],blur=nodes.some(n=>n.localName==='feGaussianBlur');
   if(!blur)return false;
   // Explicitly named engraving filters, or the static SourceAlpha -> color ->
   // SourceGraphic merge pipeline described by V1.4. Never match drop-shadow CSS.
   if(/engraving|luminous|(?:static|notation|score)[_-]?(?:glow|light)/i.test(filter.id))return true;
   const alpha=nodes.some(n=>n.localName==='feGaussianBlur'&&n.getAttribute('in')==='SourceAlpha');
   const color=nodes.some(n=>['feFlood','feColorMatrix','feComponentTransfer'].includes(n.localName));
   const last=nodes.at(-1);
   return alpha&&color&&last?.localName==='feMerge'&&[...last.children].at(-1)?.getAttribute('in')==='SourceGraphic';
 }
 function length(value,objectUnits,fallback){
   if(value==null)value=fallback;
   const s=String(value).trim();
   if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?:%|px)?$/i.test(s))return NaN;
   if(s.endsWith('%'))return objectUnits?parseFloat(s)/100:NaN;
   if(objectUnits&&s.endsWith('px'))return NaN;
   return parseFloat(s);
 }
 function region(filter,b){
   const objectUnits=(filter.getAttribute('filterUnits')||'objectBoundingBox')==='objectBoundingBox';
   const vals=['x','y','width','height'].map((k,i)=>length(filter.getAttribute(k),objectUnits,['-10%','-10%','120%','120%'][i]));
   if(!vals.every(finite)||vals[2]<=0||vals[3]<=0)return null;
   let [x,y,w,h]=vals;
   if(objectUnits){if(!(b.width>0&&b.height>0))return null;x=b.x+x*b.width;y=b.y+y*b.height;w*=b.width;h*=b.height;}
   return {x:Math.min(x,b.x),y:Math.min(y,b.y),right:Math.max(x+w,b.x+b.width),bottom:Math.max(y+h,b.y+b.height)};
 }
 function intersects(b,v){return b.right>=v.left&&b.x<=v.right&&b.bottom>=v.top&&b.y<=v.bottom;}
 function view(scroll){
   const x=scroll.scrollLeft,y=scroll.scrollTop,w=scroll.clientWidth,h=scroll.clientHeight;
   // Keep at least one whole screen on every side for smooth forward/reverse scroll.
   const mx=w+160,my=h+160;
   return {left:x-mx,top:y-my,right:x+w+mx,bottom:y+h+my};
 }
 function geometry(el,filter,scroll,space){
   try{
     const b=el.getBBox(),m=el.getScreenCTM(),r=region(filter,b);
     if(!r||!m||!space||![m.a,m.b,m.c,m.d,m.e,m.f].every(finite))return null;
     const points=[[r.x,r.y],[r.right,r.y],[r.x,r.bottom],[r.right,r.bottom]].map(([x,y])=>[
       (m.a*x+m.c*y+m.e-space.left)/space.sx+scroll.scrollLeft,
       (m.b*x+m.d*y+m.f-space.top)/space.sy+scroll.scrollTop]);
     if(!points.flat().every(finite))return null;
     // Additional guard for animated notehead movement and strokes outside bbox.
     const pad=64;
     return {x:Math.min(...points.map(p=>p[0]))-pad,y:Math.min(...points.map(p=>p[1]))-pad,
       right:Math.max(...points.map(p=>p[0]))+pad,bottom:Math.max(...points.map(p=>p[1]))+pad};
   }catch(_){return null;}
 }
 function viewportSpace(scroll){
   const b=scroll.getBoundingClientRect(),sx=b.width/scroll.offsetWidth,sy=b.height/scroll.offsetHeight;
   if(!(sx>0&&sy>0&&finite(sx)&&finite(sy)))return null;
   return {left:b.left+scroll.clientLeft*sx,top:b.top+scroll.clientTop*sy,sx,sy};
 }
 function quantile(samples,p){if(!samples.length)return null;const a=[...samples].sort((a,b)=>a-b);return +a[Math.max(0,Math.ceil(a.length*p)-1)].toFixed(2);}
 function push(list,x){if(!finite(x)||x<0)return;if(list.length>=MAX_SAMPLES)list.shift();list.push(x);}
 let enabled=true;
 try{enabled=new URLSearchParams(root.location.search).get('engraving-v16')!=='off';}catch(_){}
 let state=null, suspended=0, lastFrame=null, lastTime=null, style=null, dirty=false;
 let timing={interval:[],draw:[],optimization:[]},stats={scans:0,matched:0,eligible:0,unsupported:0,culled:0,peakCulled:0,markerWrites:0,errors:0,reason:'idle'};
 function unmark(entry){if(entry.off){entry.el.removeAttribute(MARK);entry.off=false;stats.markerWrites++;}}
 function clear(reason='idle'){
   if(state){state.observer?.disconnect();for(const entry of state.entries)unmark(entry);state=null;}
   dirty=false;stats.culled=0;stats.reason=reason;lastFrame=null;lastTime=null;
 }
 function ensureStyle(){
   if(style?.isConnected)return;
   style=document.createElement('style');style.id='sm-v16-preview-only';
   const guard=':not(.score-glowing):not(.score-note-moving):not(.score-minimal-active)';
   // Animated SVGs with clipped descendants can change visible rasterization
   // when other groups lose their filters (observed in Chromium). Keep their
   // filter graph intact; suppress painting of distant groups with opacity.
   style.textContent=`#osmdContainer [${MARK}="1"]${guard}{filter:none!important;}
#osmdContainer [${MARK}="draw"]${guard}{opacity:0!important;}`;
   document.head.appendChild(style);
 }
 function drawing(stage){return Boolean(stage.settings?.effects?.drawScore||stage.follower?.effects?.drawScore);}
 function discover(stage){
   const container=stage.container,scroll=stage.scoreScroll||stage.follower?.viewport;
   if(!container||!scroll)return null;
   const filters=new Map(),duplicate=new Set(),seen=new Set();
   for(const f of container.querySelectorAll('svg filter[id]')){
     if(seen.has(f.id))duplicate.add(f.id);seen.add(f.id);if(luminous(f)&&!filters.has(f.id))filters.set(f.id,f);
   }
   const pending=[];let matched=0,unsupported=0;
   for(const el of container.querySelectorAll('svg [filter],svg [style*="filter"]')){
     if(el.closest('defs,mask,clipPath,pattern,marker,symbol,filter')||el.matches('.score-glowing,.score-note-moving,.score-minimal-active'))continue;
     const ref=urlId(el.style?.filter||el.getAttribute('filter'));
     if(!ref)continue;
     // Prefer the same SVG root for IDs reused by separate score pages.
     let f=filters.get(ref);
     if(duplicate.has(ref))f=[...el.ownerSVGElement.querySelectorAll('filter[id]')].find(n=>n.id===ref&&luminous(n));
     if(!f)continue;
     matched++;
     if(el.style?.getPropertyPriority('filter')==='important'||!el.getBBox||!el.getScreenCTM){unsupported++;continue;}
     if(pending.length<MAX_TARGETS)pending.push({el,f});else unsupported++;
   }
   stats.scans++;stats.matched=matched;stats.eligible=0;stats.unsupported=unsupported;
   const s={stage,container,scroll,drawing:drawing(stage),follower:stage.follower,svg:container.querySelector('svg'),pending,index:0,entries:[],observer:null};
   if(typeof MutationObserver!=='undefined'){
     s.observer=new MutationObserver(records=>{
       // Do not observe per-note class/style mutations: they happen every frame.
       if(records.some(r=>r.type==='attributes'||r.target.closest?.('filter')||[...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1&&(n.matches?.('svg,filter,[filter]')||n.querySelector?.('svg,filter,[filter]')))))dirty=true;
     });
     s.observer.observe(container,{subtree:true,childList:true,attributes:true,attributeFilter:['filter','id','filterUnits','stdDeviation']});
     for(const f of new Set(pending.map(p=>p.f)))s.observer.observe(f,{subtree:true,childList:true,attributes:true,attributeFilter:['id','filterUnits','primitiveUnits','x','y','width','height','stdDeviation']});
   }
   if(pending.length)ensureStyle();
   return s;
 }
 function eligible(stage){
   return stage?.follower&&stage.container&&stage.settings?.scoreVisible!==false&&stage.meta?.has_score!==false&&
     // Drawing changes clip-path only; getBBox() is the unclipped SVG geometry.
     // Never infer bounds from the visible/clipped pixels.
     !['points','dynamic','continuous-points'].includes(stage.follower.cameraMode||stage.settings?.scene?.cameraMode);
 }
 function optimize(stage){
   if(!enabled){if(state)clear('disabled');else stats.reason='disabled';return;}
   if(suspended||!eligible(stage)){if(state)clear('unsupported mode or loading');else stats.reason='unsupported mode or loading';return;}
   if(dirty||state&&(state.stage!==stage||state.drawing!==drawing(stage)||state.follower!==stage.follower||state.svg!==stage.container.querySelector('svg')))clear('changed score');
   if(!state)state=discover(stage);
   if(!state)return;
   const s=state,space=s.index<s.pending.length?viewportSpace(s.scroll):null;
   if(s.index<s.pending.length&&!space){clear('hidden viewport');return;}
   // Bounded initial work; no all-score getBBox or filter geometry loop per frame.
   const end=Math.min(s.pending.length,s.index+BATCH);
   for(;s.index<end;s.index++){
     const {el,f}=s.pending[s.index];const b=geometry(el,f,s.scroll,space);
     if(b)s.entries.push({el,b,off:false});else stats.unsupported++;
   }
   stats.eligible=s.entries.length;
   const v=view(s.scroll);let culled=0;
   for(const e of s.entries){
     const off=!intersects(e.b,v);
     if(off!==e.off){if(off){e.el.setAttribute(MARK,s.drawing?'draw':'1');e.off=true;stats.markerWrites++;}else unmark(e);}
     if(e.off)culled++;
   }
   stats.culled=culled;stats.peakCulled=Math.max(stats.peakCulled,culled);stats.reason=s.index<s.pending.length?'warming up':s.entries.length?'active':'no compatible luminous filters';
 }
 function fail(error){stats.errors++;clear('fallback: '+String(error?.message||error));enabled=false;}
 function frame(stage,time,active,draw){
   const begin=performance.now();
   if(!active||document.hidden||suspended){if(state)clear('paused/export/loading');else stats.reason='paused/export/loading';lastFrame=null;lastTime=null;return draw();}
   // Large discontinuities restore the original filter before seeking.
   if(lastTime!=null&&Math.abs(time-lastTime)>.5){if(state)clear('seek');lastFrame=null;}
   if(lastFrame!=null)push(timing.interval,begin-lastFrame);
   lastFrame=begin;lastTime=time;
   const result=draw();const drawn=performance.now();push(timing.draw,drawn-begin);
   try{optimize(stage);}catch(error){fail(error);}
   push(timing.optimization,performance.now()-drawn);return result;
 }
 function beginMutation(){clear('settings/loading');suspended++;let done=false;return ()=>{if(done)return;done=true;suspended=Math.max(0,suspended-1);clear('settings/loading complete');};}
 function resetMetrics(){timing={interval:[],draw:[],optimization:[]};lastFrame=null;lastTime=null;stats.markerWrites=0;stats.peakCulled=stats.culled;}
 function report(){const avg=timing.interval.length?timing.interval.reduce((a,b)=>a+b,0)/timing.interval.length:0;return {...stats,version:"1.6.1",strategy:state?.drawing?"offscreen-opacity":state?"offscreen-filter":"idle",enabled,suspended,frames:timing.draw.length,intervalSamples:timing.interval.length,previewUpdatesPerSecond:avg?+(1000/avg).toFixed(2):null,frameIntervalP50Ms:quantile(timing.interval,.5),frameIntervalP95Ms:quantile(timing.interval,.95),over25ms:timing.interval.filter(x=>x>25).length,stageSeekP95Ms:quantile(timing.draw,.95),optimizationP95Ms:quantile(timing.optimization,.95)};}
 if(typeof document!=='undefined')document.addEventListener('visibilitychange',()=>{if(document.hidden)clear('hidden');});
 root.ScoreEngravingPerfV16={frame,reset:clear,beginMutation,resetMetrics,report,setEnabled(value){enabled=Boolean(value);clear(enabled?'enabled':'disabled');stats.matched=stats.eligible=stats.unsupported=0;resetMetrics();return enabled;},_test:{urlId,luminous,region,intersects,geometry,view}};
})(typeof window==='undefined'?globalThis:window);
