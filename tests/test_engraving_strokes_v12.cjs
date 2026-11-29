const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=process.argv[2]||'.',read=f=>fs.readFileSync(path.join(root,'static',f),'utf8');
const ctx={window:{},document:{}};vm.createContext(ctx);for(const f of ['engraving-style.js','studio-scene.js','stage-runtime.js'])vm.runInContext(read(f),ctx);
const E=ctx.window.ScoreEngravingStyle,beam=E._test.beamPath;
assert.equal(E.strokeKey(undefined),'100:100:100:0');assert.equal(E.strokeKey({staff:'foo',stem:999,beam:-1,rough:Infinity}),'100:180:60:0');assert.equal(E.strokeKey({staff:null,stem:'',beam:'',rough:null}),'100:100:100:0');
assert.equal(beam('M0 0L0 5L100 15L100 10Z',1.4,0),'M0 -1L0 6L100 16L100 9Z');
assert.equal(beam('M0 5L0 0L100 10L100 15Z',.6,0),'M0 4L0 1L100 11L100 14Z');
assert.equal(beam('M0 0Q1 2 3 4Z',1,100),null);
const d=beam('M0 0L0 5L100 15L100 10Z',1.2,100);assert.equal(d,beam('M0 0L0 5L100 15L100 10Z',1.2,100));assert(d.startsWith('M0 -0.5L0 5.5'));assert(d.includes('L100 15.5L100 9.5'));
for(const style of ['classic','modern','jazz','manuscript','ink-sketch','chalk-sketch','petaluma']){
 const scene={notationStyle:style,engravingStrokes:{staff:125,stem:150,beam:120,rough:40}};assert.equal(E.strokeKey(ctx.window.ScoreStage.normalized({scene}).scene.engravingStrokes),'125:150:120:40');
}
assert(read('stage-runtime.js').includes('engravingStrokes:s.scene.engravingStrokes'));assert(read('score-core.js').includes('ScoreEngravingStyle?.applyStrokes'));assert(read('index.html').includes('engravingStrokeReset'));
for(const f of ['index.html','render.html'])assert(read(f).includes('engravingStrokesV12'));
console.log('PASS: normalization, bounded beam geometry, deterministic stroke paths, shared stage configuration');
