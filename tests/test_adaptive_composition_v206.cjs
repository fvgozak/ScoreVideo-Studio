const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const root=path.resolve(process.argv[2]||'.'),api=require(path.join(root,'static/cinematic/adaptive-composition-v206.js'));
const base={layout:'horizontal',visible:true,zoom:.9,engravingHeight:220,titleBottom:110,headWidth:13,pointZoom:1,piano:true,dynamic:true,portraitCamera:true,keyboardDepth:.16};
for(const [aspect,width,height] of [['16:9',1920,1080],['1:1',1080,1080],['9:16',1080,1920]]){
 const i={...base,aspect,width,height};const old=JSON.stringify(i),p=api.propose(i);assert.equal(p.status,'ok');assert.equal(JSON.stringify(i),old);assert.deepEqual(p,api.propose(i));const v=p.values;assert(Number(v.zoom)>=.55&&Number(v.zoom)<=2);assert(Number(v.scoreMarginTop)+Number(v.scoreAreaHeight)+Number(v.scoreMarginBottom)<=100);assert(p.metrics.estimatedHeight<p.metrics.regionHeight);assert(Number(v.scoreMarginTop)*height/100>i.titleBottom);assert((Number(v.scoreMarginTop)+Number(v.scoreAreaHeight))*height/100<height*(1-p.metrics.keyboardDepth));assert.equal(v.scoreCropTop,'0');assert.equal(v.pianoVerticalOffset,'0');
 const scaled=api.propose({...i,width:width*2,height:height*2,engravingHeight:i.engravingHeight*2,titleBottom:i.titleBottom*2,headWidth:i.headWidth*2});assert.deepEqual(scaled.values,v);
 const without=api.propose({...i,piano:false});assert.equal(without.status,'ok');assert(!('pianoVerticalOffset' in without.values));assert.equal(without.metrics.keyboardDepth,0);
 const zoom=api.propose({...i,pointZoom:1.6});assert.equal(zoom.status,'ok');assert(zoom.metrics.estimatedHeight<zoom.metrics.regionHeight);
 console.log(aspect,JSON.stringify(v));
}
for(const [x,reason] of [[{aspect:'4:3'},'aspect'],[{layout:'vertical'},'layout'],[{visible:false},'layout'],[{engravingHeight:NaN},'geometry'],[{engravingHeight:99999},'space'],[{titleBottom:950},'space']])assert.equal(api.propose({...base,aspect:'16:9',width:1920,height:1080,...x}).reason,reason);
const app=fs.readFileSync(path.join(root,'static/app.js'),'utf8'),html=fs.readFileSync(path.join(root,'static/index.html'),'utf8');for(const id of ['compositionAnalyze206','compositionApply206','compositionUndo206']){assert(html.includes(`id="${id}"`));assert(app.includes(id));}assert(html.indexOf('adaptive-composition-v206.js')<html.indexOf('/static/app.js?'));assert(app.includes('engine.verify(stage,d.result)'));assert(app.includes('setValues(baseline)'));assert(app.includes('d.revision!==revision'));console.log('PASS: 3 aspect ratios, bounds, scale invariance, immutable proposals, point zoom reservation, invalid geometry, editor wiring');
// Exercise the actual editor listener block using isolated controls and a mocked Stage commit.
(async()=>{
 const vm=require('node:vm');const source=app.slice(app.indexOf(' // Adaptive Composition V206:'),app.indexOf(' // A narrow debug hook'));
 const ids=[...api.keys,'compositionAnalyze206','compositionApply206','compositionUndo206','compositionProposal206','compositionSummary206','compositionStatus206','aspectRatio','uploadButton'];
 const nodes=Object.fromEntries(ids.map(id=>[id,{value:'0',hidden:false,disabled:false,events:{},addEventListener(k,f){this.events[k]=f;}}]));
 Object.assign(nodes.zoom,{value:'0.90'});nodes.aspectRatio.value='16:9';
 const i={...base,aspect:'16:9',width:1920,height:1080};const fake={...api,inspect:()=>i,verify:()=>state.good};const state={good:true,commits:0};
 const ctx={nodes,state,console,document:{addEventListener(){}},window:{ScoreAdaptiveCompositionV206:fake,ScoreI18n:{t:(k)=>k}},Promise};
 vm.runInNewContext(`let project={},stage={follower:{}},revision=0,applySerial=Promise.resolve(),renderUiActive=false,offlineActive=false,webmRecorder=null,performanceBusy=false,exportGeometry=false;const $=k=>nodes[k],previewPaused=()=>true,queueApply=()=>{revision++;state.commits++;};${source}\n globalThis.bump=()=>revision++;`,ctx);
 const fire=id=>nodes[id].events.click();const read=()=>Object.fromEntries(api.keys.map(k=>[k,nodes[k].value]));const before=read();
 await fire('compositionAnalyze206');assert.deepEqual(read(),before);assert.equal(state.commits,0);assert.equal(nodes.compositionProposal206.hidden,false);
 await fire('compositionApply206');assert.equal(state.commits,1);assert.equal(nodes.compositionUndo206.hidden,false);assert.equal(ctx.window.ScoreCompositionEditorV206.report().status,'applied');
 await fire('compositionUndo206');assert.deepEqual(read(),before);assert.equal(state.commits,2);
 await fire('compositionAnalyze206');ctx.bump();await fire('compositionApply206');assert.equal(state.commits,2);assert.deepEqual(read(),before);
 state.good=false;await fire('compositionAnalyze206');await fire('compositionApply206');assert.equal(state.commits,4);assert.deepEqual(read(),before);assert.equal(ctx.window.ScoreCompositionEditorV206.report().status,'restored');
 console.log('PASS: actual editor handlers: analyze read-only, one commit, undo, stale rejection, failed validation restoration (mock Stage)');
})().catch(e=>{console.error(e);process.exitCode=1;});
