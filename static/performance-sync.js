/* Performance Sync V1: deterministic onset alignment. No MIDI or audio mutation. */
(function(root){'use strict';
const MAX_GROUPS=8000,MAX_SECONDS=900,MIN_SLOPE=.2,MAX_SLOPE=5;
const round=x=>Math.round(x*1000000)/1000000;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const fail=code=>{throw Error(code);};
function groups(events){
 const result=[];for(const e of events||[]){const t=Number(e.second);if(!Number.isFinite(t)||t<0)continue;if(!result.length||t-result.at(-1)>.035)result.push(t);}
 return result;
}
function map(anchors,t){if(!anchors||anchors.length<2)return t;let lo=0,hi=anchors.length-1;while(lo<hi){const mid=(lo+hi+1)>>>1;if(anchors[mid].midi<=t)lo=mid;else hi=mid-1;}const a=anchors[Math.min(lo,anchors.length-2)],b=anchors[Math.min(lo+1,anchors.length-1)];return a.audio+(t-a.midi)*(b.audio-a.audio)/(b.midi-a.midi);}
function valid(anchors){return Array.isArray(anchors)&&anchors.length>=2&&anchors.length<=MAX_GROUPS+2&&anchors.every((a,i)=>Number.isFinite(a.midi)&&Number.isFinite(a.audio)&&a.midi>=0&&Math.abs(a.audio)<86400&&(!i||(a.midi>anchors[i-1].midi&&a.audio>anchors[i-1].audio)));}
function validate(sync){if(!sync||sync.method!=='performance-sync-v1')return true;if(sync.analysis_version!==1||!valid(sync.anchors)||!Array.isArray(sync.user_locks)||sync.user_locks.length>500)return false;
 return sync.user_locks.every((l,i)=>Number.isFinite(l.midi_sec)&&Number.isFinite(l.audio_sec)&&l.audio_sec>=0&&(!i||l.midi_sec>sync.user_locks[i-1].midi_sec&&l.audio_sec>sync.user_locks[i-1].audio_sec)&&sync.anchors.some(a=>a.midi===l.midi_sec&&a.audio===l.audio_sec));}
function make(anchors,locks,stats={}){const sync={method:'performance-sync-v1',analysis_version:1,anchors,user_locks:locks,offset_sec:round(map(anchors,0)),tempo_ratio:round((anchors.at(-1).audio-anchors[0].audio)/(anchors.at(-1).midi-anchors[0].midi)),...stats};if(!validate(sync))fail('invalid');return sync;}
function base(sync,end){return valid(sync?.anchors)?sync.anchors.map(a=>({midi:a.midi,audio:a.audio})):[{midi:0,audio:0},{midi:end,audio:end}];}
function locksOf(sync){return sync?.method==='performance-sync-v1'&&validate(sync)?sync.user_locks.slice():[];}
function manual(sync,midi,audio,end,measure=null){
 if(!Number.isFinite(midi)||!Number.isFinite(audio)||!Number.isFinite(end)||midi<0||midi>end||audio<0||end<=0)fail('invalid');
 midi=round(midi);audio=round(audio);end=round(end);const old=base(sync,end),locks=locksOf(sync),last=locks.at(-1);
 if(locks.length>=500||last&&(midi<=last.midi_sec||audio<=last.audio_sec))fail('lockOrder');
 const prefix=last?old.filter(a=>a.midi<=last.midi_sec):midi>0?[{midi:0,audio:map(old,0)}]:[];
 if(prefix.length&&audio<=prefix.at(-1).audio)fail('lockOrder');
 const shift=audio-map(old,midi),point={midi,audio};
 // Keep the existing rubato curve between locks: ramp only the correction,
 // then translate later anchors by the same delta. A confirmed prefix is exact.
 const boundary=prefix.at(-1)?.midi??midi;
 const middle=prefix.length?old.filter(a=>a.midi>boundary+.00001&&a.midi<midi-.00001).map(a=>({midi:a.midi,audio:round(a.audio+shift*(a.midi-boundary)/(midi-boundary))})):[];
 const suffix=old.filter(a=>a.midi>midi+.00001).map(a=>({midi:a.midi,audio:round(a.audio+shift)}));
 if(!suffix.length&&end>midi+.00001)suffix.push({midi:end,audio:round(map(old,end)+shift)});
 let anchors=[...prefix,...middle,point,...suffix];if(anchors.length===1)anchors.push({midi:midi+1,audio:audio+1});if(!valid(anchors))fail('lockOrder');
 const lock={lock_id:`lock-${locks.length+1}`,midi_sec:midi,audio_sec:audio,confirmed:true,scope:'after-this-point',status:'valid'};
 if(Number.isInteger(measure))lock.playback_measure_index=measure;
 return make(anchors,[...locks,lock],{confidence:'manual'});
}
// FFT positive spectral flux, separate channels (no stereo phase cancellation).
function onsets(channels,sr,progress=()=>{}){
 if(!Number.isFinite(sr)||sr<8000||sr>48000||!channels?.length||channels[0].length/sr>MAX_SECONDS)fail('limit');
 const n=1024,hop=Math.round(sr*.01),count=Math.floor((channels[0].length+n/2)/hop),flux=new Float32Array(count),energy=new Float32Array(count);
 const rev=new Uint16Array(n),win=new Float64Array(n),re=new Float64Array(n),im=new Float64Array(n),prev=channels.map(()=>new Float64Array(n/2));
 const cos=new Float64Array(n/2),sin=new Float64Array(n/2);for(let i=0;i<n;i++){let j=i,r=0;for(let b=0;b<10;b++){r=(r<<1)|(j&1);j>>=1;}rev[i]=r;win[i]=.5-.5*Math.cos(2*Math.PI*i/(n-1));if(i<n/2){cos[i]=Math.cos(2*Math.PI*i/n);sin[i]=-Math.sin(2*Math.PI*i/n);}}
 for(let f=0;f<count;f++){
  let maxFlux=0,maxEnergy=0;const start=f*hop-n/2;
  for(let c=0;c<channels.length;c++){
   const samples=channels[c],p=prev[c];let sq=0;for(let i=0;i<n;i++){const x=samples[start+i]||0;sq+=x*x;re[rev[i]]=x*win[i];im[rev[i]]=0;}
   for(let len=2;len<=n;len*=2){const half=len/2,stride=n/len;for(let k=0;k<n;k+=len)for(let j=0;j<half;j++){const a=k+j,b=a+half,idx=j*stride,r=re[b]*cos[idx]-im[b]*sin[idx],v=re[b]*sin[idx]+im[b]*cos[idx];re[b]=re[a]-r;im[b]=im[a]-v;re[a]+=r;im[a]+=v;}}
   let novelty=0;for(let i=Math.max(2,Math.floor(35*n/sr));i<Math.min(n/2,Math.floor(5500*n/sr));i++){const value=Math.log1p(Math.hypot(re[i],im[i])*2);novelty+=Math.max(0,value-p[i]);p[i]=value;}
   maxFlux=Math.max(maxFlux,novelty);maxEnergy=Math.max(maxEnergy,Math.sqrt(sq/n));
  }flux[f]=maxFlux;energy[f]=maxEnergy;if(f%1000===0)progress(.8*f/count);
 }
 const smooth=new Float32Array(count),sum=new Float64Array(count+1);let max=0,peakEnergy=0;for(let i=0;i<count;i++){smooth[i]=.25*(flux[i-1]||0)+.5*flux[i]+.25*(flux[i+1]||0);sum[i+1]=sum[i]+smooth[i];max=Math.max(max,smooth[i]);peakEnergy=Math.max(peakEnergy,energy[i]);}
 if(peakEnergy<.00005||max<.005)fail('weak');const out=[];
 for(let i=0;i<count-1;i++){const a=Math.max(0,i-22),b=Math.min(count,i+23),local=(sum[b]-sum[a])/(b-a);if(smooth[i]<Math.max(max*.008,local*1.55,.012)||energy[i]<peakEnergy*.001||smooth[i]<(smooth[i-1]||0)||smooth[i]<=smooth[i+1])continue;
  const t=Math.max(0,round(i*hop/sr));if(out.length&&t-out.at(-1).time<.055){if(smooth[i]>out.at(-1).strength)out[out.length-1]={time:t,strength:smooth[i]};}else out.push({time:t,strength:smooth[i]});}
 if(out.length<4)fail('weak');if(out.length>MAX_GROUPS*2)fail('limit');return out.map(o=>o.time);
}
// Banded edit-distance alignment: timing prior + local inter-onset intervals.
// This is an estimate, not pitch transcription. Reject poor coverage or large jumps.
function match(m,a,progress=()=>{},pitch=null){
 const n=m.length,k=a.length;if(n<4||k<4||n>MAX_GROUPS||k>MAX_GROUPS*2||k/n<.45||k/n>2.2)fail('weak');
 const spanM=m.at(-1)-m[0],spanA=a.at(-1)-a[0],ratio=spanA/spanM;if(!Number.isFinite(ratio)||ratio<.4||ratio>2.5)fail('weak');
 const band=Math.min(640,Math.max(40,Math.ceil(Math.max(n,k)*.13))),width=band*2+3,trace=new Uint8Array((n+1)*width),starts=new Int32Array(n+1),inf=1e20;
 const rows=Array.from({length:4},()=>new Float64Array(width).fill(inf)),ends=new Int32Array(n+1);
 // Each state is a matched pair. Compare elapsed times between matched pairs,
 // including skipped attacks, instead of comparing unrelated adjacent IOIs.
 for(let i=1;i<=n;i++){
  const center=Math.round(i*k/n),start=Math.max(1,center-band),end=Math.min(k,center+band),curr=rows[i%4];curr.fill(inf);starts[i]=start;ends[i]=end;
  for(let j=start;j<=end;j++){
   const x=j-start,expect=a[0]+(m[i-1]-m[0])*ratio,drift=Math.abs(a[j-1]-expect)/Math.max(1.2,spanA*.09);
   const prior=Math.min(.1,drift*.008)+Math.min(.12,Math.abs((i-1)/(n-1)-(j-1)/(k-1))*.5)+(pitch?pitch.cost(i-1,j-1):0);
   let best=i<=3&&j<=3?(i+j-2)*1.05+prior:inf,op=best<inf?255:0;
   for(let di=1;di<=3&&di<i;di++)for(let dj=1;dj<=3&&dj<j;dj++){
    const pi=i-di,pj=j-dj;if(pj<starts[pi]||pj>ends[pi])continue;
    const dm=m[i-1]-m[pi-1],da=a[j-1]-a[pj-1],r=da/dm;
    if(r<MIN_SLOPE||r>MAX_SLOPE)continue;
    const interval=Math.abs(Math.log(r/ratio));
    const cost=rows[pi%4][pj-starts[pi]]+(di+dj-2)*1.05+Math.min(2,interval*interval*1.8)+prior;
    if(cost<best){best=cost;op=di*4+dj;}
   }
   curr[x]=best;trace[i*width+x]=op;
  }if(i%100===0)progress((pitch ? .92 : .8)+(pitch ? .07 : .19)*i/n);
 }
 let best=inf,ei=0,ej=0;for(let i=Math.max(1,n-2);i<=n;i++)for(let j=Math.max(1,k-2);j<=k;j++){
  if(j<starts[i]||j>ends[i])continue;const cost=rows[i%4][j-starts[i]]+(n-i)*1.05+(k-j)*.20;if(cost<best){best=cost;ei=i;ej=j;}}
 if(!ei)fail('weak');const pairs=[];let i=ei,j=ej;
 while(i&&j){if(pitch)pitch.onPair(i-1,j-1);pairs.push({midi:m[i-1],audio:a[j-1]});const op=trace[i*width+j-starts[i]];if(op===255)break;if(!op)fail('weak');i-=op>>2;j-=op&3;}
 pairs.reverse();
 const coverage=pairs.length/n,audioCoverage=pairs.length/k; if(coverage<.7||audioCoverage<.55)fail('weak');
 // Discard implausible isolated matches and avoid densely spaced noisy anchors.
 const selected=[];for(const p of pairs){const last=selected.at(-1);if(!last){selected.push(p);continue;}const dt=p.midi-last.midi,da=p.audio-last.audio;if(dt<.35&&p!==pairs.at(-1))continue;if(da/dt<MIN_SLOPE||da/dt>MAX_SLOPE)continue;selected.push(p);}
 if(selected.length<3||selected.at(-1).midi<m.at(-1)-Math.max(1,spanM*.04)||selected[0].midi>m[0]+1)fail('weak');
 const localError=[];for(let z=1;z<pairs.length-1;z++){const p=pairs[z],l=pairs[z-1],r=pairs[z+1];localError.push(Math.abs(p.audio-map([l,r],p.midi)));}localError.sort((a,b)=>a-b);const median=localError[Math.floor(localError.length/2)]||0;
 if(median>.22)fail('weak');
 return {anchors:selected,stats:{matched_onsets:pairs.length,midi_onsets:n,audio_onsets:k,coverage:round(coverage),audio_coverage:round(audioCoverage),median_local_error_sec:round(median),confidence:'estimated'}};
}
function analyze(events,audioOnsets,sync,end,progress,pitch=null){const old=base(sync,end),locks=locksOf(sync),last=locks.at(-1);let m=groups(events),a=audioOnsets;
 if(last){m=m.filter(t=>t>last.midi_sec+.05);a=a.filter(t=>t>last.audio_sec+.05);}
 const result=match(m,a,progress,pitch),points=result.anchors;let prefix=last?old.filter(p=>p.midi<=last.midi_sec):[];
 if(!last&&points[0].midi>0){const offset=points[0].audio-points[0].midi;prefix=[{midi:0,audio:round(offset)}];}
 const anchors=[...prefix,...points];if(!valid(anchors))fail('weak');const tail=anchors.at(-1);if(end>tail.midi)anchors.push({midi:end,audio:round(tail.audio+end-tail.midi)});
 return make(anchors,locks,result.stats);
}
root.ScorePerformanceSync={groups,map,valid,validate,manual,onsets,match,analyze};if(typeof module!=='undefined')module.exports=root.ScorePerformanceSync;
})(typeof self!=='undefined'?self:globalThis);
