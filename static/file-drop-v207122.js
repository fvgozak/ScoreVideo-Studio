/* All editor file fields share the same preflight for picker and drag/drop.
 * Actual parsers/ZIP checks remain the authority for file contents. */
(function(root){
 'use strict';
 const MB=1024*1024;
 const specs=Object.freeze({
  score:{extensions:['musicxml','xml','mxl'],max:50*MB},
  midi:{extensions:['mid','midi'],max:20*MB},
  audio:{extensions:['wav','mp3','m4a','aac','flac','ogg'],max:250*MB},
  background:{extensions:['png','jpg','jpeg','webp'],max:20*MB,image:true},
  palette_source:{extensions:['png','jpg','jpeg','webp'],max:20*MB,image:true},
  archive:{extensions:['scoremotion'],max:1025*MB},
  preset:{extensions:['json'],max:65536}
 });
 const roles={score:'score',midi:'midi',audio:'audio',openPortableProject:'archive',backgroundFile:'background',paletteImageFile:'palette_source',engravingPresetFileV15:'preset'};
 const expected=role=>specs[role]?.extensions.map(x=>'.'+x).join(' / ')||'';
 const accept=role=>specs[role]?.extensions.map(x=>'.'+x).join(',')||'';
 function inspect(role,files){
  const spec=specs[role];if(!spec)return {error:'unsupported',vars:{expected:''}};
  if(files.length!==1)return {error:'single',vars:{}};
  const file=files[0],name=String(file?.name||''),ext=name.match(/\.([^.]+)$/)?.[1]?.toLowerCase();
  if(!spec.extensions.includes(ext))return {error:'unsupported',vars:{file:name||'—',expected:expected(role)}};
  if(!Number.isFinite(file.size)||file.size<=0)return {error:'empty',vars:{file:name}};
  if(file.size>spec.max)return {error:'size',vars:{file:name,limit:spec.max<MB?'64 KB':`${spec.max/MB} MB`}};
  let normalized=file;
  if(spec.image){
   const mime=ext==='jpg'||ext==='jpeg'?'image/jpeg':'image/'+ext;
   const declared=String(file.type||'').toLowerCase();
   if(declared&&declared!=='application/octet-stream'&&declared!==mime&&!(mime==='image/jpeg'&&declared==='image/jpg'))return {error:'unsupported',vars:{file:name,expected:expected(role)}};
   if(declared!==mime)normalized=new root.File([file],name,{type:mime,lastModified:file.lastModified});
  }
  return {file:normalized};
 }
 function mount({get,blocked,onInvalidPicker,reportGlobal}){
  const doc=root.document;if(!doc||doc.documentElement.dataset.fileDropV207122)return;
  doc.documentElement.dataset.fileDropV207122='1';
  const targets=new Map();let active=null;
  const roleFor=(input,zone)=>zone?.dataset.fileDropRole||(input.id==='portableReplaceInput'?get('portableReplaceRole').value:roles[input.id]);
  const tr=(key,vars={})=>{
   const k='fileDrop.'+key,t=root.ScoreI18n?.t?.(k,vars);
   if(t&&t!==k)return t;
   const fallback={hint:'클릭 또는 파일 드래그 앤 드롭',unsupported:'파일 형식이 다릅니다: {file} · 지원 형식: {expected}',single:'한 번에 파일 1개만 넣어 주세요.',empty:'빈 파일입니다: {file}',size:'파일 용량 초과: {file} · 최대 {limit}',busy:'파일 처리 또는 영상 출력 중에는 파일을 변경할 수 없습니다.',failed:'파일을 넣지 못했습니다. 파일 선택 버튼을 이용해 주세요.'};
   return (fallback[key]||key).replace(/\{(\w+)\}/g,(_,x)=>String(vars[x]??''));
  };
  const zoneFor=input=>targets.get(input.id)||null;
  function clear(zone){if(!zone)return;zone.classList.remove('file-drop-invalid');const node=zone.nextElementSibling;if(node?.classList.contains('file-drop-feedback'))node.remove();}
  function report(zone,key,vars){
   const message=tr(key,vars);if(!zone){reportGlobal?.(message,true);return;}
   clear(zone);zone.classList.add('file-drop-invalid');const node=doc.createElement('small');node.className='file-drop-feedback';node.setAttribute('role','alert');node.setAttribute('data-i18n-ignore','');node.textContent=message;zone.after(node);
  }
  function setFile(input,file){const transfer=new root.DataTransfer();transfer.items.add(file);input.files=transfer.files;}
  function unavailable(zone,input){return blocked?.()||input.disabled||zone?.matches('button:disabled')||!!zone?.closest('[inert]');}
  function isFiles(event){const dt=event.dataTransfer;return !!(dt&&Array.from(dt.types||[]).includes('Files'));}
  function findZone(event){return event.target?.closest?.('[data-file-drop]')||null;}
  function highlight(zone){if(active!==zone){active?.classList.remove('file-drop-active');active=zone;}active?.classList.add('file-drop-active');}
  for(const zone of doc.querySelectorAll('[data-file-drop]')){
   const input=get(zone.dataset.fileDrop);if(!input)continue;
   targets.set(input.id,zone);zone.title=tr('hint');
   const role=roleFor(input,zone);input.accept=accept(role);
  }
  function updateReplaceFormats(){
   const role=get('portableReplaceRole').value;
   get('portableReplaceInput').accept=accept(role);
   const formats=get('portableReplaceFormats');if(formats)formats.textContent=expected(role);
  }
  updateReplaceFormats();
  get('portableReplaceRole').addEventListener('change',()=>{updateReplaceFormats();clear(zoneFor(get('portableReplaceInput')));});
  doc.addEventListener('scorevideo:languagechange',()=>{for(const zone of doc.querySelectorAll('[data-file-drop]'))zone.title=tr('hint');});
  // Capture before the existing change listeners. Invalid picker choices never
  // enter their business logic. A rejected drop does not touch input.files.
  doc.addEventListener('change',event=>{
   const input=event.target;if(!input||!targets.has(input.id)||!input.files?.length)return;
   const zone=zoneFor(input),role=roleFor(input,zone);
   const result=unavailable(zone,input)?{error:'busy'}:inspect(role,Array.from(input.files));
   if(result.error){event.stopImmediatePropagation();input.value='';onInvalidPicker?.(input.id);report(zone,result.error,result.vars);return;}
   if(result.file!==input.files[0]){try{setFile(input,result.file);}catch(_){event.stopImmediatePropagation();input.value='';onInvalidPicker?.(input.id);report(zone,'failed');return;}}
   clear(zone);
  },true);
  doc.addEventListener('dragover',event=>{
   if(!isFiles(event))return;event.preventDefault();const zone=findZone(event),input=zone&&get(zone.dataset.fileDrop);
   if(input&&!unavailable(zone,input)){highlight(zone);event.dataTransfer.dropEffect='copy';}else{highlight(null);event.dataTransfer.dropEffect='none';}
  });
  doc.addEventListener('dragleave',event=>{if(active&&!active.contains(event.relatedTarget))highlight(null);});
  doc.addEventListener('dragend',()=>highlight(null));
  doc.addEventListener('drop',event=>{
   if(!isFiles(event)&&!event.dataTransfer?.files?.length)return;
   event.preventDefault();highlight(null);const zone=findZone(event),input=zone&&get(zone.dataset.fileDrop);if(!input)return;
   if(unavailable(zone,input)){report(zone,'busy');return;}
   const result=inspect(roleFor(input,zone),Array.from(event.dataTransfer.files||[]));
   if(result.error){report(zone,result.error,result.vars);return;}
   try{
    setFile(input,result.file);
    if(input.id==='portableReplaceInput'&&zone.dataset.fileDropRole){const select=get('portableReplaceRole');select.value=zone.dataset.fileDropRole;select.dispatchEvent(new root.Event('change',{bubbles:true}));}
    clear(zone);input.dispatchEvent(new root.Event('change',{bubbles:true}));
   }catch(_){report(zone,'failed');}
  });
  get('uploadForm').addEventListener('reset',()=>{for(const id of ['score','midi','audio'])clear(targets.get(id));});
 }
 root.ScoreFileDropV207122={inspect,accept,expected,mount};
})(globalThis);
