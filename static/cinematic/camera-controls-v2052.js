/* Camera UI adapter. No new persisted controls; original mode remains canonical. */
(function(root){'use strict';
 const modes=['follow','smooth-flow','fixed','cinematic','dynamic','points','continuous-points'];
 function describe(mode,horizontal){
  const m=modes.includes(mode)?mode:'follow',points=m==='points'||m==='continuous-points';
  return {base:m==='points'?'follow':m==='continuous-points'?'smooth-flow':m,points,
   legacy:m==='points',convert:m==='points'&&horizontal?'continuous-points':m==='continuous-points'&&!horizontal?'points':null,
   hint:m==='points'?'legacy':!horizontal&&['smooth-flow','continuous-points'].includes(m)?'fallback':m==='continuous-points'?'continuous':!horizontal?'page':'normal'};
 }
 function changeBase(base){return ['follow','smooth-flow','fixed','cinematic','dynamic'].includes(base)?base:'follow';}
 function changePoints(mode,enabled,horizontal){if(enabled)return mode==='fixed'?mode:horizontal?'continuous-points':'points';return describe(mode,horizontal).base;}
 function mount({get,horizontal,busy,commit,translate}){
  const field=get('cameraMode'),base=get('cameraBaseV2052'),points=get('cameraPointsEnabledV2052'),convert=get('cameraUpgradeV2052'),hint=get('cameraModeHintV2052');
  function sync(){const s=describe(field.value,horizontal());base.value=s.base;points.checked=s.points;points.disabled=s.base==='fixed';convert.hidden=!s.convert;const upgradeKey='camera2052.'+(s.convert==='points'?'pageUpgrade':'upgrade');convert.dataset.i18n=upgradeKey;convert.textContent=translate(upgradeKey);
   const key='camera2052.'+s.hint;hint.dataset.i18n=key;hint.textContent=translate(key);return s;}
  function apply(next){if(busy()){sync();return;}if(field.value===next){sync();return;}field.value=next;sync();commit();}
  base.addEventListener('change',()=>{const prior=describe(field.value,horizontal());const chosen=changeBase(base.value);apply(prior.points&&chosen==='smooth-flow'&&horizontal()?'continuous-points':chosen);});
  points.addEventListener('change',()=>apply(changePoints(field.value,points.checked,horizontal())));
  convert.addEventListener('click',()=>{const next=describe(field.value,horizontal()).convert;if(next)apply(next);});
  return {sync};
 }
 const api={describe,changeBase,changePoints,mount};root.ScoreCameraControlsV2052=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window==='undefined'?globalThis:window);
