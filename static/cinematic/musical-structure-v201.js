/* ScoreMotion Cinematic V2.0.1 — explicit, read-only written-score analysis. */
(function(root){
'use strict';
const VERSION='2.0.1', EPS=1e-6;
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const arr=x=>Array.isArray(x)?x:[];
const r=x=>finite(x)?Math.round(x*1e6)/1e6:null;
const ratio=(n,d)=>finite(d)&&d>EPS?r(n/d):null;
const frac=x=>finite(x?.RealValue)?x.RealValue*4:null;
const sum=(a,f)=>a.reduce((s,x)=>s+f(x),0);
const max=a=>a.length?a.reduce((x,y)=>Math.max(x,y),-Infinity):null;
const min=a=>a.length?a.reduce((x,y)=>Math.min(x,y),Infinity):null;
function coverage(intervals,duration){
 if(!finite(duration)||duration<=EPS)return null;
 const a=intervals.filter(([s,e])=>finite(s)&&finite(e)&&e>s).map(([s,e])=>[Math.max(0,s),Math.min(duration,e)]).filter(([s,e])=>e>s).sort((x,y)=>x[0]-y[0]);
 let total=0,end=0;for(const [s,e] of a){total+=Math.max(0,e-Math.max(s,end));end=Math.max(end,e);}
 return {silentRatio:r(1-total/duration),leadingSilentBeats:r(a.length?a[0][0]:duration),trailingSilentBeats:r(duration-end)};
}
function boundsIndex(osmd){
 const bySource=new Map();for(const row of arr(osmd?.GraphicSheet?.MeasureList))for(const g of arr(row)){
  const source=g?.parentSourceMeasure, w=g?.PositionAndShape?.Size?.width;
  if(!source||!finite(w)||w<=0)continue;
  let rec=bySource.get(source);if(!rec){rec={widths:[],minWidths:[]};bySource.set(source,rec);}rec.widths.push(w);
  if(finite(g.minimumStaffEntriesWidth)&&g.minimumStaffEntriesWidth>0)rec.minWidths.push(g.minimumStaffEntriesWidth);
 }
 return bySource;
}
function analyzeFollower(f,{duration=null}={}){
 const started=typeof performance!=='undefined'?performance.now():Date.now();
 const osmd=f?.osmd, source=osmd?.Sheet?.SourceMeasures;
 if(!Array.isArray(source)||!source.length)throw Error('Load a rendered MusicXML score first.');
 const warnings=[], measures=[], starts=new Map(), graphics=boundsIndex(osmd), noteSeen=new Set();
 let lastIndex=-1, axisOrder=true;
 for(const a of arr(f.measureStarts)){
  if(!Number.isInteger(a.index)||a.index<0||a.index>=source.length)continue;
  if(a.index<=lastIndex||starts.has(a.index))axisOrder=false;
  lastIndex=a.index;if(!starts.has(a.index))starts.set(a.index,a);
 }
 if(!axisOrder)warnings.push('Repeated or non-monotonic follower measure visits: performance timing disabled; written analysis only.');
 if(starts.size!==source.length)warnings.push('Follower measure coverage differs from written measures; missing boundaries are not estimated.');
 const locateBeat=beat=>{let lo=0,hi=measures.length;while(lo<hi){const mid=(lo+hi)>>>1;if(measures[mid].startBeat<=beat+EPS)lo=mid+1;else hi=mid;}const m=measures[lo-1];return m&&finite(m.endBeat)&&beat>=m.startBeat-EPS&&beat<m.endBeat-EPS?m:null;};
 const accidentalNone=root.opensheetmusicdisplay?.AccidentalEnum?.NONE;
 let invalidBeat=0,invalidNote=0,unknownPitch=0;
 for(const [index,m] of source.entries()){
  const start=frac(m.AbsoluteTimestamp),length=frac(m.Duration),end=finite(start)&&finite(length)?start+length:null;
  if(!finite(start)||!finite(length)||length<=0)invalidBeat++;
  const onset=new Map(), voices=new Set(), staves=new Set(), pitches=[], intervals=[];
  let notes=0,grace=0,rests=0,hidden=0,accidentalCandidates=0,articulatedEntries=0,slurEnds=0;
  for(const c of arr(m.VerticalSourceStaffEntryContainers))for(const [si,e] of arr(c?.StaffEntries).entries()){
   if(!e)continue;
   for(const v of arr(e.VoiceEntries)){
    const t=frac(v.Timestamp)??frac(c.Timestamp);let hasVisiblePitch=false;
    for(const n of arr(v.Notes)){
     if(!n||noteSeen.has(n))continue;noteSeen.add(n);
     if(n.PrintObject===false||n.printObject===false){hidden++;continue;}
     const isRest=typeof n.isRest==='function'?n.isRest():n.isRestFlag===true;
     if(isRest){rests++;continue;}
     notes++;hasVisiblePitch=true;staves.add(si);voices.add(v.ParentVoice??`${si}:${v.VoiceId??'unknown'}`);
     const pitch=n.Pitch;let ht=null;try{ht=pitch?.getHalfTone?.();}catch(_){}
     if(finite(ht))pitches.push(ht);else unknownPitch++;
     // Accidental is a pitch spelling property, not proof of a printed accidental glyph.
     if(finite(accidentalNone)&&finite(pitch?.Accidental)&&pitch.Accidental!==accidentalNone)accidentalCandidates++;
     const isGrace=n.IsGraceNote===true||v.IsGrace===true||v.isGrace===true;
     if(isGrace){grace++;continue;}
     const d=frac(n.Length);
     if(!finite(t)||t<-EPS||!finite(length)||t>=length-EPS){invalidNote++;continue;}
     const key=r(t);onset.set(key,(onset.get(key)||0)+1);
     if(finite(d)&&d>0)intervals.push([t,t+d]);else invalidNote++;
     for(const slur of arr(n.NoteSlurs??n.slurs))if((slur.EndNote??slur.endNote)===n)slurEnds++;
    }
    if(hasVisiblePitch&&arr(v.Articulations??v.articulations).length)articulatedEntries++;
   }
  }
  const cov=coverage(intervals,length),g=graphics.get(m),a=starts.get(index),b=starts.get(index+1);
  let audioStart=axisOrder&&finite(a?.audio)?a.audio:null,audioEnd=null,timingSource=null;
  if(axisOrder&&finite(audioStart)&&finite(b?.audio)){audioEnd=b.audio;timingSource='next-follower-measure';}
  else if(axisOrder&&index===source.length-1&&finite(audioStart)&&finite(end)&&typeof f.scoreBeatToMidi==='function'&&typeof f.midiToAudio==='function'){
   const mapped=f.midiToAudio(f.scoreBeatToMidi(end));if(finite(mapped)){audioEnd=mapped;timingSource='mapped-written-end';}
  }
  if(finite(audioEnd)&&audioEnd<=audioStart+EPS){audioEnd=null;timingSource=null;warnings.push(`Non-positive mapped duration at written measure ${index+1}.`);}
  const dur=finite(audioEnd)&&finite(audioStart)?audioEnd-audioStart:null;
  measures.push({index,number:String(m.MeasureNumberXML??m.MeasureNumber??index+1),startBeat:r(start),endBeat:r(end),quarterBeats:r(length),
   written:{notes,graceNotes:grace,restSymbols:rests,hiddenNotes:hidden,onsets:onset.size,onsetsPerQuarter:ratio(onset.size,length),notesPerQuarter:ratio(notes-grace,length),maxSimultaneousWrittenNotes:max([...onset.values()])??0,activeVoices:voices.size,activeStaves:staves.size,pitchRangeSemitones:pitches.length?max(pitches)-min(pitches):null,articulatedVoiceEntries:articulatedEntries,slurEnds,accidentalCandidates:finite(accidentalNone)?accidentalCandidates:null,...(cov??{silentRatio:null,leadingSilentBeats:null,trailingSilentBeats:null})},
   timing:{audioStart:r(audioStart),audioEnd:r(audioEnd),duration:r(dur),source:timingSource,effectiveQuarterBpm:finite(dur)?ratio(length*60,dur):null,scoreTempoBpm:finite(m.TempoInBPM)&&m.TempoInBPM>0?r(m.TempoInBPM):null},
   geometry:{widthOsmdUnits:r(g?max(g.widths):null),widthPerAudioSecond:g&&finite(dur)?ratio(max(g.widths),dur):null,staffMeasureCount:g?.widths.length??0,staffEntriesMinWidthHint:r(g?max(g.minWidths):null)},
   performance:{mappedAttacks:0,velocityMean:null,attacksPerSecond:null},phraseBoundaryBefore:null});
 }
 const sortedBeats=measures.every((m,i)=>finite(m.startBeat)&&finite(m.endBeat)&&(!i||m.startBeat>=measures[i-1].endBeat-EPS));
 if(!sortedBeats)warnings.push('Written beat intervals overlap or are unavailable; attack-to-measure assignment disabled.');
 const vel=measures.map(()=>({sum:0,count:0}));let unassigned=0;
 for(const n of arr(f.noteTriggers)){
  const m=sortedBeats&&finite(n.beat)?locateBeat(n.beat):null;if(!m){unassigned++;continue;}
  m.performance.mappedAttacks++;if(finite(n.velocity)){vel[m.index].sum+=n.velocity;vel[m.index].count++;}
 }
 for(const m of measures){const v=vel[m.index];m.performance.velocityMean=ratio(v.sum,v.count);m.performance.attacksPerSecond=axisOrder&&sortedBeats?ratio(m.performance.mappedAttacks,m.timing.duration):null;}
 // Boundary hypotheses, not phrase segmentation. No inference from long held notes as silence.
 for(let i=1;i<measures.length;i++){
  const p=measures[i-1],m=measures[i],reasons=[];let score=0;
  const gap=finite(p.written.trailingSilentBeats)&&finite(m.written.leadingSilentBeats)?p.written.trailingSilentBeats+m.written.leadingSilentBeats:null;
  if(finite(gap)&&gap>=1-EPS){reasons.push({kind:'written-silence',quarterBeats:r(gap)});score+=3;}
  if(p.written.slurEnds>0){reasons.push({kind:'previous-measure-slur-end',count:p.written.slurEnds});score+=1;}
  const a=p.timing.scoreTempoBpm,b=m.timing.scoreTempoBpm;
  if(finite(a)&&finite(b)&&Math.abs(b/a-1)>=.15){reasons.push({kind:'score-tempo-change',ratio:r(b/a)});score+=2;}
  if(score>=2)m.phraseBoundaryBefore={score,confidence:'heuristic',reasons};
 }
 if(invalidBeat||invalidNote||unknownPitch)warnings.push(`Model coverage: invalid measure timing=${invalidBeat}, note timing=${invalidNote}, unknown pitch=${unknownPitch}.`);
 if(unassigned)warnings.push(`${unassigned} mapped attacks could not be assigned to written beat intervals.`);
 const timed=measures.filter(m=>finite(m.timing.duration)).length,geometric=measures.filter(m=>finite(m.geometry.widthOsmdUnits)).length;
 const result={schema:'scoremotion-cinematic-structure/2.0.1',version:VERSION,status:warnings.length||timed!==measures.length||geometric!==measures.length?'partial':'ok',scope:'OSMD parsed written model and current ScoreFollower mapping; not raw XML inventory or repeat-expanded performance reconstruction',layout:f.scrollMode??null,
 summary:{measures:measures.length,writtenNotes:sum(measures,m=>m.written.notes),graceNotes:sum(measures,m=>m.written.graceNotes),writtenOnsets:sum(measures,m=>m.written.onsets),mappedAttacks:arr(f.noteTriggers).length,assignedAttacks:sum(measures,m=>m.performance.mappedAttacks),unassignedAttacks:unassigned,timedMeasures:timed,geometryMeasures:geometric,phraseCandidates:measures.filter(m=>m.phraseBoundaryBefore).length,mediaDuration:r(duration),analysisMs:null},measures,warnings,
 limitations:['Written counts reflect OSMD parsed notes, including ties and grace notes; hidden notes excluded; rests may be synthesized by OSMD.','Silence means no visible written pitched-note duration across all staves; pedal resonance and audio are not analyzed.','Onsets use written beat, not MIDI attack time; simultaneous written notes may include tie continuations.','Accidental candidates are pitch-spelling hints, not printed accidental counts. Staff-entry minimum width is an unverified OSMD internal hint, not a collision-safe minimum.','Last measure end is mapped from written end, not media duration; offset and sync may yield negative or out-of-media times.','No cadence, harmony, fermata, audio silence, motif or dynamic-mark analysis yet. Phrase candidates are not authoritative.','No repeat traversal reconstruction, layout mutation, frame-loop hook, or automatic upload.']};
 result.summary.analysisMs=r((typeof performance!=='undefined'?performance.now():Date.now())-started);return result;
}
function analyze(){const s=root.__scoreVideoDebug?.getStage?.();if(!s?.follower)throw Error('Load a score project first.');if(root.ScoreOfflineExport?.running||root.document?.body?.classList.contains('render-ui-active'))throw Error('Finish export before analyzing.');return analyzeFollower(s.follower,{duration:s.meta?.audio_duration_sec});}
function table(report=analyze()){return report.measures.map(m=>({index:m.index+1,measure:m.number,beats:m.quarterBeats,notes:m.written.notes,onsets:m.written.onsets,chord:m.written.maxSimultaneousWrittenNotes,seconds:m.timing.duration,width:m.geometry.widthOsmdUnits,widthPerSecond:m.geometry.widthPerAudioSecond,attacks:m.performance.mappedAttacks,phrase:m.phraseBoundaryBefore?.score??null}));}
function save(report=analyze()){if(report?.schema!=='scoremotion-cinematic-structure/2.0.1')throw Error('Invalid structure report.');const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'})),a=root.document.createElement('a');a.href=url;a.download='scoremotion-cinematic-v201-report.json';root.document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);return report.summary;}
const api={version:VERSION,analyze,analyzeFollower,table,save};root.ScoreCinematicV201=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
