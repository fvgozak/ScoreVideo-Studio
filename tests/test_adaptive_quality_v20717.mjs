import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]||'.');
const {sampleRgb17,compareRgb17,validateMp417}=await import(pathToFileURL(path.join(root,'static/offline/adaptive-quality-v20717.js')));
const w=640,h=360,fps=60,pixels=new Uint8ClampedArray(w*h*4);for(let i=0;i<pixels.length;i+=4){pixels[i]=(i/4)%251;pixels[i+1]=70;pixels[i+2]=120;pixels[i+3]=255;}
const rgb=sampleRgb17(pixels,w,h);assert.equal(rgb.step,1);assert.equal(rgb.rgb.length,w*h*3);assert.deepEqual(compareRgb17(rgb.rgb,rgb.rgb),{psnr:100,mae:0});const shifted=rgb.rgb.map(x=>Math.min(x+10,255));assert(compareRgb17(rgb.rgb,shifted).psnr<30);assert(compareRgb17(rgb.rgb,shifted).mae>9);assert.throws(()=>compareRgb17(rgb.rgb,new Uint8Array(1)));assert.throws(()=>sampleRgb17(pixels,10,10));
const big=sampleRgb17(new Uint8Array(3840*2160*4),3840,2160);assert(big.rgb.length<=262144*3+3000);assert(big.step>1);
const frames=[0,75,150,225,299],refs=frames.map(frame=>({frame,time:frame/fps,...rgb}));
let disposed=0,mod={};
class InputClass{constructor(o){assert(o.source instanceof BlobSourceClass);assert.equal(o.formats.length,1);}async getPrimaryVideoTrack(){if(mod.noTrack)return null;return {getCodec:async()=>mod.codec||'avc',getCodedWidth:async()=>w,getCodedHeight:async()=>h+8,getDisplayWidth:async()=>mod.width||w,getDisplayHeight:async()=>h,getCodecParameterString:async()=> 'avc1.640034'};}dispose(){disposed++;}}
class BlobSourceClass{constructor(blob){assert(blob instanceof Blob);}}
class CanvasSinkClass{constructor(track,o){assert.deepEqual(o,{width:w,height:h,fit:'fill',poolSize:1});}async *canvasesAtTimestamps(times){assert.deepEqual(times,refs.map(r=>r.time+.5/fps));if(mod.hang)await new Promise(()=>{});for(let i=0;i<(mod.short?4:5);i++)yield mod.missing&&i===2?null:{timestamp:refs[i].time+(mod.badTime&&i===2?.1:0),duration:mod.badDuration?0:1/fps,canvas:{getContext:()=>({getImageData:()=>({data:mod.badPixels?pixels.map(x=>255-x):pixels})})}};}}
const run=(signal,timeoutMs=1000)=>validateMp417(new Blob(['test']),refs,w,h,fps,signal,{InputClass,BlobSourceClass,CanvasSinkClass,timeoutMs});
const good=await run();assert(good.ok);assert.equal(good.samples.length,5);assert(good.samples.every(x=>x.psnr===100&&x.mae===0));assert.equal(good.codedHeight,h+8);assert.equal(good.height,h);assert.equal(disposed,1);
for(const bad of [{noTrack:true},{codec:'vp9'},{width:400},{badTime:true},{badDuration:true},{missing:true},{short:true}]){mod=bad;const r=await run();assert(!r.ok,JSON.stringify(bad));assert(r.error);}
mod={badPixels:true};const poor=await run();assert(poor.ok);assert(poor.samples.every(x=>x.psnr<20));
mod={hang:true};const slow=await run(null,10);assert(!slow.ok);assert.match(slow.error,/timeout/);
const ac=new AbortController();setTimeout(()=>ac.abort(),5);const cancelled=await run(ac.signal,1000);assert(!cancelled.ok);assert.equal(cancelled.error,'Cancelled');
const before=disposed;const ac2=new AbortController();ac2.abort();const pre=await run(ac2.signal);assert(!pre.ok);assert.equal(disposed,before);
console.log('PASS: MP4 quality reference sampling, PSNR/MAE, MediaBunny adapter shape (mock decode), displayed vs coded dimensions, timestamp/duration/count/codec failures, timeout and cancellation');
