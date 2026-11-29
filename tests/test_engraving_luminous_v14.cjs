const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const base=process.argv[2]||'.',ctx={window:{}};vm.createContext(ctx);
for(const f of ['engraving-style.js','studio-scene.js','stage-runtime.js'])vm.runInContext(fs.readFileSync(path.join(base,'static',f),'utf8'),ctx);
const E=ctx.window.ScoreEngravingStyle, n=v=>JSON.stringify(E.normalizeLuminous(v));
assert.equal(n(null),' {"strength":0,"radius":3}'.trim());assert.equal(n({strength:120,radius:0}),' {"strength":100,"radius":1}'.trim());assert.equal(n({strength:-1,radius:9}),' {"strength":0,"radius":6}'.trim());assert.equal(n({strength:'',radius:NaN}),n(null));
assert.equal(JSON.stringify(ctx.window.ScoreStage.normalized({scene:{engravingLuminous:{strength:75,radius:4}}}).scene.engravingLuminous),n({strength:75,radius:4}));
assert.equal(JSON.stringify(ctx.window.ScoreStage.normalized({}).scene.engravingLuminous),n(null));
console.log('PASS: bounded luminous settings, default disabled, shared Stage normalization');
