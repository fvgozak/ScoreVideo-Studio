/* V1.2: bounded onset-only diagnostics and local time-map repair. */
(function(root){'use strict';
const P=root.ScorePerformanceSync||(typeof require==='function'?require('./performance-sync.js'):null);
const round=x=>Math.round(x*1e6)/1e6;
const lower=(a,v)=>{let i=0,j=a.length;while(i<j){let m=(i+j)>>>1;if(a[m]<v)i=m+1;else j=m;}return i;};
function cut(a,l,r){return a.slice(lower(a,l),lower(a,r));}
function attacks(events){return P.groups(events.filter(n=>Number.isFinite(n.second)).slice().sort((a,b)=>a.second-b.second));}
function ranges(measures,end){const out=[];for(let i=0;i<measures.length;i++){const start=measures[i].midi,stop=i+1<measures.length?measures[i+1].midi:end;if(Number.isFinite(start)&&Number.isFinite(stop)&&start>=0&&stop>start&&stop<=end+1e-6)out.push({index:i,start,end:Math.min(end,stop)});}return out;}
// Monotonic, one-to-one evidence, not independent nearest-neighbour hits.
// Greedy earliest feasible match maximizes the count for an absolute tolerance.
function evidence(m,a,anchors,tolerance=.08){let j=0,hits=0;for(const x of m){const t=P.map(anchors,x);while(j<a.length&&a[j]<t-tolerance)j++;if(j<a.length&&a[j]<=t+tolerance){hits++;j++;}}return {expected:m.length,matched:hits,missed:m.length-hits,extra:a.length-hits};}
function diagnose(m,a,anchors,measures,end,locked=-1){return ranges(measures,end).map(r=>{const l=P.map(anchors,r.start),u=P.map(anchors,r.end),x=cut(m,r.start,r.end),y=cut(a,l-.08,u-.08),z=evidence(x,y,anchors);return {...r,...z,locked:r.start<locked,suspect:z.expected>0&&(z.missed>0&&(z.missed/z.expected>=.2||z.missed>=2)||z.extra>=2&&z.extra/Math.max(1,z.expected)>=.5)};});}
function repair(sync,anchors,m,a,start,end,audioEnd){
 if(!P.validate(sync)||!P.valid(anchors)||![start,end,audioEnd].every(Number.isFinite)||start<0||end<=start||end-start>120)throw Error('localLimit');
 const locks=sync?.method==='performance-sync-v1'?sync.user_locks:[],last=locks.at(-1);
 if(last&&start<last.midi_sec)throw Error('locked');
 const left=P.map(anchors,start),right=P.map(anchors,end);
 if(left<0||right>audioEnd+1e-6||right<=left||right-left>180)throw Error('localLimit');
 // Endpoints are immovable, including notes exactly on either boundary.
 const x=cut(m,start+1e-6,end-1e-6),y=cut(a,left+1e-6,right-1e-6);
 // Remove a detected attack belonging to either fixed endpoint, not an interior note.
 for(const [boundary,clock] of [[start,left],[end,right]]){const i=lower(m,boundary-1e-6);if(i>=m.length||Math.abs(m[i]-boundary)>1e-6)continue;let nearest=-1,dist=.08;for(let j=0;j<y.length;j++){const d=Math.abs(y[j]-clock);if(d<dist){dist=d;nearest=j;}}if(nearest>=0)y.splice(nearest,1);}
 if(x.length<3||y.length<3)throw Error('localWeak');if(x.length>800||y.length>1600)throw Error('localLimit');
 const n=x.length,k=y.length,w=k+1,trace=new Uint8Array((n+1)*w);let prev=new Float64Array(w),curr=new Float64Array(w);
 const skip=.85,window=.65;for(let j=1;j<=k;j++){prev[j]=j*skip;trace[j]=2;}
 for(let i=1;i<=n;i++){curr[0]=i*skip;trace[i*w]=1;const expected=P.map(anchors,x[i-1]);for(let j=1;j<=k;j++){
  let best=prev[j]+skip,op=1;if(curr[j-1]+skip<best){best=curr[j-1]+skip;op=2;}const err=Math.abs(y[j-1]-expected);
  if(err<=window){const cost=prev[j-1]+err/window;if(cost<best){best=cost;op=3;}}curr[j]=best;trace[i*w+j]=op;
 }[prev,curr]=[curr,prev];}
 const pairs=[];let i=n,j=k;while(i||j){const op=trace[i*w+j];if(op===3){pairs.push({midi:x[i-1],audio:y[j-1]});i--;j--;}else if(op===1)i--;else if(op===2)j--;else throw Error('localWeak');}pairs.reverse();
 if(pairs.length/n<.7||pairs.length/k<.55)throw Error('localWeak');
 // Require enough plausible anchors, with time-map slope in [0.2, 5].
 const boundaryL={midi:start,audio:left},boundaryR={midi:end,audio:right};const slopeOK=(p,q)=>{const r=(q.audio-p.audio)/(q.midi-p.midi);return r>=.2&&r<=5;};
 const inside=[];for(const p of pairs){if(slopeOK(inside.at(-1)||boundaryL,p)&&slopeOK(p,boundaryR))inside.push(p);}
 if(inside.length<3||inside.length/n<.7)throw Error('localWeak');
 const next=[...anchors.filter(p=>p.midi<start),boundaryL,...inside,boundaryR,...anchors.filter(p=>p.midi>end)];
 if(!P.valid(next))throw Error('localWeak');const before=evidence(x,y,anchors),after=evidence(x,y,next);
 if(after.matched<=before.matched)throw Error('localNoGain');
 const result={method:'performance-sync-v1',analysis_version:1,anchors:next,user_locks:locks.map(l=>({...l})),offset_sec:round(P.map(next,0)),tempo_ratio:round((next.at(-1).audio-next[0].audio)/(next.at(-1).midi-next[0].midi)),confidence:'manual'};
 if(!P.validate(result))throw Error('localWeak');return {sync:result,before,after};
}
root.ScorePerformanceLocal={attacks,ranges,evidence,diagnose,repair};if(typeof module!=='undefined')module.exports=root.ScorePerformanceLocal;
})(typeof self!=='undefined'?self:globalThis);
