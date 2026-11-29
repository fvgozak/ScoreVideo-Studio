/* ScoreMotion Notation Fidelity V1.3: source inventory and on-demand geometry audit. */
(function(root){
'use strict';
let current=null;
const policy={RenderPedals:true,RenderSlurs:true,RenderSlursAcrossStaves:true,SlurPlacementFromXML:true};
const types=['pedal','octave-shift','slur','tied','tie','grace','ornament'];
const kids=(e,n)=>Array.from(e?.children||[]).filter(x=>!n||x.localName===n);
const one=(e,n)=>kids(e,n)[0];
const value=(e,n)=>one(e,n)?.textContent?.trim()||null;
function configure(osmd){
 const rules=osmd?.EngravingRules;const unsupported=[];
 for(const [k,v] of Object.entries(policy)){if(typeof rules?.[k]==='boolean')rules[k]=v;else unsupported.push(k);}
 return {unsupported,policy:{...policy}};
}
function attach(follower,source){
 current={ref:typeof WeakRef==='function'?new WeakRef(follower):{deref:()=>follower},source:typeof source==='string'&&source.trimStart().startsWith('<')?source:null};
}
function sourceInventory(xml){
 const out={status:'ok',counts:Object.fromEntries(types.map(k=>[k,0])),byType:{},events:[],truncated:false,parts:0,measures:0};
 if(typeof xml!=='string'||!xml.trim()){out.status='source-unavailable';return out;}
 const doc=new DOMParser().parseFromString(xml,'application/xml');const score=doc.documentElement;
 if(doc.getElementsByTagName('parsererror').length||score?.localName!=='score-partwise'){out.status='unsupported-or-invalid-xml';return out;}
 function record(kind,e,loc){const type=e.getAttribute('type')|| (kind==='ornament'?e.localName:'present');out.counts[kind]++;const key=kind+':'+type;out.byType[key]=(out.byType[key]||0)+1;if(out.events.length<5000)out.events.push({...loc,kind,type,number:e.getAttribute('number'),placement:e.getAttribute('placement')||loc.placement||null,line:e.getAttribute('line'),sign:e.getAttribute('sign'),size:e.getAttribute('size')});else out.truncated=true;}
 for(const part of kids(score,'part')){out.parts++;let div=1;let ordinal=0;
  for(const m of kids(part,'measure')){ordinal++;out.measures++;let t=0;let previous=0;
   for(const e of kids(m)){const tag=e.localName;
    if(tag==='attributes'){const d=Number(value(e,'divisions'));if(d>0)div=d;continue;}
    if(tag==='backup'||tag==='forward'){t+=(tag==='backup'?-1:1)*Number(value(e,'duration')||0)/div;continue;}
    const chord=!!one(e,'chord'),grace=!!one(e,'grace');const loc={part:part.getAttribute('id'),measure:m.getAttribute('number'),ordinal,staff:value(e,'staff')||'1',voice:value(e,'voice'),quarter:tag==='note'&&chord?previous:t};
    if(tag==='direction'){loc.quarter+=Number(value(e,'offset')||0)/div;loc.placement=e.getAttribute('placement');for(const dt of kids(e,'direction-type'))for(const x of kids(dt))if(x.localName==='pedal'||x.localName==='octave-shift')record(x.localName,x,loc);}
    if(tag==='note'){
      loc.pitch=one(e,'pitch')?[value(one(e,'pitch'),'step'),value(one(e,'pitch'),'alter')||'0',value(one(e,'pitch'),'octave')].join(':'):null;loc.hidden=e.getAttribute('print-object')==='no';
      if(grace)record('grace',one(e,'grace'),loc);
      for(const x of kids(e,'tie'))record('tie',x,loc);
      for(const n of kids(e,'notations'))for(const x of kids(n)){if(x.localName==='slur'||x.localName==='tied')record(x.localName,x,loc);if(x.localName==='ornaments')for(const y of kids(x))if(y.localName!=='accidental-mark')record('ornament',y,loc);}
      if(!chord){previous=t;if(!grace)t+=Number(value(e,'duration')||0)/div;}
    }
   }
  }
 }
 return out;
}
function modelInventory(osmd){
 const result={status:'ok',systems:0,staffLines:0,pedals:null,octaveShifts:null,slurs:null,ties:null,graceNotes:null};
 const pages=osmd?.GraphicSheet?.MusicPages;if(!Array.isArray(pages)||!pages.length){result.status='unavailable';return result;}
 const add=(k,a)=>{if(Array.isArray(a))result[k]=(result[k]??0)+a.length;};const seenMeasures=new Set(),seenNotes=new Set();
 for(const page of pages)for(const sys of page.MusicSystems||[]){result.systems++;for(const staff of sys.StaffLines||[]){result.staffLines++;add('pedals',staff.Pedals);add('octaveShifts',staff.octaveShifts);add('slurs',staff.graphicalSlurs);for(const m of staff.Measures??staff.measures??[]){if(seenMeasures.has(m))continue;seenMeasures.add(m);add('ties',m.vfTies);for(const entry of m.staffEntries||[])for(const v of entry.graphicalVoiceEntries||[])for(const n of v.notes||[]){const src=n.sourceNote;if(!src||seenNotes.has(src))continue;seenNotes.add(src);if(typeof src.IsGraceNote==='boolean')result.graceNotes=(result.graceNotes??0)+Number(src.IsGraceNote);}}}}
 return result;
}
const selectors={slur:'.vf-curve,.osmd-slur,.slur',tie:'.vf-stavetie,.osmd-tie',pedal:'.vf-pedalmarking,.osmd-pedal',octave:'.vf-textbracket,.osmd-octave-shift',ornament:'.vf-ornament,.osmd-ornament',grace:'.vf-gracenote,.vf-gracenotegroup'};
function svgInventory(container){
 const out={status:'ok',pages:[],boundaryRisks:[],unmeasurable:0,truncated:false};
 const svgs=Array.from(container?.querySelectorAll?.('svg')||[]).filter(s=>!s.parentElement?.closest('svg'));
 if(!svgs.length){out.status='no-svg';return out;}
 for(const [page,s] of svgs.entries()){
  const v=s.viewBox?.baseVal;const w=s.width?.baseVal?.value,h=s.height?.baseVal?.value;
  const box=v?.width>0&&v?.height>0?{x:v.x,y:v.y,w:v.width,h:v.height}:w>0&&h>0?{x:0,y:0,w,h}:null;
  const info={page:page+1,bounds:box,candidates:{}};out.pages.push(info);
  for(const [kind,sel] of Object.entries(selectors)){
   const nodes=Array.from(s.querySelectorAll(sel)).filter(e=>!e.parentElement?.closest(sel));info.candidates[kind]=nodes.length;
   for(const e of nodes){try{
    const b=e.getBBox(),r=s.getScreenCTM(),m=e.getScreenCTM();if(!box||!r||!m||!(b.width>0||b.height>0)){out.unmeasurable++;continue;}
    const matrix=r.inverse().multiply(m);const corners=[[b.x,b.y],[b.x+b.width,b.y],[b.x,b.y+b.height],[b.x+b.width,b.y+b.height]].map(([x,y])=>new DOMPoint(x,y).matrixTransform(matrix));
    const left=Math.min(...corners.map(p=>p.x)),right=Math.max(...corners.map(p=>p.x)),top=Math.min(...corners.map(p=>p.y)),bottom=Math.max(...corners.map(p=>p.y));
    if(![left,right,top,bottom].every(Number.isFinite)){out.unmeasurable++;continue;}
    const edges=[];if(left<box.x-1)edges.push('left');if(right>box.x+box.w+1)edges.push('right');if(top<box.y-1)edges.push('top');if(bottom>box.y+box.h+1)edges.push('bottom');
    if(edges.length){if(out.boundaryRisks.length<300)out.boundaryRisks.push({page:page+1,kind,edges,box:{left,right,top,bottom}});else out.truncated=true;}
   }catch(_){out.unmeasurable++;}}
  }
 }
 return out;
}
function audit(xml){
 const f=current?.ref.deref();const source=sourceInventory(typeof xml==='string'?xml:current?.source);const model=modelInventory(f?.osmd);const svg=svgInventory(f?.container);const warnings=[];
 // System-spanning symbols may be represented by several fragments; do not compare raw endpoints to model counts.
 for(const [kind,start,field] of [['pedal','pedal:start','pedals'],['octave-shift','octave-shift:up','octaveShifts'],['slur','slur:start','slurs'],['tied','tied:start','ties'],['grace','grace:present','graceNotes']]){
  const expected=kind==='octave-shift'?(source.byType[start]||0)+(source.byType['octave-shift:down']||0):source.byType[start]||0;
  if(expected>0&&model[field]===0)warnings.push({kind,type:'no-model-evidence',sourceStarts:expected});
 }
 return {version:'1.3',status:!f?'no-score':source.status==='ok'&&model.status==='ok'&&svg.status==='ok'?'ok':'partial',scope:'raw written XML inventory; graphical fragment counts; SVG class candidates and page bounds only; not proof of visual correctness',mode:f?.scrollMode??null,rules:Object.fromEntries(Object.keys(policy).map(k=>[k,f?.osmd?.EngravingRules?.[k]??null])),source,model,svg,warnings};
}
root.ScoreNotationFidelityV13={configure,attach,audit,sourceInventory,modelInventory,svgInventory};
})(typeof window!=='undefined'?window:globalThis);
