'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(process.argv[2]||'.'),read=p=>fs.readFileSync(path.join(root,p),'utf8'),MiB=1048576;
const {validSvg165,svgExercised165,validProfile166}=require(path.join(root,'static/batch-render-v20713.js'));
// Actual compose(), getSvg(), pruneTiles() run with a fake DOM/Image decoder
// and lightweight PIXI substitutes. No browser, WebGL or visual claims.
let active=0,peak=0,decodeCalls=0,failAt=null,settled=0,urlId=0;
const blobs=new Map();
class ImageMock{
 async decode(){active++;peak=Math.max(peak,active);decodeCalls++;try{this.xml=await blobs.get(this.src).text();await new Promise(r=>setTimeout(r,2));if(failAt&&this.xml.includes(failAt))throw Error('mock decode failure');this.width=1024;this.height=1024;}finally{active--;settled++;}}
 close(){this.closed=true;}
}
class NodeMock{
 constructor(attrs={},name='svg'){this.attrs={...attrs};this.localName=name;this.tagName=name;this.nodeName=name;this.nodeType=1;this.namespaceURI='http://www.w3.org/2000/svg';this.children=[];this.parentNode=null;this.style={setProperty(){},removeProperty(){}};this.viewBox={baseVal:{x:0,y:0,width:8192,height:1024}};this.classList={contains(){return false;},remove(){}};this.textContent='';}
 get childNodes(){return this.children;}get firstChild(){return this.children[0]||null;}get firstElementChild(){return this.firstChild;}get parentElement(){return this.parentNode;}get attributes(){return Object.entries(this.attrs).map(([name,value])=>({name,value,localName:name,nodeName:name,nodeValue:value}));}
 getAttribute(k){return this.attrs[k]??null;}hasAttribute(k){return k in this.attrs;}setAttribute(k,v){this.attrs[k]=String(v);}removeAttribute(k){delete this.attrs[k];}
 cloneNode(deep=false){const n=new NodeMock(this.attrs,this.localName);n.textContent=this.textContent;if(deep)for(const child of this.children)n.appendChild(child.cloneNode(true));return n;}
 insertBefore(node,before){if(node.parentNode)node.parentNode.removeChild(node);const i=this.children.indexOf(before);this.children.splice(i<0?this.children.length:i,0,node);node.parentNode=this;return node;}
 appendChild(node){return this.insertBefore(node,null);}removeChild(node){const i=this.children.indexOf(node);if(i<0)throw Error('Not a child');this.children.splice(i,1);node.parentNode=null;return node;}remove(){if(this.parentNode)this.parentNode.removeChild(this);}
 matches(selector){return selector.split(',').some(s=>s.trim()===this.localName);}closest(selector){return this.matches(selector)?this:this.parentNode?.closest(selector)||null;}
 querySelectorAll(selector){return this.children.flatMap(n=>[...(n.matches(selector)?[n]:[]),...n.querySelectorAll(selector)]);}querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
 getElementsByTagName(name){return this.querySelectorAll(name);}getBoundingClientRect(){return rect(8192,1024);}getBBox(){return {x:0,y:0,width:8192,height:1024};}
 get outerHTML(){const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');return `<${this.localName}${Object.entries(this.attrs).map(([k,v])=>` ${k}="${esc(v)}"`).join('')}>${esc(this.textContent)}${this.children.map(n=>n.outerHTML).join('')}</${this.localName}>`;}
}
class ContainerMock{constructor(){this.children=[];}addChild(...x){this.children.push(...x);return x[0];}removeChildren(){this.children=[];}clear(){return this;}rect(){return this;}fill(){return this;}}
const rect=(width,height)=>({left:0,top:0,right:width,bottom:height,width,height});
const ctx={window:{},performance:{now:()=>Date.now()},document:{createElementNS:(_ns,name)=>new NodeMock({},name)},Blob,Image:ImageMock,XMLSerializer:class{serializeToString(x){return x.outerHTML;}},URL:{createObjectURL(b){const u='mock:'+(++urlId);blobs.set(u,b);return u;},revokeObjectURL(u){blobs.delete(u);}}};
vm.createContext(ctx);vm.runInContext(read('static/gpu-composer.js'),ctx,{filename:path.join(root,'static/gpu-composer.js')});
const C=ctx.window.ScoreGpuComposer._test.GPUComposer;
function fixture(memory,draw=false){
 const svg=new NodeMock({width:'8192',height:'1024',viewBox:'0 0 8192 1024'}),viewport={clientWidth:4096,getBoundingClientRect:()=>rect(4096,1024),querySelectorAll:()=>[],querySelector:()=>null},scoreWindow={getBoundingClientRect:()=>rect(4096,1024),querySelectorAll:()=>[svg]};
 const stage={viewport,scoreWindow,meta:{},settings:{width:4096,height:1024,scoreVisible:true,scoreRegion:{cropTopPercent:0,panelColor:'#ffffff',panelOpacity:1},effects:{drawScore:draw,paper:'#ffffff'},scene:{notationStyle:'default'}},follower:{activeNodes:[]}};
 // Instantiate the actual constructor so native caches and counters added
 // by SVG slicing/prefetch versions are initialized by their owner. Do not
 // fabricate unknown cache fields or suppress exceptions in native methods.
 const app={canvas:{width:4096,height:1024},stage:new ContainerMock(),renderer:{width:4096,height:1024,type:1,gl:{getParameter:()=>4096}},render(){}};
 const PIXI={Container:ContainerMock,Graphics:ContainerMock};
 const c=new C(app,PIXI,stage);
 assert.equal(c.stage,stage);assert(c.tileCache);assert(c.svgCache);
 Object.assign(c,{css:'',cacheHits:0,cacheMisses:0,maxTileBytes:128*MiB,getPhoto:async()=>null,placeAtmosphere:async()=>{},pruneEffects(){},pruneHeadTints(){},place(image,box){this.placed.push([image.xml,box.x,box.y]);}});
 if(memory!==undefined)c.configureSvg165(memory);
 return {c,svg,stage};
}
const full=rect(8192,1024),tiles=ctx.window.ScoreGpuComposer._test.tileRange(full,rect(4096,1024),1,1),key=t=>`${t.ix}:${t.iy}:${t.width.toFixed(2)}:${t.height.toFixed(2)}:8192.00:1024.00`,crop=t=>({full,visible:t.visible,width:Math.ceil(t.width),height:Math.ceil(t.height)});
async function seed(f,indices){for(const i of indices)await f.c.getSvg(f.svg,f.stage,'',crop(tiles[i]),key(tiles[i]),'live');}
function reset(){assert.equal(active,0);peak=decodeCalls=settled=0;failAt=null;}
function summary(f,m){return {svgDecodes:m.svgDecodes,rasterCachePeakBytes:m.rasterCacheBytes,svgOptimization165:{version:'2.0.7.16.6.2',enabled:true,stats:{...f.c.svg165}}};}
(async()=>{
 // Same actual compose path: alternating cached tiles mean neither adjacent
 // pair has two misses. Old V165 would never run a pair in this scenario.
 const base=fixture(),opt=fixture(32);await seed(base,[1,3]);await seed(opt,[1,3]);reset();
 const b=await base.c.compose(0);assert.equal(peak,1);assert.equal(b.svgDecodes,2);assert.equal(b.tileCacheHits,2);
 reset();const m=await opt.c.compose(0),s=opt.c.svg165;
 assert.equal(peak,2);assert.equal(decodeCalls,2);assert.equal(settled,2);assert.equal(active,0);assert.equal(s.scans,1);assert.equal(s.batches,1);assert.equal(s.prepared,2);assert.equal(s.reused,2);assert.equal(s.misses,2);assert.equal(s.pruneCalls,1);assert.equal(s.actualBudgetBytes,512*MiB);assert.equal(m.svgDecodes,2);assert.equal(m.tileCacheHits,2);assert.equal(m.rasterCacheBytes,b.rasterCacheBytes);assert.deepEqual(JSON.parse(JSON.stringify(opt.c.placed)),JSON.parse(JSON.stringify(base.c.placed)),'native placement order and SVG crop data preserved');
 const proof=summary(opt,m);assert(validSvg165(proof));assert(svgExercised165(proof));
 reset();const again=await opt.c.compose(1);assert.equal(decodeCalls,0);assert.equal(again.svgDecodes,0);assert.equal(again.tileCacheHits,4);assert.equal(s.batches,1);assert.equal(s.reused,2);assert.equal(s.pruneCalls,2);
 // An inactive helper may look fast and have a larger budget/working set;
 // the V207165 real report contained exactly this misleading combination.
 const inactive=structuredClone(proof);Object.assign(inactive.svgOptimization165.stats,{batches:0,oversizedBatches:0,requests:0,misses:0,maxConcurrent:0,prepared:0,reused:0,eligibleMisses:0});inactive.svgDecodes=144;inactive.rasterCachePeakBytes=413790208;assert(validSvg165(inactive));assert(!svgExercised165(inactive));
 const previous={svgDecodes:144,rasterCachePeakBytes:413790208,svgOptimization165:{version:'2.0.7.16.5',enabled:true,stats:{enabled:true,originalBudgetBytes:128*MiB,budgetBytes:256*MiB,batches:0,requests:0,misses:0,decodeWallMs:0,maxConcurrent:0}}};assert(!svgExercised165(previous));
 for(const mod of [x=>x.svgOptimization165.stats.reused--,x=>x.svgOptimization165.stats.unverified++,x=>x.svgOptimization165.stats.budgetMismatches++,x=>x.svgOptimization165.stats.actualBudgetBytes=128*MiB,x=>x.svgOptimization165.stats.pruneCalls=0,x=>x.svgPrefetchStats={enabled:true},x=>x.svgDecodes=0]){const x=structuredClone(proof);mod(x);assert(!svgExercised165(x));}
 const lone=fixture(8);await seed(lone,[0,1,2]);reset();await lone.c.compose(0);assert.equal(peak,1);assert.equal(lone.c.svg165.skippedSingle,1);assert.equal(lone.c.svg165.batches,0);
 const live=fixture(8,true);reset();await live.c.compose(0);assert.equal(peak,1);assert.equal(live.c.svg165.skippedLiveReveal,1);assert.equal(live.c.svg165.batches,0);
 const mask=fixture(8,true);reset();const mm={svgDecodes:0,svgDecodeMs:0};mask.c.frameNumber=1;await mask.c.prefetchVisible165([tiles[0]],mask.svg,mask.stage,full,1,1,true,mm);assert.equal(peak,2);assert.equal(mask.c.svg165.prepared,2);for(const v of ['staff','full'])await mask.c.getSvg(mask.svg,mask.stage,'',crop(tiles[0]),key(tiles[0]),v);assert.equal(mask.c.svg165.reused,2);
 const bad=fixture(8);reset();failAt='0 0 1024 1024';await assert.rejects(bad.c.compose(0),/mock decode failure/);assert.equal(settled,2);assert.equal(active,0);assert.equal(bad.c.svg165.prepared,0);reset();
 // Native eviction may retain a current-frame working set above the nominal
 // limit. Report it explicitly instead of treating it as cache growth proof.
 const low=fixture(4);assert.equal(low.c.maxTileBytes,128*MiB);low.c.frameNumber=1;const im={close(){}};low.c.tileCache.set('protected',{image:im,bytes:400*MiB,usedFrame:1});low.c.tileBytes=400*MiB;low.c.pruneTiles();assert.equal(low.c.svg165.peakAfterPruneBytes,400*MiB);assert.equal(low.c.svg165.overBudgetPruneCalls,1);low.c.frameNumber++;low.c.pruneTiles();assert.equal(low.c.tileBytes,0);assert.equal(low.c.tileCache.size,0);
 const high=fixture();high.c.maxTileBytes=768*MiB;high.c.configureSvg165(32);assert.equal(high.c.maxTileBytes,768*MiB);const unknown=fixture(null);assert.equal(unknown.c.maxTileBytes,128*MiB);assert(!validProfile166({version:'2.0.7.16.6',seconds:5},5));
 for(const l of ['ko','en','ja'])assert(JSON.parse(read(`static/locales/${l}.json`)).messages['batch20713.svgInactive1661']);
 // Camera branch uses a different canonical grid and key format. Exercise
 // all three zoom modes through compose, with nonadjacent cached tiles.
 for(const mode of ['dynamic','continuous-points','points']){
   const cam=f=>{Object.assign(f.svg,{clientWidth:8192,clientHeight:1024});Object.assign(f.stage.follower,{cameraMode:mode,cameraAccents:[{}],cameraPoints:[{}],container:{contains:n=>n===f.svg}});return f;};
   const cb=cam(fixture()),co=cam(fixture(32));
   const stable=ctx.window.ScoreGpuComposer._test.cameraTiles(cb.svg,full,rect(4096,1024),1,1,4096);
   assert(stable.length>4);assert(stable.every(t=>t.key.startsWith('camera-grid-v1:')));
   for(const f of [cb,co])for(let i=1;i<stable.length;i+=2)await f.c.getSvg(f.svg,f.stage,'',stable[i].crop,stable[i].key,'live');
   reset();const b=await cb.c.compose(0);assert.equal(peak,1);
   reset();const m=await co.c.compose(0),s=co.c.svg165;assert.equal(peak,2);assert.equal(s.cameraScans,1);assert(s.cameraBatches>0);assert.equal(s.oversizedScans,0);assert.equal(s.oversizedBatches,0);assert.equal(s.prepared,s.reused);assert(s.reused>0);assert.equal(s.unverified,0);assert.equal(m.svgDecodes,b.svgDecodes);assert.equal(m.tileCacheHits,b.tileCacheHits);assert.equal(m.rasterCacheBytes,b.rasterCacheBytes);
   assert.deepEqual(JSON.parse(JSON.stringify(co.c.placed)),JSON.parse(JSON.stringify(cb.c.placed)),'camera native key/crop/placement parity');
   assert([...co.c.tileCache.keys()].every(k=>k.includes(':camera-grid-v1:')));assert(svgExercised165(summary(co,m)));
   reset();await co.c.compose(1);assert.equal(decodeCalls,0);assert.equal(s.cameraScans,2);
   // Existing look-ahead must not compete with frame-local decode pairs.
   const future=cam(fixture(32));future.c.configurePrefetch(true);reset();await future.c.compose(0);assert.equal(peak,1);assert.equal(future.c.svg165.cameraBatches,0);assert.equal(future.c.svg165.skippedFuturePrefetch,1);assert(future.c.prefetchCandidates.length>0);
 }
 console.log('PASS V2071662: actual compose camera grid, three zoom modes, canonical keys/crops, bounded native parallel decoding, cache reuse and future-prefetch exclusion');
 console.log('PASS V2071661: native constructor + actual compose/getSvg/prune control flow (mock image/GPU); nonadjacent misses, 2-way decode, placement order, cache accounting, live-reveal guard, mask pair, failure settlement, over-budget evidence, no-op rejection and old-profile invalidation');
})().catch(e=>{console.error(e);process.exitCode=1;});
