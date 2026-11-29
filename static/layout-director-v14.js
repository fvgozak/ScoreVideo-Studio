/* ScoreMotion Layout Director V1.4. Apply only before engraving. */
(function(root){
'use strict';
const profiles=Object.freeze({
 original:Object.freeze({}),
 'cinematic-balanced':Object.freeze({}),
 'continuous-flow':Object.freeze({}),
 compact:Object.freeze({VoiceSpacingMultiplierVexflow:.88,VoiceSpacingAddendVexflow:.85,StaffDistance:.9,BetweenStaffDistance:.9,MinimumStaffLineDistance:1}),
 spacious:Object.freeze({VoiceSpacingMultiplierVexflow:1.20,VoiceSpacingAddendVexflow:1.20,StaffDistance:1.22,BetweenStaffDistance:1.22,MinimumStaffLineDistance:1.4})
});
const base=new WeakMap();let last=null;
function normalize(value){return Object.prototype.hasOwnProperty.call(profiles,value)?value:'original';}
function configure(osmd,value){
 const preset=normalize(value),rules=osmd?.EngravingRules;
 const report={preset,applied:{},unsupported:[]};
 if(!rules){report.unsupported.push('EngravingRules');last=report;return report;}
 if(!base.has(rules))base.set(rules,Object.fromEntries(Object.keys(profiles.compact).filter(k=>typeof rules[k]==='number'&&Number.isFinite(rules[k])&&rules[k]>0).map(k=>[k,rules[k]])));
 const defaults=base.get(rules);
 for(const k of Object.keys(profiles.compact)){
  if(!(k in defaults)){report.unsupported.push(k);continue;}
  const before=defaults[k],after=before*(profiles[preset][k]??1);
  // Never reduce the minimum staff-line clearance or change staff-line spacing/zoom.
  if(rules[k]!==after)rules[k]=after;
  report.applied[k]={before,after:rules[k]};
 }
 last=report;return report;
}
root.ScoreLayoutDirectorV14=Object.freeze({normalize,configure,report:()=>last?JSON.parse(JSON.stringify(last)):null});
})(typeof window==='undefined'?globalThis:window);
