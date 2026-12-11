/* Shared deterministic MP4 engine; experiment and production call this module. */
import {Output, Mp4OutputFormat, BufferTarget, StreamTarget, NullTarget, CanvasSource, Quality} from './mediabunny.min.mjs';
import {decodeProjectAudio,createAacSource,encodeAudioSamples} from './offline-audio.js?v=localaudio1';
import {encodeGeneratedPianoAac} from './offline-generated-audio.js';
import {VideoEncodeQueue} from './video-encode-queue.js?v=20712';
import {findDirectEncoderConfig,DirectVideoEncoderSource} from './direct-video-encoder.js?v=crossDiag207161';
import {Mp4Diagnostics} from './mp4-diagnostics.js?v=packetbacklog1';
import {sampleRgb17,validateMp417} from './adaptive-quality-v20717.js?v=1';
import {selectTransfer174,createTransferGuard174,environmentKey174} from './instant-adaptive-v207174.mjs';
import {canUseWorkerEncoder,WorkerMp4Bridge} from './mp4-worker-client.js?v=p3v2';

const average=items=>items.reduce((sum,item)=>sum+item,0)/Math.max(1,items.length);
function summary(items){const sorted=[...items].sort((a,b)=>a-b);return {totalMs:Math.round(items.reduce((sum,item)=>sum+item,0)),avgMs:+average(items).toFixed(3),p95Ms:+(sorted[Math.min(sorted.length-1,Math.ceil(sorted.length*.95)-1)]||0).toFixed(3)};}
// Read the contexts already in use; do not create another context or force a GPU switch.
function describeGpu(renderer,gl){
  const result={rendererType:renderer?.type??null,webgl:!!gl,vendor:null,renderer:null,unmasked:false};
  if(!gl)return result;
  if(typeof gl.getParameter!=='function')return {...result,webgl:false};
  try{
    const ext=gl.getExtension('WEBGL_debug_renderer_info');
    result.unmasked=!!ext;
    result.vendor=gl.getParameter(ext?ext.UNMASKED_VENDOR_WEBGL:gl.VENDOR)||null;
    result.renderer=gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER)||null;
  }catch(error){result.error=String(error?.message||error);}
  return result;
}
function environment(stage,composer){
  const get=fn=>{try{const r=fn();return describeGpu(r,r?.gl);}catch(e){return {webgl:false,error:String(e?.message||e)};}};
  const nav=globalThis.navigator;
  return {platform:nav?.userAgentData?.platform||nav?.platform||null,userAgent:nav?.userAgent||null,
    logicalCores:nav?.hardwareConcurrency??null,deviceMemoryGiB:nav?.deviceMemory??null,
    gpu:{piano:get(()=>stage?.piano?.dynamic?.renderer),score:get(()=>stage?.scoreGpu?.app?.renderer),composer:get(()=>composer?.app?.renderer)},
    note:'Existing WebGL contexts only; masked or absent GPU names are unknown. Encoder preference is not proof of hardware use.'};
}
// Experimental diagnostics only. Compare raw output at identical scene times.
const PIPELINE_MODES163=['baseline','scene','compose','sync','discard','direct-transfer','parity'];
function snapshot163(canvas){
  const c=document.createElement('canvas');c.width=canvas.width;c.height=canvas.height;
  try{const ctx=c.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('Pixel comparison requires Canvas2D');
    ctx.drawImage(canvas,0,0);return ctx.getImageData(0,0,c.width,c.height).data;
  }finally{c.width=0;c.height=0;}
}
function compare163(a,b){
  if(a.length!==b.length||a.length%4||!a.length)throw Error('Pixel comparison size mismatch');
  let sum=0,max=0,different=0,over8=0;
  for(let i=0;i<a.length;i+=4){let peak=0;for(let k=0;k<4;k++){const delta=Math.abs(a[i+k]-b[i+k]);sum+=delta;peak=Math.max(peak,delta);max=Math.max(max,delta);}if(peak)different++;if(peak>8)over8++;}
  return {pixels:a.length/4,meanAbsoluteChannelDelta:sum/a.length,maxChannelDelta:max,differentPixels:different,pixelsOver8:over8,exact:different===0};
}
function finishGpu163(stage,composer){
  const contexts=new Set([stage?.piano?.dynamic?.renderer?.gl,stage?.scoreGpu?.app?.renderer?.gl,composer?.app?.renderer?.gl].filter(Boolean));
  if(!contexts.size)throw Error('No WebGL context available for GPU completion test');
  for(const gl of contexts){if(gl.isContextLost?.())throw Error('WebGL context lost');gl.finish();}
  return contexts.size;
}
// Nonblocking, bounded GPU timer samples for explicit diagnostic exports.
// Never create contexts, change render settings, call finish, or await a query.
class GpuAudit1665{
  constructor(contexts){this.roles={};this.entries=[];this.sample=false;this.closed=false;
    for(const [role,gl] of Object.entries(contexts)){
      if(!gl){this.roles[role]={status:'absent'};continue;}
      const other=this.entries.find(e=>e.gl===gl);
      if(other){this.roles[role]={status:'shared-context',with:other.role};continue;}
      let ext=null;try{ext=gl.getExtension?.('EXT_disjoint_timer_query_webgl2');}catch(_){}
      if(!ext||!['createQuery','beginQuery','endQuery','getQuery','getQueryParameter','deleteQuery','getParameter'].every(k=>typeof gl[k]==='function')){this.roles[role]={status:'unsupported'};continue;}
      const e={role,gl,ext,pending:[],values:[],issued:0,skipped:0,disjoint:0,errors:0,dropped:0};
      this.entries.push(e);this.roles[role]=e;
    }
  }
  frame(n){this.sample=n%15===0; if(this.sample)for(const e of this.entries)this.poll(e);}
  drop(e){for(const q of e.pending){try{e.gl.deleteQuery(q);}catch(_){}e.dropped++;}e.pending.length=0;}
  poll(e){const {gl,ext}=e;
    try{
      if(gl.isContextLost?.()){this.drop(e);return;}
      // A disjoint invalidates outstanding queries; conservatively discard
      // earlier collected values too. Check again after reading ready results.
      const invalid=()=>{if(!gl.getParameter(ext.GPU_DISJOINT_EXT))return false;e.disjoint++;e.dropped+=e.values.length;e.values.length=0;this.drop(e);return true;};
      if(invalid())return;
      while(e.pending.length&&gl.getQueryParameter(e.pending[0],gl.QUERY_RESULT_AVAILABLE)){
        const q=e.pending.shift();try{const ns=gl.getQueryParameter(q,gl.QUERY_RESULT);if(Number.isFinite(ns)&&ns>=0)e.values.push(ns/1e6);else e.dropped++;}finally{gl.deleteQuery(q);}
      }
      invalid();
    }catch(_){e.errors++;this.drop(e);}
  }
  measure(role,fn){const e=this.roles[role];if(this.closed||!this.sample||!e?.gl)return fn();
    const {gl,ext}=e;let q=null,active=false;
    try{
      if(gl.isContextLost?.()||e.pending.length>=8||gl.getQuery(ext.TIME_ELAPSED_EXT,gl.CURRENT_QUERY)){e.skipped++;}
      else{q=gl.createQuery();if(q){gl.beginQuery(ext.TIME_ELAPSED_EXT,q);active=true;e.issued++;}else e.skipped++;}
    }catch(_){e.errors++;if(q)try{gl.deleteQuery(q);}catch(_){}q=null;}
    try{return fn();}finally{if(active){try{gl.endQuery(ext.TIME_ELAPSED_EXT);e.pending.push(q);}catch(_){e.errors++;try{gl.deleteQuery(q);}catch(_){}}}}
  }
  report(){for(const e of this.entries){this.poll(e);this.drop(e);}
    return {intervalFrames:15,maxPendingPerContext:8,roles:Object.fromEntries(Object.entries(this.roles).map(([role,e])=>[role,e.gl?{status:e.values.length?'measured':'no-valid-samples',issued:e.issued,samples:e.values.length,skipped:e.skipped,disjoint:e.disjoint,errors:e.errors,dropped:e.dropped,elapsed:e.values.length?summary(e.values):null}:e]))};
  }
  close(){this.closed=true;for(const e of this.entries)this.drop(e);}
}

let cancelRequested=false,activeAbort=null,releaseResult=null;
window.ScoreOfflinePrototype={
  cancel(){cancelRequested=true;activeAbort?.abort();},
  async release(){if(releaseResult){await releaseResult();releaseResult=null;}window.__offlineResult=null;},
  async run(mode,{fps=30,seconds=30,fullSong=false,audioMode='none',storage='memory',cancelAtFrame=null,pianoMode='baseline',capturePixels=false,scoreGlow=true,startSeconds=0,videoQuality='high',videoBitrate='auto',maxEncodeInFlight=2,maxEncoderBacklog=48,opfsChunkMiB=4,videoEngine='canvas',svgPrefetch=false,pipelineMode=null,adaptiveTransfer=false,svgProfile165=null,adaptive17=null,instant174=null}={}){
  if(pipelineMode!==null&&(!PIPELINE_MODES163.includes(pipelineMode)||fullSong||audioMode!=='none'||seconds>10||!(seconds>0)||mode==='simple'))throw Error('Invalid isolated pipeline diagnostic');
  if(pipelineMode!==null&&(['scene','compose','sync','parity'].includes(pipelineMode)!==(mode==='compose')))throw Error('Pipeline mode mismatch');
  if(pipelineMode!==null&&((pipelineMode==='discard')!==(storage==='discard')))throw Error('Pipeline storage mismatch');
  if(typeof adaptiveTransfer!=='boolean'||(adaptiveTransfer&&(pipelineMode!==null||mode!=='full'||!fullSong||audioMode!=='source'||storage!=='opfs')))throw Error('Invalid adaptive full render');
  if(svgProfile165!==null&&(!svgProfile165||typeof svgProfile165.optimize!=='boolean'||typeof svgProfile165.sample!=='boolean'||mode!=='full'||(svgProfile165.sample&&(fullSong||!['baseline','direct-transfer'].includes(pipelineMode)))||(!svgProfile165.sample&&(!fullSong||!svgProfile165.optimize||pipelineMode!==null))))throw Error('Invalid SVG optimization profile');
  // Isolated batch-worker options only. No global lab or project settings mutation.
  if(adaptive17!==null){const q=adaptive17;const keys=['transfer','engine','acceleration','queue','backlog','cache','prefetch','parallel','sampleSeconds',...(Object.hasOwn(q||{},'spatial')?['spatial']:[])];
    if(mode!=='full'||storage!=='opfs'||!q||Object.keys(q).length!==keys.length||!keys.every(k=>Object.hasOwn(q,k))||typeof q.transfer!=='boolean'||!['project','canvas','direct'].includes(q.engine)||!['project','prefer-hardware','no-preference'].includes(q.acceleration)||![1,2,3,4].includes(q.queue)||![16,32,48,64].includes(q.backlog)||![0,512].includes(q.cache)||typeof q.prefetch!=='boolean'||typeof q.parallel!=='boolean'||q.prefetch&&q.parallel||(Object.hasOwn(q,'spatial')&&(typeof q.spatial!=='boolean'||q.spatial&&(q.prefetch||q.parallel)))||![5,10].includes(q.sampleSeconds)||q.transfer!==(fullSong?adaptiveTransfer:pipelineMode==='direct-transfer')||q.parallel!==!!svgProfile165?.optimize||(!fullSong&&(!svgProfile165?.sample||!['baseline','direct-transfer'].includes(pipelineMode))))throw Error('Invalid adaptive V20717 options');
    maxEncodeInFlight=q.queue;maxEncoderBacklog=q.backlog;svgPrefetch=q.prefetch;
  }
  if(instant174!==null&&(!fullSong||mode!=='full'||pipelineMode!==null||audioMode!=='source'||storage!=='opfs'||typeof instant174!=='object'||(adaptive17?(!Array.isArray(instant174.expected)||instant174.expected.length!==5||typeof instant174.env!=='string'||Object.keys(instant174).length!==5):(!Array.isArray(instant174.hints)||instant174.hints.length>16||Object.keys(instant174).length!==1))))throw Error('Invalid instant adaptive options');
  await window.ScoreOfflinePrototype.release();
  window.__offlineLastMetrics=null;
  cancelRequested=false;
  const abortController=new AbortController();activeAbort=abortController;
  const stage=window.__scoreVideoDebug?.getStage();
  if(mode!=='simple'&&!stage)throw Error('ScoreStage is not loaded');
  const width=mode==='simple'?1280:stage.settings.width,height=mode==='simple'?720:stage.settings.height;
  if(adaptive17){const mem=Number(navigator.deviceMemory)||0,area=width*height;if((adaptive17.cache&&mem<8)||((adaptive17.queue>2||adaptive17.backlog>48)&&(mem<8||area>2560*1440)))throw Error('Adaptive memory/size guard');}
  const composer=mode==='simple'||pipelineMode==='scene'?null:await window.ScoreWebmRecorder.createDiagnosticComposer(stage);
  if((pipelineMode||adaptiveTransfer)&&composer){
    if(typeof composer.setPipelineDiagnostic163!=='function'){composer.close();throw Error('This compositor does not support pipeline diagnostics');}
    composer.setPipelineDiagnostic163(adaptiveTransfer||pipelineMode==='direct-transfer');
  }
  const nativeCache17=composer?.maxTileBytes??null;
  if(svgProfile165?.optimize){
    try{if(typeof composer?.configureSvg165!=='function')throw Error('SVG optimization unavailable');composer.configureSvg165(adaptive17?(adaptive17.cache? navigator.deviceMemory:0):navigator.deviceMemory);}
    catch(e){composer?.close();throw e;}
  }
  if(adaptive17?.cache&&!adaptive17.parallel)composer.maxTileBytes=Math.max(nativeCache17,adaptive17.cache*1048576);
  if(adaptive17?.spatial){if(typeof composer?.configureSpatial172!=='function'){composer?.close();throw Error('Spatial SVG unavailable');}composer.configureSpatial172(true);}
  if(composer&&mode==='full'&&fullSong&&pipelineMode===null&&!svgProfile165&&adaptive17===null&&!svgPrefetch){
    const mem=Number(navigator?.deviceMemory)||0;
    if(mem>=8)composer.maxTileBytes=Math.max(composer.maxTileBytes||0,512*1048576);
    else if(mem>=4)composer.maxTileBytes=Math.max(composer.maxTileBytes||0,256*1048576);
    composer.parallelDecodeDefault=true;
  }
  // During GPUComposer export, notehead glow is composited via cached masks,
  // not live DOM CSS drop-shadow filters. Suppress live filter repainting
  // without touching stage.css (keeps knownCss172 exact).
  let exportFilterStyle=null;
  if(composer&&stage?.viewport?.classList){
    if(document.head?.appendChild&&!document.getElementById?.('sm-export-gpu-perf')){
      exportFilterStyle=document.createElement('style');
      exportFilterStyle.id='sm-export-gpu-perf';
      exportFilterStyle.textContent='.video-stage.score-export-gpu-active .score-glowing{filter:none!important}';
      document.head.appendChild(exportFilterStyle);
    }
    stage.viewport.classList.add('score-export-gpu-active');
  }
  const cacheBytes17=composer?.maxTileBytes??null,qualityRefs17=[];
  const svgSamples165=[];let svgSampleMs165=0;
  const gpuSyncTimes163=[],parity163=[];let gpuContexts163=0,parityMs163=0;
  composer?.configurePrefetch?.(mode==='full'&&svgPrefetch===true);
  const canvas=composer?.canvas||document.createElement('canvas');canvas.width=width;canvas.height=height;
  // Inspect a live export frame without finishing the full song. This is the
  // actual GPU compositor canvas used by CanvasSource, not the editor preview.
  window.__scoreExportFrameCanvas=canvas;
  const context=mode==='simple'?canvas.getContext('2d',{alpha:false}):null;
  let frameCount=Math.round(seconds*fps);
  const times={scene:[],compose:[],scoreOverlay:[],encode:[],encodeBackpressure:[],encoderPacketWait:[],background:[],piano:[],score:[],effects:[],svgDecode:[],pianoPaint:[],pianoCopy:[]};
  const sceneProfile={followerSeek:[],layerDraw:[],pianoDraw:[],scoreGpuDraw:[],bitMark:[],scoreEditorSeek:[],impactShakeClear:[],impactShakeApply:[]};
  const encoderProbes=[];
  let actualEncoderConfig=null;
  const env=environment(stage,composer);
  const instantHint174=instant174?.hints?selectTransfer174(instant174.hints,env,{width,height,fps,fxRendererRequested:stage?.settings?.piano?.fxRenderer||'canvas',fxRendererPiano:stage?.piano?.dynamic&&!stage?.settings?.effects?.minimalMode?'dynamic-webgl2':stage?.piano?.gpu?'pixi':'canvas',fxRendererScore:stage?.scoreGpu?'pixi':'canvas',scoreGlow,projectEngine:videoEngine,qualitySetting:videoQuality,bitrateSetting:videoBitrate}):null;
  const autoTransfer176=!instant174&&mode==='full'&&fullSong&&pipelineMode===null&&!adaptiveTransfer&&adaptive17===null&&audioMode==='source'&&storage==='opfs'&&window.__scoreMotionDisableAutoTransferGuard!==true;
  const guard174=(instantHint174||autoTransfer176)&&typeof createTransferGuard174==='function'&&composer?.setPipelineDiagnostic163&&document.visibilityState==='visible'?createTransferGuard174(composer,snapshot163,compare163):null;
  if(guard174)composer.setPipelineDiagnostic163(false);
  const yieldChannel=typeof MessageChannel==='function'?new MessageChannel():null;
  const yieldTurn=yieldChannel?()=>new Promise(resolve=>{yieldChannel.port1.onmessage=()=>resolve();yieldChannel.port2.postMessage(null);}):()=>new Promise(resolve=>setTimeout(resolve,0));
  const pianoRenderer1665=stage?.piano?.dynamic?.renderer;
  const fastBefore1665=pianoRenderer1665?.fastPath1665?{...pianoRenderer1665.fastPath1665}:null;
  // Only the manual, isolated diagnostic modes use GPU timer queries. Never
  // perturb adaptive candidate selection, parity, sync, or normal full exports.
  const audit1665=(!svgProfile165&&['baseline','direct-transfer','scene','compose','discard'].includes(pipelineMode))
    ?new GpuAudit1665({piano:pianoRenderer1665?.gl,score:stage?.scoreGpu?.app?.renderer?.gl,composer:composer?.app?.renderer?.gl}):null;
  const submission1665=[];let backlogHits1665=0;
  if(composer&&audit1665)composer.gpuAudit1665Render=fn=>audit1665.measure('composer',fn);
  const visibility={start:document.visibilityState||'unknown',end:null,hiddenFrames:0,unknownFrames:0,changes:0};
  const onVisibility=()=>{visibility.changes++;};
  const phaseTimes={};
  const mp4Diagnostics=new Mp4Diagnostics();
  window.__scoreMotionMp4Diagnostics=()=>mp4Diagnostics.snapshot();
  function reportPhase(phase,extra={}){
    phaseTimes[phase]=performance.now();
    window.__offlineProgress={...(window.__offlineProgress||{}),mode,phase,completed,frameCount,
      phaseStartedMs:phaseTimes[phase],lastUpdatedMs:performance.now(),...extra};
  }
  async function awaitFinalStep(promise,phase,timeoutMs=180000){
    reportPhase(phase);
    let timer,onAbort;
    const aborted=new Promise((_,reject)=>{
      onAbort=()=>reject(new Error('Cancelled'));
      if(abortController.signal.aborted)onAbort();
      else abortController.signal.addEventListener('abort',onAbort,{once:true});
    });
    try{
      return await Promise.race([promise,aborted,new Promise((_,reject)=>{timer=setTimeout(()=>reject(
        new Error(`MP4 ${phase} timeout (${Math.round(timeoutMs/1000)}s). Encoder/OPFS may be stalled.`)
      ),timeoutMs);})]);
    }finally{clearTimeout(timer);abortController.signal.removeEventListener('abort',onAbort);}
  }
  let svgSliceStats=null,svgDecodes=0,svgCacheHits=0,visibleSvgTiles=0,rasterCachePeakBytes=0,pianoLayerInfo=[],keyboardCamera=null,keyboardPixelProbe=null;
  let output=null,source=null,directSource=null,videoQueue=null,workerBridge=null,workerFallbackReason=null,workerAudioPackets=0,completed=0,finalized=false,opfs=null,audioInfo=null,audioTrack=null,audioTask=null;
  let audioEncodeError=null,audioEncodeStats=null,audioEncodeMs=0,audioWaitMs=0;
  const generatedAudio=audioMode==='source'&&stage?.meta?.local_project===true&&stage?.meta?.generated_audio===true&&window.__scoreMotionParallelAudioEnabled!==false;
  window.__scoreMotionOfflineAudioProgress=null;
  let videoDrainMs=0,readFileMs=0;
  // Export uses a GPU compositor, even in minimal mode. The earlier
  // Canvas2D drawImage/fillText interceptors and shadow-sprite cache were
  // unreachable after the GPU migration. Their diagnostic return fields
  // remain present below for older benchmark consumers.
  const started=performance.now();
  reportPhase('preparing');
  const jsHeapStart=performance.memory?.usedJSHeapSize||null;let jsHeapPeak=jsHeapStart||0;
  try{
    document.addEventListener?.('visibilitychange',onVisibility);
    if(instant174?.expected&&(environmentKey174(env)!==instant174.env||width!==instant174.width||height!==instant174.height||fps!==instant174.fps))throw Error('Instant exact profile environment or output size changed');
    if(audioMode==='source'){
      if(generatedAudio){
        // Generated MIDI is encoded to AAC from short PCM buffers directly.
        audioInfo={generated:true,fetchMs:0,decodeMs:0,inputBytes:0};
        if(fullSong){seconds=Number(stage.meta.audio_duration_sec)||0;frameCount=Math.ceil(seconds*fps);}
      }else{
        audioInfo=await decodeProjectAudio(stage.meta,abortController.signal);
        if(fullSong){seconds=Math.max(Number(stage.meta.audio_duration_sec)||0,audioInfo.buffer.duration);
          frameCount=Math.ceil(seconds*fps);}
      }
    }else if(fullSong){seconds=Number(stage?.meta?.audio_duration_sec)||0;frameCount=Math.ceil(seconds*fps);}
    if(cancelRequested)throw Error('Cancelled');
    if(frameCount<=0)throw Error('No frames to render.');
    if(startSeconds&&audioMode!=='none')throw Error('Visual excerpt cannot include untrimmed source audio.');
    if(mode!=='compose'){
      const autoVbrBitrate=(w,h,rateFps,qName)=>{
        const qMap={'very-low':0,low:.25,medium:.5,high:.75,'very-high':1};
        const q=typeof qName==='number'&&Number.isFinite(qName)?Math.max(0,Math.min(1,qName)):(qMap[qName]??.75);
        const base=3_000_000*Math.pow((w*h)/(1920*1080),.95)*.3*Math.exp(2.5538*q);
        const fpsFactor=Math.sqrt(Math.max(15,rateFps)/30);
        return Math.min(100_000_000,Math.max(2_000_000,Math.round(base*fpsFactor/1000)*1000));
      };
      const targetBitrate=videoBitrate==='auto'
        ?autoVbrBitrate(width,height,fps,videoQuality)
        :Math.min(100_000_000,Math.max(1_000_000,Math.round(Number(videoBitrate)*1_000_000)));
      // Prefer the dedicated H.264 hardware engine with VBR + spec-compliant
      // High Profile level (avoids quantizer-mode HW fallback / Level 5.0 throttling).
      const preference17=adaptive17?(adaptive17.acceleration==='project'?null:adaptive17.acceleration):window.__scoreMotionHardwareAccelerationOverride;
      let acceleration='no-preference',probedCodec=null,useVbrRate=false;
      if(typeof VideoEncoder!=='undefined'){
        const codecs=width*height*fps>1920*1080*60||targetBitrate>62_500_000?['avc1.640034','avc1.640033']:
          width*height*fps>1920*1080*30||targetBitrate>25_000_000?['avc1.64002a','avc1.640034']:['avc1.640028','avc1.64002a','avc1.420028'];
        const prefs=preference17==='no-preference'?['no-preference']:['prefer-hardware','no-preference'];
        outer:for(const pref of prefs){
          for(const codec of codecs){
            const config={codec,width,height,framerate:fps,bitrate:targetBitrate,bitrateMode:'variable',
              latencyMode:'quality',hardwareAcceleration:pref,avc:{format:'avc'}};
            try{
              const check=await VideoEncoder.isConfigSupported(config);
              encoderProbes.push({path:'canvas-preference',config,supported:!!check.supported});
              if(check.supported){acceleration=pref;probedCodec=codec;useVbrRate=true;break outer;}
            }catch(error){encoderProbes.push({path:'canvas-preference',config,supported:false,error:String(error?.message||error)});}
          }
        }
      }
      const selectedEngine=adaptive17?(adaptive17.engine==='project'?videoEngine:adaptive17.engine):(window.__scoreMotionVideoEngineOverride??videoEngine);
      if(!['canvas','direct'].includes(selectedEngine))throw Error('Unknown MP4 video engine: '+selectedEngine);
      const requestedMiB=Number(window.__scoreMotionOpfsChunkMiBOverride??opfsChunkMiB);
      const chunkMiB=[2,4,8,16,32].includes(requestedMiB)?requestedMiB:4;
      // Phase 3: Off-main-thread Web Worker H.264/AAC encoding + OPFS SyncAccessHandle
      // eliminates Windows Defender .crswap I/O stalls and overlaps rendering with encoding.
      if(typeof canUseWorkerEncoder==='function'&&canUseWorkerEncoder({storage,selectedEngine,generatedAudio,pipelineMode,adaptive17})&&useVbrRate&&probedCodec){
        const directory=await navigator.storage.getDirectory(),name=`scorevideo-offline-${crypto.randomUUID()}.part`;
        const workerConfig={codec:probedCodec,width,height,framerate:fps,bitrate:targetBitrate,bitrateMode:'variable',
          latencyMode:'quality',hardwareAcceleration:acceleration,avc:{format:'avc'}};
        const startedWorker=await WorkerMp4Bridge.start({
          canvas,fps,encoderConfig:workerConfig,opfsName:name,chunkMiB,hasAudio:!!audioInfo,
          diagnostics:mp4Diagnostics,
          onVideoAck(frame,elapsed){times.encode[frame]=elapsed;},
          signal:abortController.signal
        });
        if(startedWorker.ok){
          workerBridge=startedWorker.bridge;
          opfs={directory,name,handle:null};
          actualEncoderConfig={...startedWorker.actualEncoderConfig};
          window.__scoreMotionActiveVideoEngine=startedWorker.mode==='mux-only'?'worker-mux-opfs':'worker-opfs';
          window.__offlineEncoderAcceleration=acceleration;
          if(audioInfo){
            const audioStarted=performance.now();
            audioTask=workerBridge.streamAudioBuffer(audioInfo.buffer,seconds,()=>cancelRequested)
              .then(res=>{audioEncodeStats=res.stats;workerAudioPackets=res.audioEncodedPackets;if(res.audioEncodeMs)audioEncodeMs=res.audioEncodeMs;})
              .catch(error=>{audioEncodeError=error;})
              .finally(()=>{if(!audioEncodeMs)audioEncodeMs=performance.now()-audioStarted;});
          }
        }else{
          workerFallbackReason=startedWorker.code||startedWorker.error||'init-failed';
          try{await directory.removeEntry(name);}catch(_){}
        }
      }
      if(!workerBridge){
        let target;
        if(storage==='opfs'){
          if(!navigator.storage?.getDirectory)throw Error('OPFS is unavailable in this browser.');
          const directory=await navigator.storage.getDirectory(),name=`scorevideo-offline-${crypto.randomUUID()}.part`;
          const handle=await directory.getFileHandle(name,{create:true});
          opfs={directory,name,handle};
          target=new StreamTarget(mp4Diagnostics.instrumentOpfs(await handle.createWritable()),
            {chunked:true,chunkSize:chunkMiB*1048576});
        }else if(storage==='discard')target=new NullTarget();
        else if(storage==='memory')target=new BufferTarget();
        else throw Error('Unsupported MP4 target: '+storage);
        output=new Output({format:new Mp4OutputFormat(),target});
        const rate=useVbrRate
          ?new Quality({bitrate:targetBitrate,bitrateMode:'variable'})
          :(videoBitrate==='auto'?new Quality(videoQuality):new Quality({bitrate:targetBitrate}));
        window.__scoreMotionActiveVideoEngine=selectedEngine;
        if(selectedEngine==='direct'){
          // Explicit experiment. Keep CanvasSource unchanged as the production default.
          const config=await findDirectEncoderConfig({width,height,fps,bitrate:videoBitrate,
            acceleration:preference17||acceleration,onProbe:entry=>encoderProbes.push({path:'direct',...entry})});
          actualEncoderConfig={...config};
          directSource=new DirectVideoEncoderSource({canvas,fps,config,diagnostics:mp4Diagnostics});
          source=directSource;
          output.addVideoTrack(directSource.packetSource,{frameRate:fps});
          window.__offlineEncoderAcceleration=config.hardwareAcceleration;
        }else{
          const canvasSourceOpts={codec:'avc',quality:rate,hardwareAcceleration:acceleration,
            ...(useVbrRate?{bitrateMode:'variable',latencyMode:'quality'}:{}),
            ...(probedCodec?{fullCodecString:probedCodec}:{}),
            onEncoderConfig:cfg=>{actualEncoderConfig={...cfg};},
            onEncodedSample:sample=>mp4Diagnostics.videoSample(sample),
            onEncodedPacket:packet=>mp4Diagnostics.videoPacket(packet)};
          source=new CanvasSource(canvas,canvasSourceOpts);
          window.__offlineEncoderAcceleration=acceleration;
          output.addVideoTrack(source,{frameRate:fps});
        }
        // Larger submission queues are explicit 1080p-or-smaller canvas experiments.
        // Keep raw packet backlog gating unchanged and the production default at 2.
        if(!Number.isInteger(maxEncodeInFlight)||maxEncodeInFlight<1||maxEncodeInFlight>8)throw Error('maxEncodeInFlight must be between 1 and 8.');
        const effectiveQueue=adaptive17?maxEncodeInFlight:(width*height>1920*1080||selectedEngine!=='canvas'?Math.min(maxEncodeInFlight,2):maxEncodeInFlight);
        videoQueue=new VideoEncodeQueue(source,{maxInFlight:effectiveQueue,
          onComplete(frame,elapsed){times.encode[frame]=elapsed;},
          onSubmit(frame,elapsed){mp4Diagnostics.canvasSubmit(elapsed);submission1665.push(elapsed);}});
        if(audioInfo)audioTrack=createAacSource(output);
        await output.start();
        if(audioTrack){
          const audioStarted=performance.now();
          audioTask=(generatedAudio
            ? encodeGeneratedPianoAac(audioTrack.source,stage.meta,seconds,()=>cancelRequested,
                abortController.signal,progress=>{window.__scoreMotionOfflineAudioProgress=progress;},
                ()=>completed/fps)
            : encodeAudioSamples(audioTrack.source,audioInfo.buffer,seconds,()=>cancelRequested))
            .then(stats=>{audioEncodeStats=stats;audioTrack.source.close();})
            .catch(error=>{audioEncodeError=error;})
            .finally(()=>{audioEncodeMs=performance.now()-audioStarted;});
        }
      }
    }
    reportPhase('rendering');
    // Keep the legacy 2-call queue but ALSO bound raw frames outstanding in
    // the actual H.264 encoder. Previously 5,000+ samples could accumulate
    // even though VideoEncodeQueue.inFlight never exceeded 2.
    const backlogLimit=Number(adaptive17?maxEncoderBacklog:(window.__scoreMotionMaxEncoderBacklogOverride??maxEncoderBacklog));
    if(!Number.isInteger(backlogLimit)||backlogLimit<0||backlogLimit>1024)
      throw Error('maxEncoderBacklog must be 0 (off) or between 1 and 1024.');
    const sampleCount17=adaptive17?Math.min(frameCount,Math.round(Math.min(adaptive17.sampleSeconds,seconds)*fps)):frameCount;
    if(adaptive17&&sampleCount17<5)throw Error('Adaptive excerpt requires at least five frames');
    const sampleFrames165=(svgProfile165?.sample||adaptive17)?new Set([0,Math.floor(sampleCount17/4),Math.floor(sampleCount17/2),Math.floor(sampleCount17*3/4),sampleCount17-1]):null;
    const parityFrames163=pipelineMode==='parity'?new Set([0,Math.floor(frameCount/4),Math.floor(frameCount/2),Math.floor(frameCount*3/4),frameCount-1]):null;
    for(let frame=0;frame<frameCount;frame++){
      if(frame===cancelAtFrame)cancelRequested=true;
      if(audioEncodeError)throw audioEncodeError;
      directSource?.assertHealthy();
      workerBridge?.assertHealthy();
      if(cancelRequested)throw Error('Cancelled');
      // Pause BEFORE stage.seek()/compose(): prevent thousands of GPU-backed
      // VideoSamples from accumulating beyond encoder throughput.
      const packetWaitStart=performance.now();
      if((videoQueue||workerBridge)&&backlogLimit>0){
        if(mp4Diagnostics.unencodedFrames>=backlogLimit)backlogHits1665++;
        await mp4Diagnostics.waitForEncoderRoom(backlogLimit,{signal:abortController.signal});
      }
      times.encoderPacketWait.push(performance.now()-packetWaitStart);
      const time=startSeconds+frame/fps;
      let before=performance.now();
      if(mode==='simple'){
        context.fillStyle='#0c1420';context.fillRect(0,0,width,height);
        context.fillStyle='#68dced';context.fillRect((frame*7)%width,180,25,320);
        for(let key=0;key<88;key++){context.fillStyle=key%12===1?'#151d2b':'#e7edf2';context.fillRect(key*width/88,height-110,width/88-1,110);}
      }else{
        if(audit1665){audit1665.frame(frame);audit1665.measure('piano',()=>audit1665.measure('score',()=>stage.seek(time,sceneProfile)));}
        else stage.seek(time,sceneProfile);
      }
      if(document.visibilityState==='hidden')visibility.hiddenFrames++;
      else if(document.visibilityState!=='visible')visibility.unknownFrames++;
      times.scene.push(performance.now()-before);
      before=performance.now();
      if(composer){const metrics=await composer.compose(time);times.background.push(metrics.backgroundMs||0);times.piano.push(metrics.pianoMs||0);times.score.push(metrics.scoreMs||0);times.effects.push(metrics.effectsMs||0);times.svgDecode.push(metrics.svgDecodeMs||0);svgDecodes+=metrics.svgDecodes||0;
        svgSliceStats=metrics.svgSliceStats||null;svgCacheHits+=metrics.tileCacheHits||0;visibleSvgTiles+=metrics.visibleTiles||0;
        rasterCachePeakBytes=Math.max(rasterCachePeakBytes,metrics.rasterCacheBytes||0);
        if(frame===0){pianoLayerInfo=metrics.pianoLayerInfo||[];keyboardCamera=metrics.keyboardCamera||null;
          keyboardPixelProbe=metrics.keyboardPixelProbe||null;}}
      // Compare within the real export before submitting this frame. No trial MP4.
      if(guard174&&!guard174.finished&&guard174.shouldCheck(frame,fps,frameCount))await guard174.check(time,frame);
      times.compose.push(performance.now()-before);
      if(pipelineMode==='sync'){
        const t=performance.now();gpuContexts163=finishGpu163(stage,composer);gpuSyncTimes163.push(performance.now()-t);
      }
      if(sampleFrames165?.has(frame)){
        const sampleStart=performance.now();
        // Full-resolution RGBA before encoding; no image or pixel array stored.
        const pixels=snapshot163(composer.canvas);
        const digest=await crypto.subtle.digest('SHA-256',pixels);
        svgSamples165.push({frame,time,pixels:pixels.length/4,sha256:Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')});
        if(instant174?.expected){const actual=svgSamples165.at(-1),expected=instant174.expected[svgSamples165.length-1];if(!expected||actual.frame!==expected.frame||actual.time!==expected.time||actual.pixels!==expected.pixels||actual.sha256!==expected.sha256)throw Error('Instant exact profile raw sample changed');}
        if(adaptive17)qualityRefs17.push({frame,time,...sampleRgb17(pixels,width,height)});
        svgSampleMs165+=performance.now()-sampleStart;
      }
      if(parityFrames163?.has(frame)){
        const t=performance.now(),first=snapshot163(composer.canvas);
        await composer.compose(time);const baseline=snapshot163(composer.canvas),control=compare163(first,baseline);
        const directBefore=composer.pipeline163.directCalls;composer.pipeline163.direct=true;
        try{await composer.compose(time);const candidate=snapshot163(composer.canvas);parity163.push({frame,time,control,directCalls:composer.pipeline163.directCalls-directBefore,...compare163(baseline,candidate)});}
        finally{composer.pipeline163.direct=false;parityMs163+=performance.now()-t;}
      }
      // Capture the just-composed canvas synchronously, then allow the next
      // GPU composition to overlap a bounded number of encoder submissions.
      // The queue records full submission latency separately from time spent
      // waiting for an available slot (encoder backpressure).
      if(workerBridge){
        times.encode.push(0);
        const submitMs=workerBridge.submitFrame(canvas,frame,time,1/fps);
        submission1665.push(submitMs);
        times.encodeBackpressure.push(0);
      }else if(videoQueue){
        times.encode.push(0);
        times.encodeBackpressure.push(await videoQueue.add(time,1/fps,frame));
      }else{times.encode.push(0);times.encodeBackpressure.push(0);}
      if(frame+1<frameCount)composer?.prefetchNext?.();
      completed++;
      if(frame%20===0){
        const mean100=values=>{const tail=values.slice(-100);return +(tail.reduce((a,b)=>a+b,0)/Math.max(1,tail.length)).toFixed(2);};
        const cpuTiming100Ms={scene:mean100(times.scene),compose:mean100(times.compose),
          piano:mean100(times.piano),score:mean100(times.score),effects:mean100(times.effects),
          svgDecode:mean100(times.svgDecode),encode:mean100(times.encode),
          encodeBackpressure:mean100(times.encodeBackpressure),
          encoderPacketWait:mean100(times.encoderPacketWait)};
        window.__offlineProgress={mode,phase:'rendering',lastUpdatedMs:performance.now(),completed,frameCount,svgDecodes,svgCacheHits,
          visibleSvgTiles,rasterCachePeakBytes,pianoLayerInfo,keyboardCamera,keyboardPixelProbe,cpuTiming100Ms,
          videoEngine:window.__scoreMotionActiveVideoEngine||'canvas',directEncoder:directSource?.snapshot()||null,
          encodeInFlight:videoQueue?.inFlight||0,encodePeakInFlight:videoQueue?.peakInFlight||0,
          encodeMaxInFlight:videoQueue?.maxInFlight||0,
          encoderBacklogLimit:backlogLimit,mp4:mp4Diagnostics.snapshot()};
        jsHeapPeak=Math.max(jsHeapPeak,performance.memory?.usedJSHeapSize||0);await yieldTurn();}
    }
    // All outstanding video frames must be encoded before muxer finalization.
    // The last progress display used to remain stuck at frameCount-14 even
    // while the output was draining/finalizing. Expose each actual stage.
    let finalizeMs=0;
    if(workerBridge){
      const audioWaitStarted=performance.now();
      if(audioTask)await awaitFinalStep(audioTask,'draining-audio',Math.max(180000,Math.ceil(seconds*1000)));
      audioWaitMs=performance.now()-audioWaitStarted;
      if(audioEncodeError)throw audioEncodeError;
      if(cancelRequested)throw Error('Cancelled');
      const fin=await workerBridge.finalize({
        onPhase:phase=>reportPhase(phase),
        signal:abortController.signal,
        timeoutMs:Math.max(180000,Math.ceil(seconds*1000))
      });
      videoDrainMs=fin.videoDrainMs||0;
      finalizeMs=fin.finalizeMs||0;
      if(fin.audioEncodedPackets)workerAudioPackets=fin.audioEncodedPackets;
      if(fin.audioEncodeMs)audioEncodeMs=fin.audioEncodeMs;
      finalized=true;
    }else{
      if(videoQueue){const drainStarted=performance.now();await awaitFinalStep(videoQueue.drain(),'draining-video');
        if(directSource)await awaitFinalStep(directSource.drain(),'draining-encoder');
        videoDrainMs=performance.now()-drainStarted;source.close();}
      const audioWaitStarted=performance.now();if(audioTask)await awaitFinalStep(audioTask,'draining-audio',Math.max(180000,Math.ceil(seconds*1000)));
      audioWaitMs=performance.now()-audioWaitStarted;
      if(audioEncodeError)throw audioEncodeError;
      if(cancelRequested)throw Error('Cancelled');
      const finalizeStarted=performance.now();if(output)await awaitFinalStep(output.finalize(),'finalizing-mp4');finalized=true;
      finalizeMs=performance.now()-finalizeStarted;
    }
    if(cancelRequested)throw Error('Cancelled');
    if(adaptiveTransfer&&(!composer?.pipeline163?.direct||!composer.pipeline163.directCalls||composer.pipeline163.calls!==composer.pipeline163.directCalls||composer.pipeline163.bytes!==0))throw Error('Adaptive direct transfer was not exercised consistently');
    reportPhase('reading-file');
    const readStarted=performance.now();
    if(opfs&&!opfs.handle)opfs.handle=await opfs.directory.getFileHandle(opfs.name);
    const resultFile=opfs?await awaitFinalStep(opfs.handle.getFile(),'reading-file'):null;
    readFileMs=performance.now()-readStarted;
    const bytes=resultFile?.size||output?.target.buffer?.byteLength||0;
    if(capturePixels&&composer)throw Error('GPU 합성에서는 Canvas2D 픽셀 캡처를 지원하지 않습니다.');
    if((output||workerBridge)&&storage!=='discard'){
      window.__offlineResult=resultFile||new Blob([output.target.buffer],{type:'video/mp4'});
      if(opfs){const {directory,name}=opfs;releaseResult=()=>directory.removeEntry(name);}
    }else window.__offlineResult=null;
    const fxRequested=stage?.settings?.piano?.fxRenderer||'canvas';
    const fxPiano=stage?.piano?.dynamic&&!stage?.settings?.effects?.minimalMode?'dynamic-webgl2':stage?.piano?.gpu?'pixi':'canvas';
    const fxScore=stage?.scoreGpu?'pixi':'canvas';
    reportPhase('completed',{mp4:mp4Diagnostics.snapshot()});
    const result={mode,pianoMode,pianoOptimizationApplied:false,scoreGlow,startSeconds,width,height,fps,seconds,frames:completed,bytes,
      videoEngine:pipelineMode&&!videoQueue&&!workerBridge?null:window.__scoreMotionActiveVideoEngine||'canvas',directEncoder:directSource?.snapshot()||null,
      workerPipeline:workerBridge?workerBridge.snapshot():(workerFallbackReason?{active:false,fallbackReason:workerFallbackReason}:null),
      ...(svgProfile165?{svgOptimization165:{version:'2.0.7.16.6.2',enabled:svgProfile165.optimize,stats:composer?.svg165?{...composer.svg165}:null,samples:svgSamples165,sampleMs:svgSampleMs165,scope:'Frame-local camera-grid and oversized visible miss pairs; max 2 concurrent requests; verified native cache reuse/prune; logical budget may be exceeded by current-frame working set; raw sample SHA-256'}}:{}),
      ...(instant174?.hints?{instant174:guard174?guard174.report():{transfer:false,reason:'no-compatible-device-hint',checks:[]}}:{}),
      ...(autoTransfer176&&guard174?{autoTransferGuard:guard174.report()}:{}),
      ...(adaptiveTransfer?{adaptiveTextureTransfer:{mode:'direct-transfer',mirror:{...composer.pipeline163}}}:{}),
      ...(pipelineMode?{pipelineDiagnostics:{version:'2.0.7.16.3',mode:pipelineMode,mirror:composer?.pipeline163?{...composer.pipeline163}:null,
        gpuCompletion:gpuSyncTimes163.length?summary(gpuSyncTimes163):null,gpuContexts:gpuContexts163,parity:parity163,parityMs:parityMs163,
        parityExact:parity163.length&&parity163.some(x=>x.directCalls>0)?parity163.every(x=>x.exact&&x.control.exact):null,
        scope:'CPU wall times overlap deferred GPU work; mirror bytes are logical RGBA size, not bus traffic. Sync mode deliberately serializes GPU. Parity samples only; not proof of all-frame equivalence.'}}:{}),
      gpuPipelineAudit1665:{version:'2.0.7.16.6.5',gpu:audit1665?.report()??null,
        fastPath:pianoRenderer1665?.fastPath1665?{lifetime:{...pianoRenderer1665.fastPath1665},duringRun:Object.fromEntries(Object.entries(pianoRenderer1665.fastPath1665).map(([k,v])=>[k,v-(fastBefore1665?.[k]??0)]))}:null,
        sourceAddSync:submission1665.length?{...summary(submission1665),samples:submission1665.length}:null,backlogHits:backlogHits1665,
        scope:'Manual diagnostics only: sampled GPU elapsed queries, not pure shader time; piano and score bracket stage.seek, composer brackets app.render. CPU submission includes source.add, not isolated VideoFrame creation. No forced wait. Pending samples discarded.'},
      crossPlatformDiagnostics:{version:'2.0.7.16.1',environment:env,
        visibility:{...visibility,end:document.visibilityState||'unknown'},
        scene:Object.fromEntries(Object.entries(sceneProfile).map(([name,values])=>[name,{...summary(values),samples:values.length}])),
        timingScope:'Synchronous CPU wall time of calls; GPU work may be deferred or charged to a later call. Do not sum overlapping metrics.',
        encoderProbes,actualEncoderConfig,encoderPreferenceOverride:window.__scoreMotionHardwareAccelerationOverride??null},
      encoderAcceleration:pipelineMode&&!videoQueue&&!workerBridge?null:window.__offlineEncoderAcceleration||'no-preference',finalStagesMs:Object.fromEntries(
        Object.entries(phaseTimes).map(([name,time])=>[name,Math.round(time-started)])),
      fxRendererRequested:fxRequested,fxRendererPiano:fxPiano,fxRendererScore:fxScore,
      fxPianoStats:stage?.piano?.gpu?.stats()||null,fxScoreStats:stage?.scoreGpu?.stats()||null,
      audioMode,storage:storage==='discard'?'discard':opfs?'opfs':'memory',audioInputBytes:audioInfo?.inputBytes||0,
      audioFetchMs:+(audioInfo?.fetchMs||0).toFixed(2),audioDecodeMs:+(audioInfo?.decodeMs||0).toFixed(2),
      audioEncodeMs:+audioEncodeMs.toFixed(2),audioWaitMs:+audioWaitMs.toFixed(2),
      audioEncodedPackets:workerBridge?workerAudioPackets:(audioTrack?.packetCount||0),audio:audioEncodeStats,
      generatedAudio,generatedAudioProgress:window.__scoreMotionOfflineAudioProgress,
      wallSec:+((performance.now()-started)/1000).toFixed(2),scene:summary(times.scene),compose:summary(times.compose),scoreOverlay:summary(times.scoreOverlay),scoreOverlayStats:null,staticHeads:null,titleDrawCalls:0,titleSkipped:0,background:summary(times.background),piano:summary(times.piano),pianoPaint:summary(times.pianoPaint),pianoCopy:summary(times.pianoCopy),pianoCalls:0,pianoResizes:0,pianoCopiedPixels:0,pianoDrawInfo:null,spriteCreates:0,spriteHits:0,spriteBuildMs:0,peakSpriteBytes:0,spriteEvictions:0,jsHeapStart,jsHeapPeak,jsHeapEnd:performance.memory?.usedJSHeapSize||null,score:summary(times.score),effects:summary(times.effects),svgDecode:summary(times.svgDecode),svgDecodes,svgCacheHits,svgSliceStats,visibleSvgTiles,rasterCachePeakBytes,pianoLayerInfo,keyboardCamera,keyboardPixelProbe,encode:summary(times.encode),encodeBackpressure:summary(times.encodeBackpressure),
      encoderPacketWait:summary(times.encoderPacketWait),encoderBacklogLimit:backlogLimit,requestedEncodeInFlight:maxEncodeInFlight,
      svgPrefetchStats:composer?.prefetchStats?{...composer.prefetchStats,pending:composer.prefetchPool.size,reservedBytes:composer.prefetchBytes}:null,
      encodeMaxInFlight:videoQueue?.maxInFlight||0,encodePeakInFlight:videoQueue?.peakInFlight||0,
      finalizeMs:+finalizeMs.toFixed(2),videoDrainMs:+videoDrainMs.toFixed(2),readFileMs:+readFileMs.toFixed(2),
      mp4Diagnostics:mp4Diagnostics.snapshot()};
    if(adaptive17){const {sampleSeconds,...options}=adaptive17;
      // wallSec remains the encode time; the additional verification cost is separate.
      reportPhase('validating-mp4');
      const quality=await validateMp417(window.__offlineResult,qualityRefs17,width,height,fps,abortController.signal);
      if(cancelRequested)throw Error('Cancelled');
      result.adaptive17={compat:'render-contract-1',options,projectEngine:videoEngine,qualitySetting:videoQuality,bitrateSetting:videoBitrate,nativeCache:nativeCache17,cacheBytes:cacheBytes17,samples:svgSamples165,quality,backlogHits:backlogHits1665};
      qualityRefs17.length=0;
      // Capture visibility changes during decoding as well.
      result.crossPlatformDiagnostics.visibility={...visibility,end:document.visibilityState||'unknown'};
      reportPhase('completed',{mp4:mp4Diagnostics.snapshot()});
      result.finalStagesMs=Object.fromEntries(Object.entries(phaseTimes).map(([name,time])=>[name,Math.round(time-started)]));
    }
    window.__offlineLastMetrics=result;
    return result;
  }catch(error){cancelRequested=true;reportPhase('failed',{
      error:String(error?.message||error),mp4:mp4Diagnostics.snapshot()});
    const settleWithin=async(promise,ms=12000)=>{let timer;try{return await Promise.race([promise,new Promise(resolve=>{timer=setTimeout(resolve,ms);})]);}finally{clearTimeout(timer);}};
    if(videoQueue)try{await settleWithin(videoQueue.settle());}catch(_){}
    directSource?.abort();
    if(workerBridge)try{await settleWithin(workerBridge.abort(),2500);}catch(_){}
    if(output&&!finalized)try{await settleWithin(output.cancel());}catch(_){}
    if(audioTask)try{await settleWithin(audioTask);}catch(_){}
    if(opfs)try{await opfs.directory.removeEntry(opfs.name);releaseResult=null;window.__offlineResult=null;}catch(clean){if(adaptive17||instant174)throw Object.assign(Error(String(error?.message||error)+'; OPFS cleanup: '+String(clean?.message||clean)),{cleanupUnconfirmed:true});}
    throw error;}
  finally{
    document.removeEventListener?.('visibilitychange',onVisibility);
    stage?.viewport?.classList?.remove('score-export-gpu-active');
    exportFilterStyle?.remove?.();
    if(workerBridge)try{workerBridge.terminate();}catch(_){}
    if(yieldChannel){yieldChannel.port1.onmessage=null;yieldChannel.port1.close();yieldChannel.port2.close();}
    activeAbort=null;audioInfo=null;
    audit1665?.close();
    composer?.close();
    window.__offlineLastProgress=window.__offlineProgress;window.__offlineProgress=null;
    if(window.__scoreExportFrameCanvas===canvas)window.__scoreExportFrameCanvas=null;
  }
}};
