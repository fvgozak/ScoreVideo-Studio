'use strict';
importScripts('./performance-sync.js?v=20','./performance-pitch.js?v=20','./performance-score-informed.js?v=21','./performance-score-refine.js?v=22');
self.onmessage=({data})=>{try{
 const progress=value=>self.postMessage({progress:value});const events=data.events.slice().sort((a,b)=>a.second-b.second);let result;
 if(data.timingOnly||data.engine==='timing'){const onset=ScorePerformanceSync.onsets(data.channels,data.sampleRate,progress);result=ScorePerformanceSync.analyze(events,onset,data.sync,data.end,progress);result.alignment_engine='timing-only-v1';}
 else if(data.engine==='pitch'){const onset=ScorePerformanceSync.onsets(data.channels,data.sampleRate,progress),features=ScorePerformancePitch.extract(data.channels,data.sampleRate,onset,progress);result=ScorePerformancePitch.analyze(events,onset,features,data.sync,data.end,progress);}
 else{const features=ScorePerformanceScoreInformed.extract(data.channels,data.sampleRate,p=>progress(p*.9));let onset=[];try{onset=ScorePerformanceSync.onsets(data.channels,data.sampleRate,p=>progress(.612+p*.08));}catch(e){if(e.message!=='weak')throw e;}result=ScorePerformanceScoreInformed.analyze(events,features,data.sync,data.end,p=>progress(.676+Math.max(0,p-.68)*(data.engine==='score'?.324:.284)/.32),onset);if(data.engine!=='score')result=ScorePerformanceScoreRefine.refine(events,features,result,data.measures||[],onset,p=>progress(.96+.04*p));}
 self.postMessage({result});}catch(e){self.postMessage({error:e.message});}};
