import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const base=process.argv[2]||'.';
for(const f of ['project-archive.js','project-io.js'])await import(pathToFileURL(resolve(base,'static',f)));
const midi=Buffer.from('4d546864000000060000000101e04d54726b0000000d00903c408360803c4000ff2f00','hex');
const wav=Buffer.from('524946462400000057415645666d74201000000001000100401f0000803e0000020010006461746100000000','hex');
const record={id:'a'.repeat(32),meta:{id:'a'.repeat(32),note_count:1,tempo_map:[{beat:0,tempo_us:500000,second:0}],note_events:[{beat:0,pitch:60,second:0}],audio_duration_sec:2,has_score:false,midi_name:'test.mid',audio_name:'test.wav',musicxml_title:'Test',generated_audio:false,generated_midi:false,sync:{method:'test',offset_sec:0}},midi:new File([midi],'test.mid',{type:'audio/midi'}),audio:new File([wav],'test.wav',{type:'audio/wav'}),score:null,background:null,state:null};
globalThis.ScoreLocalProjects={codec:{midiTiming:()=>({}),readScore:async f=>f.text(),decodeScore:()=>({})}};
for(const [notationStyle,material] of [['ink-sketch','ink'],['chalk-sketch','chalk'],['petaluma','pencil'],['classic','none']]){
 const state={schema_version:1,project_name:'Engraving test',settings:{controls:{notationStyle,layoutMode:'singleline',engravingStaffWidth:'150',engravingStemWidth:'130',engravingBeamWidth:'120',engravingRoughness:'65',engravingMaterial:material,engravingMaterialStrength:'85',engravingLuminousStrength:'70',engravingLuminousRadius:'5'},staff_colors:{enabled:false,keyboard:false,colors:{}},export:{download_name:'example.mp4'}},timeline:{synchronization:{schema_version:1,midi_to_audio:record.meta.sync,manual_offsets:{score_offset_sec:0,piano_offset_sec:0},user_locks:[],review_state:'valid'},camera:{schema_version:1,camera_points:[]}},preview:{playhead_sec:0}};
 const z=await ScoreProjectIO.exportProject(record,state),r=await ScoreProjectIO.readArchive(z.blob);
 assert.equal(z.manifest.schema_version,1);assert.equal(r.record.state.settings.controls.notationStyle,notationStyle);for(const [id,v] of Object.entries({engravingStaffWidth:"150",engravingStemWidth:"130",engravingBeamWidth:"120",engravingRoughness:"65",engravingMaterial:material,engravingMaterialStrength:"85",engravingLuminousStrength:"70",engravingLuminousRadius:"5"}))assert.equal(r.record.state.settings.controls[id],v);
}
console.log('PASS: engraving presets and stroke, material and luminous controls round-trip in real .scoremotion ZIP without schema changes');
