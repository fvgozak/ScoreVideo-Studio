const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const base=process.argv[2]||'.',ctx={window:{}};vm.createContext(ctx);
for(const f of ['engraving-style.js','studio-scene.js','stage-runtime.js'])vm.runInContext(fs.readFileSync(path.join(base,'static',f),'utf8'),ctx);
const E=ctx.window.ScoreEngravingStyle;
assert.equal(E.materialKey(null),'none:65');assert.equal(E.materialKey({kind:'unknown',strength:400}),'none:100');assert.equal(E.materialKey({kind:'chalk',strength:-1}),'chalk:0');assert.equal(E.materialKey({kind:'ink',strength:''}),'ink:65');
for(const kind of ['none','ink','pencil','chalk']){const v={kind,strength:75},t=E._test.materialTile(v);assert.equal(E.materialKey(ctx.window.ScoreStage.normalized({scene:{engravingMaterial:v}}).scene.engravingMaterial),`${kind}:75`);assert.equal(JSON.stringify(t),JSON.stringify(E._test.materialTile(v)));assert.equal(E._test.materialTile({kind,strength:0}).length,0);if(kind!=='none'){assert.equal(t.length,5);assert(t.every(x=>x.gray>=0&&x.gray<255&&x.d.length<50000));assert(t.every((x,i)=>!i||x.gray<t[i-1].gray));}}
assert.notEqual(JSON.stringify(E._test.materialTile({kind:'chalk',strength:100})),JSON.stringify(E._test.materialTile({kind:'pencil',strength:100})));
console.log('PASS: material normalization, deterministic bounded grain, shared stage settings');
