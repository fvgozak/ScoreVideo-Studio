/* Browser-owned MP4 export. The validated frame engine remains shared with the
   isolated experiment; no video frames are sent to the Python server. */
(function(root){
  'use strict';
  let modulePromise=null,cancelled=false,running=false,moduleAttempt=0;
  const modulePaths=['offline.js','offline-generated-audio.js','direct-video-encoder.js','offline-audio.js','video-encode-queue.js','mp4-diagnostics.js','mediabunny.min.mjs'];
  async function moduleFailure(error,requestedPath){
    const failures=[];
    try{
      const response=await fetch(requestedPath,{cache:'no-store'});
      const type=response.headers.get('content-type')||'없음';
      if(!response.ok||!/(javascript|ecmascript)/i.test(type))failures.push(`${requestedPath}: HTTP ${response.status}, Content-Type ${type}`);
      await response.body?.cancel();
    }catch(problem){failures.push(`${requestedPath}: ${problem.message}`);}
    await Promise.all(modulePaths.map(async name=>{
      const path=`/static/offline/${name}`;
      try{
        const response=await fetch(path,{method:'HEAD',cache:'no-store'});
        const type=response.headers.get('content-type')||'없음';
        if(!response.ok||!/(javascript|ecmascript)/i.test(type))failures.push(`${path}: HTTP ${response.status}, Content-Type ${type}`);
      }catch(problem){failures.push(`${path}: ${problem.message}`);}
    }));
    return Error(`고속 엔진 모듈 로딩 실패${failures.length?` (${failures.join('; ')})`:''}: ${error.message}`);
  }

  async function probe(width=1280,height=720,fps=30,bitrate='auto'){
    if(!Number.isInteger(width)||!Number.isInteger(height)||width<200||height<200||width>8192||height>8192||width%2||height%2)
      return {supported:false,reason:'출력 크기는 200~8192 범위의 짝수 픽셀이어야 합니다.'};
    if(!root.isSecureContext)return {supported:false,reason:'보안 컨텍스트(로컬호스트 또는 HTTPS)가 필요합니다.'};
    if(!root.VideoEncoder||!root.AudioEncoder)return {supported:false,reason:'WebCodecs H.264/AAC 인코더를 지원하지 않습니다.'};
    if(!root.AudioContext||!root.createImageBitmap||!document.createElement('canvas').getContext('2d'))
      return {supported:false,reason:'오디오 디코딩 또는 Canvas 합성을 지원하지 않습니다.'};
    if(!navigator.storage?.getDirectory)return {supported:false,reason:'장시간 MP4를 저장할 OPFS를 지원하지 않습니다.'};
    try{
      const chosenBitrate=bitrate==='auto'?Math.min(100_000_000,Math.max(8_000_000,Math.round(width*height*fps*.14))):Number(bitrate)*1_000_000;
      const codecs=width*height*fps>1920*1080*60?['avc1.640034']:
        width*height*fps>1920*1080*30?['avc1.64002a','avc1.640034']:['avc1.420028','avc1.64002a'];
      let video=null;
      for(const codec of codecs){
        const result=await VideoEncoder.isConfigSupported({codec,width,height,framerate:fps,bitrate:chosenBitrate});
        if(result.supported){video=result;break;}
      }
      const audio=await AudioEncoder.isConfigSupported({codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:2,bitrate:192000});
      if(!video||!audio.supported)return {supported:false,reason:`${width}×${height} · ${fps}fps에서 H.264 또는 AAC 인코더를 사용할 수 없습니다.`};
      const directory=await navigator.storage.getDirectory();
      if(!directory)return {supported:false,reason:'OPFS 저장 공간에 접근할 수 없습니다.'};
      await engine();
      return {supported:true,reason:'WebCodecs H.264/AAC · OPFS 사용 가능'};
    }catch(error){return {supported:false,reason:`인코더 확인 실패: ${error.message}`};}
  }

  async function engine(){
    if(!modulePromise){
      const path=`/static/offline/offline.js?v=localaudio1&parallelAudio1&crossDiag207161=1&pipeline207163=1&adaptive207164=1&svg207165=1&svgPipeline2071661=1&svgCamera2071662=1&gpuFast2071665=1&svgPrefetch20712=1&adaptive20717=1&spatial207172=1&instant207174=1${moduleAttempt?`&retry=${moduleAttempt}`:''}`;
      modulePromise=import(path).catch(async error=>{modulePromise=null;moduleAttempt++;throw await moduleFailure(error,path);});
    }
    await modulePromise;
    if(!root.ScoreOfflinePrototype)throw Error('오프라인 MP4 모듈을 불러오지 못했습니다.');
    return root.ScoreOfflinePrototype;
  }

  async function run({fps,quality='high',bitrate='auto',maxEncodeInFlight=2,videoEngine='canvas',benchmarkSeconds=0,pipelineMode=null,adaptiveTransfer=false,svgProfile165=null,adaptive17=null,instant174=null,onProgress=()=>{}}){
    if(running)throw Error('다른 오프라인 MP4 출력이 진행 중입니다.');
    running=true;cancelled=false;
    const timer=setInterval(()=>{if(root.__offlineProgress)onProgress(root.__offlineProgress);},1000);
    try{
      const api=await engine();
      if(cancelled)throw Error('Cancelled');
      if(![0,5,10].includes(benchmarkSeconds))throw Error('Invalid diagnostic duration');
      const duration=Number(root.__scoreVideoDebug?.getStage()?.meta?.audio_duration_sec);
      if(benchmarkSeconds&&!(duration>0&&Number.isFinite(duration)))throw Error('Diagnostic requires a valid project duration');
      const excerpt=benchmarkSeconds?Math.min(benchmarkSeconds,duration):0;
      if(pipelineMode!==null&&(!benchmarkSeconds||!['baseline','scene','compose','sync','discard','direct-transfer','parity'].includes(pipelineMode)))throw Error('Invalid pipeline diagnostic');
      const noVideo=['scene','compose','sync','parity'].includes(pipelineMode),noFile=noVideo||pipelineMode==='discard';
      const metrics=await api.run(noVideo?'compose':'full',{fps,fullSong:!benchmarkSeconds,seconds:excerpt||30,audioMode:benchmarkSeconds?'none':'source',storage:pipelineMode==='discard'?'discard':'opfs',pipelineMode,adaptiveTransfer,svgProfile165,adaptive17,
        instant174,pianoMode:'baseline',videoQuality:quality,videoBitrate:bitrate,maxEncodeInFlight:root.__scoreMotionExportLabV20712?.queue??maxEncodeInFlight,videoEngine,svgPrefetch:root.__scoreMotionExportLabV20712?.prefetch??false});
      if(benchmarkSeconds)metrics.benchmark={kind:'video-only-excerpt',maxSeconds:benchmarkSeconds,startSeconds:0,seconds:metrics.seconds,audioIncluded:false};
      if(cancelled){await api.release();throw Error('Cancelled');}
      if(noFile)return {file:null,metrics};
      const file=root.__offlineResult;
      if(!(file instanceof Blob)||file.size<4096){await api.release();throw Error('완성된 MP4 파일이 유효하지 않습니다.');}
      return {file,metrics};
    }finally{clearInterval(timer);running=false;}
  }

  root.ScoreOfflineExport={probe,run,
    cancel(){cancelled=true;root.ScoreOfflinePrototype?.cancel();},
    release(){return root.ScoreOfflinePrototype?.release()||Promise.resolve();},
    get running(){return running;}
  };
})(window);
