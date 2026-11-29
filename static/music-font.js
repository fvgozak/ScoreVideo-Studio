/* Select local SMuFL-derived vector outlines only during synchronous SVG drawing.
 * Original VexFlow metrics and skyline calculations remain intact. */
(function(root){
  'use strict';
  const tags=new WeakMap(), converted=new Map();
  let active=false, vendor=false;
  const fontStyle='petaluma';
  function tag(outline,code){if(Array.isArray(outline))tags.set(outline,code);}
  function select(outline,ctx){
    if(!active||ctx?.svgNS!=='http://www.w3.org/2000/svg')return outline;
    const code=tags.get(outline), raw=root.ScoreMusicFontData?.glyphs?.[code];
    if(typeof raw!=='string')return outline;
    if(!converted.has(code))converted.set(code,raw.split(' '));
    return converted.get(code);
  }
  function render(style,fn){
    if(style===fontStyle&&(!vendor||!root.ScoreMusicFontData?.glyphs?.vb))throw Error('Petaluma outline pack or patched OSMD is missing. Rebuild ScoreMotion.');
    const previous=active;active=style===fontStyle;
    try{return fn();}finally{active=previous;}
  }
  root.ScoreMusicFont={tag,select,render,isFont:style=>style===fontStyle,registerVendor:()=>{vendor=true;},available:()=>vendor&&!!root.ScoreMusicFontData?.glyphs?.vb};
})(globalThis);
