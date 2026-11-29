const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const ctx={window:{}};vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(process.argv[2]||'.','static/gpu-composer.js'),'utf8'),ctx);
const {cameraTiles,tileRange}=ctx.window.ScoreGpuComposer._test;
const svg={clientWidth:45000,clientHeight:520};
let old=new Set(),next=new Map();let requests=0;
for(let i=0;i<=120;i++){
 const z=1+.6*Math.sin(Math.PI*i/120)**2,full={left:-12000*z-i*2,top:-20*z,width:45000*z,height:520*z};
 const visible={left:0,right:1920,top:0,bottom:540};
 const tiles=cameraTiles(svg,full,visible,1,1,8192);assert.ok(tiles.length);
 for(const t of tiles){requests++;assert.ok(t.crop.width<=1024&&t.crop.height<=1024);assert.ok(t.crop.width>0&&t.crop.height>0);const previous=next.get(t.key);if(previous)assert.equal(JSON.stringify(t.crop),previous);else next.set(t.key,JSON.stringify(t.crop));
  assert.ok(Math.abs(t.rect.left-(full.left+t.crop.visible.left/svg.clientWidth*full.width))<1e-7);
  assert.ok(Math.abs(t.rect.width-t.crop.visible.width/svg.clientWidth*full.width)<1e-7);
 }
 for(const t of tileRange(full,visible,1,1))old.add(`${t.ix}:${t.iy}:${t.width.toFixed(2)}:${t.height.toFixed(2)}:${full.width.toFixed(2)}:${full.height.toFixed(2)}`);
}
assert.ok(next.size<old.size/10);assert.equal(cameraTiles({clientWidth:0,clientHeight:520},{width:1,height:1},{},1,1,8192),null);
const a=cameraTiles(svg,{left:0,top:0,width:45000,height:520},{left:0,top:0,right:1920,bottom:520},1,1,8192);
const b=cameraTiles(svg,{left:0,top:0,width:45000,height:520},{left:0,top:0,right:1920,bottom:520},2,2,8192);assert.notEqual(a[0].key,b[0].key);
console.log('PASS: stable camera tile keys, source crop identity, exact destination geometry, resolution invalidation; old keys',old.size,'new keys',next.size,'new requests',requests);
