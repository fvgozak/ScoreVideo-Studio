/* ScoreMotion V2.0.5 — read-only musical hypotheses and opt-in camera point drafts. */
(function(root){'use strict';
const VERSION='2.0.5', finite=Number.isFinite, clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const median=a=>{const b=a.filter(finite).sort((x,y)=>x-y);return b.length?(b[(b.length-1)>>1]+b[b.length>>1])/2:null;};
const rel=(x,b)=>finite(x)&&finite(b)&&b>0?x/b:null;
const round=x=>Math.round(x*1000)/1000;
function analyze(report){
 const rows=report?.measures;
 if(!Array.isArray(rows)||!rows.length||rows.length>10000||report.status!=='ok'||report.summary?.timedMeasures!==rows.length||report.summary?.unassignedAttacks!==0)throw Error('Complete V2.0.1 timing and attack mapping required');
 if(rows.some((m,i)=>m.index!==i||!finite(m.startBeat)||!finite(m.endBeat)||m.endBeat<=m.startBeat||!finite(m.timing?.audioStart)||!finite(m.timing?.audioEnd)||m.timing.audioEnd<=m.timing.audioStart||!finite(m.timing.effectiveQuarterBpm)||m.timing.effectiveQuarterBpm<=0||(i&&(Math.abs(m.startBeat-rows[i-1].endBeat)>1e-5||Math.abs(m.timing.audioStart-rows[i-1].timing.audioEnd)>1e-4))))throw Error('Non-contiguous or invalid measure axis');
 const bpm=m=>m.timing.effectiveQuarterBpm, density=m=>m.written?.onsetsPerQuarter, vel=m=>m?.performance?.velocityMean, range=m=>m.written?.pitchRangeSemitones;
 const candidates=[];
 for(let i=0;i<rows.length;i++){
  const m=rows[i],next=rows[i+1],prev=rows[i-1],near=rows.slice(Math.max(0,i-4),i).concat(rows.slice(i+1,i+5)),left=rows.slice(Math.max(0,i-4),i);
  if(near.length<2)continue;
  const tempo=rel(bpm(m),median(near.map(bpm))),onset=rel(density(m),median(near.map(density))),dynamic=rel(vel(m),median(near.map(vel))),register=rel(range(m),median(near.map(range)));
  const reasons=[];let score=0;
  const add=(kind,value,weight)=>{reasons.push({kind,value:round(value),weight});score+=weight;};
  // A single musical feature is insufficient for a boundary, except explicit written silence.
  if(tempo!==null&&tempo<=.82)add('local-slowdown',tempo,2);
  if(onset!==null&&onset<=.65)add('onset-drop',onset,2);
  if(m.written?.slurEnds>0)add('slur-end',m.written.slurEnds,1);
  if(dynamic!==null&&dynamic<=.78)add('velocity-drop',dynamic,1);
  const gap=finite(m.written?.trailingSilentBeats)&&finite(next?.written?.leadingSilentBeats)?m.written.trailingSilentBeats+next.written.leadingSilentBeats:0;
  if(gap>=1)add('written-gap',gap,3);
  const base=median(left.map(bpm));
  if(next&&base&&bpm(next)>=base*.9&&tempo!==null&&tempo<=.82)add('tempo-recovery',bpm(next)/base,1);
  if(next&&score>=3&&reasons.some(x=>['local-slowdown','onset-drop','written-gap'].includes(x.kind)))candidates.push({kind:'phrase-boundary',index:i,measure:m.number,targetIndex:i+1,time:next.timing.audioStart,score,reasons});
  // Gradual tempo trend, only when three successive intervals show consistent change.
  if(i>=3){const trend=rows.slice(i-3,i+1).map(bpm),ratio=trend[3]/trend[0];const down=trend.slice(1).every((v,j)=>v<=trend[j]*.99),up=trend.slice(1).every((v,j)=>v>=trend[j]*1.01);
   if((down&&ratio<=.80)||(up&&ratio>=1.25))candidates.push({kind:down?'ritardando':'accelerando',index:i,measure:m.number,targetIndex:i,time:m.timing.audioStart,score:3+Math.min(2,Math.abs(Math.log(ratio))*3),reasons:[{kind:'tempo-trend',value:round(ratio),weight:3}]});
  }
  // Relative dynamic peak plus density or register evidence, not a harmonic interpretation.
  const localVel=median(near.map(vel)),v=vel(m);
  if(dynamic!==null&&dynamic>=1.18&&v-localVel>=8&&v>=(vel(prev)??-Infinity)&&v>=(vel(next)??-Infinity)&&((onset!==null&&onset>=1.1)||(register!==null&&register>=1.3)||m.written?.maxSimultaneousWrittenNotes>=3)){
   candidates.push({kind:'climax',index:i,measure:m.number,targetIndex:i,time:m.timing.audioStart,score:3+Math.min(2,(dynamic-1)*4),reasons:[{kind:'velocity-peak',value:round(dynamic),weight:2},{kind:'density-register-chord',value:round(Math.max(onset??0,register??0)),weight:1}]});
  }
 }
 const end=rows.at(-1);candidates.push({kind:'ending',index:rows.length-1,measure:end.number,targetIndex:rows.length-1,time:end.timing.audioStart,score:3,reasons:[{kind:'written-end',value:1,weight:3}]});
 return {version:VERSION,status:'ok',measures:rows.length,mediaDuration:report.summary.mediaDuration,candidates:candidates.sort((a,b)=>a.time-b.time||b.score-a.score||a.kind.localeCompare(b.kind)),notes:['Heuristic hypotheses, not harmonic phrase segmentation. Tempo is mapped performance tempo, not audio transcription. Ending time is mapped written time.']};
}
function interval(p,t){const number=(v,d)=>finite(Number(v))?Number(v):d;const start=t+clamp(number(p.timing,-.6),-2,1.5);return [start,start+.85+.45+clamp(number(p.duration,1.6),.4,5)+1+.18];}
function draft(report,notes,existing=[],ties=[]){
 const analysis=analyze(report),rows=report.measures;
 const valid=n=>typeof n?.scoreKey==='string'&&n.scoreKey.length>0&&n.scoreKey.length<=80&&[n.audio,n.beat,n.pitch,n.noteX,n.noteY].every(finite);
 const attacks=notes.filter(valid).sort((a,b)=>a.audio-b.audio||a.pitch-b.pitch||a.scoreKey.localeCompare(b.scoreKey));
 const byKey=new Map(),duplicate=new Set();for(const n of [...attacks,...ties.filter(valid)]){if(byKey.has(n.scoreKey))duplicate.add(n.scoreKey);byKey.set(n.scoreKey,n);}
 const occupied=[],keys=new Set();for(const p of existing){const n=byKey.get(p.key);if(!n||duplicate.has(p.key))return {...analysis,status:'blocked',reason:'unresolved-existing-point',draft:[]};keys.add(p.key);occupied.push(interval(p,n.audio));}
 const end=finite(analysis.mediaDuration)?analysis.mediaDuration:rows.at(-1).timing.audioEnd;
 const limit=Math.max(0,Math.min(24,500-existing.length,Math.round(end/12)||1));
 const chosen=[];const overlap=(a,b)=>a[0]<b[1]+.25&&b[0]<a[1]+.25;
 // Rank all hypotheses, suppress overlapping shots and avoid clustering.
 const sorted=[...analysis.candidates].sort((a,b)=>b.score-a.score||a.time-b.time||a.kind.localeCompare(b.kind));
 for(const c of sorted){if(chosen.length>=limit)break;const m=rows[c.targetIndex];const pool=attacks.filter(n=>n.beat>=m.startBeat-1e-6&&n.beat<m.endBeat-1e-6&&n.audio>=m.timing.audioStart-.1&&n.audio<=m.timing.audioEnd+.1&&!duplicate.has(n.scoreKey));if(!pool.length)continue;
  const t=pool[0].audio,group=pool.filter(n=>n.audio-t<=.055&&n.systemKey===pool[0].systemKey);const n=group.reduce((a,b)=>b.pitch>a.pitch?b:a);
  if(keys.has(n.scoreKey)||chosen.some(p=>p.key===n.scoreKey||Math.abs(p.time-n.audio)<5.2))continue;
  const point={key:n.scoreKey,measure:n.measure,pitch:n.pitch,beat:n.beat,zoom:c.kind==='climax'?1.12:1.05,duration:c.kind==='climax'?1.3:.8,shake:0,timing:-.65,auto:true,kind:c.kind};
  const win=interval(point,n.audio);if(win[0]<0||win[1]>end||occupied.some(w=>overlap(w,win)))continue;
  occupied.push(win);chosen.push({...point,time:n.audio,sourceMeasure:c.measure});
 }
 chosen.sort((a,b)=>a.time-b.time);return {...analysis,draft:chosen,existingCount:existing.length,notes:[...analysis.notes,'Draft only; applying explicitly switches to Points mode with modest zoom. Existing points are preserved; unresolved anchors block application.']};
}
function fromFollower(f,{duration=null,existing=[]}={}){
 if(!f?.osmd||!root.ScoreCinematicV201)throw Error('Load a rendered score and V2.0.1');
 if((f.osmd.Sheet?.Repetitions||[]).some(r=>r.virtualOverallRepetition!==true))throw Error('Repeat traversal unsupported');
 return draft(root.ScoreCinematicV201.analyzeFollower(f,{duration}),f.noteTriggers||[],existing,f.tieContinuations||[]);
}
function toPoints(result){if(result?.status!=='ok')return [];return result.draft.map(({time,sourceMeasure,...point})=>({...point}));}
const api={version:VERSION,analyze,draft,fromFollower,toPoints};root.ScorePhraseDirectionV205=Object.freeze(api);if(typeof module!=='undefined')module.exports=api;
})(typeof window==='undefined'?globalThis:window);
