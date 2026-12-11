/* GPU scene compositor selected from the integrated patch; existing stage remains authoritative. */
(function(root){
 'use strict';
 const MODULE='/static/vendor/pixi-8.23.0.min.mjs';
 const esc=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
 async function svgImage(xml){
   const blob=new Blob([xml],{type:'image/svg+xml;charset=utf-8'}),url=URL.createObjectURL(blob);
   try{const image=new Image();image.src=url;await image.decode();return image;}
   finally{URL.revokeObjectURL(url);}
 }
 // Cache tiles are aligned in score-image pixels, not viewport pixels. A
 // scrolling camera therefore reuses identical decoded SVG snapshots.
 const TILE_PX=1024;
 const MAX_TILE_BYTES=128*1024*1024;
 const MAX_EFFECT_BYTES=24*1024*1024;
 const MAX_EFFECT_ENTRIES=768;
 const roundGeometry=n=>Math.round(n*64)/64;
 const quantizeBlur=n=>Math.max(0,Math.min(128,Math.round((Number(n)||0)*2)/2));
 // Reusable white glyph/halo masks. Blur is expressed in normalized glyph
 // pixels, independent of the camera, live color or individual note ID.
 const HEAD_WIDTH=48,HEAD_MAX_BLUR=128,HEAD_TINT_LIMIT=16;
 const headRound=n=>Math.round(n*64)/64;
 const HEAD_BLURS=[0,2,4,6,8,10,12,14,16,20,24,28,32,40,48,56,64,80,96,112,HEAD_MAX_BLUR];
 const headBlur=n=>{n=Math.max(0,Number(n)||0);let best=0;for(const v of HEAD_BLURS){if(Math.abs(v-n)<Math.abs(best-n))best=v;}return best;};
 const headBox=(rect,tile)=>{const x=rect.width/tile.width,y=rect.height/tile.height;
   return {x:rect.x-tile.pad*x,y:rect.y-tile.pad*y,width:(tile.width+2*tile.pad)*x,height:(tile.height+2*tile.pad)*y};};
 // VexFlow paths often encode the staff position in absolute coordinates.
 // Remove that translation so identical glyphs on different notes can share
 // the same mask. Never approximate the path's relative shape or arc flags.
 function normalizePath(d){
   const tokens=String(d||'').match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g)||[];
   if(tokens[0]!=='M'&&tokens[0]!=='m')return null;
   const ox=Number(tokens[1]),oy=Number(tokens[2]);if(!Number.isFinite(ox)||!Number.isFinite(oy))return null;
   // Arc flags can legally be adjacent without whitespace. Leave arc paths
   // untouched rather than risking parsing an ambiguous compact encoding.
   if(/[aA]/.test(d))return null;
   const sizes={M:2,L:2,H:1,V:1,C:6,S:4,Q:4,T:2,Z:0};
   let i=0,cmd='',first=true;const out=[];
   while(i<tokens.length){
     if(/^[a-zA-Z]$/.test(tokens[i])){cmd=tokens[i++];out.push(cmd);if(cmd.toUpperCase()==='Z'){cmd='';continue;}}
     const upper=cmd.toUpperCase(),n=sizes[upper];if(!n||i+n>tokens.length)return null;
     const a=tokens.slice(i,i+n).map(Number);if(a.some(v=>!Number.isFinite(v)))return null;i+=n;
     if(cmd===upper||first){for(let j=0;j<n;j++)a[j]-=upper==='H'?ox:upper==='V'?oy:j%2?oy:ox;}
     out.push(...a.map(v=>Math.round(v*1e6)/1e6));first=false;
     if(upper==='M')cmd=cmd==='M'?'L':'l';
   }
   return {d:out.join(' '),x:ox,y:oy};
 }
 const paddedBox=(rect,pad)=>({x:rect.x-pad,y:rect.y-pad,width:rect.width+2*pad,height:rect.height+2*pad});
 // A dynamic piano canvas spans the whole stage; CSS transforms must not
 // redefine its destination box for the deterministic MP4 compositor.
 const pianoLayerBox=(canvas,viewport,width,height,measured)=>
   canvas.classList.contains('piano-dynamic-canvas')&&canvas.parentElement===viewport
     ?{x:0,y:0,width,height}:measured;
 const tileRange=(full,visible,sx,sy,tileSize=TILE_PX)=>{
   if(!(full.width>0&&full.height>0&&sx>0&&sy>0))return [];
   const pxWidth=full.width*sx,pxHeight=full.height*sy;
   const a=Math.max(0,(visible.left-full.left)*sx),b=Math.max(0,(visible.top-full.top)*sy);
   const right=Math.min(pxWidth,(visible.right-full.left)*sx);
   const bottom=Math.min(pxHeight,(visible.bottom-full.top)*sy);
   if(!(right>a&&bottom>b))return [];
   const tiles=[];
   const xStart=Math.floor(a/tileSize),xEnd=Math.ceil(right/tileSize);
   const yStart=Math.floor(b/tileSize),yEnd=Math.ceil(bottom/tileSize);
   for(let iy=yStart;iy<yEnd;iy++)for(let ix=xStart;ix<xEnd;ix++){
     const x0=ix*tileSize,y0=iy*tileSize;
     const x1=Math.min(pxWidth,x0+tileSize),y1=Math.min(pxHeight,y0+tileSize);
     const width=x1-x0,height=y1-y0;
     if(width<=0||height<=0)continue;
     tiles.push({ix,iy,x0,y0,width,height,
       visible:{left:full.left+x0/sx,top:full.top+y0/sy,
         right:full.left+x1/sx,bottom:full.top+y1/sy,
         width:width/sx,height:height/sy}});
   }
   return tiles;
 };
 // Camera zoom changes only destination geometry. Rasterize in a fixed
 // score-local grid at the maximum supported 1.6x zoom, independent of pose.
 // Integer canonical dimensions/indices keep keys stable even on very long SVGs.
 const CAMERA_RASTER_SCALE=1.6;
 function cameraTiles(svg,full,visible,sx,sy,maxTexture){
   const bw=svg.clientWidth,bh=svg.clientHeight;
   if(![bw,bh,full.width,full.height,sx,sy,maxTexture].every(v=>Number.isFinite(v)&&v>0))return null;
   const cw=Math.ceil(bw*sx*CAMERA_RASTER_SCALE),ch=Math.ceil(bh*sy*CAMERA_RASTER_SCALE);
   const size=Math.min(TILE_PX,Math.floor(maxTexture));
   if(!Number.isSafeInteger(cw)||!Number.isSafeInteger(ch)||size<1)return null;
   const grid={left:0,top:0,width:cw,height:ch};
   const v={left:(visible.left-full.left)*cw/full.width,right:(visible.right-full.left)*cw/full.width,
     top:(visible.top-full.top)*ch/full.height,bottom:(visible.bottom-full.top)*ch/full.height};
   return tileRange(grid,v,1,1,size).map(t=>{
     const x=t.x0/cw,y=t.y0/ch,ww=t.width/cw,hh=t.height/ch;
     return {key:`camera-grid-v1:${cw}:${ch}:${size}:${bw}:${bh}:${t.ix}:${t.iy}`,
       crop:{full:{left:0,top:0,width:bw,height:bh},visible:{left:x*bw,top:y*bh,width:ww*bw,height:hh*bh},width:t.width,height:t.height},
       rect:{left:full.left+x*full.width,top:full.top+y*full.height,width:ww*full.width,height:hh*full.height}};
   });
 }
 // Keep the legacy crop math exactly: only the XML payload is optimized.
 function cropGeometry(svg,crop){
       const view=svg.viewBox?.baseVal;
       const x=view?.width?view.x:0,y=view?.height?view.y:0;
       const width=view?.width||Number(svg.getAttribute('width'))||crop.full.width;
       const height=view?.height||Number(svg.getAttribute('height'))||crop.full.height;
       const left=x+(crop.visible.left-crop.full.left)/crop.full.width*width;
       const top=y+(crop.visible.top-crop.full.top)/crop.full.height*height;
       const sliceWidth=crop.visible.width/crop.full.width*width;
       const sliceHeight=crop.visible.height/crop.full.height*height;
       return {left,top,width:sliceWidth,height:sliceHeight};
 }
 function applySvgCrop(copy,crop,box){
   copy.setAttribute('viewBox',`${box.left} ${box.top} ${box.width} ${box.height}`);
   copy.setAttribute('width',String(crop.width));copy.setAttribute('height',String(crop.height));
   copy.setAttribute('preserveAspectRatio','none');
 }
 function sanitizedSvg(svg,stage,css,rasterVariant){
     const copy=svg.cloneNode(true);copy.setAttribute('xmlns','http://www.w3.org/2000/svg');
     copy.setAttribute('data-notation-style',stage.settings.scene.notationStyle);
     if(rasterVariant!=='live'){
       // Fully partition engravings: staff-only base and notation-only overlay.
       // Tagging just some glyphs used to leak beams/slurs/next-page symbols
       // into the base; leaving the staff in the overlay doubled its opacity.
       // Skip <defs> primitives so <use> references remain resolvable.
       for(const el of copy.querySelectorAll('path,line,polyline,polygon,rect,circle,ellipse,text,use')){
         if(el.closest('defs,clipPath,mask,marker,pattern,symbol,filter'))continue;
         el.style.removeProperty('clip-path');
         el.style.removeProperty('-webkit-clip-path');
         const isStaff=el.hasAttribute('data-score-staff-line');
         if((rasterVariant==='staff')!==isStaff)el.style.setProperty('visibility','hidden');
       }
     }
     // Drop transient glow/motion styles in *both* score modes. They change
     // every playback frame and are reconstructed by the dynamic head layer.
     // Preserve the draw-reveal clipPath styles on glyphs: those remain tied
     // to follower.drawRevision, not to arbitrary playback frames.
     copy.querySelectorAll('.score-glowing,.score-note-moving,.score-minimal-active').forEach(node=>{
       node.classList.remove('score-glowing','score-note-moving','score-minimal-active');
       node.style.removeProperty('translate');node.style.removeProperty('scale');
       node.style.removeProperty('--score-minimal-color');
     });
     if(stage.settings.effects.minimalMode)copy.style.setProperty('--minimal-note-base',
       (stage.settings.effects.inverted?stage.settings.effects.paper:stage.settings.effects.ink));
     const style=document.createElementNS('http://www.w3.org/2000/svg','style');
     style.textContent=css.replaceAll('.score-window[data-notation-style=', 'svg[data-notation-style=')
       .replaceAll('.score-minimal-stage',stage.settings.effects.minimalMode?'svg':'.score-minimal-stage');
     copy.insertBefore(style,copy.firstChild);
     return copy;
 }
 // A long OSMD score is a small number of staffline groups containing measure
 // groups. Only remove entire, non-referenced measure groups far outside the
 // horizontal slice. Keep every other node, all defs and original paint order.
 // Unsupported SVG features or dynamic reveal fall back to the legacy path.
 const SLICE_MARGIN=128,SLICE_MIN_WIDTH=8192,SLICE_MAX_XML=8*1024*1024;
 // MapLibre-style visible tile queries with a local Flatbush range index.
 // Do not split text, external references, paint servers, effects, or transforms.
 const SPATIAL_TAGS172=new Set(['g','path','line','polyline','polygon','rect','circle','ellipse']);
 const SPATIAL_STYLE172=new Set(['fill','fill-opacity','fill-rule','stroke','stroke-opacity','stroke-width','stroke-linecap','stroke-linejoin','stroke-miterlimit','stroke-dasharray','stroke-dashoffset','opacity','paint-order','visibility','display','color','shape-rendering']);
 const SPATIAL_GEOM172=new Set(['x','y','x1','x2','y1','y2','width','height','r','rx','ry','cx','cy']);
 function safePaint172(el){
   for(const a of el.attributes){const k=a.localName,v=a.value;
     if(k==='id'||k==='class'||k.startsWith('data-')||k==='xmlns'||k==='style'||k==='d'||k==='points')continue;
     if(SPATIAL_GEOM172.has(k)){if(!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v))return false;continue;}
     if(!SPATIAL_STYLE172.has(k)||/url\s*\(|var\s*\(|%/i.test(v))return false;
   }
   for(const k of el.style||[]){if(k.startsWith('--'))continue;if(!SPATIAL_STYLE172.has(k)||/url\s*\(|var\s*\(|%/i.test(el.style.getPropertyValue(k)))return false;}
   return true;
 }
 function computedPaint172(e){
   const s=getComputedStyle(e),sw=parseFloat(s.strokeWidth),ml=parseFloat(s.strokeMiterlimit);
   return s.display!=='none'&&s.transform==='none'&&(!s.translate||s.translate==='none')&&(!s.rotate||s.rotate==='none')&&(!s.scale||s.scale==='none')&&s.filter==='none'&&s.clipPath==='none'&&s.maskImage==='none'&&s.mixBlendMode==='normal'&&s.vectorEffect==='none'&&/^[0-9.]+(?:px)?$/.test(s.strokeWidth)&&Number.isFinite(sw)&&sw>=0&&sw<=24&&Number.isFinite(ml)&&ml>=1&&ml<=4;
 }
 function safeGroup172(node,refs){return node.localName==='g'&&!(node.id&&refs.has(node.id))&&safePaint172(node)&&computedPaint172(node)&&!node.matches('.score-note-moving,.score-glowing,.score-minimal-active,.camera-point-selectable,.camera-point-hit');}
 function safeBounds172(node,ancestors,inverse,refs){
   if(ancestors.some(a=>a.hasAttribute('transform')||a.matches('[filter],[mask],[clip-path],[vector-effect]')||/(?:transform|filter|mask|clip-path|shadow|marker|mix-blend-mode|vector-effect)\s*:/i.test(a.getAttribute('style')||'')||!computedPaint172(a)))return {reason:'ancestor'};
   const all=[node,...node.querySelectorAll('*')];
   for(const e of all){
     if(!SPATIAL_TAGS172.has(e.localName))return {reason:'text-or-resource'};
     if(e.id&&refs.has(e.id))return {reason:'reference'};
     if(!safePaint172(e)||e.matches('.score-note-moving,.score-glowing,.score-minimal-active,.camera-point-selectable,.camera-point-hit'))return {reason:'paint-or-transform'};
     if(!computedPaint172(e))return {reason:'computed-paint'};
   }
   try{
     const b=node.getBBox(),m=inverse.multiply(node.getScreenCTM());
     if(![b.x,b.y,b.width,b.height,m.a,m.b,m.c,m.d,m.e,m.f].every(Number.isFinite)||b.width<0||b.height<0||Math.abs(m.a-1)>1e-5||Math.abs(m.d-1)>1e-5||Math.abs(m.b)>1e-5||Math.abs(m.c)>1e-5)return {reason:'bounds'};
     const pts=[b.x,b.x+b.width].flatMap(x=>[b.y,b.y+b.height].map(y=>[m.a*x+m.c*y+m.e,m.b*x+m.d*y+m.f]));
     // Generous root-space padding covers supported stroke caps/joins and AA.
     // Bounds are not used at extreme raster downscales (see sliceXml).
     const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);return {bounds:[Math.min(...xs)-SLICE_MARGIN,Math.min(...ys)-SLICE_MARGIN,Math.max(...xs)+SLICE_MARGIN,Math.max(...ys)+SLICE_MARGIN]};
   }catch(_){return {reason:'bounds'};}
 }
 async function equalRaster172(a,b,w,h){
   if(!(w>0&&h>0)||w*h*4>8*1048576)return false;
   const c=document.createElement('canvas');c.width=w;c.height=h;
   try{const ctx=c.getContext('2d',{willReadFrequently:true});if(!ctx)return false;
     ctx.drawImage(a,0,0);const x=ctx.getImageData(0,0,w,h).data;ctx.clearRect(0,0,w,h);ctx.drawImage(b,0,0);const y=ctx.getImageData(0,0,w,h).data;
     for(let i=0;i<x.length;i++)if(x[i]!==y[i])return false;return true;
   }finally{c.width=c.height=0;}
 }
 function knownCss172(css){let h=2166136261;for(let i=0;i<css.length;i++)h=Math.imul(h^css.charCodeAt(i),16777619);return css.length===11713&&(h>>>0)===3002193674;}
 function buildSliceTemplate(svg,stage,css,variant,spatial=false){
   const view=svg.viewBox?.baseVal;
   if(!view||!Number.isFinite(view.width)||view.width<SLICE_MIN_WIDTH||!stage.follower?.container?.contains(svg)||
      variant!=='live'||stage.settings.effects.drawScore||stage.follower.scoreEditorDrawingPreview||
      svg.querySelector('use,foreignObject,image,style,script,animate,animateTransform,animateMotion,marker,filter,[filter],[marker-start],[marker-mid],[marker-end],[vector-effect],svg')||
      svg.matches('[mask],[clip-path],[filter]')||/(?:filter|marker|shadow|vector-effect|mix-blend-mode|mask|clip-path)\s*:/.test(svg.getAttribute('style')||''))return null;
   const staff=[...svg.children].filter(el=>el.matches('g.osmd-staffline'));
   if(!staff.length||staff.some(el=>el.matches('[mask],[clip-path],[filter]')||/(?:mask|clip-path|filter|shadow|marker)\s*:/.test(el.getAttribute('style')||'')))return null;
   const measures=staff.flatMap(el=>[...el.children].filter(m=>m.matches('g.vf-measure')));
   if(measures.length<8)return null;
   // References can make seemingly offscreen definitions visible. Never
   // remove a subtree containing an ID referenced from any other node.
   const references=new Set();
   for(const el of [svg,...svg.querySelectorAll('*')])for(const attr of el.attributes){
     for(const match of attr.value.matchAll(/url\(\s*['"]?#([^)'"\s]+)['"]?\s*\)/g))references.add(match[1]);
     if(attr.localName==='href'&&attr.value.startsWith('#'))references.add(attr.value.slice(1));
   }
   const copy=sanitizedSvg(svg,stage,css,variant),serializer=new XMLSerializer();
   // sanitizedSvg inserts a stylesheet at the root; staffline order is unchanged.
   const copyStaff=[...copy.children].filter(el=>el.matches('g.osmd-staffline'));
   const slots=[];let inverse;
   const audit={measures:measures.length,wholeSlots:0,partialMeasures:0,partialSlots:0,
     retained:{},fixedChars:0,slotChars:0,defsChars:0,styleChars:0};
   const retain=(reason,node)=>{const entry=audit.retained[reason]||=( {count:0,chars:0} );entry.count++;entry.chars+=serializer.serializeToString(node).length;};
   const putSlot=(nodes,left,right,bounds=null)=>{
     if(!nodes.length)return;
     const index=slots.length;slots.push({left,right,xml:nodes.map(n=>serializer.serializeToString(n)).join(''),...(bounds?{spatial:bounds}:{})});
     nodes[0].replaceWith(document.createComment(`SM20711_SLOT_${index}`));
     for(const n of nodes.slice(1))n.remove();
   };
   // Only the built-in stylesheet is used here. Structural selectors or
   // sibling-dependent CSS would make removal of children unsafe.
   // The built-in editor-only empty list rule cannot affect the score.
   const partialCss=svg.querySelector('.camera-point-list')||svg.matches('.camera-point-list')?css:
     css.replace('.camera-point-list:empty{display:none}','');
   const partialAllowed=root.__scoreMotionDisableSvgResource1666!==true&&
     !/:(?:nth-[\w-]+|first-child|last-child|only-child|first-of-type|last-of-type|only-of-type|has|empty)\b|[+~](?=[^{}]*\{)/i.test(partialCss);

   try{inverse=svg.getScreenCTM().inverse();}catch(_){return null;}
   const spatialAudit={eligible:0,eligibleChars:0,splitGroups:0,retained:{},reason:null};
   const spatialPairs=[];
   if(spatial){
     if(!partialAllowed||!knownCss172(css)||typeof root.ScoreMotionFlatbushRange!=='function'||svg.hasAttribute('data-engraving-material-v13')||svg.hasAttribute('data-engraving-luminous-v14')||!['classic','modern','jazz','manuscript','ink-sketch'].includes(stage.settings.scene.notationStyle))spatialAudit.reason='unsafe-or-unavailable';
     else{
       const roots=[...svg.children],clones=[...copy.children].filter(n=>n.localName!=='style');
       if(roots.length!==clones.length)spatialAudit.reason='root-mapping';
       else for(let i=0;i<roots.length;i++)if(!roots[i].matches('g.osmd-staffline'))spatialPairs.push([roots[i],clones[i],[svg]]);
     }
   }
   for(let i=0;i<staff.length;i++){
     const a=staff[i],b=copyStaff[i];if(!b||a.children.length!==b.children.length)return null;
     const originalChildren=[...a.children],clonedChildren=[...b.children];
     for(let j=0;j<originalChildren.length;j++){
       const g=originalChildren[j],clone=clonedChildren[j];if(!g.matches('g.vf-measure')){if(spatial&&!spatialAudit.reason)spatialPairs.push([g,clone,[a,svg]]);continue;}
       // Text may use different fonts in the standalone SVG image. Keep every
       // text-bearing child intact; only cull eligible geometry siblings.
       const hasText=!!g.querySelector('text,textPath,tspan');
       if([g,...g.querySelectorAll('[id]')].some(e=>references.has(e.id))){retain('referenced',clone);continue;}
       const canPartial=hasText&&partialAllowed&&
         ![g,a,svg].some(e=>e.matches('[transform],[mask],[clip-path],[filter]')||
           /(?:transform|mask|clip-path|filter|shadow|marker|mix-blend-mode)\s*:/i.test(e.getAttribute('style')||''));
       if(hasText&&!canPartial){retain('text',clone);continue;}
       if([g,a].some(e=>e.hasAttribute('filter')||e.style.filter)||clone.querySelector('[style*="filter"],[style*="marker"],[style*="shadow"],[style*="vector-effect"]')){retain('effects',clone);continue;}
       // Reject unbounded widths / percentage-based geometry in this group.
       let unsafe=false;
       for(const el of [clone,...clone.querySelectorAll('*')]){
         if(canPartial&&['text','textPath','tspan'].includes(el.localName))continue;
         if(!['g','path','line','polyline','polygon','rect','circle','ellipse','title','desc'].includes(el.localName)){unsafe=true;break;}
         // A partial measure must not have a mask/clip/filter-dependent subtree.
         if(canPartial&&(el.matches('[mask],[clip-path],[filter]')||/(?:mask|clip-path|filter|shadow|marker|mix-blend-mode)\s*:/i.test(el.getAttribute('style')||''))){unsafe=true;break;}
         const width=el.style?.strokeWidth||el.getAttribute('stroke-width');
         if(width&&(!/^[0-9.]+(?:px)?$/.test(width)||parseFloat(width)>24)){unsafe=true;break;}
         for(const attr of ['x','y','x1','x2','y1','y2','width','height','r','rx','ry','cx','cy'])if((el.getAttribute(attr)||'').includes('%'))unsafe=true;
       }
       if(unsafe){retain('geometry',clone);continue;}
       let bounds,m;
       try{bounds=g.getBBox();m=inverse.multiply(g.getScreenCTM());}catch(_){retain('bounds',clone);continue;}
       if(!bounds||!(bounds.width>0)||Math.abs(m?.a)>2||Math.abs(m?.c)>2||![bounds.x,bounds.y,bounds.width,bounds.height,m.a,m.c,m.e].every(Number.isFinite)){retain('bounds',clone);continue;}
       const xs=[bounds.x,bounds.x+bounds.width].flatMap(x=>[bounds.y,bounds.y+bounds.height].map(y=>m.a*x+m.c*y+m.e));
       const left=Math.min(...xs)-SLICE_MARGIN,right=Math.max(...xs)+SLICE_MARGIN;
       // Keep original namespace declarations and paint order. A partial
       // measure uses its original conservative full-measure bounds for each
       // contiguous geometry run, never text's standalone font bounds.
       if(!hasText){putSlot([clone],left,right);audit.wholeSlots++;}
       else{
         let run=[],added=0;
         const flush=()=>{if(run.length){putSlot(run,left,right);added++;run=[];}};
         for(const child of [...clone.childNodes]){
           if(child.nodeType===1&&['g','path','line','polyline','polygon','rect','circle','ellipse'].includes(child.localName)&&
              !child.querySelector('text,textPath,tspan,title,desc')&&!child.matches('[mask],[clip-path],[filter]'))run.push(child);
           else{flush();if(child.nodeType===1)retain('textOrOtherChild',child);}
         }
         flush();if(added){audit.partialMeasures++;audit.partialSlots+=added;}
       }
     }
   }
   if(slots.length<8)return null;
   let spatialIndex=null,spatialIds=[];
   if(spatial&&!spatialAudit.reason){
     // Preserve group shells and paint order. For a wide/mixed group, recurse
     // only through an independently safe, unreferenced group. No changes
     // inside measures; text, masks, paint servers and unknown nodes remain.
     const eligible=[];let visited=0,overflow=false;
     function visit(node,clone,ancestors,depth=0){
       if(++visited>200000){overflow=true;return;}
       const v=safeBounds172(node,ancestors,inverse,references);
       const children=[...node.children],copies=[...clone.children];
       if(depth<8&&children.length>1&&children.length===copies.length&&v.reason!=='ancestor'&&(!v.bounds||v.bounds[2]-v.bounds[0]>SLICE_MIN_WIDTH/2)&&safeGroup172(node,references)){
         spatialAudit.splitGroups++;
         for(let i=0;i<children.length&&!overflow;i++)visit(children[i],copies[i],[node,...ancestors],depth+1);
       }else if(v.bounds)eligible.push([clone,v.bounds]);
       else{const e=spatialAudit.retained[v.reason]||={count:0,chars:0};e.count++;e.chars+=serializer.serializeToString(clone).length;}
     }
     for(const [node,clone,ancestors] of spatialPairs){visit(node,clone,ancestors);if(overflow)break;}
     if(overflow){eligible.length=0;spatialAudit.reason='object-limit';}
     if(eligible.length&&eligible.length<=200000){
       spatialIndex=new root.ScoreMotionFlatbushRange(eligible.length);
       for(const [clone,b] of eligible){spatialIndex.add(...b);spatialIds.push(slots.length);putSlot([clone],b[0],b[2],b);spatialAudit.eligible++;spatialAudit.eligibleChars+=slots.at(-1).xml.length;}
       spatialIndex.finish();
     }else spatialAudit.reason||='no-eligible-geometry';
   }
   // Root crop attributes are inserted into a tiny root shell per tile. No
   // regex edits to arbitrary SVG attributes or path data are required.
   const shell=copy.cloneNode(false);shell.appendChild(document.createComment('SM20711_BODY'));
   const body=[...copy.childNodes].map(node=>serializer.serializeToString(node)).join('');
   const parts=body.split(/<!--SM20711_SLOT_(\d+)-->/);
   if(parts.length!==slots.length*2+1)return null;
   const chars=body.length+slots.reduce((n,t)=>n+t.xml.length,0);
   if(chars>SLICE_MAX_XML)return null;
   audit.fixedChars=parts.filter((_,i)=>i%2===0).reduce((n,p)=>n+p.length,0);
   audit.slotChars=slots.reduce((n,t)=>n+t.xml.length,0);
   for(const node of copy.querySelectorAll('defs,style')){
     if(node.parentElement?.closest('defs,style'))continue;
     audit[node.localName==='defs'?'defsChars':'styleChars']+=serializer.serializeToString(node).length;
   }
   return {shell,parts,slots,chars,audit,spatialIndex,spatialIds,spatialAudit,spatialChecks:0};
 }
 function sliceXml(template,crop,box,spatial=true){
   const {shell,parts,slots}=template;applySvgCrop(shell,crop,box);
   const xml=new XMLSerializer().serializeToString(shell),marker='<!--SM20711_BODY-->';
   const split=xml.indexOf(marker);if(split<0)throw Error('SVG slice shell missing');
   const index=spatial&&template.spatialIndex&&box.width/crop.width<=64&&box.height/crop.height<=64?template.spatialIndex:null;
   const found=index?new Set(index.search(box.left,box.top,box.left+box.width,box.top+box.height).map(i=>template.spatialIds[i])):null;
   let body=parts[0],kept=0,savedChars=0,culled=0;
   for(let i=1;i<parts.length;i+=2){const id=Number(parts[i]),slot=slots[id];
     const show=slot.spatial?(!found||found.has(id)):(slot.right>=box.left&&slot.left<=box.left+box.width);
     if(show){body+=slot.xml;kept++;}else if(slot.spatial){savedChars+=slot.xml.length;culled++;}
     body+=parts[i+1];
   }
   return {xml:xml.slice(0,split)+body+xml.slice(split+marker.length),kept,total:slots.length,savedChars,culled};
 }
 class GPUComposer{
   constructor(app,PIXI,stage){
     this.PIXI=PIXI;this.app=app;this.stage=stage;this.gpu=true;
     this.canvas=app.canvas;this.canvas.className='score-gpu-compositor';
     this.root=new PIXI.Container();app.stage.addChild(this.root);
     this.background=new PIXI.Graphics(),this.panel=new PIXI.Graphics(),this.cursor=new PIXI.Graphics();
     this.scoreMask=new PIXI.Graphics(),this.scoreGroup=new PIXI.Container();this.scoreGroup.mask=this.scoreMask;
     // The entire engraving is decoded once. Staff lines are the base layer;
     // a screen-space union mask reveals previously hidden notation symbols.
     this.drawMask=new PIXI.Graphics();this.drawOverlayGroup=new PIXI.Container();
     this.drawOverlayGroup.mask=this.drawMask;
     this.root.addChild(this.background);
     // Export-owned sprites must be enumerable at teardown: a WeakMap cannot be
     // walked, and removeChildren() detaches sprites without destroying them.
     this.spriteCache=new Map();this.ownedSources=new Set();
     this.svgCache=new WeakMap();this.headCache=new WeakMap();
     this.headMasks=new Map();this.headPools=new Map();this.headMaskBytes=0;
     this.headStats={requests:0,decodes:0,hits:0,geometryBuilds:0,evictions:0,tintEvictions:0};
     this.canvasMirrors=new WeakMap();
     this.tileCache=new Map();this.tileBytes=0;this.smallSvgBytes=0;this.maxTileBytes=MAX_TILE_BYTES;
     this.svgIds=new WeakMap();this.nextSvgId=0;this.frameNumber=0;
     this.sliceTemplates=new Map();this.legacyTemplates=new Map();this.sliceOwner=null;this.sliceSettings=null;this.sliceSignature='';
     this.sliceStats={templates:0,sliced:0,legacy:0,retries:0,groupsKept:0,groupsTotal:0,xmlChars:0,templateBuildMs:0,serializeMs:0,imageDecodeMs:0};
     this.retiredImages=[];this.smallSvgEntries=new Set();
     this.prefetchEnabled=false;this.prefetchPool=new Map();this.prefetchBytes=0;this.prefetchCandidates=[];
     this.rasterSeen=new Set();this.rasterEvicted=new Set();
     this.prefetchStats={enabled:false,started:0,completed:0,used:0,readyHits:0,joined:0,failed:0,discarded:0,peakBytes:0,waitMs:0,decodeMs:0,uniqueKeys:0,repeatKeyMisses:0,evictedKeyMisses:0,tileEvictions:0,smallEvictions:0,trackingSaturated:false};
     this.titleCache=new Map();this.cursorCache=new Map();this.effectCache=new Map();this.effectBytes=0;this.atmosphereTiles=null;this.photo=null;this.photoKey='';
     this.placed=[];this.isClosed=false;
     const lifetime=root.__scoreMotionExportGpuStats ||= {created:0,closed:0,active:0,lastClosed:null};
     lifetime.created++;lifetime.active++;
   }
   static async create(stage,width,height){
     const PIXI=await import(MODULE),app=new PIXI.Application();
     await app.init({width,height,resolution:1,autoStart:false,backgroundAlpha:1,
       preserveDrawingBuffer:true,preference:'webgl',powerPreference:'high-performance'});
     app.ticker.stop();return new GPUComposer(app,PIXI,stage);
   }
   rectOf(el,base,sx,sy){const r=el.getBoundingClientRect();return {
     x:(r.left-base.left)*sx,y:(r.top-base.top)*sy,width:r.width*sx,height:r.height*sy,
     raw:r};}
   tint(value){
     if(/^#[\da-f]{6}$/i.test(value||''))return parseInt(value.slice(1),16);
     const match=String(value||'').match(/rgba?\(\s*(\d+)[, ]+\s*(\d+)[, ]+\s*(\d+)/i);
     if(match)return (Math.min(255,+match[1])<<16)|(Math.min(255,+match[2])<<8)|Math.min(255,+match[3]);
     return 0xffffff;
   }
   ensureSprite(source){
     let sprite=this.spriteCache.get(source);
     if(!sprite){sprite=new this.PIXI.Sprite(this.PIXI.Texture.from(source));this.spriteCache.set(source,sprite);}
     else if(source instanceof HTMLCanvasElement) sprite.texture.source.update();
     return sprite;
   }
   configureSvg165(deviceMemory){
     const original=this.maxTileBytes,MiB=1048576;
     if(this.svg165||!Number.isFinite(original)||original<=0||!this.tileCache||typeof this.getSvg!=='function'||typeof this.pruneTiles!=='function')throw Error('Unsupported SVG cache contract');
     // The old 128 -> 256 MiB increase is below the observed ~395 MiB
     // protected working set. On devices reporting >=8 GiB, permit up to
     // 512 MiB of retained raster cache; never shrink a native budget.
     const budget=Number(deviceMemory)>=8?Math.max(original,512*MiB):original;
     this.maxTileBytes=budget;
     const p=this.svg165={enabled:true,pipelineRevision:'2.0.7.16.6.2',originalBudgetBytes:original,budgetBytes:budget,
       batches:0,requests:0,misses:0,decodeWallMs:0,maxConcurrent:0,scans:0,eligibleMisses:0,skippedLiveReveal:0,skippedSize:0,skippedSingle:0,
       cameraScans:0,cameraBatches:0,oversizedScans:0,oversizedBatches:0,skippedFuturePrefetch:0,
       prepared:0,reused:0,unverified:0,pruneCalls:0,actualBudgetBytes:null,budgetMismatches:0,peakBeforePruneBytes:0,peakAfterPruneBytes:0,overBudgetPruneCalls:0};
     // Instrument the real decoder and eviction function, not a second cache.
     // Weak keys never retain decoded images beyond their native lifecycle.
     const prepared=new WeakMap(),nativeGet=this.getSvg,nativePrune=this.pruneTiles;
     this.svg1661Prepared=prepared;
     this.getSvg=async function(...args){
       const image=await nativeGet.apply(this,args);
       const hit=image&&prepared.get(image);
       if(hit&&hit.frame===this.frameNumber){
         prepared.delete(image);p.reused++;
         hit.metrics.svg165ExtraRequests=(hit.metrics.svg165ExtraRequests||0)+1;
       }
       return image;
     };
     this.pruneTiles=function(...args){
       const bytes=()=>Math.max(0,(Number(this.tileBytes)||0)+(Number(this.smallSvgBytes)||0));
       const before=bytes(),actual=this.maxTileBytes;
       const result=nativePrune.apply(this,args),after=bytes();
       p.pruneCalls++;p.actualBudgetBytes=actual;
       if(actual!==budget)p.budgetMismatches++;
       p.peakBeforePruneBytes=Math.max(p.peakBeforePruneBytes,before);
       p.peakAfterPruneBytes=Math.max(p.peakAfterPruneBytes,after);
       if(after>actual)p.overBudgetPruneCalls++;
       return result;
     };
   }
   async prefetchVisible165(tiles,svg,stage,r,sx,sy,isDrawMask,metrics,camera=false){
     const p=this.svg165;
     if(!p||!tiles.length||this.isClosed)return;
     p.scans++;if(camera)p.cameraScans++;else p.oversizedScans++;
     // Future-frame prefetch has its own two-request budget. Keep the two
     // mechanisms mutually exclusive until separately benchmarked.
     if(this.prefetchEnabled){p.skippedFuturePrefetch++;return;}
     // Do not touch a live animated reveal without a stable separate mask.
     if(!isDrawMask&&stage.settings.effects.drawScore&&!stage.follower?.scoreEditorDrawingPreview){p.skippedLiveReveal++;return;}
     const signature=this.svgSignature(svg,stage),id=this.svgIdentity(svg),tasks=[],seen=new Set();
     const variants=isDrawMask?['staff','full']:['live'];
     const fullPxWidth=r.width*sx,fullPxHeight=r.height*sy;
     // Plan over the entire visible set of THIS svg, not adjacent pairs.
     // Stable distinct cache keys, bounded per-image size, no future frames.
     for(const tile of tiles){
       // Camera tiles have a canonical score-local grid: never rebuild their
       // keys or crop geometry from the transformed destination rectangle.
       // These are exactly the descriptors consumed by the raster loop.
       const logicalKey=camera?tile.key:`${tile.ix}:${tile.iy}:${tile.width.toFixed(2)}:${tile.height.toFixed(2)}:${fullPxWidth.toFixed(2)}:${fullPxHeight.toFixed(2)}`;
       const crop=camera?tile.crop:{full:r,visible:tile.visible,width:Math.ceil(tile.width),height:Math.ceil(tile.height)};
       if(!(crop.width>0&&crop.height>0)||crop.width*crop.height*4>8*1048576){p.skippedSize++;continue;}
       for(const variant of variants){
         const key=`${id}:${variant}:${logicalKey}`,cached=this.tileCache.get(key);
         if(seen.has(key))continue;seen.add(key);
         if(cached?.signature===signature&&cached.revision===0)continue;
         tasks.push({crop,logicalKey,variant,key});
       }
     }
     p.eligibleMisses+=tasks.length;
     if(tasks.length%2)p.skippedSingle++;
     for(let i=0;i+1<tasks.length;i+=2){
       const pair=tasks.slice(i,i+2),before=performance.now(),misses=this.cacheMisses;
       // Keep both promises settled before returning or throwing. The normal
       // raster loop retains its original placement and reveal-mask order.
       const results=await Promise.allSettled(pair.map(t=>Promise.resolve().then(()=>this.getSvg(svg,stage,this.css,t.crop,t.logicalKey,t.variant))));
       const elapsed=performance.now()-before,decoded=Math.max(0,this.cacheMisses-misses);
       p.batches++;if(camera)p.cameraBatches++;else p.oversizedBatches++;p.requests+=2;p.misses+=decoded;p.decodeWallMs+=elapsed;p.maxConcurrent=2;
       metrics.svgDecodes+=decoded;metrics.svgDecodeMs+=elapsed;
       // Account only extra cache hits, including actual draw consumption.
       metrics.svg165ExtraRequests=(metrics.svg165ExtraRequests||0)+Math.max(0,2-decoded);
       const failed=results.find(x=>x.status==='rejected');if(failed)throw failed.reason;
       // No claim of optimization unless the native decoder really created
       // both entries, and the actual raster loop later uses those images.
       if(decoded!==2){p.unverified+=2;continue;}
       for(let j=0;j<2;j++){
         const t=pair[j],image=results[j].value,entry=this.tileCache.get(t.key);
         if(!image||entry?.image!==image||entry.signature!==signature||entry.revision!==0||entry.usedFrame!==this.frameNumber||this.svg1661Prepared.has(image)){p.unverified++;continue;}
         this.svg1661Prepared.set(image,{frame:this.frameNumber,metrics});p.prepared++;
       }
     }
   }
   async prefetchVisibleDefault(tiles,svg,stage,r,sx,sy,isDrawMask,metrics,camera=false){
     if(!this.parallelDecodeDefault||this.svg165||this.prefetchEnabled||!tiles.length||this.isClosed)return;
     if(!isDrawMask&&stage.settings.effects.drawScore&&!stage.follower?.scoreEditorDrawingPreview)return;
     const signature=this.svgSignature(svg,stage),id=this.svgIdentity(svg),tasks=[],seen=new Set();
     const variants=isDrawMask?['staff','full']:['live'];
     const fullPxWidth=r.width*sx,fullPxHeight=r.height*sy;
     for(const tile of tiles){
       const logicalKey=camera?tile.key:`${tile.ix}:${tile.iy}:${tile.width.toFixed(2)}:${tile.height.toFixed(2)}:${fullPxWidth.toFixed(2)}:${fullPxHeight.toFixed(2)}`;
       const crop=camera?tile.crop:{full:r,visible:tile.visible,width:Math.ceil(tile.width),height:Math.ceil(tile.height)};
       if(!(crop.width>0&&crop.height>0)||crop.width*crop.height*4>8*1048576)continue;
       for(const variant of variants){
         const key=`${id}:${variant}:${logicalKey}`,cached=this.tileCache.get(key);
         if(seen.has(key))continue;seen.add(key);
         if(cached?.signature===signature&&cached.revision===0)continue;
         tasks.push({crop,logicalKey,variant});
       }
     }
     for(let i=0;i+1<tasks.length;i+=2){
       const pair=tasks.slice(i,i+2),before=performance.now(),misses=this.cacheMisses;
       const results=await Promise.allSettled(pair.map(t=>Promise.resolve().then(()=>this.getSvg(svg,stage,this.css,t.crop,t.logicalKey,t.variant))));
       const decoded=Math.max(0,this.cacheMisses-misses);
       metrics.svgDecodes+=decoded;metrics.svgDecodeMs+=performance.now()-before;
       const failed=results.find(x=>x.status==='rejected');if(failed)throw failed.reason;
     }
   }
   setPipelineDiagnostic163(direct=false){
     this.pipeline163={direct:!!direct,calls:0,bytes:0,mirrorMs:0,directCalls:0,renderMs:0};
   }
   mirrorCanvas(source){
     const profile=this.pipeline163;
     if(profile){profile.calls++;if(profile.direct){profile.directCalls++;return source;}}
     const mirrorStart=profile?performance.now():0;
     let entry=this.canvasMirrors.get(source);
     if(!entry||entry.canvas.width!==source.width||entry.canvas.height!==source.height){
       const canvas=document.createElement('canvas');
       canvas.width=source.width;canvas.height=source.height;
       entry={canvas,context:canvas.getContext('2d',{alpha:true})};
       this.ownedSources.add(canvas);
       this.canvasMirrors.set(source,entry);
     }
     entry.context.setTransform(1,0,0,1,0,0);
     entry.context.globalCompositeOperation='copy';
     entry.context.drawImage(source,0,0,source.width,source.height);
     entry.context.globalCompositeOperation='source-over';
     if(profile){profile.bytes+=source.width*source.height*4;profile.mirrorMs+=performance.now()-mirrorStart;}
     return entry.canvas;
   }
   place(source,box,group=this.root,alpha=1){
     const sprite=this.ensureSprite(source);
     sprite.x=box.x;sprite.y=box.y;sprite.width=Math.max(0,box.width);sprite.height=Math.max(0,box.height);
     sprite.alpha=alpha;sprite.blendMode='normal';group.addChild(sprite);this.placed.push(sprite);return sprite;
   }
   async getPhoto(url){
     if(!url)return null;
     if(url!==this.photoKey){
       const response=await fetch(url);if(!response.ok)throw Error(`Background image HTTP ${response.status}`);
       const image=await createImageBitmap(await response.blob());
       if(this.photo){
         // A background can change while composing; destroy its texture before
         // closing the bitmap so no GPU reference to the old bitmap remains.
         const oldSprite=this.spriteCache.get(this.photo);
         if(oldSprite){oldSprite.destroy({texture:true,textureSource:true});this.spriteCache.delete(this.photo);}
         this.ownedSources.delete(this.photo);this.photo.close?.();
       }
       this.photo=image;this.ownedSources.add(image);this.photoKey=url;
     }
     return this.photo;
   }
   svgIdentity(svg){
     let id=this.svgIds.get(svg);
     if(!id){id=++this.nextSvgId;this.svgIds.set(svg,id);}
     return id;
   }
   // Keep a bounded geometry trace, not full key lists or score contents.
   trackSvgGrid1666(svg,path,grid,r,sx,sy){
     const audit=this.sliceStats.gridAudit1666||={version:'2.0.7.16.6.6',observations:0,changes:0,overflow:0,paths:{},entries:[],transitions:[]};
     audit.observations++;audit.paths[path]=(audit.paths[path]||0)+1;
     const id=this.svgIdentity(svg);let e=audit.entries.find(x=>x.svg===id);
     const state={path,grid,client:[svg.clientWidth,svg.clientHeight],scale:[sx,sy].map(v=>+v.toFixed(6)),rect:[r.width,r.height].map(v=>+v.toFixed(2))};
     const key=JSON.stringify([path,grid]);
     if(!e){if(audit.entries.length>=8){audit.overflow++;return;}e={svg:id,observations:0,changes:0,first:state,last:state,key};audit.entries.push(e);}
     e.observations++;
     if(e.key!==key){e.changes++;audit.changes++;if(audit.transitions.length<16)audit.transitions.push({frame:this.frameNumber,svg:id,from:e.last,to:state});e.key=key;}
     e.last=state;
   }
   svgSignature(svg,stage){
     const s=stage.settings,e=s.effects,p=e.minimalPalette;
     return [s.scene.notationStyle,e.minimalMode,p?.note,e.accent,e.ink,e.paper,e.staff,
       e.inverted,e.drawScore,!!stage.follower?.scoreEditorDrawingPreview,svg.getAttribute('viewBox'),svg.getAttribute('width'),
       svg.getAttribute('height'),svg.getAttribute('data-engraving-material-v13'),svg.getAttribute('data-engraving-luminous-v14'),svg.getAttribute('data-score-editor-revision')].join('|');
   }
   // Retire textures only after the old sprites have been removed from the
   // previous frame. LRU eviction never touches tiles used in this frame.
   retireRaster(image){if(image)this.retiredImages.push(image);}
   disposeRaster(image){
     const pool=this.headPools?.get(image);
     if(pool){this.destroyHeadPool(pool);this.headPools.delete(image);}
     const sprite=this.spriteCache.get(image);
     if(sprite){sprite.destroy({texture:true,textureSource:true});this.spriteCache.delete(image);}
     this.ownedSources.delete(image);
     image.close?.();
   }
   pruneTiles(){
     let excess=this.tileBytes+this.smallSvgBytes-this.maxTileBytes;
     if(excess<=0)return;
     const candidates=[
       ...[...this.tileCache.entries()].filter(([,e])=>e.usedFrame!==this.frameNumber)
         .map(([key,e])=>({key,entry:e,kind:'tile'})),
       ...[...this.smallSvgEntries].filter(e=>e.usedFrame!==this.frameNumber)
         .map(e=>({entry:e,kind:'small'}))
     ].sort((a,b)=>a.entry.usedFrame-b.entry.usedFrame);
     for(const {key,entry,kind} of candidates){
       if(excess<=0)break;
       if(kind==='tile'){
         this.tileCache.delete(key);this.tileBytes-=entry.bytes;
         if(this.prefetchStats){this.prefetchStats.tileEvictions++;if(this.rasterEvicted.size<50000)this.rasterEvicted.add(key);else this.prefetchStats.trackingSaturated=true;}
       }else{
         this.smallSvgEntries.delete(entry);this.svgCache.delete(entry.svg);
         this.smallSvgBytes-=entry.bytes;if(this.prefetchStats)this.prefetchStats.smallEvictions++;
       }
       excess-=entry.bytes;this.disposeRaster(entry.image);
     }
   }
   configureSpatial172(enabled){
     this.spatial172=enabled===true;
     if(this.spatial172)this.sliceStats.spatial172={version:'2.0.7.17.2',enabled:true,templates:0,indexed:0,eligible:0,eligibleChars:0,splitGroups:0,retained:{},fallbacks:{},culledTiles:0,culledObjects:0,savedChars:0,checkedTiles:0,checkedPixels:0,mismatches:0,validationMs:0};
   }
   configurePrefetch(enabled){this.prefetchEnabled=enabled===true;this.prefetchStats.enabled=this.prefetchEnabled;}
   recordRasterMiss(key){
     if(!this.prefetchStats||!key)return;
     const s=this.prefetchStats;
     if(this.rasterSeen.has(key))s.repeatKeyMisses++;
     else if(this.rasterSeen.size<50000){this.rasterSeen.add(key);s.uniqueKeys++;}
     else s.trackingSaturated=true;
     if(this.rasterEvicted.delete(key))s.evictedKeyMisses++;
   }
   dropPrefetch(key){
     const item=this.prefetchPool.get(key);if(!item)return;
     this.prefetchPool.delete(key);this.prefetchBytes-=item.bytes;
     this.prefetchStats.discarded++;
     // Only discard settled entries while live. In-flight images may finish
     // after close; they are never inserted into the owned raster cache.
     if(item.ready)item.result?.image?.close?.();
     else item.discarded=true;
   }
   prefetchNext(){
     if(!this.prefetchEnabled||this.isClosed)return;
     const stage=this.stage,stats=this.prefetchStats;
     for(const [key,item] of this.prefetchPool){
       if(item.ready&&(item.failed||item.settings!==stage.settings||this.frameNumber-item.frame>180))this.dropPrefetch(key);
     }
     if(this.frameNumber%8!==1||stage.settings.effects.drawScore||root.__scoreMotionDisableSvgSlice===true)return;
     for(const {svg,tile} of this.prefetchCandidates){
       if(this.prefetchPool.size>=2)break;
       const signature=this.svgSignature(svg,stage),key=`${this.svgIdentity(svg)}:live:${tile.key}`;
       if(this.tileCache.has(key)||this.prefetchPool.has(key))continue;
       if(this.sliceOwner!==svg||this.sliceSettings!==stage.settings||this.sliceSignature!==signature)continue;
       const template=this.sliceTemplates.get('live');if(!template)continue;
       const bytes=Math.ceil(tile.crop.width)*Math.ceil(tile.crop.height)*4;
       if(this.prefetchBytes+bytes>8*1048576)continue;
       let sliced;const started=performance.now();
       try{sliced=sliceXml(template,tile.crop,cropGeometry(svg,tile.crop));}catch(_){continue;}
       const serializeMs=performance.now()-started;
       const item={signature,settings:stage.settings,frame:this.frameNumber,bytes,ready:false,failed:false,discarded:false,result:null};
       this.prefetchPool.set(key,item);this.prefetchBytes+=bytes;stats.started++;
       stats.peakBytes=Math.max(stats.peakBytes,this.prefetchBytes);
       const decodeStarted=performance.now();
       item.promise=svgImage(sliced.xml).then(image=>{
         const decodeMs=performance.now()-decodeStarted;stats.completed++;stats.decodeMs+=decodeMs;
         if(item.discarded||this.isClosed){image.close?.();return null;}
         return item.result={image,sliced,serializeMs,decodeMs};
       },()=>{item.failed=true;stats.failed++;return null;}).finally(()=>{item.ready=true;});
     }
   }
   async takePrefetch(key,signature,stage,revision){
     const item=this.prefetchPool?.get(key);if(!item)return null;
     if(revision!==0||stage.settings.effects.drawScore||root.__scoreMotionDisableSvgSlice===true||item.signature!==signature||item.settings!==stage.settings){
       if(item.ready)this.dropPrefetch(key);return null;
     }
     const ready=item.ready,start=performance.now(),result=await item.promise;
     if(this.prefetchPool.get(key)!==item)return null;
     this.prefetchPool.delete(key);this.prefetchBytes-=item.bytes;
     this.prefetchStats.waitMs+=performance.now()-start;
     if(!result||this.isClosed){result?.image?.close?.();return null;}
     this.prefetchStats.used++;this.prefetchStats[ready?'readyHits':'joined']++;
     return result;
   }
   // Only a changed engraving reveal invalidates its raster. Glowing and
   // moving noteheads are drawn in a separate dynamic layer in compose().
   async getSvg(svg,stage,css,crop=null,logicalKey='',rasterVariant='live'){
     const signature=this.svgSignature(svg,stage);
     // A reveal changes only when a glyph's visibility changes; animated
     // glows/motion are rendered as separate notehead overlays. Including
     // frameNumber here previously decoded an entire SVG every output frame.
     // If a stage has no revision provider, preserve the conservative fallback.
     const revision=rasterVariant==='live'&&stage.settings.effects.drawScore&&!stage.follower?.scoreEditorDrawingPreview
       ?(stage.follower?.drawRevision??this.frameNumber):0;
     const key=crop||rasterVariant!=='live'
       ?`${this.svgIdentity(svg)}:${rasterVariant}:${logicalKey||'whole'}`:null;
     const cached=key?this.tileCache.get(key):this.svgCache.get(svg);
     if(cached&&cached.signature===signature&&cached.revision===revision){
       cached.usedFrame=this.frameNumber;
       this.cacheHits++;return cached.image;
     }
     this.recordRasterMiss(key);
     const prefetch=key&&rasterVariant==='live'&&this.prefetchPool?.has(key)?await this.takePrefetch(key,signature,stage,revision):null;
     if(this.isClosed)throw Error('GPU composer closed');
     let image,xml=null,sliced=null;
     const stats=this.sliceStats;
     if(prefetch){
       ({image,sliced}=prefetch);xml=sliced.xml;
       stats.serializeMs+=prefetch.serializeMs;stats.imageDecodeMs+=prefetch.decodeMs;
     }else{
     const t0=performance.now();
     const box=crop?cropGeometry(svg,crop):null;
     if(this.sliceOwner!==svg||this.sliceSettings!==stage.settings||this.sliceSignature!==signature){
       this.sliceTemplates.clear();this.legacyTemplates?.clear();this.sliceOwner=svg;this.sliceSettings=stage.settings;this.sliceSignature=signature;
     }
     // Only one SVG's templates are retained, max three variants. Cache keys
     // use the raster signature and settings identity. Animated reveal is excluded.
     if(crop&&root.__scoreMotionDisableSvgSlice!==true){
       if(!this.sliceTemplates.has(rasterVariant)){
         let template=null;const started=performance.now();
         try{template=buildSliceTemplate(svg,stage,css,rasterVariant,this.spatial172);}catch(_){if(this.spatial172)try{template=buildSliceTemplate(svg,stage,css,rasterVariant);}catch(_){/* legacy fallback */}}
         if(this.spatial172){const a=stats.spatial172,t=template?.spatialAudit;a.templates++;
           if(template?.spatialIndex){a.indexed++;a.eligible+=t.eligible;a.eligibleChars+=t.eligibleChars;a.splitGroups+=t.splitGroups;}
           else{const k=t?.reason||'legacy-or-build';a.fallbacks[k]=(a.fallbacks[k]||0)+1;}
           for(const [k,v] of Object.entries(t?.retained||{})){const e=a.retained[k]||={count:0,chars:0};e.count+=v.count;e.chars+=v.chars;}
         }
         this.sliceTemplates.set(rasterVariant,template);stats.templateBuildMs+=performance.now()-started;
         if(template){stats.templates++;
           const audit=stats.resourceAudit1666||=( {version:'2.0.7.16.6.6',templates:0,fixedChars:0,slotChars:0,defsChars:0,styleChars:0,measures:0,wholeSlots:0,partialMeasures:0,partialSlots:0,retained:{},recent:[]} );
           if(template.audit){const t=template.audit;audit.templates++;
             for(const k of ['fixedChars','slotChars','defsChars','styleChars','measures','wholeSlots','partialMeasures','partialSlots'])audit[k]+=t[k];
             for(const [k,v] of Object.entries(t.retained)){const e=audit.retained[k]||={count:0,chars:0};e.count+=v.count;e.chars+=v.chars;}
             if(audit.recent.length<8)audit.recent.push({svg:this.svgIdentity(svg),...t});
           }
         }
       }
       const template=this.sliceTemplates.get(rasterVariant);
       if(template)try{sliced=sliceXml(template,crop,box);xml=sliced.xml;}catch(error){if(this.spatial172&&template.spatialIndex)throw Error('Spatial SVG query failed: '+String(error?.message||error));this.sliceTemplates.set(rasterVariant,null);}
     }
     const legacy=()=>{
       if(!crop||typeof document?.createComment!=='function'){const copy=sanitizedSvg(svg,stage,css,rasterVariant);if(crop)applySvgCrop(copy,crop,box);return new XMLSerializer().serializeToString(copy);}
       const cache=this.legacyTemplates||(this.legacyTemplates=new Map());
       const legacyKey=`${rasterVariant}:${revision}`;
       let tpl=cache.get(legacyKey);
       if(!tpl){
         const copy=sanitizedSvg(svg,stage,css,rasterVariant),serializer=new XMLSerializer();
         const shell=copy.cloneNode(false);shell.appendChild(document.createComment('SM_LEGACY_BODY'));
         const body=[...copy.childNodes].map(node=>serializer.serializeToString(node)).join('');
         tpl={shell,body};
         if(cache.size>=6)cache.delete(cache.keys().next().value);
         cache.set(legacyKey,tpl);
       }
       applySvgCrop(tpl.shell,crop,box);
       const raw=new XMLSerializer().serializeToString(tpl.shell),marker='<!--SM_LEGACY_BODY-->';
       const split=raw.indexOf(marker);
       if(split>=0)return raw.slice(0,split)+tpl.body+raw.slice(split+marker.length);
       const copy=sanitizedSvg(svg,stage,css,rasterVariant);applySvgCrop(copy,crop,box);return new XMLSerializer().serializeToString(copy);
     };
     if(xml===null)xml=legacy();
     stats.serializeMs+=performance.now()-t0;
     const decodeStarted=performance.now();
     try{image=await svgImage(xml);}catch(error){
       if(!sliced)throw error;
       if(this.spatial172&&sliced?.culled>0)throw Error("Spatial SVG decode failed: "+String(error?.message||error));
       this.sliceTemplates.set(rasterVariant,null);sliced=null;stats.retries++;
       xml=legacy();image=await svgImage(xml);
     }
     stats.imageDecodeMs+=performance.now()-decodeStarted;
     if(this.spatial172&&sliced?.culled>0){
       const a=stats.spatial172,t=this.sliceTemplates.get(rasterVariant);
       if(t.spatialChecks<3){const start=performance.now();let reference=null,ok=false;
         try{reference=await svgImage(sliceXml(t,crop,box,false).xml);ok=await equalRaster172(reference,image,Math.ceil(crop.width),Math.ceil(crop.height));}
         catch(_){ok=false;}
         finally{reference?.close?.();a.validationMs+=performance.now()-start;}
         if(!ok){a.mismatches++;image.close?.();throw Error('Spatial SVG tile parity failed');}
         t.spatialChecks++;a.checkedTiles++;a.checkedPixels+=Math.ceil(crop.width)*Math.ceil(crop.height);
       }
       a.culledTiles++;a.culledObjects+=sliced.culled;a.savedChars+=sliced.savedChars;
     }
     }
     stats.xmlChars+=xml.length;
     if(sliced){stats.sliced++;stats.groupsKept+=sliced.kept;stats.groupsTotal+=sliced.total;}
     else stats.legacy++;
     this.ownedSources.add(image);
     this.cacheMisses++;
     const entry={image,signature,revision,usedFrame:this.frameNumber,svg,
       bytes:crop?Math.ceil(crop.width)*Math.ceil(crop.height)*4:
         Math.max(1,image.naturalWidth||image.width)*Math.max(1,image.naturalHeight||image.height)*4};
     if(key){
       if(cached){this.tileBytes-=cached.bytes;this.retireRaster(cached.image);}
       this.tileCache.set(key,entry);this.tileBytes+=entry.bytes;
     }else{
       if(cached){this.smallSvgBytes-=cached.bytes;this.smallSvgEntries.delete(cached);this.retireRaster(cached.image);}
       this.svgCache.set(svg,entry);this.smallSvgEntries.add(entry);this.smallSvgBytes+=entry.bytes;
     }
     return image;
   }
   // Keep frequently changing velocity/blur/camera variants bounded; dispose
   // only after render so the previous/current frame never references a dead texture.
   async effectTile(cache,key,xml,pad){
     let entry=cache.get(key);
     if(entry){entry.usedFrame=this.frameNumber;return entry;}
     const image=await svgImage(xml);
     entry={image,pad,usedFrame:this.frameNumber,bytes:Math.max(1,image.naturalWidth||image.width||1)*Math.max(1,image.naturalHeight||image.height||1)*4,cache,key};
     this.ownedSources.add(image);cache.set(key,entry);this.effectCache.set(entry,entry);this.effectBytes+=entry.bytes;
     return entry;
   }
   pruneEffects(){
     if(this.effectBytes<=MAX_EFFECT_BYTES&&this.effectCache.size<=MAX_EFFECT_ENTRIES)return;
     const candidates=[...this.effectCache.values()].filter(e=>e.usedFrame!==this.frameNumber).sort((a,b)=>a.usedFrame-b.usedFrame);
     for(const entry of candidates){
       if(this.effectBytes<=MAX_EFFECT_BYTES&&this.effectCache.size<=MAX_EFFECT_ENTRIES)break;
       entry.cache.delete(entry.key);this.effectCache.delete(entry);this.effectBytes-=entry.bytes;
       if(entry.cache===this.headMasks){this.headStats.evictions++;this.headMaskBytes-=entry.bytes;}
       this.disposeRaster(entry.image);
     }
   }
   // Only compute normalized geometry once per DOM head + stable notation
   // style. Position, scale, blur, opacity and color are NOT geometry keys.
   headGeometry(head,rect,sx,sy,styleKey){
     let modes=this.headCache.get(head);if(!modes){modes=new Map();this.headCache.set(head,modes);}
     const cached=modes.get(styleKey);if(cached)return cached;
     const selector='path,ellipse,circle,use,rect,polygon,polyline,line';
     const glyphs=head.matches(selector)?[head]:[...head.querySelectorAll(selector)];
     if(!glyphs.length)return null;
     const width=HEAD_WIDTH,height=Math.max(1,headRound(HEAD_WIDTH*rect.height/rect.width));
     const kx=width/rect.width,ky=height/rect.height,raw=rect.raw;
     const serializer=new XMLSerializer(),parts=[];
     const paint=['fill','fill-opacity','fill-rule','stroke','stroke-opacity','stroke-width','stroke-linecap','stroke-linejoin','stroke-miterlimit','stroke-dasharray','stroke-dashoffset','paint-order','vector-effect'];
     for(const glyph of glyphs){
       const matrix=glyph.getScreenCTM?.(),style=getComputedStyle(glyph);
       if(!matrix||style.display==='none'||style.visibility==='hidden')continue;
       const clone=glyph.cloneNode(true);
       clone.removeAttribute('transform');clone.removeAttribute('style');clone.removeAttribute('class');clone.removeAttribute('id');
       for(const attr of paint){let value=style.getPropertyValue(attr);if(!value)continue;
         if(attr==='fill'||attr==='stroke')value=value==='none'?'none':'#ffffff';
         clone.setAttribute(attr,value);
       }
       let opacity=1;
       for(let node=glyph;node&&node!==head;node=node.parentElement){const v=Number(getComputedStyle(node).opacity);if(Number.isFinite(v))opacity*=v;}
       clone.setAttribute('opacity',String(opacity));
       let ox=0,oy=0;
       if(glyph.localName==='path'){
         const normalized=normalizePath(glyph.getAttribute('d'));
         if(normalized){clone.setAttribute('d',normalized.d);ox=normalized.x;oy=normalized.y;}
       }else if(glyph.localName==='ellipse'||glyph.localName==='circle'||glyph.localName==='rect'){
         const [ax,ay]=glyph.localName==='rect'?['x','y']:['cx','cy'];
         ox=Number(glyph.getAttribute(ax)||0);oy=Number(glyph.getAttribute(ay)||0);
         if(Number.isFinite(ox)&&Number.isFinite(oy)){clone.setAttribute(ax,'0');clone.setAttribute(ay,'0');}else{ox=0;oy=0;}
       }
       const m=[matrix.a*sx*kx,matrix.b*sy*ky,matrix.c*sx*kx,matrix.d*sy*ky,
         (matrix.e+matrix.a*ox+matrix.c*oy-raw.left)*sx*kx,(matrix.f+matrix.b*ox+matrix.d*oy-raw.top)*sy*ky].map(headRound);
       parts.push(`<g transform="matrix(${m.join(' ')})">${serializer.serializeToString(clone)}</g>`);
     }
     if(!parts.length)return null;
     const defs=glyphs.some(g=>g.localName==='use')?[...head.ownerSVGElement.querySelectorAll('defs')].map(el=>serializer.serializeToString(el)).join(''):'';
     const content=parts.join('');
     const geometry={width,height,content,defs,key:[width,height,defs,content].join('|')};
     // Maximum three active modes per DOM head (glowing/minimal/moving),
     // and a small bound if a caller changes notation styles repeatedly.
     if(modes.size>=6)modes.delete(modes.keys().next().value);
     modes.set(styleKey,geometry);this.headStats.geometryBuilds++;return geometry;
   }
   async getHead(head,color,blur,rect,sx,sy,styleKey='',style=null){
     if(!(rect.width>0&&rect.height>0))return null;
     this.headStats.requests++;
     const geometry=this.headGeometry(head,rect,sx,sy,styleKey);
     if(!geometry)return null;
     const {width,height,content,defs}=geometry;
     // Quantize only the blur in normalized mask pixels (typically a fraction
     // of an output pixel). Never include live color, scale or translation.
     const radius=headBlur(blur*width/rect.width),pad=Math.ceil(radius*3+3);
     const key=geometry.key+'|'+radius;
     let tile=this.headMasks.get(key);
     if(tile){tile.usedFrame=this.frameNumber;this.headStats.hits++;}
     else{
       const filter=radius?`<defs><filter id="scoremotion-head-halo" x="${-pad}" y="${-pad}" width="${width+2*pad}" height="${height+2*pad}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceAlpha" stdDeviation="${radius}" result="soft"/><feFlood flood-color="#ffffff" result="white"/><feComposite in="white" in2="soft" operator="in" result="halo"/><feMerge><feMergeNode in="halo"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`:'';
       // SourceAlpha is black; flood white before combining with the white
       // silhouette. The sprite tint applies the actual live note color.

       const xml=`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${Math.ceil(width+2*pad)}" height="${Math.ceil(height+2*pad)}" viewBox="${-pad} ${-pad} ${width+2*pad} ${height+2*pad}" preserveAspectRatio="none">${defs}${filter}<g ${radius?'filter="url(#scoremotion-head-halo)"':''}>${content}</g></svg>`;
       tile=await this.effectTile(this.headMasks,key,xml,pad);tile.width=width;tile.height=height;this.headStats.decodes++;this.headMaskBytes+=tile.bytes;
     }
     const opacity=Number((style||getComputedStyle(head)).opacity);
     return {tile,image:tile.image,pad:tile.pad,width,height,color,alpha:Number.isFinite(opacity)?Math.min(1,Math.max(0,opacity)):1};
   }
   // Several simultaneous notes may use one mask. Use one texture plus a
   // separate reusable Sprite for every occurrence, not ensureSprite(image).
   placeHead(result,rect,group){
     const {image,color,alpha}=result;
     let pool=this.headPools.get(image);
     if(!pool){pool={texture:this.PIXI.Texture.from(image),sprites:[],used:0,frame:-1};this.headPools.set(image,pool);}
     if(pool.frame!==this.frameNumber){pool.frame=this.frameNumber;pool.used=0;}
     let sprite=pool.sprites[pool.used];if(!sprite){sprite=new this.PIXI.Sprite(pool.texture);pool.sprites.push(sprite);}pool.used++;
     const box=headBox(rect,result);
     sprite.x=box.x;sprite.y=box.y;sprite.width=box.width;sprite.height=box.height;
     sprite.tint=this.tint(color);sprite.alpha=alpha;sprite.blendMode='normal';group.addChild(sprite);this.placed.push(sprite);
   }
   destroyHeadPool(pool){
     for(const sprite of pool.sprites)if(!sprite.destroyed)sprite.destroy();
     this.clearHeadTints(pool.texture,0);pool.texture.destroy(true);
   }
   clearHeadTints(texture,limit){
     // Pixi 8.23 Canvas renderer caches tint canvases by RGB on Texture.
     // GPU uses native sprite tint, so this is a no-op there. Keep exact
     // colors for the current frame, bound retained canvases AFTER rendering.
     const cache=texture.tintCache;if(!cache)return;
     const keys=Object.keys(cache);
     for(let i=0;i<keys.length-limit;i++){
       const item=cache[keys[i]];delete cache[keys[i]];
       if(typeof HTMLCanvasElement!=='undefined'&&item instanceof HTMLCanvasElement){item.width=0;item.height=0;}
       this.headStats.tintEvictions++;
     }
   }
   pruneHeadTints(){
     if(this.app.renderer.gl)return;
     // Bound the total retained canvas tint pixels as well as per-texture
     // color count; no tint allocations persist unbounded across a song.
     let remaining=8*1024*1024;
     for(const [image,pool] of this.headPools){
       const bytes=Math.max(1,image.naturalWidth||image.width||1)*Math.max(1,image.naturalHeight||image.height||1)*4;
       const limit=Math.min(HEAD_TINT_LIMIT,Math.floor(remaining/bytes));
       this.clearHeadTints(pool.texture,limit);
       remaining-=Object.keys(pool.texture.tintCache||{}).length*bytes;
     }
   }
   // CSS atmosphere lives between the photo (z=0) and keyboard (z=3).
   // Use two reusable GPU-tinted radial sprites rather than a full-frame
   // Canvas2D copy or a new full-resolution texture on every animation frame.
   async getAtmosphereTiles(){
     if(!this.atmosphereTiles){
       const xml=`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><defs><radialGradient id="atmosphere" cx="50%" cy="50%" r="50%"><stop stop-color="#ffffff" stop-opacity="1"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient></defs><rect width="256" height="256" fill="url(#atmosphere)"/></svg>`;
       // Two different Image objects: place() reuses one Sprite per source.
       this.atmosphereTiles=Promise.all([svgImage(xml),svgImage(xml)]);
       this.atmosphereTiles.then(images=>{for(const image of images)this.ownedSources.add(image);});
     }
     return this.atmosphereTiles;
   }
   async placeAtmosphere(stage,time,width,height){
     const element=stage.layer?.atmosphere||stage.viewport.querySelector('.studio-atmosphere');
     if(!element||stage.settings.scene.minimalMode)return;
     const style=getComputedStyle(element);
     if(style.display==='none'||style.visibility==='hidden'||style.backgroundImage==='none')return;
     const opacity=Math.max(0,Math.min(1,Number(style.opacity)||0));
     if(opacity<=0)return;
     const scene=stage.settings.scene;
     const color=scene.animateBackground?root.ScoreStudio.frame(scene,time).glow:stage.follower.colors().glow;
     const tiles=await this.getAtmosphereTiles();
     const positions=[...String(style.backgroundImage).matchAll(/at\s+([\d.]+)%\s+([\d.]+)%/g)];
     const centers=[[25+Math.sin(time*.09)*17,18,.207843],[85,87,.133333]];
     positions.slice(0,2).forEach((m,i)=>{centers[i][0]=Number(m[1]);centers[i][1]=Number(m[2]);});
     centers.forEach(([x,y,alpha],i)=>{
       const cx=width*x/100,cy=height*y/100;
       // Approximate CSS elliptical farthest-corner gradient at its 58/60% stop.
       const stop=i===0?.58:.60;
       const rx=Math.max(cx,width-cx)*Math.SQRT2*stop;
       const ry=Math.max(cy,height-cy)*Math.SQRT2*stop;
       this.place(tiles[i],{x:cx-rx,y:cy-ry,width:2*rx,height:2*ry},this.root,opacity*alpha);
       const sprite=this.spriteCache.get(tiles[i]);
       sprite.tint=this.tint(color);
       // Canvas fallback has a known screen-state leak in this Pixi release.
       // For an opaque solid background, screen is exactly a normal alpha
       // blend towards screen(background, glow). No blend-state mutation.
       if(!this.photo){
         const bg=this.tint(stage.follower?.bgLayer?.style.backgroundColor||stage.settings.effects.paper);
         const channel=shift=>255-Math.round((255-((bg>>shift)&255))*(255-((sprite.tint>>shift)&255))/255);
         sprite.tint=(channel(16)<<16)|(channel(8)<<8)|channel(0);
       }else if(this.app.renderer.gl)sprite.blendMode='screen';
       // With a photo and Canvas fallback, use a normal low-opacity gradient.

     });
   }
   // CSS cursor is a rounded, glowing rectangle with 72% element opacity.
   // Render it as an SVG filter sprite, preserving the computed blur in video pixels.
   async getCursor(color,width,height,blurPx,radiusPx){
     const w=Math.max(1,Math.ceil(width)),h=Math.max(1,Math.ceil(height));
     const blur=Math.max(0,Math.min(64,Math.round(blurPx)));
     const r=Math.max(0,Math.round(radiusPx));
     const key=[color,w,h,blur,r].join('|');
     const cached=this.cursorCache.get(key);
     if(cached){cached.usedFrame=this.frameNumber;return cached;}

     const pad=blur?Math.ceil(blur*2+2):1;
     const shadow=blur?`<rect x="${pad}" y="${pad}" width="${w}" height="${h}" rx="${r}" fill="${esc(color)}" filter="url(#cursor-soft)"/>`:'';
     const defs=blur?`<defs><filter id="cursor-soft" x="-500%" y="-500%" width="1100%" height="1100%"><feGaussianBlur stdDeviation="${(blur*.5).toFixed(2)}"/></filter></defs>`:'';
     const xml=`<svg xmlns="http://www.w3.org/2000/svg" width="${w+2*pad}" height="${h+2*pad}" viewBox="0 0 ${w+2*pad} ${h+2*pad}">${defs}${shadow}<rect x="${pad}" y="${pad}" width="${w}" height="${h}" rx="${r}" fill="${esc(color)}"/></svg>`;
     return this.effectTile(this.cursorCache,key,xml,pad);
   }
   async getTitle(text,style,width,height){
     const key=[text,style.color,style.fontSize,style.fontFamily,style.fontWeight,
       style.letterSpacing,style.textShadow,Math.ceil(width),Math.ceil(height)].join('|');
     const cached=this.titleCache.get(key);
     if(cached){cached.usedFrame=this.frameNumber;return cached;}

     const w=Math.max(1,Math.ceil(width)),h=Math.max(1,Math.ceil(height));
     const fontSize=Math.max(1,parseFloat(style.fontSize)||18);
     // Text shadow is inherited by .studio-title/.studio-artist/.studio-credit.
     // The previous SVG replacement dropped it and clipped any outward glow.
     const numbers=String(style.textShadow||'').match(/(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px/);
     const dx=numbers?Number(numbers[1]):0,dy=numbers?Number(numbers[2]):0,
       blur=numbers?Number(numbers[3]):0;
     const pad=blur?Math.ceil(blur*3+Math.max(Math.abs(dx),Math.abs(dy))+2):1;
     const rawColor=String(style.textShadow||'').match(/rgba?\([^)]*\)|#[0-9a-f]{3,8}/i)?.[0]||'#000000';
     const colorParts=rawColor.match(/^rgba?\(\s*(\d+)[, ]+\s*(\d+)[, ]+\s*(\d+)(?:[, /]+\s*([\d.]+))?/i);
     const shadowColor=colorParts?`rgb(${colorParts[1]},${colorParts[2]},${colorParts[3]})`:rawColor;
     const shadowAlpha=colorParts&&colorParts[4]?Math.max(0,Math.min(1,Number(colorParts[4]))):1;
     const defs=blur?`<defs><filter id="title-shadow" x="-200%" y="-200%" width="500%" height="500%"><feDropShadow dx="${dx}" dy="${dy}" stdDeviation="${(blur/2).toFixed(2)}" flood-color="${esc(shadowColor)}" flood-opacity="${shadowAlpha}"/></filter></defs>`:'';
     const x=w/2+pad,y=Math.min(h,Math.ceil(fontSize*1.12))+pad;
     const xml=`<svg xmlns="http://www.w3.org/2000/svg" width="${w+2*pad}" height="${h+2*pad}" viewBox="0 0 ${w+2*pad} ${h+2*pad}">${defs}<text x="${x}" y="${y}" text-anchor="middle" fill="${esc(style.color)}" font-size="${fontSize}" font-weight="${esc(style.fontWeight)}" font-family="${esc(style.fontFamily)}" letter-spacing="${esc(style.letterSpacing||'normal')}" ${blur?'filter="url(#title-shadow)"':''}>${esc(text)}</text></svg>`;
     return this.effectTile(this.titleCache,key,xml,pad);
   }
   async compose(time){
     const stage=this.stage,settings=stage.settings,w=settings.width,h=settings.height;
     const impact=root.ScoreImpactShakeV20531;
     if(impact){impact.clear(stage.viewport);impact.applyGpu(this.root,impact.identity,w,h);}
     const t0=performance.now(),metrics={backgroundMs:0,pianoMs:0,scoreMs:0,effectsMs:0,svgDecodeMs:0,svgDecodes:0,
       tileCacheHits:0,tileCacheBytes:0,visibleTiles:0};
     this.frameNumber++;this.cacheHits=0;this.cacheMisses=0;this.prefetchCandidates=[];
     if(this.app.renderer.width!==w||this.app.renderer.height!==h)this.app.renderer.resize(w,h);
     this.root.removeChildren();this.scoreGroup.removeChildren();this.drawOverlayGroup.removeChildren();
     this.drawMask.clear();this.placed.length=0;
     const base=stage.viewport.getBoundingClientRect(),sx=w/Math.max(1,base.width),sy=h/Math.max(1,base.height);
     const bg=stage.follower?.bgLayer?.style.backgroundColor||settings.effects.paper;
     this.background.clear().rect(0,0,w,h).fill(this.tint(bg));
     this.root.addChild(this.background);
     const photo=await this.getPhoto(settings.effects.backgroundUrl);
     if(photo){const fit=settings.effects.backgroundFit==='contain'?Math.min(w/photo.width,h/photo.height):Math.max(w/photo.width,h/photo.height),
       dw=photo.width*fit,dh=photo.height*fit;
       this.place(photo,{x:(w-dw)*settings.effects.backgroundPositionX/100,
         y:(h-dh)*settings.effects.backgroundPositionY/100,width:dw,height:dh},this.root,settings.effects.backgroundOpacity);
     }
     await this.placeAtmosphere(stage,time,w,h);
     metrics.backgroundMs=performance.now()-t0;
     const pianoStart=performance.now();
     const allVisibleCanvases=[...stage.viewport.querySelectorAll('canvas')].filter(canvas=>
       canvas.width&&canvas.height&&getComputedStyle(canvas).display!=='none'&&getComputedStyle(canvas).visibility!=='hidden');
     const visibleCanvas=kind=>allVisibleCanvases.filter(kind);
     const addCanvas=(canvas,group=this.root)=>this.place(canvas,this.rectOf(canvas,base,sx,sy),group);
     const piano=visibleCanvas(c=>/piano-fall-canvas|piano-three-canvas|piano-dynamic-canvas|score-pixi-piano/.test(c.className));
     piano.sort((a,b)=>(parseInt(getComputedStyle(a).zIndex)||0)-(parseInt(getComputedStyle(b).zIndex)||0));
     const dynamic=stage.piano?.dynamic?.canvas;
     if(dynamic&&stage.piano?.settings?.enabled!==false&&!settings.effects.minimalMode&&!piano.includes(dynamic)){
       throw Error('Keyboard Dynamic FX canvas is hidden or missing. Export stopped before encoding an incomplete video.');
     }
     // Dynamic FX is defined in the *full video stage* coordinate system. A
     // DOMRect reflects preview transforms and may not match its WebGL drawing
     // buffer while exporting. Do not crop/offset the output by that DOMRect.
     // The older Three.js keyboard is a bottom-anchored subcanvas and must
     // retain its existing measured rectangle.
     for(const canvas of piano){
       const fullStage=canvas.classList.contains('piano-dynamic-canvas')&&canvas.parentElement===stage.viewport;
       if(fullStage){
         if(canvas.width!==w||canvas.height!==h){
           throw Error(`Keyboard WebGL size mismatch: ${canvas.width}×${canvas.height} versus export ${w}×${h}. Check stage preview geometry before MP4 export.`);
         }
         // Mirror the dynamic WebGL keyboard onto a 2D canvas before it is
         // sampled by the compositor. This avoids cross-WebGL texture upload
         // regressions observed in some 720p exports while preserving the
         // exact stage-space pixels for the encoder.
         const mirrored=this.mirrorCanvas(canvas);
         this.place(mirrored,pianoLayerBox(canvas,stage.viewport,w,h,null));
       }else this.place(canvas,pianoLayerBox(canvas,stage.viewport,w,h,this.rectOf(canvas,base,sx,sy)));
     }
     // Exposed live in the progress record, so a faulty export can be
     // diagnosed immediately without finishing a multi-minute video.
     if(this.frameNumber===1){
       metrics.pianoLayerInfo=piano.map(canvas=>({type:canvas.className,
         canvas:[canvas.width,canvas.height],client:[canvas.clientWidth,canvas.clientHeight],
         rect:(()=>{const r=this.rectOf(canvas,base,sx,sy);return [r.x,r.y,r.width,r.height].map(v=>Math.round(v*100)/100);})(),
         fullStage:canvas.classList.contains('piano-dynamic-canvas')&&canvas.parentElement===stage.viewport}));
       const camera=stage.piano?.dynamic?.renderer?.lastCamera;
       if(camera)metrics.keyboardCamera={strikeY:camera.strikeScreenY,frontY:camera.frontScreenY,
         visibleWidth:camera.visibleWidth,focusX:camera.focusX};
     }
     metrics.pianoMs=performance.now()-pianoStart;
     const scoreStart=performance.now();
     if(settings.scoreVisible&&stage.meta.has_score!==false){
       const region=this.rectOf(stage.scoreWindow,base,sx,sy),crop=settings.scoreRegion.cropTopPercent/100;
       this.scoreMask.clear().rect(region.x,region.y+region.height*crop,region.width,region.height*(1-crop)).fill(0xffffff);
       this.scoreGroup.mask=this.scoreMask;
       this.panel.clear().rect(region.x,region.y,region.width,region.height)
         .fill({color:this.tint(settings.scoreRegion.panelColor),alpha:settings.scoreRegion.panelOpacity});
       this.scoreGroup.addChild(this.panel);
       const drawEnabled=Boolean(settings.effects.drawScore&&!stage.follower?.scoreEditorDrawingPreview&&stage.follower?.drawSystems?.length);
       for(const svg of stage.scoreWindow.querySelectorAll('svg')){
         const r=svg.getBoundingClientRect(),regionRect=stage.scoreWindow.getBoundingClientRect();
         if(r.bottom<=regionRect.top||r.top>=regionRect.bottom||r.right<=regionRect.left||r.left>=regionRect.right)continue;
         const gl=this.app.renderer.gl,maxTexture=gl?.getParameter(gl.MAX_TEXTURE_SIZE)||8192;
         const width=Number(svg.getAttribute('width'))||r.width,height=Number(svg.getAttribute('height'))||r.height;
         const fullPxWidth=r.width*sx,fullPxHeight=r.height*sy;
         const oversized=width>maxTexture||height>maxTexture||fullPxWidth>maxTexture||fullPxHeight>maxTexture;
         const isDrawMask=drawEnabled;
         const raster=async(crop,logicalKey,box)=>{
           const draw=async(variant,group)=>{
             const before=performance.now(),misses=this.cacheMisses;
             const image=await this.getSvg(svg,stage,this.css,crop,logicalKey,variant);
             if(this.cacheMisses>misses){metrics.svgDecodes++;metrics.svgDecodeMs+=performance.now()-before;}
             this.place(image,box,group);
           };
           if(isDrawMask){
             // Neither raster depends on drawRevision. Only the inexpensive
             // GPU rectangle mask moves as new music symbols are revealed.
             await draw('staff',this.scoreGroup);
             await draw('full',this.drawOverlayGroup);
           }else await draw('live',this.scoreGroup);
         };
         const visible={left:Math.max(r.left,regionRect.left),top:Math.max(r.top,regionRect.top),
           right:Math.min(r.right,regionRect.right),bottom:Math.min(r.bottom,regionRect.bottom)};
         const follower=stage.follower;
         const zoomMode=(['continuous-points','points'].includes(follower?.cameraMode)&&follower?.cameraPoints?.length>0)
           ||(follower?.cameraMode==='dynamic'&&follower?.cameraAccents?.length>0);
         const stageScaleX=stage.viewport.clientWidth>0?w/stage.viewport.clientWidth:sx;
         const stageScaleY=stage.viewport.clientHeight>0?h/stage.viewport.clientHeight:sy;
         // Only OSMD score SVGs inside the transformed container use this grid.
         // svg.clientWidth/Height are pre-transform stage CSS pixels, so convert
         // with stageScaleX/Y (output/stage) instead of sx/sy (which includes
         // preview/batch iframe CSS downscaling).
         const stable=zoomMode&&follower.container?.contains(svg)?cameraTiles(svg,r,visible,stageScaleX,stageScaleY,maxTexture):null;
         if(stable){
           if(stable.length)this.trackSvgGrid1666(svg,'camera',stable[0].key.split(':').slice(0,6).join(':'),r,stageScaleX,stageScaleY);
           if(this.prefetchEnabled&&!settings.effects.drawScore&&stable.length&&this.frameNumber%8===1){
             // One adjacent canonical column, not an extra stage.seek or render.
             const edge=Math.max(...stable.map(t=>t.rect.left+t.rect.width));
             const next=cameraTiles(svg,r,{left:edge+.001,right:edge+.002,top:visible.top,bottom:visible.bottom},stageScaleX,stageScaleY,maxTexture)||[];
             this.prefetchCandidates.push(...next.slice(0,8).map(tile=>({svg,tile})));
           }
           metrics.visibleTiles+=stable.length;
           if(this.svg165)await this.prefetchVisible165(stable,svg,stage,r,sx,sy,isDrawMask,metrics,true);
           else if(this.parallelDecodeDefault)await this.prefetchVisibleDefault(stable,svg,stage,r,sx,sy,isDrawMask,metrics,true);
           for(const tile of stable){const d=tile.rect;
             await raster(tile.crop,tile.key,{x:(d.left-base.left)*sx,y:(d.top-base.top)*sy,width:d.width*sx,height:d.height*sy});
           }
         }else if(oversized){
           this.trackSvgGrid1666(svg,'oversized',`${fullPxWidth.toFixed(2)}:${fullPxHeight.toFixed(2)}:${Math.min(TILE_PX,maxTexture)}`,r,sx,sy);
           const tiles=tileRange(r,visible,sx,sy,Math.min(TILE_PX,maxTexture));
           metrics.visibleTiles+=tiles.length;
           if(this.svg165)await this.prefetchVisible165(tiles,svg,stage,r,sx,sy,isDrawMask,metrics);
           else if(this.parallelDecodeDefault)await this.prefetchVisibleDefault(tiles,svg,stage,r,sx,sy,isDrawMask,metrics);
           for(const tile of tiles){
             const crop={full:r,visible:tile.visible,width:Math.ceil(tile.width),height:Math.ceil(tile.height)};
             const box={x:(tile.visible.left-base.left)*sx,y:(tile.visible.top-base.top)*sy,
               width:tile.width,height:tile.height};
             await raster(crop,`${tile.ix}:${tile.iy}:${tile.width.toFixed(2)}:${tile.height.toFixed(2)}:${fullPxWidth.toFixed(2)}:${fullPxHeight.toFixed(2)}`,box);
           }
         }else{
           this.trackSvgGrid1666(svg,'whole',`${width}:${height}`,r,sx,sy);
           await raster(null,'whole',this.rectOf(svg,base,sx,sy));
         }
       }
       if(drawEnabled&&this.drawOverlayGroup.children.length){
         // Staff lines remain visible all the time. The symbol layer is
         // revealed up to the live score cursor position for the active row,
         // and fully for completed rows. This avoids notes/slurs/beams
         // appearing ahead of the cursor when a glyph bbox is wider than its
         // attack-time point.
         const rect=stage.scoreWindow.getBoundingClientRect();
         const containerRect=stage.follower.container.getBoundingClientRect();
         const viewportScale=base.width/Math.max(1,stage.viewport.clientWidth);
         const rows=[...stage.follower.drawSystems].sort((a,b)=>a.y-b.y);
         const center=row=>containerRect.top+row.y*viewportScale;
         const left=(rect.left-base.left)*sx;
         const fullRight=(rect.right-base.left)*sx;
         for(let i=0;i<rows.length;i++){
           const row=rows[i];
           const revealRight=Number.isFinite(row.revealRight)?row.revealRight:(row.minLeft??0)-1;
           const cutoff=containerRect.left+revealRight*viewportScale;
           const right=Math.min(fullRight,Math.max(left,(cutoff-base.left)*sx));
           const top=i===0?rect.top:(center(rows[i-1])+center(row))*.5;
           const bottom=i===rows.length-1?rect.bottom:(center(row)+center(rows[i+1]))*.5;
           const x0=left,x1=Math.max(left,right);
           const y0=(Math.max(rect.top,top)-base.top)*sy;
           const y1=(Math.min(rect.bottom,bottom)-base.top)*sy;
           if(x1>x0&&y1>y0)this.drawMask.rect(x0,y0,x1-x0,y1-y0).fill(0xffffff);
         }
         this.scoreGroup.addChild(this.drawOverlayGroup,this.drawMask);
       }
       // True SVG notehead silhouettes, not bounding-box glow. These cached
       // glyph images replace the obsolete Canvas2D score-glow overlay.
       const seen=new Set();
       for(const item of stage.follower?.activeNodes||[]){
         const head=item.el;if(!head||seen.has(head))continue;seen.add(head);
         const glowing=head.classList.contains('score-glowing');
         const minimal=settings.effects.minimalMode&&head.classList.contains('score-minimal-active');
         const moving=item.motionEl?.classList?.contains('score-note-moving');
         if(!glowing&&!minimal&&!moving)continue;
         let style=null;
         let color=minimal?item.minimalColor:glowing?item.color:stage.follower.colors().ink;
         let blurPx=glowing?item.blurPx:0;
         if(!color||(glowing&&!Number.isFinite(blurPx))){
           style=getComputedStyle(head);
           if(!color)color=minimal?(style.getPropertyValue('--score-minimal-color').trim()||stage.follower.colors().accent):
             glowing?(style.getPropertyValue('--score-note-active').trim()||stage.follower.colors().glow):
               stage.follower.colors().ink;
           if(glowing&&!Number.isFinite(blurPx))blurPx=parseFloat(style.getPropertyValue('--score-glow-blur'))||3;
         }
         const rect=this.rectOf(head,base,sx,sy);
         const blur=glowing?blurPx*w/Math.max(1,stage.viewport.clientWidth):0;
         // Avoid building raster variants for notes outside the clipped region.
         const pad=Math.ceil(quantizeBlur(blur)*3+2);
         if(rect.x+rect.width+pad<region.x||rect.x-pad>region.x+region.width||rect.y+rect.height+pad<region.y||rect.y-pad>region.y+region.height)continue;
         const headStyle=style||(!head.style?.opacity&&!head.getAttribute?.('opacity')?{opacity:1}:null);
         const headTile=await this.getHead(head,color,blur,rect,sx,sy,[settings.scene.notationStyle,glowing,minimal,moving&&!glowing&&!minimal].join('|'),headStyle);
         if(headTile)this.placeHead(headTile,rect,this.scoreGroup);
       }
       // The cursor is in #osmdContainer (score-scroll z=1), so its CSS
       // box-shadow is below the score Pixi canvas (z=2), not above it.
       const cursor=stage.follower?.playbackCursor;
       if(cursor&&!cursor.hidden&&getComputedStyle(cursor).display!=='none'){
         const box=this.rectOf(cursor,base,sx,sy),style=getComputedStyle(cursor);
         const scale=w/Math.max(1,stage.viewport.clientWidth);
         const glow=settings.effects.minimalMode?0:(parseFloat(style.getPropertyValue('--playback-cursor-glow'))||7)*scale;
         const radius=(parseFloat(style.borderTopLeftRadius)||3)*scale;
         const tile=await this.getCursor(style.backgroundColor||settings.effects.cursor,
           box.width,box.height,glow,radius);
         this.place(tile.image,paddedBox(box,tile.pad),
           this.scoreGroup,Number.isFinite(Number(style.opacity))?Number(style.opacity):.72);
       }
       // Pixi score bloom sits above OSMD engraving and its playback cursor.
       // IMPORTANT: this is an independently rendered WebGL canvas. Importing
       // it directly as a Pixi Texture can lose its low-alpha, wide elliptical
       // halo in the second WebGL context (or retain stale GPU pixels).
       // Mirror its *actual* premultiplied output through a persistent 2D
       // canvas first, exactly as we already do for the dynamic piano GPU.
       // No halo is synthesized: the same preview bloom is transferred.
       const scoreEffects=visibleCanvas(c=>c.classList.contains('score-pixi-score'));
       for(const canvas of scoreEffects){
         const mirrored=this.mirrorCanvas(canvas);
         this.place(mirrored,this.rectOf(canvas,base,sx,sy),this.scoreGroup);
       }
       if(this.frameNumber===1){
         metrics.scoreGlowTransferInfo={
           canvases:scoreEffects.length,
           mode:'live-score-pixi-canvas-to-persistent-2d-mirror',
           rendererType:stage.scoreGpu?.app?.renderer?.type??null,
           // Pixi 8: WebGL=1, WebGPU=2, Canvas=4. Custom note shaders
           // in score-pixi-fx.js currently require WebGL.
           canvasSizes:scoreEffects.map(canvas=>[canvas.width,canvas.height]),
           layerBoxes:scoreEffects.map(canvas=>{
             const b=this.rectOf(canvas,base,sx,sy);
             return [b.x,b.y,b.width,b.height].map(n=>Math.round(n*100)/100);
           })
         };
       }
       this.root.addChild(this.scoreGroup,this.scoreMask);
     }
     metrics.scoreMs=performance.now()-scoreStart;
     const effectsStart=performance.now();
     // The preview's scene canvas is above the score (z=8), below titles.
     for(const canvas of visibleCanvas(c=>c.classList.contains('studio-fx-canvas')))addCanvas(canvas,this.root);
     const box=stage.viewport.querySelector('.studio-titles');
     if(box&&!box.hidden){const boxStyle=getComputedStyle(box);
       if(boxStyle.display!=='none'&&boxStyle.visibility!=='hidden')for(const title of box.children){
         if(!title.textContent||title.hidden)continue;
         const style=getComputedStyle(title),alpha=(Number(boxStyle.opacity)||0)*(Number(style.opacity)||0);
         if(alpha<=0||style.visibility==='hidden'||style.display==='none')continue;
         const rect=this.rectOf(title,base,sx,sy);
         const tile=await this.getTitle(title.textContent,style,rect.width,rect.height);
         this.place(tile.image,{x:rect.x-tile.pad,y:rect.y-tile.pad,width:Math.ceil(rect.width)+2*tile.pad,height:Math.ceil(rect.height)+2*tile.pad},this.root,alpha);
       }
     }
     if(impact)impact.applyGpu(this.root,impact.pose(stage,time),w,h);
     const renderStart=this.pipeline163?performance.now():0;
     if(this.gpuAudit1665Render)this.gpuAudit1665Render(()=>this.app.render());else this.app.render();
     if(this.pipeline163)this.pipeline163.renderMs+=performance.now()-renderStart;
     if(this.frameNumber===1&&stage.piano?.dynamic?.renderer?.gl){
       // First-frame probe samples *both* WebGL drawing buffers. It separates
       // a blank source keyboard from a texture-transfer/compositor failure.
       // Read only 15 pixels once: never stall the GPU for a full-frame dump.
       const pixelSamples=(gl,width,height)=>{
         const old=gl.getParameter(gl.FRAMEBUFFER_BINDING),out=[];
         try{
           gl.bindFramebuffer(gl.FRAMEBUFFER,null);
           for(const y of [.80,.85,.90])for(const x of [.20,.35,.50,.65,.80]){
             const rgba=new Uint8Array(4);
             gl.readPixels(Math.max(0,Math.min(width-1,Math.round(x*width))),
               Math.max(0,Math.min(height-1,Math.round((1-y)*height))),
               1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
             out.push([...rgba]);
           }
         }finally{gl.bindFramebuffer(gl.FRAMEBUFFER,old);}
         return out;
       };
       try{
         const src=stage.piano.dynamic.renderer.gl;
         const srcCanvas=stage.piano.dynamic.canvas;
         metrics.keyboardPixelProbe={
           coordinates:'5 x positions [20%,35%,50%,65%,80%] and 3 y positions [80%,85%,90%] (top-origin)',
           sourceCanvas:[srcCanvas.width,srcCanvas.height],
           outputCanvas:[this.canvas.width,this.canvas.height],
           source:pixelSamples(src,srcCanvas.width,srcCanvas.height),
           output:pixelSamples(this.app.renderer.gl,w,h)
         };
       }catch(error){metrics.keyboardPixelProbe={error:String(error?.message||error)};}
     }
     for(const image of this.retiredImages)this.disposeRaster(image);
     this.retiredImages.length=0;
     this.pruneTiles();this.pruneEffects();this.pruneHeadTints();
     metrics.headMaskStats={...this.headStats,entries:this.headMasks.size,pools:this.headPools.size,frame:this.frameNumber,maskBytes:this.headMaskBytes};
     root.__scoreMotionHeadMaskStats=metrics.headMaskStats;
     metrics.composerRendererType=this.app.renderer.type;metrics.composerWebGL=Boolean(this.app.renderer.gl);
     metrics.effectCacheBytes=this.effectBytes;metrics.effectCacheEntries=this.effectCache.size;
     metrics.tileCacheHits=Math.max(0,this.cacheHits-(metrics.svg165ExtraRequests||0));
     metrics.tileCacheBytes=this.tileBytes;
     metrics.svgSliceStats={...this.sliceStats};
     metrics.svgCacheBytes=this.smallSvgBytes;
     metrics.rasterCacheBytes=this.tileBytes+this.smallSvgBytes;
     metrics.effectsMs=performance.now()-effectsStart;
     return metrics;
   }
   async prepare(){this.css=await fetch('/static/stage.css').then(r=>{if(!r.ok)throw Error('Score CSS missing');return r.text();});return this;}
   drawSimple(frame){
     const impact=root.ScoreImpactShakeV20531;if(impact)impact.applyGpu(this.root,impact.identity,this.app.renderer.width,this.app.renderer.height);
     this.root.removeChildren();this.background.clear().rect(0,0,this.app.renderer.width,this.app.renderer.height).fill(0x0c1420);
     const w=this.app.renderer.width,h=this.app.renderer.height;
     this.background.rect((frame*7)%w,h*.25,25,h*.45).fill(0x68dced);
     for(let i=0;i<88;i++)this.background.rect(i*w/88,h-110,w/88-1,110).fill(i%12===1?0x151d2b:0xe7edf2);
     this.root.addChild(this.background);this.app.render();
   }
   close(){
     if(this.isClosed)return;
     this.isClosed=true;
     for(const key of this.prefetchPool.keys())this.dropPrefetch(key);
     this.prefetchCandidates.length=0;this.rasterSeen.clear();this.rasterEvicted.clear();
     const lifetime=root.__scoreMotionExportGpuStats;
     const cleanup={sprites:this.spriteCache.size,ownedSources:this.ownedSources.size,
       rasterEntries:this.tileCache.size+this.smallSvgEntries.size,
       rasterMiB:+((this.tileBytes+this.smallSvgBytes)/1048576).toFixed(2),
       startedAt:performance.now(),success:false};
     try{
       // removeChildren() during compose() leaves many reusable sprites detached.
       // Pixi's recursive app.destroy() cannot reach those detached objects.
       for(const entry of this.tileCache.values())this.disposeRaster(entry.image);
       this.tileCache.clear();this.tileBytes=0;
       for(const entry of this.smallSvgEntries)this.disposeRaster(entry.image);
       this.smallSvgEntries.clear();this.smallSvgBytes=0;
       for(const image of this.retiredImages)this.disposeRaster(image);
       this.retiredImages.length=0;
       for(const [source,sprite] of this.spriteCache){
         // Never destroy a TextureSource belonging to the live preview (piano
         // canvas, etc). Only private raster/bitmap/mirror sources are owned.
         if(!sprite.destroyed)sprite.destroy(this.ownedSources.has(source)
           ?{texture:true,textureSource:true}:undefined);
       }
       this.spriteCache.clear();
       for(const pool of this.headPools.values())this.destroyHeadPool(pool);
       this.headPools.clear();this.headMasks.clear();this.headMaskBytes=0;
       for(const source of this.ownedSources){
         source.close?.();
         // Reset only private mirror canvases, not live stage canvases.
         if(typeof HTMLCanvasElement!=='undefined'&&source instanceof HTMLCanvasElement){
           source.width=0;source.height=0;
         }
       }
       this.ownedSources.clear();
       this.sliceTemplates.clear();this.legacyTemplates?.clear();this.sliceOwner=null;this.sliceSettings=null;
       this.titleCache.clear();this.cursorCache.clear();this.effectCache.clear();this.effectBytes=0;this.atmosphereTiles=null;
       this.headCache=new WeakMap();this.svgCache=new WeakMap();this.canvasMirrors=new WeakMap();
       this.photo=null;this.photoKey='';this.placed.length=0;
       // Pixi v8: request explicit destruction of the *export-only* WebGL
       // context and GPU resources. The editor's WebGL contexts are separate.
       this.app.destroy(true,{children:true,texture:true,textureSource:true,context:true});
       cleanup.success=true;
     }finally{
       if(lifetime){
         lifetime.closed++;lifetime.active=Math.max(0,lifetime.active-1);
         lifetime.lastClosed={...cleanup,elapsedMs:+(performance.now()-cleanup.startedAt).toFixed(2)};
       }
     }
   }
 }
 async function createDiagnosticComposer(stage){
   const composer=await GPUComposer.create(stage,stage.settings.width,stage.settings.height);
   try{return await composer.prepare();}
   catch(error){composer.close();throw error;}
 }
 async function createSimpleComposer(width=1280,height=720){return GPUComposer.create(null,width,height);}

 root.ScoreGpuComposer={createDiagnosticComposer,createSimpleComposer,
   _test:{buildSliceTemplate,sliceXml,sanitizedSvg,applySvgCrop,cropGeometry,cameraTiles,CAMERA_RASTER_SCALE,tileRange,TILE_PX,MAX_TILE_BYTES,pianoLayerBox,GPUComposer,paddedBox,quantizeBlur,MAX_EFFECT_BYTES,MAX_EFFECT_ENTRIES,headBox,headBlur,normalizePath}};
})(window);
