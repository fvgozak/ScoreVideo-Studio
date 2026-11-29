const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(process.argv[2]||'.'),api=require(path.join(root,'static/cinematic/adaptive-composition-v206.js'));
const base={layout:'horizontal',visible:true,zoom:.9,engravingHeight:220,titleBottom:110,headWidth:13,pointZoom:1,piano:true,dynamic:true,portraitCamera:true,keyboardDepth:.16};
for(const [aspect,width,height] of [['16:9',1920,1080],['1:1',1080,1080],['9:16',1080,1920]]){
 const p=api.propose({...base,aspect,width,height});assert.equal(p.status,'ok');assert.equal(p.values.scoreAreaWidth,'100');assert.equal(p.values.scoreAreaX,'50');
}
const html=fs.readFileSync(path.join(root,'static/index.html'),'utf8');const toolbar=html.slice(html.indexOf('<div class="preview-zoom-bar"'),html.indexOf('<div class="preview-surround"'));const aspect=toolbar.slice(toolbar.indexOf('class="preview-aspect-control"'),toolbar.indexOf('<label for="zoom">'));
for(const id of ['compositionAnalyze206','compositionApply206','compositionUndo206']){assert.equal(html.split(`id="${id}"`).length,2);assert(aspect.includes(`id="${id}"`));}
assert(/id="compositionApply206" disabled/.test(aspect));assert(/id="zoom" type="range" min="0.55" max="2" step="0.05"/.test(toolbar));
assert(toolbar.includes('id="compositionSummary206"'));assert(toolbar.includes('id="compositionStatus206"'));
const css=fs.readFileSync(path.join(root,'static/workspace-ui.css'),'utf8');assert(css.includes('flex:0 0 72px;width:72px;min-width:72px;max-width:72px'));
console.log('PASS: full width 3 aspect ratios; unique toolbar controls; disabled apply before analysis; unchanged zoom range and compact slider');
