/* ScoreMotion Engraving Style V1 — independent procedural SVG treatment.
 * Runs once on fresh OSMD geometry, before note and reveal coordinates are read.
 * No per-frame filters, extra SVG layers, external assets or random state. */
(function(root){
 'use strict';
 const profiles=Object.freeze({
  'ink-sketch':Object.freeze({line:.46,glyph:.30,weight:1.18,grain:0}),
  'chalk-sketch':Object.freeze({line:.76,glyph:.55,weight:1.30,grain:.16})
 });
 const isSketch=v=>Object.prototype.hasOwnProperty.call(profiles,v);
 const token=/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g;
 const simple=/^\s*M\s*([-+\d.eE]+)[ ,]+([-+\d.eE]+)\s*L\s*([-+\d.eE]+)[ ,]+([-+\d.eE]+)\s*$/;
 const round=x=>Math.round(x*1e6)/1e6;
 const wave=(i,phase)=>.68*Math.sin(i*2.13+phase)+.32*Math.sin(i*4.71-phase);
 function linePath(d,profile){
  const m=simple.exec(d);if(!m)return null;
  const [x,y,X,Y]=m.slice(1).map(Number);if(![x,y,X,Y].every(Number.isFinite))return null;
  const dx=X-x,dy=Y-y,len=Math.hypot(dx,dy);if(len<3)return null;
  const n=Math.max(2,Math.min(96,Math.ceil(len/12))),nx=-dy/len,ny=dx/len;
  const amplitude=Math.min(profile.line,len*.018);
  // Exact endpoints keep barlines, stems and beams connected. Each line is
  // perturbed in its own normal direction, not relative to viewport/time.
  let out=`M${x} ${y}`;
  for(let i=1;i<n;i++){
   const t=i/n,off=amplitude*wave(i,0.7)*Math.min(1,t*5,(1-t)*5);
   out+=`L${round(x+dx*t+nx*off)} ${round(y+dy*t+ny*off)}`;
  }
  return out+`L${X} ${Y}`;
 }
 function glyphPath(d,profile){
  // Only absolute VexFlow path syntax we can prove safe. Never edit arc
  // flags, relative commands or text. Preserve contour endpoints and alter
  // only Bezier controls, consistently for translated copies of a glyph.
  const ts=d.match(token)||[];if(ts[0]!=='M'||!/^M/.test(d)||/[a-zAHVST]/.test(d.replace(/[eE](?=[+-]?\d)/g,'')))return null;
  const sizes={M:2,L:2,C:6,Q:4,Z:0};let i=0,cmd='',k=0,changed=false;const out=[];
  while(i<ts.length){
   if(/^[A-Z]$/.test(ts[i])){cmd=ts[i++];out.push(cmd);if(cmd==='Z'){cmd='';continue;}}
   const n=sizes[cmd];if(!n||i+n>ts.length)return null;
   const v=ts.slice(i,i+n).map(Number);if(!v.every(Number.isFinite))return null;i+=n;
   if(cmd==='C'||cmd==='Q'){
    for(let j=0;j<n-2;j++)v[j]+=profile.glyph*wave(k++,1.3);
    changed=true;
   }
   // Keep full coordinate precision to preserve translation-normalized masks.
   out.push(...v);if(cmd==='M')cmd='L';
  }
  return changed?out.join(' '):null;
 }
 function apply(container,style){
  const profile=profiles[style];if(!isSketch(style)||!container?.querySelectorAll)return {lines:0,glyphs:0};
  let lines=0,glyphs=0;
  for(const path of container.querySelectorAll('svg path')){
   if(path.hasAttribute('data-engraving-sketch')||path.closest('defs,clipPath,mask,marker,pattern,symbol,filter'))continue;
   const group=path.parentElement;
   const directMeasure=(group?.classList.contains('vf-measure')||group?.classList.contains('vf-stave'))&&!path.closest('.vf-ledgers,.vf-stem,.vf-beam');
   const isStroke=path.getAttribute('fill')==='none'&&path.getAttribute('stroke')&&path.getAttribute('stroke')!=='none';
   const d=path.getAttribute('d')||'';
   if(isStroke&&(directMeasure||path.closest('.vf-ledgers,.vf-stem'))){
    const next=linePath(d,profile);if(!next)continue;
    // Preserve original staff classification before adding curvature. A
    // ledger or stem is never a staff line. Direct measure vertical lines
    // are excluded from the staff tag by the original orientation test.
    const m=simple.exec(d),dx=Number(m[3])-Number(m[1]),dy=Number(m[4])-Number(m[2]);
    if(directMeasure&&Math.abs(dx)>=6&&Math.abs(dy)<.01)path.setAttribute('data-engraving-staff','');
    path.setAttribute('d',next);
    const w=Number(path.getAttribute('stroke-width')||1);
    if(Number.isFinite(w)&&w>0)path.setAttribute('stroke-width',String(w*profile.weight));
    path.setAttribute('stroke-linecap','round');
    // A slight dry-stroke edge on long chalk staff strokes; preserve every
    // endpoint and do not interrupt the stems or ledger lines.
    if(profile.grain&&directMeasure&&Math.abs(dx)>32&&Math.abs(dy)<.01){
     path.setAttribute('stroke-linecap','butt');
     path.setAttribute('stroke-dasharray',`8 ${profile.grain} 4 ${profile.grain*1.5} 13 ${profile.grain}`);
    }
    path.setAttribute('data-engraving-sketch','stroke');lines++;
   }else if(path.closest('.vf-notehead,.vf-clef,.vf-rest,.vf-accidental,.vf-timesignature,.vf-keysignature')){
    const next=glyphPath(d,profile);if(!next)continue;
    path.setAttribute('d',next);path.setAttribute('data-engraving-sketch','glyph');glyphs++;
   }
  }
  return {lines,glyphs};
 }
 // V1.2: optional stroke overrides, relative to the chosen preset.
 const strokeDefaults=Object.freeze({staff:100,stem:100,beam:100,rough:0});
 function normalizeStrokes(v){
  const num=(key,min,max)=>{const raw=v?.[key];const n=raw==null||raw===''?NaN:Number(raw);return Number.isFinite(n)?Math.round(Math.max(min,Math.min(max,n))):strokeDefaults[key];};
  return {staff:num('staff',60,180),stem:num('stem',60,180),beam:num('beam',60,140),rough:num('rough',0,100)};
 }
 function strokeKey(v){const p=normalizeStrokes(v);return `${p.staff}:${p.stem}:${p.beam}:${p.rough}`;}
 // VexFlow beams are closed quadrilaterals with two vertical sides. Keep the
 // x positions and centerline, and scale the vertical thickness symmetrically.
 const pointPattern='([-+\\d.eE]+)[ ,]+([-+\\d.eE]+)';
 const beamPattern=new RegExp('^\\s*M\\s*'+pointPattern+'\\s*L\\s*'+pointPattern+'\\s*L\\s*'+pointPattern+'\\s*L\\s*'+pointPattern+'\\s*Z\\s*$');
 function beamPath(d,weight,rough){
  const m=beamPattern.exec(d);if(!m)return null;
  const [x0,y0,x1,y1,x2,y2,x3,y3]=m.slice(1).map(Number);
  if(![x0,y0,x1,y1,x2,y2,x3,y3].every(Number.isFinite)||Math.abs(x0-x1)>.001||Math.abs(x2-x3)>.001||Math.abs(x2-x0)<.1)return null;
  const h0=y1-y0,h1=y2-y3;if(h0*h1<=0||Math.abs(h0-h1)>.05||Math.abs(h0)<.2)return null;
  const cy0=(y0+y1)/2,cy1=(y2+y3)/2;
  const a=cy0-h0*weight/2,b=cy0+h0*weight/2,c=cy1+h1*weight/2,e=cy1-h1*weight/2;
  if(!rough)return `M${x0} ${a}L${x1} ${b}L${x2} ${c}L${x3} ${e}Z`;
  // Keep end edges stable; perturb opposite long edges together so beam
  // thickness stays constant and multi-beam gaps are not narrowed by noise.
  const n=Math.max(2,Math.min(96,Math.ceil(Math.abs(x2-x0)/12)));
  const amp=Math.min(.28*rough/100,Math.abs(h0)*weight*.08);
  const edge=(u,v,reverse)=>{let out='';for(let j=1;j<n;j++){const i=reverse?n-j:j,t=i/n,dy=amp*wave(i,.7)*Math.min(1,t*5,(1-t)*5);out+=`L${round(x0+(x2-x0)*t)} ${round(u+(v-u)*t+dy)}`;}return out;};
  return `M${x0} ${a}L${x1} ${b}${edge(b,c,false)}L${x2} ${c}L${x3} ${e}${edge(a,e,true)}Z`;
 }
 function applyStrokes(container,style,raw){
  const p=normalizeStrokes(raw);if(strokeKey(p)===strokeKey(strokeDefaults)||!container?.querySelectorAll)return {staff:0,stem:0,beam:0};
  const result={staff:0,stem:0,beam:0};
  for(const path of container.querySelectorAll('svg path')){
   if(path.hasAttribute('data-engraving-stroke-v12')||path.closest('defs,clipPath,mask,marker,pattern,symbol,filter'))continue;
   const d=path.getAttribute('d')||'';
   if(path.closest('.vf-beam')&&path.getAttribute('fill')!=='none'){
    if(p.beam===100&&!p.rough)continue;
    const next=beamPath(d,p.beam/100,p.rough);if(!next)continue;
    path.setAttribute('d',next);path.setAttribute('data-engraving-stroke-v12','beam');result.beam++;continue;
   }
   if(path.getAttribute('fill')!=='none'||!path.getAttribute('stroke')||path.getAttribute('stroke')==='none')continue;
   const m=simple.exec(d),isStem=!!path.closest('.vf-stem');
   const staff=path.hasAttribute('data-engraving-staff')||!!(m&&(path.parentElement?.classList.contains('vf-measure')||path.parentElement?.classList.contains('vf-stave'))&&!path.closest('.vf-ledgers,.vf-stem,.vf-beam')&&Math.abs(Number(m[3])-Number(m[1]))>=6&&Math.abs(Number(m[4])-Number(m[2]))<.01);
   const kind=isStem?'stem':staff?'staff':null;if(!kind||(p[kind]===100&&!p.rough))continue;
   // For an existing sketch use its original endpoints and preserve the preset
   // contribution when adding waviness. Do not alter noteheads or text.
   if(p.rough){
    const ends=m?m.slice(1).map(Number):(d.match(token)||[]).filter(t=>!/[a-zA-Z]/.test(t.replace(/[eE](?=[+-]?\d)/g,''))).map(Number);
    if(ends.length>=4&&ends.every(Number.isFinite)){
     const start=ends.slice(0,2),end=ends.slice(-2);
     const next=linePath(`M${start.join(' ')}L${end.join(' ')}`,{line:(profiles[style]?.line||0)+.85*p.rough/100});
     if(next)path.setAttribute('d',next);
    }
   }
   if(p[kind]!==100){
    // Inline width survives the compositor's SVG cloning and takes precedence
    // over existing preset selectors. Use actual preset CSS widths where set.
    const presetWidths={modern:{staff:.8,stem:1.75},jazz:{stem:1.9},manuscript:{staff:1.05,stem:1.3}};
    const w=presetWidths[style]?.[kind]??Number(path.getAttribute('stroke-width')||1);
    if(Number.isFinite(w)&&w>0){const width=String(round(w*p[kind]/100));path.setAttribute('stroke-width',width);path.style.setProperty('stroke-width',width);}
   }
   if(staff)path.setAttribute('data-engraving-staff','');
   path.setAttribute('data-engraving-stroke-v12',kind);result[kind]++;
  }
  return result;
 }
 // V1.3: small deterministic luminance tiles, shared per SVG. Mask only
 // bounded musical groups; never mask the entire long scrolling score.
 const materialDefaults=Object.freeze({kind:'none',strength:65});
 const materialKinds=new Set(['none','ink','pencil','chalk']);
 const materialProfiles=Object.freeze({ink:{density:.38,depth:.36,size:.66},pencil:{density:.76,depth:.70,size:.82},chalk:{density:.86,depth:.96,size:1.15}});
 function normalizeMaterial(v){
  const raw=v?.strength,n=raw==null||raw===''?NaN:Number(raw);
  return {kind:materialKinds.has(v?.kind)?v.kind:'none',strength:Number.isFinite(n)?Math.round(Math.max(0,Math.min(100,n))):65};
 }
 function materialKey(v){const p=normalizeMaterial(v);return `${p.kind}:${p.strength}`;}
 function materialTile(raw){
  const p=normalizeMaterial(raw),cfg=materialProfiles[p.kind];if(!cfg||!p.strength)return [];
  // A fixed integer PRNG gives reproducible grain in preview and in every
  // output tile. No per-note or per-frame random state. Quantized grayscale
  // paths keep the serialized SVG small (at most five grain paths).
  let seed=0x79546a32;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const levels=[[],[],[],[],[]];
  for(let y=0;y<24;y++)for(let x=0;x<24;x++){
   const a=rnd(),b=rnd(),c=rnd(),d=rnd();if(a>=cfg.density)continue;
   const level=Math.min(4,Math.floor(b*5)),w=Math.min(.98,cfg.size*(.35+c*.65)),h=Math.min(.98,cfg.size*(.30+d*.70));
   const xx=round(x+(1-w)*.5),yy=round(y+(1-h)*.5);
   levels[level].push(`M${xx} ${yy}h${round(w)}v${round(h)}h${round(-w)}Z`);
  }
  return levels.map((paths,i)=>({d:paths.join(''),gray:Math.round(255*(1-cfg.depth*p.strength/100*(i+1)/5))})).filter(x=>x.d);
 }
 let materialSequence=0;
 function applyMaterial(container,raw){
  const p=normalizeMaterial(raw),result={pages:0,groups:0,skipped:0};
  if(!container?.querySelectorAll)return result;
  // Permit direct restoration as well as normal fresh OSMD renders. Never
  // replace an existing mask owned by another subsystem.
  for(const svg of container.querySelectorAll('svg')){
   if(svg.getAttribute('data-engraving-material-v13')===materialKey(p))continue;
   for(const node of svg.querySelectorAll('[data-engraving-material-group]')){const id=node.getAttribute('data-engraving-material-group');if(node.getAttribute('mask')===`url(#${id})`)node.removeAttribute('mask');node.removeAttribute('data-engraving-material-group');}
   for(const defs of svg.querySelectorAll('defs[data-engraving-material-defs]'))defs.remove();
   svg.removeAttribute('data-engraving-material-v13');
   if(p.kind==='none'||!p.strength)continue;
   const groups=[...svg.querySelectorAll('g.vf-measure,g.vf-line,g.vf-curve,g.vf-connector,g.vf-brace')].filter(g=>!g.parentElement?.closest('g.vf-measure,g.vf-line,g.vf-curve,g.vf-connector,g.vf-brace,defs,clipPath,mask,pattern,filter'));
   const ns='http://www.w3.org/2000/svg',make=(tag,attrs={})=>{const el=svg.ownerDocument.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v));return el;};
   const prefix=`sm-material-${++materialSequence}`,patternId=prefix+'-grain',maskId=prefix+'-mask';
   const defs=make('defs',{'data-engraving-material-defs':''});
   const pattern=make('pattern',{id:patternId,patternUnits:'userSpaceOnUse',width:24,height:24});
   pattern.appendChild(make('rect',{width:24,height:24,fill:'#ffffff'}));
   for(const {d,gray} of materialTile(p)){const hex=gray.toString(16).padStart(2,'0');pattern.appendChild(make('path',{d,fill:'#'+hex.repeat(3)}));}
   defs.appendChild(pattern);
   // The mask region follows each group's bounding box dynamically, so edits
   // and movement do not use stale pixel bounds. The pattern is anchored in
   // score coordinates (not viewport or tile coordinates).
   const vb=svg.viewBox?.baseVal;
   const w=vb?.width||Number(svg.getAttribute('width'))||1,h=vb?.height||Number(svg.getAttribute('height'))||1;
   const x=vb?.x||0,y=vb?.y||0,pad=8192;
   const mask=make('mask',{id:maskId,maskUnits:'objectBoundingBox',maskContentUnits:'userSpaceOnUse',x:'-25%',y:'-100%',width:'150%',height:'300%','mask-type':'luminance'});
   mask.appendChild(make('rect',{x:x-pad,y:y-pad,width:w+2*pad,height:h+2*pad,fill:`url(#${patternId})`}));defs.appendChild(mask);
   svg.insertBefore(defs,svg.firstChild);
   for(const g of groups){
    if(g.hasAttribute('mask')||g.style.mask||g.style.maskImage){result.skipped++;continue;}
    // Prevent allocating enormous offscreen surfaces for unusually long
    // standalone curves or malformed groups; ordinary measures are bounded.
    let b;try{b=g.getBBox();}catch(_){result.skipped++;continue;}
    if(!(b.width>0&&b.height>0)||b.width>4096||b.height>1024||b.width*b.height>1048576){result.skipped++;continue;}
    g.setAttribute('mask',`url(#${maskId})`);g.setAttribute('data-engraving-material-group',maskId);result.groups++;
   }
   svg.setAttribute('data-engraving-material-v13',materialKey(p));result.pages++;
  }
  return result;
 }
 // V1.4: bounded, static score halo. Keep the original glyph as the core.
 // Filter only local groups, never the entire SVG (long scores can exceed 32k).
 function normalizeLuminous(raw){
  const value=(v,d,min,max)=>v==null||v===''||!Number.isFinite(Number(v))?d:Math.round(Math.max(min,Math.min(max,Number(v))));
  return {strength:value(raw?.strength,0,0,100),radius:value(raw?.radius,3,1,6)};
 }
 let luminousSequence=0;
 function applyLuminous(container,raw,color,zoom=.9){
  const p=normalizeLuminous(raw),result={pages:0,groups:0,skipped:0};
  if(!container?.querySelectorAll)return result;
  const tint=/^#[0-9a-f]{6}$/i.test(color||'')?color.toLowerCase():'#68ddfa';
  const sigma=Math.max(.5,Math.min(12,p.radius*(Number.isFinite(zoom)&&zoom>0?zoom/.9:1)));
  const key=`${p.strength}:${p.radius}:${tint}:${sigma.toFixed(3)}`;
  const groupSelector='g.vf-measure,g.vf-line,g.vf-curve,g.vf-connector,g.vf-brace,g.vf-text';
  const exclude='defs,clipPath,mask,pattern,filter,marker,symbol';
  for(const svg of container.querySelectorAll('svg')){
   if(svg.getAttribute('data-engraving-luminous-v14')===key)continue;
   for(const g of svg.querySelectorAll('[data-engraving-luminous-group]')){
    const id=g.getAttribute('data-engraving-luminous-group');if(g.getAttribute('filter')===`url(#${id})`)g.removeAttribute('filter');g.removeAttribute('data-engraving-luminous-group');
   }
   for(const defs of svg.querySelectorAll('defs[data-engraving-luminous-defs]'))defs.remove();
   svg.removeAttribute('data-engraving-luminous-v14');
   if(!p.strength)continue;
   const ns='http://www.w3.org/2000/svg',make=(tag,attrs={})=>{const el=svg.ownerDocument.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v));return el;};
   const groups=[...svg.querySelectorAll(groupSelector)].filter(g=>!g.parentElement?.closest(groupSelector+','+exclude));
   // Include standalone glyphs (directions, bar lines etc.) not already covered.
   for(const g of svg.querySelectorAll('path,line,polyline,polygon,rect,circle,ellipse,text,use'))if(!g.parentElement?.closest(groupSelector+','+exclude))groups.push(g);
   const defs=make('defs',{'data-engraving-luminous-defs':''}),prefix=`sm-luminous-${++luminousSequence}`;
   const pad=Math.ceil(4*sigma+8);
   for(const g of groups){
    if(g.hasAttribute('filter')||g.style.filter||g.parentElement?.closest('[filter]')){result.skipped++;continue;}
    let b;try{b=g.getBBox();}catch(_){result.skipped++;continue;}
    const w=b.width+2*pad,h=b.height+2*pad;
    if(![b.x,b.y,b.width,b.height].every(Number.isFinite)||!(b.width>0||b.height>0)||w>4096||h>1024||w*h>1048576){result.skipped++;continue;}
    const id=prefix+'-'+result.groups,filter=make('filter',{id,filterUnits:'userSpaceOnUse',primitiveUnits:'userSpaceOnUse',x:round(b.x-pad),y:round(b.y-pad),width:round(w),height:round(h),'color-interpolation-filters':'sRGB'});
    filter.appendChild(make('feGaussianBlur',{in:'SourceAlpha',stdDeviation:round(sigma),result:'soft'}));
    const gain=make('feComponentTransfer',{in:'soft',result:'amplified'});gain.appendChild(make('feFuncA',{type:'linear',slope:2.5}));filter.appendChild(gain);
    filter.appendChild(make('feFlood',{'flood-color':tint,'flood-opacity':round(p.strength/100),result:'tint'}));
    filter.appendChild(make('feComposite',{in:'tint',in2:'amplified',operator:'in',result:'halo'}));
    const merge=make('feMerge');merge.appendChild(make('feMergeNode',{in:'halo'}));merge.appendChild(make('feMergeNode',{in:'SourceGraphic'}));filter.appendChild(merge);defs.appendChild(filter);
    g.setAttribute('filter',`url(#${id})`);g.setAttribute('data-engraving-luminous-group',id);result.groups++;
   }
   svg.insertBefore(defs,svg.firstChild);svg.setAttribute('data-engraving-luminous-v14',key);result.pages++;
  }
  return result;
 }
 root.ScoreEngravingStyle={apply,isSketch,normalizeStrokes,strokeKey,applyStrokes,normalizeMaterial,materialKey,applyMaterial,normalizeLuminous,applyLuminous,_test:{linePath,glyphPath,profiles,beamPath,materialTile}};
})(typeof window!=='undefined'?window:globalThis);
