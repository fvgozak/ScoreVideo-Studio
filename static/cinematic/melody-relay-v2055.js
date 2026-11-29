/* V2.0.5.5: conservative transposition-invariant, non-overlapping motif relay. */
(function(root){'use strict';
 const version='2.0.5.5',finite=Number.isFinite,N=5,MAX_GAP=12,MAX_COMPARISONS=150000;
 const voiceKey=n=>`${n.groupKey||`${n.hand||'staff'}:${n.staffId??'unknown'}`} / ${n.voiceId??'?'}`;
 const clock=()=>root.performance?.now?.()??Date.now();
 function pattern(notes,voice,salience){
  const pitches=notes.map(n=>n.pitch),intervals=pitches.slice(1).map((p,i)=>p-pitches[i]);
  if(new Set(pitches).size<3||new Set(intervals).size<2||intervals.filter(d=>Math.abs(d)>0&&Math.abs(d)<=2).length<2)return null;
  const beats=notes.map(n=>n.beat),times=notes.map(n=>n.audio),axis=beats.every((b,i)=>finite(b)&&(i===0||b>beats[i-1]))?'beat':'audio',a=axis==='beat'?beats:times;
  const ds=a.slice(1).map((t,i)=>t-a[i]),sum=ds.reduce((x,y)=>x+y,0),span=times[N-1]-times[0];
  if(span<.12||span>12||ds.some(d=>d<=0)||sum<=0||times.slice(1).some((t,i)=>t-times[i]>3))return null;
  const hits=notes.filter(n=>salience.has(n)).length;if(hits<2)return null;
  const end=Math.max(times[N-1]+.05,Math.min(times[N-1]+2,finite(notes[N-1].endAudio)?notes[N-1].endAudio:times[N-1]+.1));
  return {notes,voice,start:times[0],last:times[N-1],end,span,axis,ds:ds.map(x=>x/sum),sum,signature:intervals.join(','),hits,pitch:pitches[0]};
 }
 function detect(notes,selected=[],overrides={}){
  const started=clock(),empty=(reason,extra={})=>({version,status:'fallback',reason,events:[],elapsedMs:clock()-started,...extra});
  if(!Array.isArray(notes)||!notes.length||notes.length>20000)return empty('no-notes-or-limit');
  const salience=new Set(selected.map(x=>x.n)),voices=new Map();
  for(const n of notes){if(!n||!finite(n.audio)||!finite(n.pitch)||!Number.isInteger(n.pitch)||n.pitch<0||n.pitch>127||n.voiceId==null||(!n.groupKey&&n.staffId==null))continue;const k=voiceKey(n);if(!voices.has(k))voices.set(k,[]);voices.get(k).push(n);}
  if(voices.size<2)return empty('single-or-unknown-voice');
  const windows=[];
  for(const [voice,ns] of voices){ns.sort((a,b)=>a.audio-b.audio||a.pitch-b.pitch);let seq=[];
   for(let i=0;i<ns.length;){let j=i+1;while(j<ns.length&&ns[j].audio-ns[i].audio<=.025)j++;const g=ns.slice(i,j).filter(n=>overrides[n.scoreKey]!=='ornament');const marked=g.filter(n=>salience.has(n));const note=g.length===1?g[0]:marked.length===1?marked[0]:null;
    if(!note){seq=[];}else{seq.push(note);if(seq.length>N)seq.shift();if(seq.length===N){const p=pattern(seq.slice(),voice,salience);if(p)windows.push(p);}}i=j;
   }
  }
  windows.sort((a,b)=>a.start-b.start||a.voice.localeCompare(b.voice)||a.pitch-b.pitch);const buckets=new Map(),matches=[];let comparisons=0;
  for(const b of windows){const key=b.axis+'|'+b.signature;const old=buckets.get(key)||[];const recent=old.filter(a=>b.start-a.last<=MAX_GAP);let best=null;
   for(const a of recent){if(++comparisons>MAX_COMPARISONS)return empty('comparison-budget',{windows:windows.length,comparisons});if(a.voice===b.voice||b.start<a.end-.025)continue;
    const ratio=b.sum/a.sum;if(ratio<.5||ratio>2)continue;const rhythmError=Math.max(...a.ds.map((d,i)=>Math.abs(d-b.ds[i])/Math.max(d,b.ds[i],.01)));if(rhythmError>.22)continue;
    const gap=Math.max(0,b.start-a.end),score=.75+.15*(1-rhythmError/.22)+.1*(a.hits+b.hits)/(N*2)-.12*gap/MAX_GAP;
    if(!best||score>best.score)best={a,b,score,rhythmError,gap};
   }
   if(best)matches.push(best);recent.push(b);buckets.set(key,recent);
  }
  // Suppress overlapping sliding-window hits; prefer best salience/rhythm, then earliest.
  matches.sort((a,b)=>b.score-a.score||a.b.start-b.b.start||a.a.start-b.a.start);const accepted=[];
  for(const m of matches){if(accepted.length>=500)break;if(accepted.some(x=>m.b.start<x.b.end&&m.b.end>x.b.start))continue;accepted.push(m);}
  accepted.sort((a,b)=>a.b.start-b.b.start);const events=accepted.map(({a,b,score,rhythmError,gap})=>({from:a.voice,to:b.voice,sourceStart:a.start,sourceEnd:a.end,targetStart:b.start,targetEnd:b.end,sourceMeasure:a.notes[0].measure??null,targetMeasure:b.notes[0].measure??null,transposition:b.pitch-a.pitch,intervals:a.signature.split(',').map(Number),rhythmAxis:a.axis,rhythmError,confidence:Math.max(0,Math.min(1,score)),gap,sourceNotes:a.notes,targetNotes:b.notes}));
  return {version,status:events.length?'ok':'fallback',reason:events.length?null:'no-confident-relay',windows:windows.length,comparisons,events,elapsedMs:clock()-started};
 }
 function select(valid,auto,overrides={}){const relay=detect(valid,auto,overrides);if(!relay.events.length)return {chosen:auto,relay};
  // Receiving motif has priority over a source motif that overlaps another relay.
  const spans=relay.events.flatMap(e=>[{start:e.sourceStart,end:e.sourceEnd,notes:e.sourceNotes,weight:e.confidence,priority:0},{start:e.targetStart,end:e.targetEnd,notes:e.targetNotes,weight:e.confidence,priority:1}]);
  const chosen=new Map();for(const item of auto){if(overrides[item.n.scoreKey]==='melody'||!spans.some(s=>item.n.audio>=s.start&&item.n.audio<s.end))chosen.set(item.n,item);}
  for(const s of spans)for(const n of s.notes){if(overrides[n.scoreKey]==='ornament')continue;if(s.priority===0&&spans.some(x=>x.priority===1&&n.audio>=x.start&&n.audio<x.end&&!x.notes.includes(n)))continue;chosen.set(n,{n,weight:s.weight});}
  return {chosen:[...chosen.values()].sort((a,b)=>a.n.audio-b.n.audio||a.n.pitch-b.n.pitch),relay};
 }
 function summary(r){if(!r)return null;return {...r,events:r.events.map(({sourceNotes,targetNotes,...e})=>({...e,sourcePitches:sourceNotes.map(n=>n.pitch),targetPitches:targetNotes.map(n=>n.pitch)}))};}
 const api={version,detect,select,summary,report(f){const r=root.ScoreMelodyTrackingV2054?.report(f);return {version,trackingStatus:r?.status||'no-score',settings:r?.settings,relay:r?.relay||null,maxAppliedPx:r?.maxAppliedPx??0};},save(f){const r=api.report(f),u=URL.createObjectURL(new Blob([JSON.stringify(r,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download='scoremotion-melody-relay-v2055-report.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);return r;}};root.ScoreMelodyRelayV2055=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window==='undefined'?globalThis:window);
