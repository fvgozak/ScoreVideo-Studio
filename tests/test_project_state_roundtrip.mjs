import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
const root=process.argv[2]||'.';
const app=fs.readFileSync(path.join(root,'static/app.js'),'utf8');
const audit=JSON.parse(fs.readFileSync(path.join(root,'tests/project_state_inventory.json'),'utf8'));
function between(a,b){const start=app.indexOf(a),stop=app.indexOf(b,start+1);assert(start>=0&&stop>start,`${a} function missing`);return app.slice(start,stop);}
const functions=[between(' function serializeProjectState(){',' function validateProjectState('),between(' function validateProjectState(',' async function saveCurrentProjectState('),between(' async function restoreProjectState(',' const storeKey=')];
const controls={};for(const id of audit.ids){const boolean=audit.types[id]==='boolean';controls[id]={type:boolean?'checkbox':'text',value:'value_'+id,checked:boolean};}
// The 42 runtime-created controls were not classified by the original HTML
// scanner; use the schema-provided types here.
for(const id of audit.ids)if(id.endsWith('On')||id==='scoreParticlesOn'||id==='keyboardPaletteLink'||id==='keyboardTemperatureSync'||id==='keyboardVelocityColor')controls[id].type='checkbox';
controls.scoreParticlesOn.checked=true;
controls.offset={type:'text',value:'0.34'};controls.pianoOffset={type:'text',value:'-0.12'};
controls.downloadName={type:'text',value:'my-clip.mp4'};controls.fxRenderer.value='pixi';
const data={};let savedStaff={enabled:true,keyboard:true,colors:{'P1:1':'#ff1122','P99:1':'#abc123'}};
const context={
 project:{id:'f'.repeat(32),musicxml_title:'Test Music',score_name:'test.musicxml',sync:{method:'manual',offset_sec:.04}},
 activeProjectState:null,restoringPortableState:false,readCameraPoints:()=>[{key:'camera-1',zoom:1.45}],audio:{currentTime:29.2},previewTime:()=>29.2,
 batchWorker20713:false,batchCameraPoints20713:[],
 window:{ScoreStaffColors:{getConfig:()=>savedStaff,setConfig:cfg=>{savedStaff=structuredClone(cfg)}},ScoreFxGroups:{syncBoundaryUi(){},syncNoteBarUi(){},syncLightingUi(){},syncCustomColors(){},syncPreview(){}}},
 $:id=>controls[id],persistent:audit.ids,structuredClone,useGpuRenderer(){},migrateOutputSize(){},
 syncInfo(){},updateLabels(){},cameraPointStoreKey:()=> 'scorevideo_camera_points_'+'f'.repeat(32),
 localStorage:{setItem:(k,v)=>data[k]=v,getItem:k=>data[k]},
};
vm.createContext(context);vm.runInContext(functions.join('\n'),context);
const snap=context.serializeProjectState();assert.equal(Object.keys(snap.settings.controls).length,192);
assert.equal(snap.settings.controls.scoreParticlesOn,true);
assert.equal(snap.settings.staff_colors.colors['P99:1'],'#abc123');
assert.equal(snap.timeline.synchronization.manual_offsets.piano_offset_sec,-.12);
assert.equal(snap.timeline.camera.camera_points.length,1);
assert(context.validateProjectState(snap));
for(const id of audit.ids){controls[id].value='changed';controls[id].checked=false;}
controls.offset.value='0';controls.pianoOffset.value='0';controls.downloadName.value='';
await context.restoreProjectState(snap);
assert.equal(controls.scoreColorPreset.value,'value_scoreColorPreset');
assert.equal(controls.scoreParticlesOn.checked,true);
assert.equal(controls.cameraAutoImpactV20531.checked,true);assert.equal(controls.impactEventsV2078.value,'value_impactEventsV2078');
assert.equal(controls.cameraMelodyTargetV2054.value,'value_cameraMelodyTargetV2054');
const oldTracking=structuredClone(snap);for(const id of ['cameraMelodyTargetV2054','cameraMelodyAlgorithmV2054','cameraMelodyVoiceV2054','cameraMelodyStrengthV2054'])delete oldTracking.settings.controls[id];await context.restoreProjectState(oldTracking);assert.equal(controls.cameraMelodyTargetV2054.value,'all');assert.equal(controls.cameraMelodyAlgorithmV2054.value,'v2c');assert.equal(controls.cameraMelodyVoiceV2054.value,'');assert.equal(controls.cameraMelodyStrengthV2054.value,'35');await context.restoreProjectState(snap);
const oldImpact=structuredClone(snap);for(const id of ["impactTriggerV2076", "impactPitchV2076", "impactNotesV2077", "impactEventsV2078", "impactVelocityV2076", "impactRelativeV2076", "impactStyleV2076", "impactStrengthV2076"])delete oldImpact.settings.controls[id];await context.restoreProjectState(oldImpact);assert.equal(controls.impactTriggerV2076.value,'octave');assert.equal(controls.impactPitchV2076.value,'48');assert.equal(controls.impactNotesV2077.value,'');assert.equal(controls.impactEventsV2078.value,'');assert.equal(controls.impactVelocityV2076.value,'88');assert.equal(controls.impactRelativeV2076.checked,true);assert.equal(controls.impactStyleV2076.value,'heavy');assert.equal(controls.impactStrengthV2076.value,'100');await context.restoreProjectState(snap);
const legacy=structuredClone(snap);delete legacy.settings.controls.cameraAutoImpactV20531;await context.restoreProjectState(legacy);assert.equal(controls.cameraAutoImpactV20531.checked,false);await context.restoreProjectState(snap);
assert.equal(controls.pianoOffset.value,'-0.12');
assert.equal(controls.downloadName.value,'my-clip.mp4');
assert.equal(JSON.parse(data[context.cameraPointStoreKey()])[0].zoom,1.45);
const oldBit=structuredClone(snap);oldBit.extensions={...oldBit.extensions,bit_mode:{version:1,enabled:true,pixelSize:6},unknown:{ok:true}};await context.restoreProjectState(oldBit);assert.equal(context.activeProjectState.extensions.bit_mode,undefined);const migrated=context.serializeProjectState();assert(!Object.hasOwn(migrated.extensions,'bit_mode'));assert.equal(migrated.extensions.unknown.ok,true);assert.equal(oldBit.extensions.bit_mode.enabled,true);assert.equal(migrated.schema_version,1);assert.equal(migrated.settings.controls.impactEventsV2078,snap.settings.controls.impactEventsV2078);
// Preserve orphaned colors when a subsequent save observes only the new catalog.
context.window.ScoreStaffColors.getConfig=()=>({enabled:true,keyboard:true,colors:{'P1:1':'#345678'}});
const next=context.serializeProjectState();assert.equal(next.settings.staff_colors.colors['P99:1'],'#abc123');assert.equal(next.settings.staff_colors.colors['P1:1'],'#345678');
console.log('PASS project state: all 192 UI values + specials round-trip, no orphaned staff color loss, camera, offsets, export name');
