/* Editor-only pitch picker. Does not draw into the stage or the export canvas. */
(function(root){'use strict';
 const name=p=>['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][p%12]+(Math.floor(p/12)-1);
 const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
 function dynamicPolygons(matrix,keys,press,w,h){
  if(!matrix||!keys||!(w>0&&h>0))return [];
  return keys.map((k,i)=>{const a=k.x-k.width/2,b=k.x+k.width/2,top=-.81,bottom=top-k.length,z=k.black?.157:.038;
   const project=([x,y])=>{const zz=z-(press?.[i]||0)*(.014+.108*Math.max(0,Math.min(1,(-.81-y)/1.46)));return [(matrix[0]*x+matrix[4]*y+matrix[8]*zz+matrix[12]+1)*w/2,(1-matrix[1]*x-matrix[5]*y-matrix[9]*zz-matrix[13])*h/2];};
   return {pitch:k.midi,black:k.black,points:[[a,top],[b,top],[b,bottom],[a,bottom]].map(project)};
  });
 }
 function minimalPolygons(layout,keys){if(!layout||!keys)return [];const [left,ww,top,h]=layout;
  return keys.map(k=>({pitch:k.pitch,black:k.black,points:rect(left+(k.black?k.whiteIndex+1-.32:k.whiteIndex)*ww,top,ww*(k.black?.64:1),h*(k.black?.67:1))}));
 }
 function toggle(list,p){return list.includes(p)?list.filter(n=>n!==p):[...list,p].sort((a,b)=>a-b);}
 let sync=()=>{};
 function mount(opts){
  const $=id=>document.getElementById(id),trigger=$('impactTriggerV2076'),pitch=$('impactPitchV2076'),stored=$('impactNotesV2077'),candidate=$('impactNoteCandidateV2077'),pick=$('impactPickV2077'),hint=$('impactPickHintV2077'),chips=$('impactNoteChipsV2077'),frame=$('stageFrame');
  if(!frame||!pick)return;
  const t=(k,v)=>root.ScoreI18n?.t('impact2077.'+k,v)||k,ns='http://www.w3.org/2000/svg';
  candidate.replaceChildren(...Array.from(pitch.options,o=>o.cloneNode(true)));candidate.value=pitch.value;
  let active=false,owner=null,raf=0,keys=null,loading=null,last='',overlay=null;
  const multi=()=>trigger.value==='note';
  const selected=()=>root.ScoreImpactShakeV20531.normalizePitches(stored.value)??[root.ScoreImpactShakeV20531.normalizeSettings({pitch:pitch.value}).pitch];
  const commit=list=>{stored.value=JSON.stringify(list);opts.commit();sync();};
  function stop(){active=false;owner=null;cancelAnimationFrame(raf);raf=0;overlay?.remove();overlay=null;last='';sync();}
  function choose(p){if(multi())commit(toggle(selected(),p));else{pitch.value=String(p);stop();opts.commit();}}
  function geometry(stage){const piano=stage?.piano,w=stage?.settings?.width,h=stage?.settings?.height;if(!piano?.settings?.enabled||!w||!h)return [];
   if(piano.settings.minimalMode)return minimalPolygons(piano.keyboard3d?.lastLayout,root.ScorePianoFall?.keyLayout?.keys);
   const r=piano.dynamic?.renderer;if(!r?.lastCamera||!keys)return [];
   return dynamicPolygons(r.lastCamera.matrix,keys,r.keyPress,w,h);
  }
  function draw(){raf=0;if(!active)return;const stage=opts.getStage();if(stage!==owner||opts.blocked()||!opts.paused()||!stage?.piano?.settings?.enabled||trigger.value==='any'){stop();return;}
   const w=stage.settings.width,h=stage.settings.height,fr=frame.getBoundingClientRect(),vr=stage.viewport.getBoundingClientRect();
   const sx=vr.width/w,sy=vr.height/h,ox=vr.left-fr.left,oy=vr.top-fr.top;
   const list=selected(),polys=geometry(stage).sort((a,b)=>Number(a.black)-Number(b.black));
   const signature=JSON.stringify([fr.width,fr.height,sx,sy,ox,oy,trigger.value,list,pitch.value,polys]);
   if(signature!==last){last=signature;overlay.setAttribute('viewBox',`0 0 ${fr.width} ${fr.height}`);overlay.replaceChildren();
    for(const k of polys){const el=document.createElementNS(ns,'polygon');el.setAttribute('points',k.points.map(([x,y])=>`${x*sx+ox},${y*sy+oy}`).join(' '));el.dataset.pitch=String(k.pitch);el.classList.add('impact2077-key');if(multi()?list.includes(k.pitch):k.pitch===Number(pitch.value))el.classList.add('selected');else if(!multi()&&k.pitch<Number(pitch.value))el.classList.add('below');const title=document.createElementNS(ns,'title');title.textContent=name(k.pitch);el.append(title);overlay.append(el);}
   }
   raf=requestAnimationFrame(draw);
  }
  sync=()=>{const isMulti=multi(),any=trigger.value==='any';$('impactPitchSingleV2077').hidden=isMulti||any;$('impactPitchListV2077').hidden=!isMulti;pick.hidden=any;
   if(active&&(any||opts.getStage()!==owner||opts.blocked())){stop();return;}
   pick.textContent=t(active?'done':'pick');pick.dataset.i18n='impact2077.'+(active?'done':'pick');pick.setAttribute('aria-pressed',String(active));hint.hidden=!active;hint.dataset.i18n='impact2077.'+(isMulti?'multiHint':'hint');hint.textContent=t(isMulti?'multiHint':'hint');
   if(isMulti){const list=selected();if(stored.value==='')stored.value=JSON.stringify(list);chips.replaceChildren();if(!list.length){chips.textContent=t('empty');}for(const p of list){const b=document.createElement('button');b.type='button';b.className='impact2077-chip';b.textContent=name(p)+' ×';b.setAttribute('aria-label',t('remove',{note:name(p)}));b.addEventListener('click',()=>commit(selected().filter(n=>n!==p)));chips.append(b);}}
  };
  pick.addEventListener('click',async()=>{if(active){stop();return;}const stage=opts.getStage();if(opts.blocked()||!stage?.piano?.settings?.enabled){hint.hidden=false;hint.dataset.i18n='impact2077.unavailable';hint.textContent=t('unavailable');return;}opts.pause();owner=stage;active=true;overlay=document.createElementNS(ns,'svg');overlay.classList.add('impact2077-overlay');overlay.dataset.i18nIgnore='';frame.append(overlay);overlay.addEventListener('pointerdown',e=>{const p=e.target.closest?.('[data-pitch]');if(!active||!p||opts.blocked()||!opts.paused())return;e.preventDefault();e.stopPropagation();choose(Number(p.dataset.pitch));});sync();draw();
   if(!keys){loading??=import('/static/dynamic-fx/engine.js?v=aurora3').then(m=>m.KEYBOARD.keys).catch(()=>null);keys=await loading;}
  });
  $('impactNoteAddV2077').addEventListener('click',()=>{const p=Number(candidate.value);if(!selected().includes(p))commit([...selected(),p].sort((a,b)=>a-b));});
  trigger.addEventListener('change',()=>{if(active)stop();sync();});
  document.addEventListener('keydown',e=>{if(active&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();stop();}},true);
  document.addEventListener('scorevideo:languagechange',sync);sync();
 }
 const api={mount,sync:()=>sync(),dynamicPolygons,minimalPolygons,toggle,name};root.ScoreImpactPickerV2077=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window==='undefined'?globalThis:window);
