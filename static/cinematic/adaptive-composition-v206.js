/* Adaptive Composition V2.0.6: editor-only proposal, no per-frame work. */
(function(root){
 'use strict';
 const version='2.0.6.1',clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 const finite=n=>typeof n==='number'&&Number.isFinite(n);
 const profiles={'16:9':{width:100,height:52,anchor:38,noteFraction:.0085},'1:1':{width:100,height:48,anchor:40,noteFraction:.012},'9:16':{width:100,height:40,anchor:42,noteFraction:.016}};
 const keys=['zoom','scoreAreaWidth','scoreAreaHeight','scoreAreaX','scoreMarginTop','scoreMarginBottom','scorePosX','scorePosY','scoreCropTop','pianoVerticalOffset'];
 const fail=reason=>({version,status:'blocked',reason});
 function propose(i){
   const p=profiles[i?.aspect];if(!p)return fail('aspect');
   if(i.layout!=='horizontal'||!i.visible)return fail('layout');
   const {width:w,height:h,zoom:z,engravingHeight:eh,titleBottom:tb,headWidth:hw,pointZoom:pz}=i;
   if(![w,h,z,eh,tb,pz].every(finite)||w<200||h<200||z<=0||eh<=0||tb<0||pz<1||pz>1.6)return fail('geometry');
   if(Math.abs(w/h-({'16:9':16/9,'1:1':1,'9:16':9/16}[i.aspect]))>.01)return fail('geometry');
   // Reserve a conservative keyboard envelope over the allowed portrait framing range.
   const aspect=w/h,keyboardDepth=i.piano?Math.max(.165,i.dynamic?1.46*aspect/Math.max(3.9,6.2*aspect):(i.portraitCamera&&aspect<1?(.95*4.2*aspect/11):.165),finite(i.keyboardDepth)?i.keyboardDepth:0):0;
   const topMin=Math.ceil(Math.max(.045,tb/h+.035)*100),bottomMin=Math.ceil((i.piano?Math.max(.11,keyboardDepth+.05):.075)*100);
   if(topMin>45||bottomMin>45||100-topMin-bottomMin<15)return fail('space');
   const available=100-topMin-bottomMin;
   const wanted=finite(hw)&&hw>0?clamp(z*w*p.noteFraction/hw,.9,1.45):1;
   const margin=Math.max(24,h*.035); // allowance for strokes, rounding and zoom envelope
   const maxZoom=(available*h/100-margin)*z/(eh*pz);
   const nextZoom=Math.floor(Math.min(wanted,maxZoom,2)*20+1e-8)/20;
   if(nextZoom<.55)return fail('space');
   const estimatedHeight=eh*nextZoom/z*pz;
   const region=Math.min(available,Math.max(p.height,Math.ceil((estimatedHeight+margin)/h*100),15));
   const top=Math.min(45,topMin+Math.round((available-region)*.40));
   const bottom=Math.min(45,100-top-region); // region is explicit; bottom is a clearance constraint
   const values={zoom:nextZoom.toFixed(2),scoreAreaWidth:String(p.width),scoreAreaHeight:String(region),scoreAreaX:'50',scoreMarginTop:String(top),scoreMarginBottom:String(bottom),scorePosX:String(p.anchor),scorePosY:'0',scoreCropTop:'0'};
   if(i.piano&&i.dynamic)values.pianoVerticalOffset='0';
   return {version,status:'ok',aspect:i.aspect,values,metrics:{width:w,height:h,engravingHeight:eh,estimatedHeight,titleBottom:tb,pointZoom:pz,keyboardDepth,topMin,bottomMin,regionHeight:h*region/100,zoom:nextZoom,creditUnchanged:!!i.credit}};
 }
 function inspect(stage,aspect){
   const s=stage?.settings,f=stage?.follower,v=stage?.viewport,b=f?.scoreVerticalLayout?.bounds;
   if(!s||!f||!v||!b)return {aspect,layout:s?.scrollMode,visible:false};
   const vr=v.getBoundingClientRect(),scale=vr.height/s.height;
   if(!(scale>0))return {aspect,layout:s.scrollMode,visible:s.scoreVisible};
   let titleBottom=0;
   if(s.scene.showText)for(const selector of ['.studio-title','.studio-artist']){
     const e=v.querySelector(selector);if(e?.textContent?.trim())titleBottom=Math.max(titleBottom,(e.getBoundingClientRect().bottom-vr.top)/scale);
   }
   const head=f.container?.querySelector('.vf-notehead'),headWidth=head?.getBoundingClientRect().width/scale/Math.max(.001,f.cameraScale||1);
   const camera=stage.piano?.dynamic?.renderer?.lastCamera;
   const dynamic=!!camera;
   const depth=dynamic?camera.frontScreenY-camera.strikeScreenY:0;
   const pointZoom=['points','continuous-points','dynamic'].includes(s.scene.cameraMode)?Math.max(1,...s.cameraPoints.map(p=>p.zoom)):1;
   return {aspect,layout:s.scrollMode,visible:s.scoreVisible&&stage.meta?.has_score!==false,width:s.width,height:s.height,zoom:s.zoom,engravingHeight:b.bottom-b.top,titleBottom,headWidth,pointZoom,piano:s.piano.enabled,dynamic,portraitCamera:s.piano.camera,keyboardDepth:depth,credit:s.scene.showText&&!!s.scene.credit};
 }
 function verify(stage,p){
   const i=inspect(stage,p.aspect),s=stage?.settings,r=s?.scoreRegion;if(!r||!finite(i.engravingHeight)||!finite(i.titleBottom)||!finite(i.pointZoom))return false;
   const region=Math.min(s.height*r.heightPercent/100,s.height*(100-r.marginTopPercent-r.marginBottomPercent)/100);
   const top=s.height*r.marginTopPercent/100;
   return Math.abs(s.zoom-Number(p.values.zoom))<1e-6&&Math.abs(r.heightPercent-Number(p.values.scoreAreaHeight))<1e-6&&
     Math.abs(r.marginTopPercent-Number(p.values.scoreMarginTop))<1e-6&&Math.abs(r.widthPercent-Number(p.values.scoreAreaWidth))<1e-6&&
     r.marginBottomPercent===Number(p.values.scoreMarginBottom)&&r.xPercent===Number(p.values.scoreAreaX)&&r.cropTopPercent===0&&s.effects.scorePositionY===0&&s.effects.scorePositionX===Number(p.values.scorePosX)&&
     (!('pianoVerticalOffset' in p.values)||s.piano.verticalOffsetPct===0)&&
     i.engravingHeight*i.pointZoom+Math.max(10,s.height*.012)<=region&&top>=i.titleBottom+2&&top+region<=s.height*(1-p.metrics.keyboardDepth)+1;
 }
 const api={version,keys,propose,inspect,verify};root.ScoreAdaptiveCompositionV206=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
