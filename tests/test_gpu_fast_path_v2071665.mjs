import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,cpSync,mkdtempSync,rmSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import vm from 'node:vm';
const root=resolve(process.argv[2]||'.'),read=p=>readFileSync(join(root,p),'utf8');
const {DynamicFXRenderer:After}=await import(pathToFileURL(join(root,'static/dynamic-fx/renderer.js')));
const {DEFAULTS}=await import(pathToFileURL(join(root,'static/dynamic-fx/dynamics.js')));
const temp=mkdtempSync(join(tmpdir(),'sm-fast-'));
try{
 cpSync(join(root,'static/dynamic-fx'),temp,{recursive:true});
 writeFileSync(join(temp,'renderer.js'),read('artifacts/gpu-fast-path-v2071665-backup/static/dynamic-fx/renderer.js'));
 const {DynamicFXRenderer:Before}=await import(pathToFileURL(join(temp,'renderer.js')));
 function fixture(){let id=0,program=null;const calls=[],stats={locations:0,max:0,rects:0},constants=new Map();
 const serial=v=>ArrayBuffer.isView(v)?Array.from(v):v;
 const gl=new Proxy({}, {get(t,k){if(k==='getUniformLocation')return (p,n)=>{stats.locations++;return n==='uTextureMode'?null:{program:p.id,name:n};};
  if(k==='getParameter')return p=>{if(p==='MAX_TEXTURE_SIZE'){stats.max++;return 8192;}return 4;};
  if(k==='getShaderParameter'||k==='getProgramParameter')return ()=>true;
  if(k==='checkFramebufferStatus')return ()=>'FRAMEBUFFER_COMPLETE';
  if(k.startsWith('create'))return ()=>({id:++id,kind:k});
  if(k.toUpperCase()===k)return k==='TEXTURE0'?100:k;
  return (...args)=>{if(k==='useProgram')program=args[0];if(k.startsWith('uniform')&&args[0]!==null)assert.equal(args[0].program,program.id,'location belongs to current program');calls.push([k,...args.map(serial)]);};
 }});
 const canvas={width:300,height:150,clientWidth:640,clientHeight:360,getContext:()=>gl,getBoundingClientRect(){stats.rects++;return {width:640,height:360};}};
 return {canvas,stats,calls};}
 const song={time:0,voices:[],notes:[{midi:60,start:.1,end:1,velocity:100,staffColor:[.3,.7,.9]}],keyLights(){const a=new Float32Array(352);a.set([.3,.7,.9,.8],4*39);return a;},keyPressTargets(){const a=new Float32Array(88);a[39]=1;return a;}};
 const field={vertexData:()=>[0,0,.5,.3,.7,.9,.6,25,3,0]};
 const a=fixture(),b=fixture(),settings={...DEFAULTS,showNotes:true,showGlow:true,showHitline:true,showParticles:true,noteBarMode:'both',boundaryLight:{styleId:0}};
 const old=new Before(a.canvas,{...settings}),next=new After(b.canvas,{...settings});
 // Ignore setup calls, compare actual GL calls/arguments across note effects, camera, MSAA and resizing.
 a.calls.length=b.calls.length=0;const lookups=b.stats.locations;
 for(let i=0;i<12;i++){
   song.time=i/10;
   if(i===4){a.canvas.clientWidth=b.canvas.clientWidth=1080;a.canvas.clientHeight=b.canvas.clientHeight=1920;}
   if(i===7){old.settings.boundaryLight=next.settings.boundaryLight={styleId:3,strength:1};}
   if(i===9){a.canvas.clientWidth=b.canvas.clientWidth=0;a.canvas.clientHeight=b.canvas.clientHeight=0;}
   old.frame(song,field,1/60);next.frame(song,field,1/60);
 }
 assert.deepEqual(b.calls,a.calls,'same GL draw/upload/uniform command sequence and values');
 assert.equal(b.stats.locations,lookups);assert.equal(b.stats.max,1);assert.equal(b.stats.rects,3);assert.equal(next.fastPath1665.targetRebuilds,3);
 assert.equal(next.fastPath1665.uniformLookups,lookups);assert.equal(next.fastPath1665.resizeChecks,12);assert(a.stats.locations>b.stats.locations);assert(a.stats.max>b.stats.max);assert.equal(a.stats.rects,12);
 const same=fixture();same.canvas.width=640;same.canvas.height=360;const r=new After(same.canvas,{...settings});r.resize();assert(r.screen&&r.emission);r.resize();assert.equal(r.fastPath1665.targetRebuilds,1);r.dispose();old.dispose();next.dispose();
 console.log(`PASS: real renderer mock GL draw-command parity; location lookups ${a.stats.locations} -> ${b.stats.locations}, MAX_TEXTURE_SIZE ${a.stats.max} -> ${b.stats.max}, rect ${a.stats.rects} -> ${b.stats.rects}; resize, null locations and context-local initialization`);
}finally{rmSync(temp,{recursive:true,force:true});}
const offline=read('static/offline/offline.js');const code=offline.slice(offline.indexOf('class GpuAudit1665'),offline.indexOf('let cancelRequested='));
const Audit=vm.runInNewContext(code+'\nGpuAudit1665',{summary:a=>({avgMs:a.reduce((s,v)=>s+v,0)/a.length})});
function gpu(){let active=null,disjoint=false,ready=true,lost=false;const deleted=new Set();let created=0,read=0;
 const gl={CURRENT_QUERY:1,QUERY_RESULT_AVAILABLE:2,QUERY_RESULT:3,getExtension:()=>({TIME_ELAPSED_EXT:4,GPU_DISJOINT_EXT:5}),getParameter:()=>disjoint,isContextLost:()=>lost,getQuery:()=>active,createQuery:()=>({id:++created}),beginQuery(t,q){assert(!active);active=q;},endQuery(){assert(active);active=null;},getQueryParameter(q,p){assert(!deleted.has(q));if(p===2)return ready;assert(ready,'must never read pending results');read++;return 2500000;},deleteQuery(q){assert(!deleted.has(q));deleted.add(q);}};
 return {gl,deleted,counts:()=>({created,read}),setReady:v=>ready=v,setDisjoint:v=>disjoint=v,setLost:v=>lost=v};}
let g=gpu(),h=gpu(),a=new Audit({piano:g.gl,score:g.gl,composer:h.gl,other:null,unsupported:{}}),draws=0;
for(let i=0;i<60;i++){a.frame(i);a.measure('piano',()=>a.measure('score',()=>draws++));a.measure('composer',()=>draws++);}
let report=a.report();assert.equal(draws,120);assert.equal(report.roles.piano.samples,4);assert.equal(report.roles.piano.elapsed.avgMs,2.5);assert.equal(report.roles.composer.samples,4);assert.equal(report.roles.score.status,'shared-context');assert.equal(report.roles.other.status,'absent');assert.equal(report.roles.unsupported.status,'unsupported');assert.equal(g.deleted.size,4);a.close();
g=gpu();a=new Audit({piano:g.gl});g.setReady(false);for(let i=0;i<300;i++){a.frame(i);a.measure('piano',()=>{});}report=a.report();assert.equal(report.roles.piano.issued,8);assert.equal(report.roles.piano.skipped,12);assert.equal(report.roles.piano.dropped,8);assert.equal(g.counts().read,0);a.close();
g=gpu();a=new Audit({piano:g.gl});a.frame(0);a.measure('piano',()=>{});a.frame(15);g.setDisjoint(true);a.frame(30);report=a.report();assert.equal(report.roles.piano.samples,0);assert(report.roles.piano.disjoint>0);a.close();
g=gpu();a=new Audit({piano:g.gl});a.frame(0);assert.throws(()=>a.measure('piano',()=>{throw Error('draw failure');}),/draw failure/);a.close();assert.equal(g.deleted.size,1);
assert(offline.includes("!svgProfile165&&['baseline','direct-transfer','scene','compose','discard'].includes(pipelineMode)"));
assert(offline.includes('audit1665?.close();'));assert(read('static/gpu-composer.js').includes('this.gpuAudit1665Render(()=>this.app.render())'));
console.log('PASS: sampled timer query result polling, shared/absent/unsupported contexts, bounded pending queue, disjoint rejection, draw error cleanup, manual-only gate');
