import {Output,Mp4OutputFormat,NullTarget,CanvasSource,Quality} from './offline/mediabunny.min.mjs';
import {DirectVideoEncoderSource,findDirectEncoderConfig} from './offline/direct-video-encoder.js?v=crossDiag207161';
import {VideoEncodeQueue} from './offline/video-encode-queue.js';
import {Mp4Diagnostics} from './offline/mp4-diagnostics.js';

export const VERSION='2.0.7.16.2';
const clock=()=>performance.now();
const errorText=e=>String(e?.message||e);
const tick=()=>new Promise(r=>setTimeout(r,0));
const mean=(n,count)=>count?n/count:0;
export function cases(extended=false){
 const base=[
  ['raw-flat-hw','raw','flat','prefer-hardware',2],
  ['raw-flat-default','raw','flat','no-preference',2],
  ['raw-flat-sw','raw','flat','prefer-software',2],
  ['raw-static-hw','raw','static','prefer-hardware',2],
  ['raw-image-hw','raw','image','prefer-hardware',2],
  ['raw-webgl-hw','raw','webgl','prefer-hardware',2],
  ['canvas-image','canvas','image','prefer-hardware',2],
  ['direct-image','direct','image','prefer-hardware',2],
 ];
 if(extended)for(const n of [4,8,16])base.push([`raw-webgl-q${n}`,'raw','webgl','prefer-hardware',n]);
 return base.map(([id,engine,source,preference,queueLimit])=>({id,engine,source,preference,queueLimit}));
}
export function configFor({width,height,fps,bitrate},preference){
 const codec=width*height*fps>1920*1080*60?'avc1.640034':width*height*fps>1920*1080*30?'avc1.64002a':'avc1.420028';
 return {codec,width,height,framerate:fps,bitrate,hardwareAcceleration:preference,latencyMode:'quality',avc:{format:'avc'}};
}
export function optionsFor({width=2560,height=1440,fps=60,frames=120,mbps=31}={}){
 if(![[2560,1440],[1920,1080],[1280,720]].some(([w,h])=>w===width&&h===height)||![30,60].includes(fps)||![60,120,240].includes(frames)||!Number.isFinite(mbps)||mbps<2||mbps>100)throw Error('Invalid benchmark settings');
 return {width,height,fps,frames,bitrate:Math.round(mbps*1000000),backlogLimit:48};
}
function check(signal){if(signal.aborted)throw new Error('Cancelled or timed out');if(document.visibilityState!=='visible')throw new Error('Benchmark tab is not visible');}
function bounded(task,signal){
 if(signal.aborted)return Promise.reject(Error('Cancelled or timed out'));
 return new Promise((resolve,reject)=>{
  const abort=()=>{clean();reject(Error('Cancelled or timed out'));};
  const clean=()=>signal.removeEventListener('abort',abort);
  signal.addEventListener('abort',abort,{once:true});
  Promise.resolve(task).then(v=>{clean();resolve(v);},e=>{clean();reject(e);});
 });
}
function makeSource(kind,o){
 const canvas=document.createElement('canvas');canvas.width=o.width;canvas.height=o.height;
 let gl=null,gpu=null,draw;
 if(kind==='webgl'){
  gl=canvas.getContext('webgl2',{alpha:false,powerPreference:'high-performance',preserveDrawingBuffer:true,antialias:false});
  if(!gl)throw Error('WebGL2 unavailable');
  const ext=gl.getExtension('WEBGL_debug_renderer_info');gpu={renderer:gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER),unmasked:!!ext};
  draw=i=>{if(gl.isContextLost())throw Error('WebGL context lost');gl.disable(gl.SCISSOR_TEST);gl.clearColor(.05,.08,.12,1);gl.clear(gl.COLOR_BUFFER_BIT);gl.enable(gl.SCISSOR_TEST);for(let n=0;n<24;n++){gl.scissor((n*107+i*9)%o.width,Math.floor(n*o.height/24),Math.floor(o.width/5),Math.floor(o.height/24));gl.clearColor((n%5)/5,.45,.7,1);gl.clear(gl.COLOR_BUFFER_BIT);}gl.disable(gl.SCISSOR_TEST);};
 }else{
  const c=canvas.getContext('2d',{alpha:false});if(!c)throw Error('Canvas2D unavailable');
  const gradient=c.createLinearGradient(0,0,o.width,o.height);gradient.addColorStop(0,'#102030');gradient.addColorStop(1,'#7799bb');
  draw=i=>{c.fillStyle=kind==='flat'?'#102030':gradient;c.fillRect(0,0,o.width,o.height);if(kind==='image'||kind==='static')for(let n=0;n<24;n++){c.fillStyle=`hsl(${n*17} 45% 60%)`;c.fillRect((n*107+(kind==='static'?0:i*9))%o.width,Math.floor(n*o.height/24),Math.floor(o.width/5),Math.floor(o.height/24));}};
 }
 return {canvas,gpu,draw,close(){try{gl?.getExtension('WEBGL_lose_context')?.loseContext();}catch(_){}canvas.width=1;canvas.height=1;}};
}
async function probe(config,signal){
 try{const r=await bounded(VideoEncoder.isConfigSupported(config),signal);return {supported:!!r.supported,returnedConfig:r.config||null};}
 catch(e){if(signal.aborted)throw e;return {supported:false,error:errorText(e)};}
}
// This limit is WebCodecs encodeQueueSize, NOT ScoreMotion's source-call queue.
// The separate 48-frame outstanding cap also protects GPU memory.
async function rawTest(c,o,src,signal,progress,report){
 const cfg=configFor(o,c.preference);report.requestedConfig=cfg;report.probe=await probe(cfg,signal);if(!report.probe.supported)return 'unsupported';
 let encoder,failed,packets=0,bytes=0,submitted=0,peakQueue=0,peakOutstanding=0,drawMs=0,captureMs=0,submitMs=0,waitMs=0,flushMs=0;
 try{
  encoder=new VideoEncoder({output:chunk=>{packets++;bytes+=chunk.byteLength;},error:e=>{failed=e;}});
  encoder.configure(cfg);const started=clock();
  for(let i=0;i<o.frames;i++){
   check(signal);if(failed)throw failed;const waiting=clock();
   while(encoder.encodeQueueSize>=c.queueLimit||submitted-packets>=o.backlogLimit){check(signal);if(failed)throw failed;await tick();}
   waitMs+=clock()-waiting;let t=clock();src.draw(i);drawMs+=clock()-t;
   t=clock();const frame=new VideoFrame(src.canvas,{timestamp:Math.round(i*1e6/o.fps),duration:Math.round((i+1)*1e6/o.fps)-Math.round(i*1e6/o.fps)});captureMs+=clock()-t;
   try{t=clock();encoder.encode(frame,{keyFrame:i%Math.round(o.fps*2)===0});submitMs+=clock()-t;submitted++;}finally{frame.close();}
   peakQueue=Math.max(peakQueue,encoder.encodeQueueSize);peakOutstanding=Math.max(peakOutstanding,submitted-packets);
   if(i%8===0){progress(i+1);await tick();}
  }
  const t=clock();await bounded(encoder.flush(),signal);flushMs=clock()-t;if(failed)throw failed;
  if(packets!==o.frames)throw Error(`Packet count ${packets}/${o.frames}`);
  Object.assign(report,{elapsedMs:clock()-started,submitted,packets,bytes,peakQueue,peakOutstanding,drawAvgMs:mean(drawMs,submitted),captureAvgMs:mean(captureMs,submitted),submitAvgMs:mean(submitMs,submitted),waitAvgMs:mean(waitMs,submitted),flushMs});return 'ok';
 }finally{try{if(encoder&&encoder.state!=='closed')encoder.close();}catch(_){} }
}
// Exercise the same two source implementations and bounded queue used by export.
// NullTarget discards the MP4, so storage is deliberately excluded.
async function muxTest(c,o,src,signal,progress,report){
 const cfg=configFor(o,c.preference);report.requestedConfig=cfg;report.probe=await probe(cfg,signal);if(!report.probe.supported)return 'unsupported';
 let output,source,direct,queue,finished=false,drawMs=0,waitMs=0,queueWaitMs=0,drainMs=0;
 const d=new Mp4Diagnostics();
 try{
  output=new Output({format:new Mp4OutputFormat(),target:new NullTarget()});
  if(c.engine==='direct'){
   const config=await bounded(findDirectEncoderConfig({width:o.width,height:o.height,fps:o.fps,bitrate:String(o.bitrate/1e6),acceleration:c.preference,onProbe:p=>(report.directProbes??=[]).push(p)}),signal);
   report.selectedConfig=config;direct=new DirectVideoEncoderSource({canvas:src.canvas,fps:o.fps,config,diagnostics:d});source=direct;output.addVideoTrack(direct.packetSource,{frameRate:o.fps});
  }else{
   source=new CanvasSource(src.canvas,{codec:'avc',quality:new Quality({bitrate:o.bitrate}),hardwareAcceleration:c.preference,onEncoderConfig:cfg=>{report.actualEncoderConfig={...cfg};},onEncodedSample:s=>d.videoSample(s),onEncodedPacket:p=>d.videoPacket(p)});
   output.addVideoTrack(source,{frameRate:o.fps});
  }
  queue=new VideoEncodeQueue(source,{maxInFlight:2,onSubmit:(_,ms)=>d.canvasSubmit(ms)});
  const started=clock();await bounded(output.start(),signal);
  for(let i=0;i<o.frames;i++){
   check(signal);direct?.assertHealthy();let t=clock();await d.waitForEncoderRoom(o.backlogLimit,{signal,timeoutMs:30000});waitMs+=clock()-t;
   t=clock();src.draw(i);drawMs+=clock()-t;
   queueWaitMs+=await bounded(queue.add(i/o.fps,1/o.fps,i),signal);
   if(i%8===0){progress(i+1);await tick();}
  }
  const t=clock();await bounded(queue.drain(),signal);if(direct)await bounded(direct.drain(),signal);source.close();await bounded(output.finalize(),signal);drainMs=clock()-t;finished=true;
  const diag=d.snapshot();if(diag.videoPackets!==o.frames||diag.videoSamples!==o.frames)throw Error(`Packet/sample mismatch ${diag.videoPackets}/${diag.videoSamples}/${o.frames}`);
  Object.assign(report,{elapsedMs:clock()-started,submitted:diag.videoSamples,packets:diag.videoPackets,drawAvgMs:mean(drawMs,o.frames),waitAvgMs:mean(waitMs,o.frames),sourceQueueWaitAvgMs:mean(queueWaitMs,o.frames),drainMs,diagnostics:diag,direct:direct?.snapshot()||null});return 'ok';
 }finally{
  if(!finished){try{direct?.abort();}catch(_){}try{if(output)await bounded(output.cancel(),signal);}catch(_){} }
 }
}
export async function runCase(c,o,{signal,progress=()=>{},timeoutMs=60000}={}){
 const local=new AbortController(),abort=()=>local.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
 const timer=setTimeout(abort,timeoutMs);let src;const result={...c,status:'error',gpu:null};
 try{check(local.signal);if(!globalThis.VideoEncoder||!globalThis.VideoFrame)throw Error('WebCodecs unavailable');src=makeSource(c.source,o);result.gpu=src.gpu;
  result.status=await (c.engine==='raw'?rawTest:muxTest)(c,o,src,local.signal,progress,result);
  if(result.status==='ok')result.throughputFps=o.frames*1000/result.elapsedMs;
 }catch(e){result.error=errorText(e);result.status=local.signal.aborted?(signal?.aborted?'cancelled':'timeout'):'error';}
 finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);src?.close();}
 return result;
}
export function recommendations(rows,targetFps){
 const get=id=>rows.find(r=>r.id===id&&r.status==='ok'),a=get('raw-flat-hw'),b=get('raw-flat-default'),s=get('raw-flat-sw'),i=get('raw-image-hw'),g=get('raw-webgl-hw'),c=get('canvas-image'),d=get('direct-image');const out=[];
 if(a&&a.throughputFps<targetFps*.8)out.push('encoderFloor');
 if(a&&b&&b.throughputFps>a.throughputFps*1.25)out.push('defaultFaster');
 if(a&&s&&s.throughputFps>a.throughputFps*1.25)out.push('softwareFaster');
 if(i&&g&&g.throughputFps<i.throughputFps*.75)out.push('gpuTransfer');
 if(c&&d&&d.throughputFps>c.throughputFps*1.25)out.push('directFaster');
 if(c&&d&&c.throughputFps>d.throughputFps*1.25)out.push('canvasFaster');
 if(c&&d&&Math.abs(c.throughputFps-d.throughputFps)/Math.max(c.throughputFps,d.throughputFps)<.2)out.push('similar');
 if(g&&rows.some(r=>/^raw-webgl-q/.test(r.id)&&r.status==='ok'&&r.throughputFps>g.throughputFps*1.25))out.push('queueCandidate');
 if(!a&&rows.some(r=>r.id==='raw-flat-hw'))out.push('hardwareUnknown');
 if(!out.length)out.push('compareScene');return out;
}
