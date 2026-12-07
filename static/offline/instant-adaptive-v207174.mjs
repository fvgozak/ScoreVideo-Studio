// A device hint can propose transport only, never a different encoder, raster
// policy or project setting. Check the contexts actually used by this export.
export function environmentKey174(e){
 const g=e?.gpu;
 if(!e?.platform||!e.userAgent||!g?.composer?.webgl||!g.composer.unmasked||!g.composer.renderer)return null;
 const roles=['piano','score','composer'].map(k=>{const x=g[k];return x?.webgl===true?(x.unmasked&&typeof x.renderer==='string'&&x.renderer?x.renderer:null):x?.webgl===false&&!x.error?'inactive':null;});
 if(roles.some(x=>x===null))return null;
 return JSON.stringify([e.platform,e.userAgent,e.logicalCores??null,e.deviceMemoryGiB??null,JSON.stringify(roles)]);
}
export function selectTransfer174(hints,env,spec){
 const key=environmentKey174(env);if(!key)return false;
 const h=hints.find(x=>x?.env===key&&Object.keys(spec).every(k=>x[k]===spec[k]));
 return h?.transfer===true;
}
// Stay on the baseline until all three *actual output frames* pass. The
// first two probes restore the baseline before encoding. No extra workspace,
// encoder, MP4, or seek is required. A failed restoration is fatal to this
// workspace, so the queue may retry the ordinary path before saving anything.
export function createTransferGuard174(composer,snapshot,compare){
 const checks=[];let finished=false,transfer=false,reason='pending',elapsedMs=0;
 const stop=r=>{finished=true;transfer=false;reason=r;composer.pipeline163.direct=false;};
 const equal=(a,b)=>compare(a,b).exact;
 const unsafe=()=>Object.assign(Error('Instant transfer guard could not restore the baseline'),{instantTransferUnsafe174:true});
 return {
  get finished(){return finished;},
  shouldCheck(frame,fps,count){if(count<3){stop('too-short');return false;}const last=Math.min(count-1,Math.max(2,Math.round(fps)));return !finished&&[0,Math.floor(last/2),last].includes(frame);},
  async check(time,frame){
   const t=performance.now(),entry={frame,time,controlExact:false,exact:false,restored:false,directCalls:0};checks.push(entry);
   let original;
   try{
    try{original=snapshot(composer.canvas);}catch(_){stop('snapshot-unavailable');return;}
    // Confirm that repeating this composition at the same scene time is safe.
    await composer.compose(time);
    entry.controlExact=equal(original,snapshot(composer.canvas));
    if(!entry.controlExact)throw unsafe();
    const before=composer.pipeline163.directCalls;composer.pipeline163.direct=true;
    try{await composer.compose(time);entry.directCalls=composer.pipeline163.directCalls-before;entry.exact=equal(original,snapshot(composer.canvas));}catch(_){entry.exact=false;}
    if(entry.exact&&entry.directCalls>0&&checks.length===3){finished=true;transfer=true;reason='three-inline-frames-exact';return;}
    composer.pipeline163.direct=false;
    try{await composer.compose(time);entry.restored=equal(original,snapshot(composer.canvas));}catch(_){throw unsafe();}
    if(!entry.restored)throw unsafe();
    if(!entry.exact||entry.directCalls===0)stop(entry.directCalls===0?'transfer-not-exercised':'sample-mismatch');
   }catch(e){stop('restore-or-control-failed');throw e?.instantTransferUnsafe174?e:unsafe();}
   finally{elapsedMs+=performance.now()-t;}
  },
  report(){return {transfer,reason,checks:checks.map(x=>({...x})),elapsedMs,scope:'Three pre-encode RGBA comparisons during the actual full render; no all-frame equivalence or performance guarantee.'};}
 };
}
