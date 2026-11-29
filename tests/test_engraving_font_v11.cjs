const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=process.argv[2]||'.',read=f=>fs.readFileSync(path.join(root,'static',f),'utf8');
const ctx={};vm.createContext(ctx);for(const file of ['music-font-data.js','music-font.js'])vm.runInContext(read(file),ctx);
const F=ctx.ScoreMusicFont,original=['m','0','0','l','1','1'];const svg={svgNS:'http://www.w3.org/2000/svg'};
assert(Object.keys(ctx.ScoreMusicFontData.glyphs).length>=11);assert(!F.available());assert.throws(()=>F.render('petaluma',()=>{}));F.registerVendor();assert(F.available());F.tag(original,'vb');
assert.equal(F.select(original,svg),original);let replacement;F.render('petaluma',()=>{replacement=F.select(original,svg);assert.notEqual(replacement,original);assert.equal(F.select(original,svg),replacement);assert.equal(F.select(original,{}),original);assert.equal(F.select(['unmapped'],svg)[0],'unmapped');});assert.equal(F.select(original,svg),original);
assert.throws(()=>F.render('petaluma',()=>{throw Error('test');}));assert.equal(F.select(original,svg),original);
for(const f of ['index.html','render.html']){let h=read(f);assert(h.includes('engravingFontV11'));assert(h.indexOf('/static/music-font-data.js')<h.indexOf('/static/music-font.js'));assert(h.indexOf('/static/music-font.js')<h.indexOf('/static/score-core.js'));}
assert(read('vendor/opensheetmusicdisplay.min.js').includes('globalThis.ScoreMusicFont?.tag(l,e)'));
assert(read('vendor/opensheetmusicdisplay.min.js').includes('globalThis.ScoreMusicFont?.select(e,t)'));
assert(read('index.html').includes('value="petaluma"'));assert(read('studio-scene.js').includes("'chalk-sketch','petaluma'"));
console.log('PASS: local outline pack, scoped SVG substitution, classic restore, canvas exclusion, missing vendor guard, load order');
