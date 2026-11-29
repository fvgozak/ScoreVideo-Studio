/* V2.1: independent score-conditioned frame alignment (no audio transcription).
 * Reference: Peter, Hu & Widmer, Precise and Simple Audio-to-Score Alignment,
 * arXiv:2605.20014. This is not a port of Parangonar or its exact algorithm. */
(function(root){'use strict';
const P=root.ScorePerformanceSync||(typeof require==='function'?require('./performance-sync.js'):null);
const Q=root.ScorePerformancePitch||(typeof require==='function'?require('./performance-pitch.js'):null);
const N=4096,W=2048,K=88,MAX=8000,INF=1e30;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),round=x=>Math.round(x*1e6)/1e6;
function extract(channels,sr,progress=()=>{}){
 if(!Array.isArray(channels)||!channels.length||channels.length>2||!Number.isFinite(sr)||sr<8000||sr>16000||channels.some(c=>c.length!==channels[0].length)||channels[0].length/sr>900)throw Error('limit');
 const hop=Math.round(sr*.02),step=hop/sr,frames=Math.ceil(channels[0].length/hop),presence=new Float32Array(frames*K),attack=new Float32Array(frames*K),energy=new Float32Array(frames),rev=new Uint16Array(N),win=new Float64Array(W),re=new Float64Array(N),im=new Float64Array(N),cos=new Float64Array(N/2),sin=new Float64Array(N/2),spec=new Float32Array(N/2),fund=new Float32Array(K),raw=new Float32Array(K);
 for(let i=0;i<N;i++){let r=0,j=i;for(let b=0;b<12;b++){r=(r<<1)|(j&1);j>>=1;}rev[i]=r;if(i<N/2){cos[i]=Math.cos(2*Math.PI*i/N);sin[i]=-Math.sin(2*Math.PI*i/N);}if(i<W)win[i]=.5-.5*Math.cos(2*Math.PI*i/(W-1));}
 // Interpolated harmonics; fixed transform plans, reused buffers, no per-frame FFT allocations.
 const bins=Array.from({length:K},(_,p)=>Array.from({length:4},(_,h)=>440*2**((p+21-69)/12)*(h+1)*N/sr));
 const peak=b=>{const i=Math.floor(b),u=b-i;return i<1||i+1>=spec.length?0:spec[i]*(1-u)+spec[i+1]*u;};
 let maxEnergy=0,maxAttack=0;
 for(let f=0;f<frames;f++){
  spec.fill(0);const off=f*hop+Math.round(sr*.02)-W/2;
  let rms=0;
  for(const ch of channels){re.fill(0);im.fill(0);let sq=0;for(let i=0;i<W;i++){const v=ch[off+i]||0;re[rev[i]]=v*win[i];sq+=v*v;}rms=Math.max(rms,Math.sqrt(sq/W));
   for(let len=2;len<=N;len*=2){const h=len/2,stride=N/len;for(let x=0;x<N;x+=len)for(let j=0;j<h;j++){const a=x+j,b=a+h,z=j*stride,r=re[b]*cos[z]-im[b]*sin[z],v=re[b]*sin[z]+im[b]*cos[z];re[b]=re[a]-r;im[b]=im[a]-v;re[a]+=r;im[a]+=v;}}
   for(let i=1;i<spec.length;i++)spec[i]=Math.max(spec[i],Math.sqrt(re[i]*re[i]+im[i]*im[i])/W);
  }
  energy[f]=rms;maxEnergy=Math.max(maxEnergy,rms);
  for(let p=0;p<K;p++){const [a,b,c,d]=bins[p],v=peak(a);fund[p]=v;raw[p]=v+.35*Math.min(peak(b),v*2)+.18*Math.min(peak(c),v*2)+.1*Math.min(peak(d),v*2);}
  let max=0;const offP=f*K,lag=(f-3)*K;
  for(let p=0;p<K;p++){const alias=Math.max(p>=12?fund[p-12]*.45:0,p>=19?fund[p-19]*.3:0,p>=24?fund[p-24]*.18:0);const v=Math.max(0,raw[p]-alias);presence[offP+p]=v;max=Math.max(max,v);const d=Math.max(0,v-(lag>=0?presence[lag+p]:0));attack[offP+p]=d;maxAttack=Math.max(maxAttack,d);}
  if(f%200===0)progress(.68*f/Math.max(1,frames));
 }
 if(maxEnergy<.00005||maxAttack<.000005)throw Error('pitchWeak');
 // Normalize locally, but gate silent/very weak frames. Keep true spectral rise distinct from sustained energy.
 let first=-1,last=-1;
 for(let f=0;f<frames;f++){let mp=0,ma=0;const off=f*K;for(let p=0;p<K;p++){mp=Math.max(mp,presence[off+p]);ma=Math.max(ma,attack[off+p]);}
  if(energy[f]>maxEnergy*.008&&ma>maxAttack*.012){if(first<0)first=f;last=f;}
  const gate=energy[f]>maxEnergy*.001?1:0,ag=clamp(ma/(maxAttack*.10),0,1)*gate;
  for(let p=0;p<K;p++){presence[off+p]=gate*Math.sqrt(presence[off+p]/Math.max(mp,1e-8));attack[off+p]=ag*Math.sqrt(attack[off+p]/Math.max(ma,1e-8));}
 }
 if(first<0||last<=first)throw Error('pitchWeak');progress(.68);return {presence,attack,frames,step,first,last,duration:channels[0].length/sr};
}
function score(F,frame,pitches){let a=0,s=0;const off=frame*K;for(const p of pitches){a+=F.attack[off+p];s+=F.presence[off+p];}a/=pitches.length;s/=pitches.length;return {a,s,q:.76*a+.24*s};}
function analyze(events,F,sync,end,progress=()=>{},onsets=[]){
 if(!P.validate(sync))throw Error('invalid');
 const times=P.groups(events),sets=Q.pitchGroups(events,times),locks=sync?.method==='performance-sync-v1'&&P.validate(sync)?sync.user_locks:[],last=locks.at(-1);
 const rows=times.map((t,i)=>({t,p:sets[i]})).filter(r=>!last||r.t>last.midi_sec+.05);
 const n=rows.length;if(n<4||n>MAX||rows.some(r=>!r.p.length)||!Number.isFinite(end)||end<rows.at(-1).t)throw Error('pitchWeak');
 const start=last?last.audio_sec:Math.max(0,F.first*F.step),finish=F.last*F.step;
 const mstart=last?last.midi_sec:rows[0].t,mfinish=rows.at(-1).t,ratio=(finish-start)/Math.max(.1,mfinish-mstart);
 if(ratio<.25||ratio>4)throw Error('weak');
 const band=Math.min(90,Math.max(2.5,(finish-start)*.32)),candidates=[];
 for(let i=0;i<n;i++){
  const row=rows[i],expect=start+(row.t-mstart)*ratio,lo=Math.max(0,last?Math.floor(last.audio_sec/F.step)+1:0,Math.floor((expect-band)/F.step)),hi=Math.min(F.frames-1,Math.ceil((expect+band)/F.step));
  // Keep the strongest candidate in each temporal bucket (bounded memory and runtime).
  const bucket=Math.max(3,Math.ceil((hi-lo+1)/120)),c=[];
  for(let l=lo;l<=hi;l+=bucket){let best=null;for(let f=l;f<=Math.min(hi,l+bucket-1);f++){const z=score(F,f,row.p);if(!best||z.q>best.q)best={f,...z};}if(best&&best.a>=.12&&best.q>=.20){best.t=round(best.f*F.step);best.cost=INF;best.prev=null;c.push(best);}}
  candidates.push(c);
  // Sparse DP over score-conditioned spectral peaks. Permit isolated missing score groups.
  for(const x of c){const prior=.12*Math.abs(x.t-expect)/band,emission=2.1*(1-x.q)+prior;
   if(i<3&&(!last||x.t>last.audio_sec)){const delta=last?(x.t-last.audio_sec)/(row.t-last.midi_sec):ratio;if(delta>=.15&&delta<=6)x.cost=i*1.6+emission+.15*Math.abs(x.t-expect)/Math.max(.5,band*.25);}
   for(let di=1;di<=3&&di<=i;di++){const j=i-di,dt=row.t-rows[j].t;for(const y of candidates[j]){if(y.cost>=INF)continue;const r=(x.t-y.t)/dt;if(r<.15||r>6)continue;const tempo=Math.log(r/ratio),cost=y.cost+emission+(di-1)*1.6+.28*Math.min(5,tempo*tempo);if(cost<x.cost){x.cost=cost;x.prev={i:j,x:y};}}}
  }
  if(i%40===0)progress(.68+.30*i/n);
 }
 let best=null;for(let i=Math.max(0,n-3);i<n;i++)for(const x of candidates[i]){const cost=x.cost+(n-1-i)*1.6+.1*Math.abs(x.t-finish)/Math.max(.5,band*.25);if(x.cost<INF&&(!best||cost<best.cost))best={i,x,cost};}
 if(!best)throw Error('weak');const pairs=[];let cur=best;while(cur){pairs.push({midi:rows[cur.i].t,audio:cur.x.t,q:cur.x.q,a:cur.x.a,p:rows[cur.i].p});cur=cur.x.prev;}pairs.reverse();
 const coverage=pairs.length/n,evidence=pairs.reduce((s,p)=>s+p.q,0)/pairs.length,attackEvidence=pairs.reduce((s,p)=>s+p.a,0)/pairs.length;
 if(coverage<.78||evidence<.53||attackEvidence<.48||pairs.length<4)throw Error('pitchWeak');
 // Optional fine timing: snap only to nearby independently detected attacks
 // with matching pitch evidence. The continuous path does not depend on them.
 const near=(t)=>{let lo=0,hi=onsets.length;while(lo<hi){const mid=(lo+hi)>>>1;if(onsets[mid]<t)lo=mid+1;else hi=mid;}return [onsets[lo-1],onsets[lo]].filter(Number.isFinite).sort((a,b)=>Math.abs(a-t)-Math.abs(b-t));};
 for(let i=0;i<pairs.length;i++){const p=pairs[i],l=pairs[i-1]||(last?{midi:last.midi_sec,audio:last.audio_sec}:null),r=pairs[i+1];
  for(const t of near(p.audio)){if(Math.abs(t-p.audio)>.10||l&&((t-l.audio)/(p.midi-l.midi)<.15||(t-l.audio)/(p.midi-l.midi)>6)||r&&((r.audio-t)/(r.midi-p.midi)<.15||(r.audio-t)/(r.midi-p.midi)>6))continue;
   let q=0;const f=Math.round(t/F.step);for(let j=Math.max(0,f-2);j<=Math.min(F.frames-1,f+2);j++)q=Math.max(q,score(F,j,p.p).q);if(q<Math.max(.45,p.q*.75))continue;p.audio=round(t);break;}
 }
 // Preserve every reliable group anchor (rather than V2.0's 350ms thinning).
 const anchors=last?sync.anchors.filter(p=>p.midi<=last.midi_sec).map(p=>({...p})):[];
 if(!last&&pairs[0].midi>0){const slope=(pairs[1].audio-pairs[0].audio)/(pairs[1].midi-pairs[0].midi);anchors.push({midi:0,audio:round(pairs[0].audio-pairs[0].midi*slope)});}
 for(const {midi,audio} of pairs)anchors.push({midi,audio});
 const tail=anchors.at(-1),prev=anchors.at(-2);if(end>tail.midi){const slope=clamp((tail.audio-prev.audio)/(tail.midi-prev.midi),.2,5);anchors.push({midi:end,audio:round(tail.audio+(end-tail.midi)*slope)});}
 const result={method:'performance-sync-v1',analysis_version:1,anchors,user_locks:locks.map(l=>({...l})),offset_sec:round(P.map(anchors,0)),tempo_ratio:round((anchors.at(-1).audio-anchors[0].audio)/(anchors.at(-1).midi-anchors[0].midi)),alignment_engine:'score-informed-v21',confidence:'estimated',matched_onsets:pairs.length,midi_onsets:n,coverage:round(coverage),pitch_evidence:round(evidence),attack_evidence:round(attackEvidence)};
 if(!P.validate(result))throw Error('weak');progress(1);return result;
}
root.ScorePerformanceScoreInformed={extract,analyze};if(typeof module!=='undefined')module.exports=root.ScorePerformanceScoreInformed;
})(typeof self!=='undefined'?self:globalThis);
