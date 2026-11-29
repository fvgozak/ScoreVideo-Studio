'use strict';
importScripts('./performance-sync.js?v=1');
// Spectral changes at the end of an isolated note can be mistaken for attacks.
// Remove only strong energy drops; preserve uncertain attacks over sustained sound.
function rejectReleases(times,channels,sr){
 const rms=(t,l,r)=>{let energy=0;for(const ch of channels){let sum=0,n=0;for(let i=Math.max(0,Math.floor((t+l)*sr));i<Math.min(ch.length,Math.ceil((t+r)*sr));i++){sum+=ch[i]*ch[i];n++;}energy=Math.max(energy,n?Math.sqrt(sum/n):0);}return energy;};
 return times.filter(t=>{const before=rms(t,-.055,-.005);if(before<.0001)return true;const after=Math.max(rms(t,.005,.035),rms(t,.035,.065));return after>=before*.35;});
}
self.onmessage=({data})=>{try{const raw=ScorePerformanceSync.onsets(data.channels,data.sampleRate,p=>self.postMessage({progress:p}));const onsets=rejectReleases(raw,data.channels,data.sampleRate);if(onsets.length<4)throw Error('weak');self.postMessage({onsets});}catch(e){self.postMessage({error:e.message});}};
