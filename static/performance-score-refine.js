/* V2.2: bounded score-conditioned local refinement of a V2.1 time map.
 * Reuses continuous spectral features; no second FFT or media mutation.
 * Automatic proposals only. Fix original anchors at block boundaries and retain
 * exact baseline when evidence is ambiguous. Not a transcription algorithm. */
(function(root){'use strict';
const P=root.ScorePerformanceSync||(typeof require==='function'?require('./performance-sync.js'):null);
const Q=root.ScorePerformancePitch||(typeof require==='function'?require('./performance-pitch.js'):null);
const K=88,round=x=>Math.round(x*1e6)/1e6,clamp=(x,l,r)=>Math.max(l,Math.min(r,x));
const lower=(a,v,key=x=>x)=>{let l=0,r=a.length;while(l<r){const m=(l+r)>>>1;if(key(a[m])<v)l=m+1;else r=m;}return l;};
// At most ~8 MIDI seconds / 64 anchors per block; snap cuts to actual
// anchors so adding artificial boundary knots cannot change exterior slopes.
function blocks(anchors,measures,lock){
 const first=lower(anchors,lock,a=>a.midi),last=anchors.length-1,out=[];
 if(first>=last)return out;
 const cuts=new Set([first,last]);
 for(const m of measures||[]){if(!Number.isFinite(m?.midi))continue;const i=lower(anchors,m.midi,a=>a.midi);if(i>first&&i<last)cuts.add(i);}
 // Very short measures still have a fixed boundary; no pretending to repair
 // a block which has no interior notes. Long/sparse measures are bounded.
 let prev=first;for(const i of [...cuts].sort((a,b)=>a-b)){if(i<=prev)continue;while(i-prev>64||anchors[i].midi-anchors[prev].midi>8&&i-prev>2){let j=Math.min(i,prev+64,lower(anchors,anchors[prev].midi+8,a=>a.midi));j=Math.max(prev+1,j);out.push([prev,j]);prev=j;}if(i>prev){out.push([prev,i]);prev=i;}}
 return out;
}
function refine(events,F,baseline,measures=[],onsets=[],progress=()=>{}){
 if(baseline?.method!=='performance-sync-v1'||!P.validate(baseline)||!P.valid(baseline.anchors)||!Number.isFinite(F.step)||F.step<=0||F.frames<1||F.presence.length!==F.frames*K||F.attack.length!==F.frames*K)throw Error('invalid');
 const anchors=baseline.anchors,lock=baseline.user_locks.at(-1)?.midi_sec??anchors[0].midi;
 const sorted=events.slice().sort((a,b)=>a.second-b.second),times=P.groups(sorted),pitches=Q.pitchGroups(sorted,times),attacks=onsets.filter(Number.isFinite).slice().sort((a,b)=>a-b);
 const spans=blocks(anchors,measures,lock),next=anchors.map(a=>({...a}));
 let changed=0,corrected=0,checked=0,gain=0,ambiguous=0,inserted=0;const additions=[];
 function evidence(t,p){let a=0,s=0;const f=Math.round(t/F.step);for(let j=Math.max(0,f-1);j<=Math.min(F.frames-1,f+1);j++){let av=0,sv=0;for(const k of p){av+=F.attack[j*K+k];sv+=F.presence[j*K+k];}av/=p.length;sv/=p.length;if(.76*av+.24*sv>.76*a+.24*s){a=av;s=sv;}}
  const i=lower(attacks,t),distance=Math.min(Math.abs((attacks[i]??Infinity)-t),Math.abs((attacks[i-1]??-Infinity)-t));
  return {a,q:.76*a+.24*s,score:.76*a+.24*s+.12*Math.max(0,1-distance/.04)};
 }
 for(let b=0;b<spans.length;b++){
  if(b%16===0)progress(b/Math.max(1,spans.length));
  const [l,r]=spans[b],left=anchors[l],right=anchors[r];if(right.audio-left.audio>20)continue;
  const rows=[],knots=[];for(let i=l+1;i<r;i++)knots.push({old:anchors[i],i});
  // Missing global matches can be recovered when the local pitch evidence is
  // strong. Do not insert a knot merely because an interpolated point exists.
  for(let j=lower(times,left.midi+1e-6);j<times.length&&times[j]<right.midi-1e-6;j++){
   const i=lower(anchors,times[j]-1e-6,a=>a.midi);if(Math.abs((anchors[i]?.midi??Infinity)-times[j])<1e-6)continue;
   knots.push({old:{midi:times[j],audio:P.map(anchors,times[j])},i:-1});
  }
  if(knots.length>64)continue;knots.sort((a,b)=>a.old.midi-b.old.midi);
  for(const {old,i} of knots){
   const j=lower(times,old.midi-1e-7),p=Math.abs((times[j]??Infinity)-old.midi)<1e-6?pitches[j]:null;
   const origin={t:old.audio,cost:0,delta:0,raw:0};const options=[origin];
   if(p?.length){checked++;const base=evidence(old.audio,p);origin.raw=base.score;const window=.55,lo=Math.max(0,left.audio+1e-6,old.audio-window),hi=Math.min(F.duration,right.audio-1e-6,old.audio+window);
    const candidates=new Set();for(let k=lower(attacks,lo);k<attacks.length&&attacks[k]<=hi;k++)candidates.add(round(attacks[k]));
    // Continuous peaks provide candidates even when onset detection missed them.
    for(let f=Math.ceil(lo/F.step);f<=Math.min(F.frames-1,Math.floor(hi/F.step));f++)candidates.add(round(f*F.step));
    const alt=[];for(const t of candidates){if(Math.abs(t-old.audio)<.015)continue;const e=evidence(t,p),delta=e.score-base.score;
     if(e.q<.60||e.a<.48||delta<.14)continue;alt.push({t,raw:e.score,delta,cost:-delta+.16*Math.abs(t-old.audio)/window});}
    alt.sort((a,b)=>a.cost-b.cost); // reject separated near-equivalent peaks (repeated notes)
    if(alt.length){const best=alt[0],rival=alt.find(c=>Math.abs(c.t-best.t)>.10);if(rival&&rival.cost-best.cost<.075)ambiguous++;else options.push(...alt.filter(c=>Math.abs(c.t-best.t)<=.10).slice(0,8));}
   }
   rows.push({old,options,i});
  }
  // Dynamic programming, with all original knots as baseline candidates.
  // Preserve local monotonicity; never introduce a more extreme slope than
  // the original interval or the accepted V2.1 range.
  const seq=[{old:left,options:[{t:left.audio,cost:0,delta:0,raw:0}]} ,...rows,{old:right,options:[{t:right.audio,cost:0,delta:0,raw:0}]}];
  let prev=[0],trace=[];
  for(let i=1;i<seq.length;i++){const a=seq[i-1],z=seq[i],dm=z.old.midi-a.old.midi,original=z.old.audio-a.old.audio,ratio=original/dm,cur=z.options.map(()=>Infinity),back=z.options.map(()=>-1);
   for(let j=0;j<z.options.length;j++)for(let k=0;k<a.options.length;k++){const dt=z.options[j].t-a.options[k].t,slope=dt/dm;if(dt<=0||slope<Math.min(.15,ratio)-1e-9||slope>Math.max(6,ratio)+1e-9)continue;
    const cost=prev[k]+z.options[j].cost+.05*Math.abs(Math.log(dt/original));if(cost<cur[j]){cur[j]=cost;back[j]=k;}}
   trace.push(back);prev=cur;
  }
  if(!Number.isFinite(prev[0])||prev[0]>-.10)continue;
  let j=0;const edits=[];for(let i=seq.length-1;i>0;i--){const c=seq[i].options[j];if(i<seq.length-1&&c.t!==seq[i].old.audio)edits.push({i:seq[i].i,midi:seq[i].old.midi,...c});j=trace[i-1][j];}
  if(!edits.length||anchors.length+additions.length+edits.filter(e=>e.i<0).length>8002)continue;
  for(const e of edits){if(e.i<0){additions.push({midi:e.midi,audio:e.t});inserted++;}else next[e.i].audio=e.t;gain+=e.delta;corrected++;}changed++;
 }
 // Keep all baseline metadata and anchors outside accepted edits. Coverage
 // remains global path coverage, never a measured accuracy claim.
 next.push(...additions);next.sort((a,b)=>a.midi-b.midi);
 const result={...baseline,anchors:next,alignment_engine:'score-informed-v22',offset_sec:round(P.map(next,0)),tempo_ratio:round((next.at(-1).audio-next[0].audio)/(next.at(-1).midi-next[0].midi)),refinement:{blocks:spans.length,changed_blocks:changed,changed_anchors:corrected,inserted_anchors:inserted,checked_anchors:checked,ambiguous_anchors:ambiguous,evidence_gain:round(gain)}};
 if(!P.validate(result))throw Error('invalid');progress(1);return result;
}
root.ScorePerformanceScoreRefine={refine,blocks};if(typeof module!=='undefined')module.exports=root.ScorePerformanceScoreRefine;
})(typeof self!=='undefined'?self:globalThis);
