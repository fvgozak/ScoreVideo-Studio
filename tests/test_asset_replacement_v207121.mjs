import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import path from 'node:path';
const root=path.resolve(process.argv[2]||'.');
const read=rel=>fs.readFile(path.join(root,rel),'utf8');
// Execute the real local project implementation, with a deterministic asynchronous
// IndexedDB adapter, codec and audio-metadata adapter. Not a browser/GPU test.
const tables=new Map([['projects',new Map()],['projectStates',new Map()]]);
const database={objectStoreNames:{contains:n=>tables.has(n)},transaction(){
 const tx={objectStore(name){const t=tables.get(name);return {get(id){return {result:structuredClone(t.get(id))}},put(v){t.set(v.id,structuredClone(v))},delete(id){t.delete(id)}}}};
 setTimeout(()=>tx.oncomplete?.(),0);return tx;
}};
const ctx={console,URL,URLSearchParams,Blob,File,Response,Request,FormData,crypto,TextEncoder,TextDecoder,Uint8Array,Uint32Array,DataView,ArrayBuffer,structuredClone,setTimeout,clearTimeout,performance,fetch:async()=>{throw Error('Unexpected network')},location:{search:'?browser-local',protocol:'https:',hostname:'test.local',href:'https://test.local/',origin:'https://test.local'},indexedDB:{open(){const q={result:database};setTimeout(()=>q.onsuccess?.(),0);return q;}},Audio:class {duration=3;load(){if(this.src)setTimeout(()=>this.onloadedmetadata?.(),0)} pause(){} removeAttribute(){this.src=''}}};
ctx.window=ctx;ctx.globalThis=ctx;ctx.ScoreLocalCodec={midiTiming:()=>({note_events:[{pitch:60,beat:0,second:0}],note_count:1,tempo_map:[{beat:0,second:0,tempo_us:500000}],midi_duration_sec:1}),readScore:f=>f.text(),decodeScore:()=>({title:'Test',repeat_info:{mode:'none'}}),selectPerformanceAsync:async xml=>({xml,parsed:{title:'Test'},alignment:{requested_mode:'v1'},repeat_info:{mode:'none'}})};
vm.createContext(ctx);const source=await read('static/local-projects.js');vm.runInContext(source,ctx);for(const file of ['static/project-archive.js','static/project-io.js'])vm.runInContext(await read(file),ctx);
const S=ctx.ScoreLocalProjects,Z=ctx.ScoreProjectIO;
const mk=(data,name,type)=>new File([data],name,{type});
const midi=mk(Buffer.from('4d546864000000060000000101e04d54726b0000000d00903c408360803c4000ff2f00','hex'),'a.mid','audio/midi'),audio=mk('audio data','a.wav','audio/wav'),score=mk('<score-partwise/>','a.musicxml','application/xml'),bg=mk('image-data-a','a.png','image/png'),palette=mk('image-data-b','b.png','image/png');
const bytes=async f=>Buffer.from(await f.arrayBuffer());const equalBlob=async(a,b)=>assert.deepEqual(await bytes(a),await bytes(b));
const meta=await S.createProject({score,midi,audio});const id=meta.id;
const form=new FormData();form.set('background',bg);assert((await S.request(`/api/projects/${id}/background`,{method:'POST',body:form})).ok);await S.savePaletteSource(id,palette);
const sync={method:'first-sound-offset',offset_sec:.1,first_audio_sec:.2,first_midi_sec:.1};
const state={schema_version:1,project_name:'Test',settings:{controls:{backgroundOpacity:'.7',backgroundFit:'contain',backgroundPosX:'23',titleText:'Keep',impactEventsV2078:'x'},staff_colors:{enabled:true,colors:{'P1:1':'#123456'}},export:{download_name:'test.mp4'}},timeline:{synchronization:{schema_version:1,midi_to_audio:sync,manual_offsets:{score_offset_sec:.2,piano_offset_sec:.3},user_locks:[],review_state:'valid'},camera:{schema_version:1,camera_points:[{key:'a',zoom:1.3}]}},preview:{playhead_sec:1},extensions:{palette_snapshot:{version:1},score_editor:{version:1,source:'old',edits:{a:{hidden:true}}},unknown:{x:1}}};
let r=await S.openProject(id);r.meta.sync=sync;await S.saveState(id,state);const version=r.meta.background_version;
async function checkBg(expected=bg){const rec=await S.openProject(id);assert(rec.meta.background_filename&&rec.meta.background_version&&rec.meta.background_original_name);await equalBlob(rec.background,expected);const url=S.assetUrl(id,'background');assert(url.startsWith('blob:'));await equalBlob(await fetch(url).then(r=>r.blob()),expected);return rec;}
for(const [role,f] of [['score',score],['midi',midi],['audio',audio]]){
 const result=await S.replaceAsset(id,role,f);r=await checkBg();assert.equal(result.meta.background_version,version);await equalBlob(r.paletteSource,palette);await equalBlob(r.audio,audio);await equalBlob(r.midi,midi);assert.equal(JSON.stringify(r.state.settings),JSON.stringify(state.settings));assert.equal(JSON.stringify(r.state.extensions),JSON.stringify(state.extensions));assert.equal(r.state.timeline.camera.review_state,'needs-review');
 if(role==='score')assert.equal(r.meta.sync.offset_sec,.1);else{assert.equal(r.meta.sync,null);assert.equal(r.state.timeline.synchronization.midi_to_audio,null);assert.equal(r.state.timeline.synchronization.previous_legacy_sync.offset_sec,.1);}
 await S.undoReplace(id);r=await checkBg();assert.equal(JSON.stringify(r.state),JSON.stringify(state));
}
// Performance-sync anchors are retained as review data, never applied to a replaced timing asset.
const perf={method:'performance-sync-v1',anchors:[{midi:0,audio:0},{midi:1,audio:1}],user_locks:[{midi_sec:.5,audio_sec:.5}]};
r=await S.openProject(id);r.meta.sync=perf;const perfState=structuredClone(state);perfState.timeline.synchronization.midi_to_audio=perf;perfState.timeline.synchronization.user_locks=perf.user_locks;await S.saveState(id,perfState);await S.replaceAsset(id,'audio',audio);r=await checkBg();assert.equal(r.meta.sync,null);assert.equal(r.state.timeline.synchronization.previous_performance_sync.method,'performance-sync-v1');assert.equal(r.state.timeline.synchronization.user_locks[0].status,'needs-review');await S.undoReplace(id);r=await S.openProject(id);r.meta.sync=sync;await S.saveState(id,state);
await S.replaceAsset(id,'background',palette);await checkBg(palette);await assert.rejects(S.replaceAsset(id,'background',mk('bad','bad.txt','text/plain')));assert(S.canUndoReplace(id));await checkBg(palette);await S.undoReplace(id);await checkBg();
await S.replaceAsset(id,'palette_source',bg);r=await checkBg();await equalBlob(r.paletteSource,bg);await S.undoReplace(id);
r=await S.openProject(id);const broken={...r,meta:{...r.meta,background_filename:null,background_original_name:null,background_version:null}};
const pack=await Z.exportProject(broken,r.state),imported=await Z.readArchive(pack.blob);assert.equal(imported.record.meta.background_filename,'a.png');await equalBlob(imported.record.background,bg);
const copy=await S.importRecord(imported.record);assert(copy.copied&&copy.id!==id);assert.equal((await S.openProject(copy.id)).meta.background_filename,'a.png');
assert.equal((await Z.readArchive((await Z.exportProject({...r,background:null},r.state)).blob)).record.meta.background_filename,null);
const nullSync=structuredClone(state);nullSync.timeline.synchronization.midi_to_audio=null;assert.equal((await Z.readArchive((await Z.exportProject(r,nullSync)).blob)).record.meta.sync,null);
// Cached generated audio must remain generated, including identity and axis.
const g=await S.createProject({score,midi},{save:false});g.audio=audio;g.meta.audio_duration_sec=7.5;g.state=null;const gi=await S.importRecord(g);await S.replaceAsset(gi.id,'score',score);const gr=await S.openProject(gi.id);assert(gr.meta.generated_audio);assert.equal(gr.meta.audio_name,'Salamander Grand Piano');assert.equal(gr.meta.audio_duration_sec,7.5);assert.equal(gr.state,null);
// Cold-load repair from the backing store: a fresh local-projects instance.
// Preserve File names in the adapter: structuredClone in Node turns File into Blob.
tables.get('projects').set(id,broken);vm.runInContext(source,ctx);r=await ctx.ScoreLocalProjects.openProject(id);assert(r.meta.background_filename);await equalBlob(r.background,bg);await ctx.ScoreLocalProjects.request(`/api/projects/${id}/background`,{method:'DELETE'});r=await ctx.ScoreLocalProjects.openProject(id);assert.equal(r.background,null);assert.equal(r.meta.background_filename,null);assert.equal(ctx.ScoreLocalProjects.assetUrl(id,'background'),'');
// Execute actual UI replace handler in isolation, to prove a failed pre-commit
// validation doesn't undo the last successful replacement.
const app=await read('static/app.js');const start=app.indexOf(" $('portableReplaceInput').addEventListener('change'");const end=app.indexOf(" $('portableUndoReplace').addEventListener",start);assert(start>0&&end>start);
let handler,undos=0,loads=0;const controls={};const $=id=>controls[id]??={disabled:false,addEventListener:(event,fn)=>handler=fn};
const ui={$,document:{querySelector:()=>({inert:false})},project:{id},portableReplaceRole:'score',portableLocal(){},pausePreview(){},portableTransition:false,applySerial:Promise.resolve(),backgroundTask:Promise.resolve(),paletteSaveTask:Promise.resolve(),saveCurrentProjectState:async()=>{},portableStatus(){},portableText:(k,v)=>v,schedulePortableAutosave(){},console,window:{ScoreLocalProjects:{replaceAsset:async()=>{throw Error('invalid')},undoReplace:async()=>{undos++;return {id}}}},loadProject:async()=>{loads++}};
vm.createContext(ui);vm.runInContext(app.slice(start,end),ui);await handler({target:{files:[score],value:'file'}});assert.equal(undos,0);assert.equal(loads,0);assert.equal(ui.portableTransition,false);ui.window.ScoreLocalProjects.replaceAsset=async()=>({meta:{id}});ui.loadProject=async()=>{loads++;if(loads===1)throw Error('render failed')};await handler({target:{files:[score],value:'file'}});assert.equal(undos,1);assert.equal(loads,2);assert.equal(ui.portableTransition,false);
console.log('PASS asset replacement: five roles, byte/URL integrity, undo/failed commit, archive/old record recovery, sync, generated audio, UI rollback guard (mock DB/codec)');
