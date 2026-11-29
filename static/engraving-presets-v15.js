/* ScoreMotion V1.5: only engraving morphology. Glow/palette are never written. */
(function(root){
 'use strict';
 const KEYS=['style','font','staff','stem','beam','rough','material','materialStrength'];
 const FORMAT='scoremotion-engraving-preset', VERSION=1, STORE='scoremotion.engravingPresets.v1';
 function validate(schema,values){
   if(!values||typeof values!=='object'||Array.isArray(values))throw Error('Invalid settings');
   const keys=Object.keys(schema);
   if(keys.some(k=>!KEYS.includes(k))||Object.keys(values).length!==keys.length||Object.keys(values).some(k=>!Object.hasOwn(schema,k)))throw Error('Invalid preset fields');
   const clean={};
   for(const k of keys){const f=schema[k],v=values[k];
     if(typeof v!=='string')throw Error('Invalid value: '+k);
     if(f.options){if(!f.options.includes(v))throw Error('Invalid option: '+k);}
     else {const n=Number(v);if(!v.trim()||!Number.isFinite(n)||n<f.min||n>f.max||Math.abs((n-f.min)/f.step-Math.round((n-f.min)/f.step))>1e-6)throw Error('Invalid range: '+k);}
     clean[k]=v;
   }return clean;
 }
 function read(schema,get){return Object.fromEntries(Object.entries(schema).map(([k,f])=>[k,get(f.id).value]));}
 function equal(a,b){return Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>a[k]===b[k]);}
 function apply(schema,values,get,commit){
   const clean=validate(schema,values),old=read(schema,get);
   if(equal(old,clean))return false;
   try{for(const [k,v] of Object.entries(clean)){const node=get(schema[k].id);node.value=v;if(node.value!==v)throw Error('Control rejected '+k);}}
   catch(e){for(const [k,v] of Object.entries(old))get(schema[k].id).value=v;throw e;}
   commit();return true;
 }
 function nameOf(v){if(typeof v!=='string'||!v.trim()||v.trim().length>80||/[\x00-\x1f\x7f]/.test(v))throw Error('Invalid name');return v.trim();}
 function parsePreset(schema,data){if(!data||data.format!==FORMAT||data.schema_version!==VERSION)throw Error('Unsupported preset format');return {name:nameOf(data.name),values:validate(schema,data.values)};}
 function encodePreset(schema,name,values){return {format:FORMAT,schema_version:VERSION,name:nameOf(name),values:validate(schema,values)};}
 let syncMounted=()=>{};
 function mount({schema,builtins,commit}){
   const get=id=>document.getElementById(id),select=get('engravingPresetV15'),name=get('engravingPresetNameV15'),status=get('engravingPresetStatusV15');
   const keys=Object.keys(schema);if(new Set(keys.map(k=>schema[k].id)).size!==keys.length)throw Error('Duplicate engraving field');
   for(const f of Object.values(schema))if(!get(f.id))throw Error('Missing engraving control '+f.id);
   builtins.forEach(p=>validate(schema,p.values));
   const tr=k=>root.ScoreI18n?.t('engravingV15.'+k)||k;
   let users=[];
   try{const raw=JSON.parse(root.localStorage.getItem(STORE)||'[]');if(Array.isArray(raw))users=raw.slice(0,100).flatMap(p=>{try{return [{id:String(p.id),...parsePreset(schema,p)}];}catch(_){return [];}});}catch(_){}
   function persist(next){root.localStorage.setItem(STORE,JSON.stringify(next));users=next;}
   function all(){return [...builtins,...users];}
   function report(k){status.dataset.i18n='engravingV15.'+k;status.textContent=tr(k);}
   function options(preferred){
     // Built-in options already exist in localized HTML. Only rebuild custom names.
     for(const el of [...select.querySelectorAll('[data-user-preset]')])el.remove();
     for(const p of users){const el=document.createElement('option');el.value=p.id;el.textContent=p.name;el.dataset.userPreset='1';el.dataset.i18nIgnore='';select.appendChild(el);}
     if(preferred&&all().some(p=>p.id===preferred))select.value=preferred;
     sync();
   }
   function sync(){
     const current=read(schema,get),found=all().find(p=>p.id===select.value&&equal(p.values,current))||all().find(p=>equal(p.values,current));
     select.value=found?.id||'custom';
     const isUser=users.some(p=>p.id===select.value);
     get('engravingPresetDeleteV15').disabled=!isUser;get('engravingPresetRenameV15').disabled=!isUser;
   }
   function act(fn){try{fn();}catch(e){console.warn('Engraving preset:',e);report('error');sync();}}
   function save(nameValue,values){
     if(users.length>=100)throw Error('Preset limit');
     const p={id:'user-'+(root.crypto?.randomUUID?.()||Date.now()+'-'+Math.random().toString(36).slice(2)),...encodePreset(schema,nameValue,values)};
     persist([...users,p]);options(p.id);report('saved');
   }
   select.addEventListener('change',()=>act(()=>{const p=all().find(p=>p.id===select.value);if(p){apply(schema,p.values,get,commit);sync();report('applied');}}));
   get('engravingPresetSaveV15').addEventListener('click',()=>act(()=>save(name.value,read(schema,get))));
   get('engravingPresetRenameV15').addEventListener('click',()=>act(()=>{const id=select.value;if(!users.some(p=>p.id===id))return;const n=nameOf(name.value);persist(users.map(p=>p.id===id?{...p,name:n}:p));options(id);report('saved');}));
   get('engravingPresetDeleteV15').addEventListener('click',()=>act(()=>{const id=select.value;if(!users.some(p=>p.id===id))return;persist(users.filter(p=>p.id!==id));options();report('deleted');}));
   get('engravingPresetExportV15').addEventListener('click',()=>act(()=>{
     const selected=all().find(p=>p.id===select.value),data=encodePreset(schema,name.value.trim()||selected?.name||'Custom engraving',read(schema,get));
     const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='engraving-style.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   }));
   get('engravingPresetImportV15').addEventListener('click',()=>get('engravingPresetFileV15').click());
   get('engravingPresetFileV15').addEventListener('change',async e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;try{if(f.size>65536)throw Error('File too large');const p=parsePreset(schema,JSON.parse(await f.text()));save(p.name,p.values);report('imported');}catch(err){console.warn(err);report('error');}});
   for(const f of Object.values(schema)){get(f.id).addEventListener('input',sync);get(f.id).addEventListener('change',sync);}
   syncMounted=sync;options();
 }
 const api={mount,sync:()=>syncMounted(),validate,read,equal,apply,parsePreset,encodePreset};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.ScoreEngravingPresetsV15=api;
})(typeof window==='object'?window:globalThis);
