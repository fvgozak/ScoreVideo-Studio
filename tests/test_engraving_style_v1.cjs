const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=process.argv[2]||'.';const read=f=>fs.readFileSync(path.join(root,'static',f),'utf8');
const ctx={window:{},document:{}};vm.createContext(ctx);
for(const f of ['engraving-style.js','studio-scene.js','stage-runtime.js','gpu-composer.js'])vm.runInContext(read(f),ctx,{filename:f});
const E=ctx.window.ScoreEngravingStyle,{linePath,glyphPath,profiles}=E._test;
const N=ctx.window.ScoreGpuComposer._test.normalizePath;
for(const style of ['classic','modern','jazz','manuscript','ink-sketch','chalk-sketch']){
 assert.equal(ctx.window.ScoreStudio.normalize({notationStyle:style}).notationStyle,style);
 assert.equal(ctx.window.ScoreStage.normalized({scene:{notationStyle:style}}).scene.notationStyle,style);
 assert(read('index.html').includes(`value="${style}"`));
}
assert.equal(ctx.window.ScoreStudio.normalize({notationStyle:'bogus'}).notationStyle,'classic');
for(const profile of Object.values(profiles)){
 const a=linePath('M10 20L110 20',profile);assert(a.startsWith('M10 20'));assert(a.endsWith('L110 20'));assert.notEqual(a,'M10 20L110 20');assert.equal(a,linePath('M10 20L110 20',profile));
 assert.equal(linePath('M0 0 A 5 5 0 1 0 10 10',profile),null);
 const g=glyphPath('M10 20C11 22 15 28 20 30Z',profile);assert(g.includes('20 30 Z'));assert.notEqual(g,'M10 20C11 22 15 28 20 30Z');
 assert.equal(N(g).d,N(glyphPath('M1010 2020C1011 2022 1015 2028 1020 2030Z',profile)).d,'translated glyph mask stays reusable');
 assert.equal(glyphPath('M0 0a 2 2 0 0 1 2 2',profile),null);
}
for(const f of ['index.html','render.html']){const h=read(f);assert(h.indexOf('/static/engraving-style.js')<h.indexOf('/static/score-core.js'));assert(h.includes('engravingStyleV1'));}
assert(read('score-core.js').includes('ScoreEngravingStyle?.apply(this.container,this.effects.notationStyle)'));
assert(read('stage-runtime.js').includes('notationStyle:s.scene.notationStyle'));
assert(read('app.js').includes("notationStyle:$('notationStyle').value"));
assert(read('app.js').includes("'notationStyle'"));
console.log('PASS: profiles, deterministic endpoints, translated glyph cache key, stage config, UI, shared load path');
