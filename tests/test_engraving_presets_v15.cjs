const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=process.argv[2]||'.';
const installed=path.join(root,'static','engraving-presets-v15.js');
const engine=require(path.resolve(fs.existsSync(installed)?installed:path.join(__dirname,'../scripts/patches/engraving_presets_v15.js')));
const schema={style:{id:'notationStyle',options:['classic','chalkSketch']},staff:{id:'staffThickness',min:50,max:200,step:5},material:{id:'engravingMaterial',options:['none','chalk']}};
const nodes={notationStyle:{value:'classic'},staffThickness:{value:'100'},engravingMaterial:{value:'none'},luminousStrength:{value:'75'},luminousSpread:{value:'3'},glowColor:{value:'#aaccff'},themeColor:{value:'#ffeedd'},scoreColorPreset:{value:'aurora'},zoom:{value:'1.9'}};
const before=JSON.stringify(nodes);let commits=0;const get=k=>nodes[k],commit=()=>commits++;
const v={style:'chalkSketch',staff:'140',material:'chalk'};
assert(engine.apply(schema,v,get,commit));assert.equal(commits,1);assert.deepEqual(engine.read(schema,get),v);
for(const k of ['luminousStrength','luminousSpread','glowColor','themeColor','scoreColorPreset','zoom'])assert.deepEqual(nodes[k],JSON.parse(before)[k]);
assert.equal(engine.apply(schema,v,get,commit),false);assert.equal(commits,1);
for(const bad of [{...v,glowColor:'#ff0000'},{...v,staff:'999'},{...v,staff:'NaN'},{...v,staff:'142'},{...v,material:'invalid'},{...v,style:12},{style:'classic'}])assert.throws(()=>engine.apply(schema,bad,get,commit));
assert.equal(commits,1);assert.deepEqual(engine.read(schema,get),v);
const data=engine.encodePreset(schema,'My chalk',v);assert.deepEqual(engine.parsePreset(schema,JSON.parse(JSON.stringify(data))),{name:'My chalk',values:v});assert.throws(()=>engine.parsePreset(schema,{...data,schema_version:2}));assert.throws(()=>engine.parsePreset(schema,{...data,name:'  '}));
if(fs.existsSync(installed)){
 const app=fs.readFileSync(path.join(root,'static/app.js'),'utf8'),html=fs.readFileSync(path.join(root,'static/index.html'),'utf8');
 const match=app.match(/ScoreEngravingPresetsV15\.mount\(\{\.\.\.(\{[^\n]+\}),commit:queueApply\}\);/);
 assert(match,'installed config');const config=JSON.parse(match[1]);assert.equal(config.builtins.length,8);
 const ids=Object.values(config.schema).map(f=>f.id);assert.equal(new Set(ids).size,ids.length);assert(ids.every(id=>!/(glow|luminous|palette|color|background|keyboard)/i.test(id)));
 for(const p of config.builtins)assert.deepEqual(engine.validate(config.schema,p.values),p.values);
 assert(html.indexOf('engraving-presets-v15.js')<html.lastIndexOf('/app.js'));
}
console.log('PASS: preset validation, roundtrip, single commit, no glow/palette mutations');
