const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=process.argv[2]||'.';const read=n=>fs.readFileSync(path.join(root,n),'utf8');
const ctx=vm.createContext({window:{},document:{}});
const payload=path.join(root,'static/layout-director-v14.js');
vm.runInContext(fs.readFileSync(payload,'utf8'),ctx);
const d=ctx.window.ScoreLayoutDirectorV14;
const rules={VoiceSpacingMultiplierVexflow:.85,VoiceSpacingAddendVexflow:3,StaffDistance:7,BetweenStaffDistance:5,MinimumStaffLineDistance:4,BetweenStaffLinesDistance:1,MinNoteDistance:2};const original={...rules};const osmd={EngravingRules:rules};
assert.equal(d.normalize('constructor'),'original');assert.equal(d.normalize(null),'original');
d.configure(osmd,'compact');assert(rules.VoiceSpacingMultiplierVexflow<original.VoiceSpacingMultiplierVexflow);assert.equal(rules.MinimumStaffLineDistance,4);const compact={...rules};d.configure(osmd,'compact');assert.deepEqual(rules,compact);
d.configure(osmd,'spacious');assert(rules.VoiceSpacingAddendVexflow>3);assert(rules.MinimumStaffLineDistance>4);assert.equal(rules.BetweenStaffLinesDistance,1);assert.equal(rules.MinNoteDistance,2);d.configure(osmd,'original');assert.deepEqual(rules,original);
const missing={EngravingRules:{}};assert.equal(d.configure(missing,'compact').unsupported.length,5);assert.deepEqual(missing.EngravingRules,{});
if(process.argv.includes('--installed')){
 for(const f of ['studio-scene.js','stage-runtime.js'])vm.runInContext(read('static/'+f),ctx);
 const S=ctx.window.ScoreStage;assert.equal(S.normalized({}).effects.scoreSpacingPreset,'original');assert.equal(S.normalized({score_spacing_preset:'compact'}).effects.scoreSpacingPreset,'compact');assert.equal(S.normalized({score_spacing_preset:'unknown'}).effects.scoreSpacingPreset,'original');
 const stage=Object.create(S.Stage.prototype);stage.meta={};stage.settings=S.normalized({});stage.follower={};let reloaded=0;stage.load=()=>++reloaded;stage.setSettings({score_spacing_preset:'spacious'});assert.equal(reloaded,1);
 const app=read('static/app.js'),core=read('static/score-core.js');assert(app.includes("score_spacing_preset:window.ScoreLayoutDirectorV14.normalize($('scoreSpacingPreset').value)"));assert(app.includes("'scoreSpacingPreset'"));assert(core.includes('ScoreLayoutDirectorV14.configure(this.osmd,this.effects.scoreSpacingPreset)'));
 for(const f of ['index.html','render.html']){const html=read('static/'+f);assert(html.indexOf('/static/layout-director-v14.js')>=0);assert(html.indexOf('/static/layout-director-v14.js')<html.indexOf('/static/score-core.js'));}
 const spec=JSON.parse(read('tests/project_state_inventory.json'));assert(spec.ids.includes('scoreSpacingPreset'));assert.equal(spec.types.scoreSpacingPreset,'string');
}
console.log('PASS layout profiles: default restoration, no cumulative scaling, missing rules, clearance guard'+(process.argv.includes('--installed')?', shared runtime + reload + persistence wiring':''));
