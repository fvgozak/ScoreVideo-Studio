'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(process.argv[2]||'.');const ctx={window:{}};vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root,'static/gpu-composer.js'),'utf8'),ctx);
const C=ctx.window.ScoreGpuComposer._test.GPUComposer,c=Object.create(C.prototype);
Object.assign(c,{sliceStats:{},svgIds:new WeakMap(),nextSvgId:0,frameNumber:0});
const svg={clientWidth:8192,clientHeight:512},r={width:8192,height:512};
for(let i=0;i<600;i++){c.frameNumber++;c.trackSvgGrid1666(svg,'camera','8192:512:1024',r,1,1);}
let a=c.sliceStats.gridAudit1666;assert.equal(a.observations,600);assert.equal(a.changes,0);assert.equal(a.entries.length,1);
for(let i=0;i<20;i++){c.frameNumber++;c.trackSvgGrid1666(svg,'camera',`grid:${i}`,r,1,1);}
assert.equal(a.changes,20);assert.equal(a.entries[0].changes,20);assert.equal(a.transitions.length,16);
for(let i=0;i<12;i++)c.trackSvgGrid1666({clientWidth:8192,clientHeight:512},'oversized','grid',r,1,1);
assert.equal(a.entries.length,8);assert.equal(a.overflow,5);assert.equal(a.paths.camera,620);assert.equal(a.paths.oversized,12);
assert.equal(a.observations,632);assert.equal(a.version,'2.0.7.16.6.6');
assert(JSON.stringify(a).length<20000);
const src=fs.readFileSync(path.join(root,'static/gpu-composer.js'),'utf8');assert(src.includes('resourceAudit1666'));assert(src.includes('metrics.svgSliceStats={...this.sliceStats}'));assert(src.includes('partialAllowed'));
console.log('PASS: bounded SVG grid audit, stable camera keys, transition and per-path counters, report wiring');
